import re,sys,json,time,urllib.request,datetime
from playwright.sync_api import sync_playwright
U='http://127.0.0.1:'+sys.argv[1]; ok=[0]; mal=[]
def C(): return json.load(urllib.request.urlopen(U+'/__contador'))
def din(c): return f"{c/100:,.2f}"
def ver(n,cond,det=''):
    if cond: ok[0]+=1
    else: mal.append(n); print('  FALLA',n,det)
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox'])
    def cel(pin):
        c=b.new_context(viewport={'width':390,'height':844},is_mobile=True,has_touch=True,locale='es-MX',timezone_id='America/Mexico_City'); g=c.new_page(); g.errores=[]; g.admin=pin=='111111'
        g.on('pageerror',lambda e:g.errores.append(str(e))); g.on('dialog',lambda d:d.accept()); g.route('**/fonts.g*',lambda r:r.abort())
        g.clock.install(time=datetime.datetime.fromtimestamp(C()['hora']/1000,datetime.timezone.utc)); g.goto(U)
        for d in pin: g.get_by_role('button',name=d,exact=True).first.click()
        (g.locator('.nv-nav') if g.admin else g.get_by_role('button',name='+ Ticket')).wait_for(timeout=20000); return g
    def hasta(g,f,seg=20):
        t=time.time()
        while time.time()-t<seg:
            try:
                if f(): return round(time.time()-t,1)
            except Exception: pass
            g.wait_for_timeout(200)
        return None
    # Los administradores usan sus pantallas; el gerente, las suyas.
    capa=lambda g:g.locator('.nv-capa:not(.nv-tapada)'); hoja=lambda g:g.locator('.nv-hoja')
    tx=lambda g:(g.locator('.nv-base') if g.admin else g.locator('main')).inner_text()
    def tab(g,n):
        if not g.admin: g.locator('nav').get_by_role('button',name=re.compile('^'+n)).last.click(); g.wait_for_timeout(500); return
        while capa(g).count(): capa(g).get_by_role('button',name=re.compile('^(Regresar|Cerrar)$')).first.click(); g.wait_for_timeout(350)
        g.locator('.nv-nav button',has_text=n).click(); g.wait_for_timeout(400)
    def menu(g,n): tab(g,'Menú'); g.locator('.nv-fichas button').filter(has=g.locator('b',has_text=re.compile(f'^{n}$'))).click(); g.wait_for_timeout(500)
    def guarda(g): (capa(g).get_by_role('button',name='Guardar',exact=True) if g.admin else g.get_by_role('button',name='GUARDAR')).click()
    def ticket(g,servs,prop='',polvo=0,solo=None):
        if g.admin:
            tab(g,'Inicio'); g.get_by_role('button',name=re.compile('^Nuevo ticket')).click(); g.wait_for_timeout(400); c=capa(g); b_=lambda d,n:d.get_by_role('button',name=re.compile(n)).first.click()
            for x in {'Corte'} ^ set(servs): b_(c,'^'+x)  # el corte ya viene elegido
            if solo:
                b_(c,'^Barberos')
                for x in ('Ángel','David','Sebastián'):
                    if x not in solo: hoja(g).get_by_role('checkbox',name=x).click()
                b_(hoja(g),'^Listo$')
            if prop: b_(c,'^Propina'); hoja(g).get_by_label('Otro monto').press_sequentially(prop,delay=25); b_(hoja(g),'^Listo$')
            guarda(g); return
        g.get_by_role('button',name='+ Ticket').click()
        for x in {'Corte'} ^ set(servs): g.get_by_role('button',name=re.compile('^'+x)).last.click()
        for _ in range(polvo): g.get_by_label('Agregar una unidad de polvo').click()
        if solo:
            g.get_by_role('button',name='Barberos',exact=True).last.click()
            for x in ('Ángel','David','Sebastián'):
                if x not in solo: g.get_by_label(x,exact=True).uncheck()
        if prop: g.get_by_label('Propina').press_sequentially(prop,delay=25)
        guarda(g)
    def gasto(g,desc,monto):
        tab(g,'Gastos'); g.get_by_role('button',name='Registrar gasto').click(); g.wait_for_timeout(300); capa(g).get_by_label('Concepto').fill(desc); m=capa(g).get_by_label('Monto'); m.press_sequentially(monto,delay=25); v=m.input_value(); guarda(g); return v
    def fin(g):
        if not g.admin: g.get_by_role('button',name=re.compile('^GUARD(AR|ANDO)')).wait_for(state='detached',timeout=15000); return
        capa(g).wait_for(state='detached',timeout=15000); g.wait_for_timeout(300)
        if g.locator('.nv-listo').count(): g.locator('.nv-listo').get_by_role('button').click(); g.wait_for_timeout(300)
    A,Z,M=cel('111111'),cel('111111'),cel('222222')
    ticket(A,['Corte','Barba'],'12.50'); fin(A); t=C()['estado']['tickets'][0]; ver('propina 12.50',t['tip']==12.5 and t['total']==272.5,t['total'])
    ticket(M,['Corte'],'20',1,['David']); fin(M); ticket(Z,['Ceja'],'',0,['Ángel','Sebastián']); fin(Z)
    v=gasto(A,'Silla nueva','12500'); fin(A); e=C()['estado']['expenses']; ver('gasto 12500',v=='12,500' and e[0]['amount']==12500,(v,e)); v=gasto(Z,'Papel','91.75'); fin(Z); ver('gasto 91.75',[x['amount'] for x in C()['estado']['expenses']]==[12500,91.75])
    d=C()['dia']; ver('el contador ve 3 tickets',d['tickets']==3)
    pes=lambda c:f"${abs(c)/100:,.2f}".removesuffix('.00')
    for n,g in (('celular 1',A),('celular 2',Z)):
        tab(g,'Caja'); s=hasta(g,lambda:pes(d['umbra']) in tx(g) and pes(d['umbra']+d['pago']) in tx(g)); ver(f'{n}: UMBRA {pes(d["umbra"])} de un total de {pes(d["umbra"]+d["pago"])}',s is not None,tx(g)[:500]); print(f'  {n} al día en',s,'s')
    s=hasta(M,lambda:'Tickets (3)' in tx(M)); ver('gerente ve los 3 tickets',s is not None); ver('gerente no ve gastos ni ganancia','Gastos' not in tx(M) and 'GANADO' not in tx(M))
    # sin internet: no se duplica ni se pierde
    falla=lambda g:capa(g).get_by_role('alert').wait_for(timeout=10000)
    A.context.set_offline(True); ticket(A,['Corte'],'7'); falla(A); ver('avisa que no se guardó',C()['dia']['tickets']==3); A.context.set_offline(False); guarda(A); fin(A); ver('un solo ticket al reintentar',C()['dia']['tickets']==4)
    pierde=[1]
    def corta(r):
        if pierde and r.request.method=='POST': pierde.pop(); r.fetch(); r.abort()
        else: r.continue_()
    A.route('**/api/admin/visitas',corta); ticket(A,['Corte'],'3'); falla(A); guarda(A); fin(A); ver('se perdió la respuesta: no cobra dos veces',C()['dia']['tickets']==5)
    pierde.append(1); A.route('**/api/admin/caja/gastos',corta); gasto(A,'Agua','45'); falla(A); guarda(A); fin(A); ver('se perdió la respuesta: un solo gasto',len(C()['estado']['expenses'])==3)
    # corregir y borrar un gasto desde otro celular
    tab(Z,'Gastos'); ver('el otro celular ve los tres gastos',hasta(Z,lambda:Z.locator('.nv-base .nv-gasto').count()==3) is not None); Z.locator('.nv-gasto',has_text='Papel').click(); hoja(Z).get_by_role('button',name='Editar gasto').click(); Z.wait_for_timeout(300); c=capa(Z).get_by_label('Monto'); ver('al editar se ve lo guardado',c.input_value()=='91.75',c.input_value())
    for _ in range(5): c.press('End'); c.press('Backspace')
    c.press_sequentially('1250',delay=25); c.press('Backspace'); ver('borrar un dígito de 1,250 deja 125',c.input_value()=='125',c.input_value()); capa(Z).get_by_role('button',name='Guardar cambios').click(); fin(Z); ver('gasto corregido a 125',125 in [x['amount'] for x in C()['estado']['expenses']])
    Z.locator('.nv-gasto',has_text='Agua').click(); hoja(Z).get_by_role('button',name='Eliminar gasto').click(); hoja(Z).get_by_role('button',name='Eliminar gasto').click(); Z.locator('.nv-aviso',has_text='eliminado').wait_for(timeout=9000); ver('gasto eliminado',[x['description'] for x in C()['estado']['expenses']]==['Silla nueva','Papel'],C()['estado']['expenses'])
    # cada sección del Dashboard contra el contador
    x=C(); menu(A,'Dashboard'); [y.click() for y in capa(A).locator('.nv-pliegue > button').all()]
    for per,k in (('Este mes','mes'),('Esta semana','semana')):
        P=x[k]; capa(A).get_by_role('button',name=re.compile('^Cambiar fechas')).click(); hoja(A).get_by_role('button',name=per,exact=True).click(); A.wait_for_timeout(700); t=capa(A).inner_text()
        ver(f'Dashboard · {per}',hasta(A,lambda:all(pes(P[v]) in capa(A).inner_text() for v in ('total','gastos','pago','utilidad','umbra')),6) is not None,([pes(P[v]) for v in ('total','gastos','pago','utilidad','umbra')],t[:900]))
        for n,q in P['barberos'].items(): ver(f'Dashboard · {per} · {n}',pes(q['neto']) in capa(A).locator('.nv-pliegue').nth(2).inner_text(),pes(q['neto']))
    # Caja: reparto del día
    tab(A,'Caja'); t=tx(A)
    for n,q in x['dia']['barberos'].items(): ver(f'Caja: pago a {n} {pes(q["neto"])}',pes(q['neto']) in A.locator('.nv-reparte article',has_text=n).inner_text(),t[:900])
    ver('Caja: UMBRA recibe lo demás',pes(x['dia']['total']-sum(q['neto'] for q in x['dia']['barberos'].values())) in A.locator('.nv-reparte article').last.inner_text(),t[:900])
    # cierre
    tab(M,'Caja'); M.get_by_role('button',name='Cerrar Día').first.click(); M.get_by_role('button',name='Cerrar Día').last.click(); hasta(M,lambda:'DÍA CERRADO' in tx(M)); r=C(); ver('cierre exacto',r['estado']['isClosed'] and r['estado']['closingCash']*100==r['dia']['total'] and r['estado']['discrepancy']==0,r['estado'].get('closingCash'))
    ver('sin errores en pantalla',not(A.errores or Z.errores or M.errores),(A.errores,Z.errores,M.errores)); b.close()
print('PANTALLA:',ok[0],'comprobaciones bien,',len(mal),'mal'); sys.exit(1 if mal else 0)
