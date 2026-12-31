// Equipo de barberos: quién trabaja cada día, cuánto conserva y en qué fase atiende. Lo administra el administrador.
// El identificador nunca cambia (los tickets y retardos lo guardan); lo que se edita es el nombre que se ve.
export const EQUIPO_SCHEMA_SQL = `
  CREATE TABLE IF NOT EXISTS pos_barberos (
    id TEXT PRIMARY KEY,
    orden SERIAL NOT NULL,
    nombre TEXT NOT NULL,
    telefono TEXT,
    gerente BOOLEAN NOT NULL DEFAULT false,
    fase INTEGER NOT NULL,
    periodos JSONB NOT NULL,
    porcentajes JSONB NOT NULL
  );
  CREATE TABLE IF NOT EXISTS pos_barberos_cambios (
    id BIGSERIAL PRIMARY KEY,
    barbero_id TEXT NOT NULL,
    accion TEXT NOT NULL,
    antes JSONB,
    despues JSONB,
    creado_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
`

const hoyMexico = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' }).format(new Date())

const INICIO = '2026-10-05'
const CONSERVA = 60
const SIEMPRE = '2026-01-01'
// Con lo que arranca la tabla: el equipo y las comisiones que ya estaban en el código. El orden decide a quién le toca el centavo que sobra.
export const EQUIPO_BASE = [
  { id: 'Sebastián', nombre: 'Sebastián', telefono: '', gerente: true, fase: 3, periodos: [{ desde: INICIO, hasta: null }], porcentajes: [{ desde: SIEMPRE, conserva: 80 }, { desde: '2026-12-01', conserva: CONSERVA }] },
  { id: 'David', nombre: 'David', telefono: '', gerente: false, fase: 2, periodos: [{ desde: INICIO, hasta: null }], porcentajes: [{ desde: SIEMPRE, conserva: CONSERVA }] },
  { id: 'Ángel', nombre: 'Ángel', telefono: '', gerente: false, fase: 1, periodos: [{ desde: INICIO, hasta: null }], porcentajes: [{ desde: SIEMPRE, conserva: CONSERVA }] },
]
// José solo existe en los cálculos anteriores al 5 de octubre: su identificador no se reutiliza.
const RESERVADOS = ['José']

let equipo = EQUIPO_BASE
export const equipoActual = () => equipo
export const ponerEquipo = (lista) => { equipo = lista?.length ? lista : EQUIPO_BASE }

const activo = (barbero, fecha) => barbero.periodos.some((x) => x.desde <= fecha && (!x.hasta || fecha <= x.hasta))
export const idsDelDia = (fecha) => equipo.filter((x) => activo(x, fecha)).map((x) => x.id)
export const conservaDe = (id, fecha) => {
  const lista = equipo.find((x) => x.id === id)?.porcentajes || []
  return (fecha ? lista.filter((x) => x.desde <= fecha).pop() : lista[lista.length - 1])?.conserva ?? 0
}
export const nombreBarbero = (id) => equipo.find((x) => x.id === id)?.nombre || id

const llano = (texto) => texto.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
const ayerDe = (fecha) => new Date(Date.parse(`${fecha}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10)
const falla = (status, error) => Object.assign(new Error(error), { status })

export function revisarDatos(datos, lista, propio = null) {
  const limpio = {}
  if (datos.nombre !== undefined || !propio) {
    limpio.nombre = String(datos.nombre || '').trim().replace(/\s+/g, ' ')
    if (limpio.nombre.length < 2 || limpio.nombre.length > 30 || !/^\p{L}[\p{L} .'-]*$/u.test(limpio.nombre)) throw falla(400, 'Escriba el nombre del barbero, solo con letras.')
    const hoy = hoyMexico()
    if (lista.some((x) => x !== propio && activo(x, hoy) && llano(x.nombre) === llano(limpio.nombre))) throw falla(409, `Ya hay un barbero que se llama ${limpio.nombre}.`)
  }
  if (datos.telefono !== undefined) {
    limpio.telefono = String(datos.telefono || '').replace(/\D/g, '').slice(-10)
    if (limpio.telefono && limpio.telefono.length !== 10) throw falla(400, 'El teléfono debe tener 10 números.')
  }
  if (datos.gerente !== undefined) limpio.gerente = datos.gerente === true
  if (datos.conserva !== undefined) {
    limpio.conserva = Number(datos.conserva)
    if (!Number.isInteger(limpio.conserva) || limpio.conserva < 0 || limpio.conserva > 100) throw falla(400, 'El porcentaje debe ser un número entero de 0 a 100.')
  }
  if (datos.fase !== undefined) {
    limpio.fase = Number(datos.fase)
    if (!Number.isInteger(limpio.fase) || limpio.fase < 1) throw falla(400, 'La fase no es válida.')
  }
  return limpio
}

/** El porcentaje nuevo cuenta desde hoy: lo que ya se pagó otros días no cambia. */
export const conPorcentaje = (porcentajes, conserva, hoy) => {
  const previos = porcentajes.filter((x) => x.desde < hoy)
  return previos[previos.length - 1]?.conserva === conserva ? previos : [...previos, { desde: hoy, conserva }]
}

const COLUMNAS = 'id, nombre, telefono, gerente, fase, periodos, porcentajes'
const ver = (x) => ({ id: x.id, nombre: x.nombre, telefono: x.telefono || '', gerente: x.gerente, fase: Number(x.fase), periodos: x.periodos, porcentajes: x.porcentajes })

export function createEquipoService({ pool }) {
  const leer = async (client = pool) => {
    const lista = (await client.query(`SELECT ${COLUMNAS} FROM pos_barberos ORDER BY orden`)).rows.map(ver)
    if (client === pool) ponerEquipo(lista)
    return lista
  }
  const guardar = (client, x) => client.query(
    `INSERT INTO pos_barberos (id, nombre, telefono, gerente, fase, periodos, porcentajes) VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7::jsonb)
     ON CONFLICT (id) DO UPDATE SET nombre=$2, telefono=$3, gerente=$4, fase=$5, periodos=$6::jsonb, porcentajes=$7::jsonb`,
    [x.id, x.nombre, x.telefono || null, x.gerente, x.fase, JSON.stringify(x.periodos), JSON.stringify(x.porcentajes)],
  )
  // La caja se bloquea primero, igual que al guardar un ticket: nadie registra una visita a la mitad de una baja.
  const cambiar = async (accion, tarea) => {
    const client = await pool.connect()
    let resultado
    try {
      await client.query('BEGIN')
      const caja = (await client.query('SELECT data FROM pos_state WHERE id=1 FOR UPDATE')).rows[0]?.data || {}
      const lista = await leer(client)
      const { antes, despues, otros = [] } = await tarea(lista, hoyMexico(), caja, client)
      for (const x of [despues, ...otros]) await guardar(client, x)
      await client.query('INSERT INTO pos_barberos_cambios (barbero_id, accion, antes, despues) VALUES ($1,$2,$3::jsonb,$4::jsonb)',
        [despues.id, accion, JSON.stringify(antes ?? null), JSON.stringify(despues)])
      await client.query('COMMIT')
      resultado = despues
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {})
      throw error
    } finally {
      client.release()
    }
    await leer()
    return resultado
  }
  const busca = (lista, id) => {
    const barbero = lista.find((x) => x.id === id)
    if (!barbero) throw falla(404, 'Ese barbero ya no existe.')
    return barbero
  }
  const alFinal = (lista) => Math.max(0, ...lista.map((x) => x.fase)) + 1

  return {
    leer,
    async asegurar() {
      await pool.query(EQUIPO_SCHEMA_SQL)
      if (!(await leer()).length) {
        for (const x of EQUIPO_BASE) await guardar(pool, x)
        await leer()
      }
    },
    agregar: (datos) => cambiar('alta', (lista, hoy) => {
      const { nombre, telefono = '', gerente = false, conserva = CONSERVA } = revisarDatos(datos || {}, lista)
      const usados = new Set([...lista.map((x) => x.id), ...RESERVADOS].map(llano))
      let id = nombre
      for (let n = 2; usados.has(llano(id)); n += 1) id = `${nombre} ${n}`
      return { despues: { id, nombre, telefono, gerente, fase: alFinal(lista), periodos: [{ desde: hoy, hasta: null }], porcentajes: [{ desde: hoy, conserva }] } }
    }),
    editar: (id, datos) => cambiar('cambio', (lista, hoy) => {
      const antes = busca(lista, id)
      const { conserva, fase, ...directo } = revisarDatos(datos || {}, lista, antes)
      const despues = { ...antes, ...directo }
      if (conserva !== undefined && conserva !== antes.porcentajes[antes.porcentajes.length - 1]?.conserva) despues.porcentajes = conPorcentaje(antes.porcentajes, conserva, hoy)
      if (fase === undefined) return { antes, despues }
      const fila = lista.filter((x) => x !== antes && activo(x, hoy)).sort((a, b) => a.fase - b.fase)
      fila.splice(fase - 1, 0, despues)
      const enOrden = fila.map((x, i) => ({ ...x, fase: i + 1 }))
      return { antes, despues: enOrden.find((x) => x.id === id), otros: enOrden.filter((x) => x.id !== id) }
    }),
    baja: (id, ultimoDia) => cambiar('baja', async (lista, hoy, caja, client) => {
      const antes = busca(lista, id)
      if (![hoy, ayerDe(hoy)].includes(ultimoDia)) throw falla(400, 'El último día debe ser hoy o ayer.')
      const abierto = antes.periodos.findIndex((x) => !x.hasta)
      if (abierto < 0) throw falla(409, `${antes.nombre} ya está dado de baja.`)
      if (!lista.some((x) => x !== antes && activo(x, hoy) && x.periodos.some((y) => !y.hasta))) throw falla(409, 'Debe quedar al menos un barbero trabajando.')
      const conVisitas = Object.keys(caja).filter((k) => k > ultimoDia && (caja[k]?.tickets || []).some((t) => t.items?.length && (t.participatingBarbers || []).includes(id)))
      const conRetardo = (await client.query('SELECT 1 FROM retardos_barberos WHERE barber_id=$1 AND attendance_date>$2::date AND voided_at IS NULL LIMIT 1', [id, ultimoDia])).rows.length
      if (conVisitas.length || conRetardo) throw falla(409, `${antes.nombre} ya tiene registros de hoy. Su último día debe ser hoy.`)
      // Si ese día se había fijado quién atiende, se quita de ahí para que los tickets nuevos no lo incluyan.
      for (const k of Object.keys(caja)) {
        const fijos = caja[k]?.barberSelectionDefault
        if (k <= ultimoDia || !Array.isArray(fijos) || !fijos.includes(id)) continue
        const { barberSelectionDefault: _fijos, ...dia } = caja[k]
        const quedan = fijos.filter((x) => x !== id)
        await client.query(`UPDATE pos_state SET data=jsonb_set(data, ARRAY[$1::text], $2::jsonb, true), updated_at=now() WHERE id=1`,
          [k, JSON.stringify(quedan.length ? { ...dia, barberSelectionDefault: quedan } : dia)])
      }
      // Quien se agregó por error y nunca trabajó no deja un periodo al revés.
      const periodos = antes.periodos.map((x, i) => (i === abierto ? { ...x, hasta: ultimoDia } : x)).filter((x) => !x.hasta || x.desde <= x.hasta)
      return { antes, despues: { ...antes, periodos } }
    }),
    alta: (id) => cambiar('regreso', (lista, hoy) => {
      const antes = busca(lista, id)
      if (antes.periodos.some((x) => !x.hasta)) throw falla(409, `${antes.nombre} ya está trabajando.`)
      revisarDatos({ nombre: antes.nombre }, lista, antes)
      const ultimo = antes.periodos[antes.periodos.length - 1]
      // Si se dio de baja hoy mismo, sigue el mismo periodo; si no, empieza otro.
      const periodos = ultimo && ultimo.hasta >= ayerDe(hoy)
        ? [...antes.periodos.slice(0, -1), { ...ultimo, hasta: null }] : [...antes.periodos, { desde: hoy, hasta: null }]
      return { antes, despues: { ...antes, fase: alFinal(lista.filter((x) => x !== antes)), periodos } }
    }),
  }
}

export function registerEquipoRoutes(router, servicio) {
  const responder = (nombre, tarea) => async (req, res) => {
    if (req.adminRol !== 'admin') return res.status(403).json({ error: 'Solo el administrador puede cambiar a los barberos.' })
    try {
      return res.json({ ok: true, barbero: await tarea(req) })
    } catch (error) {
      if (error.status) return res.status(error.status).json({ error: error.message })
      console.error(`${nombre} error:`, error.message)
      return res.status(500).json({ error: 'No se pudo guardar el cambio del barbero.' })
    }
  }
  router.post('/barberos', responder('POST /api/admin/barberos', (req) => servicio.agregar(req.body)))
  router.put('/barberos/:barberoId', responder('PUT /api/admin/barberos', (req) => servicio.editar(req.params.barberoId, req.body)))
  router.post('/barberos/:barberoId/baja', responder('POST /api/admin/barberos/baja', (req) => servicio.baja(req.params.barberoId, String(req.body?.ultimoDia || ''))))
  router.post('/barberos/:barberoId/alta', responder('POST /api/admin/barberos/alta', (req) => servicio.alta(req.params.barberoId)))
}
