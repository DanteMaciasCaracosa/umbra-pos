// Cómo se comporta un celular con el POS abierto. `Nuevo` usa el código real de la pantalla; `Viejo` imita la versión que había antes.
import { CajaSync, ErrorCaja } from '../../src/utils/cajaSync.ts'
import { calculateFinancialSummary, calculateTicketTotals, calculateDailyEarnings } from '../../src/utils/calculations.ts'
const copia = (x: any) => JSON.parse(JSON.stringify(x))
export type Red = { antes?: () => boolean; despues?: () => boolean }
class Base {
  red: Red = {}
  constructor(public m: any, public rol = 'admin') {}
  async pide(metodo: string, ruta: string, cuerpo?: any, epoch = 0) {
    if (this.red.antes?.()) throw new ErrorCaja('sin conexión')
    const r = await this.m.pide(this.rol, metodo, ruta, cuerpo, epoch)
    if (this.red.despues?.()) throw new ErrorCaja('se perdió la respuesta')
    return r
  }
  async si(p: Promise<any>) { const r = await p; if (r.estado >= 400) throw new ErrorCaja(r.cuerpo.error, r.estado, r.cuerpo.code); return r.cuerpo }
}
export class Nuevo extends Base {
  caja = new CajaSync((ruta, metodo, cuerpo, epoch) => this.si(this.pide(metodo, '/api/admin' + ruta, cuerpo, epoch)))
  get records() { return this.caja.estado.records as any }
  get retardos() { return this.caja.estado.retardos as any }
  entra() { return this.caja.refrescar() }
  refresca() { return this.caja.refrescar() }
  ticket(f: string, t: any, dia = false) { return this.caja.guardar(() => this.si(this.pide('POST', '/api/admin/visitas', { date: f, ticket: t, applyBarberSelectionToDay: dia }))) }
  edita(_f: string, t: any) { return this.caja.guardar(() => this.si(this.pide('PUT', '/api/admin/visitas/' + t.id, { ticket: t }))) }
  borra(_f: string, id: string, conf = false) { return this.caja.guardar(() => this.si(this.pide('DELETE', '/api/admin/visitas/' + id, { confirmAfterTwoHours: conf }))) }
  gasto(f: string, g: any) { return this.caja.agregarGasto(f, g) }
  editaGasto(f: string, g: any) { return this.caja.corregirGasto(f, g.id, g) }
  borraGasto(f: string, id: string) { return this.caja.eliminarGasto(f, id) }
  cierra(f: string, x: number | null) { return this.caja.cerrarDia(f, x) }
  reabre(f: string) { return this.caja.reabrirDia(f) }
  retardo(b: string, h: string) { return this.caja.guardar(() => this.si(this.pide('POST', '/api/admin/retardos', { barberId: b, arrivalTime: h, confirmed: true }))) }
  resumen(f: string) { return calculateFinancialSummary(this.records[f] ? [{ date: f, record: this.records[f] }] : [{ date: f, record: { date: f, tickets: [], expenses: [], isClosed: false } }], (this.retardos || []).filter((r: any) => r.attendanceDate === f)) }
}
export class Viejo extends Base {
  records: any = {}; retardos: any[] = []; epoch = 0
  async entra() {
    const r = await this.pide('GET', '/api/state'); this.records = r.cuerpo; this.epoch = r.epoch
    const hoy = new Date(Date.now() - 216e5).toISOString().slice(0, 10)
    for (const [f, x] of Object.entries<any>(this.records)) if (f < hoy && !x.isClosed) x.isClosed = true
    this.retardos = (await this.si(this.pide('GET', '/api/admin/retardos'))).data; await this.sube()
  }
  refresca() { return this.entra() }
  async sube(v = 0): Promise<void> {
    let r; try { r = await this.pide('PUT', '/api/state', this.records, this.epoch) } catch { if (v < 2) return this.sube(v + 1); throw new ErrorCaja('sin conexión') }
    if (r.estado === 409 && r.cuerpo.code === 'STATE_RESET') { if (v < 3) { const g = await this.pide('GET', '/api/state'); this.records = g.cuerpo; this.epoch = g.epoch; return this.sube(v + 1) } }
    if (r.estado === 409 && /Deshaz la visita/.test(r.cuerpo.error) && v < 3) {
      const s = (await this.pide('GET', '/api/state')).cuerpo; let n = 0
      for (const [f, x] of Object.entries<any>(s)) for (const t of x.tickets) if (t.registeredBy && !Object.values<any>(this.records).some((d) => d.tickets.some((y: any) => y.id === t.id))) { (this.records[f] ||= { date: f, tickets: [], expenses: [], isClosed: false }).tickets.push(t); n++ }
      if (n) return this.sube(v + 1)
    }
  }
  d(f: string) { return this.records[f] ||= { date: f, tickets: [], expenses: [], isClosed: false } }
  desc(f: string) { const d = this.d(f); if (d.isClosed && d.closingCash !== undefined) d.discrepancy = Math.round((d.closingCash - this.ventas(f)) * 100) / 100 }
  ventas(f: string) { return this.d(f).tickets.reduce((s: number, t: any) => s + calculateTicketTotals(t.items, t.products, t.tip, f).total, 0) }
  async ticket(f: string, t: any, dia = false) { const r = await this.si(this.pide('POST', '/api/admin/visitas', { date: f, ticket: t, applyBarberSelectionToDay: dia })); this.d(f).tickets.push(r.ticket); this.desc(f); await this.sube(); return r }
  async edita(f: string, t: any) { const r = await this.si(this.pide('PUT', '/api/admin/visitas/' + t.id, { ticket: t })); this.d(f).tickets = this.d(f).tickets.map((x: any) => (x.id === t.id ? r.ticket : x)); this.desc(f); await this.sube(); return r }
  async borra(f: string, id: string, conf = false) { const r = await this.si(this.pide('DELETE', '/api/admin/visitas/' + id, { confirmAfterTwoHours: conf })); this.d(f).tickets = this.d(f).tickets.filter((x: any) => x.id !== id); this.desc(f); await this.sube(); return r }
  async gasto(f: string, g: any) { this.d(f).expenses.push({ ...g, date: f }); await this.sube() }
  async editaGasto(f: string, g: any) { this.d(f).expenses = this.d(f).expenses.map((x: any) => (x.id === g.id ? { ...x, ...g, date: f } : x)); await this.sube() }
  async borraGasto(f: string, id: string) { this.d(f).expenses = this.d(f).expenses.filter((x: any) => x.id !== id); await this.sube() }
  async cierra(f: string, x: number | null) { const d = this.d(f); d.isClosed = true; d.closingCash = x ?? Math.round(this.ventas(f) * 100) / 100; this.desc(f); await this.sube() }
  async reabre(f: string) { const d = this.d(f); d.isClosed = false; delete d.closingCash; delete d.discrepancy; await this.sube() }
  async retardo(b: string, h: string) { const r = await this.si(this.pide('POST', '/api/admin/retardos', { barberId: b, arrivalTime: h, confirmed: true })); this.retardos.push(r.retardo) }
  resumen(f: string) { return calculateFinancialSummary([{ date: f, record: this.d(f) }], this.retardos.filter((r) => r.attendanceDate === f)) }
}
export { calculateFinancialSummary, calculateDailyEarnings, copia, ErrorCaja }
