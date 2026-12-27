// Servidor real del POS + PostgreSQL con la estructura real (local). Reloj controlado; WhatsApp y calendario no salen a ningún lado.
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
const Real = Date
export const reloj = { t: Real.parse('2027-01-12T12:00:00-06:00') }
class Reloj extends Real { constructor(...a) { if (a.length) super(...a); else super(reloj.t) } static now() { return reloj.t } }
globalThis.Date = Reloj
export const ve = (iso) => { reloj.t = Real.parse(iso + ':00-06:00') }
export const mx = (d, h) => Real.parse(`${d}T${h}:00-06:00`)
export async function abre({ servidor, esquemas, puertoPg = 5544 }) {
  const req = createRequire(path.resolve(servidor, 'index.js')), pg = req('pg'), suf = '_din' + process.pid
  const con = (d) => new pg.Client({ host: '127.0.0.1', port: puertoPg, user: 'postgres', database: d })
  const raiz = con('postgres'); await raiz.connect()
  await raiz.query("DO $$BEGIN IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='pos_user') THEN CREATE ROLE pos_user LOGIN; END IF; END$$")
  const B = { clientes: 'clientes' + suf, pos: 'pos' + suf }
  for (const [k, b] of Object.entries(B)) {
    await raiz.query('CREATE DATABASE ' + b); await raiz.query(`ALTER DATABASE ${b} SET timezone='America/Mexico_City'`); await raiz.query(`ALTER DATABASE ${b} SET synchronous_commit=off`)
    const x = con(b); await x.connect(); await x.query(fs.readFileSync(`${esquemas}/${k === 'pos' ? 'pos_umbra' : 'clientes'}.sql`, 'utf8').replace(/^\\.*$/gm, '').replace(/SELECT pg_catalog\.set_config\('search_path', '', false\);/, '').replace(/^CREATE SCHEMA public;$/m, '').replace(/^SET transaction_timeout.*$/m, '')); await x.end()
  }
  await raiz.query(`ALTER DATABASE ${B.pos} OWNER TO pos_user`); await raiz.end()
  const puerto = 41000 + process.pid % 9000
  Object.assign(process.env, { NODE_ENV: 'test', PGHOST: '127.0.0.1', PGPORT: String(puertoPg), PGUSER: 'pos_user', PGPASSWORD: 'x', PGDATABASE: B.pos, CLIENTES_DATABASE: B.clientes, ADMIN_PIN: '111111', GERENTE_PIN: '222222', NOTIFY_TOKEN: 'x', N8N_BASE_URL: 'http://n8n.lab', N8N_INTERNAL_URL: 'http://n8n.lab', CHATWOOT_API_TOKEN: '', PORT: String(puerto) })
  const red = globalThis.fetch
  globalThis.fetch = (u, i) => (String(u).startsWith('http://127.0.0.1') ? red(u, i) : Promise.resolve(new Response(JSON.stringify({ ok: true, deleted: true, colored: true }), { status: 200 })))
  const copia = path.resolve(servidor, 'banco_dinero_' + process.pid + '.js'); fs.writeFileSync(copia, fs.readFileSync(path.resolve(servidor, 'index.js'), 'utf8') + '\nexport { initDb, sweepDueNoShows }\n')
  const log = []; const dice = console.log; for (const k of ['log', 'error', 'warn']) console[k] = (...a) => log.push([k, a.map(String).join(' ')])
  const app = await import(copia); await app.initDb(); const srv = app.app.listen(puerto, '127.0.0.1'); await new Promise((r) => srv.once('listening', r))
  const base = 'http://127.0.0.1:' + puerto, adm = con(B.clientes), caja = con(B.pos); await adm.connect(); await caja.connect()
  const pide = async (rol, metodo, ruta, cuerpo, epoch = 0) => { const r = await red(base + ruta, { method: metodo, headers: { 'content-type': 'application/json', 'x-umbra-pin': rol === 'gerente' ? '222222' : '111111', 'x-pos-reset-epoch': String(epoch) }, body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo) }); return { estado: r.status, epoch: Number(r.headers.get('x-pos-reset-epoch') || 0), cuerpo: await r.json().catch(() => ({})) } }
  const tablas = (await caja.query("SELECT 1 FROM information_schema.tables WHERE table_name='pos_movimientos_caja'")).rows.length ? ',pos_movimientos_caja' : ''
  return { dice, log, base, pide, caja, adm, nuevo: Boolean(tablas), modulo: app,
    async limpia(state = {}) { await adm.query('TRUNCATE citas,waitlist,usuarios_chatbot,admin_audit,ban_historial RESTART IDENTITY CASCADE'); await caja.query(`TRUNCATE pos_visits,retardos_barberos,auto_inasistencia_notificaciones,no_show_appeals,no_show_appeal_initiations${tablas} RESTART IDENTITY CASCADE`); await caja.query("UPDATE pos_state SET data=$1::jsonb,reset_epoch=0,updated_at=clock_timestamp() WHERE id=1", [JSON.stringify(state)]); log.length = 0 },
    estado: async () => (await caja.query('SELECT data FROM pos_state WHERE id=1')).rows[0].data,
    retardos: async () => (await caja.query("SELECT barber_id AS \"barberId\",attendance_date::text AS \"attendanceDate\",deduction_amount::float8 AS \"deductionAmount\",voided_at AS \"voidedAt\" FROM retardos_barberos")).rows,
    async cierra() { srv.close(); srv.closeAllConnections?.(); fs.rmSync(copia, { force: true }); await app.pool.end().catch(() => {}); await app.clientesPool.end().catch(() => {}); await adm.end(); await caja.end(); const r = con('postgres'); await r.connect(); for (const b of Object.values(B)) await r.query(`DROP DATABASE IF EXISTS ${b} WITH (FORCE)`); await r.end() } }
}
