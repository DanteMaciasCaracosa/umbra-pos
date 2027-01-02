// Inventario de insumos y productos, y reporte de fallas en herramientas.
// Las existencias no se guardan como un número que se va pisando: salen de sus movimientos (conteo, compra y consumo).
// El polvo en venta además resta lo vendido en los tickets desde el último conteo: borrar o corregir una venta
// devuelve o descuenta solo, y vender nunca se bloquea.
import { getMexicoClock } from './payroll.js'
import { mexicoDateKey } from './gerente-policy.js'

export const INVENTARIO_SCHEMA_SQL = `
  CREATE TABLE IF NOT EXISTS pos_inventario_movimientos (
    id BIGSERIAL PRIMARY KEY,
    item TEXT NOT NULL,
    destino TEXT NOT NULL CHECK (destino IN ('uso','venta')),
    tipo TEXT NOT NULL CHECK (tipo IN ('conteo','entrada','consumo')),
    cantidad INTEGER NOT NULL CHECK (cantidad >= 0),
    hecho_por TEXT NOT NULL,
    creado_at TIMESTAMPTZ NOT NULL,
    anulado_at TIMESTAMPTZ,
    anulado_por TEXT,
    clave TEXT NOT NULL UNIQUE
  );
  CREATE TABLE IF NOT EXISTS pos_fallas (
    id BIGSERIAL PRIMARY KEY,
    herramienta TEXT NOT NULL,
    medida TEXT,
    otra TEXT,
    descripcion TEXT NOT NULL,
    hecho_por TEXT NOT NULL,
    creado_at TIMESTAMPTZ NOT NULL,
    resuelta_at TIMESTAMPTZ,
    clave TEXT NOT NULL UNIQUE
  );
`

const USO = ['uso']
const articulo = (id, nombre, grupo, destinos = USO) => Object.freeze({ id, nombre, grupo, destinos })
export const ARTICULOS = Object.freeze([
  articulo('cool_care', 'Desinfectante Cool Care', 'trabajo'),
  articulo('after_shave', 'After shave', 'trabajo'),
  articulo('navajas', 'Paquete de navajas', 'trabajo'),
  articulo('rollos_collar', 'Paquete de rollos de collar', 'trabajo'),
  // Un solo producto con dos apartados: el de la barbería y el que se vende.
  articulo('polvo', 'Polvo', 'trabajo', ['uso', 'venta']),
  articulo('gel', 'Gel de afeitar', 'trabajo'),
  articulo('papel_higienico', 'Paquete de rollos de papel higiénico', 'limpieza'),
  articulo('jabon_manos', 'Jabón para manos', 'limpieza'),
  articulo('limpiador_pisos', 'Limpiador para pisos', 'limpieza'),
  articulo('cloro', 'Cloro', 'limpieza'),
  articulo('jabon_polvo', 'Jabón en polvo', 'limpieza'),
])

export const HERRAMIENTAS = Object.freeze(['clipper', 'trimmer', 'shaver', 'tijeras', 'porta_navajas', 'peinetas', 'cepillos', 'atomizador', 'secadora', 'otra'])
export const MEDIDAS_PEINETA = Object.freeze(['0.5', '1', '1.5', '2', '3', '4'])

const MAXIMO = 999
const MOVIMIENTOS_A_LA_VISTA = 40

const lista = (value) => (Array.isArray(value) ? value : [])
const articuloDe = (id) => ARTICULOS.find((x) => x.id === id)
const claveValida = (value) => /^[A-Za-z0-9_-]{8,80}$/.test(String(value || ''))
const NO_VALE = (error, status = 400) => ({ status, error })

/** Polvos vendidos en tickets posteriores a un momento. */
export function polvosVendidos(state, desde) {
  const inicio = Date.parse(desde)
  let total = 0
  for (const record of Object.values(state || {})) {
    for (const ticket of lista(record?.tickets)) {
      if (!(Date.parse(ticket?.timestamp) > inicio)) continue
      for (const producto of lista(ticket?.products)) {
        if (producto?.id !== 'polvo') continue
        // Igual que en la pantalla: los registros viejos sin cantidad la traen implícita en el monto (200 c/u).
        const n = Number.isFinite(Number(producto.quantity)) ? Number(producto.quantity) : Math.round(Number(producto.amount || 0) / 200)
        total += Math.max(0, Math.trunc(n))
      }
    }
  }
  return total
}

/** Existencia de un apartado: null mientras nadie haya contado. */
export function existencia(movimientos, item, destino, state) {
  let cantidad = null
  let contado = null
  let actualizado = null
  for (const m of movimientos) {
    if (m.item !== item || m.destino !== destino || m.anulado_at) continue
    if (m.tipo === 'conteo') { cantidad = m.cantidad; contado = m.creado_at }
    else if (cantidad === null) continue
    else cantidad += m.tipo === 'entrada' ? m.cantidad : -m.cantidad
    actualizado = m.creado_at
  }
  if (cantidad !== null && item === 'polvo' && destino === 'venta') cantidad -= polvosVendidos(state, new Date(contado).toISOString())
  return { destino, cantidad, actualizado: actualizado ? new Date(actualizado).toISOString() : null }
}

export function createInventarioService({ pool, ahora = () => new Date() }) {
  let esquema
  const preparar = () => {
    esquema ||= pool.query(INVENTARIO_SCHEMA_SQL).catch((error) => { esquema = undefined; throw error })
    return esquema
  }
  const leerMovimientos = async (db) => lista((await db.query(
    `SELECT id, item, destino, tipo, cantidad, hecho_por, creado_at, anulado_at FROM pos_inventario_movimientos ORDER BY id`)).rows)
  const leerCaja = async (db) => (await db.query('SELECT data FROM pos_state WHERE id=1')).rows?.[0]?.data || {}

  // El gerente solo deshace lo que él mismo registró como consumo hoy.
  const puedeAnular = (m, rol) => !m.anulado_at && (rol === 'admin'
    || (m.tipo === 'consumo' && m.hecho_por === 'gerente' && mexicoDateKey(m.creado_at) === getMexicoClock(ahora()).date))

  return {
    async listar(rol) {
      await preparar()
      const movimientos = await leerMovimientos(pool)
      const state = await leerCaja(pool)
      return {
        articulos: ARTICULOS.map(({ destinos, ...x }) => ({ ...x, existencias: destinos.map((destino) => existencia(movimientos, x.id, destino, state)) })),
        movimientos: movimientos.slice(-MOVIMIENTOS_A_LA_VISTA).reverse().map((m) => ({
          id: Number(m.id), item: m.item, destino: m.destino, tipo: m.tipo, cantidad: m.cantidad, hechoPor: m.hecho_por,
          creado: new Date(m.creado_at).toISOString(), anulado: Boolean(m.anulado_at), puedeAnular: puedeAnular(m, rol),
        })),
      }
    },

    async registrar(rol, tipo, body) {
      const item = articuloDe(body?.item)
      const destino = tipo === 'consumo' ? 'uso' : String(body?.destino || '')
      const cantidad = Number(body?.cantidad)
      if (!item || !item.destinos.includes(destino)) return NO_VALE('Ese producto no está en el inventario.')
      if (!Number.isInteger(cantidad) || cantidad < (tipo === 'conteo' ? 0 : 1) || cantidad > MAXIMO) return NO_VALE('La cantidad no es válida.')
      if (!claveValida(body?.registroId)) return NO_VALE('Falta el identificador del registro.')
      await preparar()
      const client = await pool.connect()
      try {
        await client.query('BEGIN')
        // De uno en uno: dos aparatos no pueden gastar la misma última pieza.
        await client.query(`SELECT pg_advisory_xact_lock(hashtext('pos_inventario'))`)
        const repetido = await client.query('SELECT 1 FROM pos_inventario_movimientos WHERE clave=$1', [body.registroId])
        if (!repetido.rows.length) {
          if (tipo !== 'conteo') {
            const actual = existencia(await leerMovimientos(client), item.id, destino, await leerCaja(client)).cantidad
            const falla = actual === null ? 'Primero hay que capturar cuántos hay.'
              : tipo === 'consumo' && cantidad > actual ? (actual > 0 ? `Solo quedan ${actual}.` : 'Ya no queda ninguno.') : ''
            if (falla) { await client.query('ROLLBACK'); return NO_VALE(falla, 409) }
          }
          await client.query(
            `INSERT INTO pos_inventario_movimientos (item, destino, tipo, cantidad, hecho_por, creado_at, clave) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
            [item.id, destino, tipo, cantidad, rol, ahora().toISOString(), body.registroId])
        }
        await client.query('COMMIT')
        return {}
      } catch (error) {
        await client.query('ROLLBACK').catch(() => {})
        throw error
      } finally {
        client.release()
      }
    },

    async anular(rol, id) {
      if (!/^\d{1,15}$/.test(String(id))) return NO_VALE('Ese movimiento no existe.', 404)
      await preparar()
      const { rows } = await pool.query('SELECT id, tipo, hecho_por, creado_at, anulado_at FROM pos_inventario_movimientos WHERE id=$1', [id])
      const m = rows?.[0]
      if (!m) return NO_VALE('Ese movimiento no existe.', 404)
      if (m.anulado_at) return {}
      if (!puedeAnular(m, rol)) return NO_VALE('Solo puede anular lo que usted registró hoy.', 403)
      await pool.query('UPDATE pos_inventario_movimientos SET anulado_at=$2, anulado_por=$3 WHERE id=$1 AND anulado_at IS NULL', [id, ahora().toISOString(), rol])
      return {}
    },

    async fallas() {
      await preparar()
      const { rows } = await pool.query(
        `SELECT id, herramienta, medida, otra, descripcion, hecho_por, creado_at, resuelta_at FROM pos_fallas
         ORDER BY (resuelta_at IS NOT NULL), creado_at DESC LIMIT 100`)
      return {
        fallas: lista(rows).map((x) => ({
          id: Number(x.id), herramienta: x.herramienta, medida: x.medida || null, otra: x.otra || null, descripcion: x.descripcion,
          hechoPor: x.hecho_por, creado: new Date(x.creado_at).toISOString(), resuelta: x.resuelta_at ? new Date(x.resuelta_at).toISOString() : null,
        })),
      }
    },

    async reportar(rol, body) {
      const herramienta = String(body?.herramienta || '')
      const medida = herramienta === 'peinetas' ? String(body?.medida || '') : null
      const otra = herramienta === 'otra' ? String(body?.otra || '').trim().slice(0, 60) : null
      const descripcion = String(body?.descripcion || '').trim().slice(0, 500)
      if (!HERRAMIENTAS.includes(herramienta)) return NO_VALE('Elija la herramienta.')
      if (medida !== null && !MEDIDAS_PEINETA.includes(medida)) return NO_VALE('Elija la medida de la peineta.')
      if (otra === '') return NO_VALE('Escriba cuál es la herramienta.')
      if (descripcion.length < 3) return NO_VALE('Describa la falla.')
      if (!claveValida(body?.registroId)) return NO_VALE('Falta el identificador del reporte.')
      await preparar()
      await pool.query(
        `INSERT INTO pos_fallas (herramienta, medida, otra, descripcion, hecho_por, creado_at, clave)
         VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (clave) DO NOTHING`,
        [herramienta, medida, otra, descripcion, rol, ahora().toISOString(), body.registroId])
      return {}
    },

    async resolver(id) {
      if (!/^\d{1,15}$/.test(String(id))) return NO_VALE('Ese reporte no existe.', 404)
      await preparar()
      const { rows } = await pool.query('UPDATE pos_fallas SET resuelta_at=COALESCE(resuelta_at,$2) WHERE id=$1 RETURNING id', [id, ahora().toISOString()])
      return rows?.length ? {} : NO_VALE('Ese reporte no existe.', 404)
    },
  }
}

export function registerInventarioRoutes(router, inventario) {
  const responder = (nombre, tarea) => async (req, res) => {
    try {
      const result = await tarea(req)
      if (result.error) return res.status(result.status || 400).json({ error: result.error })
      return res.json({ ok: true, ...result })
    } catch (error) {
      console.error(`${nombre} error:`, error.message)
      return res.status(500).json({ error: 'No se pudo completar. Inténtelo de nuevo.' })
    }
  }
  const soloAdmin = (tarea) => (req) => (req.adminRol === 'admin' ? tarea(req) : NO_VALE('Solo administración puede hacerlo.', 403))

  router.get('/inventario', responder('GET /inventario', (req) => inventario.listar(req.adminRol)))
  router.post('/inventario/consumo', responder('POST /inventario/consumo', (req) => inventario.registrar(req.adminRol, 'consumo', req.body)))
  router.post('/inventario/surtir', responder('POST /inventario/surtir', soloAdmin((req) => inventario.registrar(req.adminRol, 'entrada', req.body))))
  router.post('/inventario/contar', responder('POST /inventario/contar', soloAdmin((req) => inventario.registrar(req.adminRol, 'conteo', req.body))))
  router.post('/inventario/movimientos/:id/anular', responder('POST /inventario/anular', (req) => inventario.anular(req.adminRol, req.params.id)))
  router.get('/fallas', responder('GET /fallas', () => inventario.fallas()))
  router.post('/fallas', responder('POST /fallas', (req) => inventario.reportar(req.adminRol, req.body)))
  router.post('/fallas/:id/resolver', responder('POST /fallas/resolver', soloAdmin((req) => inventario.resolver(req.params.id))))
}
