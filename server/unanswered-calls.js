// Citas cuyo cliente no confirmó por WhatsApp ni contestó las 3 llamadas (gris en Google Calendar).
// La tabla la llena el flujo de n8n «Llamadas de confirmación (Twilio)». Si aún no existe o falla,
// la agenda se muestra igual, solo sin el aviso.
export async function loadUnansweredCallIds(db, appointmentIds) {
  if (!appointmentIds.length) return new Set()
  try {
    const result = await db.query(
      `SELECT DISTINCT c.id::text AS id
       FROM citas c
       JOIN llamadas_confirmacion l
         ON l.citas @> jsonb_build_array(jsonb_build_object('id', c.id, 'e', extract(epoch FROM c.inicio)::bigint))
       WHERE c.id = ANY($1::bigint[]) AND l.resultado = 'sin_respuesta' AND c.status_cita = 'pendiente'
         AND COALESCE(c.estado_recordatorio, '') NOT LIKE 'confirmada%'`,
      [appointmentIds]
    )
    return new Set(result.rows.map((row) => String(row.id)))
  } catch (error) {
    console.error('Llamadas sin respuesta no disponibles:', error.message)
    return new Set()
  }
}
