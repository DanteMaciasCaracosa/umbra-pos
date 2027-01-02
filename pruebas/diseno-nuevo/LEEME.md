# Pruebas del diseño nuevo (administrador y gerente)

Recorren la pantalla real en un navegador contra el servidor real del POS, con una base local y un Chatwoot inventado (nada sale a internet).

    npm run build
    node pruebas/diseno-nuevo/banco.mjs dist 23880 <carpeta_servidor> <carpeta_esquemas> &   # PostgreSQL en 127.0.0.1:5544, usuario postgres
    python3 pruebas/diseno-nuevo/toques.py    # citas, tickets, gastos, registros, caja y dashboard contra el servidor, retardos, clientes, espera
    # volver a levantar el banco (los toques cambian datos)
    python3 pruebas/diseno-nuevo/toques2.py   # chats, botón de regresar, error de red, volver al diseño anterior, entrada del gerente
    python3 pruebas/diseno-nuevo/turno.py     # «Aplicar al resto del día»: tickets y fases con quienes quedan
    python3 pruebas/diseno-nuevo/inicio.py    # el inicio en lista: silla de cada cita, orden y registro (teléfono y computadora)
    # volver a levantar el banco
    python3 pruebas/diseno-nuevo/graficas.py  # el anillo de Caja y las barras de ventas, con el dedo, contra el servidor (no cambia datos)
    python3 pruebas/diseno-nuevo/inventario.py # inventario y fallas: contar, comprar, gastar, vender polvo, reportar y resolver (levantar el banco antes)
    # volver a levantar el banco
    python3 pruebas/diseno-nuevo/toques3.py   # barberos (alta, edición, baja, regreso) y versión de computadora
    # volver a levantar el banco
    python3 pruebas/diseno-nuevo/limpieza.py  # con alguien fuera, la limpieza se acomoda solo si se pide (levantar el banco antes)
    python3 pruebas/diseno-nuevo/gerente.py   # gerente: lo que ve y lo que no, citas, chat por horario, caja, cierre del día, registros, espera, retardos

Los esquemas (`clientes.sql`, `pos_umbra.sql`) son la estructura sin datos de las dos bases, igual que en `pruebas/dinero`.
