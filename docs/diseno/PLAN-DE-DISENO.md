# Etapa 3 · Plan de diseño

**Estado: aprobado por el dueño.** La etapa 8 sigue pendiente de implementación.

## Dirección visual

La interfaz se plantea como una **bitácora de turnos de una barbería en operación**:
horas legibles de un vistazo, cortes de información firmes y señales de atención que
no compitan con la agenda. El encabezado negro «UMBRA · Punto de venta» se conserva.
El acento memorable será una marca color vino sobre la línea horaria, no una colección
de tarjetas decorativas.

La agenda y el detalle se alinean a la izquierda. Los horarios usan cifras tabulares;
los importes y estados quedan junto al dato que explican. En escritorio se aprovecha
el ancho para mostrar contexto; en celular se conserva una sola columna y se acerca
la acción principal al pulgar.

## Paleta

| Color | Hex | Uso |
|---|---|---|
| Tinta | `#111111` | Encabezado obligatorio, navegación y acciones principales. |
| Porcelana | `#F4F5F2` | Fondo de trabajo claro, sin tinte crema. |
| Acero | `#D7DBD7` | Divisores, bordes y superficies secundarias. |
| Grafito | `#526067` | Texto secundario, metadatos y estados deshabilitados. |
| Vino | `#8F2635` | Atención urgente, inasistencia y foco de la cita activa; siempre con texto claro o como franja sólida. |
| Verde botella | `#31574B` | Cita atendida, confirmación operativa y acciones completadas. |

El vino y el verde se reservan para significado, no para fondos pastel. Los estados
también se distinguen con texto e icono, nunca solo por color. Texto normal: tinta
sobre porcelana; texto sobre vino o verde: porcelana. Se comprobará contraste AA al
implementar.

## Tipografía

- **Barlow Semi Condensed**: títulos de pantalla y horas de cita; da a los horarios
  una voz de rótulo de taller sin convertir toda la interfaz en un cartel. Cifras con
  `font-variant-numeric: tabular-nums`.
- **DM Sans**: lectura, formularios, estados, navegación y conversación; pesos 400,
  500 y 700, con interlineado cómodo.

No se agrega una tercera fuente monoespaciada. Los datos se distinguen por alineación,
jerarquía y cifras tabulares, no por etiquetas técnicas repetidas.

## Componentes y comportamiento

- **Agenda:** riel vertical de horas; cada cita ocupa su duración y comparte una
  cuadrícula de 20 minutos. La cita actual se reconoce con una barra de vino y una
  hora grande. No se convierte cada renglón en una tarjeta redondeada.
- **Aviso de atención:** franja compacta, sólida y de alto contraste al borde de la
  cita, con hora, motivo y botón «Abrir chat». Sin fondos pastel ni cápsulas.
- **Detalle:** orden fijo «quién → cuándo → estado → siguiente acción». Las acciones
  de mayor impacto quedan separadas de las secundarias.
- **Gerente:** solo nombre registrado dentro de una cita permitida; sin teléfono,
  perfil de WhatsApp, ficha de cliente ni datos personales de la cola o del historial
  de caja. La lista de espera se presenta como turnos anónimos. No tiene acciones de
  inasistencia ni acceso al panel de fallos.
- **Administrador:** puede consultar perfil y teléfono donde corresponda; no se
  sacrifican datos operativos para administración.
- **Chat:** conversación en una columna con autores distinguibles por posición,
  borde y rótulo; el compositor queda fijo abajo. El cierre de ventana del gerente
  reemplaza el compositor por un aviso claro, sin borrar el contexto autorizado.
- **Navegación:** se conserva el encabezado negro. En móvil la navegación queda al
  alcance del pulgar; en escritorio se mantiene el orden actual de las secciones.

## Bocetos

Los bocetos son estructura, no especificación de contenido final. `390 px` es el
ancho móvil de referencia y `1440 px` el lienzo de escritorio.

### 1. Agenda del día

**Móvil · 390 px**

```text
+--------------------------------------+
| UMBRA · Punto de venta               |
+--------------------------------------+
| Agenda                         [Hoy] |
| <  Jueves 17 de diciembre         >  |
| 18 citas              3 por atender  |
| [ Buscar por nombre............... ] |
|                                      |
| 11:40 | Elena Ruiz                   |
|       | Corte · Pendiente            |
| 12:00 |                              |
|       |==============================| <- riel de hora
| 12:20 | Marco Díaz     [Abrir chat]  |
|       | Avisó de su cita · 12:06      | <- franja vino
| 12:40 |                              |
|                                      |
| Caja       Registros          Agenda |
+--------------------------------------+
```

**Escritorio · 1440 px**

```text
+----------------------------------------------------------------------------+
| UMBRA · Punto de venta       Caja   Registros   Agenda   Barberos           |
+----------------------------------------------------------------------------+
| Agenda del día     < Jue 17 dic >       18 citas       3 por atender        |
| [ Buscar por nombre........................ ]  [Todos v] [Día v]             |
|                                                                            |
| 09:00 | cita  Elena Ruiz       Corte       Pendiente                        |
| 09:20 | cita  ...                                                           |
| 12:00 |                                                                     |
| 12:20 |==== cita  Marco Díaz    Avisó de su cita · 12:06 [Abrir chat]        |
| 12:40 |                                                                     |
|        riel cronológico                            Resumen del día           |
|                                                     18 citas / 3 avisos      |
+----------------------------------------------------------------------------+
```

La búsqueda de gerente consulta solo nombres registrados dentro del rango permitido.
La agenda del gerente muestra hoy y los siguientes siete días; no hay navegación a
fechas pasadas.

### 2. Clientes y cola

**Móvil · 390 px · administrador**

```text
+--------------------------------------+
| UMBRA · Punto de venta               |
+--------------------------------------+
| Clientes                             |
| [ Clientes ] [ Lista de espera ]     |
| [ Nombre o teléfono................] |
|                                      |
| Elena Ruiz                 4 visitas|
| Próxima cita · jue 12:20             |
| ------------------------------------ |
| Marco Díaz                 2 visitas |
| Próxima cita · vie 10:00             |
|                                      |
| Clientes   Lista de espera     Caja  |
+--------------------------------------+
```

**Escritorio · 1440 px · administrador**

```text
+----------------------------------------------------------------------------+
| UMBRA · Punto de venta       Caja   Registros   Clientes   Barberos         |
+----------------------------------------------------------------------------+
| Clientes y cola                                                             |
| [Clientes] [Lista de espera]     [Nombre o teléfono................]        |
|                                                                            |
| Clientes                              | Cola de espera                      |
| Elena Ruiz · 4 visitas               | Hoy · 6 solicitudes                  |
| Próxima: jue 12:20                   | 12:40 · Turno 104 · Notificado       |
| ------------------------------------ | 13:00 · Turno 108 · En espera        |
| Marco Díaz · 2 visitas               | Mañana · 3 solicitudes               |
| Próxima: vie 10:00                   |                                      |
+----------------------------------------------------------------------------+
```

El gerente no tiene directorio ni búsqueda de clientes. Si conserva la cola, ve
turnos anónimos, fechas y estados operativos, no nombres ni teléfonos.

### 3. Lista de chats

**Móvil · 390 px · administrador**

```text
+--------------------------------------+
| UMBRA · Punto de venta               |
+--------------------------------------+
| Chats                     En vivo    |
| [ Todas ][ Sin leer ][ Por atender ] |
| [ Atendidas ]                        |
| [ Nombre o teléfono................] |
|                                      |
| Elena Ruiz              12:08        |
| ¿Puedo llegar unos minutos tarde?    |
|                                      |
| Marco Díaz              11:52    2  |
| Último mensaje del equipo            |
|                                      |
| Caja       Registros          Agenda |
+--------------------------------------+
```

**Escritorio · 1440 px**

```text
+----------------------------------------------------------------------------+
| UMBRA · Punto de venta       Caja   Registros   Clientes   Barberos         |
+----------------------------------------------------------------------------+
| Chats  En vivo    [Todas][Sin leer][Por atender][Atendidas]                 |
| [ Buscar.................................................... ]              |
|------------------------------+---------------------------------------------|
| Elena Ruiz             12:08 | Conversación seleccionada                    |
| ¿Puedo llegar tarde?         |                                             |
|------------------------------| Mensajes en orden cronológico               |
| Marco Díaz          Sin leer |                                             |
| Último mensaje del equipo    |                                             |
|------------------------------|                                             |
| ...                          |                                             |
+----------------------------------------------------------------------------+
```

La bandeja de administración conserva búsqueda por teléfono y nombres. **Ajuste
aprobado para la etapa 5:** el gerente también tiene una bandeja limitada a citas
activas de hoy dentro de ±1 hora; solo ve el nombre registrado, busca únicamente
por ese nombre y abre la conversación usando el ID de la cita. Nunca recibe ni
muestra teléfono, nombre de WhatsApp ni perfiles.

### 4. Conversación

**Móvil · 390 px**

```text
+--------------------------------------+
| UMBRA · Punto de venta               |
+--------------------------------------+
| < Cita 12:20       Elena Ruiz        |
|   Ventana disponible hasta 13:20     |
+--------------------------------------+
|                                      |
| Cliente · 12:08                      |
| ¿Puedo llegar unos minutos tarde?    |
|                                      |
| Equipo · 12:10                       |
| Sí, te esperamos.                    |
|                                      |
|                                      |
+--------------------------------------+
| [+] [✨] [ Escribe una respuesta... ]|
|                      [Enviar]        |
+--------------------------------------+
| safe-area inferior                   |
+--------------------------------------+
```

**Escritorio · 1440 px**

```text
+----------------------------------------------------------------------------+
| UMBRA · Punto de venta       Caja   Registros   Clientes   Barberos         |
+----------------------------------------------------------------------------+
| Chats / Elena Ruiz                         Ventana disponible hasta 13:20    |
|----------------------------------------------------------------------------|
|                                                                            |
| Cliente · 12:08                        Equipo · 12:10                       |
| ¿Puedo llegar unos minutos tarde?      Sí, te esperamos.                    |
|                                                                            |
|                                                                            |
|----------------------------------------------------------------------------|
| [+] [✨] [ Escribe una respuesta................................ ] [Enviar] |
+----------------------------------------------------------------------------+
```

En móvil el compositor respeta `env(safe-area-inset-bottom)` y se mantiene sobre
el teclado usando `100dvh` y, cuando haga falta, `visualViewport`. El panel de IA
futuro será hoja inferior en móvil y menú contextual en escritorio.

### 5. Detalle de cita · administrador

**Móvil · 390 px**

```text
+--------------------------------------+
| UMBRA · Punto de venta               |
+--------------------------------------+
| < Agenda                             |
| Elena Ruiz               Pendiente   |
| Jueves 17 dic · 12:20–12:40          |
| 442 ...                               |
| [ Abrir perfil ]                     |
|                                      |
| Aviso de atención                    |
| Pidió hablar con una persona · 12:08 |
| [ Abrir chat ]                       |
|                                      |
| Visita registrada                    |
| Corte · Propina                      |
|                                      |
| Acciones                             |
| [ Registrar / editar visita ]        |
| [ Cancelar cita ]                    |
| [ Corregir asistencia ]              |
|                                      |
| Caja       Registros          Agenda |
+--------------------------------------+
```

**Escritorio · 1440 px**

```text
+----------------------------------------------------------------------------+
| UMBRA · Punto de venta       Caja   Registros   Clientes   Barberos         |
+----------------------------------------------------------------------------+
| < Agenda                Detalle de cita                                    |
|-------------------------------+--------------------------------------------|
| Elena Ruiz                     | Jueves 17 dic · 12:20–12:40               |
| Teléfono · 442 ...             | Pendiente                                  |
| Perfil y citas anteriores      |                                            |
|-------------------------------| Aviso · Pidió hablar con una persona       |
| Historial del cliente          | [Abrir chat]                               |
|                                |                                            |
|                                | Visita registrada / servicios              |
|                                |                                            |
|                                | [Registrar / editar visita]                |
|                                | [Cancelar] [Corregir asistencia]          |
+----------------------------------------------------------------------------+
```

Las acciones administrativas de inasistencia quedan separadas y requieren su
confirmación actual; no se mezclan con «Registrar visita».

### 6. Detalle de cita · gerente

**Móvil · 390 px**

```text
+--------------------------------------+
| UMBRA · Punto de venta               |
+--------------------------------------+
| < Agenda                             |
| Elena Ruiz               Pendiente   |
| Jueves 17 dic · 12:20–12:40          |
|                                      |
| [ Abrir chat de esta cita ]          |
|                                      |
| Historial anterior                  |
| 3 nov · 10:00 · Finalizada           |
| 7 oct · 12:20 · Finalizada            |
|                                      |
| Acciones                             |
| [ Registrar visita ]                |
| [ Editar servicios ]                |
|                                      |
| Caja       Registros          Agenda |
+--------------------------------------+
```

**Escritorio · 1440 px**

```text
+----------------------------------------------------------------------------+
| UMBRA · Punto de venta       Caja   Registros   Agenda                      |
+----------------------------------------------------------------------------+
| < Agenda                Detalle de cita                                    |
|-------------------------------+--------------------------------------------|
| Elena Ruiz                     | Jueves 17 dic · 12:20–12:40               |
| Pendiente                      | [Abrir chat de esta cita]                 |
|                                |                                            |
| Historial anterior             | Qué hacer ahora                            |
| 3 nov · 10:00 · Finalizada     | [Registrar visita]                        |
| 7 oct · 12:20 · Finalizada     | [Editar servicios]                        |
|                                |                                            |
| Solo fecha, hora y estado.     | Sin teléfono ni acciones de inasistencia. |
+----------------------------------------------------------------------------+
```

Si la cita no es de hoy o la ventana termina, se reemplaza «Abrir chat» por el
estado y la hora de reapertura; no se deja un compositor aparentemente activo.

### 7. Panel «Fallos del bot» · solo administrador

**Móvil · 390 px**

```text
+--------------------------------------+
| UMBRA · Punto de venta               |
+--------------------------------------+
| Fallos del bot                       |
| Nuevos 4   Graves 1   Pendientes 2   |
| Monitor revisó hace 38 min           |
| [ Estado v ] [ Gravedad v ]          |
|                                      |
| ALTA · Cliente pendiente             |
| El bot no resolvió la solicitud      |
| [ Revisar caso ]                     |
| ------------------------------------ |
| MEDIA · Resuelto a mano              |
| Evidencia disponible                |
|                                      |
| Caja   Registros   Clientes   Bot    |
+--------------------------------------+
```

**Escritorio · 1440 px**

```text
+----------------------------------------------------------------------------+
| UMBRA · Punto de venta       Caja   Registros   Clientes   Bot              |
+----------------------------------------------------------------------------+
| Fallos del bot     Nuevos 4   Graves 1   Clientes pendientes 2              |
| Última revisión: hace 38 min     [Estado v] [Gravedad v]                    |
|------------------------------+---------------------------------------------|
| ALTA · Cliente pendiente     | Caso seleccionado                           |
| Bot no resolvió la solicitud| Qué pidió / qué respondió / causa probable |
| [Abrir caso]                 | Evidencia en conversación                  |
|------------------------------|                                             |
| MEDIA · Resuelto a mano      | [Descartar] [Resuelto a mano]              |
| ...                          | [Corregir y desplegar]                      |
+----------------------------------------------------------------------------+
```

El gerente no ve la pestaña ni puede llamar sus rutas. El aviso de monitor detenido
se vuelve una línea de estado visible, no una tarjeta de alerta genérica.

## Reglas de accesibilidad y adaptación

- Objetivos táctiles de al menos `44 × 44 px`; acción principal en la mitad inferior
  del móvil cuando sea una tarea de una mano.
- Foco de teclado visible de `2 px`, con offset y contraste medible sobre porcelana,
  tinta, vino y verde botella.
- Contraste WCAG AA para texto normal y controles. No se comunica estado solo con
  color; se combina etiqueta, forma o icono.
- Conversación: compositor fijo, área segura de iPhone y ajuste ante teclado virtual
  con `100dvh`/`visualViewport`; el campo activo permanece visible.
- Respetar `prefers-reduced-motion`; no animar de forma continua contadores ni avisos.
  El cambio de cita puede usar una transición breve solo si el movimiento está permitido.
- Títulos y cuerpo alineados a la izquierda; horas e importes tabulares; evitar texto
  centrado salvo estados vacíos breves.
- La misma información y acciones mantienen nombres constantes en agenda, detalle,
  chat y confirmación.

## Revisión contra el brief: decisiones antiplantilla

- No usar la combinación crema cálida, serif editorial y terracota: es una salida
  común y no corresponde al lenguaje operativo de esta barbería. Se eligieron
  porcelana fría, acero, vino y verde botella.
- No usar tarjetas pastel redondeadas para «Envió una queja · 18 min». Se convierte
  en una franja de atención sólida, ligada a la hora y a una acción directa.
- No convertir cada dato en una tarjeta con sombra ni poner etiquetas en mayúsculas
  sobre cada título. La agenda es un riel cronológico y las divisiones indican
  agrupación real.
- El único gesto visual dominante será la marca vino sobre la cita que requiere
  atención. El resto queda silencioso para que la barbería pueda escanear el turno.
- La identidad no depende de tijeras, rayas de barber pole ni gradientes decorativos:
  aparece en el vocabulario de turnos, la tipografía condensada de las horas y el
  sistema de señales de taller.

## Después de aprobar

Solo tras el visto bueno se implementará el rediseño de la etapa 8 y las pantallas
que correspondan a las etapas intermedias aprobadas. Se revisarán capturas con datos
ficticios a `390 × 844` y `1440 × 900`, como administrador y gerente donde aplique;
antes de entregarlas se hará autocrítica de jerarquía, densidad, foco, teclado,
contraste y datos visibles.
