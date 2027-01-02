# Reglas de trabajo — UMBRA POS

- Este repositorio es el código del POS. Producción (servidor 72.62.162.186) NO cambia por modificar este repositorio:
  solo se despliega cuando Dante lo pide explícitamente; avisar antes y después, con respaldo y forma de regresar.
- `server/` local y el servidor de producción han estado bifurcados (ver `docs/handoff/03-divergencia-servidor.md`):
  antes de desplegar algo de `server/`, comparar contra lo que corre en producción.
- Nunca subir contraseñas, PIN, tokens ni teléfonos/mensajes de clientes. Secretos solo por variables de entorno.
- El chatbot (repo `umbra-chatbot`, n8n, Chatwoot) es otro proyecto: no se modifica desde aquí.
- Envíos reales de prueba solo al +5214431313805.
- **Imágenes de objetos y herramientas del POS: siempre totalmente negros** (pedido de Dante, 2-ene-2027), aunque el real
  tenga otro color. Única excepción: los rollos de papel higiénico van en blanco (un blanco un poco más oscuro). Con la forma del objeto real, sin logotipos y con brillo para que se distinga. Se generan con
  `pruebas/diseno-nuevo/imagenes-inventario.py`.
- Antes de cada commit: `cd server && npm test`; en la raíz `npm run typecheck && npm run lint && npm test && npm run build`.
