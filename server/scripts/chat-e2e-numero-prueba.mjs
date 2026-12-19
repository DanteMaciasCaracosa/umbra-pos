// Se ejecuta dentro de pos-api. Prueba las rutas publicadas y la auditoría real
// después de que el número de prueba escribe «hola» al WhatsApp de UMBRA.
import { phoneKey } from '../chat-conversation.js'
import { parseAllowlist } from '../chat-service.js'

const TEST_PHONE = '+5214431313805'
const key = phoneKey(TEST_PHONE)
const route = `/api/admin/chat/${encodeURIComponent(TEST_PHONE)}`

function check(condition, message) {
  if (!condition) throw new Error(message)
}

async function request(path, content) {
  const sending = content !== undefined
  const operation = sending ? 'enviar la respuesta de prueba' : 'consultar la conversación de prueba'
  let response
  try {
    response = await fetch(`http://127.0.0.1:${process.env.PORT || '3000'}${path}`, {
      method: sending ? 'POST' : 'GET',
      headers: { 'Content-Type': 'application/json', 'x-umbra-pin': process.env.ADMIN_PIN },
      body: sending ? JSON.stringify({ content }) : undefined,
      signal: AbortSignal.timeout(45000),
      redirect: 'error',
    })
  } catch {
    throw new Error(`El POS no respondió al ${operation}.`)
  }
  check(response.ok, `El POS respondió HTTP ${response.status} al ${operation}.`)
  return response.json()
}

async function run() {
  const allowlist = parseAllowlist(process.env.CHAT_SEND_ALLOWLIST)
  check(allowlist.size === 1 && allowlist.has(key), 'El POS no está restringido al número de prueba.')
  check(process.env.CHATWOOT_INBOX_ID === '14', 'El POS no apunta al inbox de WhatsApp 14.')
  check(process.env.ADMIN_PIN, 'El contenedor pos-api no tiene PIN administrativo en su entorno.')

  const before = await request(route)
  check(before.conversation?.id && phoneKey(before.cliente?.telefono) === key,
    'No se identificó la conversación del número de prueba.')
  check(before.window?.open, 'La ventana de WhatsApp está cerrada. Escribe «hola» desde el número de prueba.')
  console.log(`[OK] Conversación de prueba ${before.conversation.id}; ventana de 24 horas abierta.`)

  const text = `Prueba del chat del POS (${new Date().toISOString()}). Puedes ignorar este mensaje.`
  const result = await request(`${route}/mensajes`, text)
  check(result.ok && Number.isSafeInteger(result.message?.id), 'El envío no devolvió un ID de Chatwoot.')
  check(!result.warning, 'El agente del envío fue clasificado como bot. El mensaje solo fue al número de prueba.')
  const after = await request(route)
  const stored = after.messages?.find((item) => item.id === result.message.id)
  check(
    after.conversation?.id === before.conversation.id && stored?.author === 'equipo' &&
      stored.posRole === 'admin' && !stored.private && !stored.failed,
    'No se confirmó el mensaje saliente del agente y su auditoría al releer el POS.',
  )
  check(after.botPause?.active, 'El POS no detecta la pausa esperada tras la respuesta del agente.')
  console.log(`[OK] Mensaje ${stored.id}, agente humano y auditoría persistida en el POS.`)
  console.log('[OK] E2E del POS verificado.')
  console.log('Siguiente: escribe otra vez desde el número de prueba en los próximos 15 minutos y confirma si el bot se queda callado.')
}

try {
  await run()
} catch (error) {
  console.error(`[ERROR] ${error instanceof SyntaxError ? 'Respuesta del POS no válida.' : error.message}`)
  process.exitCode = 1
}
