# Informe de reconciliación de `server/`

Fecha: 17 de diciembre de 2026

Rama: `reconciliar-servidor`
Base de producción revisada: `deploy_remote_snapshot/server_prod/`, snapshot local ya existente. No se usó SSH ni se actualizó el snapshot. No se abrió el archivo `REVISADO`.

## Método y resultado

Se compararon las líneas no vacías mediante `set(producción) - set(local)` en los ocho archivos que contiene el snapshot. No se copiaron archivos completos de producción sobre el código local: las diferencias encontradas son versiones anteriores de funciones que el código local ya reemplaza o extiende.

| Archivo | Líneas únicas de producción ausentes del local | Resolución |
|---|---:|---|
| `appointment-lifecycle.js` | 4 | Reemplazadas por reglas locales más recientes para estados de entrega y validación del contador. |
| `appointment-lifecycle.test.js` | 5 | Expectativas antiguas sustituidas por pruebas más estrictas y ampliadas. |
| `attendance-window.js` | 0 | Sin líneas de producción ausentes. |
| `attendance-window.test.js` | 0 | Sin líneas de producción ausentes. |
| `index.js` | 75 únicas, en 78 posiciones | Capacidades conservadas en implementaciones locales actualizadas; detalle abajo. |
| `no-show-correction.test.js` | 0 | Sin líneas de producción ausentes. |
| `payroll.test.js` | 0 | Sin líneas de producción ausentes. |
| `visit-deletion.test.js` | 0 | Sin líneas de producción ausentes. |

Las posiciones repetidas de `index.js` corresponden a la misma línea de código repetida en funciones distintas: `621/644`, `623/646` y `657/669`. Se cuentan una vez en las 75 líneas únicas, pero se explican en cada bloque funcional.

## Trazabilidad de las líneas de producción ausentes

Las referencias son números de línea del snapshot `server_prod`, no del archivo local.

| Líneas de producción | Reemplazo local y motivo |
|---|---|
| `index.js:291` | La columna `no_show_policy_version` continúa en el DDL local; el `ALTER TABLE` local también agrega los estados de entrega y normaliza filas históricas. |
| `index.js:512,525` | `correctNoShowAppointmentInTransaction` sigue presente en `server/index.js:595`; la versión local además recibe y registra el motivo de corrección. |
| `index.js:598,601,604,606` | El envío genérico fue sustituido por `sendNotifyNow` en `server/index.js:718`, con timeout, lectura de respuesta y clasificación de entrega incierta. |
| `index.js:613,615,617` | `customerTemplateName` fue sustituida por `customerTemplateData` en `server/index.js:751`; conserva el nombre registrado y agrega el contador validado de inasistencias. |
| `index.js:621,623,626,630,631,635,636,638,639,640` y `644,646` | `sendNoShowNoticeNow` y `sendAutomaticBanNow` siguen presentes en `server/index.js:763` y `:796`. La versión local valida la aceptación del proveedor y conserva el ID de mensaje para enlazar apelaciones. |
| `index.js:657,669` | Las operaciones de color de Calendar siguen en `server/index.js:810` y `:822`; usan timeout y validan la confirmación del webhook. |
| `index.js:691,693,694,700,701,702,703,705,708,709,710,713,715,716,717,718,719,722,734,738,739,740,742,748,755,756,757,758,759,760` | El envío de avisos y baneos sigue en `flushNoShowNotificationQueue`, `server/index.js:838`. La versión local reclama cada entrega, usa bloqueo de PostgreSQL, distingue `pending/sending/sent/unknown`, vuelve a validar la inasistencia y evita reintentar automáticamente una entrega incierta. |
| `index.js:819` | Comentario antiguo del endpoint; las rutas de inicio y envío de apelaciones siguen presentes. |
| `index.js:1021` | El `SELECT` de envío que omitía `provider_message_id` se corrigió en la etapa 1 (`server/index.js:1238`). La prueba estructural reproduce el defecto y verifica la columna requerida. |
| `index.js:1984,2157,2168` | Los dos flujos de corrección de cita siguen llamando al helper local actualizado; el motivo se transmite y queda en auditoría. |
| `index.js:2936,3012-3019` | La ruta de inasistencia sigue presente. El texto de validación y el `UPSERT` se actualizaron; el local conserva el ID y las marcas de entrega existentes en vez de borrarlas al resolver el conflicto. La prueba de `attendance-correction.test.js` protege ese comportamiento. |
| `index.js:3440,3443,3465,3489-3494,3496` | El resumen por rango, la restricción administrativa, el desglose diario y el resumen regular siguen en `server/index.js:4209`; el cálculo usa los helpers de rango actuales y mantiene los casos cubiertos por `payroll.test.js`. |
| `appointment-lifecycle.js:36,39,40` | La cola local también decide entre inasistencia y baneo, pero además considera el estado de entrega para no duplicar avisos. |
| `appointment-lifecycle.js:64` | La plantilla local conserva fecha, hora y nombre, y valida/agrega el contador actual de inasistencias. |
| `appointment-lifecycle.test.js:49,50` | La expectativa antigua que permitía convertir una cita finalizada sin visita POS fue reemplazada por una regla y prueba más estrictas. |
| `appointment-lifecycle.test.js:57` | La prueba antigua de orden del outbox fue ampliada con estados de entrega y casos de incertidumbre. |
| `appointment-lifecycle.test.js:75,82` | Las pruebas antiguas de variables de plantilla fueron reemplazadas por cobertura del contador obligatorio y sus valores inválidos. |

## Cobertura de rutas y límites

- No se encontró ninguna ruta HTTP presente solo en producción.
- Se conservan las tres rutas adicionales del local: corrección de asistencia, preparación de enlaces de pago Stripe y webhook de Stripe.
- El `server/` local incluye funcionalidades de producción ya adaptadas; no es seguro sustituirlo por el snapshot.
- No se modificaron tablas externas, n8n, Chatwoot, variables de entorno ni producción.
- La existencia de otra copia del servidor desplegado no pudo confirmarse; esta revisión usa el snapshot local del 17 de diciembre.

## Verificación

- `cd server && npm test`: 162 pruebas aprobadas.
- `node --test src/utils/*.test.ts`: 34 pruebas aprobadas.
- `npm run typecheck`, `npm run lint` y `npm run build`: aprobados.
- `python deploy_appeal_fix.test.py`: simulación completa aprobada; no se conectó a producción.
- `npm test` en la raíz no está configurado en `package.json` (npm responde `Missing script: "test"`); por eso se ejecutaron directamente las pruebas TypeScript.

La ruta de apelaciones permanece corregida y probada. Esta etapa no necesitó modificar código de `server/`; el informe registra por qué las diferencias exactas del snapshot ya están cubiertas por las implementaciones y pruebas locales.
