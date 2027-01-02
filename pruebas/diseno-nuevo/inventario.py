# Inventario y fallas: el administrador cuenta y compra, el gerente gasta y reporta, y el polvo en venta
# baja solo con las ventas. El administrador pone desde cuántos se avisa. Con el banco recién levantado.
import re, urllib.parse
from base import *

ok = mal = 0
def v(que, cond):
    global ok, mal
    if cond: ok += 1
    else: mal += 1; print('FALLA', que)

def capa(g): return g.locator('.nv-capa:not(.nv-tapada)').last
def regresa(g):
    while g.locator('.nv-capa:not(.nv-tapada) .nv-cabeza button').count():
        capa(g).locator('.nv-cabeza button').first.click(); g.wait_for_timeout(600)
def con_nombre(donde, g, nombre): return donde.locator('.nv-inv').filter(has=g.locator('xpath=.//b[normalize-space(.)="%s"]' % nombre))
def apartado(g, nombre): return con_nombre(g.locator('.nv-inv-inicio'), g, nombre)
def dice_apartado(g, nombre): return apartado(g, nombre).locator('small').inner_text()
def al_apartado(g, nombre):
    regresa(g); apartado(g, nombre).click(); g.wait_for_timeout(700)
def pest(g, n):
    g.locator('.nv-nav button', has_text=n).click(); g.wait_for_timeout(600)
def hoja(g): return g.locator('[role=dialog]').last
def boton(donde, n): return donde.get_by_role('button', name=n, exact=True)
def tarjeta(g, nombre): return con_nombre(capa(g), g, nombre)
def dice(g, nombre): return tarjeta(g, nombre).locator('small').inner_text()
def teclea(g, n): hoja(g).locator('input[aria-label="Cantidad"]').fill(str(n))
def cierra(g): boton(hoja(g), 'Cerrar').click(); g.wait_for_timeout(300)
def contar(g, nombre, n, donde=None):
    tarjeta(g, nombre).click(); g.wait_for_timeout(400); boton(hoja(g), 'Capturar cuántos hay').click(); g.wait_for_timeout(300)
    if donde: boton(hoja(g), donde).click()
    teclea(g, n); boton(hoja(g), 'Guardar').click(); g.wait_for_timeout(1200)
LIMPIA = lambda e: [x for x in e if 'accounts.google' not in x and '403' not in x]
IMAGENES = "[...document.querySelectorAll('.nv img')].every(x=>x.complete&&x.naturalWidth>0)"

with sync_playwright() as p:
    pide('__hora?h=15:52')
    b, g = abre(p)
    g.get_by_text('Citas de hoy').wait_for(); g.wait_for_timeout(800)
    v('admin: pestañas', g.locator('.nv-nav button').all_inner_texts() == ['Inicio', 'Inventario', 'Caja', 'Gastos', 'Menú'])
    pest(g, 'Inventario'); g.wait_for_timeout(800); foto(g, 'i_0_apartados')
    v('cuatro apartados en tarjetas de dos en dos', g.locator('.nv-inv-inicio .nv-inv').count() == 4
      and apartado(g, 'Insumos de trabajo').bounding_box()['y'] == apartado(g, 'Limpieza').bounding_box()['y'])
    v('sin contar', [dice_apartado(g, x) for x in ('Insumos de trabajo', 'Limpieza', 'Productos para venta', 'Fallas de herramientas')] == ['6 sin contar', '5 sin contar', '1 sin contar', 'Sin fallas'])
    total = 0
    for nombre, cuantos in (('Insumos de trabajo', 6), ('Limpieza', 5), ('Productos para venta', 1), ('Fallas de herramientas', 12)):
        al_apartado(g, nombre); v(f'{nombre}: {cuantos}', capa(g).locator('.nv-inv').count() == cuantos)
        v(f'{nombre}: imágenes cargadas', g.evaluate(IMAGENES)); foto(g, 'i_1_' + nombre.split()[0].lower())
    al_apartado(g, 'Limpieza'); tarjeta(g, 'Cloro').click(); g.wait_for_timeout(500); foto(g, 'i_2_hoja_sin_contar')
    v('sin contar: no se consume ni se compra', boton(hoja(g), 'Registrar consumo').count() == 0 and boton(hoja(g), 'Sumar compra').count() == 0)
    cierra(g); contar(g, 'Cloro', 3)
    v('cloro: 3', dice(g, 'Cloro') == '3 disponibles')
    al_apartado(g, 'Insumos de trabajo'); contar(g, 'Polvo', 5, 'En la barbería')
    v('polvo barbería 5', dice(g, 'Polvo') == '5 disponibles')
    al_apartado(g, 'Productos para venta'); contar(g, 'Polvo', 10)
    v('polvo venta 10', dice(g, 'Polvo') == '10 para venta')
    tarjeta(g, 'Polvo').click(); g.wait_for_timeout(500); foto(g, 'i_4_hoja_polvo')
    v('hoja del polvo con los dos apartados', 'En la barbería' in hoja(g).inner_text() and 'Para venta' in hoja(g).inner_text())
    cierra(g)
    al_apartado(g, 'Limpieza'); tarjeta(g, 'Cloro').click(); g.wait_for_timeout(400); boton(hoja(g), 'Sumar compra').click(); g.wait_for_timeout(300); teclea(g, 2); boton(hoja(g), 'Guardar').click(); g.wait_for_timeout(1200)
    v('compra: 5', dice(g, 'Cloro') == '5 disponibles')
    nav = g.locator('.nv-nav button', has_text='Inventario')
    regresa(g)
    v('sin punto rojo con existencias de sobra', nav.locator('i').count() == 0)
    regresa(g)
    v('las cinco tarjetas caben sobre la barra', max(x.bounding_box()['y'] + x.bounding_box()['height'] for x in g.locator('.nv-inv-inicio .nv-inv').all()) < g.locator('.nv-nav').bounding_box()['y'] - 20)
    v('cinco apartados con Movimientos', g.locator('.nv-inv-inicio .nv-inv').count() == 5)
    # el mínimo de cada producto lo pone el administrador
    al_apartado(g, 'Limpieza'); tarjeta(g, 'Cloro').click(); g.wait_for_timeout(400)
    v('sin mínimo: avisa al acabarse', 'Se acabe' in hoja(g).locator('.nv-inv-minimo').inner_text())
    hoja(g).locator('.nv-inv-minimo').click(); g.wait_for_timeout(300); teclea(g, 5); foto(g, 'i_4b_minimo'); boton(hoja(g), 'Guardar').click(); g.wait_for_timeout(1500)
    v('cloro por acabarse', dice(g, 'Cloro') == 'Quedan 5')
    regresa(g); foto(g, 'i_4c_por_acabarse')
    v('el apartado lo dice', dice_apartado(g, 'Limpieza') == '1 por acabarse')
    v('punto rojo por pocas existencias', nav.locator('i').count() == 1)

    # vender polvo en un ticket descuenta solo el de venta
    pest(g, 'Inicio'); boton(g, 'Nuevo ticket').click(); g.wait_for_timeout(900)
    g.locator('.nv-capa .nv-serv', has_text='Productos').click(); g.wait_for_timeout(500); boton(hoja(g), 'Agregar uno').click(); hoja(g).get_by_role('button', name=re.compile(r'^Agregar \$400')).click(); g.wait_for_timeout(400)
    boton(g, 'Guardar').click(); g.wait_for_timeout(2500)
    if g.locator('.nv-listo').count(): g.locator('.nv-listo button').last.click(); g.wait_for_timeout(500)
    pest(g, 'Inventario'); g.wait_for_timeout(1500)
    al_apartado(g, 'Productos para venta'); v('venta descuenta 2', dice(g, 'Polvo') == '8 para venta')
    al_apartado(g, 'Insumos de trabajo'); v('venta no toca el de la barbería', dice(g, 'Polvo') == '5 disponibles')
    b.close()

    b, g = abre(p, pin='222222')
    g.get_by_text('Citas de hoy').wait_for(); g.wait_for_timeout(800)
    v('gerente: pestañas', g.locator('.nv-nav button').all_inner_texts() == ['Inicio', 'Inventario', 'Caja', 'Registros', 'Menú'])
    pest(g, 'Inventario'); g.wait_for_timeout(900); foto(g, 'i_5_gerente')
    v('gerente ve el punto rojo', g.locator('.nv-nav button', has_text='Inventario').locator('i').count() == 1)
    al_apartado(g, 'Limpieza'); tarjeta(g, 'Cloro').click(); g.wait_for_timeout(400)
    v('gerente no cambia el mínimo', hoja(g).locator('.nv-inv-minimo').count() == 0)
    v('gerente no compra ni corrige', all(boton(hoja(g), x).count() == 0 for x in ('Sumar compra', 'Corregir existencia', 'Capturar cuántos hay')))
    boton(hoja(g), 'Agregar uno').click(); foto(g, 'i_6_consumo'); boton(hoja(g), 'Registrar consumo').dblclick(); g.wait_for_timeout(1500)
    v('consumo una sola vez: 3', dice(g, 'Cloro') == 'Quedan 3')
    tarjeta(g, 'Cloro').click(); g.wait_for_timeout(400); teclea(g, 9)
    v('no deja gastar de más', boton(hoja(g), 'Registrar consumo').is_disabled())
    teclea(g, 3); boton(hoja(g), 'Registrar consumo').click(); g.wait_for_timeout(1500)
    v('agotado', dice(g, 'Cloro') == 'Agotado')
    al_apartado(g, 'Insumos de trabajo'); tarjeta(g, 'After shave').click(); g.wait_for_timeout(400)
    v('gerente: sin contar no consume', boton(hoja(g), 'Registrar consumo').count() == 0 and 'administrador' in hoja(g).inner_text())
    cierra(g)
    al_apartado(g, 'Movimientos'); filas = capa(g).locator('button.nv-gasto'); foto(g, 'i_7_movimientos')
    v('gerente solo anula sus consumos', filas.count() == 2 and all('Consumo, gerente' in x for x in filas.all_inner_texts()))
    filas.first.click(); g.wait_for_timeout(500); boton(hoja(g), 'Anular movimiento').click(); g.wait_for_timeout(1500)
    al_apartado(g, 'Limpieza'); v('anulado: regresan 3', dice(g, 'Cloro') == 'Quedan 3')

    def falla_de(nombre):
        tarjeta(g, nombre).click(); g.wait_for_timeout(500)
    al_apartado(g, 'Fallas de herramientas')
    v('bledo, cepillo y bledo/cepillo por separado', all(tarjeta(g, x).count() == 1 for x in ('Bledo', 'Cepillo', 'Bledo/cepillo')))
    falla_de('Peineta'); foto(g, 'i_8_sin_fallas')
    v('sin fallas', 'Sin fallas reportadas' in hoja(g).inner_text())
    boton(hoja(g), 'Reportar falla').click(); g.wait_for_timeout(500)
    hoja(g).locator('textarea').fill('Se le rompieron dos dientes 4430001234')
    v('pide la medida', boton(hoja(g), 'Enviar reporte').is_disabled())
    boton(hoja(g), '1.5').click(); foto(g, 'i_9_reporte'); boton(hoja(g), 'Enviar reporte').click(); g.wait_for_timeout(1500)
    v('pendiente en la tarjeta', dice(g, 'Peineta') == '1 pendiente')
    falla_de('Peineta'); t = hoja(g).inner_text()
    v('reporte a la vista', 'Peineta del 1.5' in t and 'Pendiente' in t)
    v('gerente no resuelve', boton(hoja(g), 'Marcar resuelta').count() == 0)
    v('el gerente no ve teléfonos escritos en el reporte', '4430001234' not in t)
    cierra(g)
    falla_de('Otra herramienta'); boton(hoja(g), 'Reportar falla').click(); g.wait_for_timeout(400)
    hoja(g).locator('[aria-label="Cuál herramienta"]').fill('Espejo de mano'); hoja(g).locator('textarea').fill('Está estrellado'); boton(hoja(g), 'Enviar reporte').click(); g.wait_for_timeout(1500)
    falla_de('Otra herramienta'); v('otra herramienta', 'Espejo de mano' in hoja(g).inner_text()); cierra(g)
    falla_de('Bledo/cepillo'); boton(hoja(g), 'Reportar falla').click(); g.wait_for_timeout(400)
    hoja(g).locator('textarea').fill('Se le caen las cerdas'); boton(hoja(g), 'Enviar reporte').click(); g.wait_for_timeout(1500)
    v('falla de bledo/cepillo guardada', dice(g, 'Bledo/cepillo') == '1 pendiente' and dice(g, 'Bledo') == 'Sin fallas')
    v('sin errores del gerente', not LIMPIA(g.errores))
    if LIMPIA(g.errores): print(g.errores[:6])
    b.close()

    b, g = abre(p)
    g.get_by_text('Citas de hoy').wait_for(); g.wait_for_timeout(1500)
    v('punto rojo en Inventario', g.locator('.nv-nav button', has_text='Inventario').locator('i').count() == 1)
    pest(g, 'Inventario'); g.wait_for_timeout(900); foto(g, 'i_10_admin')
    v('3 pendientes', dice_apartado(g, 'Fallas de herramientas') == '3 pendientes')
    al_apartado(g, 'Fallas de herramientas'); foto(g, 'i_11_fallas_admin')
    tarjeta(g, 'Peineta').click(); g.wait_for_timeout(500); foto(g, 'i_11b_hoja_peineta')
    boton(hoja(g), 'Marcar resuelta').click(); g.wait_for_timeout(500); boton(hoja(g), 'Marcar resuelta').click(); g.wait_for_timeout(1500)
    foto(g, 'i_12_resuelta')  # al resolver se queda en la hoja de la herramienta
    v('resuelta', boton(hoja(g), 'Marcar resuelta').count() == 0 and 'Resuelta' in hoja(g).inner_text())
    cierra(g); regresa(g)
    v('quedan dos pendientes', dice_apartado(g, 'Fallas de herramientas') == '2 pendientes')
    v('sin errores del admin', not LIMPIA(g.errores))
    if LIMPIA(g.errores): print(g.errores[:6])
    b.close()

    b, g = abre(p, ancho=320, alto=640)
    g.get_by_text('Citas de hoy').wait_for(); pest(g, 'Inventario'); g.wait_for_timeout(900); foto(g, 'i_13_chico')
    ANCHO = "document.documentElement.scrollWidth<=320&&[...document.querySelectorAll('.nv main')].every(x=>x.scrollWidth<=x.clientWidth)"
    v('320: sin desbordes', g.evaluate(ANCHO))
    al_apartado(g, 'Fallas de herramientas'); foto(g, 'i_13b_chico_fallas')
    v('320: sin desbordes en un apartado', g.evaluate(ANCHO))
    b.close()
    b, g = abre(p, ancho=1360, alto=860, movil=False)
    g.get_by_text('Citas de hoy').wait_for(); g.locator('.nv-lado nav button', has_text='Inventario').click(); g.wait_for_timeout(900); foto(g, 'i_14_pc')
    apartado(g, 'Fallas de herramientas').click(); g.wait_for_timeout(900); foto(g, 'i_15_pc_fallas')
    v('pc: las doce herramientas', g.locator('.nv-inv', has_text='Secadora').count() == 1)
    b.close()
print(f'{ok} bien, {mal} mal')
