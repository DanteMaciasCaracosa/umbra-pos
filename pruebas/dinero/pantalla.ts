// Pantalla real en un navegador contra el servidor real. Uso: npx tsx pruebas/dinero/pantalla.ts <servidor> <esquemas> <dist>
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { abre, ve } from './banco.mjs'
import { periodo, semana, mes } from './contador.mjs'
const [, , SERV, ESQ, DIST] = process.argv, PUERTO = 23990
const m: any = await abre({ servidor: SERV, esquemas: ESQ }); await m.limpia(); ve('2027-01-12T12:00')
const tipo: any = { html: 'text/html', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml' }
const srv = http.createServer(async (q, a) => {
  if (q.url === '/__contador') { const R = await m.estado(), r = await m.retardos(), f = '2027-01-12'; a.end(JSON.stringify({ hora: Date.now(), dia: periodo(R, r, f, f), semana: periodo(R, r, ...semana(f) as [string, string]), mes: periodo(R, r, ...mes(f) as [string, string]), estado: R[f] || null })); return }
  if (q.url!.startsWith('/api')) { const p = http.request(m.base + q.url, { method: q.method, headers: q.headers }, (r) => { a.writeHead(r.statusCode!, r.headers); r.pipe(a) }); p.on('error', () => a.destroy()); q.pipe(p); return }
  let f = path.join(DIST, q.url!.split('?')[0]); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = DIST + '/index.html'; a.setHeader('content-type', tipo[f.split('.').pop()!] || 'application/octet-stream'); a.end(fs.readFileSync(f))
}).listen(PUERTO)
const codigo = await new Promise((ok) => spawn('python3', [path.join(import.meta.dirname, 'pantalla.py'), String(PUERTO)], { stdio: 'inherit' }).on('close', ok))
srv.close(); srv.closeAllConnections(); await m.cierra(); process.exit(Number(codigo))
