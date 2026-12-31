"""El botón del correo «pide un asesor» abre el POS en la conversación del cliente (?chat=<número>).
Aquí se prueba con el gerente; el del administrador está en pruebas/diseno-nuevo/toques2.py. Simula el servidor: no toca producción ni Chatwoot. Antes: npm run build. Uso: python3 pruebas/enlace-chat/pantalla.py [carpeta para las fotos]"""
import json, os, re, subprocess, sys, time
from urllib.parse import parse_qs, urlparse
from playwright.sync_api import sync_playwright

RAIZ = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
FOTOS = sys.argv[1] if len(sys.argv) > 1 else None
BASE = 'http://localhost:4181/'
HOY = '2026-12-28'
iso = lambda h, m=0: f'{HOY}T{h:02d}:{m:02d}:00-06:00'


def chat(i, nombre, admin=True):
    quien = {'telefono': f'+52144300{i:05d}'} if admin else {'citaId': 100 + i % 100, 'ventanaHasta': iso(20)}
    return dict(conversationId=i, nombre=nombre, lastActivityAt=iso(12), lastMessage=dict(author='cliente', text='¿Dónde están?'), lastIncomingId=1, lastIncomingAt=iso(12),
                unread=True, attended=False, markedAttended=False, attention=dict(needsAttention=True, reason='asesor', label='Pidió hablar con un asesor', since=iso(12)), **quien)


class Servidor:
    def __init__(self, rol='gerente', permisos=('chat:leer', 'chat:responder'), paginas=1, donde=1, falla=False, espera=False):
        self.rol, self.permisos, self.paginas, self.donde, self.falla, self.espera = rol, list(permisos), paginas, donde, falla, espera
        self.pedidas, self.abiertos, self.retenidas = [], [], []

    def suelta(self):  # contesta lo que se dejó esperando
        self.espera = False
        for contesta in self.retenidas: contesta()

    def __call__(self, route):
        u = urlparse(route.request.url); p = u.path; q = parse_qs(u.query)
        ok = lambda b, s=200: route.fulfill(status=s, content_type='application/json', body=json.dumps(b), headers={'x-pos-reset-epoch': '0'})
        if p == '/api/auth':
            if json.loads(route.request.post_data)['pin'] != '123456': return ok({'error': 'PIN incorrecto'}, 401)
            return ok(dict(role=self.rol, permissions=self.permisos, horario=dict(abre='00:00', cierra='23:59', servidorAhora=iso(12), cierraEn=None, reabreEn=None)))
        if p.endswith('/caja/cambios'): return ok(dict(version=1, hoy=HOY, epoch=0, dias={}, huellas={}, borrados=[], retardosHuella='', retardos=[]))
        if p.endswith('/eventos'): return ok({}, 404)
        if p.endswith('/atencion'): return ok(dict(count=1, total=1, items=[]))
        if p.endswith('/atencion/citas'): return ok([])
        if p == '/api/admin/chat':
            n = int(q.get('page', ['1'])[0]); self.pedidas.append(n)
            if self.falla: return ok({'error': 'Chatwoot no responde'}, 503)
            items = [chat(n * 100 + k, f'Cliente {n * 100 + k}', self.rol == 'admin') for k in range(12)]
            if n == self.donde: items.insert(4, chat(3081, 'Luis de Prueba', self.rol == 'admin'))
            lista = dict(items=items, page=n, hasMore=n < self.paginas)
            return self.retenidas.append(lambda: ok(lista)) if self.espera else ok(lista)
        if '/chat/' in p:
            self.abiertos.append(p.split('/chat/')[1])
            return ok(dict(conversation=dict(id=3081, status='open'), cliente=dict(nombre='Luis de Prueba'), hasMore=False, window=dict(open=True, closesAt=iso(23), lastIncomingAt=iso(12)), attention=dict(needsAttention=True, reason='asesor', label='Pidió hablar con un asesor', since=iso(12)),
                           botPause=dict(active=False, until=None), ventana=dict(desde=iso(8), hasta=iso(20)), servidorAhora=iso(12),
                           messages=[dict(id=1, author='cliente', authorName='Luis de Prueba', posRole=None, text='para saber el domicilio de la barbería ?', at=iso(12), private=False, failed=False)]))
        if p.endswith('/citas'): return ok(dict(data=[], pagination=dict(page=1, limit=50, total=0, totalPages=1)))
        if p.endswith('/retardos'): return ok(dict(data=[]))
        if p.endswith('/bot-fallos/resumen'): return ok(dict(abiertos=0, nuevos=0, pendientes=0, porEstado={}, porGravedad={}, ultimaRevision=iso(12)))
        return ok({})


def main():
    vite = subprocess.Popen(['npx', 'vite', 'preview', '--port', '4181', '--strictPort', '--open', 'false'], cwd=RAIZ, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(3); hechas = 0; errores = []
    try:
        with sync_playwright() as p:
            navegador = p.chromium.launch(executable_path='/usr/bin/google-chrome')

            def abre(ruta, srv):
                ctx = navegador.new_context(viewport={'width': 390, 'height': 780}, is_mobile=True, has_touch=True, timezone_id='America/Mexico_City', locale='es-MX', device_scale_factor=2)
                pg = ctx.new_page(); pg.on('pageerror', lambda e: errores.append(str(e)[:200])); pg.route('**/api/**', srv); pg.goto(BASE + ruta); pg.get_by_role('button', name='1', exact=True).wait_for(); return pg

            def pin(pg, digitos='123456'):
                for d in digitos: pg.get_by_role('button', name=d, exact=True).click()

            def foto(pg, nombre):
                if FOTOS: os.makedirs(FOTOS, exist_ok=True); pg.screenshot(path=f'{FOTOS}/{nombre}.png')

            nav = lambda pg, t: pg.locator('nav[aria-label="Navegación principal"] button', has_text=t).click()
            en_chat = lambda pg: pg.get_by_text('para saber el domicilio de la barbería ?').wait_for(timeout=8000)

            # 1. Del correo al chat: el número aguanta la pantalla del PIN (también si se recarga o se equivoca) y luego se quita de la dirección.
            s = Servidor(espera=True); pg = abre('?chat=3081', s); foto(pg, '1-pin'); pg.reload(); pg.get_by_role('button', name='1', exact=True).wait_for()
            pin(pg, '999999'); pg.get_by_text('PIN incorrecto').wait_for(); assert pg.url.endswith('?chat=3081'); pin(pg)
            pg.get_by_text('Abriendo el chat…').wait_for(); foto(pg, '2-abriendo'); s.suelta(); en_chat(pg); pg.wait_for_timeout(300); foto(pg, '3-chat')
            assert pg.url == BASE, pg.url; assert s.abiertos and all(a.startswith('cita/') for a in s.abiertos), s.abiertos
            # Al regresar se ve la lista y no se vuelve a abrir solo; otra pestaña y de vuelta: la agenda de siempre.
            n = len(s.abiertos); pg.get_by_role('button', name=re.compile('Conversaciones')).click(); pg.get_by_role('heading', name='Chats').wait_for(); pg.wait_for_timeout(1200)
            assert not pg.get_by_text('Abriendo el chat…').count(); assert pg.get_by_role('heading', name='Chats').is_visible(); foto(pg, '4-lista')
            nav(pg, 'Caja'); nav(pg, 'Agenda'); pg.wait_for_timeout(500); assert pg.locator('main').get_by_role('button', name='Agenda', exact=True).get_attribute('aria-pressed') == 'true'
            pg.reload(); pg.get_by_role('button', name='1', exact=True).wait_for(); pin(pg); pg.locator('nav[aria-label="Navegación principal"]').wait_for(); pg.wait_for_timeout(600)
            assert not pg.get_by_text('para saber el domicilio').count(), 'al recargar volvió a abrir el chat'; hechas += 6
            # 2. El correo se abre después: el chat ya está más abajo en la lista.
            s = Servidor(paginas=5, donde=4); pg = abre('?chat=3081', s); pin(pg); en_chat(pg); assert [x for x in s.pedidas if x > 1] == [2, 3, 4], s.pedidas; hechas += 1
            # 3. Ya no aparece, o no hay conexión con los chats: se le dice y queda en la lista.
            for srv, aviso in ((Servidor(paginas=2, donde=0), 'No encontré el chat del correo'), (Servidor(falla=True), 'No se pudo abrir el chat del correo')):
                pg = abre('?chat=3081', srv); pin(pg); pg.get_by_text(aviso).wait_for(timeout=8000); assert pg.get_by_role('heading', name='Chats').is_visible(); foto(pg, '5-' + aviso[:6].replace(' ', '')); hechas += 1
                if not srv.falla: pg.get_by_text('Cliente 100').first.click(); en_chat(pg); pg.get_by_role('button', name=re.compile('Conversaciones')).click(); pg.get_by_role('heading', name='Chats').wait_for(); assert not pg.get_by_text(aviso).count(); hechas += 1
            # 4. Gerente: entra por la cita, sin teléfonos, y solo si ese chat está en su lista.
            s = Servidor(rol='gerente'); pg = abre('?chat=3081', s); pin(pg); en_chat(pg); assert all(a.startswith('cita/') for a in s.abiertos), s.abiertos
            s = Servidor(rol='gerente', donde=0); pg = abre('?chat=3081', s); pin(pg); pg.get_by_text('No encontré el chat del correo').wait_for(timeout=8000); assert not s.abiertos; hechas += 2
            # 5. Sin enlace, con uno mal escrito o sin permiso de chats: la Caja de siempre.
            for ruta, srv in (('', Servidor()), ('?chat=abc', Servidor()), ('?chat=%2B5214431313805', Servidor()), ('?chat=0', Servidor()), ('?chat=3081', Servidor(permisos=()))):
                pg = abre(ruta, srv); pin(pg); pg.locator('nav[aria-label="Navegación principal"]').wait_for(); pg.wait_for_timeout(700)
                assert not srv.abiertos and not pg.get_by_text('Abriendo el chat…').count() and pg.url == BASE, (ruta, pg.url, srv.abiertos); assert pg.locator('nav button[aria-current="page"], nav button.bg-white').first.inner_text().startswith('Caja'), ruta; hechas += 1
            navegador.close()
    finally:
        vite.terminate()
    assert not errores, errores
    print(f'TODO OK: {hechas} recorridos, sin errores de pantalla')


main()
