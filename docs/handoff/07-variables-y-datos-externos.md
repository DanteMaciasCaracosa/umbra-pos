# 07 · Variables de entorno y dependencias externas

Regla: ningún secreto en código, frontend, logs ni commits. Cada variable se documenta en `.env.example` **con valor de ejemplo** y se agrega al compose de producción solo cuando el dueño pida desplegar. El servidor debe **arrancar sin** las variables de funciones aún no activadas (la función responde «no configurada» con un mensaje claro), salvo las ya obligatorias (`ADMIN_PIN`, `GERENTE_PIN`, `PGPASSWORD`).

## Existentes (no cambiar)
`PGPASSWORD`, `ADMIN_PIN`, `GERENTE_PIN`, `CHATWOOT_BASE_URL`, `CHATWOOT_ACCOUNT_ID`, `CHATWOOT_INBOX_ID`, `CHATWOOT_API_TOKEN`, `CHAT_SEND_ALLOWLIST`, `CHAT_BOT_PAUSE_MINUTES`, `NOTIFY_TOKEN`, `N8N_*`, `STRIPE_*` (inerte), `CLIENTES_DATABASE`, `PGPORT`, `PGSSL`, `PORT`.

## Nuevas por etapa
| Variable | Etapa | Obligatoria | Ejemplo en `.env.example` | Notas |
|---|---|---|---|---|
| `GERENTE_HORA_ABRE` | 2 | no | `09:00` | defecto 09:00; formato `HH:MM`, zona fija `America/Mexico_City` |
| `GERENTE_HORA_CIERRA` | 2 | no | `19:00` | defecto 19:00, cierre exclusivo |
| `GERENTE_CHAT_MINUTOS` | 2 | no | `60` | ±minutos de la ventana del chat |
| `CHATWOOT_WEBHOOK_SECRET` | 5 | para tiempo real | `cambia-esto-por-un-secreto-largo` | genera ≥32 bytes aleatorios; compara con `timingSafeEqual` |
| `CHAT_ATTACHMENT_SIGNING_SECRET` | 6 | para video/audio con URL firmada | `cambia-esto` | firma HMAC de URLs efímeras (~5 min) |
| `CHAT_MAX_UPLOAD_MB` | 6 | no | `100` | tope duro del servidor; los límites por tipo de WhatsApp van aparte |
| `FFMPEG_PATH` | 6 | no | `ffmpeg` | defecto `ffmpeg` del `PATH` |
| `OPENAI_API_KEY` | 7 | para la IA | `sk-REEMPLAZA` | solo en el servidor |
| `OPENAI_MODEL` | 7 | para la IA | `modelo-elegido-por-el-dueno` | sin valor por defecto en código |
| `OPENAI_BASE_URL` | 7 | no | `https://api.openai.com/v1` | |
| `AI_DAILY_LIMIT_PER_ROLE` | 7 | no | `100` | límite por rol y día |
| `AI_TIMEOUT_MS` | 7 | no | `20000` | |

## Dependencias externas y qué verificar (solo lectura primero)
- **Chatwoot** (cuenta 1, bandeja 14, `http://chatwoot:3000`): versión instalada (¿firma webhooks?), forma real de `attachments[].data_url` (¿host interno o público?), tipos de adjunto que acepta la bandeja de WhatsApp. Verifica con **mensajes al número de prueba** únicamente. El agente del POS es un usuario humano dedicado; **no** uses el usuario del bot (si no, el bot no se pausa).
- **WhatsApp**: ventana de 24 h (no plantillas); límites de tamaño por tipo (05, etapa 6).
- **n8n**: no se toca. Mensajes del bot llevan `content_attributes.umbra_bot = true`; las respuestas del POS no.
- **OpenAI**: la llave la pone el dueño en el VPS. El servidor llama por `fetch` nativo (Node 18). Define timeout, reintento limitado y manejo de 429/5xx sin filtrar el cuerpo del error al navegador.
- **Postgres**: `pos_umbra` (escritura libre del POS) y `clientes` (solo lectura/UPDATE concedido en `bot_fallos_casos`). Los tipos de `citas`/`usuarios_chatbot` se consultan, no se alteran.
- **ffmpeg**: no está en `node:18-alpine`; se instala en `server/Dockerfile`.
- **Navegadores**: `MediaRecorder` (Chrome graba `webm/opus`; Safari/iOS `audio/mp4`); `visualViewport` para el teclado; `fetch` en streaming para eventos.

## Qué agregar a `.env.example` (sin valores reales)
Los bloques de arriba, comentados, agrupados por función, con la nota «déjalo vacío para desactivar».
