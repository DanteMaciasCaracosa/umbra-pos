import os, sys, time, json, urllib.request
from playwright.sync_api import sync_playwright, expect
CAP=os.environ.get('FOTOS','/tmp/pos-diseno-fotos'); os.makedirs(CAP,exist_ok=True)
P=int(os.environ.get('P','23880')); URL=f'http://127.0.0.1:{P}/'
def abre(p, ancho=390, alto=844, movil=True, hora='2026-12-30T15:52:00-06:00', ruta='', pin='111111', almacen=None, orillas=(47,34)):
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream'])
    c=b.new_context(viewport={'width':ancho,'height':alto},is_mobile=movil,has_touch=movil,timezone_id='America/Mexico_City',locale='es-MX',device_scale_factor=2,permissions=['microphone'])
    g=c.new_page(); g.errores=[]
    g.on('pageerror',lambda e:g.errores.append('PAG '+str(e)[:300])); g.on('console',lambda m:g.errores.append('CON '+m.text[:300]) if m.type=='error' else None)
    # Medidas de un iPhone con la app en la pantalla de inicio: franja de la hora arriba y de inicio abajo.
    if movil and orillas: c.new_cdp_session(g).send('Emulation.setSafeAreaInsetsOverride',{'insets':{'top':orillas[0],'topMax':orillas[0],'bottom':orillas[1],'bottomMax':orillas[1]}})
    if hora:
        import datetime; g.clock.install(time=datetime.datetime.fromisoformat(hora))
    g.goto(URL+ruta)
    if almacen: g.evaluate('x=>localStorage.setItem(...x)',almacen); g.reload()
    if pin: entra(g,pin)
    return b,g
def entra(g,pin='111111'):
    g.get_by_role('button',name='1',exact=True).wait_for()
    for d in pin: g.get_by_role('button',name=d,exact=True).click()
def foto(g,n): g.wait_for_timeout(700); g.screenshot(path=f'{CAP}/{n}.png')
def pide(ruta): return json.loads(urllib.request.urlopen(URL+ruta).read())
