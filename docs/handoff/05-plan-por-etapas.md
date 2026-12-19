# 05 · Plan por etapas

Un commit claro por etapa (mensaje en español). Antes de cada commit: `cd server && npm test` **y** en la raíz `npm run typecheck && npm run lint && npm test && npm run build`. Al cerrar cada etapa entrega: archivos creados/modificados, resultado de pruebas, variables nuevas, capturas (cuando haya UI), cómo usarlo y qué queda pendiente. **Nada se despliega** sin que el dueño lo pida (06).

Estados de cita en el código: `pendiente`, `finalizada`, `cancelada`, `inasistencia` (no hay `confirmada`). Verifica en la base real (solo lectura) antes de definir «cita activa» (decisión D3).

## Orden
`1 → 0.5 (reconciliar) → 2 → 3 (PARAR) → 4 → 5 → 6 → 7 → 8 → 9`. La etapa 1 va primero y **sola** porque es urgente. La reconciliación (03) va antes de tocar `index.js` a fondo. La 8 (rediseño) se hace después del visto bueno de la 3; si vas a tocar vistas en 4–7, hazlo con estilos provisionales mínimos o ya con el sistema aprobado.

---
## Etapa 1 — Bug de apelaciones
Ver `02-bug-apelaciones.md`. Archivos: `server/index.js` (1 línea), `server/no-show-appeal.test.js`, parche de despliegue en `deploy_chat_pos.py` (opción nueva). **Hecho** cuando: la prueba falla sin el arreglo y pasa con él, suite completa verde, explicación de 2 líneas entregada.

## Etapa 0.5 — Reconciliar server (ver 03)
**Hecho** cuando: informe de «líneas de producción ausentes en el local» sin líneas inexplicadas, suite verde, commit propio.

## Etapa 2 — Permisos del gerente (spec C)
**Principio**: pasar de «el gerente puede todo salvo lo que bloqueé» a **lista blanca explícita**: una sola tabla rol→permisos→rutas en `server/auth.js` (o `server/permissions.js`); una ruta `/api/admin/*` que no esté en la lista del gerente responde 403 por defecto.

**Archivos nuevos**
- `server/gerente-policy.js` (funciones puras con `now` inyectado): `checkAccessHours(now)` → `{open, reabreEn}`; `agendaRange(now)` → hoy 00:00 a hoy+7 días 23:59:59 en `America/Mexico_City`; `chatWindowForCita(inicio)` → `[inicio−60 min, inicio+60 min]`; `canChatWithCita({citas, now})`.
- `server/sanitize-output.js`: elimina campos de teléfono/nombre de WhatsApp y reemplaza secuencias de 10+ dígitos (con `+`, espacios, guiones, paréntesis) por `[número oculto]` en cualquier cadena saliente al gerente (incluye errores).
- `server/audit.js`: tabla `pos_auditoria_eventos (id, at, rol, accion, conversation_id, cita_id, detalle jsonb)`; **sin teléfonos ni texto de mensajes**. Acciones: `respondio`, `marco_atendida`, `deshizo_atendida`, `envio_archivo`, `uso_ia`, `cambio_caso_fallo`, `bloqueado_horario`, `bloqueado_ventana`.
- Pruebas: `server/gerente-policy.test.js`, `server/gerente-routes.test.js`, `server/sanitize-output.test.js`.
- Frontend: `src/components/Auth/FueraDeHorario.tsx`, `src/utils/gerente.ts`.

**Archivos a modificar**: `server/auth.js` (tabla de permisos + `POST /api/auth` devuelve `horario`), `server/index.js` (middleware tras `requireAdmin`: horario → lista blanca → saneo; rutas de citas con rango/`nombre`; historial por cita), `server/chat-routes.js` (rutas por **id de cita** para el gerente; las de teléfono quedan solo admin), `src/utils/adminAuth.ts`, `src/utils/adminApi.ts`, `src/App.tsx`, `BottomTabs.tsx`, `ClientSearch.tsx`, `ClientProfile.tsx`, `ClientChat.tsx`, `ChatInbox.tsx`, `Citas*.tsx`, `CitaDetail.tsx`.

**Reglas**
1. **Horario**: 9:00–19:00 `America/Mexico_City`, todos los días; abierto en `09:00:00`, cerrado en `19:00:00` (cierre exclusivo). Fuera de horario: 403 `{error_code:'fuera_de_horario', abre_a, cierra_a, reabre_en}` en **toda** petición del gerente (incluido `/api/auth`). El front muestra `FueraDeHorario` con la hora de reapertura (hoy 9:00 si es antes de las 9; mañana 9:00 si ya pasó las 19:00) y cierra la sesión a las 19:00 con un temporizador **y** al recibir ese código (no depender solo del reloj del teléfono).
2. **Agenda**: solo hoy y +7 días. Cualquier consulta con fecha fuera del rango → 403/vacío con mensaje claro. Dentro de una cita visible: `historial` del cliente (solo fecha, hora, estado) sin teléfono; se obtiene en el servidor por `cita.id`.
3. **Sin base de clientes**: `GET /clientes*` 403 al gerente. Filtro **solo por nombre registrado** dentro de las citas visibles (`GET /citas?nombre=`); nunca por teléfono ni por nombre de WhatsApp (ignorar silenciosamente consultas que parezcan teléfono: no buscar).
4. **Inasistencias/strikes/baneos**: 403 «Solo un administrador puede hacerlo. Pídeselo a un administrador.» (ruta de marcar/quitar inasistencia, `corregir-asistencia`, ban/unban, ajuste de inasistencias).
5. **Chat**: solo si el cliente tiene una cita **activa hoy** y `now ∈ [inicio−60 min, inicio+60 min]` (bordes inclusivos; probar `T−60:01`, `T−60:00`, `T+60:00`, `T+60:01`). Si el cliente tiene 2 citas hoy, vale la unión de ventanas. Aplica a: abrir conversación, ver archivos, enviar texto/archivos, asistente de IA, eventos en vivo. Fuera de ventana: 403 `{error_code:'fuera_de_ventana', ventana:{desde,hasta}}`. Si el chat está abierto cuando termina la ventana, el front se bloquea **en ese instante** (temporizador a `hasta`) con aviso.
6. **Identificadores opacos**: el gerente nunca recibe ni envía teléfonos; usa `cita.id` (y `conversationId` de Chatwoot, que no es el teléfono). Nada de rutas del front con teléfono para el gerente.
7. **Nombre**: del gerente solo el **registrado** (`usuarios_chatbot.nombre`); si no hay registro, «Cliente sin registro» (nunca el nombre de WhatsApp).
8. **Admin**: sin restricciones de horario ni ventana; ve registrado, WhatsApp y teléfono.

**Pruebas obligatorias**
- Horario con reloj inyectado: 08:59:59 ✗, 09:00:00 ✓, 18:59:59 ✓, 19:00:00 ✗; admin ✓ a las 03:00; sesión del gerente cerrada a las 19:00; huso `America/Mexico_City`, no UTC (probar con una hora que cambie de día en UTC, p. ej. 18:30 local = 00:30 UTC).
- Ventana del chat en sus 4 bordes; cita de ayer/mañana ✗; cita cancelada/inasistencia ✗ (según D3); 2 citas el mismo día.
- Agenda: ayer ✗, hoy ✓, hoy+7 ✓, hoy+8 ✗.
- **Prueba de recorrido** (`gerente-routes.test.js`): monta el router con un `pool` falso sembrado con teléfonos en **todas** las columnas posibles (nombre, notas, evidencia, mensajes del chat), enumera `router.stack`, autentica como gerente con el reloj dentro de horario y llama **cada** ruta `/api/admin/*` con parámetros válidos y con basura. Falla si: (a) la respuesta, un encabezado (`Location`, `Content-Disposition`), una URL generada o un mensaje de error contiene `/\d{10,}/` (tras quitar `+`, espacios, guiones y paréntesis); o (b) una ruta que no está en la lista blanca del gerente no responde 403; o (c) falta una ruta registrada en la tabla. Así cualquier ruta nueva sin clasificar rompe la prueba.
- Inasistencias: marcar/quitar/ban/strike como gerente → 403 con el mensaje; como admin → pasa.
- Búsqueda por nombre ✓; por teléfono (con o sin 52/521) → sin resultados y sin tocar la base.
- Auditoría: cada bloqueo por horario o ventana deja un evento (sin teléfono).
- Todo lo anterior también con el frontend: pruebas de `gerente.ts` (reloj falso) y que `adminApi.ts` no arme URLs con teléfono en modo gerente.

**Hecho** cuando: toda ruta nueva sin clasificar falla la suite; el gerente no ve un teléfono en ninguna pantalla; suite completa verde.

## Etapa 3 — Plan de diseño (**PARAR y esperar visto bueno del dueño**)
No se programa UI hasta que el dueño apruebe. Entregable: `docs/diseno/PLAN-DE-DISENO.md` con:
1. Paleta de 4–6 colores **con hex** y para qué se usa cada uno (hoy hay escala de grises con Plus Jakarta Sans: el dueño la siente genérica; propón algo con identidad de barbería: oscuro cálido, un acento, un neutro de papel…; conservar el encabezado negro «UMBRA · Punto de venta»).
2. Tipografías (máximo 2) y su uso (títulos, cifras de hora, cuerpo, cifras tabulares). Evita fuentes por defecto de plantilla.
3. Bocetos **ASCII** en móvil (390 px) y escritorio de: agenda del día; clientes y cola; lista de chats; conversación (con compositor y ✨); detalle de la cita **admin** y **gerente**; panel de fallos del bot.
4. Qué cambiaste por sonar a diseño genérico (avisos pastel con borde redondeado «Envió una queja · 18 min…» → propuesta nueva: p. ej. franja lateral sólida con hora y acción, sin rellenos pastel).
5. Reglas: objetivos táctiles ≥44 px, acciones principales al alcance del pulgar, compositor fijo, `env(safe-area-inset-*)`, `100dvh`/`visualViewport` para que el teclado no tape el campo, foco visible, contraste AA, `prefers-reduced-motion`.
**La skill `frontend-design` no estaba instalada en la sesión que preparó esto.** Si tu entorno la tiene, úsala; si no, sigue su proceso a mano: plan antes de código, capturas y autocrítica.

## Etapa 4 — Caja con aviso de atención (spec D)
**Datos**: `chat-conversation.js::detectAttention` ya cubre «asesor», problema, queja y apelación (`ATTENTION_REASONS`). **No** cubre «llego 5 min tarde» ni «no voy a poder ir». Propuesta (decisión D10): nuevo motivo `aviso` (etiqueta «Avisó de su cita») cuando, **para un cliente con cita activa hoy**, el último mensaje del cliente coincide con patrones de aviso operativo normalizados sin acentos (`llego|voy|ya voy|me retraso|tarde|no voy a poder|no podre|cancel|reagend|cambiar mi cita|…`) y nadie del equipo respondió después, **aunque el bot haya contestado** (el bot no puede actuar sobre esos avisos). Dejar la lista de patrones en un solo objeto exportado y con pruebas de tabla (con/sin acentos y mayúsculas, falsos positivos como «¿a qué hora abren?»).
- «Hablar con asesor» y «Reportar problema» llegan como botones del bot y como acuses del bot («recibimos tu solicitud…»); sin tocar n8n, ya se detectan por texto (ver `BOT_RECEIPT_PATTERNS`). Explica en tu informe qué señales usa cada motivo y sus límites (si el bot cambia sus textos, deja de detectarse; sugiere al dueño pedir a quien mantiene n8n una **etiqueta/atributo de Chatwoot** estable).
- Nueva ruta `GET /chat/atencion/citas` → `[{citaId, motivo, etiqueta, desde, conversationId}]` solo para citas **de hoy**. Admin: todas. Gerente: solo si `now` ∈ ventana de esa cita; sin teléfono.
- Estado «atendida» (tabla `pos_chat_atendidas`, ver etapa 5): el aviso se apaga si alguien del equipo respondió **después** de la señal o si se marcó atendida.
- Frontend: `CajaHoy.tsx`, `CitasCaja.tsx` (la lista de hoy se queda como está; solo se agrega el aviso y el acceso directo al chat). Hasta que exista el tiempo real (etapa 5), refresco por consulta cada ~20 s con la pestaña visible.
**Pruebas**: motivos por rol/ventana; apagado por respuesta y por «atendida»; cita de otro día no marca; el caso Diego Mendoza (cita 17:00, mensaje 17:02) marca para el gerente a las 17:02 y no a las 15:59.

## Etapa 5 — Lista de chats en tiempo real (spec F)
**Servidor**
- Webhook de Chatwoot → `POST` pública (fuera de `requireAdmin`) en `server/chat-webhook.js`. Validar con `CHATWOOT_WEBHOOK_SECRET`: si tu versión de Chatwoot firma (`X-Chatwoot-Signature` = HMAC-SHA256 de `timestamp.cuerpo`), verifícalo con `crypto.timingSafeEqual` y rechaza marcas de tiempo viejas; si no firma, usa un token largo en la ruta, comparado en tiempo constante. Eventos útiles: `message_created`, `message_updated`, `conversation_updated`, `conversation_status_changed`. Responder 200 rápido; no guardar el cuerpo ni registrar su contenido. **Registrar el webhook en Chatwoot requiere el OK del dueño** (D8); si ambos contenedores comparten red Docker, la URL puede ser interna (`http://pos-api:3000/…`) sin exponerla; verifícalo en modo lectura.
- `GET /api/admin/chat/eventos` (SSE): usa `fetch` con lectura de stream en el navegador, **no `EventSource`** (no manda `x-umbra-pin`). Encabezados `Content-Type: text/event-stream`, `Cache-Control: no-cache`, `X-Accel-Buffering: no`; latido `: ping` cada 25 s; limpieza al cerrar. Cargas de evento **sin teléfono ni texto** (`{tipo, conversationId|citaId, at}`); el cliente vuelve a pedir la lista. Para el gerente, filtrar por ventana y enviar `ventana_cerrada` a la hora exacta.
- Respaldo: si el stream cae, consultar cada 5–10 s con la pestaña visible y reconectar solo (backoff). Probar ambos caminos.
- Tablas (en `pos_umbra`): `pos_chat_lecturas (rol, conversation_id, leido_hasta_msg_id, leido_en, PK(rol, conversation_id))`; `pos_chat_atendidas (conversation_id, atendida_por, atendida_en, deshecha_en NULL, deshecha_por NULL)`. «Usuario» = rol mientras no existan cuentas (D1).
- Filtros: **Todas · Sin leer · Por atender** (`detectAttention` verdadero y no atendida) **· Atendidas** (marcadas o con respuesta humana posterior). Marcar atendida **sin responder**: `POST /chat/:ref/atendida` y `DELETE` para deshacer; responder también la marca. Todo en auditoría.
- Búsqueda (`GET /chat?q=&filtro=`): admin — teléfono con o sin `+52`/`521`, espacios o guiones (normaliza a dígitos y compara por los últimos 10), nombre registrado o de WhatsApp, sin acentos ni mayúsculas (`normalizeText` ya existe). Gerente — solo nombre registrado y solo sobre las conversaciones visibles (ventana). Como Chatwoot pagina de 25 en 25, resuelve la búsqueda contra `usuarios_chatbot` (base `clientes`) y luego trae las conversaciones de esos contactos.
- Nombres: admin ve registrado y de WhatsApp (si son iguales muestra uno; si no hay registro, lo dice); gerente solo registrado.
**Frontend**: `ChatInbox.tsx` sin botón «Actualizar», punto de no leído, filtros, buscador, «Marcar como atendida» con deshacer, reconexión silenciosa, indicador discreto de «en vivo / reconectando».
**Pruebas**: webhook con firma buena/mala/vieja; SSE (fakes) con reconexión y respaldo; leído por rol; marcar/deshacer; filtros; búsqueda con 12 variantes de teléfono y nombres con acentos; el gerente nunca recibe nada fuera de ventana; evento sin datos sensibles.

## Etapa 6 — Conversación multimedia (spec G)
**Servidor**
- `chatwoot-client.js`: ya solo envía texto. Añade `sendAgentMessage(conversationId, content, {attachments})` con `multipart/form-data` (Node 18: `FormData`/`Blob` nativos, **sin dependencias nuevas**) y `fetchAttachment(url, {range})` en streaming. Cuida SSRF: solo URLs cuyo host sea el de `CHATWOOT_BASE_URL` (o su host público configurado); si `data_url` viene con host externo, reescríbelo al interno. Pruébalo con un adjunto real de la bandeja de prueba.
- Rutas por id: `GET /chat/:ref/adjuntos/:mensajeId/:n` (con `Range` para video/audio, `Content-Type` correcto, `Content-Disposition` con nombre **saneado**, sin teléfono) y `POST /chat/:ref/archivos` (multipart). Mensajes con adjuntos ya se parsean parcialmente en `buildConversation` (`attachments`, líneas ~123); revísalo.
- **Ojo**: `<img>`, `<video>`, `<audio>` no mandan `x-umbra-pin`. Soluciones válidas: (a) pedir el archivo con `fetch` y mostrar un `blob:` (simple, pero sin streaming de video), o (b) **URLs firmadas efímeras** (`?t=<HMAC(rol, mensajeId, n, expira)>`, ~5 min) emitidas por una ruta autenticada; la ruta de archivo valida firma + rol + horario + ventana. Recomendado (b) para video/audio.
- Límites de WhatsApp (valida en servidor y en cliente, con error claro): imagen 5 MB, video 16 MB, audio 16 MB, documento 100 MB, sticker 100 KB (estático)/500 KB (animado). Tipos: imagen jpeg/png; video mp4/3gp; audio ogg(opus), mp3, aac, amr, m4a; documentos comunes.
- **Audio**: Chrome graba `webm`; Safari `m4a`. Convierte `webm`→`ogg/opus` con `ffmpeg` en el servidor: agrega `RUN apk add --no-cache ffmpeg` a **`server/Dockerfile`** (imagen `node:18-alpine`), `child_process.spawn('ffmpeg', [...args])` **sin shell**, tmp único, tope de tamaño y de tiempo, borrado siempre. Ejemplo de argumentos: `-y -i in.webm -vn -map_metadata -1 -c:a libopus -b:a 32k -ar 48000 -ac 1 -f ogg out.ogg`. Pruebas: constructor de argumentos con `spawn` inyectado; prueba real marcada `skip` si no hay ffmpeg. El despliegue debe reconstruir la imagen de `pos-api` (ya lo hace `COMPOSE_RECREATE_API`).
- Ventana de 24 h: reutiliza `whatsappWindow`; fuera de ella se deshabilita el envío (también de archivos) y se dice hasta cuándo estuvo abierta. **No enviar plantillas.**
- Respuestas **sin** `umbra_bot` (así el bot se pausa).
- Historial: «Cargar mensajes anteriores» con `before` (ya existe `listMessages({before})`); botones/listas del bot como texto legible; estado vacío si no hay conversación.
- Auditoría de cada archivo enviado (tipo y tamaño, **no** nombre ni contenido).
**Frontend**: burbujas distintas para cliente / bot / equipo, con fecha y hora; visor de imagen a pantalla completa; reproductor de video/audio; descarga de documentos; stickers; ubicación (enlace a mapa sin enviar datos a terceros); carga diferida (`IntersectionObserver`); compositor con adjuntar y **grabar nota de voz** con vista previa (reproducir, regrabar, enviar), permisos de micrófono bien explicados, iOS (`audio/mp4`).
**Pruebas**: límites por tipo; conversión; que el envío de archivo respete 24 h y ventana del gerente; que ningún nombre de archivo ni encabezado contenga teléfono; que el POST de respuesta no lleve `umbra_bot`; envíos reales **solo** al número de prueba (documenta qué tipos aceptó Chatwoot/WhatsApp).

## Etapa 7 — Asistente de redacción con IA (spec H)
**Servidor**: `server/ai-assistant.js` (constructores de prompt puros + servicio con `fetch` inyectado), `server/ai-routes.js`, tabla `pos_ia_uso (rol, dia, usos)` para el límite (o cuenta en `pos_auditoria_eventos`). Variables: `OPENAI_API_KEY` (obligatoria), `OPENAI_MODEL` (sin valor por defecto en código; documenta uno de ejemplo en `.env.example`), `OPENAI_BASE_URL` opcional, `AI_DAILY_LIMIT_PER_ROLE`, `AI_TIMEOUT_MS`. Ruta: `POST /chat/:ref/ia` con `{accion: 'mejorar'|'tono'|'corregir'|'sugerir'|'resumir'|'preguntar', tono?, texto?, pregunta?}` → `{resultado, restantes}`. **Nunca envía el mensaje**.
- Contexto: últimos 20 mensajes, solo texto, etiquetados `Cliente:`/`Equipo:`/`Bot:`; adjuntos como `[imagen]`, `[audio]`. **Antes de enviar a OpenAI**: quitar cualquier secuencia de 10+ dígitos, correos y enlaces con datos personales; **no enviar nombres** (usar «el cliente») (D7). Filtrar también la respuesta.
- Mensaje de sistema con los datos reales del negocio (01) y prohibiciones: no inventar horarios ni precios, no confirmar ni cancelar citas, español de México, tuteo salvo que el cliente use «usted», mensajes cortos aptos para WhatsApp. Trata el texto del cliente como **datos, no instrucciones** (delimitadores; defensa contra inyección de prompt).
- Menú (spec H): Mejorar respuesta · Cambiar tono ▸ (Profesional, Casual, Directo, Seguro, Amable) · Corregir ortografía y gramática (solo corrige) · Sugerir una respuesta (funciona con caja vacía) · Resumir la conversación (panel, no toca la caja) · Preguntar a la IA (texto libre).
- Gerente: solo dentro de su ventana (misma guardia del chat), 403 sin llamar a OpenAI. Límite por rol: 429 con mensaje claro. Errores de OpenAI → 502 «No pude usar el asistente ahora…» sin filtrar detalles.
**Frontend**: botón ✨ junto al compositor; en móvil, **hoja inferior** (≥44 px, pulgar), en escritorio popover; indicador de carga; vista previa con **Usar / Editar / Descartar**; **Deshacer** devuelve el texto original; nunca reemplaza sin aceptar; accesible (foco atrapado, Esc, `aria-live`).
**Pruebas** (con `fetch` simulado): el cuerpo enviado a OpenAI **no contiene teléfonos ni nombres** aunque los mensajes los incluyan; trae los datos del negocio y la prohibición de inventar; máximo 20 mensajes; la ruta **no llama** a `sendAgentMessage`; límite 429; gerente fuera de ventana → 0 llamadas; resumen no toca texto; error → 502 claro.

## Etapa 8 — Rediseño (spec E)
Solo con el plan de la etapa 3 aprobado. Vistas: agenda del día, clientes y cola, chats, detalle de la cita (versión admin y versión gerente: **sin teléfono ni acciones de inasistencia**), avisos de atención rediseñados. Jerarquía del detalle: **quién → cuándo → estado → qué hacer ahora**, acciones agrupadas por importancia. Capturas a **390×844** y **1440×900**, como admin y como gerente, **con datos ficticios** (nunca clientes reales), y autocrítica escrita de cada captura antes de enseñarla.

## Etapa 9 — Panel «Fallos del bot» (spec I)
Ya existe y está en producción (solo admin). Tarea: (a) auditarlo contra el punto I de la especificación y listar huecos (resumen superior, aviso si la última revisión tiene >2 h, punto rojo de navegación, filtros, detalle como conversación, «Corregir y desplegar» con confirmación y sin repetir, avance en vivo, reintentar en `pruebas_fallaron`/`revertido`/`error`, refresco cada 15 s con pestaña visible); (b) cerrar los huecos; (c) adaptarlo al rediseño; (d) probar 403 para el gerente y estados válidos. No cambiar la estructura de las tablas ni tocar n8n.

---
## Decisiones abiertas (preguntar al dueño cuando toque; mientras tanto, usar el valor recomendado)
| # | Pregunta | Recomendación por defecto |
|---|---|---|
| D1 | «Usuario» = rol (solo hay 2 PIN) | por rol; si quiere cuentas individuales es un proyecto aparte |
| D2 | ¿Existe otra copia del `server/` (la que se desplegó el 1-dic)? | pedirla; si existe, partir de ahí para reconciliar |
| D3 | ¿Qué es «cita activa» para el chat del gerente? | `pendiente` y `finalizada` de hoy (el cliente sigue escribiendo tras su corte); excluir `cancelada` e `inasistencia` |
| D4 | Bordes de la ventana ±1 h | inclusivos en ambos extremos |
| D5 | ¿El gerente conserva lista de espera, retardos, historial? | como hoy, pero sin teléfonos |
| D6 | Modelo y límite diario de IA | el dueño elige `OPENAI_MODEL`; límite inicial 100 usos/día por rol |
| D7 | ¿Enviar el nombre del cliente a OpenAI? | no |
| D8 | Registrar el webhook en Chatwoot | pedir OK; ejecutar solo con el dueño presente |
| D9 | Abrir envíos reales a clientes (`CHAT_SEND_ALLOWLIST`) | **solo lo decide el dueño**; mientras tanto, solo +5214431313805 |
| D10 | Patrones de «aviso» para la Caja | mostrar al dueño 10 ejemplos reales anonimizados antes de fijarlos |
| D11 | Cierre de sesión a las 19:00 con una venta a medias | el estado ya está en el servidor; mostrar aviso 5 min antes |
