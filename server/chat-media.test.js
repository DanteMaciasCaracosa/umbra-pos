import test from 'node:test'
import assert from 'node:assert/strict'
import {
  CHAT_ATTACHMENT_LIMITS,
  ChatMediaError,
  STATIC_STICKER_LIMIT,
  attachmentDisposition,
  attachmentMetadata,
  parseChatMultipart,
  sanitizeChatFilename,
  validateChatUpload,
} from './chat-media.js'

function multipart({ fileName = 'nota.pdf', type = 'application/pdf', data = Buffer.from('%PDF'), caption = '' } = {}) {
  const boundary = 'umbra-limite-prueba'
  const pieces = [
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="caption"\r\n\r\n${caption}\r\n`),
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${fileName}"\r\nContent-Type: ${type}\r\n\r\n`),
    data,
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]
  return {
    contentType: `multipart/form-data; boundary="${boundary}"`,
    body: Buffer.concat(pieces),
  }
}

function animatedWebp(size) {
  const data = Buffer.alloc(size)
  data.write('RIFF', 0, 'ascii')
  data.writeUInt32LE(size - 8, 4)
  data.write('WEBP', 8, 'ascii')
  data.write('ANIM', 12, 'ascii')
  data.writeUInt32LE(6, 16)
  data.write('ANMF', 26, 'ascii')
  data.writeUInt32LE(16, 30)
  data.write('JUNK', 50, 'ascii')
  data.writeUInt32LE(size - 58, 54)
  return data
}

test('lee multipart binario, nombre y texto sin cambiar los bytes del archivo', () => {
  const bytes = Buffer.from([0, 255, 1, 13, 10, 128])
  const input = multipart({ fileName: 'recibo.pdf', data: bytes, caption: 'Te comparto el archivo' })
  const parsed = parseChatMultipart(input.contentType, input.body)
  assert.equal(parsed.type, 'document')
  assert.equal(parsed.fileName, 'recibo.pdf')
  assert.equal(parsed.caption, 'Te comparto el archivo')
  assert.deepEqual(parsed.data, bytes)
})

test('rechaza tipos no permitidos, archivos vacíos y archivos sobre el límite por tipo', () => {
  assert.throws(() => validateChatUpload({
    fileName: 'ejecutable.exe',
    contentType: 'application/x-msdownload',
    data: Buffer.from('x'),
  }), ChatMediaError)
  assert.throws(() => validateChatUpload({
    fileName: 'vacio.pdf',
    contentType: 'application/pdf',
    data: Buffer.alloc(0),
  }), /vacío/)
  assert.throws(() => validateChatUpload({
    fileName: 'video.mp4',
    contentType: 'video/mp4',
    data: Buffer.alloc(CHAT_ATTACHMENT_LIMITS.video + 1),
  }), (error) => error.status === 413 && error.code === 'archivo_demasiado_grande')
  assert.equal(validateChatUpload({
    fileName: 'documento.pdf',
    contentType: 'application/octet-stream',
    data: Buffer.from('%PDF'),
  }).contentType, 'application/pdf')
  assert.throws(() => validateChatUpload({
    fileName: 'sticker.webp',
    contentType: 'image/webp',
    data: Buffer.alloc(100 * 1024 + 1),
  }), (error) => error.status === 413 && /100 KB/.test(error.message))
  const fakeAnimatedSticker = Buffer.alloc(200 * 1024)
  fakeAnimatedSticker.write('ANIM')
  assert.throws(() => validateChatUpload({
    fileName: 'no-es-animado.webp',
    contentType: 'image/webp',
    data: fakeAnimatedSticker,
  }), (error) => error.status === 413)
  assert.equal(validateChatUpload({
    fileName: 'sticker-animado.webp',
    contentType: 'image/webp',
    data: animatedWebp(200 * 1024),
  }).type, 'sticker')
  assert.equal(STATIC_STICKER_LIMIT, 100 * 1024)
})

test('rechaza cargas incompletas o que no sean multipart/form-data', () => {
  assert.throws(() => parseChatMultipart('application/json', Buffer.from('{}')), /debe incluir un archivo/)
  assert.throws(() => parseChatMultipart('multipart/form-data', Buffer.from('')), /límite/)
  const input = multipart()
  assert.throws(() => parseChatMultipart(input.contentType, input.body.subarray(0, 10)), /incompleta|No se encontró/)
})

test('limpia rutas, controles y secuencias largas de números en nombres descargables', () => {
  assert.equal(sanitizeChatFilename('../nota: final.pdf'), '.._nota_ final.pdf')
  assert.equal(sanitizeChatFilename('audio 521 443 131 3805.ogg', { hideLongNumbers: true }), 'audio numero-oculto.ogg')
  assert.doesNotMatch(attachmentDisposition('documento 521 443 131 3805.pdf', { hideLongNumbers: true }), /\d{10,}/)
})

test('normaliza metadatos de adjuntos sin devolver la URL de origen y acepta coordenadas válidas', () => {
  const metadata = attachmentMetadata({
    file_type: 'location',
    filename: 'ubicacion.vcf',
    file_size: 12,
    data_url: 'http://chatwoot.test/archivo',
    latitude: 19.7,
    longitude: -101.2,
  }, 1)
  assert.deepEqual(metadata, {
    index: 1,
    type: 'location',
    fileName: 'ubicacion.vcf',
    contentType: '',
    size: 12,
    latitude: 19.7,
    longitude: -101.2,
  })
  assert.equal('data_url' in metadata, false)
})
