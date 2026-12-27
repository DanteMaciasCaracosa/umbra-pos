# Pruebas del dinero

`pruebas.ts` corre el servidor real del POS contra un PostgreSQL local y compara **cada número** (servidor, pantalla de cada celular, día, semana, mes y
desglose diario) con `contador.mjs`, un cálculo aparte en centavos enteros que no usa código del POS. También lleva un libro de lo que el POS confirmó:
no puede sobrar ni faltar un registro.

    npx tsx pruebas/dinero/pruebas.ts <carpeta_servidor> <carpeta_esquemas> 1/1 nuevo [--solo texto] [--reales datos.json]
    npx tsx pruebas/dinero/pantalla.ts <carpeta_servidor> <carpeta_esquemas> <dist>      # navegador real, tres celulares

`AZAR` y `MESES` cambian cuántas jornadas y periodos al azar se corren. Los esquemas son la estructura (sin datos) de las dos bases. Si cambian precios,
barberos o comisiones hay que cambiarlos también en `contador.mjs`, a mano y desde la regla del negocio.
