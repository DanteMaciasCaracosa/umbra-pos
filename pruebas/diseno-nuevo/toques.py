from base import *
import re, urllib.parse
q=lambda sql,b='cli': pide(f'__sql?b={b}&q='+urllib.parse.quote(sql))
bien=mal=0
def ok(c,t):
    global bien,mal
    if c: bien+=1
    else: mal+=1; print('✗',t)
RX=re.compile
class T:
    def __init__(s,p,**k): s.b,s.g=abre(p,**k); s.g.locator('.nv-nav').wait_for()
    def capa(s): return s.g.locator('.nv-capa:not(.nv-tapada)')
    def hoja(s): return s.g.locator('.nv-hoja')
    def nav(s,t):
        while s.capa().count(): s.atras()
        s.g.locator('.nv-nav button',has_text=t).click(); s.g.wait_for_timeout(250)
    def atras(s): s.capa().get_by_role('button',name=RX('^(Regresar|Cerrar)$')).first.click(); s.g.wait_for_timeout(350)
    def menu(s,t): s.nav('Menú'); s.g.locator('.nv-fichas button').filter(has=s.g.locator('b',has_text=RX(f'^{t}$'))).click(); s.g.wait_for_timeout(500)
    def cita(s,n): s.nav('Inicio'); s.g.locator('.nv-inicio .nv-cita',has_text=n).click(); s.g.wait_for_timeout(500)
    def boton(s,t,d=None): (d or s.capa()).get_by_role('button',name=t).first.click()
    def listo(s): s.g.locator('.nv-listo').wait_for(timeout=9000); t=s.g.locator('.nv-listo').inner_text(); s.g.locator('.nv-listo').get_by_role('button').click(); s.g.wait_for_timeout(300); return t
    def aviso(s,t):
        try: s.g.locator('.nv-aviso',has_text=t).wait_for(timeout=9000)
        except Exception: s.g.screenshot(path=CAP+'/error.png'); print('✗ aviso',t,'|',s.hoja().inner_text()[:300] if s.hoja().count() else '','|',s.g.errores[-3:]); raise
    def fin(s,n): ok(not [e for e in s.g.errores if not any(x in e for x in ("503","409","400","status of 500"))],n+' errores '+str(s.g.errores[:3])); s.b.close()
st=lambda n: q(f"SELECT c.id,status_cita FROM citas c JOIN usuarios_chatbot u ON u.telefono=c.cliente_telefono WHERE u.nombre='{n}' AND inicio::date='2026-12-30'")[0]
vis=lambda n: q(f"SELECT ticket_data t FROM pos_visits WHERE client_name='{n}' AND visit_date='2026-12-30' AND voided_at IS NULL",'pos')
dia=lambda d='2026-12-30': q(f"SELECT data->'{d}' d FROM pos_state WHERE id=1",'pos')[0]['d']
estado=lambda: q('SELECT data FROM pos_state WHERE id=1','pos')[0]['data']
with sync_playwright() as p:
    t=T(p); g=t.g
    # 1 registrar desde inicio, con doble toque
    t.cita('Marco Díaz'); t.boton('Registrar visita'); g.wait_for_timeout(400); ok(t.capa().get_by_role('button',name=RX('^Corte')).get_attribute('aria-pressed')=='false' and '$0' in t.capa().inner_text(),'nada viene elegido'); ok(t.capa().get_by_role('button',name='Guardar').is_disabled(),'guardar vacío debe estar apagado')
    t.boton(RX('^Corte')); t.boton(RX('^Barba\\$|^Barba \\$')); ok('$260' in t.capa().inner_text(),'total 260')
    t.boton(RX('^Barberos')); t.hoja().get_by_role('checkbox',name='Sebastián').click(); t.hoja().get_by_role('switch').click(); t.boton('Listo',t.hoja())
    t.boton(RX('^Propina')); c=t.hoja().get_by_label('Otro monto'); c.press_sequentially('200'); ok(c.input_value()=='200','propina 200 se teclea completa '+c.input_value()); t.boton(RX('^\\$50$'),t.hoja()); ok(c.input_value()=='','otro monto se limpia'); c.press_sequentially('35.5'); t.boton('Listo',t.hoja())
    t.boton(RX('^Nota')); t.hoja().get_by_label('Nota del ticket').fill('Pagó con tarjeta'); t.boton('Listo',t.hoja())
    t.capa().get_by_role('button',name='Guardar').dblclick(); x=t.listo(); ok('$295.50' in x and 'Marco Díaz, corte y barba' in x,'listo '+x)
    v=vis('Marco Díaz'); ok(len(v)==1 and v[0]['t']['total']==295.5 and v[0]['t']['participatingBarbers']==['David','Ángel'] and v[0]['t']['notes']=='Pagó con tarjeta',f'ticket Marco {v}'); ok(st('Marco Díaz')['status_cita']=='finalizada','Marco finalizada'); ok(dia()['barberSelectionDefault']==['David','Ángel'],'barberos del día')
    t.nav('Inicio'); g.locator('.nv-inicio .nv-cita',has_text='Marco Díaz').get_by_text('Asistió').wait_for(timeout=5000); ok(True,'en la lista queda como asistió')
    # 2 corregir inasistencia registrando
    t.cita('Raúl Peña'); t.boton('Corregir inasistencia'); t.boton('Sí asistió, registrar visita',t.hoja()); g.wait_for_timeout(400); ok('Ángel y David' in t.capa().inner_text(),'hereda barberos del día'); t.boton(RX('^Corte')); t.boton('Guardar'); t.listo()
    ok(st('Raúl Peña')['status_cita']=='finalizada' and len(vis('Raúl Peña'))==1,'Raúl corregido'); g.wait_for_timeout(600); ok('Editar visita' in t.capa().inner_text(),'detalle se actualiza'); t.atras()
    # 3 marcar inasistencia con ticket y luego solo quitarla
    t.cita('Pablo Nava'); t.boton(RX('Marcar inasistencia')); ok('$510 se anulará' in t.hoja().inner_text(),'avisa que se anula'); t.boton('Marcar inasistencia',t.hoja()); t.aviso('Inasistencia registrada'); ok(st('Pablo Nava')['status_cita']=='inasistencia' and not vis('Pablo Nava'),'Pablo falta y ticket anulado')
    g.wait_for_timeout(700); t.boton('Corregir inasistencia'); t.boton('Solo quitar la inasistencia',t.hoja()); t.aviso('Inasistencia corregida'); ok(st('Pablo Nava')['status_cita']=='finalizada','Pablo sin falta'); g.wait_for_timeout(600); ok(t.capa().get_by_role('button',name='Registrar visita').count()==1,'puede registrar después'); t.boton('Registrar visita'); g.wait_for_timeout(300); t.boton(RX('^Corte')); t.boton('Guardar'); t.listo(); ok(len(vis('Pablo Nava'))==1,'Pablo registrado de nuevo'); t.atras()
    # 4 editar y eliminar
    t.cita('Diego Cruz'); t.boton('Editar visita'); g.wait_for_timeout(400); t.boton(RX('^Productos')); t.boton('Agregar uno',t.hoja()); t.boton(RX('^Agregar \\$400'),t.hoja()); t.boton('Guardar'); ok('$580' in t.listo(),'edita con polvo'); ok(vis('Diego Cruz')[0]['t']['products'][0]['quantity']==2,'polvo x2')
    g.wait_for_timeout(500); t.boton('Editar visita'); g.wait_for_timeout(400); t.boton('Eliminar registro'); ok('inasistencia' in t.hoja().inner_text() and 'WhatsApp' in t.hoja().inner_text(),'avisa inasistencia pasada la ventana'); t.boton('Eliminar registro',t.hoja()); t.aviso('Registro eliminado'); ok(st('Diego Cruz')['status_cita']=='inasistencia','Diego queda en falta'); t.atras()
    # 5 cancelar
    t.cita('Jorge Lima'); ok(t.capa().get_by_role('button',name='Registrar visita').is_disabled(),'no se registra antes de la hora'); t.boton(RX('Cancelar cita')); t.boton('Cancelar cita',t.hoja()); t.aviso('Cita cancelada'); ok(st('Jorge Lima')['status_cita']=='cancelada','cancelada'); g.wait_for_timeout(500); t.atras(); ok(g.locator('.nv-cita',has_text='Jorge Lima').count()==0,'ya no está en la lista')
    # 6 sin registrar pasadas 2 horas
    pide('__hora?h=16:10'); g.clock.set_fixed_time(__import__('datetime').datetime.fromisoformat('2026-12-30T16:10:00-06:00')); t.cita('Óscar León'); ok('Cancelar cita' not in t.capa().inner_text(),'ya no se cancela tras 2 h'); t.boton('Registrar visita'); g.wait_for_timeout(300); t.boton(RX('^Corte')); t.boton('Guardar'); t.listo(); ok(st('Óscar León')['status_cita']=='finalizada' and len(vis('Óscar León'))==1,'registro tardío'); t.atras()
    t.fin('citas')

    t=T(p); g=t.g
    # 7 ticket sin cita y venta
    n0=len(dia()['tickets']); g.get_by_role('button',name=RX('Nuevo ticket')).click(); g.wait_for_timeout(300); t.boton(RX('^Barba')); t.boton('Guardar'); t.listo(); ok(len(dia()['tickets'])==n0+1,'ticket sin cita')
    # La venta suelta se hace desde un ticket: la sección Productos se cambió por Inventario.
    t.nav('Inicio'); g.get_by_role('button',name=RX('Nuevo ticket')).click(); g.wait_for_timeout(300); t.boton(RX('^Productos')); t.boton('Agregar uno',t.hoja()); t.boton(RX('^Agregar \\$400'),t.hoja()); g.get_by_role('button',name='Guardar').dblclick(); t.listo(); ok(len(dia()['tickets'])==n0+2 and dia()['tickets'][-1]['total']==400,'venta guardada una vez')
    # 8 gastos
    t.nav('Gastos'); g.get_by_role('button',name='Registrar gasto').click(); g.wait_for_timeout(300); t.capa().get_by_label('Monto').press_sequentially('1250.75'); ok(t.capa().get_by_role('button',name='Guardar').is_disabled(),'pide concepto'); t.capa().get_by_label('Concepto').fill('toallas'); t.capa().get_by_role('switch').click(); t.boton('Guardar'); t.aviso('Gasto registrado'); e=dia()['expenses'][-1]; ok(e['amount']==1250.75 and e['description']=='Toallas',f'gasto {e}')
    g.get_by_role('button',name=RX('Toallas')).click(); g.wait_for_timeout(300); x=t.hoja().inner_text(); ok('$1,250.75' in x and 'Miércoles 30 de diciembre de 2026, 3:52\xa0p.m.' in x and [b.inner_text() for b in t.hoja().locator('.nv-boton').all()]==['Editar gasto','Eliminar gasto','Cancelar'] and t.hoja().locator('input').count()==0,'solo la información del gasto'); t.boton('Cancelar',t.hoja()); g.wait_for_timeout(200); ok(t.hoja().count()==0,'cancelar cierra'); g.get_by_role('button',name=RX('Toallas')).click(); t.boton('Editar gasto',t.hoja()); g.wait_for_timeout(300); ok(t.capa().get_by_role('button',name='Toallas',exact=True).get_attribute('aria-pressed')=='true','frecuente marcado'); t.capa().get_by_label('Monto').fill(''); t.capa().get_by_label('Monto').press_sequentially('300'); t.boton('Guardar cambios'); t.aviso('Cambios guardados'); ok(dia()['expenses'][-1]['amount']==300,'gasto editado')
    g.get_by_role('button',name=RX('Toallas')).click(); t.boton('Editar gasto',t.hoja()); g.wait_for_timeout(300); t.boton(RX('de frecuentes')); g.wait_for_timeout(200); ok(t.capa().get_by_role('button',name='Toallas',exact=True).count()==0,'quita frecuente'); t.atras(); g.get_by_role('button',name=RX('Toallas')).click(); t.boton('Eliminar gasto',t.hoja()); ok('¿Eliminar este gasto?' in t.hoja().inner_text() and dia()['expenses'][-1]['description']=='Toallas','pide confirmación'); t.boton('Eliminar gasto',t.hoja()); t.aviso('Gasto eliminado'); ok(all(x['description']!='Toallas' for x in dia()['expenses']),'gasto borrado')
    # 9 registros por día: día cerrado con dinero contado
    t.menu('Registros'); antes=dia('2026-12-23'); t.boton('Miércoles 23 de diciembre'); g.wait_for_timeout(300); x=t.capa().inner_text(); ok('Miércoles 23 de diciembre' in x and 'tickets' not in x and 'Ganancias' not in x,'solo los registros del día'); t.boton('Agregar un ticket a este día'); g.wait_for_timeout(300); t.boton(RX('^Corte')); t.boton('Guardar'); t.listo(); d=dia('2026-12-23'); ok(len(d['tickets'])==len(antes['tickets'])+1 and d['isClosed'] and d['closingCash']==4000,f"día cerrado se conserva {d['isClosed']} {d.get('closingCash')}")
    ok(t.capa().locator('.nv-renglon').count()==len(d['tickets']),'un renglón por ticket'); fila=t.capa().locator('.nv-renglon',has_text='Cliente sin cita').first; fila.click(); g.wait_for_timeout(300); t.boton('Eliminar registro'); t.boton('Eliminar registro',t.hoja()); t.aviso('Registro eliminado'); ok(len(dia('2026-12-23')['tickets'])==len(antes['tickets']),'ticket suelto eliminado')
    t.boton('Elegir el día en el calendario'); t.boton('Mes anterior',t.hoja()); t.hoja().get_by_role('button',name='14 de noviembre').click(); g.wait_for_timeout(400); ok('Sábado 14 de noviembre' in t.capa().inner_text() and t.hoja().count()==0,'día lejano por calendario'); t.atras()
    t.nav('Gastos'); fechas=lambda:(g.locator('.nv-base').get_by_role('button',name=RX('^Cambiar fechas')).click(),g.wait_for_timeout(350)); fechas(); t.boton('23 de diciembre',t.hoja()); t.boton('Mostrar solo ese día',t.hoja()); g.wait_for_timeout(400); g.get_by_role('button',name='Registrar gasto').click(); g.wait_for_timeout(300); t.capa().get_by_label('Monto').press_sequentially('80'); t.boton('Agua'); t.boton('Guardar'); t.aviso('Gasto registrado'); ok(dia('2026-12-23')['expenses'][-1]['amount']==80,'gasto de otro día'); ok('Miércoles 23 de diciembre de 2026' in g.locator('.nv-base .nv-gasto',has_text='$80').inner_text(),'se ve en su día')
    # 9b gastos: el mes actual de entrada; lo demás, desde el filtro
    G=lambda:g.locator('.nv-base'); total=lambda:float(re.sub(r'[^\d.]','',G().locator('.nv-cifra b').inner_text())); todo=lambda:{k:sum(x['amount'] for x in r.get('expenses') or []) for k,r in estado().items()}
    suma=lambda a,b:sum(v for k,v in todo().items() if a<=k<=b)
    fechas(); t.boton('Este mes',t.hoja()); g.wait_for_timeout(400); ok(abs(total()-suma('2026-12-01','2026-12-30'))<.005 and 'Diciembre 2026' in G().inner_text(),'este mes'); ok(G().locator('.nv-gasto').count()==sum(len(r.get('expenses') or []) for k,r in estado().items() if k[:7]=='2026-12') and G().locator('.nv-h3').count()==0,'solo los del mes')
    ok(bool(re.search(r'^Miércoles 30 de diciembre de 2026, \d{1,2}:\d\d\s[ap]\.m\.$',G().locator('.nv-gasto small').first.inner_text())),'fecha completa y hora')
    for nom,a,b,txt_ in (('Mes pasado','2026-11-01','2026-11-30','Noviembre 2026'),('Esta semana','2026-12-28','2026-12-30','28 al 30 de diciembre de 2026'),('Semana pasada','2026-12-21','2026-12-27','21 al 27 de diciembre de 2026'),('Ayer','2026-12-29','2026-12-29','Martes 29 de diciembre de 2026'),('Todos','2000-01-01','2026-12-30','diciembre de 2026')):
        fechas(); t.boton(nom,t.hoja()); g.wait_for_timeout(400); ok(abs(total()-suma(a,b))<.005 and txt_ in G().inner_text() and t.hoja().count()==0,f'gastos {nom} {total()} {suma(a,b)}')
    ok(G().locator('.nv-h3').count()>1,'todos: separados por mes'); fechas(); t.boton('Mes anterior',t.hoja()); t.boton('20 de noviembre',t.hoja()); t.boton('Mes siguiente',t.hoja()); t.boton('5 de diciembre',t.hoja()); t.boton('Mostrar',t.hoja()); g.wait_for_timeout(400); ok(abs(total()-suma('2026-11-20','2026-12-05'))<.005 and '20 de noviembre al 5 de diciembre de 2026' in G().inner_text(),'gastos de un periodo')
    fechas(); g.keyboard.press('Escape'); g.wait_for_timeout(300); ok(t.hoja().count()==0 and '20 de noviembre al 5' in G().inner_text(),'cerrar no cambia nada'); fechas(); t.boton('Este mes',t.hoja()); g.wait_for_timeout(400)
    g.get_by_role('button',name='Registrar gasto').click(); g.wait_for_timeout(300); t.capa().get_by_label('Monto').press_sequentially('45'); t.boton('Agua'); t.boton('Miércoles 30 de diciembre de 2026'); t.boton('22 de diciembre',t.hoja()); g.wait_for_timeout(300); t.boton('Guardar'); t.aviso('Gasto registrado'); ok(dia('2026-12-22')['expenses'][-1]['amount']==45 and all(x['amount']!=45 for x in dia()['expenses']),'cambia la fecha al registrar'); ok(G().locator('.nv-gasto',has_text='$45').locator('small').inner_text()=='Martes 22 de diciembre de 2026','sin hora si se anotó otro día')
    # 10 los números coinciden con los del servidor: el reparto de cada día en Caja y los periodos en Dashboard
    M=['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre']; n=lambda d:f'{int(d[8:])} de {M[int(d[5:7])-1]}'
    txt=lambda n:float(re.sub(r'[^\d.−-]','',n).replace('−','-') or 0)
    pidecuentas=lambda a,b:(lambda r:r.get('summary') or r.get('data') or r)(g.evaluate("async([a,b])=>{const r=await fetch(`/api/admin/financial-summary?from=${a}&to=${b}`,{headers:{'x-umbra-pin':'111111'}});return r.json()}",[a,b]))
    t.nav('Caja')
    for d in ('2026-12-30','2026-12-29','2026-12-24','2026-12-17','2026-12-12'):
        s=pidecuentas(d,d); g.locator(f'.nv-dias button[aria-label$=" {n(d)}"]').click(); g.wait_for_timeout(250); B=g.locator('.nv-base')
        ok(abs(txt(B.locator('.nv-anillo b').inner_text())-s['totalIncome'])<.005,f'{d} total a repartir'); u=B.locator('.nv-reparte article').last; ok('UMBRA' in u.inner_text() and abs(txt(u.locator('p b').inner_text())-s['managerGrossUtility'])<.005,f'{d} UMBRA'); ok(B.locator('.nv-reparte').inner_text().count('UMBRA')==1,f'{d} no dice lo que cada quien aporta'); ok(abs(sum(txt(y) for y in B.locator('.nv-reparte p b').all_inner_texts())-s['totalIncome'])<.005,f'{d} los renglones suman el total')
        for x in s['barbers'].values():
            c=B.locator('.nv-reparte article',has_text=x['barber']); l=c.locator('.nv-texto small').inner_text().split('\n'); v=[txt(c.locator('p b').inner_text()),txt(l[0]),0 if l[1]=='Sin retardo' else txt(l[1])]; ok(abs(v[0]-x['netEarnings'])<.005 and abs(v[1]-x['grossEarnings'])<.005 and abs(v[2]-x['lateDeductions'])<.005,f"{d} {x['barber']} {v}")
    t.menu('Dashboard'); ok(t.capa().locator('.nv-pliegue > div').count()==0 and t.capa().locator('.nv-pliegue').count()==7,'todo contraído'); pl=lambda n:t.capa().locator('.nv-pliegue').filter(has=g.locator('button > span',has_text=RX(f'^{n}$')))
    for n_ in ('Utilidad neta','Ventas','Pago a barberos','Generado para UMBRA','Gastos','Servicios y productos','Por día'): pl(n_).locator('> button').click()
    ok(t.capa().locator('.nv-pliegue > div').count()==7,'se abren al tocar')
    for a,b in [('2026-12-01','2026-12-30'),('2026-11-01','2026-11-30'),('2026-12-14','2026-12-19'),('2026-10-20','2026-12-30'),('2026-12-24','2026-12-24')]:
        s=pidecuentas(a,b); t.boton(RX('^Cambiar fechas'))
        def lleva(m):
            for _ in range(8):
                h=t.hoja().locator('.nv-mes-c h2').inner_text(); y=int(h.split()[1]); k=f'{y}-{M.index(h.split()[0].lower())+1:02d}'
                if k==m: return
                t.boton('Mes siguiente' if k<m else 'Mes anterior',t.hoja())
        lleva(a[:7]); t.hoja().get_by_role('button',name=n(a),exact=True).click(); lleva(b[:7]); t.hoja().get_by_role('button',name=n(b),exact=True).click(); t.boton('Mostrar',t.hoja()); g.wait_for_timeout(300)
        par=lambda q: txt(pl('Utilidad neta').locator('.nv-par',has_text=q).locator('b').inner_text()); ok(abs(par('Ventas')-s['totalIncome'])<.005 and abs(par('Pago a barberos')+s['barberPayout'])<.005 and abs(par('Utilidad neta')-s['ownerUtility'])<.005,f'{a} a {b}')
        for x in s['barbers'].values(): m=txt(pl('Pago a barberos').locator('.nv-fila',has_text=x['barber']).locator('> b').inner_text()); w=txt(pl('Generado para UMBRA').locator('.nv-fila',has_text=x['barber']).locator('> b').inner_text()); ok(abs(m-x['netEarnings'])<.005 and abs(w-x['umbraGenerated'])<.005,f"{a} {x['barber']} {m} {x['netEarnings']}")
    ok(t.capa().get_by_text('Cortes').count()==1,'los servicios se cuentan en Dashboard'); pl('Gastos').locator('.nv-gasto').first.click(); ok('Editar gasto' in t.hoja().inner_text(),'el gasto se abre desde Dashboard'); g.keyboard.press('Escape'); g.wait_for_timeout(300); t.atras()
    # 11 barberos
    t.menu('Barberos'); ok('etardo' not in t.capa().inner_text(),'barberos ya no lleva los retardos'); t.atras(); t.menu('Retardos'); llego=lambda h,m:(t.hoja().get_by_label('Hora').select_option(str(h)),t.hoja().get_by_label('Minutos').select_option(str(m)),t.boton('a.m.',t.hoja())); t.boton('Registrar retardo'); t.hoja().get_by_role('button',name='David').click(); llego(9,25); t.hoja().get_by_text('Descuento de').wait_for(); t.boton('Guardar retardo',t.hoja()); t.aviso('Retardo de David registrado'); r=q("SELECT * FROM retardos_barberos WHERE barber_id='David' AND attendance_date='2026-12-30'",'pos'); ok(len(r)==1 and r[0]['late_minutes']==25,f'retardo {r}')
    t.capa().locator('.nv-fila',has_text='Llegó a las 9:25 a.m.').click(); t.boton('Corregir la hora',t.hoja()); llego(9,20); g.wait_for_timeout(900); t.boton('Guardar retardo',t.hoja()); t.aviso('Retardo corregido'); t.capa().locator('.nv-fila',has_text='Llegó a las 9:20 a.m.').click(); t.boton('Anular retardo',t.hoja()); t.boton('Anular retardo',t.hoja()); t.aviso('Retardo anulado'); ok(q("SELECT voided_at FROM retardos_barberos WHERE barber_id='David' AND attendance_date='2026-12-30'",'pos')[0]['voided_at'] is not None,'anulado'); t.atras(); t.menu('Limpieza'); x=t.capa().inner_text(); ok('31 de diciembre' in x and '4 de enero' in x and 'Lavar el baño' in x,'rol de limpieza'); ok('Hoy, miércoles 30 de diciembre' in x and 'No toca limpieza' in x and 'Mañana' in x,'limpieza de hoy'); t.atras()
    # 12 cliente
    t.menu('Clientes'); t.capa().get_by_label('Nombre o teléfono').fill('4430001740'); g.wait_for_timeout(800); t.capa().get_by_text('Tomás').count(); t.capa().get_by_label('Nombre o teléfono').fill('jose guad'); g.wait_for_timeout(900); sin=t.capa().inner_text(); t.capa().get_by_label('Nombre o teléfono').fill('Omar'); t.capa().locator('.nv-fila',has_text='Omar Gil').click(); g.wait_for_timeout(700); ok('Bloqueado' in t.capa().inner_text() and 'Dos inasistencias seguidas' in t.capa().inner_text(),'cliente bloqueado')
    t.boton('Desbloquear cliente'); t.boton('Desbloquear cliente',t.hoja()); t.aviso('Cliente desbloqueado'); ok(q("SELECT estado FROM usuarios_chatbot WHERE nombre='Omar Gil'")[0]['estado']=='activo','desbloqueado'); t.boton(RX('^Inasistencias: ')); t.hoja().get_by_role('button',name='0',exact=True).click(); ok(t.hoja().get_by_role('button',name='Guardar').is_disabled(),'pide motivo'); t.hoja().get_by_label('Motivo').fill('Acuerdo con el cliente'); t.boton('Guardar',t.hoja()); t.aviso('ajustadas'); ok(q("SELECT inasistencias i FROM usuarios_chatbot WHERE nombre='Omar Gil'")[0]['i']==0,'inasistencias 0')
    t.boton('Ver más citas') if t.capa().get_by_role('button',name='Ver más citas').count() else None; g.wait_for_timeout(700)
    g.context.grant_permissions(['clipboard-read','clipboard-write']); t.boton('Copiar el teléfono'); g.wait_for_timeout(200); ok(g.evaluate('navigator.clipboard.readText()')=='4430001703','copia el teléfono'); g.evaluate("Object.defineProperty(navigator,'clipboard',{value:undefined,configurable:true})"); g.wait_for_timeout(1700); t.boton('Copiar el teléfono'); g.wait_for_timeout(300); ok(t.capa().locator('.nv-tel path[d^="M232.49,80.49"]').count()==1,'copia aunque el navegador no dé permiso'); ok(t.capa().locator('.nv-tel span').evaluate("e=>getComputedStyle(e).userSelect")=='text','el número se puede seleccionar')
    t.boton('Bloquear cliente'); t.hoja().get_by_label('Motivo').fill('No respeta su hora'); t.boton('Bloquear cliente',t.hoja()); t.aviso('Cliente bloqueado'); ok(q("SELECT estado FROM usuarios_chatbot WHERE nombre='Omar Gil'")[0]['estado']=='baneado','bloqueado'); t.atras(); t.atras()
    # 13 espera
    t.menu('Lista de espera'); x=t.capa().inner_text(); ok('4:40\xa0p.m.' in x and '5 de 9 avisados' in x and 'Grupo' not in x and '9\npersonas en espera' in x,'espera '+x[:200]); F=t.capa().locator('.nv-cola > button'); ok(F.count()==5,'los primeros cinco'); ok([F.nth(i).get_attribute('class') for i in range(5)].count('nv-cola-agendo')==2 and 'rgb(234, 247, 239)'==t.capa().locator('.nv-cola-agendo').first.evaluate('e=>getComputedStyle(e).backgroundColor'),'los que agendaron, en verde y en su lugar'); t.boton(RX('^Ver más')); ok(F.count()==14,f'todos {F.count()}'); t.boton('Ver menos'); ok(F.count()==5,'ver menos'); t.capa().get_by_role('button',name=RX('Hugo Ríos')).click(); ok('p.m.' in t.hoja().inner_text() and '443 000 1000' in t.hoja().inner_text(),'detalle de la persona'); t.boton('Abrir chat',t.hoja()); g.wait_for_timeout(700); ok('Hugo Ríos' in t.capa().inner_text(),'abre chat'); t.atras(); t.capa().get_by_role('button',name=RX('^Sábado 2')).click(); ok('1\npersona en espera' in t.capa().inner_text() and 'Sábado 2 de enero' in t.capa().inner_text(),'otro día'); t.atras()
    # 14 ya no existe el asistente que revisaba fallas
    t.nav('Menú'); ok(g.locator('.nv-fichas button',has_text='Asistente').count()==0 and g.locator('.nv-fichas button').count()==9 and 'anterior' not in g.locator('.nv-base').inner_text(),'menú sin asistente ni diseño anterior')
    # 15 toda hora dice a.m. o p.m.
    sueltas=[]
    for s_ in ('Citas','Registros','Lista de espera','Retardos','Limpieza','Chats','Dashboard'):
        t.menu(s_); g.wait_for_timeout(500); sueltas+=[(s_,x) for x in re.findall(r'\b\d{1,2}:\d\d\b(?!\s?[ap]\.m\.)',t.capa().inner_text())]; t.atras()
    for s_ in ('Inicio','Gastos','Caja'): t.nav(s_); sueltas+=[(s_,x) for x in re.findall(r'\b\d{1,2}:\d\d\b(?!\s?[ap]\.m\.)',g.locator('.nv-base').inner_text())]
    ok(not sueltas,f'horas sin a.m. o p.m.: {sueltas[:5]}')
    t.fin('resto')
print(f'{bien} bien, {mal} mal'); print('salidas:',{re.sub(r'https?://[^/]+','',u[0]) for u in pide('__salidas')})
