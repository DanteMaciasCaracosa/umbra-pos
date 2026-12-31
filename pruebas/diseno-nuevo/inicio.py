import os, sys, urllib.parse
# El inicio es la lista de citas de hoy: cada renglón con su silla. Con el banco recién levantado.
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from base import *
bien = mal = 0
def ok(x, que):
    global bien, mal
    if x: bien += 1
    else: mal += 1; print('MAL', que)
DUDA = 'Más de 70 minutos sin registrar, quizá no asistió'
SIN, OCHO, DOS = 'Cliente sentado, sin confirmar', 'Cliente sentado, confirmó el aviso de las 8 p.m.', 'Cliente sentado, confirmó dos horas antes'
with sync_playwright() as p:
    for pc in (True, False):
        n = 'PC ' if pc else ''
        medida = dict(ancho=1440, alto=900, movil=False) if pc else {}
        b, g = abre(p, **medida); g.locator('.nv-inicio .nv-cita').first.wait_for(); g.wait_for_timeout(900)
        fila = lambda quien: g.locator('.nv-inicio .nv-cita', has_text=quien)
        silla = lambda quien: fila(quien).locator('.nv-turno-s').get_attribute('aria-label')
        for quien, cual in (('Andrés Vega', SIN), ('Emilio Rey', OCHO), ('Marco Díaz', DOS), ('Óscar León', DUDA), ('Diego Cruz', 'Atendido'), ('Raúl Peña', 'No asistió'), ('Luis Ramos', 'Por venir, confirmó el aviso de las 8 p.m.'), ('Jorge Lima', 'Por venir, sin confirmar')):
            ok(silla(quien) == cual, f'{n}{quien}: {silla(quien)}')
        if not pc:
            # al confirmar el aviso de dos horas antes, la que viene pasa a verde
            for hora, estado in (('17:00', 'confirmada_1hr_antes'),):
                pide('__sql?b=cli&q=' + urllib.parse.quote(f"UPDATE citas SET estado_recordatorio='{estado}' WHERE inicio='2026-12-30T{hora}:00-06:00'"))
            g.reload(); entra(g); g.locator('.nv-inicio .nv-cita').first.wait_for(); g.wait_for_timeout(900)
            ok(silla('Iván Soto') == 'Por venir, confirmó dos horas antes', f'próxima verde {silla("Iván Soto")}')
            fila('Iván Soto').scroll_into_view_if_needed(); foto(g, 'm_52_por_venir')
        nombres = g.locator('.nv-inicio .nv-cita b:first-child').all_inner_texts()
        ok(nombres[:3] == ['Andrés Vega', 'Emilio Rey', 'Marco Díaz'], f'{n}las recién empezadas van arriba {nombres[:3]}')
        ok(g.locator('.nv-inicio .nv-turno-s img').evaluate_all('x=>x.every(i=>i.complete&&i.naturalWidth>50)'), f'{n}las sillas cargan')
        medidas = set(g.locator('.nv-inicio .nv-turno-s').evaluate_all('x=>x.map(e=>Math.round(e.getBoundingClientRect().width)+"x"+Math.round(e.getBoundingClientRect().height))'))
        ok(len(medidas) == 1, f'{n}todas las sillas miden igual {medidas}')
        ok(g.evaluate('document.documentElement.scrollWidth<=innerWidth'), f'{n}no se sale de lado')
        boton = g.locator('.nv-inicio .nv-titulo button', has_text='Nuevo ticket'); c, t = boton.bounding_box(), g.locator('.nv-inicio .nv-titulo h1').bounding_box()
        ok(boton.evaluate('e=>getComputedStyle(e).backgroundColor') == 'rgb(0, 0, 0)' and c['height'] >= 44 and t['x'] + t['width'] <= c['x'] and t['height'] < 50, f'{n}botón negro junto al título, en un renglón {c} {t}')
        foto(g, ('pc_' if pc else 'm_') + '50_inicio')
        if not pc:
            # dentro de la cita de quien está sentado se ve en grande; en la de quien no, no
            def abre_cita(quien):
                fila(quien).scroll_into_view_if_needed(); fila(quien).click(); g.wait_for_timeout(900)
            def cierra_cita():
                g.locator('.nv-capa').get_by_role('button', name='Regresar').first.click(); g.wait_for_timeout(600)
            for quien, cual in (('Marco Díaz', DOS), ('Óscar León', DUDA), ('Diego Cruz', None), ('Jorge Lima', None)):
                abre_cita(quien); x = g.locator('.nv-capa .nv-grande')
                if cual:
                    c = x.locator('img').bounding_box(); ok(x.get_attribute('aria-label') == cual and c['width'] >= 300 and x.locator('img').evaluate('i=>i.complete&&i.naturalWidth>300'), f'{quien} sentado en grande {c}'); foto(g, 'm_53_cita_' + quien.split()[0])
                else: ok(x.count() == 0, f'{quien} sin persona en grande')
                cierra_cita()
            # registrar desde la lista: la silla queda sola y en verde
            fila('Marco Díaz').click(); g.wait_for_timeout(600); g.get_by_role('button', name='Registrar visita').click(); g.wait_for_timeout(600)
            ok(g.get_by_role('button', name='Guardar').is_disabled(), 'sin elegir servicio no se guarda'); g.locator('.nv-capa:not(.nv-tapada) .nv-serv', has_text='Corte').click(); g.get_by_role('button', name='Guardar').click()
            g.get_by_role('button', name='Continuar').click(); g.wait_for_timeout(700)
            x = g.locator('.nv-capa').get_by_role('button', name='Regresar')
            if x.count(): x.first.click(); g.wait_for_timeout(700)
            ok(silla('Marco Díaz') == 'Atendido', f'registrada: silla verde {silla("Marco Díaz")}'); foto(g, 'm_51_registrada')
        ok(not g.errores, str(g.errores)); b.close()
print(f'{bien} bien, {mal} mal')
