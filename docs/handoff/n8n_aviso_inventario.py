#!/usr/bin/env python3
"""Flujo de n8n «POS: aviso de pocas existencias»: recibe del POS el asunto y el correo ya armados y los manda a
umbrabarbershop@gmail.com, el mismo buzón de las solicitudes de asesor. Es un flujo aparte: no toca los del bot.
La clave del POS y la credencial de Gmail se toman de los flujos que ya funcionan (aquí no se escribe ninguna).
Solo acepta llamadas desde dentro del servidor. Uso: --crear | --apagar"""
import sys, re, copy, uuid
sys.path.insert(0, '/home/claude/umbra')
from n8n import api

NOMBRE = 'POS: aviso de pocas existencias'
RUTA = 'pos-inventario-aviso'


def nodo(nombre, tipo, ver, params, x, **o):
    return {'id': str(uuid.uuid5(uuid.NAMESPACE_URL, 'umbra/inventario/' + nombre)), 'name': nombre, 'type': tipo,
            'typeVersion': ver, 'position': [x, 300], 'parameters': params, **o}


def arma(flujos):
    def de(ruta):
        return next(w for w in flujos if w['active'] and any(n['parameters'].get('path') == ruta for n in w['nodes']))
    codigo = '\n'.join(n['parameters'].get('jsCode', '') for n in de('pos-notificar-inasistencia')['nodes'])
    clave = re.search(r"token!=='([^']+)'", codigo).group(1)
    gmail = next(n for w in flujos if w['active'] for n in w['nodes']
                 if n['type'].endswith('.gmail') and n['parameters'].get('sendTo') == 'umbrabarbershop@gmail.com')
    validar = ("const i=$input.first().json||{}, h=i.headers||{}, b=i.body||{};\n"
               "// Desde fuera, la petición pasa por el proxy y trae x-forwarded-for: se rechaza.\n"
               f"if(h['x-forwarded-for']||h['x-notify-token']!=={clave!r}) throw new Error('No autorizado');\n"
               "const asunto=String(b.asunto||'').replace(/[\\r\\n]+/g,' ').slice(0,150), html=String(b.html||'').slice(0,20000);\n"
               "if(!asunto||!html) throw new Error('Falta el correo');\n"
               "return [{json:{asunto,html}}];")
    confirmar = "if(!$input.first().json.id) throw new Error('Gmail no confirmó el envío');\nreturn [{json:{ok:true}}];"
    nodos = [
        nodo('Aviso del POS', 'n8n-nodes-base.webhook', 1.2, {'path': RUTA, 'httpMethod': 'POST', 'responseMode': 'lastNode', 'options': {}}, 0,
             webhookId=str(uuid.uuid5(uuid.NAMESPACE_URL, 'umbra/inventario/webhook'))),
        nodo('Validar', 'n8n-nodes-base.code', 2, {'jsCode': validar}, 220),
        nodo('Enviar correo', gmail['type'], gmail['typeVersion'],
             {'sendTo': 'umbrabarbershop@gmail.com', 'subject': '={{ $json.asunto }}', 'message': '={{ $json.html }}', 'options': {'appendAttribution': False}},
             440, credentials=copy.deepcopy(gmail['credentials'])),
        nodo('Confirmar', 'n8n-nodes-base.code', 2, {'jsCode': confirmar}, 660),
    ]
    nombres = [n['name'] for n in nodos]
    return {'name': NOMBRE, 'nodes': nodos, 'connections': {a: {'main': [[{'node': b, 'type': 'main', 'index': 0}]]} for a, b in zip(nombres, nombres[1:])},
            'settings': {'executionOrder': 'v1', 'callerPolicy': 'workflowsFromSameOwner', 'timezone': 'America/Mexico_City'}}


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
