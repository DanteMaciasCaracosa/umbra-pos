// Los PIN de acceso (administrador y gerente) se leen SOLO del entorno.
// El código no trae ningún valor por defecto: si falta alguno, el servidor
// no arranca (falla cerrado) en vez de aceptar un PIN conocido.
export function readPinsFromEnv(env = process.env) {
  const adminPin = String(env.ADMIN_PIN ?? '').trim()
  const gerentePin = String(env.GERENTE_PIN ?? '').trim()

  const missing = []
  if (!adminPin) missing.push('ADMIN_PIN')
  if (!gerentePin) missing.push('GERENTE_PIN')
  if (missing.length > 0) {
    // El mensaje nombra la variable que falta; nunca incluye valores de PIN.
    throw new Error(
      `Falta ${missing.join(' y ')} en el entorno. Defínelo en .env o en docker-compose (ver .env.example).`,
    )
  }
  return { adminPin, gerentePin }
}
