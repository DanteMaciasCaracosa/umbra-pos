# UMBRA POS (Punto de venta)

Punto de venta de UMBRA Barbería: caja, registros, agenda, clientes, chat con clientes (vía Chatwoot),
panel de fallos del bot y permisos por rol (administrador / gerente).

- Frontend: React + TypeScript + Vite + Tailwind (`src/`).
- Backend: Node (`server/`, API principal en `server/index.js`).
- Despliegue: ver `DEPLOY-STEPS.md` y `docs/handoff/06-despliegue-y-reversa.md`.
- Antes de trabajar aquí: `AGENTS.md` y `docs/handoff/00-LEEME-primero.md`.

## Secretos
Nada de contraseñas, PIN ni tokens en el repositorio. Todo va en `.env` (ver `.env.example`):
`PGPASSWORD`, `ADMIN_PIN`, `GERENTE_PIN`, `NOTIFY_TOKEN`, `CHATWOOT_API_TOKEN`, `CHATWOOT_WEBHOOK_SECRET`, `OPENAI_API_KEY`.

## Qué NO está aquí (a propósito)
- Scripts `.py` de la raíz de la carpeta local (algunos traen credenciales del servidor).
- `node_modules/`, `dist/`, `deploy_remote_snapshot/`.
