import os, sys, datetime
# El inicio: la cita que toca registrar y las demás del día, a un deslizón de distancia. Con el banco recién levantado.
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from base import *
bien = mal = 0
def ok(x, que):
    global bien, mal
    if x: bien += 1
    else: mal += 1; print('MAL', que)
fija = lambda g, h: (g.clock.set_fixed_time(datetime.datetime.fromisoformat(f'2026-12-30T{h}:00-06:00')))
with sync_playwright() as p:
    for pc in (True, False):
        b, g = abre(p, 1440, 900, False) if pc else abre(p)
        g.get_by_text('Marco Díaz').first.wait_for(); g.wait_for_timeout(500); c = g.context.new_cdp_session(g)
        vivo = lambda: g.locator('.nv-carrusel section:not([inert])')
        quien = lambda: vivo().locator('h1').inner_text()
        def centrada(): return g.evaluate("()=>{const e=document.querySelector('.nv-carrusel > div'),s=e.querySelector('section:not([inert])');return Math.abs(e.scrollLeft-s.offsetLeft)<2}")
        def dedo(x, y, dx, dy, pasos=16):
            q = lambda t, a=None: c.send('Input.dispatchTouchEvent', {'type': t, 'touchPoints': [{'x': a[0], 'y': a[1]}] if a else []})
            q('touchStart', (x, y))
            for k in range(1, pasos + 1): q('touchMove', (x + dx * k / pasos, y + dy * k / pasos)); g.wait_for_timeout(12)
            q('touchEnd'); g.wait_for_timeout(1000)
        desliza = lambda dx: dedo(330 if dx < 0 else 60, g.locator('.nv-carrusel').bounding_box()['y'] + 200, dx, 0)
        sig = (lambda: (g.get_by_role('button', name='Cita siguiente').click(), g.wait_for_timeout(700))) if pc else (lambda: desliza(-230))
        ant = (lambda: (g.get_by_role('button', name='Cita anterior').click(), g.wait_for_timeout(700))) if pc else (lambda: desliza(230))
        n = 'PC ' if pc else ''
        ok(quien() == 'Marco Díaz' and centrada(), f'{n}15:52 abre en la de las 3:00 {quien()}'); ok(vivo().count() == 1, f'{n}una sola activa'); ok('52 min' in vivo().inner_text() and vivo().get_by_role('button', name='Registrar visita').count() == 1, f'{n}en servicio'); foto(g, ('pc_' if pc else 'm_') + '30_toca')
        sig(); ok(quien() == 'Emilio Rey' and centrada(), f'{n}siguiente {quien()}'); sig(); ok(quien() == 'Andrés Vega', f'{n}otra {quien()}'); sig(); t = vivo().inner_text(); ok('Llega en' in t and 'Ver cita' in t and 'Registrar' not in t, f'{n}la que viene {t}'); foto(g, ('pc_' if pc else 'm_') + '31_viene')
        for _ in range(4): ant()
        t = vivo().inner_text(); ok('Óscar León' in t and 'Sin registrar' in t and 'Registrar visita' in t and centrada(), f'{n}anterior sin registrar {t}'); foto(g, ('pc_' if pc else 'm_') + '32_sin')
        ant(); t = vivo().inner_text(); ok('Asistió' in t and 'Corte' in t and 'Ver cita' in t, f'{n}ya registrada {t}'); foto(g, ('pc_' if pc else 'm_') + '33_asistio')
        g.wait_for_timeout(16_000); ok('Asistió' in vivo().inner_text() and centrada(), f'{n}la actualización automática no la mueve')
        (g.locator('.nv-lado nav button', has_text='Inicio') if pc else g.locator('.nv-nav button', has_text='Inicio')).click(); g.wait_for_timeout(500); ok(quien() == 'Marco Díaz' and centrada(), f'{n}tocar Inicio regresa a la que toca')
        # el reloj avanza sin registrar a nadie: a los 80 minutos cede el lugar
        fija(g, '16:19'); g.wait_for_timeout(16_500); ok(quien() == 'Marco Díaz', f'{n}16:19 {quien()}'); fija(g, '16:20'); g.wait_for_timeout(16_500); ok(quien() == 'Emilio Rey' and centrada(), f'{n}16:20 {quien()}')
        if not pc:
            # hacia arriba se desplaza la pantalla, no el carrusel
            dedo(195, 420, 4, -160); ok(quien() == 'Emilio Rey' and centrada(), 'hacia arriba no cambia de cita')
            # entrar a otra cita, abrirla y volver: sigue ahí
            sig(); ok(quien() == 'Andrés Vega', 'otra vez'); vivo().locator('h1').click(); g.wait_for_timeout(500); ok('Andrés Vega' in g.locator('.nv-capa').inner_text(), 'abre su cita'); g.go_back(); g.wait_for_timeout(500); ok(quien() == 'Andrés Vega' and centrada(), 'al volver sigue en ella')
            # registrar: pasa sola a la que toca
            ant(); g.get_by_role('button', name='Registrar visita').click(); g.wait_for_timeout(400); g.locator('.nv-capa').get_by_role('button', name='Corte', exact=False).first.click(); g.locator('.nv-capa').get_by_role('button', name='Guardar').click(); g.locator('.nv-listo').get_by_role('button', name='Continuar').click(); g.wait_for_timeout(1500); ok(quien() == 'Andrés Vega' and centrada(), f'después de registrar sigue la próxima {quien()}')
            fija(g, '22:50'); g.wait_for_timeout(16_500); ok(quien() == 'Silla disponible' and centrada(), f'fin del día {quien()}'); foto(g, 'm_34_fin'); ant(); ok(quien() != 'Silla disponible', 'desde el final se puede regresar')
        ok(not g.errores, str(g.errores)); b.close()
print(f'{bien} bien, {mal} mal')
