import os
# Productos: vender, ver la venta en «Ventas recientes», corregirla y eliminarla. Con el banco recién levantado.
exec(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'toques.py')).read().split("with sync_playwright() as p:")[0])
with sync_playwright() as p:
    t = T(p); g = t.g; dia = lambda: q('SELECT data FROM pos_state WHERE id=1', 'pos')[0]['data']['2026-12-30']; n0 = len(dia()['tickets'])
    caja = lambda: (t.nav('Caja'), g.wait_for_timeout(400), g.locator('.nv-base .nv-reparte article').last.locator('p b').inner_text())[2]
    antes = caja(); t.nav('Productos'); filas = g.locator('.nv-base .nv-gasto'); foto(g, 'v_0'); ok(filas.count() == 5, f'cinco a la vista {filas.count()}'); g.get_by_role('button', name='Ver más').click(); ok(filas.count() == 15, 'ver más')
    g.get_by_role('button', name=RX('^Polvo\\s*\\$200$')).first.click(); t.boton(RX('^Agregar \\$200'), t.hoja()); g.get_by_role('button', name='Cobrar $200').click(); ok('$200' in t.listo(), 'venta'); g.wait_for_timeout(500)
    x = filas.first.inner_text(); ok('Polvo' in x and '$200' in x and 'Miércoles 30 de diciembre de 2026, 3:5' in x, f'la venta queda arriba {x}'); foto(g, 'v_1')
    filas.first.click(); g.wait_for_timeout(300); foto(g, 'v_2'); t.boton('Cancelar', t.hoja()); g.wait_for_timeout(300); ok(len(dia()['tickets']) == n0 + 1, 'cancelar no cambia nada')
    filas.first.click(); t.boton('Editar venta', t.hoja()); g.wait_for_timeout(300); ok(t.hoja().get_by_role('button', name='Guardar $200').is_disabled(), 'sin cambio no guarda'); t.boton('Agregar uno', t.hoja()); foto(g, 'v_3'); t.boton('Guardar $400', t.hoja()); t.aviso('Venta actualizada'); z = dia()['tickets'][-1]; ok(len(dia()['tickets']) == n0 + 1 and z['total'] == 400 and z['products'][0]['quantity'] == 2, f'editada {z}'); ok('× 2' in filas.first.inner_text() and '$400' in filas.first.inner_text(), 'se ve el cambio')
    num = lambda s: float(s.strip('$').replace(',', '')); ok(num(caja()) == num(antes) + 400, 'UMBRA recibe la venta en Caja'); g.locator('.nv-registros button').click(); g.wait_for_timeout(500); ok('Registros' in t.capa().inner_text() and 'Venta de producto' in t.capa().inner_text(), 'Caja lleva a los registros del día'); g.go_back(); g.wait_for_timeout(300)
    t.nav('Productos'); filas.first.click(); t.boton('Eliminar venta', t.hoja()); g.wait_for_timeout(300); foto(g, 'v_4'); ok('$400' in t.hoja().inner_text() and len(dia()['tickets']) == n0 + 1, 'pide confirmar'); t.boton('Eliminar venta', t.hoja()); t.aviso('Venta eliminada'); ok(len(dia()['tickets']) == n0, 'eliminada'); g.wait_for_timeout(400); ok(caja() == antes, 'Caja queda como estaba')
    t.nav('Productos'); g.locator('.nv-base .nv-gasto', has_text='Pablo Nava').first.click(); g.wait_for_timeout(500); ok('Editar visita' in t.capa().inner_text() and 'Pablo Nava' in t.capa().inner_text(), 'la de una visita abre su registro')
    ok(not g.errores, str(g.errores)); t.b.close()
print(f'{bien} bien, {mal} mal')
