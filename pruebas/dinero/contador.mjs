// Contador independiente: calcula el dinero desde las reglas del negocio, en centavos enteros. No usa nada del código del POS.
export const PRECIO = (s, f) => {
  if (s === 'corte') return { '2026-12-12': 200, '2026-12-19': 200, '2026-12-24': 200, '2026-12-31': 200 }[f] || (f < '2026-08-10' ? 130 : f < '2026-12-01' ? 150 : 180)
  return { barba: [70, 80], rasurado: [30, 30], bigote: [40, 50], ceja: [30, 40] }[s][f < '2026-08-10' ? 0 : 1]
}
export const PLANTILLA = (f) => (f < '2026-10-05' ? ['Sebastián', 'José', 'David'] : ['Sebastián', 'David', 'Ángel'])
// Parte de los servicios que se queda UMBRA, en %
const RETIENE = (b, f) => (f < '2026-10-05' ? { Sebastián: 20, José: 40, David: 40 }[b] : b === 'Sebastián' && f < '2026-12-01' ? 20 : 40)
const c = (pesos) => { const [e, d = ''] = Number(pesos || 0).toFixed(2).split('.'); return Number(e) * 100 + (e.startsWith('-') ? -1 : 1) * Number(d) }
const reparte = (total, quienes) => { const r = {}; let queda = total, n = quienes.length; quienes.forEach((q, i) => { const x = Math.ceil(queda / (n - i)); r[q] = x; queda -= x }); return r }
export function dia(record, f, retardos = []) {
  const P = PLANTILLA(f), b = Object.fromEntries(P.map((x) => [x, { servicios: 0, propinas: 0, retardo: 0 }]))
  const T = { servicios: 0, productos: 0, propinas: 0, gastos: 0, retardos: 0, tickets: 0 }
  for (const t of record?.tickets || []) {
    const s = (t.items || []).reduce((n, i) => n + PRECIO(i.serviceId, f) * 100 * i.quantity, 0), p = (t.products || []).reduce((n, x) => n + c(x.amount), 0), tip = c(t.tip)
    T.servicios += s; T.productos += p; T.propinas += tip; T.tickets++
    const q = (t.participatingBarbers || []).filter((x) => P.includes(x)), quienes = q.length ? P.filter((x) => q.includes(x)) : P
    for (const [k, v] of Object.entries(reparte(s, quienes))) b[k].servicios += v
    if ((t.items || []).length) for (const [k, v] of Object.entries(reparte(tip, quienes))) b[k].propinas += v
  }
  for (const e of record?.expenses || []) T.gastos += c(e.amount)
  for (const r of retardos) if (!r.voidedAt && r.attendanceDate === f) { b[r.barberId].retardo += c(r.deductionAmount); T.retardos += c(r.deductionAmount) }
  T.total = T.servicios + T.productos + T.propinas; T.barberos = {}; T.pago = 0
  for (const x of P) { const y = b[x], ret = Math.round(y.servicios * RETIENE(x, f) / 100); T.barberos[x] = { bruto: y.servicios + y.propinas, retencion: ret, retardo: y.retardo, umbra: ret + y.retardo, neto: y.servicios - ret + y.propinas - y.retardo }; T.pago += T.barberos[x].neto }
  T.umbra = T.total - T.pago; T.utilidad = T.umbra - T.gastos; return T
}
export function periodo(records, retardos, desde, hasta) {
  const S = { servicios: 0, productos: 0, propinas: 0, gastos: 0, retardos: 0, tickets: 0, total: 0, pago: 0, umbra: 0, utilidad: 0, barberos: {} }
  for (const f of new Set([...Object.keys(records), ...retardos.filter((r) => !r.voidedAt).map((r) => r.attendanceDate)])) {
    if (f < desde || f > hasta) continue
    const d = dia(records[f], f, retardos)
    for (const k of Object.keys(S)) if (k !== 'barberos') S[k] += d[k]
    for (const [b, v] of Object.entries(d.barberos)) { const x = S.barberos[b] ||= { bruto: 0, retencion: 0, retardo: 0, umbra: 0, neto: 0 }; for (const k of Object.keys(x)) x[k] += v[k] }
  }
  return S
}
export const semana = (f) => { const d = new Date(f + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() - (d.getUTCDay() + 6) % 7); const a = d.toISOString().slice(0, 10); d.setUTCDate(d.getUTCDate() + 6); return [a, d.toISOString().slice(0, 10)] }
export const mes = (f) => { const [y, m] = f.split('-').map(Number); return [f.slice(0, 8) + '01', new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10)] }
// Compara un resumen del POS (servidor o pantalla) con el contador. Regresa la primera diferencia.
export function difiere(S, r, donde = '') {
  const M = { serviceRevenue: 'servicios', productRevenue: 'productos', tips: 'propinas', totalIncome: 'total', expenses: 'gastos', lateDeductions: 'retardos', barberPayout: 'pago', managerGrossUtility: 'umbra', ownerUtility: 'utilidad' }
  for (const [k, v] of Object.entries(M)) if (r[k] !== S[v] / 100) return `${donde} ${v}: el POS dice ${r[k]} y son ${S[v] / 100}`
  if (r.ticketCount !== S.tickets) return `${donde} tickets: ${r.ticketCount} ≠ ${S.tickets}`
  const prom = S.tickets ? Math.round(S.total / S.tickets) / 100 : 0; if (Math.abs(r.averageTicket - prom) > 0.0001) return `${donde} promedio ${r.averageTicket} ≠ ${prom}`
  // un día sin nada puede listar o no a los barberos, pero siempre en ceros
  const cero = { bruto: 0, retencion: 0, retardo: 0, umbra: 0, neto: 0 }, nada = { grossEarnings: 0, deductions: 0, lateDeductions: 0, umbraGenerated: 0, netEarnings: 0 }
  for (const b of new Set([...Object.keys(S.barberos), ...Object.keys(r.barbers)])) for (const [k, x] of Object.entries({ grossEarnings: 'bruto', deductions: 'retencion', lateDeductions: 'retardo', umbraGenerated: 'umbra', netEarnings: 'neto' })) { const hay = (r.barbers[b] || nada)[k], son = (S.barberos[b] || cero)[x] / 100; if (hay !== son) return `${donde} ${b} ${x}: el POS dice ${hay} y son ${son}` }
  return null
}
