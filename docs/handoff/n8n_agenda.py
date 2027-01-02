#!/usr/bin/env python3
"""Flujo de n8n «POS: agenda del día (solo lectura)»: lee del Google Calendar de UMBRA los eventos de un día
(hora, color y título) para que Citas muestre huecos libres, horas bloqueadas y el mismo color que el calendario.
No cambia nada del calendario y no toca los flujos del bot. La clave del POS y la credencial del calendario se toman
de los flujos que ya funcionan (aquí no se escribe ninguna). Solo acepta llamadas desde dentro del servidor.
Uso: --crear | --apagar"""
import sys, re, copy, uuid
sys.path.insert(0, '/home/claude/umbra')
from n8n import api

NOMBRE = 'POS: agenda del día (solo lectura)'
RUTA = 'pos-agenda'
CAL = 'umbrabarbershop%40gmail.com'


def nodo(nombre, tipo, ver, params, x, **o):
    return {'id': str(uuid.uuid5(uuid.NAMESPACE_URL, 'umbra/agenda/' + nombre)), 'name': nombre, 'type': tipo,
            'typeVersion': ver, 'position': [x, 300], 'parameters': params, **o}


def arma(flujos):
    def de(ruta):
        return next(w for w in flujos if w['active'] and any(n['parameters'].get('path') == ruta for n in w['nodes']))
    codigo = '\n'.join(n['parameters'].get('jsCode', '') for n in de('pos-notificar-inasistencia')['nodes'])
    clave = re.search(r"token\s*!==?\s*'([^']+)'", codigo) or re.search(r"!==?\s*'([A-Za-z0-9_\-]{24,})'", codigo)
    cred = next(n['credentials'] for w in flujos if w['active'] for n in w['nodes']
                if n['name'] == 'Read_Production_Calendar_Events' and n.get('credentials'))
    validar = ("const i=$input.first().json||{}, h=i.headers||{}, b=i.body||{};\n"
               "// Desde fuera, la petición pasa por el proxy y trae x-forwarded-for: se rechaza.\n"
               f"if(h['x-forwarded-for']||h['x-notify-token']!=='{clave.group(1)}') throw new Error('No autorizado');\n"
               "const f=String(b.fecha||'');\n"
               "if(!/^\\d{4}-\\d{2}-\\d{2}$/.test(f)) throw new Error('Fecha no válida');\n"
               "return [{json:{fecha:f,desde:f+'T00:00:00-06:00',hasta:f+'T23:59:59-06:00'}}];")
    def lee(nombre, url, x, **o):
        return nodo(nombre, 'n8n-nodes-base.httpRequest', 4.2,
                    {'url': url, 'authentication': 'predefinedCredentialType', 'nodeCredentialType': 'googleCalendarOAuth2Api',
                     'options': {'timeout': 8000}}, x, credentials=copy.deepcopy(cred), **o)
    ver = f"=https://www.googleapis.com/calendar/v3/calendars/{CAL}/events?singleEvents=true&orderBy=startTime&maxResults=250&timeMin={{{{ encodeURIComponent($('Validar').first().json.desde) }}}}&timeMax={{{{ encodeURIComponent($('Validar').first().json.hasta) }}}}"
    armar = ("const r=$input.first().json||{};\n"
             "if(!Array.isArray(r.items)) throw new Error('Google Calendar no respondió');\n"
             "const c=$('Color del calendario').first().json||{};\n"
             "const eventos=r.items.filter(e=>e.status!=='cancelled').map(e=>({id:String(e.id||''),titulo:String(e.summary||'').slice(0,120),"
             "inicio:e.start?.dateTime||null,fin:e.end?.dateTime||null,diaCompleto:Boolean(e.start?.date),colorId:String(e.colorId||'')}));\n"
             "return [{json:{ok:true,colorBase:String(c.backgroundColor||''),eventos}}];")
    nodos = [
        nodo('Agenda para el POS', 'n8n-nodes-base.webhook', 1.2, {'path': RUTA, 'httpMethod': 'POST', 'responseMode': 'lastNode', 'options': {}}, 0,
             webhookId=str(uuid.uuid5(uuid.NAMESPACE_URL, 'umbra/agenda/webhook'))),
        nodo('Validar', 'n8n-nodes-base.code', 2, {'jsCode': validar}, 220),
        lee('Color del calendario', f'https://www.googleapis.com/calendar/v3/users/me/calendarList/{CAL}', 440, onError='continueRegularOutput'),
        lee('Eventos del día', ver, 660),
        nodo('Armar', 'n8n-nodes-base.code', 2, {'jsCode': armar}, 880),
    ]
    nombres = [n['name'] for n in nodos]
    return {'name': NOMBRE, 'nodes': nodos, 'connections': {a: {'main': [[{'node': b, 'type': 'main', 'index': 0}]]} for a, b in zip(nombres, nombres[1:])},
            # Se consulta cada vez que se abre Citas: no se guardan las ejecuciones buenas (llevan nombres de clientes).
            'settings': {'executionOrder': 'v1', 'callerPolicy': 'workflowsFromSameOwner', 'timezone': 'America/Mexico_City',
                         'saveDataSuccessExecution': 'none'}}


if __name__ == '__main__':
    flujos = api('GET', '/workflows?limit=250')['data']
    ya = [w for w in flujos if w['name'] == NOMBRE]
    if '--apagar' in sys.argv:
        for w in ya: api('POST', f"/workflows/{w['id']}/deactivate")
        print('apagado', [w['id'] for w in ya])
    elif '--crear' in sys.argv:
        assert not ya, 'ya existe'
        nuevo = api('POST', '/workflows', arma(flujos))
        api('POST', f"/workflows/{nuevo['id']}/activate")
        v = api('GET', '/workflows/' + nuevo['id'])
        print('creado', nuevo['id'], 'activo' if v['active'] else 'INACTIVO')
    else:
        print(__doc__)
