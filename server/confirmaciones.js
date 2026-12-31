// Qué recordatorio confirmó cada cliente: el de las 8 p.m. de la víspera o el de las dos horas antes.
// El bot solo guarda el último paso de cada cita: al mandar el segundo aviso se pierde que ya había confirmado el primero, y al terminar
// la visita se borran los dos. Aquí se anotan aparte, solo leyendo las citas; la base del bot no se toca.
export const CONFIRMACIONES_SCHEMA_SQL = `
  CREATE TABLE IF NOT EXISTS pos_confirmaciones (
    cita_id BIGINT PRIMARY KEY,
    inicio TIMESTAMPTZ NOT NULL,
    ocho_pm TIMESTAMPTZ,
    dos_horas TIMESTAMPTZ
  );
`
const DE_ESTADO = { confirmada_8hrs_antes: 'ocho-pm', confirmada_1hr_antes: 'dos-horas' }

export function createConfirmacionesService({ pool, clientesPool, logger = console }) {
  async function anota() {
    const { rows } = await clientesPool.query(
      `SELECT id::text AS id, inicio, estado_recordatorio FROM citas
       WHERE status_cita='pendiente' AND inicio BETWEEN now() - INTERVAL '3 hours' AND now() + INTERVAL '3 days'
         AND estado_recordatorio IN ('confirmada_8hrs_antes','confirmada_1hr_antes')`,
    )
    if (!rows.length) return 0
    // Si la cita cambió de hora, lo que se había confirmado era otra hora: empieza de nuevo.
    await pool.query(
      `INSERT INTO pos_confirmaciones AS x (cita_id, inicio, ocho_pm, dos_horas)
       SELECT n.id, n.inicio, CASE WHEN n.dos THEN NULL ELSE now() END, CASE WHEN n.dos THEN now() END
       FROM unnest($1::bigint[], $2::timestamptz[], $3::boolean[]) AS n(id, inicio, dos)
       ON CONFLICT (cita_id) DO UPDATE SET
         inicio = EXCLUDED.inicio,
         ocho_pm = CASE WHEN x.inicio = EXCLUDED.inicio THEN COALESCE(x.ocho_pm, EXCLUDED.ocho_pm) ELSE EXCLUDED.ocho_pm END,
         dos_horas = CASE WHEN x.inicio = EXCLUDED.inicio THEN COALESCE(x.dos_horas, EXCLUDED.dos_horas) ELSE EXCLUDED.dos_horas END`,
      [rows.map((x) => x.id), rows.map((x) => x.inicio), rows.map((x) => x.estado_recordatorio === 'confirmada_1hr_antes')],
    )
    return rows.length
  }

  /** De cada cita: «dos-horas», «ocho-pm» o nada. Si no se pueden leer las anotaciones, basta lo que dice la cita. */
  async function de(citas) {
    const anotadas = new Map()
    const ids = citas.map((x) => String(x.id)).filter((x) => /^\d+$/.test(x))
    if (ids.length) {
      try {
        const { rows } = await pool.query('SELECT cita_id::text AS id, inicio, ocho_pm, dos_horas FROM pos_confirmaciones WHERE cita_id = ANY($1::bigint[])', [ids])
        for (const x of rows) anotadas.set(x.id, x)
      } catch (error) { logger.error('No se pudieron leer las confirmaciones:', error?.code || 'error') }
    }
    return new Map(citas.map((x) => {
      const a = anotadas.get(String(x.id))
      const vale = a && Date.parse(a.inicio) === Date.parse(x.inicio)
      const ahora = DE_ESTADO[x.estado_recordatorio] || null
      return [String(x.id), ahora === 'dos-horas' || (vale && a.dos_horas) ? 'dos-horas' : ahora || (vale && a.ocho_pm ? 'ocho-pm' : null)]
    }))
  }

  function vigila(cadaMs = 60_000) {
    let ocupado = false
    const paso = async () => {
      if (ocupado) return
      ocupado = true
      try { await anota() } catch (error) { logger.error('No se pudieron anotar las confirmaciones:', error?.code || 'error') } finally { ocupado = false }
    }
    void paso()
    const t = setInterval(paso, cadaMs)
    t.unref?.()
    return () => clearInterval(t)
  }
  return { anota, de, vigila }
}
