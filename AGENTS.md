# AGENTS.md — UMBRA POS

Si eres una IA que va a trabajar en este repositorio: **lee primero `docs/handoff/00-LEEME-primero.md`** y sigue `docs/handoff/09-prompt-maestro.md`. La especificación original del dueño está en `docs/handoff/08-especificacion-del-dueno.md` y manda sobre cualquier nota.

Reglas mínimas (detalle en `docs/handoff/00-LEEME-primero.md`):
- Español de México en código visible, comentarios, commits e informes.
- **No despliegues** a producción hasta que el dueño lo pida. **No uses** `deploy_chat_pos.py --deploy-server` (bloqueado: `server/` local y producción están bifurcados).
- No toques `UMBRA ChatBot` ni n8n. No imprimas ni cambies PIN, contraseñas, tokens o llaves.
- Envíos reales solo al número de prueba +5214431313805.
- Sin teléfonos ni mensajes de clientes en logs, commits ni auditoría.
- No hagas `git add .`: hay scripts con secretos en la raíz. Añade archivos por nombre.
- Antes de cada commit: `cd server && npm test` y, en la raíz, `npm run typecheck && npm run lint && npm test && npm run build`.
