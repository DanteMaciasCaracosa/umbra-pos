import os, sys, urllib.parse
# La silla mide lo mismo en todas las citas del día, sea cual sea el largo del nombre o su estado. Con el banco recién levantado.
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from base import *
bien = mal = 0
def ok(x, que):
    global bien, mal
    if x: bien += 1
    else: mal += 1; print('MAL', que)
q = lambda sql, b='cli': pide(f'__sql?b={b}&q=' + urllib.parse.quote(sql))
NOMBRES = {'Marco Díaz': 'Fernando Arizmendi', 'Emilio Rey': 'Santiago', 'Andrés Vega': 'Juan Alejandro Rodríguez Hernández', 'Luis Ramos': 'José Maximiliano de Jesús Villaseñor Montellano Gutiérrez', 'Óscar León': 'Christopher Wolfeschlegelsteinhausenbergerdorff'}
with sync_playwright() as p:
    for de, a in NOMBRES.items(): q(f"UPDATE usuarios_chatbot SET nombre='{a}' WHERE nombre='{de}'")
    for ancho, alto, movil in ((390, 844, True), (430, 932, True), (375, 667, True), (320, 568, True), (1440, 900, False), (1180, 820, False)):
        b, g = abre(p, ancho, alto, movil); g.get_by_text('Fernando Arizmendi').first.wait_for(); g.wait_for_timeout(900)
        x = g.evaluate("""()=>[...document.querySelectorAll('.nv-carrusel section')].map(s=>{const r=e=>{const c=s.querySelector(e)?.getBoundingClientRect(),o=s.getBoundingClientRect();return c?[c.left-o.left,c.top-o.top,c.width,c.height].map(n=>Math.round(n*2)/2):null},h=s.querySelector('h1');return{n:h.innerText,silla:r('.nv-silla'),img:r('.nv-silla img'),fases:r('.nv-fases'),fase:r('.nv-fase'),h1:r('h1'),letra:getComputedStyle(h).fontSize,corta:h.scrollWidth>h.clientWidth+1||h.scrollHeight>h.clientHeight+2,sobra:[...s.querySelectorAll('.nv-fase p')].some(e=>e.scrollHeight>e.closest('.nv-fase').clientHeight+1)}})""")
        ok(len(x) == 13, f'{ancho} citas {len(x)}'); medidas = {str((i['silla'], i['img'], i['fases'], i['fase'])) for i in x}; ok(len(medidas) == 1, f'{ancho}×{alto} la silla cambia: {medidas}')
        for i in x: ok(not i['sobra'], f"{ancho} el renglón de la fase no cabe {i['n']}"); ok(not i['corta'] or 'Wolf' in i['n'] or 'Maximiliano' in i['n'], f"{ancho} nombre cortado {i['n']} {i['letra']}")
        print(ancho, alto, 'silla', x[0]['silla'][2:], {i['n'][:12]: i['letra'] for i in x if i['letra'] != x[1]['letra']})
        if ancho in (390, 320, 1440):
            for k in ('Fernando Arizmendi', 'Santiago', 'Juan Alejandro', 'José Maximiliano', 'Christopher'):
                for lado in ('Cita siguiente', 'Cita anterior'):
                    for _ in range(14):
                        if k in g.locator('.nv-carrusel section:not([inert])').inner_text() or not g.get_by_role('button', name=lado).count(): break
                        g.get_by_role('button', name=lado).click(); g.wait_for_timeout(500)
                foto(g, f'n{ancho}_{k[:4]}')
        ok(not g.errores, str(g.errores)); b.close()
print(f'{bien} bien, {mal} mal')
