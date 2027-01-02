// POS completo de prueba: el servidor real + PostgreSQL local (puerto 5544) + Chatwoot inventado. Nombres y teléfonos ficticios; nada sale a internet.
// Uso: node pruebas/diseno-nuevo/banco.mjs <dist> <puerto> <carpeta_servidor> <carpeta_esquemas>
import fs from 'node:fs'; import http from 'node:http'; import path from 'node:path'; import { createRequire } from 'node:module'
const [, , DIST = 'dist', P = '23880', SERV = 'server', E = 'esquemas'] = process.argv, PUERTO = Number(P), HOY = '2026-12-30'
const Real = Date, arranque = Real.now(); let base = Real.parse(`${HOY}T15:52:00-06:00`)
class Reloj extends Real { constructor(...a) { if (a.length) super(...a); else super(Reloj.now()) } static now() { return base + (Real.now() - arranque) } }
globalThis.Date = Reloj
const mx = (d, h) => new Real(`${d}T${h}:00-06:00`)
const req = createRequire(path.resolve(SERV, 'index.js')), pg = req('pg')
const con = (d) => new pg.Client({ host: '127.0.0.1', port: 5544, user: 'postgres', database: d })
const raiz = con('postgres'); await raiz.connect()
await raiz.query("DO $$BEGIN IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='pos_user') THEN CREATE ROLE pos_user LOGIN SUPERUSER; END IF; END$$")
const B = { clientes: 'clientes_' + PUERTO, pos: 'pos_' + PUERTO }
for (const [k, b] of Object.entries(B)) {
  await raiz.query(`DROP DATABASE IF EXISTS ${b} WITH (FORCE)`); await raiz.query('CREATE DATABASE ' + b); await raiz.query(`ALTER DATABASE ${b} SET timezone='America/Mexico_City'`)
  const x = con(b); await x.connect(); await x.query(fs.readFileSync(`${E}/${k === 'pos' ? 'pos_umbra' : 'clientes'}.sql`, 'utf8').replace(/^\\.*$/gm, '').replace(/SELECT pg_catalog\.set_config\('search_path', '', false\);/, '').replace(/^CREATE SCHEMA public;$/m, '').replace(/^SET transaction_timeout.*$/m, '')); await x.end()
}
await raiz.end()
Object.assign(process.env, { NODE_ENV: 'test', PGHOST: '127.0.0.1', PGPORT: '5544', PGUSER: 'pos_user', PGPASSWORD: 'x', PGDATABASE: B.pos, CLIENTES_DATABASE: B.clientes, ADMIN_PIN: '111111', GERENTE_PIN: '222222', NOTIFY_TOKEN: 'x', N8N_BASE_URL: 'http://n8n.lab', N8N_INTERNAL_URL: 'http://n8n.lab', PORT: String(PUERTO + 1), CHATWOOT_BASE_URL: `http://127.0.0.1:${PUERTO + 2}`, CHATWOOT_API_TOKEN: 'falso', CHATWOOT_INBOX_ID: '14', CHAT_SEND_ALLOWLIST: '', OPENAI_API_KEY: 'falso', OPENAI_MODEL: 'x', OPENAI_BASE_URL: 'http://ia.lab/v1' })
let cli = null
// Google Calendar inventado: un evento por cita con el color que le pondría el sistema, la comida y una hora apartada.
const agendaDe = async (f) => {
  const { rows } = await cli.query("SELECT google_event_id AS id, inicio, fin, status_cita AS s, estado_recordatorio AS e, source FROM citas WHERE (inicio AT TIME ZONE 'America/Mexico_City')::date = $1::date AND status_cita NOT LIKE 'cancelada%'", [f])
  const color = (x) => x.s === 'inasistencia' ? '11' : x.e === 'confirmada_1hr_antes' ? '10' : x.e === 'confirmada_8hrs_antes' ? '5' : x.source.startsWith('waitlist') ? '9' : ''
  const ev = (id, titulo, h, h2, colorId) => ({ id, titulo, inicio: `${f}T${h}:00-06:00`, fin: `${f}T${h2}:00-06:00`, diaCompleto: false, colorId })
  const dow = new Real(`${f}T12:00:00Z`).getUTCDay()
  return { ok: true, colorBase: '#000000', eventos: [...rows.map((x) => ({ id: x.id, titulo: 'cita', inicio: x.inicio, fin: x.fin, diaCompleto: false, colorId: color(x) })), ...(dow && dow !== 6 ? [ev('comida', 'COMIDA', '14:20', '15:00', '3'), ev('aparte', '⛔ Bloqueado (no asiste)', '16:40', '17:00', '')] : [])] }
}
const salidas = []; const red = globalThis.fetch
globalThis.fetch = (u, i) => { if (String(u).startsWith('http://127.0.0.1')) return red(u, i); salidas.push([String(u), i?.body ? String(i.body).slice(0, 400) : '']); if (String(u).includes('pos-agenda')) return agendaDe(JSON.parse(i.body).fecha).then((x) => new Response(JSON.stringify(x), { status: 200 })); return Promise.resolve(new Response(JSON.stringify(String(u).includes('ia.lab') ? { choices: [{ message: { content: 'Con gusto. ¿Qué hora le acomoda?' } }] } : { ok: true, deleted: true, colored: true, eliminado: true, providerStatus: 'accepted' }), { status: 200 })) }

// ---- Chatwoot ----
const N = ['Hugo Ríos', 'Pablo Nava', 'Raúl Peña', 'Mario Luna', 'Diego Cruz', 'Óscar León', 'Marco Díaz', 'Emilio Rey', 'Andrés Vega', 'Luis Ramos', 'Jorge Lima', 'Iván Soto', 'Saúl Mora', 'Bruno Cano', 'Tomás Prado', 'Gael Ibarra', 'Rubén Salas', 'Darío Franco', 'Kevin Lara', 'Omar Gil', 'César Ochoa', 'Fabián Trejo', 'Néstor Zavala', 'José Guadalupe Hernández de la Torre']
const tel = (i) => '+521443000' + String(1000 + i * 37).padStart(4, '0')
const C = new Map(); let mid = 1000
const di = (i, tipo, texto, at, x = {}) => { const c = C.get(i); const m = { id: ++mid, content: texto, message_type: tipo === 'cliente' ? 0 : 1, status: x.status || 'read', created_at: Math.floor(at / 1000), private: false, content_attributes: tipo === 'bot' ? { umbra_bot: true } : {}, attachments: x.attachments, sender: tipo === 'cliente' ? { id: i, name: N[i], type: 'contact', phone_number: tel(i) } : tipo === 'bot' ? { id: 1, name: 'UMBRA Bot', type: 'agent_bot' } : { id: 3, name: 'Recepción', type: 'user' } }; c.m.push(m); c.last_activity_at = m.created_at; return m }
const T = (h) => mx(HOY, h).getTime()
N.forEach((_, i) => { C.set(i, { id: i + 1, k: i, inbox_id: 14, can_reply: true, status: 'open', m: [], meta: { channel: 'Channel::Whatsapp', sender: { id: i, name: N[i], phone_number: tel(i) } } }) })
N.forEach((_, i) => { if (i === 11) { di(i, 'bot', 'Buenas tardes, ¿qué necesita hacer?', T('15:41')); di(i, 'cliente', 'Necesito cambiar mi hora', T('15:43')); di(i, 'bot', 'Puede cambiarla desde el botón *Mis citas*.', T('15:43')); di(i, 'cliente', 'Quiero hablar con un asesor', T('15:45')) } else if (i === 9) { for (let k = 0; k < 24; k++) di(i, k % 2 ? 'cliente' : 'bot', k % 2 ? 'Gracias, ahí estaré' : 'Le recordamos su cita de mañana. ¿Confirma su asistencia?', T('09:00') - (24 - k) * 3600e3); di(i, 'cliente', '¿Tienen estacionamiento?', T('15:20')); di(i, 'equipo', 'Sí, en la parte de atrás.\nEs gratuito.', T('15:22')); di(i, 'cliente', 'Perfecto', T('15:23')) } else if (i === 20) { di(i, 'cliente', 'Buenas', T('10:00') - 3 * 864e5) } else { di(i, 'bot', 'Su cita quedó agendada.', T('12:00') - i * 23 * 60e3); if (i % 3 === 0) di(i, 'cliente', i % 2 ? 'Gracias' : '¿Me pueden atender antes? Salgo temprano del trabajo y me gustaría pasar', T('12:05') - i * 23 * 60e3) } })
const ver = ({ m, k, ...c }) => ({ ...c, last_non_activity_message: m.at(-1), messages: m.slice(-1) })
const cuerpo = async (q) => { const p = []; for await (const x of q) p.push(x); return Buffer.concat(p) }
http.createServer(async (q, a) => {
  const u = new URL(q.url, 'http://x'), p = u.pathname.replace('/api/v1/accounts/1', ''), da = (x, s = 200) => { a.writeHead(s, { 'content-type': 'application/json' }); a.end(JSON.stringify(x)) }; let r
  if (p === '/conversations') { const l = [...C.values()].filter((c) => c.m.length).sort((x, y) => y.last_activity_at - x.last_activity_at), n = Number(u.searchParams.get('page') || 1); return da({ data: { payload: l.slice((n - 1) * 25, n * 25).map(ver) } }) }
  if ((r = p.match(/^\/conversations\/(\d+)\/messages$/))) { const c = C.get(Number(r[1]) - 1); if (!c) return da({}, 404); if (q.method === 'POST') { const b = await cuerpo(q); const esJson = (q.headers['content-type'] || '').includes('json'); const m = di(c.k, 'equipo', esJson ? JSON.parse(b).content : (String(b).match(/name="content"\r\n\r\n([^\r]*)/)?.[1] || ''), Date.now(), { status: 'sent', ...(esJson ? {} : { attachments: [{ id: 1, file_type: 'image', data_url: `http://127.0.0.1:${PUERTO + 2}/foto.png` }] }) }); setTimeout(() => { m.status = 'delivered' }, 3000); return da(m) } const antes = Number(u.searchParams.get('before') || 0); return da({ payload: c.m.filter((x) => !antes || x.id < antes).slice(-20) }) }
  if ((r = p.match(/^\/conversations\/(\d+)$/))) { const c = C.get(Number(r[1]) - 1); return c ? da(ver(c)) : da({}, 404) }
  if (p === '/contacts/search') { const s = (u.searchParams.get('q') || '').replace(/\D/g, ''); return da({ payload: [...C.values()].filter((c) => tel(c.k).includes(s) && s).map((c) => ({ id: c.k, phone_number: tel(c.k), name: N[c.k] })) }) }
  if ((r = p.match(/^\/contacts\/(\d+)\/conversations$/))) { const c = C.get(Number(r[1])); return da({ payload: c?.m.length ? [ver(c)] : [] }) }
  if ((r = p.match(/^\/contacts\/(\d+)$/))) return da({ payload: { id: Number(r[1]), phone_number: tel(Number(r[1])), name: N[Number(r[1])] } })
  if (u.pathname === '/foto.png') { a.writeHead(200, { 'content-type': 'image/png' }); return a.end(fs.readFileSync(path.join(DIST, 'logos/Logo-transparente-letras-negras.png'))) }
  da({}, 404)
}).listen(PUERTO + 2, '127.0.0.1')

// ---- datos ----
cli = con(B.clientes); const caja = con(B.pos); await cli.connect(); await caja.connect(); await cli.query('SET session_replication_role=replica')
const azar = (() => { let s = 7; return () => (s = (s * 16807) % 2147483647) / 2147483647 })()
const PRE = (d) => ({ corte: d === '2026-12-12' || d === '2026-12-19' || d === '2026-12-24' ? 200 : d >= '2026-12-01' ? 180 : 150, barba: 80, rasurado: 30, bigote: 50, ceja: 40 })
for (let i = 0; i < N.length; i++) await cli.query("INSERT INTO usuarios_chatbot(telefono,id_chatwoot,nombre,nombre_perfil_whatsapp,estado,inasistencias,total_citas,fecha_creacion,ultima_visita) VALUES($1,$2,$3,$4,$5,$6,3,$7,$8)", [tel(i), i, N[i], N[i].split(' ')[0], i === 19 ? 'baneado' : 'activo', i === 19 ? 2 : i === 2 ? 1 : 0, mx('2026-06-1' + (i % 9), '12:00'), mx('2026-12-2' + (i % 9), '12:00')])
await cli.query("INSERT INTO ban_historial(cliente_telefono,accion,motivo,admin_user,created_at) VALUES($1,'ban','Dos inasistencias seguidas','sistema',$2)", [tel(19), mx('2026-12-11', '16:00')]).catch((e) => console.error(e.message))
const estado = {}; let id = 1000, nt = 0
const cita = async (i, d, h, st) => { const ini = mx(d, h); const r = await cli.query("INSERT INTO citas(id,cliente_telefono,inicio,fin,status_cita,source,google_event_id,estado_recordatorio) VALUES($1,$2,$3,$4,$5,'whatsapp',$6,'apagado') RETURNING id", [++id, tel(i), ini, new Real(ini.getTime() + 20 * 60e3), st, 'ev' + id]); return Number(r.rows[0].id) }
const ticket = async (d, h, items, x = {}) => { const p = PRE(d), sub = items.reduce((n, s) => n + p[s], 0) + (x.polvo || 0) * 200, tip = x.tip || 0; const t = { id: 't' + ++nt, date: d, timestamp: mx(d, h).toISOString(), items: items.map((s) => ({ serviceId: s, quantity: 1 })), participatingBarbers: items.length ? x.quien || ['Sebastián', 'David', 'Ángel'] : [], products: x.polvo ? [{ id: 'polvo', name: 'Polvo ($200 c/u)', amount: 200 * x.polvo, cost: 116.6, quantity: x.polvo }] : [], tip, subtotal: sub, total: sub + tip, registeredBy: 'gerente', registeredAt: mx(d, h).toISOString(), ...(x.cita ? { appointmentId: x.cita, appointmentStart: mx(d, h).toISOString(), clientName: N[x.i], clientPhone: tel(x.i) } : {}) }
  ;(estado[d] ||= { date: d, tickets: [], expenses: [], isClosed: d < HOY }).tickets.push(t); await caja.query("INSERT INTO pos_visits(ticket_id,appointment_id,visit_date,client_phone,client_name,ticket_data,registered_by,created_at) VALUES($1,$2,$3,$4,$5,$6,'gerente',$7)", [t.id, x.cita || null, d, x.cita ? tel(x.i) : null, x.cita ? N[x.i] : null, JSON.stringify(t), mx(d, h)]) }
const gasto = (d, h, c, m) => (estado[d] ||= { date: d, tickets: [], expenses: [], isClosed: d < HOY }).expenses.push({ id: 'g' + ++nt, date: d, timestamp: mx(d, h).toISOString(), description: c, amount: m })
const mas = (d, n) => new Real(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10)
const COMBO = [['corte'], ['corte'], ['corte', 'barba'], ['corte'], ['corte', 'ceja'], ['barba'], ['corte', 'rasurado'], ['corte', 'bigote']]
for (let k = 75; k > 0; k--) {
  const d = mas(HOY, -k), dow = new Real(d + 'T12:00:00Z').getUTCDay(); if (!dow || d === '2026-12-25' || k > 60 && k % 3) continue
  for (let m = 9 * 60; m < 17 * 60 + 40; m += 20) { if (azar() > .55) continue; const h = String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'), i = Math.floor(azar() * N.length); if (azar() < .05) { await cita(i, d, h, 'inasistencia'); continue } const c = await cita(i, d, h, 'finalizada'); await ticket(d, h, COMBO[Math.floor(azar() * COMBO.length)], { cita: c, i, polvo: azar() < .06 ? 1 : 0, tip: azar() < .1 ? 20 : 0, quien: azar() < .1 ? ['David', 'Ángel'] : undefined }) }
  if (azar() < .8) await ticket(d, '13:10', ['corte'])
  if (azar() < .6) gasto(d, '12:30', 'insumos', 80 + Math.floor(azar() * 9) * 10); if (azar() < .3) gasto(d, '11:20', 'Agua', 90); if (dow === 6) gasto(d, '18:10', 'Velador', 300); if (d.endsWith('-05')) gasto(d, '10:00', 'Renta', 6500)
}
estado['2026-12-23'].closingCash = 4000; estado['2026-12-23'].discrepancy = 0
const hoy = [[0, '11:00', ['corte']], [1, '11:20', ['corte', 'barba'], { polvo: 1, tip: 50 }], [2, '12:00', null, 'inasistencia'], [3, '12:40', ['corte', 'ceja']], [4, '13:20', ['corte']], [5, '14:00', null], [6, '15:00', null], [7, '15:20', null], [8, '15:40', null], [9, '16:00', null], [10, '16:20', null], [11, '17:00', null], [23, '17:20', null]]
for (const [i, h, s, x] of hoy) { const c = await cita(i, HOY, h, s ? 'finalizada' : x || 'pendiente'); if (s) await ticket(HOY, h, s, { cita: c, i, ...x }) }
await ticket(HOY, '13:00', ['corte']); gasto(HOY, '11:40', 'Agua', 90); gasto(HOY, '13:20', 'Insumos', 150.5)
await cita(9, '2027-01-02', '11:00', 'pendiente'); for (const [i, h] of [[3, '10:00'], [12, '10:20'], [14, '12:00']]) await cita(i, '2026-12-31', h, 'pendiente')
await cli.query("UPDATE usuarios_chatbot u SET ultima_visita=(SELECT max(inicio) FROM citas c WHERE c.cliente_telefono=u.telefono AND status_cita='finalizada')")
await caja.query('UPDATE pos_state SET data=$1::jsonb WHERE id=1', [JSON.stringify(estado)]); if (!(await caja.query('SELECT 1 FROM pos_state WHERE id=1')).rows.length) await caja.query('INSERT INTO pos_state(id,data) VALUES(1,$1::jsonb)', [JSON.stringify(estado)])
const oferta = (h, m, x = {}) => ({ time: h, slotKey: `2026-12-31T${h}`, notifiedAt: mx(HOY, m).toISOString(), deliveryStatus: 'accepted', ...x })
for (const [n, i] of [11, 1, 0, 3, 7, 12, 13, 14, 15, 2, 17, 18].entries()) await cli.query("INSERT INTO waitlist(cliente_telefono,requested_date,status,created_at,offered_times) VALUES($1,'2026-12-31',$2,$3,$4)", [tel(i), n < 5 ? 'notified' : 'waiting', mx(HOY, '09:' + (10 + n)), JSON.stringify(n < 5 ? [...(n === 2 ? [oferta('12:20', '10:30', { customerResponse: 'wait_other' })] : []), oferta('16:40', '15:46', n === 2 ? { customerResponse: 'wait_other' } : {})] : [])])
await cli.query("INSERT INTO waitlist(cliente_telefono,requested_date,status,created_at,offered_times) VALUES($1,'2026-12-31','fulfilled',$2,$3),($4,'2026-12-31','cancelled',$2,'[]'),($5,'2027-01-02','waiting',$2,'[]')", [tel(4), mx(HOY, '08:10'), JSON.stringify([oferta('12:40', '09:30', { customerResponse: 'booked' })]), tel(19), tel(8)])
await cli.query("INSERT INTO bot_revision_estado(id,revisado_hasta,ultima_corrida,ultimo_resultado) VALUES('principal',$1,$1,$2)", [mx(HOY, '15:30'), JSON.stringify({ conversaciones: 17, casosDetectados: 1, casosNuevos: 1 })]).catch((e) => console.error('rev', e.message))
for (const [n, t, g, e, r] of [[1, 'No mostró los horarios', 'alta', 'nuevo', 'Pidió cita para el jueves y el asistente no mostró horas.'], [2, 'Mensaje repetido', 'media', 'enviado_ia', 'El mismo aviso llegó dos veces.'], [3, 'Botón sin respuesta', 'baja', 'arreglado', 'Tocó «Mis citas» y no pasó nada.']]) await cli.query("INSERT INTO bot_fallos_casos(clave,conversacion_id,cliente_telefono,cliente_nombre,ocurrio_en,origen,tipo,gravedad,resumen,pidio_cliente,hizo_bot,causa_probable,arreglo_propuesto,cliente_pendiente,evidencia,estado,ia_estado) VALUES($1,$2,$3,$4,$5,'monitor',$6,$7,$8,'Una cita para el jueves','Repitió el menú','El día estaba en otro formato','Leer el día en palabras',$9,$10,$11,$12)", ['k' + n, n, tel(n), N[n], mx(HOY, `1${n}:24`), t, g, r, n === 1, JSON.stringify([{ id: 'a', hora: mx(HOY, '13:24').toISOString(), de: 'cliente', texto: 'Quiero cita el jueves' }, { id: 'b', hora: mx(HOY, '13:25').toISOString(), de: 'bot', texto: '¿Qué necesita hacer?' }]), e, e === 'enviado_ia' ? 'trabajando' : e === 'arreglado' ? 'desplegado' : null]).catch((x) => console.error('fallo', x.message))
await caja.query("INSERT INTO retardos_barberos(barber_id,attendance_date,arrival_time,late_minutes,deduction_amount,registered_by,registered_at) VALUES('Sebastián',$1,'11:12',12,20,'gerente',$2),('David','2026-12-17','11:20',20,40,'admin',$3)", [HOY, mx(HOY, '11:15'), mx('2026-12-17', '11:25')])
await caja.query("INSERT INTO no_show_appeals(cita_id,cita_inicio,cliente_telefono,provider_message_id,justificacion,created_at) SELECT $1,$2,$3,'w1','Sí fui a mi cita, me atendió David',$4", [id - 14, mx(HOY, '12:00'), tel(2), mx(HOY, '14:10')]).catch((e) => console.error('ap', e.message))
for (const t of ['citas', 'waitlist', 'bot_fallos_casos']) await cli.query(`SELECT setval(pg_get_serial_sequence('${t}','id'),(SELECT max(id) FROM ${t}))`).catch(() => {})
const copia = path.resolve(SERV, `_banco_${PUERTO}.js`); fs.writeFileSync(copia, fs.readFileSync(path.resolve(SERV, 'index.js'), 'utf8') + '\nexport { initDb, sweepDueNoShows }\n')
const app = await import(copia); await app.initDb(); for (const [h, e] of [['15:00', 'confirmada_1hr_antes'], ['15:20', 'confirmada_8hrs_antes'], ['15:40', 'notificado_1hr_antes'], ['16:00', 'notificado_1hr_antes'], ['17:20', 'notificado_8pm']]) await cli.query('UPDATE citas SET estado_recordatorio=$2 WHERE inicio=$1', [mx(HOY, h), e]); await caja.query('INSERT INTO pos_confirmaciones(cita_id,inicio,ocho_pm) VALUES($1,$2,now())', [(await cli.query('SELECT id FROM citas WHERE inicio=$1', [mx(HOY, '16:00')])).rows[0].id, mx(HOY, '16:00')]); app.app.listen(PUERTO + 1, '127.0.0.1')
const tipo = { html: 'text/html', js: 'text/javascript', css: 'text/css', webp: 'image/webp', png: 'image/png', jpg: 'image/jpeg', woff2: 'font/woff2' }
let rotas = null
http.createServer(async (q, a) => {
  const json = (x) => { a.setHeader('content-type', 'application/json'); a.end(JSON.stringify(x)) }, u = new URL(q.url, 'http://x')
  if (u.pathname === '/__salidas') return json(salidas); if (u.pathname === '/__hora') { base = mx(u.searchParams.get('d') || HOY, u.searchParams.get('h')).getTime() - (Real.now() - arranque); return json({ ok: 1 }) } if (u.pathname === '/__rompe') { rotas = u.searchParams.get('r') || null; return json({ rotas }) }
  if (u.pathname === '/__sql') { const c = u.searchParams.get('b') === 'pos' ? caja : cli; return json((await c.query(u.searchParams.get('q'))).rows) }
  if (u.pathname === '/__llega') { di(Number(u.searchParams.get('i')), 'cliente', u.searchParams.get('t'), Date.now()); return json({}) }
  if (u.pathname.startsWith('/api')) { if (rotas && new RegExp(rotas).test(u.pathname)) { a.statusCode = 503; return json({ error: 'El servidor no respondió. Intente de nuevo.' }) } const p = http.request(`http://127.0.0.1:${PUERTO + 1}${q.url}`, { method: q.method, headers: q.headers }, (r) => { a.writeHead(r.statusCode, r.headers); r.pipe(a) }); p.on('error', () => a.destroy()); q.pipe(p); return }
  let f = path.join(DIST, decodeURIComponent(u.pathname)); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = DIST + '/index.html'; a.setHeader('content-type', tipo[f.split('.').pop()] || 'application/octet-stream'); a.end(fs.readFileSync(f))
}).listen(PUERTO, '127.0.0.1', () => console.log('LISTO', PUERTO))
process.on('exit', () => fs.rmSync(copia, { force: true })); process.on('SIGTERM', () => process.exit(0))
