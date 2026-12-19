# 03 · El `server/` local y el de producción están bifurcados

**Leer completo antes de tocar `server/index.js` o `server/appointment-lifecycle.js`.**

## Qué se encontró (2026-12-17, comparación de solo lectura)
Con `python deploy_chat_pos.py --compare-server` (el dueño escribe la clave SSH) y la copia guardada en `deploy_remote_snapshot/server_prod/` (carpeta **ignorada por git**: es código de producción):

| | Archivos |
|---|---|
| Idénticos | 30 |
| Distintos | `appointment-lifecycle.js`, `appointment-lifecycle.test.js`, `attendance-window.js`, `attendance-window.test.js`, `index.js`, `no-show-correction.test.js`, `payroll.test.js`, `visit-deletion.test.js` |
| Solo en local | `.dockerignore`, `STRIPE-PAYMENT-SETUP.md`, `attendance-correction.js` (+test), `no-show-appeal.test.js`, `stripe-payment-preparation.js`, `.sql` y `.test.js` |
| Solo en producción | ninguno |
| Rutas que el local tiene y producción no | `POST /citas/:id/corregir-asistencia`, `POST /internal/stripe/payment-links`, `POST /webhooks/stripe` |

Diferencias medidas con `difflib` (verificado): 

| Archivo | Bloques de diferencia | Líneas **solo en producción** | Líneas **solo en local** |
|---|---|---|---|
| `index.js` | 36 | 104 | 868 |
| `appointment-lifecycle.js` | 3 | 18 | 40 |
| `appointment-lifecycle.test.js` | 3 | 5 | 52 |

Los diffs completos están en `deploy_remote_snapshot/diff_index.js.diff`, `diff_appointment-lifecycle.js.diff`, `diff_appointment-lifecycle.test.js.diff` (producción → local; `-` = solo producción, `+` = solo local). Si no existen, regenéralos (ver «Procedimiento»).

## Qué tiene producción que el local NO (no se debe perder)
Por función (aproximado por el inicio de cada bloque):
- `flushNoShowNotificationQueue` (36 líneas), `sendNoShowNoticeNow` (15; **devuelve `providerMessageId`**), `customerTemplateName`, `sendAutomaticBanNow`, `sendNotifyNow` (7), `colorNoShowEventNow`, `clearNoShowEventColorNow`.
- `GET /financial-summary` (13): rango y desglose diario (`req.query.daily === 'true'`), con `calculateDailyFinancialBreakdownForRange` y `calculateFinancialSummary`.
- `POST /citas/:id/inasistencia` (9) y `POST /visitas` (3).
- Imports: `calculateDailyFinancialBreakdownForRange`, `calculateFinancialSummary`, `manualNoShowBanNotificationPayload`.
- Columna/versión de política `no_show_policy_version` en el DDL de arranque (`initDb`).
- `appointment-lifecycle.js`: `noShowTemplateVariables` (17 líneas), firma `pendingNoShowMessages({inasistenciaSentAt, banRequired, banSentAt, cancelledAt})`.
- `correctNoShowAppointmentInTransaction(client, cita, role, ticketId)`.

## Qué tiene el local que producción NO (hay que conservarlo)
Corrección de asistencia (`attendance-correction.js`, ruta `corregir-asistencia`), preparación de pagos Stripe (**inerte**: solo actúa con clave `sk_live_` y 7 variables `STRIPE_*`), `fetchWebhookWithTimeout`, `sweepDueNoShows`, cambios en `requireAdmin`, `GET /citas` (bloque grande), y los ajustes de `appointment-lifecycle.js`/`attendance-window.js` con sus pruebas.

## Por qué importa
`python deploy_chat_pos.py --deploy-server` sube los archivos locales encima de los de producción. Hacerlo **borraría** el código de la primera lista, que producción usa hoy (notificaciones de inasistencia, estadísticas diarias, apelaciones). Por eso **el comando está bloqueado** (necesita `UMBRA_DEPLOY_SERVER_REVISADO=si` **y** el archivo `deploy_remote_snapshot/server_prod/REVISADO`, ambos puestos a propósito por el dueño después de revisar). **No los pongas tú.**

Los despliegues anteriores de esta sesión (chat, Fallos, PIN) fueron **parches por pares sobre el archivo real de producción**, sin subir el local; por eso no se perdió nada.

## Origen (hipótesis no verificada)
Producción recibió su `index.js` el 1-dic-2026 20:46, mientras el local tiene fecha anterior en `appointment-lifecycle.js` (27-nov). Scripts de despliegue previos: `.deploy_appointment_api.py` (30-oct), `deploy_full_release.py` (6-nov), `deploy_scoped_no_show_pos.py` (19-nov), `deploy_targeted_history_pricing.py` (9-dic, solo `index.html`, bundle y `payroll.js`). Hay rastro de otra herramienta (`C:\Users\Dante\AppData\Local\Temp\opencode`, usada por `.rollback_no_show_backfill.py`). Probablemente otra copia del proyecto o una sesión de otra IA desplegó cambios que nunca volvieron a esta carpeta. **Pregunta al dueño** (D2) si existe otra copia; si existe, es el mejor punto de partida para reconciliar.

## Procedimiento de reconciliación (etapa «0.5», antes de las etapas 2 en adelante)
1. Rama de trabajo: `git switch -c reconciliar-servidor`.
2. Actualizar la copia de producción (solo lectura; el dueño escribe la clave SSH en su terminal): `python deploy_chat_pos.py --snapshot-server`. Guarda todos los `*.js`/`*.sql` de `server/` de producción en `deploy_remote_snapshot/server_prod/` sin imprimir contenido.
3. Regenerar diffs producción→local (ejemplo en Python con `difflib.unified_diff`, o `git diff --no-index --no-color deploy_remote_snapshot/server_prod/index.js server/index.js`).
4. **Estrategia recomendada**: partir del **local** y portar los bloques «solo producción» (≈36 bloques de `index.js` y 3 de `appointment-lifecycle.js`). Es menos trabajo que lo inverso (local tiene ~870 líneas únicas contra ~100 de producción). Revisa **cada** bloque: algunos son versiones más nuevas de producción (portar), otros son versiones más nuevas del local (conservar). Cuando ambos cambiaron lo mismo, une a mano.
5. Tomar la **unión** de pruebas: las de producción (`deploy_remote_snapshot/server_prod/*.test.js`) más las locales. Añadir pruebas para cada bloque portado que no tenga.
6. `cd server && npm test` debe pasar completo. Después, `npm run typecheck && npm run lint && npm test && npm run build` en la raíz.
7. **Prueba de no regresión** (obligatoria): para cada archivo, listar las líneas no vacías de producción que ya no están en el local reconciliado (`set(prod) - set(local)`), y explicar una por una por qué se quitaron (cambio de formato, renombre, reemplazo intencional). Guardar el informe en `docs/handoff/informe-reconciliacion.md`. Sin líneas inexplicadas.
8. Commit: `refactor(servidor): reconciliar index.js y appointment-lifecycle.js con producción`. **No desplegar**: el dueño decide cuándo, y el despliegue de ese commit se hace con el gate de revisión (ver 06).
9. Con el local ya reconciliado, el resto de etapas se programa sobre él. Mientras no esté reconciliado, cualquier cambio a `index.js` debe poder expresarse como parche por pares sobre el archivo de producción (ver 06).

## Si no se quiere reconciliar ahora
Es válido: las etapas se pueden programar en el local y desplegar **solo como parches por pares** (más trabajo en el script, más riesgo de que un parche no aplique). La etapa 1 (apelaciones) siempre debe salir así, porque es urgente y es una línea.
