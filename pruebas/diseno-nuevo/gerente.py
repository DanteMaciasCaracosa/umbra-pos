# El gerente con el diseño nuevo: ve y hace lo mismo que antes, ni más ni menos. Levante el banco antes (cambia datos).
import re
from base import *

ok = mal = 0
def v(que, cond):
    global ok, mal
    if cond: ok += 1
    else: mal += 1; print('FALLA', que)

NOMBRES = ['Hugo Ríos', 'Pablo Nava', 'Raúl Peña', 'Mario Luna', 'Diego Cruz', 'Óscar León', 'Marco Díaz', 'Emilio Rey', 'Andrés Vega', 'Luis Ramos', 'Jorge Lima', 'Iván Soto', 'Saúl Mora', 'Gael Ibarra']
def texto(g): g.wait_for_timeout(500); return g.locator('body').inner_text()
def sin_tel(g, donde):
    t = texto(g)
    v(f'sin teléfonos en {donde}', not re.search(r'443[\s\-]?000|\+52|\d{3}[\s\-]\d{3}[\s\-]\d{4}', t))
def boton(g, n, exacto=True): return g.get_by_role('button', name=n, exact=exacto)
def pest(g, n): g.locator('.nv-nav button', has_text=n).click(); g.wait_for_timeout(500)
def menu(g, n): pest(g, 'Menú'); g.locator('.nv-ficha', has_text=n).click(); g.wait_for_timeout(600)
def atras(g): g.locator('.nv-capa:not(.nv-tapada) [aria-label="Regresar"], .nv-capa:not(.nv-tapada) [aria-label="Cerrar"]').first.click(); g.wait_for_timeout(500)
def arriba(g): return g.locator('.nv-capa:not(.nv-tapada)').last
def abre_cita(g, nombre): pest(g, 'Inicio'); g.locator('.nv-turno', has_text=nombre).click(); g.wait_for_timeout(900)
def sql(q, b=''): return pide('__sql?' + ('b=pos&' if b else '') + 'q=' + urllib.parse.quote(q))
import urllib.parse

with sync_playwright() as p:
    b, g = abre(p, pin='222222')
    g.get_by_text('Citas de hoy').wait_for(); g.wait_for_timeout(1200); foto(g, 'g-inicio')
    v('pestañas del gerente', g.locator('.nv-nav button').all_inner_texts() == ['Inicio', 'Productos', 'Caja', 'Registros', 'Menú'])
    v('nuevo ticket', boton(g, 'Nuevo ticket').is_visible())
    v('silla por venir sin «?»', g.locator('[aria-label="Por venir"]').count() > 0 and g.locator('[aria-label^="Por venir, sin confirmar"]').count() == 0)
    sin_tel(g, 'inicio')

    pest(g, 'Menú'); foto(g, 'g-menu')
    v('menú', [x.split('\n')[0] for x in g.locator('.nv-ficha b').all_inner_texts()] == ['Chats', 'Citas', 'Lista de espera', 'Retardos', 'Limpieza'])

    menu(g, 'Citas'); foto(g, 'g-citas')
    dias = arriba(g).locator('.nv-dias button[aria-pressed]').all()
    etiquetas = [d.get_attribute('aria-label') for d in dias]
    v('citas: de hoy a 7 días', len(etiquetas) == 8 and '30' in etiquetas[0] and '6 de' in etiquetas[-1].lower())
    arriba(g).get_by_placeholder('Buscar por nombre').fill('oscar'); g.wait_for_timeout(300)
    v('busca por nombre sin acentos', arriba(g).locator('.nv-cita').count() == 1)
    sin_tel(g, 'citas'); atras(g)

    # cita de las 11:00, ya atendida y fuera de la ventana del chat
    abre_cita(g, 'Hugo Ríos'); foto(g, 'g-cita-atendida')
    t = arriba(g).inner_text()
    v('sin perfil ni visitas acumuladas', 'Perfil' not in t and not re.search(r'\d+ visitas?\b', t))
    v('chat no disponible', 'Chat no disponible' in t)
    v('historial anterior con fechas legibles', 'Historial anterior' in t and 'NaN' not in t and 'undefined' not in t)
    v('editar visita', boton(arriba(g), 'Editar visita').is_visible())
    v('sin marcar inasistencia de administrador', 'Marcar inasistencia' not in t and 'Corregir asistencia' in t)
    sin_tel(g, 'cita'); atras(g)

    # inasistencia de las 12:00: corregir con motivo y registrar
    abre_cita(g, 'Raúl Peña')
    arriba(g).get_by_text('Corregir asistencia').click(); g.wait_for_timeout(600); foto(g, 'g-corregir')
    v('sin punto doble', '..' not in arriba(g).inner_text() and '..' not in texto(g))
    v('motivo obligatorio', boton(g, 'Guardar y registrar servicios').is_disabled())
    g.get_by_label('Motivo administrativo (obligatorio)').fill('Sí vino, no se registró a tiempo')
    boton(g, 'Guardar y registrar servicios').click(); g.wait_for_timeout(900)
    g.locator('.nv-serv', has_text='Corte').first.click(); boton(g, 'Guardar').click(); g.wait_for_timeout(1500)
    boton(g, 'Continuar').click()
    r = sql("SELECT status_cita FROM citas WHERE cliente_telefono LIKE '%1074' AND (inicio AT TIME ZONE 'America/Mexico_City')::date='2026-12-30'")
    v('la inasistencia quedó como atendida', r and r[0]['status_cita'] == 'finalizada')
    atras(g)

    # cita de las 15:20, dentro de sus dos horas: registrar
    abre_cita(g, 'Emilio Rey'); foto(g, 'g-cita-servicio')
    v('chat dentro de la ventana', boton(arriba(g), 'Chat de esta cita').is_visible())
    boton(arriba(g), 'Registrar visita').click(); g.wait_for_timeout(800)
    g.locator('.nv-serv', has_text='Corte').first.click(); boton(g, 'Guardar').click(); g.wait_for_timeout(1500)
    v('visita registrada', g.get_by_text('Visita registrada').first.is_visible()); boton(g, 'Continuar').click()
    r = sql("SELECT registered_by, ticket_data FROM pos_visits ORDER BY created_at DESC LIMIT 1", 'pos')
    v('registrada como gerente', r and r[0]['registered_by'] == 'gerente')
    atras(g)

    # cita por venir (16:00): chat, cancelar disponible, registrar todavía no
    abre_cita(g, 'Andrés Vega' if False else 'Jorge Lima')
    t = arriba(g).inner_text()
    v('por venir: registrar deshabilitado', boton(arriba(g), 'Registrar visita').is_disabled() and 'durante las siguientes 2 horas' in t)
    v('por venir: sin corregir asistencia', 'Corregir asistencia' not in t and 'Cancelar cita' in t)
    boton(arriba(g), 'Chat de esta cita').click(); g.wait_for_timeout(1500); foto(g, 'g-chat')
    t = arriba(g).inner_text()
    v('chat abierto hasta una hora después', 'Abierto hasta las 5:20' in t)
    v('sin llamar ni perfil en el chat', arriba(g).locator('a[href^="tel:"]').count() == 0 and arriba(g).locator('[aria-label^="Ver perfil"]').count() == 0)
    sin_tel(g, 'chat')
    arriba(g).get_by_label('Mensaje', exact=True).fill('Aquí lo esperamos'); boton(arriba(g), 'Enviar').click(); g.wait_for_timeout(1500)
    v('mensaje enviado', arriba(g).locator('.nv-globo', has_text='Aquí lo esperamos').count() == 1)
    pide('__hora?h=17:27'); g.clock.run_for(95 * 60 * 1000); g.wait_for_timeout(800); foto(g, 'g-chat-cerrado')
    t = arriba(g).inner_text()
    v('al terminar la ventana se quitan los mensajes', 'Aquí lo esperamos' not in t and 'Chat cerrado' in t)
    b.close()

    b, g = abre(p, pin='222222')
    g.get_by_text('Citas de hoy').wait_for(); g.wait_for_timeout(1000)
    menu(g, 'Chats'); g.wait_for_timeout(1500); foto(g, 'g-chats')
    n = arriba(g).locator('.nv-chat').count()
    t = arriba(g).inner_text()
    v('solo chats de citas en su horario', 0 < n <= 10 and 'Pablo Nava' not in t)
    v('busca por nombre registrado', arriba(g).get_by_placeholder('Nombre registrado').count() == 1)
    sin_tel(g, 'chats')
    atras(g)

    menu(g, 'Lista de espera'); g.wait_for_timeout(900); foto(g, 'g-espera')
    t = arriba(g).inner_text()
    v('espera por turno', 'Turno 1' in t and not any(x in t for x in NOMBRES))
    arriba(g).locator('.nv-cola button').first.click(); g.wait_for_timeout(500); foto(g, 'g-espera-persona')
    t = texto(g)
    v('ficha de espera sin datos', 'Abrir chat' not in t and 'Ver perfil' not in t and not any(x in arriba(g).inner_text() for x in NOMBRES))
    sin_tel(g, 'espera'); g.keyboard.press('Escape'); g.wait_for_timeout(400); atras(g)

    menu(g, 'Retardos'); foto(g, 'g-retardos')
    t = arriba(g).inner_text()
    v('retardos de 7 días', 'Sebastián' in t and 'David' not in t)
    atras(g)
    menu(g, 'Limpieza'); v('limpieza', 'Limpieza' in arriba(g).inner_text()); atras(g)

    pest(g, 'Caja'); g.wait_for_timeout(900); foto(g, 'g-caja')
    t = texto(g)
    v('caja: reparto', 'Total a repartir' in t and 'UMBRA' in t and 'Generó' not in t)
    v('caja: cerrar día, sin estadísticas de servicios', boton(g, 'Cerrar Día').count() == 1 and 'Estadísticas de servicios' not in t)
    v('caja: 8 días', g.locator('.nv-base .nv-dias button[aria-pressed]').count() == 8)
    sin_tel(g, 'caja')

    pest(g, 'Registros'); g.wait_for_timeout(700); foto(g, 'g-registros')
    t = texto(g)
    v('registros: aviso de 7 días', 'de hoy y de los 7 días anteriores' in t)
    v('registros: sin nombres', not any(x in t for x in NOMBRES))
    v('registros: reparto del día', 'Reparto del día' in t and 'Ganado por UMBRA' in t)
    v('registros: 8 días', g.locator('.nv-base .nv-dias button[aria-pressed]').count() == 8)
    v('registros: sin gastos', 'Gasto' not in t and 'Insumos' not in t)
    sin_tel(g, 'registros')

    # cerrar, revisar lo que se bloquea y reabrir
    boton(g, 'Cerrar Día').click(); g.wait_for_timeout(500)
    g.locator('[aria-label="Total contado"]').fill('1000'); g.locator('[role=dialog] .nv-boton', has_text='Cerrar Día').click(); g.wait_for_timeout(1500)
    t = texto(g); foto(g, 'g-cerrado')
    v('día cerrado', 'Día cerrado' in t and 'Descuadre' in t and boton(g, 'Agregar ticket').count() == 0)
    v('editar cierre y reabrir', boton(g, 'Editar cierre').count() == 1 and boton(g, 'Reabrir para editar').count() == 1)
    pest(g, 'Inicio'); v('cerrado: sin nuevo ticket', boton(g, 'Nuevo ticket').count() == 0)
    pest(g, 'Productos'); g.locator('.nv-prod').click(); g.wait_for_timeout(500); boton(g, 'Agregar $200').click(); g.wait_for_timeout(500)
    v('cerrado: no se vende', g.locator('.nv-pie-nav .nv-boton').is_disabled())
    pest(g, 'Registros'); boton(g, 'Reabrir para editar').click(); g.wait_for_timeout(500); boton(g, 'Reabrir').click(); g.wait_for_timeout(1500)
    v('reabierto', boton(g, 'Agregar ticket').count() == 1)

    # un día anterior cerrado: se puede reabrir; una venta sin cita no se elimina sin reabrir
    g.locator('.nv-base .nv-dias button[aria-pressed]', has_text='29').click(); g.wait_for_timeout(700)
    v('día anterior cerrado', boton(g, 'Reabrir para editar').count() == 1 and boton(g, 'Agregar ticket').count() == 0)
    sueltos = g.locator('.nv-base .nv-renglon', has_text='Cliente sin cita')
    if sueltos.count():
        sueltos.first.click(); g.wait_for_timeout(700)
        v('sin eliminar venta sin cita de un día cerrado', arriba(g).locator('[aria-label="Eliminar registro"]').count() == 0); atras(g)

    pest(g, 'Productos'); g.wait_for_timeout(600); foto(g, 'g-productos')
    t = texto(g)
    v('ventas recientes sin nombres', not any(x in t for x in NOMBRES))
    v('sin errores del gerente', not [e for e in g.errores if 'accounts.google' not in e and '403' not in e])
    if g.errores: print(g.errores[:6])
    b.close()

    # el administrador sigue igual
    b, g = abre(p)
    g.get_by_text('Citas de hoy').wait_for(); g.wait_for_timeout(1000)
    v('admin: pestañas', g.locator('.nv-nav button').all_inner_texts() == ['Inicio', 'Productos', 'Caja', 'Gastos', 'Menú'])
    pest(g, 'Menú'); v('admin: menú completo', g.locator('.nv-ficha').count() == 9)
    pest(g, 'Caja'); g.wait_for_timeout(900); t = texto(g)
    v('admin: caja sin cierre ni estadísticas', 'Generó' in t and boton(g, 'Cerrar Día').count() == 0 and 'Estadísticas de servicios' not in t)
    abre_cita(g, 'Jorge Lima'); t = arriba(g).inner_text()
    v('admin: cita con teléfono y perfil', 'Perfil' in t and 'Historial anterior' not in t)
    b.close()

    b, g = abre(p, ancho=1360, alto=860, movil=False, pin='222222')
    g.get_by_text('Citas de hoy').wait_for(); g.wait_for_timeout(1200); foto(g, 'g-pc')
    v('computadora: columna del gerente', [x.split('\n')[0].strip() for x in g.locator('.nv-lado nav button').all_inner_texts()] == ['Inicio', 'Caja', 'Citas', 'Registros', 'Productos', 'Chats', 'Lista de espera', 'Retardos', 'Limpieza'])
    g.locator('.nv-lado nav button', has_text='Registros').click(); g.wait_for_timeout(800); foto(g, 'g-pc-registros')
    g.locator('.nv-lado nav button', has_text='Citas').click(); g.wait_for_timeout(800); foto(g, 'g-pc-citas')
    b.close()
print(f'{ok} bien, {mal} mal')
