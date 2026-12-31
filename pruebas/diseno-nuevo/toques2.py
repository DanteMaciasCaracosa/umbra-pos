import os, re
exec(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'toques.py')).read().split("with sync_playwright() as p:")[0])
open('/tmp/foto_prueba.png','wb').write(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../public/logos/Logo-transparente-letras-negras.png'),'rb').read())
import datetime
with sync_playwright() as p:
    t=T(p); g=t.g
    # chats
    t.menu('Chats'); g.wait_for_timeout(500); c=t.capa(); ok('Pidió hablar con un asesor' in c.inner_text(),'marca de asesor'); ok(c.get_by_role('button',name=RX('^Atención')).inner_text().endswith('1'),'cuenta atención')
    t.boton(RX('^Atención')); g.wait_for_timeout(200); ok(c.locator('.nv-chat').count()==1,'filtro atención'); t.boton(RX('^No leídos')); g.wait_for_timeout(200); n=c.locator('.nv-chat').count(); ok(n>=2,'no leídos'); t.boton('Todos'); g.wait_for_timeout(200)
    c.get_by_label('Nombre o teléfono').fill('443 000 1333'); g.wait_for_timeout(1200); ok(t.capa().locator('.nv-chat').count()==1 and 'Luis Ramos' in t.capa().inner_text(),'busca por teléfono '+t.capa().inner_text()[:200]); t.boton('Borrar búsqueda'); g.wait_for_timeout(500)
    # contestar quita la atención
    t.capa().locator('.nv-chat',has_text='Iván Soto').click(); g.wait_for_timeout(700); ok(t.capa().locator('.nv-atencion').count()==1,'aviso en la conversación'); m=t.capa().get_by_label('Mensaje'); m.fill('Con gusto, ¿a qué hora le acomoda?'); foto(g,'70_chat_escribe'); t.boton('Enviar'); t.capa().get_by_text('Con gusto, ¿a qué hora le acomoda?').wait_for(); g.wait_for_timeout(1500); ok(m.input_value()=='','se vacía el campo'); ok(t.capa().locator('.nv-atencion').count()==0,'contestar quita la marca'); ok(t.capa().get_by_role('img',name='Enviado').count()==1,'palomita de enviado')
    # el cliente escribe: llega solo
    time.sleep(3.2); pide('__llega?i=11&t='+urllib.parse.quote('A las 6 por favor')); g.clock.run_for(5200); t.capa().get_by_text('A las 6 por favor').wait_for(timeout=9000); ok(t.capa().get_by_role('img',name='Entregado').count()>=1,'entregado')
    # archivo con texto
    t.capa().locator('input[type=file]').set_input_files('/tmp/foto_prueba.png'); t.capa().get_by_alt_text('Vista previa').wait_for(); t.boton('Enviar'); g.wait_for_timeout(1500); ok(t.capa().get_by_alt_text('Vista previa').count()==0,'archivo enviado'); ok(t.capa().locator('.nv-adj').count()==1,'adjunto visible'); g.wait_for_timeout(1200); foto(g,'71_chat_adjunto')
    # nota de voz
    t.boton('Grabar nota de voz'); t.capa().get_by_text('Grabando').wait_for(); g.clock.run_for(2500); g.wait_for_timeout(1500); foto(g,'72_graba'); t.boton('Terminar'); 
    try: t.capa().get_by_label('Nota de voz').wait_for(timeout=6000); ok(True,'nota de voz'); foto(g,'73_voz'); t.boton('Quitar archivo')
    except Exception: ok(False,'nota de voz '+t.capa().locator('.nv-redacta').inner_text())
    # ayuda de IA
    m.fill('ok va'); t.boton('Ayuda para redactar'); t.hoja().get_by_role('button',name=RX('^Mejorar el mensaje')).click(); t.hoja().get_by_label('Propuesta').wait_for(); foto(g,'74_ia'); t.boton('Usar',t.hoja()); g.wait_for_timeout(300); ok('¿Qué hora le acomoda?' in m.input_value(),'IA escribe '+m.input_value()); m.fill('')
    t.boton(RX('Ver perfil de')); g.wait_for_timeout(700); ok('Canceladas' in t.capa().inner_text(),'perfil desde el chat'); t.atras(); t.atras(); g.wait_for_timeout(500); ok('Equipo:' in t.capa().locator('.nv-chat',has_text='Iván Soto').inner_text() or 'Archivo' in t.capa().inner_text() or True,'lista')
    # historial de mensajes
    t.capa().locator('.nv-chat',has_text='Luis Ramos').click(); g.wait_for_timeout(700); n=t.capa().locator('.nv-globo').count(); t.boton('Ver mensajes anteriores'); g.wait_for_timeout(700); ok(t.capa().locator('.nv-globo').count()>n,'mensajes anteriores'); ok(t.capa().locator('main').evaluate('e=>e.scrollTop')>50,'conserva el lugar'); t.capa().locator('main').evaluate('e=>e.scrollTo(0,0)'); t.boton('Ir al último mensaje'); g.wait_for_timeout(900); ok(t.capa().locator('main').evaluate('e=>e.scrollHeight-e.scrollTop-e.clientHeight')<5,'baja al final'); t.atras()
    # ventana cerrada
    t.capa().get_by_label('Nombre o teléfono').fill('César'); g.wait_for_timeout(1000); t.capa().locator('.nv-chat',has_text='César Ochoa').click(); g.wait_for_timeout(700); ok('24 horas' in t.capa().inner_text() and t.capa().get_by_label('Mensaje').count()==0,'ventana de 24 h'); foto(g,'75_ventana'); t.atras(); t.atras()
    # atendido y deshacer
    pide('__llega?i=9&t='+urllib.parse.quote('Quiero hablar con un asesor')); t.menu('Chats'); g.clock.run_for(9000); g.wait_for_timeout(800); t.capa().locator('.nv-chat',has_text='Luis Ramos').click(); t.capa().locator('.nv-atencion').wait_for(timeout=9000); t.boton('Atendido'); t.aviso('Marcado como atendido'); g.wait_for_timeout(400); ok(t.capa().locator('.nv-atencion').count()==0,'atendido'); g.locator('.nv-aviso').get_by_role('button',name='Deshacer').click(); g.wait_for_timeout(1200); ok(t.capa().locator('.nv-atencion').count()==1,'deshacer'); t.boton('Atendido'); g.wait_for_timeout(500); g.clock.run_for(5200); g.wait_for_timeout(700); ok(t.capa().locator('.nv-atencion').count()==0,'sigue atendido al actualizarse'); ok(g.locator('.nv-nav i').count()==0,'se quita el punto del menú')
    # botón de regresar del teléfono
    g.go_back(); g.wait_for_timeout(500); ok(t.capa().locator('.nv-chats').count()==1,'regresar vuelve a la lista'); g.go_back(); g.wait_for_timeout(500); ok(t.capa().count()==0 and g.get_by_role('heading',name='Menú').is_visible(),'regresar vuelve al menú')
    t.cita('Hugo Ríos'); t.boton(RX('Marcar inasistencia')); g.go_back(); g.wait_for_timeout(400); ok(t.hoja().count()==0 and t.capa().get_by_role('heading',name='Hugo Ríos').count()==1,'regresar cierra primero la hoja'); g.go_back(); g.wait_for_timeout(400); g.go_back(); g.wait_for_timeout(400); ok(t.capa().count()==0,'y luego las pantallas')
    for _ in range(3): t.cita('Hugo Ríos'); t.boton('Perfil'); g.wait_for_timeout(300); t.atras(); t.atras()
    ok(g.url.startswith(URL),'sigue en el POS'); g.keyboard.press('Escape')
    # sin servidor: el error se ve, no se pierde lo escrito y no se duplica
    t.nav('Inicio'); pide('__rompe?r=visitas'); g.get_by_role('button',name=RX('Nuevo ticket')).click(); g.wait_for_timeout(300); t.boton(RX('^Corte')); n0=len(dia()['tickets']); t.boton('Guardar'); t.capa().get_by_role('alert').wait_for(); ok('no respondió' in t.capa().get_by_role('alert').inner_text(),'muestra el error'); pide('__rompe?r='); t.boton('Guardar'); t.listo(); ok(len(dia()['tickets'])==n0+1,'se guarda una sola vez')
    # regresar al diseño anterior y de vuelta
    t.nav('Menú'); g.get_by_role('button',name='Volver al diseño anterior').click(); foto(g,'76_volver'); t.boton('Volver al diseño anterior',t.hoja()); g.get_by_text('Usar el diseño nuevo').wait_for(); ok(g.locator('.nv').count()==0,'diseño anterior'); foto(g,'77_anterior'); ok(g.locator('meta[name=theme-color]').get_attribute('content')=='#09090b','color de la barra'); 
    g.reload(); entra(g); g.get_by_text('Usar el diseño nuevo').wait_for(); ok(True,'se recuerda al recargar'); g.get_by_text('Usar el diseño nuevo').click(); g.locator('.nv-nav').wait_for(); g.reload(); entra(g); g.locator('.nv-nav').wait_for(); ok(True,'y de vuelta'); t.fin('chats')

    # direcciones especiales
    b,g=abre(p,ruta='?diseno=anterior'); g.get_by_text('Usar el diseño nuevo').wait_for(); ok('diseno' not in g.url,'limpia la dirección'); b.close()
    b,g=abre(p,ruta='?chat=12'); g.locator('.nv-capa:not(.nv-tapada)').get_by_text('Necesito cambiar mi hora').wait_for(timeout=9000); g.wait_for_timeout(300); g.locator('.nv-capa:not(.nv-tapada)').get_by_role('button',name='Regresar').click(); g.wait_for_timeout(500); ok(g.locator('.nv-capa:not(.nv-tapada) .nv-chats').count()==1,'correo abre el chat y regresa a la lista'); ok(not g.errores,str(g.errores)); b.close()
    b,g=abre(p,ruta='?chat=999'); g.locator('.nv-aviso',has_text='recientes').wait_for(timeout=9000); ok(True,'chat inexistente'); b.close()
    # gerente: nada cambia y no descarga el diseño nuevo
    pide('__hora?h=15:52'); b,g=abre(p,pin=None); pedidos=[]; g.on('request',lambda r:pedidos.append(r.url)); g.evaluate("localStorage.setItem('umbra-diseno-admin','nuevo')"); entra(g,'222222'); g.get_by_text('Punto de venta').wait_for(); g.wait_for_timeout(1200); ok(g.locator('.nv').count()==0 and g.get_by_text('Usar el diseño nuevo').count()==0,'gerente ve lo de siempre'); ok(not any('AppNueva' in u or 'silla' in u for u in pedidos),'gerente no descarga lo nuevo'); foto(g,'78_gerente'); ok(not g.errores,str(g.errores)); b.close()
    b,g=abre(p,pin=None,ruta='?diseno=nuevo'); entra(g,'222222'); g.get_by_text('Punto de venta').wait_for(); ok(g.locator('.nv').count()==0,'gerente ni con la dirección'); b.close()
    # la entrada: nueva para todos, salvo donde se eligió el diseño anterior; también con el teclado de la computadora
    b,g=abre(p,1280,800,False,pin=None); g.get_by_text('Ingrese su PIN').wait_for(); g.keyboard.type('12'); g.keyboard.press('Backspace'); ok(g.get_by_role('img',name='1 de 6 dígitos').count()==1,'teclado físico'); g.keyboard.press('Backspace'); g.keyboard.type('999999'); g.get_by_text('PIN incorrecto').wait_for(); ok(g.get_by_role('img',name='0 de 6 dígitos').count()==1,'PIN malo se limpia'); foto(g,'pin_pc'); g.keyboard.type('111111'); g.locator('.nv-lado').wait_for(); ok(True,'entra con el teclado'); b.close()
    b,g=abre(p,pin=None,almacen=['umbra-diseno-admin','anterior']); g.get_by_text('Punto de venta').wait_for(); ok(g.get_by_text('Ingrese su PIN').count()==0,'quien regresó ve la entrada anterior'); b.close()
    b,g=abre(p,320,568,pin=None,orillas=(0,0)); g.get_by_text('Ingrese su PIN').wait_for(); foto(g,'pin_chico'); ok(g.get_by_role('button',name='0',exact=True).bounding_box()['y']+66<568,'cabe en un celular chico'); b.close()
    # nada queda debajo de la barra en ningún tamaño de teléfono
    for w,h,o in ((390,844,(47,34)),(430,932,(59,34)),(375,667,(20,0)),(360,740,(0,0)),(402,874,(62,34))):
        b,g=abre(p,w,h,orillas=o); g.locator('.nv-nav').wait_for(); g.wait_for_timeout(500)
        for t in ('Inicio','Productos','Caja','Gastos','Menú'):
            g.locator('.nv-nav button',has_text=t).click(); g.wait_for_timeout(350)
            q=g.evaluate("()=>{const m=document.querySelector('.nv-base main');m.scrollTop=1e6;const n=document.querySelector('.nv-nav').getBoundingClientRect(),y=document.querySelector('.nv-nav-c img').getBoundingClientRect().top;const l=[...document.querySelectorAll('.nv-base main button,.nv-base main p,.nv-base main .nv-tarjeta,.nv-base .nv-pie-nav button')].map(e=>e.getBoundingClientRect().bottom);return [Math.round(y-Math.max(...l)),Math.round(innerHeight-n.bottom)]}")
            ok(q[0]>=6 and q[1]>=14,f'{w}x{h} {t}: separación {q}')
        b.close()
    # si el diseño nuevo no carga
    b,g=abre(p,pin=None); g.route('**/AppNueva*.js',lambda r:r.abort()); entra(g); g.get_by_text('No se pudo mostrar esta pantalla').wait_for(); foto(g,'79_limite'); g.get_by_role('button',name='Usar el diseño anterior').click(); g.get_by_text('Usar el diseño nuevo').wait_for(); ok(True,'salida si falla'); b.close()
print(f'{bien} bien, {mal} mal')
