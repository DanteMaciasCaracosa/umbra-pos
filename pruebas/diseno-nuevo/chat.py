import os, sys
# En un chat se ve siempre el día de los mensajes que están en pantalla, y «Atendido» no regresa al volver a abrirlo. Con el banco recién levantado.
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from base import *
bien = mal = 0
def ok(x, que):
    global bien, mal
    if x: bien += 1
    else: mal += 1; print('MAL', que)
# el texto del día que está a la vista, pegado arriba de la conversación
DIA = """()=>{const c=document.querySelector('.nv-capa:not(.nv-tapada) .nv-conv, .nv-conv'),o=c.getBoundingClientRect();return [...c.querySelectorAll('.nv-fechita span')].filter(s=>{const r=s.getBoundingClientRect();return r.top>=o.top-1&&r.top<o.top+50&&r.width>20}).map(s=>s.textContent)}"""
baja = lambda g, f: (g.evaluate(f"(()=>{{const c=document.querySelector('.nv-conv');c.scrollTop={f};}})()"), g.wait_for_timeout(350))
with sync_playwright() as p:
    for pc in (False, True):
        n = 'PC ' if pc else ''
        medida = dict(ancho=1440, alto=900, movil=False) if pc else {}
        b, g = abre(p, **medida); g.get_by_text('Marco Díaz').first.wait_for()
        def chats():
            if pc: g.locator('.nv-lado nav button', has_text='Chats').click()
            else: g.locator('.nv-nav button', has_text='Menú').click(); g.locator('.nv-fichas button', has_text='Chats').click()
            g.wait_for_timeout(1200)
        chats()
        g.locator('button.nv-chat', has_text='Luis Ramos').click(); g.wait_for_timeout(1500)
        ok(g.evaluate(DIA) == ['Hoy'], f'{n}al abrir se lee «Hoy» arriba {g.evaluate(DIA)}'); foto(g, ('pc_' if pc else 'm_') + '40_dia_hoy')
        baja(g, 'c.scrollHeight*0.45'); ok(len(g.evaluate(DIA)) == 1, f'{n}a media conversación se ve el día {g.evaluate(DIA)}')
        baja(g, '0'); ok(g.evaluate(DIA) == ['Ayer'] or g.get_by_text('Ayer').count() >= 1, f'{n}arriba dice «Ayer» {g.evaluate(DIA)}')
        g.get_by_role('button', name='Ver mensajes anteriores').click(); g.wait_for_timeout(1200); baja(g, '0')
        dias = g.locator('.nv-conv .nv-fechita').all_inner_texts(); ok(dias[-2:] == ['Ayer', 'Hoy'] and len(dias) >= 2, f'{n}días en orden {dias}'); foto(g, ('pc_' if pc else 'm_') + '41_dias')
        if not pc:
            g.locator('.nv-capa:not(.nv-tapada)').get_by_role('button', name='Regresar').first.click(); g.wait_for_timeout(600)
            for vez in (1, 2):
                g.locator('.nv-capa button.nv-chat', has_text='Iván Soto').click(); g.wait_for_timeout(1200)
                boton = g.get_by_role('button', name='Atendido')
                if vez == 1: ok(boton.count() == 1, 'primera vez hay aviso'); boton.click(); g.wait_for_timeout(900)
                ok(g.get_by_role('button', name='Atendido').count() == 0 and g.locator('.nv-atencion-c').count() == 0, f'vuelta {vez}: el aviso no está')
                g.locator('.nv-capa:not(.nv-tapada)').get_by_role('button', name='Regresar').first.click(); g.wait_for_timeout(9000 if vez == 1 else 600)
                ok('Piden atención' not in g.locator('.nv-capa').inner_text() and 'Pidió' not in g.locator('.nv-capa').inner_text(), f'vuelta {vez}: la lista no lo marca')
            # cerrando y abriendo la app, sigue atendido
            g.reload(); entra(g); g.get_by_text('Marco Díaz').first.wait_for(); chats(); g.locator('button.nv-chat', has_text='Iván Soto').click(); g.wait_for_timeout(1500)
            ok(g.locator('.nv-atencion-c').count() == 0, 'al abrir la app de nuevo sigue atendido'); foto(g, 'm_42_atendido')
        ok(not g.errores, str(g.errores)); b.close()
print(f'{bien} bien, {mal} mal')
