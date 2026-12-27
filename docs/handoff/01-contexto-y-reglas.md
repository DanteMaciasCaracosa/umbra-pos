# 01 · Contexto técnico y reglas

## Arquitectura (resumen verificado)
- **Frontend**: React 18 + TypeScript + Vite + Tailwind. Vistas en `src/components/views/`; pestañas en `src/components/Navigation/BottomTabs.tsx`; llamadas al servidor en `src/utils/adminApi.ts`; sesión en `src/utils/adminAuth.ts`.
- **Backend**: Node 18 + Express (ESM) en `server/`. Dependencias solo `cors`, `express`, `pg`. Pruebas con `node:test` (`cd server && npm test`). Frontend con `npm test`, `npm run typecheck`, `npm run lint`, `npm run build`.
- **Dos bases PostgreSQL** (mismo usuario `pos_user`): `pool` = `pos_umbra` (propia del POS: auditoría, estado) y `clientesPool` = base `clientes` (citas, usuarios del bot, tablas del monitor de fallos).
- **Producción**: VPS, contenedores `pos-umbra` (nginx con el `dist/`; Dockerfile de la raíz) y `pos-api` (Node; `server/Dockerfile`, `FROM node:18-alpine`). Traefik enruta `admin.umbrabarbershop.com/api` a `pos-api:3000`. Chatwoot es interno: `http://chatwoot:3000`, cuenta 1, bandeja 14. Los bots viven en n8n (**no se toca**).

## Autenticación actual (importante para la etapa 2)
- No hay usuarios individuales: hay **dos PIN** (`ADMIN_PIN`, `GERENTE_PIN`, solo desde el entorno; `server/env-pins.js`). El navegador manda el PIN en la cabecera `x-umbra-pin` **en cada petición** y lo guarda solo en memoria. `roleForPin` → `admin | gerente`.
- `server/auth.js`: `PERMISSIONS` (`chat:leer`, `chat:responder`, `bot-fallos:ver`, `bot-fallos:gestionar`), `permissionsForRole`, `requirePermission`, `createRequirePin`.
- Todo `/api/admin/*` pasa por `router.use(requireAdmin)` (línea ~1537 de `server/index.js`), que deja `req.adminRol`. **Hoy el gerente puede llamar casi cualquier ruta `/api/admin/*`**, salvo las que revisan el rol a mano (ver 04).
- Consecuencia de diseño: «usuario» = **rol** (admin / gerente). El estado de «leído» y la auditoría por usuario serán por rol mientras no existan cuentas individuales (decisión abierta D1).
- `EventSource` del navegador **no permite cabeceras**; con PIN por cabecera, el tiempo real debe hacerse con `fetch` + lectura del stream (o con un ticket efímero). Ver etapa 5.

## Chat que ya existe
- `server/chat-routes.js` (rutas `GET /chat`, `GET /chat/atencion`, `GET /chat/:telefono`, `POST /chat/:telefono/mensajes`), `server/chat-service.js` (inbox, getChat, sendReply, attentionSummary, resolveConversation), `server/chat-conversation.js` (funciones puras: autor, ventana de 24 h, pausa del bot, `detectAttention`), `server/chatwoot-client.js` (**solo** `searchContacts`, `getContact`, `contactConversations`, `getConversation`, `listMessages`, `listConversations`, `sendAgentMessage`; todo texto, sin adjuntos).
- **Bandeja rápida (27-dic-2026).** Chatwoot tarda ≈0.5 s en listar y ≈0.15 s por conversación, así que `chat-service.js` guarda un resumen por
  conversación y solo relee la que tuvo actividad; `GET /chat` contesta con lo último conocido (`actualizando: true`) y `?fresco=1` espera lo nuevo;
  `keepWarm()` adelanta la lectura cada minuto. En la pantalla, `src/utils/chatInbox.ts` recuerda la bandeja **solo en memoria** y solo para el
  administrador. Si agregas algo a la bandeja, no vuelvas a pedir mensajes por conversación en cada consulta. Medido en producción: de 11.5 s y 204
  consultas al abrir, a 0.05 s.
- Tabla de auditoría de respuestas: `pos_chat_replies` (en `pos_umbra`; guarda `cliente_telefono`, rol, contenido, estado). Auditoría de fallos: `pos_bot_fallos_auditoria`.
- `CHAT_SEND_ALLOWLIST` limita envíos reales. **Desde el 27-dic-2026 están abiertos a clientes en producción, por orden del dueño.** Se abrió con un
  parche en el contenedor (`/app/index.js` usa `parseAllowlist('')`; respaldo en el VPS: `/home/admin/pos-backups/envios_20261227_162028`), porque
  `.env` y `docker-compose.yml` son de root. **Antes de reconstruir `pos-api` hay que vaciar `CHAT_SEND_ALLOWLIST` en el `.env` del VPS (pide sudo);
  si no, vuelve el límite al número de prueba.** El parche de precios del 24 y 31 de diciembre vive igual, solo en el contenedor (commit 2f61db3).
  Las pruebas siguen yendo solo al número de prueba.
- Detección actual de «necesita atención» (`detectAttention`): mensaje del cliente que pide asesor (patrones) o acuse del bot («recibimos tu solicitud/queja/apelación», «no pude enviar tu solicitud al asesor»). Se apaga con la primera respuesta humana no privada ni fallida. Motivos: `asesor`, `problema`, `queja`, `apelacion`. **No** cubre «llego 5 min tarde» (ver etapa 4).
- Mensajes del bot llevan `content_attributes.umbra_bot = true`. Las respuestas del POS **no** lo llevan, y por eso n8n pausa al bot ~15 min (`CHAT_BOT_PAUSE_MINUTES`).

## Panel «Fallos del bot» que ya existe
- `server/bot-fallos.js`, `bot-fallos-service.js`, `bot-fallos-routes.js`; frontend `BotFallos.tsx`, `BotFalloDetalle.tsx`, `context/BotFallosContext.tsx`, `utils/botFallos.ts`. Solo admin. El POS tiene `SELECT, UPDATE` sobre `bot_fallos_casos` y `SELECT` sobre `bot_revision_estado` (otorgado). No cambiar la estructura de esas tablas.

## Convenciones del repo
- Código y mensajes de usuario **en español de México**. Comentarios en español.
- Pruebas junto al módulo (`x.test.js`, `x.test.ts`). Los módulos reciben dependencias por parámetro para poder probarse sin red (imita `chat-service.js`).
- Patrón existente de «prueba por lectura de fuente»: `server/no-show-appeal.test.js` lee `server/index.js` como texto para fijar reglas estructurales. Úsalo para blindar consultas SQL de rutas que no se pueden montar fácil.
- Commits: mensaje claro en español, estilo `feat(chat): …` / `fix(apelaciones): …`; termina con la línea de coautoría que indique tu herramienta.

## Datos del negocio (para el asistente de IA y textos)
Lunes a viernes; citas de 20 min, 9:00 a.m.–5:40 p.m. (última empieza 17:40). Corte $180, barba $80, ceja $40, bigote $50, rasurado $30. Av. Héroes de Nocupétaro 1904, Morelia. Zona horaria `America/Mexico_City` (México ya no usa horario de verano, pero calcula siempre con `Intl`/zona, no con `-6` fijo).
