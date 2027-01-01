// Movimientos de Caja. Cada gasto, cierre o reapertura es UNA operación sobre lo que hay guardado en ese momento.
// Antes cada aparato mandaba la caja completa y uno con datos viejos borraba lo que otro acababa de capturar.
import { createHash } from 'node:crypto'
import { calculateTicketAmounts, getMexicoClock } from './payroll.js'
import { equipoActual } from './equipo.js'
import { isPosStateResetEpochCurrent } from './pos-state.js'

export const CAJA_SCHEMA_SQL = `
  CREATE TABLE IF NOT EXISTS pos_movimientos_caja (
    id BIGSERIAL PRIMARY KEY,
    fecha DATE NOT NULL,
    accion TEXT NOT NULL,
    referencia TEXT,
    antes JSONB,
    despues JSONB,
    hecho_por TEXT NOT NULL,
    creado_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS idx_pos_movimientos_caja_referencia ON pos_movimientos_caja (referencia, accion);
`

const HORAS_REABIERTO = 12
const MONTO_MAXIMO = 1_000_000

export const centavos = (value) => Math.round((Number(value || 0) + Number.EPSILON) * 100) / 100

export function esFecha(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ''))) return false
  const parsed = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
}

const lista = (value) => (Array.isArray(value) ? value : [])
const registroVacio = (fecha) => ({ date: fecha, tickets: [], expenses: [], isClosed: false })

export const ventasDelDia = (record, fecha) => centavos(lista(record?.tickets).reduce((sum, ticket) => (
  sum + calculateTicketAmounts(lista(ticket?.items), lista(ticket?.products), Number(ticket?.tip || 0), fecha).total
), 0))

// Diferencia entre lo contado y lo vendido, siempre en centavos exactos.
export const descuadre = (closingCash, record, fecha) => centavos(centavos(closingCash) - ventasDelDia(record, fecha))

// Solo letras: el filtro que oculta teléfonos al gerente taparía una huella con muchos dígitos seguidos.
export function huella(value) {
  return createHash('sha256').update(JSON.stringify(value ?? null)).digest('hex').slice(0, 20)
    .replace(/\d/g, (digit) => 'ghijklmnop'[Number(digit)])
}

export function normalizarGasto(input, fecha) {
  const id = String(input?.id || '').trim()
  const description = String(input?.description || '').trim().slice(0, 300)
  const amount = typeof input?.amount === 'number' || typeof input?.amount === 'string' && input.amount.trim()
    ? Number(input.amount) : NaN
  if (!id || id.length > 100) return { error: 'El gasto no trae un identificador válido.' }
  if (!description) return { error: 'Escribe una descripción para identificar este gasto.' }
  if (!Number.isFinite(amount) || centavos(amount) <= 0 || amount > MONTO_MAXIMO) {
    return { error: 'Ingresa un monto válido, mayor a cero.' }
  }
  const timestamp = Number.isFinite(Date.parse(input?.timestamp)) ? new Date(input.timestamp).toISOString() : new Date().toISOString()
  return { gasto: { id, date: fecha, timestamp, description, amount: centavos(amount) } }
}

const buscarGasto = (state, id) => {
  for (const [fecha, record] of Object.entries(state || {})) {
    const gasto = lista(record?.expenses).find((item) => String(item?.id) === id)
    if (gasto) return { fecha, gasto }
  }
  return null
}

export function agregarGasto(state, fecha, input) {
  const { gasto, error } = normalizarGasto(input, fecha)
  if (error) return { status: 400, error }
  const existente = buscarGasto(state, gasto.id)
  if (existente) {
    // El mismo gasto mandado dos veces (doble toque o se perdió la respuesta) se guarda una sola vez.
    const igual = existente.fecha === fecha && centavos(existente.gasto.amount) === gasto.amount
      && existente.gasto.description === gasto.description
    return igual ? { gasto: existente.gasto } : { status: 409, error: 'Este gasto ya estaba guardado con otros datos. Revísalo en la lista.' }
  }
  const record = state[fecha] || registroVacio(fecha)
  return { record: { ...record, expenses: [...lista(record.expenses), gasto] }, gasto, antes: null, despues: gasto }
}

export function corregirGasto(state, fecha, id, input) {
  const anterior = lista(state[fecha]?.expenses).find((item) => String(item?.id) === id)
  if (!anterior) return { status: 404, error: 'Ese gasto ya no existe: se eliminó en otro dispositivo.' }
  const { gasto: nuevo, error } = normalizarGasto({ ...input, id, timestamp: anterior.timestamp || input?.timestamp }, fecha)
  if (error) return { status: 400, error }
  const gasto = { ...anterior, ...nuevo }
  if (JSON.stringify(gasto) === JSON.stringify(anterior)) return { gasto }
  const expenses = state[fecha].expenses.map((item) => (item === anterior ? gasto : item))
  return { record: { ...state[fecha], expenses }, gasto, antes: anterior, despues: gasto }
}

export function eliminarGasto(state, fecha, id) {
  const anterior = lista(state[fecha]?.expenses).find((item) => String(item?.id) === id)
  if (!anterior) return {}
  return { record: { ...state[fecha], expenses: state[fecha].expenses.filter((item) => item !== anterior) }, antes: anterior, despues: null }
}

const resumenCierre = (record) => (record
  ? { isClosed: Boolean(record.isClosed), closingCash: record.closingCash ?? null, discrepancy: record.discrepancy ?? null } : null)

export function cerrarDia(state, fecha, closingCash) {
  const vacio = closingCash === undefined || closingCash === null || closingCash === ''
  const contado = Number(closingCash)
  if (!vacio && (!Number.isFinite(contado) || contado < 0 || contado > MONTO_MAXIMO)) {
    return { status: 400, error: 'Ingresa un total contado válido, por ejemplo 1250.00.' }
  }
  const { reabiertoEn: _reabierto, ...previo } = state[fecha] || registroVacio(fecha)
  const total = vacio ? ventasDelDia(previo, fecha) : centavos(contado)
  const record = { ...previo, isClosed: true, closingCash: total, discrepancy: descuadre(total, previo, fecha) }
  return { record, antes: resumenCierre(state[fecha]), despues: resumenCierre(record) }
}

// La limpieza de ese día solo se reparte entre quienes se quedaron si alguien lo pide.
export function acomodarLimpieza(state, fecha, acomodar) {
  if (typeof acomodar !== 'boolean') return { status: 400, error: 'Indique si se acomoda la limpieza.' }
  const previo = state[fecha] || registroVacio(fecha)
  if (Boolean(previo.limpiezaAcomodada) === acomodar) return {}
  const { limpiezaAcomodada: _antes, ...resto } = previo
  const record = acomodar ? { ...resto, limpiezaAcomodada: true } : resto
  return { record, antes: { limpiezaAcomodada: !acomodar }, despues: { limpiezaAcomodada: acomodar } }
}

export function reabrirDia(state, fecha, ahora = Date.now()) {
  if (!state[fecha]) return { status: 404, error: 'No hay registros de ese día.' }
  if (!state[fecha].isClosed) return {}
  const { closingCash: _contado, discrepancy: _diferencia, ...resto } = state[fecha]
  const record = { ...resto, isClosed: false, reabiertoEn: new Date(ahora).toISOString() }
  return { record, antes: resumenCierre(state[fecha]), despues: resumenCierre(record) }
}

// Los días anteriores se cierran solos; uno reabierto para corregirlo queda abierto unas horas.
export function diasPorCerrar(state, hoy, ahora = Date.now()) {
  return Object.keys(state || {}).filter((fecha) => {
    const record = state[fecha]
    if (!esFecha(fecha) || fecha >= hoy || !record || record.isClosed) return false
    const reabierto = Date.parse(record.reabiertoEn || '')
    return !(Number.isFinite(reabierto) && ahora - reabierto < HORAS_REABIERTO * 3600_000)
  })
}

// Una pantalla que quedó abierta con la versión anterior todavía manda la caja completa. De ahí solo se rescata lo nuevo
// (gastos que no existían y el cierre del día); nunca se borra ni se pisa nada. `recargar` le pide traer lo actual.
export function rescatarEstadoViejo(state, incoming, { admin, eliminados = new Set(), hoy }) {
  const dias = {}
  const movimientos = []
  let recargar = false
  for (const [fecha, record] of Object.entries(incoming || {})) {
    if (!esFecha(fecha) || !record || typeof record !== 'object') continue
    let actual = state[fecha]
    if (admin) {
      const guardados = lista(actual?.expenses)
      const recibidos = lista(record.expenses)
      for (const item of recibidos) {
        const id = String(item?.id || '')
        const previo = guardados.find((gasto) => String(gasto.id) === id)
        if (previo) {
          if (centavos(previo.amount) !== centavos(item.amount) || previo.description !== item.description) recargar = true
          continue
        }
        recargar = true
        if (eliminados.has(id)) continue
        const alta = agregarGasto({ ...state, ...dias }, fecha, item)
        if (!alta.record) continue
        dias[fecha] = alta.record
        movimientos.push({ fecha, accion: 'gasto_alta', referencia: id, antes: null, despues: alta.despues })
      }
      if (guardados.some((gasto) => !recibidos.some((item) => String(item?.id) === String(gasto.id)))) recargar = true
    }
    actual = dias[fecha] || actual
    if (record.isClosed && fecha <= hoy && actual && !actual.isClosed && !actual.reabiertoEn) {
      const contado = Number.isFinite(record.closingCash) && record.closingCash >= 0
      const cierre = contado ? cerrarDia({ [fecha]: actual }, fecha, record.closingCash) : null
      dias[fecha] = cierre?.record || { ...actual, isClosed: true }
      movimientos.push({ fecha, accion: 'cierre', referencia: fecha, antes: resumenCierre(actual), despues: resumenCierre(dias[fecha]) })
    } else if (actual && Boolean(record.isClosed) !== Boolean(actual.isClosed)) recargar = true
  }
  return { dias, movimientos, recargar }
}

const RETARDOS_SQL = `SELECT id, barber_id, attendance_date::text AS attendance_date, to_char(arrival_time,'HH24:MI') AS arrival_time,
    late_minutes, deduction_amount::float8 AS deduction_amount, registered_by, registered_at, voided_at, voided_by, void_reason, edit_history
  FROM retardos_barberos ORDER BY attendance_date DESC, registered_at DESC, id DESC`
const verRetardo = (row) => ({
  id: Number(row.id), barberId: row.barber_id, attendanceDate: row.attendance_date, arrivalTime: row.arrival_time,
  lateMinutes: Number(row.late_minutes), deductionAmount: Number(row.deduction_amount), registeredBy: row.registered_by,
  registeredAt: row.registered_at, voidedAt: row.voided_at ? new Date(row.voided_at).toISOString() : null,
  voidedBy: row.voided_by, voidReason: row.void_reason, editHistory: lista(row.edit_history),
})

// prepararEstado(state, role): lo que ese rol puede ver (quita gastos y datos de contacto al gerente).
export function createCajaService({ pool, prepararEstado, leerEquipo = async () => equipoActual() }) {
  const anotar = (client, movimiento, rol) => client.query(
    `INSERT INTO pos_movimientos_caja (fecha, accion, referencia, antes, despues, hecho_por) VALUES ($1::date,$2,$3,$4::jsonb,$5::jsonb,$6)`,
    [movimiento.fecha, movimiento.accion, movimiento.referencia || null, JSON.stringify(movimiento.antes ?? null),
      JSON.stringify(movimiento.despues ?? null), rol],
  )
  const guardarDia = (client, fecha, record) => client.query(
    `UPDATE pos_state SET data=jsonb_set(COALESCE(data,'{}'::jsonb), ARRAY[$1::text], $2::jsonb, true), updated_at=now() WHERE id=1`,
    [fecha, JSON.stringify(record)],
  )
  const enTransaccion = async (tarea) => {
    const client = await pool.connect()
    try {
      await client.query('BEGIN')
      const { rows } = await client.query('SELECT data, reset_epoch FROM pos_state WHERE id=1 FOR UPDATE')
      const result = await tarea(client, rows[0]?.data || {}, Number(rows[0]?.reset_epoch ?? 0))
      await client.query('COMMIT')
      return result
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {})
      throw error
    } finally {
      client.release()
    }
  }
  const REINICIADA = { status: 409, code: 'STATE_RESET', error: 'Caja se reinició en otra sesión. Recarga para cargar los datos actuales.' }

  const cerrarPendientes = async (state) => {
    if (!diasPorCerrar(state, getMexicoClock().date).length) return state
    return enTransaccion(async (client, actual) => {
      const next = { ...actual }
      for (const fecha of diasPorCerrar(actual, getMexicoClock().date)) {
        const { reabiertoEn: _reabierto, ...record } = actual[fecha]
        next[fecha] = { ...record, isClosed: true }
        await guardarDia(client, fecha, next[fecha])
      }
      return next
    })
  }

  return {
    cerrarPendientes,

    async mover(rol, epoch, { fecha, accion, referencia }, cambio) {
      if (!esFecha(fecha)) return { status: 400, error: 'La fecha no es válida.' }
      if (fecha > getMexicoClock().date) return { status: 400, error: 'No se puede registrar en una fecha futura.' }
      return enTransaccion(async (client, state, epochActual) => {
        if (!isPosStateResetEpochCurrent(epoch, epochActual)) return REINICIADA
        if (accion === 'gasto_alta') {
          const borrado = await client.query(
            `SELECT 1 FROM pos_movimientos_caja WHERE referencia=$1 AND accion='gasto_baja' LIMIT 1`, [String(referencia || '')])
          if (borrado.rows.length) return { status: 409, error: 'Ese gasto se eliminó en otro dispositivo.' }
        }
        const result = cambio(state)
        if (result.error || !result.record) return result
        await guardarDia(client, fecha, result.record)
        await anotar(client, { fecha, accion, referencia, antes: result.antes, despues: result.despues }, rol)
        return result
      })
    },

    // Solo viajan los días que cambiaron desde la última vez que preguntó ese aparato.
    async cambios(rol, conocido = {}) {
      const leer = async () => (await pool.query(
        `SELECT data, reset_epoch, updated_at::text AS updated_at FROM pos_state WHERE id=1`)).rows[0]
      const retardos = (await pool.query(RETARDOS_SQL)).rows.map(verRetardo)
      const retardosHuella = huella(retardos)
      // El gerente ve quién trabaja, pero no su teléfono.
      const equipo = (await leerEquipo()).map(({ telefono, ...barbero }) => (rol === 'admin' ? { ...barbero, telefono } : barbero))
      const equipoHuella = huella(equipo)
      const hoy = getMexicoClock().date
      const rapido = (await pool.query(`SELECT reset_epoch, updated_at::text AS updated_at FROM pos_state WHERE id=1`)).rows[0]
      const version = (row) => huella([rol, hoy, String(row?.reset_epoch), row?.updated_at, retardosHuella, equipoHuella])
      if (conocido.version && conocido.version === version(rapido)) return { sinCambios: true, version: conocido.version, hoy }
      let row = await leer()
      if (diasPorCerrar(row?.data || {}, hoy).length) {
        await cerrarPendientes(row.data)
        row = await leer()
      }
      const state = await prepararEstado(row?.data || {}, rol)
      const antes = conocido.dias && typeof conocido.dias === 'object' ? conocido.dias : {}
      const dias = {}
      const huellas = {}
      for (const [fecha, record] of Object.entries(state)) {
        const marca = huella(record)
        if (antes[fecha] === marca) continue
        dias[fecha] = record
        huellas[fecha] = marca
      }
      return {
        epoch: Number(row?.reset_epoch ?? 0), version: version(row), hoy, dias, huellas,
        borrados: Object.keys(antes).filter((fecha) => !state[fecha]),
        retardosHuella, ...(conocido.retardos === retardosHuella ? {} : { retardos }),
        equipoHuella, ...(conocido.equipo === equipoHuella ? {} : { equipo }),
      }
    },

    async rescatar(rol, epoch, incoming) {
      return enTransaccion(async (client, state, epochActual) => {
        if (!isPosStateResetEpochCurrent(epoch, epochActual)) return REINICIADA
        const borrados = await client.query(`SELECT referencia FROM pos_movimientos_caja WHERE accion='gasto_baja'`)
        const { dias, movimientos, recargar } = rescatarEstadoViejo(state, incoming, {
          admin: rol === 'admin', eliminados: new Set(borrados.rows.map((row) => row.referencia)), hoy: getMexicoClock().date,
        })
        for (const [fecha, record] of Object.entries(dias)) await guardarDia(client, fecha, record)
        for (const movimiento of movimientos) await anotar(client, movimiento, rol)
        // La versión anterior recarga la página con este código y así toma la pantalla nueva con los datos al día.
        return recargar ? { ...REINICIADA, error: 'Se guardó lo nuevo. Recargando para mostrar la caja al día.' } : { epoch: epochActual }
      })
    },
  }
}

export function registerCajaRoutes(router, caja) {
  const responder = (nombre, tarea) => async (req, res) => {
    try {
      const result = await tarea(req)
      if (result.error) return res.status(result.status || 400).json({ error: result.error, ...(result.code ? { code: result.code } : {}) })
      return res.json({ ok: true, ...(result.gasto ? { gasto: result.gasto } : {}), ...(result.record ? { cambio: true } : {}) })
    } catch (error) {
      console.error(`${nombre} error:`, error.message)
      return res.status(500).json({ error: 'No se pudo guardar en Caja. Inténtalo de nuevo.' })
    }
  }
  const epoch = (req) => req.headers['x-pos-reset-epoch']
  const soloAdmin = (tarea) => (req) => (req.adminRol === 'admin' ? tarea(req)
    : { status: 403, error: 'Solo administración puede registrar gastos.' })
  const fecha = (req) => String(req.body?.fecha || '')

  router.post('/caja/cambios', async (req, res) => {
    try {
      return res.json(await caja.cambios(req.adminRol, req.body || {}))
    } catch (error) {
      console.error('POST /caja/cambios error:', error.message)
      return res.status(500).json({ error: 'No se pudo leer la caja.' })
    }
  })
  router.post('/caja/gastos', responder('POST /caja/gastos', soloAdmin((req) => caja.mover(
    req.adminRol, epoch(req), { fecha: fecha(req), accion: 'gasto_alta', referencia: String(req.body?.gasto?.id || '') },
    (state) => agregarGasto(state, fecha(req), req.body?.gasto)))))
  router.put('/caja/gastos/:gastoId', responder('PUT /caja/gastos', soloAdmin((req) => caja.mover(
    req.adminRol, epoch(req), { fecha: fecha(req), accion: 'gasto_cambio', referencia: req.params.gastoId },
    (state) => corregirGasto(state, fecha(req), req.params.gastoId, req.body?.gasto)))))
  router.delete('/caja/gastos/:gastoId', responder('DELETE /caja/gastos', soloAdmin((req) => caja.mover(
    req.adminRol, epoch(req), { fecha: fecha(req), accion: 'gasto_baja', referencia: req.params.gastoId },
    (state) => eliminarGasto(state, fecha(req), req.params.gastoId)))))
  router.post('/caja/cierre', responder('POST /caja/cierre', (req) => caja.mover(
    req.adminRol, epoch(req), { fecha: fecha(req), accion: 'cierre', referencia: fecha(req) },
    (state) => cerrarDia(state, fecha(req), req.body?.closingCash))))
  router.post('/caja/limpieza', responder('POST /caja/limpieza', (req) => caja.mover(
    req.adminRol, epoch(req), { fecha: fecha(req), accion: 'limpieza', referencia: fecha(req) },
    (state) => acomodarLimpieza(state, fecha(req), req.body?.acomodar))))
  router.post('/caja/reabrir', responder('POST /caja/reabrir', (req) => caja.mover(
    req.adminRol, epoch(req), { fecha: fecha(req), accion: 'reapertura', referencia: fecha(req) },
    (state) => reabrirDia(state, fecha(req)))))
}
