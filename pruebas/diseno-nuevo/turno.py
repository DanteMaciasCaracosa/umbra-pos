import os, sys, urllib.parse
# «Aplicar al resto del día»: apagado mientras lo marcado sea lo de siempre; al aplicarlo, los tickets que siguen ya vienen así
# y las fases se reparten entre quienes quedan. Con el banco recién levantado.
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from base import *
bien = mal = 0
def ok(x, que):
    global bien, mal
    if x: bien += 1
    else: mal += 1; print('MAL', que)
dia = lambda: pide('__sql?b=pos&q=' + urllib.parse.quote("SELECT data->'2026-12-30'->'barberSelectionDefault' d FROM pos_state WHERE id=1"))[0]['d']
with sync_playwright() as p:
    b, g = abre(p); g.locator('.nv-inicio .nv-cita').first.wait_for(); g.wait_for_timeout(900)
    fila = lambda quien: g.locator('.nv-inicio .nv-cita', has_text=quien)
    def fases(esperado, que):
        g.wait_for_timeout(600)
        x = {q: fila(q).inner_text() for q in ('Andrés Vega', 'Emilio Rey', 'Marco Díaz') if 'Asistió' not in fila(q).inner_text()}
        for q, t in x.items(): ok(esperado[q] in t, f'{que}: {q} {t!r}')
    def abre_ticket(quien):
        fila(quien).scroll_into_view_if_needed(); fila(quien).click(); g.wait_for_timeout(700)
        g.get_by_role('button', name='Registrar visita').click(); g.wait_for_timeout(700)
    def hoja():
        g.get_by_role('button', name=__import__('re').compile('^Barberos')).click(); g.wait_for_timeout(600); return g.locator('.nv-hoja')
    marca = lambda quien: g.locator('.nv-hoja').get_by_role('checkbox', name=quien)
    palanca = lambda: g.locator('.nv-hoja').get_by_role('switch')
    def corte():
        x = g.locator('.nv-capa:not(.nv-tapada) .nv-serv', has_text='Corte'); ok(x.get_attribute('aria-pressed') == 'false', 'el corte no viene elegido'); x.click()
    def guarda():
        corte(); g.get_by_role('button', name='Guardar').click(); g.get_by_role('button', name='Continuar').click(); g.wait_for_timeout(700)
        x = g.locator('.nv-capa').get_by_role('button', name='Regresar')
        if x.count(): x.first.click(); g.wait_for_timeout(700)
    fases({'Andrés Vega': 'Fase 1, con Ángel', 'Emilio Rey': 'Fase 2, con David', 'Marco Díaz': 'Fase 3, con Sebastián'}, 'con tres')
    # quitar a Sebastián para el resto del día, al registrar la de las 2:00
    abre_ticket('Óscar León'); hoja()
    ok(palanca().is_disabled() and palanca().get_attribute('aria-checked') == 'false', 'con los tres marcados, apagado'); foto(g, 'm_54_apagado')
    marca('Sebastián').click(); ok(palanca().is_enabled() and palanca().get_attribute('aria-checked') == 'false', 'al desmarcar uno se habilita, sin marcarse solo')
    marca('Sebastián').click(); ok(palanca().is_disabled(), 'al volver a marcarlo se apaga')
    marca('Sebastián').click(); palanca().click(); ok(palanca().get_attribute('aria-checked') == 'true', 'se puede activar'); foto(g, 'm_55_activado')
    g.locator('.nv-hoja').get_by_role('button', name='Listo').click(); g.wait_for_timeout(500); guarda()
    ok(sorted(dia()) == sorted(['Ángel', 'David']), f'el día queda con dos {dia()}')
    fases({'Andrés Vega': 'Fase 1, con Ángel', 'Emilio Rey': 'Fase 2, con David', 'Marco Díaz': 'Fase 2, con David'}, 'con dos'); foto(g, 'm_56_dos_fases')
    fila('Marco Díaz').click(); g.wait_for_timeout(800); ok('Fase 2, con David' in g.locator('.nv-capa').inner_text() and g.locator('.nv-capa .nv-fases > span').count() == 2, 'dentro de la cita, dos barras'); foto(g, 'm_57_cita_dos')
    g.get_by_role('button', name='Registrar visita').click(); g.wait_for_timeout(700); hoja()
    ok([marca(q).get_attribute('aria-checked') for q in ('Ángel', 'David', 'Sebastián')] == ['true', 'true', 'false'], 'el siguiente ya viene sin Sebastián'); ok(palanca().is_disabled(), 'lo de ahora ya es lo normal: apagado')
    # dejar a uno solo
    marca('David').click(); palanca().click(); g.locator('.nv-hoja').get_by_role('button', name='Listo').click(); g.wait_for_timeout(500); guarda()
    ok(dia() == ['Ángel'], f'queda uno {dia()}')
    fases({'Andrés Vega': 'Fase 1, con Ángel', 'Emilio Rey': 'Fase 1, con Ángel'}, 'con uno')
    # regresan: en un ticket sin cita se marcan los tres y se aplica
    g.get_by_role('button', name='Nuevo ticket').click(); g.wait_for_timeout(700); hoja()
    ok(marca('Sebastián').get_attribute('aria-checked') == 'false' and palanca().is_disabled(), 'el ticket sin cita también viene así')
    marca('David').click(); marca('Sebastián').click(); ok(palanca().is_enabled(), 'para regresarlos se habilita'); palanca().click()
    g.locator('.nv-hoja').get_by_role('button', name='Listo').click(); g.wait_for_timeout(500); corte(); g.get_by_role('button', name='Guardar').click(); g.get_by_role('button', name='Continuar').click(); g.wait_for_timeout(900)
    fases({'Andrés Vega': 'Fase 1, con Ángel', 'Emilio Rey': 'Fase 2, con David'}, 'de regreso tres')
    g.reload(); entra(g); g.locator('.nv-inicio .nv-cita').first.wait_for(); g.wait_for_timeout(900); fases({'Andrés Vega': 'Fase 1, con Ángel', 'Emilio Rey': 'Fase 2, con David'}, 'al volver a entrar')
    ok(not g.errores, str(g.errores)); b.close()
print(f'{bien} bien, {mal} mal')
