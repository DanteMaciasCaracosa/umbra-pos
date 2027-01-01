# La limpieza no se acomoda sola cuando alguien se va: se pide, y se puede deshacer. Levante el banco antes (cambia datos).
from base import *
import urllib.parse

ok = mal = 0
def v(que, cond):
    global ok, mal
    if cond: ok += 1
    else: mal += 1; print('FALLA', que)

HOY = '2026-12-31'
def cuerpo(g): g.wait_for_timeout(600); return g.locator('body').inner_text()
def dia(): return pide('__sql?b=pos&q=' + urllib.parse.quote(f"SELECT data->'{HOY}' AS d FROM pos_state WHERE id=1"))[0]['d'] or {}
def menu(g): g.locator('.nv-nav button', has_text='Menú').click(); g.locator('.nv-ficha', has_text='Limpieza').click(); g.wait_for_timeout(700)
def atras(g): g.locator('.nv-capa:not(.nv-tapada) [aria-label="Regresar"], .nv-capa:not(.nv-tapada) [aria-label="Cerrar"]').first.click(); g.wait_for_timeout(500)
def hoy_turno(g): return g.locator('.nv-capa:not(.nv-tapada) .nv-aseo-on').first

with sync_playwright() as p:
    ahora = '2026-12-31T16:00:00-06:00'
    # el reloj del banco pasa al día de limpieza
    pide(f'__hora?d={HOY}&h=16:00')
    b, g = abre(p, pin='222222', hora=ahora)
    g.get_by_text('Citas de hoy').wait_for(); g.wait_for_timeout(1200)
    menu(g); antes = hoy_turno(g).inner_text(); foto(g, 'l-original')
    quien = antes.split('\n')
    nombres = [n for n in ('Ángel', 'David', 'Sebastián') if n in antes]
    v('hoy hay turno de limpieza', len(nombres) >= 1)
    fuera = nombres[0]; atras(g)

    # ticket sin esa persona y «Aplicar al resto del día»
    g.locator('.nv-nav button', has_text='Inicio').click(); g.get_by_role('button', name='Nuevo ticket').click(); g.wait_for_timeout(700)
    g.locator('.nv-serv', has_text='Corte').first.click(); g.locator('.nv-fila, button', has_text='Barberos').first.click(); g.wait_for_timeout(500)
    g.get_by_role('checkbox', name=fuera).click()
    v('sin «resto del día» no se ofrece', g.get_by_text(f'Acomodar limpieza sin {fuera}').count() == 0)
    g.get_by_text('Aplicar al resto del día').click(); g.wait_for_timeout(400); foto(g, 'l-hoja')
    v('se ofrece, apagado', g.get_by_role('switch', name=f'Acomodar limpieza sin {fuera}').get_attribute('aria-checked') == 'false')
    g.get_by_role('button', name='Listo', exact=True).click(); g.get_by_role('button', name='Guardar', exact=True).click(); g.wait_for_timeout(1800)
    g.get_by_role('button', name='Continuar').click(); g.wait_for_timeout(600)
    v('quedó fuera el resto del día', fuera not in dia().get('barberSelectionDefault', [fuera]) and not dia().get('limpiezaAcomodada'))

    menu(g); t = hoy_turno(g).inner_text(); foto(g, 'l-sin-acomodar')
    v('no se acomoda sola', fuera in t and 'Cubre a' not in t and 'Ya no está hoy' in t)
    hoy_turno(g).get_by_role('button', name=f'Acomodar sin {fuera}').click(); g.wait_for_timeout(1500)
    t = hoy_turno(g).inner_text(); foto(g, 'l-acomodada')
    v('se acomoda al pedirlo', f'Cubre a {fuera}' in t and dia().get('limpiezaAcomodada') is True)
    b.close()

    # el administrador ve lo mismo y puede deshacerlo
    b, g = abre(p, pin='111111', hora=ahora)
    g.get_by_text('Citas de hoy').wait_for(); g.wait_for_timeout(1200)
    menu(g); v('administrador la ve acomodada', f'Cubre a {fuera}' in hoy_turno(g).inner_text())
    hoy_turno(g).get_by_role('button', name='Dejar como estaba').click(); g.wait_for_timeout(1500)
    t = hoy_turno(g).inner_text()
    v('deshecho', 'Cubre a' not in t and fuera in t and not dia().get('limpiezaAcomodada'))
    v('sin errores', not [e for e in g.errores if 'accounts.google' not in e and '403' not in e])
    b.close()
print(f'{ok} bien, {mal} mal')
