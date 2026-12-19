# Traspaso: chat, gerente, IA y rediseño del POS de UMBRA

Preparado el 2026-12-17 por Claude para que otra IA implemente. **Aquí no hay código nuevo del POS**: solo investigación, decisiones, plan y prompt.

## Orden de lectura (30 minutos)
| # | Archivo | Para qué |
|---|---|---|
| 00 | este archivo | mapa y reglas absolutas |
| 01 | `01-contexto-y-reglas.md` | cómo está armado el POS, qué ya existe, qué no se toca |
| 02 | `02-bug-apelaciones.md` | causa exacta del 409 de apelaciones y su arreglo (etapa 1) |
| 03 | `03-divergencia-servidor.md` | **leer antes de tocar `server/`**: producción y local no son el mismo código |
| 04 | `04-inventario-rutas-y-telefonos.md` | todas las rutas, dónde viaja el teléfono, qué ve hoy el gerente |
| 05 | `05-plan-por-etapas.md` | etapas 0–9 con archivos, datos, pruebas y criterio de «hecho» |
| 06 | `06-despliegue-y-reversa.md` | cómo se despliega (cuando el dueño lo pida) y cómo se regresa |
| 07 | `07-variables-y-datos-externos.md` | variables de entorno, webhook de Chatwoot, ffmpeg, OpenAI |
| 08 | `08-especificacion-del-dueno.md` | **el pedido original, sin cambios. Manda sobre cualquier nota mía** |
| 09 | `09-prompt-maestro.md` | el prompt listo para pegar a la IA que implemente |
| — | `_rutas_generado.md` | tabla cruda generada por script (apoyo de 04) |

## Reglas absolutas (del dueño; no se negocian)
1. **No desplegar a producción** hasta que el dueño lo pida. Al pedirlo: avisar antes y después, respaldar BD y código, y decir cómo regresar.
2. **Nunca escribir a un cliente real.** Envíos de prueba solo al número +5214431313805.
3. **No tocar** la carpeta `UMBRA ChatBot` ni nada de n8n.
4. El navegador **nunca** habla con Chatwoot ni con OpenAI: todo pasa por `server/`, que valida sesión, rol, horario y ventana. Tokens solo por variable de entorno; nunca en código ni frontend.
5. **No cambiar contraseñas ni PIN.** No imprimir secretos. No commitear `.env`, `docker-compose.yml` ni scripts con secretos.
6. Sin teléfonos ni mensajes de clientes en logs ni commits.
7. Un commit claro por etapa. Correr **toda** la suite antes de cada commit.
8. Dos puntos de parada obligatorios para pedir visto bueno al dueño: **plan de diseño (etapa 3)** y **cualquier cosa que cambie el alcance o tenga riesgo**.
9. **No usar `--deploy-server`** (ver 03). Está bloqueado a propósito.

## Estado de partida (verificado el 2026-12-17)
- Rama `master`, sin remoto. Último commit útil: `d02e9bb`. Suite del servidor: 161 pruebas pasan; frontend: 34 pasan; typecheck, lint y build sin errores.
- **Ya en producción** (desplegado y verificado): chat con clientes (solo número de prueba), panel «Fallos del bot» (solo admin), PIN de admin y gerente solo desde el entorno. Bundle `index-CnxULpVB.js`.
- **No existe aún**: nada de las etapas 1–9 de este traspaso.
- Hay ~46 archivos sin versionar en la raíz (scripts `.py` de diagnóstico, `docs/`, etc.). Muchos contienen secretos o datos reales: **no hagas `git add .`**; añade archivos por nombre.

## Lo que sigue sin respuesta (preguntar al dueño en su momento)
Ver «Decisiones abiertas» al final de `05-plan-por-etapas.md`.
