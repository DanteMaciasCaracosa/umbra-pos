# 04 · Inventario de rutas y exposición del teléfono

Tabla cruda generada por script: `_rutas_generado.md` (34 rutas de `server/index.js`, con línea, teléfono en URL, menciones de teléfono, y si revisa rol). **Es una heurística, verifica a mano.** Las rutas del chat (`server/chat-routes.js`) y de Fallos (`server/bot-fallos-routes.js`) se registran aparte y no salen en esa tabla.

## Estado de partida del gerente (peligroso)
`router.use(requireAdmin)` solo exige un PIN válido. El gerente hoy puede llamar **cualquier** ruta `/api/admin/*` que no revise el rol a mano, incluidas las que reciben el teléfono en la URL:

| Ruta (bajo `/api/admin`) | Tel. en URL | Responde con teléfono | Qué debe pasar con el gerente (spec C2) |
|---|---|---|---|
| `GET /clientes` (lista y búsqueda) | no | sí | **403** (no hay base de clientes) |
| `GET /clientes/:telefono` (perfil) | **sí** | sí | **403** |
| `GET /clientes/:telefono/citas` | **sí** | sí | **403**; su historial va por id de cita (abajo) |
| `POST /clientes/:telefono/ban` · `/unban` · `/inasistencias` | **sí** | sí | **403** «pídelo a un administrador» |
| `GET /citas` | no | sí | Solo hoy +7 días; sin teléfono; solo nombre registrado; filtro `nombre` |
| `GET /citas/:id` | no | sí | Solo si la cita cae en hoy +7 días; sin teléfono; añadir historial del cliente (fecha, hora, estado) |
| `POST /citas/:id/inasistencia` | no | sí | **403** «pídelo a un administrador» |
| `POST /citas/:id/corregir-asistencia` (solo local) | no | sí | revisa rol; confirmar **solo admin** |
| `POST /citas/:id/cancelar` | no | sí | hoy usa `canCancelAppointmentForRole`; conservar la política actual, pero **sin teléfono en la respuesta** |
| `GET /waitlist` | no | probable | decisión D5 (¿el gerente la usa?). Si se queda: sin teléfono |
| `POST /visitas` · `PUT/DELETE /visitas/:ticketId` | no | sí | conservar; **sin teléfono** en la respuesta |
| `GET/PUT /api/state` | no | parcial | revisar que el estado compartido no cargue teléfonos al gerente |
| `GET /retardos` … `POST/PUT/DELETE` | no | no | conservar como hoy |
| `GET /financial-summary` | no | no | ya solo admin: dejar |
| `POST /reset-state` | no | no | ya solo admin: dejar |
| `GET /chat`, `/chat/atencion`, `/chat/:telefono`, `POST /chat/:telefono/mensajes` | **sí** | sí | **Reemplazar** para gerente por rutas por **id de cita**: `GET /chat/cita/:citaId`, `POST /chat/cita/:citaId/mensajes` (solo con cita activa **hoy** y ventana ±1 h) |
| `bot-fallos` (todas) | no | sí | ya 403 al gerente: dejar y probar |
| `/internal/*`, `/webhooks/stripe` | — | sí | **No son del navegador**: las llaman n8n/Stripe con token. Fuera del alcance del gerente, pero la prueba de recorrido debe saber excluirlas por token, no por olvido |

`POST /api/auth` (login) hoy devuelve rol y permisos: **añadir** horario (`abre/cierra`) y, si está fuera de horario, el código `fuera_de_horario`.

## Dónde el frontend usa o muestra el teléfono (conteo de menciones, aproximado)
`utils/adminApi.ts` (15: arma URLs con el teléfono), `views/ClientProfile.tsx` (13), `views/ClientChat.tsx` (9), `types/index.ts` (8), `views/CitasAdministracion.tsx` (7), `views/Citas.tsx` (7), `utils/chat.ts` (5), `views/ClientSearch.tsx` (5), `views/Waitlist.tsx` (4), `views/CitaDetail.tsx` (4), `views/ChatInbox.tsx` (4), `views/CajaHoy.tsx` (4), `views/BotFallos.tsx` y `BotFalloDetalle.tsx` (4 c/u, admin), `Chat/ChatButton.tsx` (4), `context/ChatAttentionContext.tsx` (3), `Modals/CrearTicketModal.tsx` (3), `views/CitasCaja.tsx` (1), `Modals/RegistrarProductoModal.tsx` (1).
URLs con teléfono (todas deben desaparecer para el gerente): `/clientes/${telefono}`, `/clientes/${telefono}/ban|unban|inasistencias|citas`, `/chat/${telefono}`, `/chat/${telefono}/mensajes`.

## Dónde más puede filtrarse un teléfono (no solo JSON)
- Mensajes de error y `error_code` (p. ej. «No hay cliente 521…»).
- `Content-Disposition` y nombres de archivo (descargas de adjuntos).
- Logs del servidor (`console.error` con el objeto de la petición).
- Texto dentro de mensajes del chat (el cliente a veces escribe su número) y dentro de `evidencia` de fallos.
- Notificaciones/avisos de «necesita atención» y la lista de chats (`preview`).
- Llamadas a OpenAI (contexto de los últimos 20 mensajes).
- Rutas del frontend (`#/cliente/52…`), `localStorage`.
**Defensa en capas recomendada**: (1) rutas de gerente que nunca consultan el teléfono; (2) un sanitizador final por rol que elimina campos `telefono|cliente_telefono|phone|whatsapp*` y sustituye cualquier secuencia de 10+ dígitos (también con espacios/guiones/`+`) en **todo** texto saliente al gerente, incluidos errores; (3) la prueba de recorrido (ver etapa 2).
