# Especificación del dueño (texto original, sin cambios)

> Texto pegado por Dante el 2026-12-17. Es la fuente de verdad de lo que se quiere.
> Las notas de la IA que preparó el traspaso están en los otros archivos de esta carpeta;
> donde una nota contradiga este texto, manda este texto, y se pregunta al dueño si hay duda.
> Nota de contexto: esta especificación pide una skill «frontend-design». Si tu entorno no la
> tiene, sigue su proceso a mano: plan de diseño antes de programar, bocetos, capturas y autocrítica.

---

Eres el desarrollador principal del POS de UMBRA Barbería (Morelia, México). Responde y escribe TODO en español.
Usa la skill «frontend-design» para TODO el trabajo visual y síguela al pie de la letra (plan de diseño antes de programar,
nada de estética genérica de IA, autocrítica con capturas).

══════════════════════════════════════════════════════════════════════
## A. CONTEXTO DEL PROYECTO
══════════════════════════════════════════════════════════════════════
- Proyecto: C:\Users\Dante\Desktop\UMBRA\UMBRA_WebContability
  - Frontend: React + TypeScript + Vite + Tailwind (src/App.tsx, src/context/PosContext.tsx, src/types/index.ts,
    vistas en src/components/views/, navegación en src/components/Navigation/BottomTabs.tsx,
    acceso en src/components/Auth/PinAuth.tsx, src/utils/adminAuth.ts, src/utils/adminApi.ts, src/utils/historyAccess.ts,
    estilos en src/index.css y tailwind.config.ts).
  - Backend: Node en server/ (server/index.js es la API principal; server/auth.js; módulos de inasistencias, citas, etc.).
  - Pruebas: archivos *.test.js / *.test.ts junto a cada módulo.
  - Infraestructura: docker-compose.yml, nginx.conf, deploy-*.ps1, deploy_*.py.
  - Lee primero ARQUITECTURA_COMPLETA_UMBRA.txt y DEPLOY-STEPS.md.
- Ya existe un chat con clientes dentro de la sección Clientes (se construyó antes). Revísalo completo antes de cambiar nada:
  rutas del servidor, componentes, permisos por rol (ADMINISTRADOR y GERENTE), punto rojo de «por atender» y auditoría.
- Chatbot de WhatsApp: vive en n8n y Chatwoot. NO lo modifiques. NO toques la carpeta «UMBRA ChatBot» ni nada de n8n.
  - Conversaciones en Chatwoot: cuenta 1, http://chatwoot:3000 (dentro del servidor), token por variable de entorno.
  - Mensajes del bot: content_attributes.umbra_bot = true. Las respuestas desde el POS NO llevan umbra_bot; así el bot se
    pausa 15 minutos igual que cuando un humano escribe en Chatwoot.
- Base de datos PostgreSQL «clientes»:
  - usuarios_chatbot: telefono (+521XXXXXXXXXX), nombre (el REGISTRADO por nosotros), nombre_perfil_whatsapp (el de WhatsApp),
    estado, strikes, inasistencias, etc.
  - citas: inicio, fin, status_cita (pendiente, finalizada, cancelada, inasistencia…), cliente_telefono, etc.
  - bot_fallos_casos y bot_revision_estado (ver sección I).
- Negocio: lunes a viernes, citas de 20 min de 9:00 a.m. a 5:40 p.m. (la última empieza 5:40). Corte $180, barba $80,
  ceja $40, bigote $50, rasurado $30. Av. Héroes de Nocupétaro 1904, Morelia. Zona horaria America/Mexico_City.

══════════════════════════════════════════════════════════════════════
## B. BUG URGENTE (hazlo primero)
══════════════════════════════════════════════════════════════════════
POST /internal/no-show-appeals responde 409 «La cita asociada ya no está marcada como inasistencia» aunque la cita SÍ está en
status_cita='inasistencia' (casos reales: cita 2002 y cita 2068). Por eso las apelaciones de los clientes fallan.
Encuentra la causa, corrígela, agrega una prueba que la reproduzca y explícame en dos líneas qué pasaba.

══════════════════════════════════════════════════════════════════════
## C. ROLES Y PERMISOS
══════════════════════════════════════════════════════════════════════
Dos usuarios: ADMINISTRADOR (Dante, dueño) y GERENTE (atiende en la barbería). Los permisos se definen en UNA tabla o
configuración por rol fácil de cambiar después, y TODO se valida en el SERVIDOR (no basta con ocultar botones).

### C1. ADMINISTRADOR
Acceso total, sin restricciones de horario ni ventana. Ve nombre registrado, nombre de WhatsApp y teléfono.

### C2. GERENTE — trabaja «como Uber»: solo ve lo necesario para atender la cita que tiene enfrente
- Nombre: solo el nombre REGISTRADO en nuestra base. Nunca el nombre de WhatsApp.
- Teléfono: NUNCA, en ningún lugar: pantalla, respuestas de la API, URLs, archivos descargables, mensajes de error,
  notificaciones, ni lo que se manda a OpenAI. Usa identificadores internos opacos. Haz una prueba automática que recorra
  todas las rutas que usa el gerente y falle si aparece un teléfono (cualquier secuencia de 10 o más dígitos).
- Sin base de clientes: no puede abrir la lista de clientes, ni buscar clientes, ni ver perfiles fuera de sus citas.
  Solo puede filtrar POR NOMBRE dentro de las citas que sí puede ver. Nunca por teléfono.
- Agenda: solo HOY y los próximos 7 días. Nada de días pasados. Dentro de una cita que sí puede ver, puede consultar las
  citas anteriores de ESE cliente (fecha, hora y estado; nada más).
- Inasistencias: no puede marcar, quitar ni modificar inasistencias, strikes ni baneos. Si lo intenta, el mensaje dice que
  debe pedírselo a un administrador.
  - Cambio del dueño (2026-12-18): el gerente SÍ puede corregir una inasistencia (dejar la cita como «Asistió» y registrar
    sus servicios). Marcar inasistencias y manejar baneos sigue siendo solo del administrador.
- Sin estadísticas ni secciones de administración (como hoy).
- Horario de acceso: solo de 9:00 a.m. a 7:00 p.m. (America/Mexico_City), todos los días. Fuera de ese horario no puede
  iniciar sesión; a las 7:00 p.m. su sesión se cierra sola. El servidor rechaza todo con un código claro y la app muestra una
  pantalla de «Fuera de horario» con la hora en que vuelve a abrir (no un error genérico).
- Chat con clientes: solo con clientes que tengan una cita ACTIVA HOY y solo dentro de la ventana de 1 hora antes a 1 hora
  después de la hora de esa cita (ej. cita 5:00 p.m. → de 4:00 a 6:00 p.m.). Fuera de la ventana no puede abrir la
  conversación ni enviar nada. Aplica también a ver archivos, enviar archivos y usar el asistente de IA. Si la ventana termina
  con el chat abierto, se bloquea en ese momento con un aviso.
- Pruebas de cada regla: hora de acceso (8:59, 9:00, 18:59, 19:00), ventana del chat en sus bordes, días pasados, teléfonos,
  inasistencias, búsqueda solo por nombre.

══════════════════════════════════════════════════════════════════════
## D. CAJA / CITAS DE HOY: AVISO DE QUE UN CLIENTE QUIERE ATENCIÓN
══════════════════════════════════════════════════════════════════════
La lista de citas de hoy me gusta como está; solo agrega esto:
- Si un cliente de una cita de hoy escribió algo que necesita a una persona (pidió hablar con un asesor, reportó un problema,
  o mandó un mensaje que el bot no resolvió, como «llego 5 min tarde» o «no voy a poder ir»), su cita muestra un aviso
  visible (punto rojo o lo que mejor funcione en el diseño) y un acceso directo a su chat.
- Gerente: solo cuando el cliente está dentro de su ventana. Administrador: siempre.
- Ejemplo: Diego Mendoza tiene cita a las 5:00 p.m., son las 5:02 y escribe «¿puedo llegar 5 minutos tarde?»: en la caja su
  cita se marca y con un toque se abre su chat.
- El aviso se apaga cuando alguien responde o lo marca como atendido.
- Investiga cómo detectar «Hablar con asesor» y «Reportar problema» (Chatwoot, base de datos o mensajes del bot) sin modificar
  n8n, y explícame tu decisión.

══════════════════════════════════════════════════════════════════════
## E. REDISEÑO DE LA SECCIÓN CLIENTES Y DEL DETALLE DE LA CITA
══════════════════════════════════════════════════════════════════════
Hoy se ve comprimido y genérico, sobre todo en el celular. Renueva: Agenda del día, Clientes y cola, Chats y la pantalla de
DETALLE DE LA CITA (no me gusta cómo están distribuidas la información y las acciones).
- Móvil primero (prueba a 390 px de ancho): nada apretado, objetivos táctiles de al menos 44 px, acciones principales al
  alcance del pulgar, caja de texto fija abajo, respeta el área segura del iPhone, el teclado nunca tapa lo que escribo.
- Conserva la identidad del POS (encabezado negro «UMBRA · Punto de venta»), pero que se sienta de barbería y no de plantilla.
- No me gustan los avisos tipo «Envió una queja · 18 min…» o «Pidió hablar con un asesor» con fondos pastel y bordes
  redondeados: se ven hechos con IA. Rediséñalos.
- Detalle de la cita: jerarquía clara (quién, cuándo, estado, qué hacer ahora), acciones agrupadas por importancia, versión
  para administrador y versión para gerente (sin teléfono ni acciones de inasistencia).
- ANTES de programar, entrégame el plan de diseño que pide la skill: paleta de 4–6 colores con hex, tipografías y su uso,
  bocetos ASCII de cada pantalla en móvil y en escritorio (agenda, clientes y cola, lista de chats, conversación, detalle de
  la cita para admin y para gerente, panel de fallos del bot) y qué cambiaste porque sonaba a diseño genérico.
  Espera mi visto bueno.
- Mientras construyes, toma capturas en móvil y escritorio y critícalas tú mismo antes de enseñármelas.
- Accesibilidad: foco visible con teclado, contraste suficiente, respeta «reducir movimiento».

══════════════════════════════════════════════════════════════════════
## F. CHATS: LISTA DE CONVERSACIONES (TIPO CHATWOOT)
══════════════════════════════════════════════════════════════════════
- Sin botón «Actualizar»: todo en tiempo real. Si un cliente escribe, su conversación sube al principio al momento.
  Webhook de Chatwoot → servidor del POS → navegador (Server-Sent Events o WebSocket). Valida el webhook con un secreto.
  Si se cae la conexión, consulta cada pocos segundos mientras la pestaña esté visible y reconéctate solo.
- Punto de «no leído» como en Chatwoot, con estado de leído PROPIO para cada usuario del POS. Se apaga al abrir la
  conversación.
- Filtros: Todas · Sin leer · Por atender · Atendidas.
- Buscador:
  - Administrador: teléfono (con o sin +52/521, con espacios o guiones), nombre registrado o nombre de WhatsApp, sin distinguir
    acentos ni mayúsculas.
  - Gerente: solo por nombre registrado y solo dentro de lo que puede ver.
- Nombres: el administrador ve claro el nombre registrado y el de WhatsApp (si son iguales, uno; si no hay registro, dilo).
  El gerente solo ve el registrado.
- «Por atender»: botón para marcarla como atendida sin responder. Guarda quién y cuándo, y permite deshacer. Responder también
  la marca como atendida.

══════════════════════════════════════════════════════════════════════
## G. CHATS: DENTRO DE LA CONVERSACIÓN
══════════════════════════════════════════════════════════════════════
- Historial completo: cliente, bot y equipo distinguidos visualmente, con fecha y hora. Los botones y listas del bot se ven
  como texto legible. «Cargar mensajes anteriores» para historiales largos.
- Ver todo lo que manda el cliente: imágenes (se abren en grande), videos y audios con reproductor, stickers, documentos
  (descargar) y ubicaciones. Los archivos pasan por el servidor del POS, que valida sesión, rol y ventana; el navegador nunca
  ve el token de Chatwoot. Carga diferida.
- Enviar imágenes, videos, documentos y notas de voz grabadas desde el celular, con vista previa antes de enviar.
  - Audios para WhatsApp: ogg/opus, mp3, aac, amr o m4a. Chrome graba en webm, así que convierte en el servidor (ffmpeg) a
    ogg/opus. Safari graba en m4a.
  - Respeta los límites de tamaño de WhatsApp y muestra un error claro si se pasan.
- Ventana de 24 horas de WhatsApp: fuera de ella no se puede enviar. Avisa claro (hasta cuándo estaba abierta) y deshabilita
  el envío. No mandes plantillas.
- Si el cliente no tiene conversación todavía, estado vacío claro.

══════════════════════════════════════════════════════════════════════
## H. ASISTENTE DE REDACCIÓN CON IA (IGUAL AL DE CHATWOOT)
══════════════════════════════════════════════════════════════════════
Botón ✨ junto a la caja de texto. Al tocarlo abre un menú con:
  1. Mejorar respuesta: reescribe lo que escribí más claro y natural, sin cambiar lo que digo ni inventar datos.
  2. Cambiar tono ▸ Profesional · Casual · Directo · Seguro · Amable.
  3. Corregir ortografía y gramática: solo corrige, no reescribe.
  4. Sugerir una respuesta: propone una respuesta según los últimos mensajes (funciona aunque la caja esté vacía).
  5. Resumir la conversación: resumen corto en un panel, sin tocar lo que estoy escribiendo.
  6. Preguntar a la IA: campo libre («hazlo más corto», «agrega que llegue 5 min antes»).
Comportamiento:
- El resultado aparece como vista previa con «Usar», «Editar» y «Descartar». Nunca reemplaza mi texto sin que acepte, nunca
  envía solo, y «Deshacer» regresa a mi texto original.
- Lo hace el servidor del POS con OpenAI (OPENAI_API_KEY por variable de entorno; agrégala a .env.example). El navegador nunca
  ve la llave.
- Español de México, trato de «tú» salvo que el cliente hable de «usted». Pásale al modelo los datos del negocio que sí son
  ciertos (sección A) y prohíbele inventar horarios, precios o confirmar citas.
- Contexto: los últimos 20 mensajes. Para el gerente solo funciona dentro de su ventana, y nunca se envían teléfonos a OpenAI.
- Indicador de carga, error claro si falla y límite de uso por usuario para controlar el costo.
- En celular el menú se abre como hoja inferior, fácil de usar con el pulgar.

══════════════════════════════════════════════════════════════════════
## I. PANEL «FALLOS DEL BOT» (SOLO ADMINISTRADOR)
══════════════════════════════════════════════════════════════════════
Un monitor en n8n revisa cada hora las conversaciones del bot (reglas + IA) y guarda cada fallo. Las tablas YA existen; no
cambies su estructura ni toques n8n:
- bot_fallos_casos: id, ocurrio_en, conversacion_id (Chatwoot), cliente_nombre, cliente_telefono, origen (regla|ia|regla+ia),
  tipo, gravedad (alta|media|baja), resumen, pidio_cliente, hizo_bot, causa_probable, arreglo_propuesto, cliente_pendiente,
  evidencia (jsonb: [{id,hora,de:'cliente'|'bot'|'humano'|'sistema',texto}]), estado (nuevo|descartado|resuelto_a_mano|
  enviado_ia|arreglado), decidido_por, decidido_en, nota, ia_estado (en_cola|trabajando|pruebas_fallaron|desplegado|
  revertido|error), ia_detalle, ia_actualizado_en, ia_commit_url, desplegado_en.
- bot_revision_estado (id='revision_horaria'): revisado_hasta, ultima_corrida, ultimo_resultado (jsonb con conversaciones,
  casos_detectados, casos_nuevos, errores_ia).
El proceso que corrige el bot y lo sube a producción lo construye otra persona: tú solo cambias el estado del caso y muestras
su avance.
Qué construir (el gerente no ve la sección ni puede llamar sus rutas; recibe 403):
1. Resumen arriba: casos nuevos, de gravedad alta, clientes que siguen sin atender, cuándo fue la última revisión y cuántas
   conversaciones revisó. Si la última revisión tiene más de 2 horas, aviso de que el monitor podría estar detenido.
2. Lista de casos, los nuevos y graves primero, con filtros por estado y gravedad. Punto rojo en la navegación cuando haya
   casos nuevos de gravedad alta o con cliente pendiente.
3. Detalle del caso, para entenderlo rápido: qué pidió el cliente, qué hizo el bot, por qué pasó, qué se propone corregir y la
   evidencia como conversación (burbujas cliente / bot / equipo). Botón para abrir el chat del cliente.
4. Acciones:
   - «Descartar» y «Resuelto a mano» (con nota opcional): cambian estado, decidido_por y decidido_en.
   - «Corregir y desplegar»: pide confirmación («La IA corregirá el bot y, si todas las pruebas pasan, lo subirá a
     producción») y pone estado='enviado_ia', ia_estado='en_cola', ia_actualizado_en=now(). No se puede pedir dos veces.
   - Avance en vivo (ia_estado e ia_detalle); al terminar, enlace a ia_commit_url y hora de desplegado_en. Si quedó en
     pruebas_fallaron, revertido o error, explícalo en lenguaje claro y permite reintentar.
5. Se actualiza solo (SSE o consulta cada 15 s mientras la pestaña esté visible).

══════════════════════════════════════════════════════════════════════
## J. REGLAS DE TRABAJO
══════════════════════════════════════════════════════════════════════
- Auditoría: quién respondió, marcó como atendida, envió archivos, usó la IA, cambió un caso de fallo o fue bloqueado por
  horario/ventana.
- Privacidad: no escribas teléfonos ni mensajes de clientes en logs ni commits. Secretos solo por variables de entorno
  (documéntalas en .env.example con valores de ejemplo).
- Pruebas: permisos de cada rol, ausencia de teléfonos para el gerente, horario y ventana, búsqueda (teléfono/nombres/acentos),
  leído por usuario, marcar como atendida, aviso de atención en la caja, conversión de audio, ventana de 24 h, que las
  respuestas no lleven umbra_bot, asistente de IA (nunca envía solo, no cambia el texto sin aceptar, no envía teléfonos) y panel
  de fallos (403 para gerente, estados válidos). Corre TODA la suite y que siga pasando.
- Envíos reales SOLO a mi número de prueba +5214431313805. Nunca le escribas a un cliente real durante el desarrollo.
- Si algo cambia el alcance o tiene riesgo, pregúntame antes.

══════════════════════════════════════════════════════════════════════
## K. ORDEN DE TRABAJO (un commit claro por etapa)
══════════════════════════════════════════════════════════════════════
  0. Explora y dame un plan corto (archivos, de dónde sale cada dato, cómo pruebas). Espera mi visto bueno.
  1. Bug de apelaciones (sección B).
  2. Permisos del gerente (sección C) con sus pruebas.
  3. Plan de diseño (sección E) → espera mi visto bueno.
  4. Caja con aviso de atención (sección D).
  5. Lista de chats en tiempo real, filtros, búsqueda, leído y atendido (sección F).
  6. Conversación: multimedia y envío de archivos y audios (sección G).
  7. Asistente de redacción con IA (sección H).
  8. Rediseño de agenda, clientes y cola, y detalle de la cita (sección E).
  9. Panel «Fallos del bot» (sección I).

══════════════════════════════════════════════════════════════════════
## L. DESPLIEGUE Y ENTREGA
══════════════════════════════════════════════════════════════════════
- NO despliegues a producción hasta que yo te lo pida. Cuando te lo pida: avísame antes y después, respalda lo necesario
  (base de datos y código) y dime exactamente cómo regresar atrás si algo falla.
- Al terminar cada etapa y al final: archivos creados o modificados, resultado de las pruebas, variables de entorno nuevas,
  capturas en móvil (como administrador y como gerente), cómo usarlo desde el celular y qué quedó pendiente.

## Criterio de «terminado»
- El gerente nunca ve un teléfono, solo entra de 9 a 7, solo ve hoy y 7 días, no toca inasistencias, y solo chatea con
  clientes de hoy dentro de ±1 hora de su cita.
- La lista de chats se actualiza sola, con no leídos, filtros, búsqueda y «marcar como atendida».
- Puedo ver y mandar imágenes, videos, documentos y audios, y mejorar mi texto con IA antes de enviarlo.
- La caja marca a los clientes que piden atención y lleva directo a su chat.
- El detalle de la cita y toda la sección Clientes se ven bien y cómodos en el celular.
- El panel de fallos muestra los casos con su explicación y deja pedir «Corregir y desplegar».
- Todas las pruebas pasan y no se rompió nada existente.
