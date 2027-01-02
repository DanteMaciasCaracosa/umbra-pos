# 06 · Despliegue y reversa

> **Nada se despliega hasta que el dueño lo pida con sus palabras.** Cuando lo pida: (1) avísale **antes** qué se va a tocar, qué respaldo se hace y cómo se regresa; (2) despliega; (3) avísale **después** con lo verificado y el comando exacto de reversa.

## Datos fijos
- VPS `72.62.162.186`, usuario `admin`, carpeta `/var/www/pos-umbra`, sitio `https://admin.umbrabarbershop.com`. Contenedores `pos-api` (Node), `pos-umbra` (nginx con `dist/`) y la base en el contenedor `stack-postgres-1`.
- **La clave SSH la escribe el dueño en su terminal.** Nunca la pidas por chat, no la guardes, no la pongas en archivos ni en comandos. Lo mismo con las palabras de confirmación (`desplegar`, `otorgar`): las escribe él.
- Herramienta existente: `deploy_chat_pos.py` (Python + `paramiko`). Cada opción hace: verificación previa en solo lectura → respaldo en `/var/www/pos-umbra/backups/<nombre>_<fecha>` → cambio → verificación pública → **reversa automática** si falla la verificación.

## Publicado ahora: Citas minimalista y papel higiénico en blanco (2-ene-2027, 08:07)

- Citas sin leyenda de colores ni líneas punteadas o rayadas: las citas son bloques planos con su color; «Libre» y las horas apartadas son solo texto.
- El papel higiénico vuelve a blanco (única excepción a «todo objeto en negro»).
- Solo cambia la app. Regresar: `/home/admin/pos-backups/nuevo_20270102_140739/regresar.sh`.

## Publicado antes: Citas con huecos libres y colores del calendario (2-ene-2027, 02:19)

- Citas muestra el día hora por hora: cada cita con el color que tiene en Google Calendar, las horas apartadas y los huecos «Libre» (lunes a viernes, 9:00 a 5:40 cada 20 minutos, igual que el asistente).
- Servidor: `agenda.js` (nuevo), 4 líneas en `index.js` y el permiso en `auth.js`. n8n: flujo aparte «POS: agenda del día (solo lectura)» (`docs/handoff/n8n_agenda.py`; `--apagar` lo desactiva). Si no responde, Citas muestra solo las citas.
- Al gerente no se le informan los colores de confirmación ni teléfonos de los títulos.
- Regresar la app: `/home/admin/pos-backups/nuevo_20270102_081904/regresar.sh`. Regresar el servidor: `/home/admin/pos-backups/agenda1_20270102_081445/regresar.sh`. Primero la app y después el servidor.

## Publicado antes: todo objeto en negro y borrar movimientos (2-ene-2027, 02:04)

- Imágenes de insumos y herramientas totalmente negras (regla en `CLAUDE.md`); Cool Care y after shave con su forma real.
- El administrador borra un movimiento de inventario dejándolo presionado (se marca `borrado_at`; no se destruye). Servidor: `inventario.js` y `auth.js`.
- Regresar la app: `/home/admin/pos-backups/nuevo_20270102_080425/regresar.sh`. Regresar el servidor: `/home/admin/pos-backups/inventario5_20270102_080031/regresar.sh` (no borra datos). Primero la app y después el servidor.

## Publicado antes: imágenes de las herramientas según las fotos reales, Bledo y Bledo/cepillo (2-ene-2027, 01:28)

- Clipper, trimmer, shaver, porta navajas, bledo, cepillo, bledo/cepillo, secadora y atomizador modelados sobre las fotos de Dante, sin logotipos de marca; más brillo en todos para que se distinga la forma.
- Herramientas nuevas en fallas: `bledo` y `bledo_cepillo`. En el servidor solo cambia `inventario.js`.
- Regresar la app: `/home/admin/pos-backups/nuevo_20270102_072834/regresar.sh`. Regresar el servidor: `/home/admin/pos-backups/inventario4_20270102_072537/regresar.sh` (no borra datos). Primero la app y después el servidor.

## Publicado antes: apartados de Inventario como tarjetas (2-ene-2027, 01:05)

- Los apartados son tarjetas (dos por fila) y cada uno abre su propia pantalla; Movimientos es otra tarjeta.
- Servidor: solo `inventario.js` (al anular un conteo, el aviso de pocas existencias vuelve a armarse).
- Regresar la app: `/home/admin/pos-backups/nuevo_20270102_070453/regresar.sh`. Regresar el servidor: `/home/admin/pos-backups/inventario3_20270102_070115/regresar.sh` (no borra datos).

## Publicado antes: apartados cerrados, mínimos con correo e imágenes nuevas (2-ene-2027, 00:36)

- Inventario con apartados cerrados; «Fallas de herramientas» es un apartado más, con una imagen por herramienta. Imágenes rehechas en negro total (`pruebas/diseno-nuevo/imagenes-inventario.py`).
- El administrador pone en cada producto desde cuántos avisar (0 = solo al acabarse): punto rojo en el menú y un correo a umbrabarbershop@gmail.com, uno por producto hasta que se vuelva a surtir. Se revisa tras cada movimiento y cada 5 minutos.
- Servidor: `inventario.js`, `auth.js` (ruta `/inventario/minimo`) y `index.js`. Tabla nueva `pos_inventario_minimos`.
- n8n: flujo aparte «POS: aviso de pocas existencias» (`docs/handoff/n8n_aviso_inventario.py`, `--apagar` para quitarlo). No toca los flujos del bot; solo acepta llamadas desde dentro del servidor.
- Regresar la app: `/home/admin/pos-backups/nuevo_20270102_063640/regresar.sh`. Regresar el servidor: `/home/admin/pos-backups/inventario2_20270102_063241/regresar.sh` (no borra datos). Primero la app y después el servidor.

## Publicado antes: Inventario y fallas de herramientas (1-ene-2027, 23:55)

- La pestaña «Productos» se cambió por «Inventario» (insumos de trabajo, limpieza y polvo en venta) con sus fallas de herramientas. La venta de polvo se hace desde el ticket.
- Servidor: `inventario.js` nuevo, `auth.js` y dos líneas en `index.js`. Tablas nuevas `pos_inventario_movimientos` y `pos_fallas` (se crean al primer uso).
- Regresar la app: `/home/admin/pos-backups/nuevo_20270102_055440/regresar.sh`. Regresar el servidor: `/home/admin/pos-backups/inventario_20270102_055113/regresar.sh` (no borra datos).
- Regresar primero la app y después el servidor.

## Publicado antes: Caja sin estadísticas de servicios (31-dic-2026, 20:27)

Solo pantalla (`index-TVqZYnwF.js`); el servidor no cambia. Pedido por Dante: en Caja se quita «Estadísticas de servicios» (la veía el gerente).

Regresar: `/home/admin/pos-backups/nuevo_20270101_022734/regresar.sh` (vuelve a la pantalla de las 20:12).

## Publicado antes: la limpieza se acomoda solo si se pide (31-dic-2026, 20:12), pantalla y servidor

Pantalla `index-DGz_op2J.js`; servidor `caja.js` y `auth.js` (ruta `POST /api/admin/caja/limpieza`, administrador y gerente). Al dejar a alguien fuera por el resto del día, la limpieza ya no se reparte sola: en Limpieza aparece «Acomodar sin …» (y «Dejar como estaba»), y en la hoja de barberos del ticket una palanca apagada. Se guarda en el día como `limpiezaAcomodada`.

Regresar, en este orden: `/home/admin/pos-backups/nuevo_20270101_021133/regresar.sh` (pantalla de las 20:00) y después `/home/admin/pos-backups/limpieza_20270101_020821/regresar.sh` (servidor). No borra datos.

## Publicado antes: el gerente usa el diseño nuevo (31-dic-2026, 20:00)

Solo pantalla (`index-DLLnRepJ.js`); el servidor no cambia. El gerente ve las pantallas nuevas con los mismos permisos de antes: sin gastos, utilidades, clientes ni teléfonos; registros y caja de hoy y 7 días atrás; agenda de hoy a 7 días; chat solo de citas de hoy dentro de su horario; «Cerrar Día» y reapertura. El administrador no cambia. Los archivos de las pantallas anteriores siguen en el repositorio, ya sin uso.

Regresar: `/home/admin/pos-backups/nuevo_20270101_020030/regresar.sh` (vuelve a la pantalla de las 16:15, con el gerente en las pantallas de antes).

## Publicado antes: ticket nuevo sin corte preseleccionado (31-dic-2026, 16:15)

Solo pantalla (`index-CSSjNxz9.js`); el servidor no cambia. Un ticket nuevo empieza sin nada elegido (administrador y gerente). La palanca «Aplicar al resto del día» del gerente queda igual que la del administrador.

Regresar: `/home/admin/pos-backups/nuevo_20261231_221456/regresar.sh` (vuelve a la pantalla de las 15:59).

## Publicado antes: barberos del resto del día y fases (31-dic-2026, 15:59)

Solo pantalla (`index-jLWb9n9y.js`); el servidor no cambia. «Aplicar al resto del día» está apagado mientras lo marcado sea lo que ya viene; las fases se reparten entre quienes quedan marcados.

Regresar: `/home/admin/pos-backups/nuevo_20261231_215845/regresar.sh` (vuelve a la pantalla de las 15:47).

## Publicado antes: la persona sentada en grande dentro de la cita (31-dic-2026, 15:47)

Solo pantalla (`index-S6YhEHLO.js`); el servidor no cambia.

Regresar: `/home/admin/pos-backups/nuevo_20261231_214720/regresar.sh` (vuelve a la pantalla de las 15:25).

## Publicado antes: botón «Nuevo ticket» en el Inicio (31-dic-2026, 15:25)

Solo pantalla (`index-JjKORFLY.js`); el servidor no cambia. En el encabezado del Inicio, un botón negro «Nuevo ticket» en lugar del +.

Regresar: `/home/admin/pos-backups/nuevo_20261231_212541/regresar.sh` (vuelve a la pantalla de las 14:50).

## Publicado antes: colores nuevos de las sillas (31-dic-2026, 14:50)

Solo pantalla (`index-DWRRsiMd.js`); el servidor no cambia. Por venir: negra con «?» sin confirmar, amarilla si confirmó a las 8 p.m., verde si confirmó dos horas antes (sin persona). Atendida: metal blanco y cojines verdes. Faltó: roja. Con persona sentada, igual que antes.

Regresar: `/home/admin/pos-backups/nuevo_20261231_205002/regresar.sh` (vuelve a la lista de las 14:36).

## Publicado antes: Inicio con la lista de citas (31-dic-2026, 14:36)

Solo pantalla (`index-QKmpea5e.js`); el servidor no cambia. Pedido por Dante: el Inicio es una sola lista de citas de hoy con la silla 3D en cada una; se quitan el carrusel, la silla grande y los accesos. El ticket sin cita se abre con el botón +.

Regresar: `/home/admin/pos-backups/nuevo_20261231_203605/regresar.sh` (vuelve a la pantalla de las 13:25, con la silla grande).

## Publicado antes: silla verde de «atendido» (31-dic-2026, 13:25)

Solo pantalla (`index-Cf04uNUh.js`); el servidor no cambia. Cuando la visita ya quedó registrada, la silla sale sola y en verde, como la roja de quien faltó.

Regresar: `/home/admin/pos-backups/nuevo_20261231_192448/regresar.sh` (vuelve a la pantalla de las 11:20).

## Publicado antes: fecha a la vista en el chat, «Atendido» y silla con duda (31-dic-2026, 11:20)

- Servidor: `chat-service.js` (el chat abierto respeta «Atendido» y muestra el mismo aviso que la lista). Reversa: `sh /home/admin/pos-backups/atendido_20261231_171726/regresar.sh`.
- Pantalla: `index-CvP_7p8e.js`. Reversa: `sh /home/admin/pos-backups/nuevo_20261231_172007/regresar.sh`.
- Para regresar las dos cosas: primero la pantalla y después el servidor.

## Publicado antes: silla de colores, chats con aviso real, lista de espera nueva (31-dic-2026, 09:50 a 10:16), pantalla y servidor
Para regresar todo, en este orden:
1. Pantalla de las 09:52 (la silla cambia de tamaño con el nombre): `/home/admin/pos-backups/nuevo_20261231_160618/regresar.sh`; pantalla de las 09:00: `/home/admin/pos-backups/nuevo_20261231_155240/regresar.sh`.
2. Servidor de las 09:50 (contaba chats ya atendidos): `/home/admin/pos-backups/atencion_20261231_161535/regresar.sh`; servidor de las 00:35: el anterior y después `/home/admin/pos-backups/confirma_20261231_154948/regresar.sh`.
- Ninguno borra datos. La tabla nueva `pos_confirmaciones` (base del POS) puede quedarse: solo guarda qué recordatorio confirmó cada cita, porque el segundo aviso borra la primera confirmación en `citas.estado_recordatorio`.
- Piden atención: ya no cuentan quienes recibieron respuesta desde Chatwoot (sin la marca `umbra_bot`), quienes agendaron, cambiaron o cancelaron después de pedir un asesor, ni quienes ya vinieron.

## Publicado antes: accesos grandes y botón de la cita chico (31-dic-2026, 09:00), solo pantalla
- Regresar: `/home/admin/pos-backups/nuevo_20261231_150021/regresar.sh` (queda la de las 02:32). No toca datos ni servidor.

## Publicado antes: silla casi a todo el alto (31-dic-2026, 02:32), solo pantalla
- Regresar: `/home/admin/pos-backups/nuevo_20261231_083208/regresar.sh` (queda la de las 02:21). No toca datos ni servidor.

## Publicado antes: altura completa en el iPhone (31-dic-2026, 02:21), solo pantalla
- Regresar: `/home/admin/pos-backups/nuevo_20261231_082054/regresar.sh` (queda la de las 02:08). No toca datos ni servidor.
- Error de iOS 26 (WebKit 301108): la app abierta desde la pantalla de inicio arranca más corta por el alto de la barra de la hora. La página crece en `index.css` (`html.app-iphone`) y `src/utils/pantalla.ts` acomoda la barra mientras iOS no la extiende. No se reproduce en Chrome; confirmado en el iPhone del dueño a las 02:22: la app ya llega hasta abajo.

## Publicado antes: silla más grande en el inicio (31-dic-2026, 02:08), solo pantalla
- Regresar: `/home/admin/pos-backups/nuevo_20261231_080832/regresar.sh` (queda la de las 01:57). No toca datos ni servidor.

## Publicado antes: carrusel del inicio, UMBRA en Caja y ventas recientes (31-dic-2026, 01:57), solo pantalla
- Regresar: `/home/admin/pos-backups/nuevo_20261231_075715/regresar.sh` (queda la de las 01:17). No toca datos ni servidor.
- La regla del inicio es `laQueToca` en `src/nuevo/reglas.ts`: cita sin registrar que empezó antes y lleva menos de 80 minutos.

## Publicado antes: entrada y pantalla de carga en blanco (31-dic-2026, 01:17), solo pantalla
- Regresar: `/home/admin/pos-backups/nuevo_20261231_071726/regresar.sh` (queda la de las 01:09, entrada en negro). No toca datos ni servidor.
- La pantalla de carga es una sola para administrador y gerente (`Preparando`); se quitó `LoadingScreen.tsx`.

## Publicado antes: entrada en negro (31-dic-2026, 01:09), solo pantalla
- Regresar: `/home/admin/pos-backups/nuevo_20261231_070940/regresar.sh` (queda la de las 00:59, entrada blanca con casillas). No toca datos ni servidor.
- En el iPhone, abierta como app, la página puede medir menos que la pantalla y dejar ver abajo el fondo del `body`; por eso `body` toma el color de la entrada (negro) o del diseño nuevo (blanco).

## Publicado antes: entrada sin imágenes y gráficas con el dedo (31-dic-2026, 00:59), solo pantalla
- Regresar: `/home/admin/pos-backups/nuevo_20261231_065920/regresar.sh` (queda la de las 00:38, con las catorce correcciones). No toca datos ni servidor.
- Para volver a antes de las catorce correcciones: primero esa pantalla, luego los dos pasos de abajo.

## Publicado antes: catorce correcciones (31-dic-2026, 00:35 servidor y 00:38 pantalla)
- Regresar la pantalla: `/home/admin/pos-backups/nuevo_20261231_063729/regresar.sh` (queda la de las 22:37 del 30-dic).
- Regresar el servidor (después de la pantalla): `/home/admin/pos-backups/bajas_20261231_063458/regresar.sh`; reinicia `pos-api` y no borra datos. Junto está `datos.json` con la copia de los datos.
- **Servidor primero:** `equipo.js`, `payroll.js` y `ticket-participants.js`. `equipo.js` agrega sola la columna `pos_barberos.pais`; el servidor anterior la ignora, así que se puede regresar.
  Una baja «hoy» guarda `periodos[].ya = true`: ese día se le paga lo que hizo, pero no entra en tickets nuevos, fases ni limpieza. Una baja programada solo pone la fecha en `hasta`.
- **Después la pantalla.** El administrador ya no tiene el diseño anterior (se quitó `src/nuevo/diseno.ts`); el gerente sigue con el suyo.
- «Cerrar Día» solo existe en las pantallas del gerente.

## Publicado antes: Caja y Gastos (30-dic-2026, 22:37), solo pantalla
- `index-HPinFz_S.js`, `index-CFXDQFyK.css`, `AppNueva-EbvVadsE.js`, `AppNueva-CXPSuu0p.css` (commit `ce29c94`). No se tocó `pos-api` ni la base. Para volver a la de las 22:06:
  `sh /home/admin/pos-backups/nuevo_20261231_043717/regresar.sh`.
- Caja dentro de la barra, tarjetas nuevas por barbero y Gastos del mes actual con filtro (periodos, rango o un día). La fecha de un gasto se elige al registrarlo.

## Segunda vuelta del diseño nuevo (30-dic-2026, 22:06)
- **Pantalla:** `index-Bad2-ohO.js`, `index-CFXDQFyK.css`, `AppNueva-Bse4gzgT.js`, `AppNueva--PJcz4ES.css` (commit `6c6a8d3`). Para volver a la de las 20:35:
  `sh /home/admin/pos-backups/nuevo_20261231_040600/regresar.sh`.
- **Servidor (22:03):** `equipo.js` nuevo, más `payroll.js`, `caja.js`, `auth.js` e `index.js`, con la corrección de «No asistió» (`a343d70`). Para volver al de antes:
  `sh /home/admin/pos-backups/equipo_20261231_040319/regresar.sh` (reinicia `pos-api`; `datos.json` guarda la caja de ese momento). Si se regresan los dos, primero la pantalla.
- Revisado después de publicar: 31 de 31 archivos idénticos en el sitio, 178 días de caja y el mismo resumen financiero antes y después, y las rutas responden bien para administrador y gerente.
- Pantalla: Caja al centro de la barra (reparto por barbero de cualquier día), Registros solo por día, citas por hora, ficha de cita y de cliente nuevas, Lista de espera por grupos, Limpieza aparte,
  silla ocupada, versión de computadora y sin el asistente de fallas (tampoco en el diseño anterior), gerente en verde y sin marca de agua. Las rutas `/bot-fallos` del servidor y el monitor de n8n siguen ahí.
- Servidor: `server/equipo.js` (nuevo) guarda a los barberos en `pos_barberos` y sus cambios en `pos_barberos_cambios` (se crean y se llenan solas al arrancar). `payroll.js`, `caja.js`, `auth.js` e
  `index.js` solo se enganchan a él. Los días pasados no cambian: con la caja real, 526 comparaciones contra el cálculo publicado y 0 distintas. Va junto con `a343d70`.
- La pantalla nueva funciona también con el servidor de antes (Barberos queda solo de lectura), así que el orden es servidor y luego pantalla; para regresar, al revés.
- Si se regresa el servidor después de dar de alta o de baja a alguien, vuelve el equipo fijo en el código (Sebastián, David y Ángel); las tablas se quedan sin usarse.

## Diseño nuevo del administrador (30-dic-2026, 20:06; corregido a las 20:35)
- **Publicado a las 20:35:** `index-C-TVgL4Y.js`, `index-DrazSGdf.css`, `AppNueva-BXX61cg8.js` y sus imágenes (commit `aed5bc8`). No se tocó `pos-api`, la base ni n8n. El gerente sigue con sus
  pantallas de siempre y no descarga `AppNueva`; la entrada con PIN (`src/nuevo/Acceso.tsx`) sí es la nueva para todos, porque antes del PIN no se sabe quién entra.
- La versión de las 20:06 (`00b140a`, `index-DnxmY8K6.js`) no respetaba la franja inferior del iPhone. Para regresar a ella: `sh /home/admin/pos-backups/nuevo_20261231_023456/regresar.sh`.
- **Regresar en un aparato:** Menú → «Volver al diseño anterior», o abrir `https://admin.umbrabarbershop.com/?diseno=anterior`. Para volver al nuevo: «Usar el diseño nuevo», arriba.
- **Regresar en todos al diseño anterior:** en el VPS, `sh /home/admin/pos-backups/nuevo_20261231_020541/regresar.sh` (repone el `index.html` anterior; `html/` guarda la pantalla completa). No toca datos.
- El diseño nuevo no tiene «Agendar» ni «Cambiar horario»: el servidor del POS no puede crear ni mover citas (las hace el bot). Tampoco tiene «Resetear datos»; sigue en el diseño anterior.
- Marcar «No asistió» en una visita ya registrada daba error 500; quedó corregido con la publicación de las 22:03 (`a343d70`).
- Pruebas: `pruebas/diseno-nuevo/LEEME.md`.

## Qué está publicado (28-dic-2026)
- Código: **todo `main`** (`501663d`). El 28-dic a las 18:52 se publicó lo que faltaba: diseño en celular (`c97d187`) y marca gris en la agenda (`1409c56`).
  A las 23:52, solo pantalla: el botón del correo «pide un asesor» abre el chat de ese cliente (`?chat=<conversación>`).
  Pantalla: `index-CHbFQXU5.js` + `index-CPXPHDKX.css`. La rama `produccion-20261227` ya no se usa.
- Para regresar lo del enlace: copiar `index.html` del respaldo `enlace_20261229_055240` a `pos-umbra:/usr/share/nginx/html/` (los archivos anteriores siguen ahí). El correo
  seguiría abriendo el POS, pero en la Caja.
- El servidor sigue bifurcado (ver 03): al `index.js` vivo solo se le agregaron las 5 líneas de la marca gris y el archivo nuevo `unanswered-calls.js`. `pos_user` tiene permiso de
  solo lectura en `llamadas_confirmacion` (base `clientes`). La marca aparecerá cuando se enciendan las llamadas; hoy están apagadas (`llamadas_config.activo=false`).
- Para regresar esto último: del respaldo `diseno_20261229_005240`, copiar `index.html` a `pos-umbra:/usr/share/nginx/html/`, `index.js` a `pos-api:/app/` y reiniciar `pos-api`.
- Se publicó **dentro de los contenedores** (`docker cp` + reinicio), porque `server/`, `.env` y `docker-compose.yml` del VPS son de root. Aguanta
  reinicios, pero una reconstrucción desde `/var/www/pos-umbra` regresaría a la versión vieja: hay que subir antes el código de `main` y vaciar
  `CHAT_SEND_ALLOWLIST` (ver 01).
- Respaldos en el VPS, en `/home/admin/pos-backups/`: `p200_20261224_165212`, `envios_20261227_162028`, `chats_20261227_164416`, `agenda_20261227_183529` (solo pantalla, antes de la Agenda automática), `dinero_20261227_193228` (antes de las correcciones de dinero: `index.js`, `auth.js`,
  `payroll.js`, `html/` y `datos.json` con la caja completa; al regresar el servidor hay que regresar también la pantalla). Para regresar Chats:
  copiar `index.js`, `chat-service.js` y `chat-routes.js` a `pos-api:/app/`, `index.html` a `pos-umbra:/usr/share/nginx/html/` y reiniciar `pos-api`.

## Opciones disponibles (`python deploy_chat_pos.py <opción>`)
| Opción | Qué hace | Estado |
|---|---|---|
| `--preflight`, `--fetch-remote-source` | solo lectura | usable |
| `--compare-server` | solo lectura: qué difiere entre `server/` local y producción | usable |
| `--snapshot-server` | solo lectura: guarda `server/*.js\|sql` de producción en `deploy_remote_snapshot/server_prod/` (ignorado por git) | usable |
| `--check-pins`, `--preflight-fallos[-local]` | solo lectura | usable |
| `--deploy`, `--rollback RUTA` | despliegue del chat | ya aplicado |
| `--deploy-fallos`, `--rollback-fallos RUTA`, `--grant-fallos` | «Fallos del bot» | ya aplicado |
| `--deploy-pins`, `--rollback-pins RUTA` | PIN solo por entorno | ya aplicado |
| `--abrir-envios` | quita el límite del número de prueba en `.env` | el dueño ya lo autorizó (27-dic-2026); falta para que sobreviva a una reconstrucción |
| `--deploy-server`, `--rollback-server RUTA` | sube `server/*.js\|sql` completos | **BLOQUEADO**: necesita `UMBRA_DEPLOY_SERVER_REVISADO=si` y el archivo `deploy_remote_snapshot/server_prod/REVISADO`. Léelo en 03 y no lo abras tú |

## Cómo desplegar cada etapa (patrón a copiar: `--deploy-pins`, líneas ~1585–1780 de `deploy_chat_pos.py`)
Para cada cambio de servidor, crea una opción **`--deploy-<nombre>` / `--rollback-<nombre>`** que:
1. **Preflight (solo lectura)**: SHA256 de los archivos de producción que se van a parchar; confirmar que cada par `(old, new)` aparece **exactamente una vez** (`apply_pairs`, línea ~1115); si no, abortar sin cambios y decir cuál no aplicó.
2. **Respaldo** `pos_<nombre>_<AAAAMMDD_HHMMSS>` de `server/`, `dist/`, `docker-compose.yml` (y volcado de las tablas nuevas si las hay; ver abajo).
3. Aplicar el parche **al archivo real de producción** (no subir el local; ver 03). Subir solo módulos **nuevos** completos (los que no existen en producción).
4. Reconstruir **solo** lo necesario: `docker compose up -d --no-deps --build --force-recreate pos-api` (constante `COMPOSE_RECREATE_API`); `pos-umbra` solo si cambia el frontend.
5. **Verificar** sin imprimir secretos: `GET /api/health` 200; rutas nuevas sin credenciales → 401 (nunca 500); con PIN falso → 401; el bundle público contiene un texto de la etapa; `docker exec pos-api printenv` solo comprobando **presencia** de variables, nunca valores.
6. Si algo falla: **reversa automática** desde el respaldo y mensaje claro. Reversa manual: `--rollback-<nombre> /var/www/pos-umbra/backups/pos_<nombre>_<fecha>` (valida el nombre con regex; no acepta rutas arbitrarias).
7. **Probarlo antes con un servidor SSH simulado**, como en `ejemplos-pruebas-despliegue/` (`test_pins_deploy.py` cubre: preflight, parche exacto, respaldo, verificación, fallo → reversa, rutas inválidas, y que **no se impriman secretos**). Esos scripts cargan `deploy_chat_pos.py` con una ruta absoluta de Windows: ajústala a tu máquina.

## Cosas de la tanda que exigen cuidado especial
- **Tablas nuevas** (`pos_auditoria_eventos`, `pos_chat_lecturas`, `pos_chat_atendidas`, `pos_ia_uso`, …): crearlas con `CREATE TABLE IF NOT EXISTS` al arrancar (como `CHAT_SCHEMA_SQL`). El usuario `pos_user` ya es dueño en la base `pos_umbra`; en la base `clientes` solo tiene los permisos otorgados a mano. **No** crees tablas en `clientes` ni cambies su estructura. Antes de desplegar, respalda `pos_umbra` con `pg_dump` dentro de `stack-postgres-1` (guardar en la carpeta de respaldo del VPS, nunca en el repo).
- **`server/Dockerfile`** cambia en la etapa 6 (`apk add --no-cache ffmpeg`). El respaldo debe incluirlo y el despliegue debe subirlo **antes** del `--build`. Verifica con `docker exec pos-api ffmpeg -version`.
- **Variables nuevas** (07) se agregan al `docker-compose.yml`/`.env` **de producción** (el compose real; el local lleva valores que no deben commitearse). Hazlo como `--deploy-pins`: un par `(old,new)` mínimo, sin tocar nada más del compose. **Nunca** imprimas valores ni cambies PIN/contraseñas existentes.
- **Webhook de Chatwoot**: configuración en Chatwoot (no en este repo). Requiere OK explícito del dueño y estar presente. Si la entrega en tiempo real falla, el respaldo por consulta periódica mantiene la lista viva.
- **Frontend**: `npm run build` y publicar `dist/` con el mismo mecanismo de `--deploy-fallos` (respaldo del `dist/` anterior). No hay service worker; el HTML se sirve `no-store`.
- **Chatwoot y n8n no se tocan** (salvo registrar el webhook, con OK).
- Los envíos reales a clientes están abiertos desde el 27-dic-2026 (ver 01). Para volver a limitarlos: restaurar `index.js` del respaldo `envios_20261227_162028` en `pos-api` y reiniciarlo.

## Reversa mínima que debes poder dar siempre
1. Comando exacto `python deploy_chat_pos.py --rollback-<nombre> <ruta del respaldo>` y qué restaura.
2. Qué **no** se revierte (filas ya escritas en tablas nuevas; mensajes ya enviados por WhatsApp; webhooks ya registrados en Chatwoot).
3. Cómo desactivar sin revertir código: quitar la variable nueva o `CHAT_SEND_ALLOWLIST`/`OPENAI_API_KEY` vacía y recrear `pos-api`.

## Advertencias de seguridad del repo
- No hagas `git add .`: la raíz tiene scripts `.py` con secretos y `docker-compose.yml` con valores reales. Añade archivos por nombre.
- Los PIN viejos siguen en el historial local de git (commit `e252c26`). No hay remoto. **No agregues un remoto sin antes rotar los PIN o reescribir el historial** (el dueño decide).
- `deploy_remote_snapshot/` y `Claude outputs/` pueden contener código/datos de producción: no se commitean.

## Caja (desde el 27-dic-2026)

- Cada gasto, cierre y reapertura es una operación propia (`server/caja.js`, `/api/admin/caja/*`) con bitácora en `pos_movimientos_caja`. Las pantallas piden cada
  10 s solo los días que cambiaron (`POST /caja/cambios`). `PUT /api/state` solo rescata lo nuevo de pantallas viejas; nunca reemplaza la caja.
- El pago diario de cada barbero se redondea a centavos y la semana y el mes son la suma de los días. La regla está en `server/payroll.js` y en `src/utils/calculations.ts`: se cambian juntas.
- Antes de publicar algo que toque dinero: `pruebas/dinero/LEEME.md`.
- Pendiente de decisión del dueño: 11 tickets (8 del 1-dic y 3 del 24-dic) se registraron con el precio anterior y el sistema los cuenta con el nuevo (+$300 en ventas).
