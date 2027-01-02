// Lo que hay en el Google Calendar un día (horas, color y título), para que Citas muestre huecos libres, horas bloqueadas
// y el mismo color que el calendario. Solo lee: el flujo de n8n «POS: agenda del día» no cambia nada.
import { agendaRange } from './gerente-policy.js'

const FECHA = /^\d{4}-\d{2}-\d{2}$/
/** Colores de Google Calendar que dicen si el cliente confirmó; al gerente no se le informa. */
const CONFIRMACION = new Set(['5', '10'])
const sinTelefonos = (x) => String(x || '').replace(/\+?\d[\d\s().-]{5,}\d/g, '').replace(/\s{2,}/g, ' ').trim()

export function createAgendaService({ url, token, clientesPool, fetch: pide = globalThis.fetch, ahora = () => Date.now(), logger = console }) {
  const cache = new Map()
  async function calendario(fecha) {
    const guardado = cache.get(fecha)
    if (guardado && ahora() - guardado.a < 20_000) return guardado.datos
    const r = await pide(url, {
      method: 'POST', signal: AbortSignal.timeout(9000),
      headers: { 'Content-Type': 'application/json', 'x-notify-token': token }, body: JSON.stringify({ fecha }),
    })
    const datos = await r.json().catch(() => null)
    if (!r.ok || !datos?.ok || !Array.isArray(datos.eventos)) throw new Error(`calendario ${r.status}`)
    cache.set(fecha, { a: ahora(), datos })
    if (cache.size > 60) cache.delete(cache.keys().next().value)
    return datos
  }
  return {
    async dia(rol, fecha) {
      if (!FECHA.test(String(fecha))) throw Object.assign(new Error('La fecha no es válida.'), { status: 400 })
      const gerente = rol === 'gerente'
      if (gerente) {
        const { desde, hasta } = agendaRange(ahora())
        if (fecha < desde || fecha > hasta) throw Object.assign(new Error('El gerente solo puede consultar citas de hoy y los próximos 7 días.'), { status: 403 })
      }
      let datos
      try { datos = await calendario(fecha) } catch (error) {
        logger.error('No se pudo leer el calendario:', error?.message || 'error')
        return { calendario: false, colorBase: '', eventos: [] }
      }
      const ids = datos.eventos.map((e) => e.id).filter(Boolean)
      const { rows } = ids.length
        ? await clientesPool.query("SELECT id::text AS id, google_event_id AS ev FROM citas WHERE google_event_id = ANY($1::text[]) AND status_cita NOT IN ('cancelada','cancelada_google')", [ids])
        : { rows: [] }
      const cita = new Map(rows.map((x) => [x.ev, Number(x.id)]))
      return {
        calendario: true,
        colorBase: /^#[0-9a-f]{6}$/i.test(datos.colorBase) ? datos.colorBase : '',
        eventos: datos.eventos.map((e) => {
          const citaId = cita.get(e.id) ?? null
          const colorId = gerente && CONFIRMACION.has(e.colorId) ? '' : e.colorId
          // El título de una cita lleva el nombre del cliente, que ya viene en la lista de citas.
          const titulo = citaId ? '' : gerente ? sinTelefonos(e.titulo) : e.titulo
          return { citaId, inicio: e.inicio, fin: e.fin, diaCompleto: e.diaCompleto, colorId, titulo }
        }),
      }
    },
  }
}

export function registerAgendaRoutes(router, agenda) {
  router.get('/agenda', async (req, res) => {
    try { res.json(await agenda.dia(req.adminRol, String(req.query.fecha || ''))) } catch (error) {
      if (!error.status) console.error('GET /api/admin/agenda error:', error.message)
      res.status(error.status || 500).json({ error: error.status ? error.message : 'No se pudo consultar la agenda' })
    }
  })
}
