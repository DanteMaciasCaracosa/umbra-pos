import math, os, re, sys
# Las gráficas se recorren con el dedo: el anillo de Caja y las barras de ventas dicen lo mismo que el servidor.
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from base import *
bien = mal = 0
def ok(x, que):
    global bien, mal
    if x: bien += 1
    else: mal += 1; print('MAL', que)
num = lambda t: float(re.sub(r'[^\d.\-]', '', t.replace('−', '-')))
api = lambda g, a, b: g.evaluate("async([a,b])=>(await(await fetch(`/api/admin/financial-summary?from=${a}&to=${b}`,{headers:{'x-umbra-pin':'111111'}})).json()).summary", [a, b])
with sync_playwright() as p:
    b, g = abre(p); g.get_by_text('Marco Díaz').first.wait_for()
    c = g.context.new_cdp_session(g)
    dedo = lambda t, x=None: c.send('Input.dispatchTouchEvent', {'type': t, 'touchPoints': [{'x': x[0], 'y': x[1]}] if x else []})
    nav = lambda t: (g.locator('.nv-nav button', has_text=t).click(), g.wait_for_timeout(500))
    # anillo
    nav('Caja'); s = api(g, '2026-12-30', '2026-12-30'); centro = lambda: g.locator('.nv-anillo > div').inner_text(); r = g.locator('.nv-anillo').bounding_box()
    en = lambda v: (r['x'] + r['width'] / 2 + r['width'] * .44 * math.sin(2 * math.pi * v), r['y'] + r['height'] / 2 - r['width'] * .44 * math.cos(2 * math.pi * v))
    vistos = {}; dedo('touchStart', en(.01))
    for k in range(2, 100): dedo('touchMove', en(k / 100)); g.wait_for_timeout(15); t = [x for x in centro().split('\n') if x.strip()]; vistos[t[0]] = num(t[1])
    dedo('touchEnd'); quien = {'Ángel': 'Ángel', 'David': 'David', 'Sebastián': 'Sebastián'}
    ok(set(vistos) == {*quien, 'UMBRA'}, f'el anillo pasa por todos {vistos}')
    for k in quien: ok(abs(vistos.get(k, 0) - s['barbers'][k]['netEarnings']) < .005, f'{k} {vistos}')
    ok(abs(vistos.get('UMBRA', 0) - s['managerGrossUtility']) < .005, 'UMBRA'); ok('UMBRA' in centro(), 'al soltar se queda')
    g.touchscreen.tap(r['x'] + r['width'] / 2, r['y'] + r['height'] / 2); g.wait_for_timeout(200); ok('Total a repartir' in centro(), 'el centro regresa al total')
    g.touchscreen.tap(*en(.02)); g.wait_for_timeout(200); ok('Ángel' in centro(), 'un toque elige'); g.locator('.nv-dias button').nth(-3).click(); g.wait_for_timeout(300); ok('Total a repartir' in centro(), 'otro día empieza en el total')
    # barras
    nav('Menú'); g.locator('.nv-fichas button', has_text='Dashboard').click(); g.wait_for_timeout(400); g.locator('.nv-pliegue > button', has_text='Ventas').first.click(); g.wait_for_timeout(600)
    lee = lambda: g.evaluate("()=>{const e=document.querySelector('.nv-grafica');return [e.children[0].innerText,e.children[1].children[0].innerText,e.children[1].children[1].innerText]}")
    baja = lambda: g.evaluate("[...document.querySelectorAll('.nv-capa main')].pop().scrollTop")
    def recorre(a, b_, n, titulo):
        r = g.locator('.nv-barras').bounding_box(); y = r['y'] + 80; v = []; ok(g.locator('.nv-barras').get_attribute('aria-label') == titulo and g.locator('.nv-barras > div').count() == n, f'{titulo} {n} {g.locator(".nv-barras > div").count()}')
        dedo('touchStart', (r['x'] + r['width'] / n / 2, y))
        for k in range(n): dedo('touchMove', (r['x'] + r['width'] * (k + .5) / n, y + k % 4)); g.wait_for_timeout(25); v.append(lee())
        dedo('touchEnd'); s = api(g, a, b_); ok(len({x[0] for x in v}) == n, f'{titulo}: pasa por cada barra'); ok(abs(sum(num(x[1]) for x in v) - s['totalIncome']) < .01, f'{titulo}: suma lo del servidor'); ok(sum(int(x[2].split()[0]) for x in v) == s['ticketCount'], f'{titulo}: tickets'); ok(lee() == v[-1], 'al soltar se queda'); return v
    ok(lee()[0] == 'Miércoles 30 de diciembre de 2026', f'empieza en el último día con ventas {lee()}')
    v = recorre('2026-12-01', '2026-12-30', 30, 'Ventas por día'); ok(v[8][0] == 'Miércoles 9 de diciembre de 2026' and abs(num(v[8][1]) - api(g, '2026-12-09', '2026-12-09')['totalIncome']) < .005, 'un día en específico'); ok(baja() == 0, 'de lado no se desplaza la pantalla')
    r = g.locator('.nv-barras').bounding_box(); x, y = r['x'] + 90, r['y'] + 110; dedo('touchStart', (x, y))
    for k in range(1, 14): dedo('touchMove', (x, y - 14 * k)); g.wait_for_timeout(16)
    dedo('touchEnd'); g.wait_for_timeout(400); ok(baja() > 60, 'hacia arriba la pantalla se desplaza')
    def rango(t): g.evaluate("[...document.querySelectorAll('.nv-capa main')].pop().scrollTop=0"); g.locator('.nv-dia-c2 .nv-chip').click(); g.wait_for_timeout(300); g.locator('.nv-hoja').get_by_role('button', name=t, exact=True).click(); g.wait_for_timeout(700)
    rango('Ayer'); n = g.locator('.nv-barras > div').count(); v = recorre('2026-12-29', '2026-12-29', n, 'Ventas por hora'); ok(all('.m.' in x[0] for x in v) and all('.m.' in x for x in g.locator('.nv-barras span').all_inner_texts() if x), 'horas con a.m. y p.m.')
    rango('Mes pasado'); recorre('2026-11-01', '2026-11-30', 30, 'Ventas por día'); rango('Todos'); recorre('2026-10-01', '2026-12-30', g.locator('.nv-barras > div').count(), 'Ventas por semana')
    ok(not g.errores, str(g.errores)); b.close()
    # computadora: con el ratón encima o con las flechas
    b, g = abre(p, 1440, 900, False); g.get_by_text('Marco Díaz').first.wait_for(); g.locator('.nv-lado nav button', has_text='Dashboard').click(); g.wait_for_timeout(400); g.locator('.nv-pliegue > button', has_text='Ventas').first.click(); g.wait_for_timeout(600)
    r = g.locator('.nv-barras').bounding_box(); g.mouse.move(r['x'] + r['width'] * 8.5 / 30, r['y'] + 90); g.wait_for_timeout(150); lee = lambda: g.locator('.nv-grafica > p').inner_text(); ok(lee() == 'Miércoles 9 de diciembre de 2026', f'ratón {lee()}'); g.locator('.nv-barras').focus(); g.keyboard.press('ArrowRight'); ok(lee() == 'Jueves 10 de diciembre de 2026', f'flechas {lee()}'); ok(not g.errores, str(g.errores)); b.close()
print(f'{bien} bien, {mal} mal')
