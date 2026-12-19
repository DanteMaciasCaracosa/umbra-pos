# 02 · Etapa 1 — Bug de apelaciones (409 falso)

## Síntoma
`POST /internal/no-show-appeals` responde **409 «La cita asociada ya no está marcada como inasistencia.»** aunque la cita está en `status_cita='inasistencia'` (casos 2002 y 2068).

## Causa (diagnosticada y reproducida el 2026-12-17)
En `server/index.js` (~línea 1237, ruta `POST /internal/no-show-appeals`) la consulta que busca la notificación de origen **no pide `provider_message_id`**:

```sql
SELECT cita_id::text AS cita_id, telefono, inicio
FROM auto_inasistencia_notificaciones
WHERE provider_message_id=$1 AND cancelled_at IS NULL
  AND regexp_replace(telefono, '\D', '', 'g')=$2
LIMIT 2
```

Luego `matchesNoShowAppealSource` (`server/no-show-appeal.js:40`) exige `source.legacy_unique === true` **o** `String(source.provider_message_id) === String(providerMessageId)`. Como la fila no trae `provider_message_id`, compara `''` contra el ID real y devuelve `false` → entra al 409 de la línea ~1274, cuyo texto es engañoso (la cita sí es inasistencia; lo que falla es el ID). Solo pasaban las notificaciones antiguas «legacy» (que ya traen el campo como `NULL::text AS provider_message_id`).

El endpoint hermano `/internal/no-show-appeals/start` (~línea 1073) **sí** selecciona `provider_message_id`; por eso «iniciar» funciona y «enviar» no.

**El mismo SELECT defectuoso está en producción** (copia en `deploy_remote_snapshot/server_prod/index.js`, línea ~1020).

## Arreglo (una línea)
```sql
SELECT cita_id::text AS cita_id, telefono, inicio, provider_message_id
```
(solo en la consulta no-legacy; la consulta `legacy` ya está bien).

## Prueba que lo reproduce (obligatoria)
Archivo: `server/no-show-appeal.test.js` (ya lee `index.js` como texto; hay un `apiSource`). Agregar:
1. **Prueba de unidad**: `matchesNoShowAppealSource` con `source = {cita_id, telefono, inicio}` (forma que devuelve hoy el SELECT) → `false`; con `provider_message_id` igual al recibido y cita en `inasistencia` → `true`. Con ID distinto → `false`. Con `status_cita='finalizada'` → `false`.
2. **Prueba estructural**: extraer del texto de `index.js` la consulta que contiene `WHERE provider_message_id=$1 AND cancelled_at IS NULL` y verificar que su lista de columnas incluye `provider_message_id`. Debe **fallar** antes del arreglo y pasar después (comprueba ambas cosas en tu informe).
3. Mejor aún (si es viable sin montar el servidor completo): extraer la resolución de la fuente a una función pura/inyectable y probarla con un `pool` falso que devuelva exactamente las columnas pedidas por el SQL.

Además: cambia el mensaje del 409 cuando el motivo sea que el ID no coincide (distinguir «cita ya no es inasistencia» de «la notificación no corresponde»), sin cambiar `error_code` existentes que n8n pueda leer. **No toques n8n**: antes de tocar mensajes/códigos revisa en `server/no-show-appeal.test.js` y en el código quién consume `error`/`error_code`; si dudas, no cambies los textos que n8n pueda mostrar al cliente.

## Cómo llega a producción
Producción tiene su propio `index.js` (distinto del local, ver 03). **No subir el local.** Hacer un parche por pares sobre el archivo real de producción, igual que `--deploy-pins`:
- Nueva opción en `deploy_chat_pos.py`: `--deploy-appeal-fix` / `--rollback-appeal-fix`.
- Un par `(old, new)`: la línea `SELECT cita_id::text AS cita_id, telefono, inicio` seguida de `FROM auto_inasistencia_notificaciones` y `WHERE provider_message_id=$1 AND cancelled_at IS NULL`, reemplazada por la misma con `, provider_message_id`. Verificar que `old` aparezca **exactamente una vez** en el archivo remoto; si no, abortar sin cambios.
- Respaldo `pos_appealfix_<fecha>`, reconstruir solo `pos-api`, verificar con `GET /api/health` y con una petición sin credenciales a la ruta interna (esperar 401/400, nunca 500).
- Seguir el patrón de `deploy_pins` (`apply_pairs`, `remote_preflight_*`, `verify_*`, `rollback_*`) y probar el script con un servidor SSH simulado, como se hizo con `test_pins_deploy.py` (ver 06).
- Esto lo puede pedir el dueño **aparte** del resto, porque es urgente (clientes reales no pueden apelar).

## Explicación para el dueño (dos líneas)
> La consulta que busca la notificación original no traía el ID del mensaje de WhatsApp, así que el sistema nunca podía confirmar que la apelación correspondía a esa notificación y respondía con un mensaje equivocado. Ahora la trae; las apelaciones nuevas ya pasan y hay una prueba que lo vigila.
