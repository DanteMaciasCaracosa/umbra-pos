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
        c=b.new_context(viewport={'width':390,'height':844},is_mobile=True,has_touch=True,locale='es-MX',timezone_id='America/Mexico_City'); c.add_init_script("localStorage.setItem('umbra-diseno-admin','anterior')"); g=c.new_page(); g.errores=[]
        g.on('pageerror',lambda e:g.errores.append(str(e))); g.on('dialog',lambda d:d.accept()); g.route('**/fonts.g*',lambda r:r.abort())
        g.clock.install(time=datetime.datetime.fromtimestamp(C()['hora']/1000,datetime.timezone.utc)); g.goto(U)
        for d in pin: g.get_by_role('button',name=d,exact=True).first.click()
        g.get_by_role('button',name='+ Ticket').wait_for(timeout=20000); return g
    def hasta(g,f,seg=20):
        t=time.time()
        while time.time()-t<seg:
            try:
                if f(): return round(time.time()-t,1)
            except Exception: pass
            g.wait_for_timeout(200)
        return None
    tx=lambda g:g.locator('main').inner_text()
    def tab(g,n): g.locator('nav').get_by_role('button',name=re.compile('^'+n)).last.click(); g.wait_for_timeout(500)
    def ticket(g,servs,prop='',polvo=0,solo=None):
        g.get_by_role('button',name='+ Ticket').click()
        for s in servs: g.get_by_role('button',name=re.compile('^'+s)).last.click()
        for _ in range(polvo): g.get_by_label('Agregar una unidad de polvo').click()
        if solo:
            g.get_by_role('button',name='Barberos',exact=True).last.click()
            for x in ('Ángel','David','Sebastián'):
                if x not in solo: g.get_by_label(x,exact=True).uncheck()
        if prop: g.get_by_label('Propina').press_sequentially(prop,delay=25)
        g.get_by_role('button',name='GUARDAR').click()
    def gasto(g,desc,monto):
        g.get_by_role('button',name='+ Gasto').click(); g.get_by_placeholder('Ej: Papel de secado').fill(desc); g.get_by_label('Monto del gasto').press_sequentially(monto,delay=25); v=g.get_by_label('Monto del gasto').input_value(); g.get_by_role('button',name='GUARDAR').click(); return v
    fin=lambda g:g.get_by_role('button',name=re.compile('^GUARD(AR|ANDO)')).wait_for(state='detached',timeout=15000)
    A,Z,M=cel('111111'),cel('111111'),cel('222222')
    ticket(A,['Corte','Barba'],'12.50'); fin(A); t=C()['estado']['tickets'][0]; ver('propina 12.50',t['tip']==12.5 and t['total']==272.5,t['total'])
    ticket(M,['Corte'],'20',1,['David']); fin(M); ticket(Z,['Ceja'],'',0,['Ángel','Sebastián']); fin(Z)
    v=gasto(A,'Silla nueva','12500'); fin(A); e=C()['estado']['expenses']; ver('gasto 12500',v=='12,500' and e[0]['amount']==12500,(v,e)); v=gasto(Z,'Papel','91.75'); fin(Z); ver('gasto 91.75',[x['amount'] for x in C()['estado']['expenses']]==[12500,91.75])
    d=C()['dia']; ver('el contador ve 3 tickets',d['tickets']==3)
    for n,g in (('celular 1',A),('celular 2',Z)):
        s=hasta(g,lambda:din(d['umbra'])+' MXN' in tx(g) and 'Tickets (3)' in tx(g) and 'Gastos (2)' in tx(g)); ver(f'{n}: Ganado por UMBRA {din(d["umbra"])}',s is not None,tx(g)[-500:]); print(f'  {n} al día en',s,'s')
    s=hasta(M,lambda:'Tickets (3)' in tx(M)); ver('gerente ve los 3 tickets',s is not None); ver('gerente no ve gastos ni ganancia','Gastos' not in tx(M) and 'GANADO' not in tx(M))
    # sin internet: no se duplica ni se pierde
    A.context.set_offline(True); ticket(A,['Corte'],'7'); A.get_by_text('No hay conexión').first.wait_for(timeout=10000); ver('avisa que no se guardó',C()['dia']['tickets']==3); A.context.set_offline(False); A.get_by_role('button',name='GUARDAR').click(); fin(A); ver('un solo ticket al reintentar',C()['dia']['tickets']==4)
    pierde=[1]
    def corta(r):
        if pierde and r.request.method=='POST': pierde.pop(); r.fetch(); r.abort()
        else: r.continue_()
    A.route('**/api/admin/visitas',corta); ticket(A,['Corte'],'3'); A.get_by_text('No hay conexión').first.wait_for(timeout=10000); A.get_by_role('button',name='GUARDAR').click(); fin(A); ver('se perdió la respuesta: no cobra dos veces',C()['dia']['tickets']==5)
    pierde.append(1); A.route('**/api/admin/caja/gastos',corta); gasto(A,'Agua','45'); A.get_by_text('No hay conexión').first.wait_for(timeout=10000); A.get_by_role('button',name='GUARDAR').click(); fin(A); ver('se perdió la respuesta: un solo gasto',len(C()['estado']['expenses'])==3)
    # corregir y borrar gasto desde otro celular
    hasta(Z,lambda:'Gastos (3)' in tx(Z)); Z.get_by_role('button',name=re.compile(r'^Gastos \(')).click(); Z.get_by_text('Papel',exact=True).click(); Z.get_by_role('button',name='Editar',exact=True).click(); c=Z.get_by_label('Monto del gasto'); hasta(Z,lambda:c.input_value()!='',5); ver('al editar se ve lo guardado',c.input_value()=='91.75',c.input_value())
    for _ in range(5): c.press('End'); c.press('Backspace')
    c.press_sequentially('1250',delay=25); [c.press('Backspace') for _ in range(1)]; ver('borrar un dígito de 1,250 deja 125',c.input_value()=='125',c.input_value()); Z.get_by_role('button',name='GUARDAR').click(); fin(Z); ver('gasto corregido a 125',125 in [x['amount'] for x in C()['estado']['expenses']])
    # Barberos/retardo desde Registros
    tab(M,'Registros'); 
    # cada sección del Dashboard contra el contador
    x=C(); tab(A,'Dashboard')
    for per,k in (('Este mes','mes'),('Esta semana','semana')):
        P=x[k]
        for tit,vals in (('Resumen de ingresos y utilidad',[P['total'],P['gastos'],P['pago'],P['utilidad'] if k=='mes' else P['umbra']]),('Utilidad, gastos y actividad diaria',[P['utilidad'],P['total'],P['gastos'],P['pago'],P['umbra']]+[e['amount']*100 for e in x['estado']['expenses']]),('Generado para UMBRA por barbero',[sum(q['umbra'] for q in P['barberos'].values())]+[q[w] for q in P['barberos'].values() for w in ('umbra','retencion','retardo')]),('Pagos y retenciones a barberos',[q[w] for q in P['barberos'].values() for w in ('neto','bruto','retencion','umbra')])):
            bt=A.get_by_role('button',name=re.compile(tit)); 
            if bt.get_attribute('aria-expanded')=='false': bt.click()
            sec=A.locator('section').filter(has=bt).last; sec.get_by_role('button',name=per,exact=True).click(); A.wait_for_timeout(700)
            for de in sec.locator('details').all():
                if de.get_attribute('open') is None: de.locator('summary').click()
            t=sec.inner_text(); g2=sec.get_by_role('button',name=re.compile('^Gastos ·'))
            if g2.count(): g2.click(); A.wait_for_timeout(150); t+=sec.inner_text()
            falta=[din(v) for v in vals if (f"{abs(v)/100:,.2f} MXN") not in t]; ver(f'Dashboard · {tit} · {per}',not falta,(falta,t[:900])); bt.click(); A.wait_for_timeout(150)
    # Registros: reparto del día
    tab(A,'Registros'); hoy=A.get_by_role('button',name=re.compile('Martes, 12 de')).first; ver('Registros: Ganado por UMBRA del día',din(x['dia']['umbra'])+' MXN' in hoy.inner_text(),hoy.inner_text()); hoy.click(); A.wait_for_timeout(400); t=tx(A)
    for n,q in x['dia']['barberos'].items(): ver(f'Registros: pago a {n} {din(q["neto"])}',re.search(re.escape(n)+r'\s+'+re.escape(din(q['neto']))+' MXN',t) is not None,t[:900])
    ver('Registros: tickets, servicios, productos y gastos',all(din(v)+' MXN' in t for v in (x['dia']['servicios']+x['dia']['propinas'],x['dia']['servicios'],x['dia']['productos'],x['dia']['gastos'])))
    A.screenshot(path='/tmp/registros.png',full_page=False)
    # cierre
    tab(A,'Caja'); A.get_by_role('button',name='Cerrar Día').first.click(); A.get_by_role('button',name='Cerrar Día').last.click(); hasta(A,lambda:'DÍA CERRADO' in tx(A)); r=C(); ver('cierre exacto',r['estado']['isClosed'] and r['estado']['closingCash']*100==r['dia']['total'] and r['estado']['discrepancy']==0,r['estado'].get('closingCash')); ver('Descuadre 0.00','Descuadre: 0.00 MXN' in tx(A))
    s=hasta(M,lambda:True); tab(M,'Caja'); s=hasta(M,lambda:'DÍA CERRADO' in tx(M)); ver('el gerente ve el cierre',s is not None)
    A.get_by_role('button',name='Editar cierre').click(); c=A.get_by_label('Total contado'); c.fill(''); c.press_sequentially('12345.67',delay=20); A.get_by_role('button',name='Guardar cierre').click(); A.wait_for_timeout(900); r=C()['estado']; ver('cierre 12,345.67',r['closingCash']==12345.67 and f"Descuadre: {r['discrepancy']:,.2f} MXN" in tx(A),(r['closingCash'],r['discrepancy'])); A.screenshot(path='/tmp/caja.png')
    ver('sin errores en pantalla',not(A.errores or Z.errores or M.errores),(A.errores,Z.errores,M.errores)); b.close()
print('PANTALLA:',ok[0],'comprobaciones bien,',len(mal),'mal'); sys.exit(1 if mal else 0)
