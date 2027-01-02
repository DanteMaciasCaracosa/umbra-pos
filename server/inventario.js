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
  CREATE TABLE IF NOT EXISTS pos_inventario_minimos (
    item TEXT NOT NULL,
    destino TEXT NOT NULL,
    minimo INTEGER NOT NULL DEFAULT 0 CHECK (minimo >= 0),
    avisado_at TIMESTAMPTZ,
    PRIMARY KEY (item, destino)
  );
  ALTER TABLE pos_inventario_movimientos ADD COLUMN IF NOT EXISTS borrado_at TIMESTAMPTZ;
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

export const HERRAMIENTAS = Object.freeze(['clipper', 'trimmer', 'shaver', 'tijeras', 'porta_navajas', 'peinetas', 'bledo', 'cepillos', 'bledo_cepillo', 'atomizador', 'secadora', 'otra'])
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

// Por acabarse: quedan los que el administrador marcó como mínimo, o menos. Sin mínimo puesto, solo avisa al acabarse.
export const porAcabarse = (cantidad, minimo = 0) => cantidad !== null && cantidad <= minimo

const escapa = (x) => String(x).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** El correo al equipo: qué se está acabando y cuánto queda. */
export function correoPocas(productos) {
  const nombre = (x) => `${x.nombre}${x.apartado ? ` (${x.apartado})` : ''}`
  const queda = (x) => (x.quedan <= 0 ? 'Se acabó' : x.quedan === 1 ? 'Queda 1' : `Quedan ${x.quedan}`)
  const asunto = productos.length === 1
    ? `📦 ${queda(productos[0])}: ${nombre(productos[0])}`
    : `📦 ${productos.length} productos por acabarse`
  const filas = productos.map((x) => `<tr><td style="padding:10px 16px 10px 0;border-bottom:1px solid #eee">${escapa(nombre(x))}</td><td style="padding:10px 0;border-bottom:1px solid #eee;white-space:nowrap;color:#b42318"><b>${queda(x)}</b></td></tr>`).join('')
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;max-width:560px;margin:0 auto;color:#1a1a1a;font-size:16px;line-height:1.5">`
    + `<p style="margin:0;font-size:14px;color:#666">📦 Inventario</p><h2 style="margin:2px 0 14px;font-size:24px">Quedan pocas existencias</h2>`
    + `<table style="border-collapse:collapse;width:100%">${filas}</table>`
    + `<p style="margin:26px 0 0"><a href="https://admin.umbrabarbershop.com/" target="_blank" style="background:#111;color:#fff;text-decoration:none;padding:13px 20px;border-radius:8px;display:inline-block">Abrir el POS</a></p></div>`
  return { asunto, html }
}

export function createInventarioService({ pool, ahora = () => new Date(), enviar = null }) {
  let esquema
  const preparar = () => {
    esquema ||= pool.query(INVENTARIO_SCHEMA_SQL).catch((error) => { esquema = undefined; throw error })
    return esquema
  }
  const leerMovimientos = async (db) => lista((await db.query(
    `SELECT id, item, destino, tipo, cantidad, hecho_por, creado_at, anulado_at, borrado_at FROM pos_inventario_movimientos ORDER BY id`)).rows)
  const leerMinimos = async (db) => lista((await db.query('SELECT item, destino, minimo, avisado_at FROM pos_inventario_minimos')).rows)
  const fichaDe = (minimos, item, destino) => minimos.find((x) => x.item === item && x.destino === destino)
  const leerCaja = async (db) => (await db.query('SELECT data FROM pos_state WHERE id=1')).rows?.[0]?.data || {}

  // El gerente solo deshace lo que él mismo registró como consumo hoy.
  const puedeAnular = (m, rol) => !m.anulado_at && (rol === 'admin'
    || (m.tipo === 'consumo' && m.hecho_por === 'gerente' && mexicoDateKey(m.creado_at) === getMexicoClock(ahora()).date))

  // Un solo correo por producto cada vez que baja de su mínimo; al surtirlo se vuelve a habilitar.
  const revisar = async () => {
    await preparar()
    const movimientos = await leerMovimientos(pool)
    const state = await leerCaja(pool)
    const minimos = await leerMinimos(pool)
    const nuevos = []
    for (const x of ARTICULOS) {
      for (const destino of x.destinos) {
        const { cantidad } = existencia(movimientos, x.id, destino, state)
        const ficha = fichaDe(minimos, x.id, destino)
        if (!porAcabarse(cantidad, ficha?.minimo)) {
          if (ficha?.avisado_at) await pool.query('UPDATE pos_inventario_minimos SET avisado_at=NULL WHERE item=$1 AND destino=$2', [x.id, destino])
        } else if (!ficha?.avisado_at && enviar) {
          // Se aparta antes de enviar: dos revisiones a la vez no mandan dos correos.
          const { rows } = await pool.query(
            `INSERT INTO pos_inventario_minimos AS m (item, destino, avisado_at) VALUES ($1,$2,$3)
             ON CONFLICT (item, destino) DO UPDATE SET avisado_at=$3 WHERE m.avisado_at IS NULL RETURNING item`,
            [x.id, destino, ahora().toISOString()])
          if (rows?.length) nuevos.push({ item: x.id, destino, nombre: x.nombre, apartado: x.destinos.length > 1 ? (destino === 'venta' ? 'para venta' : 'de la barbería') : '', quedan: cantidad })
        }
      }
    }
    if (!nuevos.length) return nuevos
    try {
      await enviar(correoPocas(nuevos))
    } catch (error) {
      // No salió: se libera para intentarlo en la siguiente revisión.
      for (const x of nuevos) await pool.query('UPDATE pos_inventario_minimos SET avisado_at=NULL WHERE item=$1 AND destino=$2', [x.item, x.destino])
      throw error
    }
    return nuevos
  }

  return {
    revisar,

    async minimo(body) {
      const item = articuloDe(body?.item)
      const destino = String(body?.destino || '')
      const minimo = Number(body?.minimo)
      if (!item || !item.destinos.includes(destino)) return NO_VALE('Ese producto no está en el inventario.')
      if (!Number.isInteger(minimo) || minimo < 0 || minimo > MAXIMO) return NO_VALE('La cantidad no es válida.')
      await preparar()
      await pool.query(
        `INSERT INTO pos_inventario_minimos (item, destino, minimo) VALUES ($1,$2,$3) ON CONFLICT (item, destino) DO UPDATE SET minimo=$3`,
        [item.id, destino, minimo])
      return {}
    },

    async listar(rol) {
      await preparar()
      const movimientos = await leerMovimientos(pool)
      const state = await leerCaja(pool)
      const minimos = await leerMinimos(pool)
      const con = (item, destino) => {
        const e = existencia(movimientos, item, destino, state)
        const minimo = fichaDe(minimos, item, destino)?.minimo ?? 0
        return { ...e, minimo, bajo: porAcabarse(e.cantidad, minimo) }
      }
      return {
        articulos: ARTICULOS.map(({ destinos, ...x }) => ({ ...x, existencias: destinos.map((destino) => con(x.id, destino)) })),
        movimientos: movimientos.filter((m) => !m.borrado_at).slice(-MOVIMIENTOS_A_LA_VISTA).reverse().map((m) => ({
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

    // Borrar quita el movimiento de la lista y de la cuenta. Se marca, no se destruye, para poder recuperarlo.
    async borrar(rol, id) {
      if (rol !== 'admin') return NO_VALE('Solo el administrador puede borrar movimientos.', 403)
      if (!/^\d{1,15}$/.test(String(id))) return NO_VALE('Ese movimiento no existe.', 404)
      await preparar()
      const ahoraMismo = ahora().toISOString()
      const { rows } = await pool.query(
        `UPDATE pos_inventario_movimientos SET borrado_at=$2, anulado_at=COALESCE(anulado_at,$2), anulado_por=COALESCE(anulado_por,$3)
         WHERE id=$1 RETURNING id`, [id, ahoraMismo, rol])
      return rows?.length ? {} : NO_VALE('Ese movimiento no existe.', 404)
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
  // Después de un cambio se revisa si algo quedó por acabarse, sin hacer esperar a quien lo registró.
  const yRevisa = (tarea) => async (req) => {
    const result = await tarea(req)
    if (!result.error) inventario.revisar().catch((error) => console.error('Aviso de inventario:', error.message))
    return result
  }

  router.get('/inventario', responder('GET /inventario', (req) => inventario.listar(req.adminRol)))
  router.post('/inventario/consumo', responder('POST /inventario/consumo', yRevisa((req) => inventario.registrar(req.adminRol, 'consumo', req.body))))
  router.post('/inventario/surtir', responder('POST /inventario/surtir', yRevisa(soloAdmin((req) => inventario.registrar(req.adminRol, 'entrada', req.body)))))
  router.post('/inventario/contar', responder('POST /inventario/contar', yRevisa(soloAdmin((req) => inventario.registrar(req.adminRol, 'conteo', req.body)))))
  router.post('/inventario/movimientos/:id/anular', responder('POST /inventario/anular', yRevisa((req) => inventario.anular(req.adminRol, req.params.id))))
  router.post('/inventario/movimientos/:id/borrar', responder('POST /inventario/borrar', yRevisa((req) => inventario.borrar(req.adminRol, req.params.id))))
  router.post('/inventario/minimo', responder('POST /inventario/minimo', yRevisa(soloAdmin((req) => inventario.minimo(req.body)))))
  router.get('/fallas', responder('GET /fallas', () => inventario.fallas()))
  router.post('/fallas', responder('POST /fallas', (req) => inventario.reportar(req.adminRol, req.body)))
  router.post('/fallas/:id/resolver', responder('POST /fallas/resolver', soloAdmin((req) => inventario.resolver(req.params.id))))
}
