import os, sys, urllib.parse
# La silla cambia sola: amarilla o verde según el recordatorio que confirmó, roja y vacía si faltó. Y lo que se ve en el menú. Con el banco recién levantado.
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from base import *
bien = mal = 0
def ok(x, que):
    global bien, mal
    if x: bien += 1
    else: mal += 1; print('MAL', que)
q = lambda sql, b='cli': pide(f'__sql?b={b}&q=' + urllib.parse.quote(sql))
estado = lambda h, e: q(f"UPDATE citas SET estado_recordatorio='{e}' WHERE inicio='2026-12-30T{h}:00-06:00'")
DUDA = 'Más de 70 minutos sin registrar, quizá no asistió'
ATENDIDO = 'Atendido'
LIBRE, SIN, OCHO, DOS, FALTA = 'Silla libre', 'Cliente sentado, sin confirmar', 'Cliente sentado, confirmó el aviso de las 8 p.m.', 'Cliente sentado, confirmó dos horas antes', 'No asistió'
with sync_playwright() as p:
    for pc in (True, False):
        n = 'PC ' if pc else ''
        medida = dict(ancho=1440, alto=900, movil=False) if pc else {}
        # unos segundos antes de la hora, en el inicio y sin tocar nada
        pide('__hora?h=15:59'); estado('16:00', 'notificado_1hr_antes')
        b, g = abre(p, hora='2026-12-30T15:59:40-06:00', **medida); g.get_by_text('Marco Díaz').first.wait_for(); g.wait_for_timeout(600)
        vivo = lambda: g.locator('.nv-carrusel section:not([inert])')
        silla = lambda: vivo().locator('.nv-silla').get_attribute('aria-label')
        def a(quien):
            for lado in ('Cita siguiente', 'Cita anterior'):
                for _ in range(14):
                    if quien in vivo().inner_text(): return g.wait_for_timeout(200)
                    x = g.get_by_role('button', name=lado)
                    if not x.count(): break
                    x.click(); g.wait_for_timeout(450)
            raise Exception('no está ' + quien)
        a('Luis Ramos'); ok(silla() == LIBRE, f'{n}antes de su hora la silla está libre {silla()}')
        g.locator(f'.nv-carrusel section:not([inert]) .nv-silla[aria-label="{OCHO}"]').wait_for(timeout=26_000); h = g.evaluate('new Date().getHours()*3600+new Date().getMinutes()*60+new Date().getSeconds()') - 16 * 3600
        ok(0 <= h <= 2, f'{n}aparece a la hora en punto, no {h} s después'); ok('Luis Ramos' in vivo().inner_text() and 'Fase 1' in vivo().inner_text(), f'{n}sigue en la misma cita'); foto(g, ('pc_' if pc else 'm_') + '35_amarilla')
        # confirma mientras se ve la pantalla
        estado('16:00', 'confirmada_1hr_antes'); g.locator(f'.nv-carrusel section:not([inert]) .nv-silla[aria-label="{DOS}"]').wait_for(timeout=14_000); ok(True, f'{n}pasa a verde sola'); foto(g, ('pc_' if pc else 'm_') + '36_verde')
        for quien, cual in (('Marco Díaz', DOS), ('Emilio Rey', OCHO), ('Andrés Vega', SIN), ('Raúl Peña', FALTA), ('Diego Cruz', ATENDIDO)): a(quien); ok(silla() == cual, f'{n}{quien}: {silla()}')
        ok(g.locator('.nv-silla img').evaluate_all('x=>x.every(i=>i.complete&&i.naturalWidth>300)'), f'{n}todas las imágenes cargan')
        # el número de chats es el mismo en el menú, en la barra y dentro de la lista
        if pc: ok(g.locator('.nv-lado nav button', has_text='Chats').inner_text().split() == ['Chats', '1'], 'PC cuenta los chats')
        else:
            g.locator('.nv-nav button', has_text='Menú').click(); g.wait_for_timeout(300); f = g.locator('.nv-fichas button', has_text='Chats'); ok('1 pide atención' in f.inner_text() and f.locator('.nv-punto').count() == 1, 'el menú avisa')
            c, d = f.bounding_box(), f.locator('.nv-punto').bounding_box(); ok(d['x'] < c['x'] + c['width'] / 4 and d['y'] < c['y'] + c['height'] / 4, 'punto rojo arriba a la izquierda'); f.click(); g.wait_for_timeout(700)
            x = g.locator('.nv-capa').inner_text(); ok(x.index('Piden atención') < x.index('Iván Soto') < x.index('Recientes'), 'quien pide atención va arriba'); ok(g.locator('.nv-capa .nv-chat', has_text='Iván Soto').count() == 1, 'no se repite')
            g.get_by_role('button', name='Atención 1').click(); ok(g.locator('.nv-capa .nv-chat').count() == 1, 'el filtro muestra justo a quien cuenta')
            g.locator('.nv-capa .nv-chat').click(); g.wait_for_timeout(700); g.get_by_role('button', name='Atendido').click(); g.wait_for_timeout(500); g.locator('.nv-capa:not(.nv-tapada)').get_by_role('button', name='Regresar').first.click(); g.wait_for_timeout(500); ok('Nadie pide atención' in g.locator('.nv-capa').inner_text(), 'ya nadie espera')
            g.locator('.nv-capa').get_by_role('button', name='Regresar').first.click(); g.wait_for_timeout(500); ok('atención' not in f.inner_text() and g.locator('.nv-punto').count() == 0 and g.locator('.nv-nav i').count() == 0, 'sin nadie esperando no hay aviso ni punto')
        # cerrar sesión pregunta, y al salir pide el PIN
        g.get_by_role('button', name='Cerrar sesión').click(); g.wait_for_timeout(300); g.locator('.nv-hoja').get_by_role('button', name='Regresar').click(); g.wait_for_timeout(400); ok(g.locator('.nv').count() == 1, f'{n}regresar no cierra')
        g.get_by_role('button', name='Cerrar sesión').click(); g.wait_for_timeout(300); g.locator('.nv-hoja').get_by_role('button', name='Cerrar sesión').click(); g.get_by_text('Ingrese su PIN').wait_for(timeout=4_000); ok(g.locator('.nv-carrusel').count() == 0, f'{n}sale al PIN'); g.reload(); g.get_by_text('Ingrese su PIN').wait_for(); entra(g, '222222'); g.get_by_role('button', name='+ Ticket').wait_for()
        # el gerente también encuentra el corte ya elegido
        g.get_by_role('button', name='+ Ticket').click(); g.wait_for_timeout(300); ok('$180' in g.locator('body').inner_text() and g.get_by_role('button', name='GUARDAR').last.is_enabled(), f'{n}gerente con corte')
        ok(not g.errores, str(g.errores)); b.close()
    # pasados 70 minutos sin registrar: capa negra y signo de interrogación, también cuando ya es «Sin registrar»
    estado('16:00', 'confirmada_1hr_antes'); pide('__hora?h=17:10')
    b, g = abre(p, hora='2026-12-30T17:10:45-06:00'); g.get_by_text('Marco Díaz').first.wait_for(); g.wait_for_timeout(600)
    vivo = g.locator('.nv-carrusel section:not([inert])')
    for _ in range(14):
        if 'Luis Ramos' in vivo.inner_text(): break
        g.get_by_role('button', name='Cita anterior' if g.get_by_role('button', name='Cita anterior').count() else 'Cita siguiente').click(); g.wait_for_timeout(450)
    ok(vivo.locator('.nv-silla').get_attribute('aria-label') == DOS and '70 min' in vivo.inner_text(), 'a los 70 sigue sentado'); foto(g, 'm_37_setenta')
    g.locator(f'.nv-carrusel section:not([inert]) .nv-silla[aria-label="{DUDA}"]').wait_for(timeout=40_000); g.wait_for_timeout(900); ok('71 min' in vivo.inner_text(), 'a los 71 cambia solo'); foto(g, 'm_38_duda')
    ok(vivo.locator('.nv-silla img').evaluate('i=>i.complete&&i.naturalWidth>300'), 'la imagen carga'); b.close()
    b, g = abre(p, hora='2026-12-30T17:35:00-06:00'); g.get_by_text('Marco Díaz').first.wait_for(); g.wait_for_timeout(600)
    vivo = g.locator('.nv-carrusel section:not([inert])')
    for _ in range(14):
        if 'Luis Ramos' in vivo.inner_text(): break
        g.get_by_role('button', name='Cita anterior' if g.get_by_role('button', name='Cita anterior').count() else 'Cita siguiente').click(); g.wait_for_timeout(450)
    ok(vivo.locator('.nv-silla').get_attribute('aria-label') == DUDA and 'Sin registrar' in vivo.inner_text() and vivo.get_by_role('button', name='Registrar visita').count() == 1, 'después de 90 sigue la duda y se puede registrar'); foto(g, 'm_39_sin_registrar')
    # al registrar la visita, la silla queda sola y en verde
    vivo.get_by_role('button', name='Registrar visita').click(); g.wait_for_timeout(600); g.get_by_role('button', name='Guardar').click(); g.wait_for_timeout(2500)
    g.get_by_role('button', name='Continuar').click(); g.wait_for_timeout(900)
    for lado in ('Cita anterior', 'Cita siguiente'):
        for _ in range(14):
            if 'Luis Ramos' in vivo.inner_text() or not g.get_by_role('button', name=lado).count(): break
            g.get_by_role('button', name=lado).click(); g.wait_for_timeout(450)
    ok(vivo.locator('.nv-silla').get_attribute('aria-label') == ATENDIDO and 'Luis Ramos' in vivo.inner_text(), 'registrada: silla verde'); g.wait_for_timeout(600); foto(g, 'm_44_atendida'); ok(not g.errores, str(g.errores)); b.close()
print(f'{bien} bien, {mal} mal')
