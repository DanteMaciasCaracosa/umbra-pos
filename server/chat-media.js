const MB = 1024 * 1024

export const CHAT_ATTACHMENT_LIMITS = Object.freeze({
  image: 5 * MB,
  video: 16 * MB,
  audio: 16 * MB,
  document: 100 * MB,
  sticker: 500 * 1024,
})
export const STATIC_STICKER_LIMIT = 100 * 1024

const DOCUMENT_TYPES = new Set([
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/rtf',
  'text/rtf',
  'application/vnd.oasis.opendocument.text',
  'application/vnd.oasis.opendocument.spreadsheet',
  'application/vnd.oasis.opendocument.presentation',
  'text/plain',
  'text/csv',
  'application/zip',
  'application/x-zip-compressed',
])

const MIME_TYPES = Object.freeze({
  'image/jpeg': 'image',
  'image/png': 'image',
  'image/webp': 'sticker',
  'video/mp4': 'video',
  'video/3gpp': 'video',
  'audio/ogg': 'audio',
  'audio/mpeg': 'audio',
  'audio/aac': 'audio',
  'audio/amr': 'audio',
  'audio/mp4': 'audio',
  'audio/x-m4a': 'audio',
  'audio/webm': 'audio',
})
const EXTENSION_TYPES = Object.freeze({
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.mp4': 'video/mp4',
  '.3gp': 'video/3gpp',
  '.ogg': 'audio/ogg',
  '.mp3': 'audio/mpeg',
  '.aac': 'audio/aac',
  '.amr': 'audio/amr',
  '.m4a': 'audio/mp4',
  '.pdf': 'application/pdf',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xls': 'application/vnd.ms-excel',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.ppt': 'application/vnd.ms-powerpoint',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.odt': 'application/vnd.oasis.opendocument.text',
  '.ods': 'application/vnd.oasis.opendocument.spreadsheet',
  '.odp': 'application/vnd.oasis.opendocument.presentation',
  '.rtf': 'application/rtf',
  '.txt': 'text/plain',
  '.csv': 'text/csv',
  '.zip': 'application/zip',
})

export class ChatMediaError extends Error {
  constructor(message, status = 400, code = 'archivo_invalido') {
    super(message)
    this.name = 'ChatMediaError'
    this.status = status
    this.code = code
  }
}

function isAnimatedWebp(data) {
  if (!Buffer.isBuffer(data) || data.length < 20
    || data.toString('ascii', 0, 4) !== 'RIFF'
    || data.toString('ascii', 8, 12) !== 'WEBP') return false
  const declaredEnd = data.readUInt32LE(4) + 8
  if (declaredEnd > data.length || declaredEnd < 12) return false

  let hasAnimation = false
  let hasFrame = false
  for (let offset = 12; offset + 8 <= declaredEnd;) {
    const chunk = data.toString('ascii', offset, offset + 4)
    const length = data.readUInt32LE(offset + 4)
    const next = offset + 8 + length + (length % 2)
    if (next > declaredEnd) return false
    if (chunk === 'ANIM') hasAnimation = true
    if (chunk === 'ANMF') hasFrame = true
    offset = next
  }
  return hasAnimation && hasFrame
}

export function sanitizeChatFilename(value, { hideLongNumbers = false } = {}) {
  let name = String(value || 'archivo')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/[\\/:"*?<>|;]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 180)
  if (hideLongNumbers) {
    name = name.replace(/(?:\+?\d[\s().-]*){9,}\d/g, 'numero-oculto')
  }
  return name || 'archivo'
}

export function validateChatUpload(file, { maxUploadBytes = CHAT_ATTACHMENT_LIMITS.document } = {}) {
  const fileName = sanitizeChatFilename(file?.fileName)
  const declaredType = String(file?.contentType || '').split(';')[0].trim().toLowerCase()
  const extension = fileName.toLowerCase().match(/\.[^.]+$/)?.[0] || ''
  const contentType = !declaredType || declaredType === 'application/octet-stream'
    ? EXTENSION_TYPES[extension] || declaredType
    : declaredType
  const size = Number(file?.data?.byteLength ?? file?.size)
  const type = MIME_TYPES[contentType] || (DOCUMENT_TYPES.has(contentType) ? 'document' : null)

  if (!type) throw new ChatMediaError('Este tipo de archivo no es compatible con WhatsApp.')
  if (type === 'sticker' && contentType !== 'image/webp') {
    throw new ChatMediaError('Los stickers deben ser imágenes WebP.')
  }
  if (!Number.isSafeInteger(size) || size <= 0) {
    throw new ChatMediaError('El archivo está vacío o no se pudo leer.')
  }

  const isAnimatedSticker = type === 'sticker' && isAnimatedWebp(file.data)
  const typeLimit = type === 'sticker' && !isAnimatedSticker
    ? STATIC_STICKER_LIMIT
    : CHAT_ATTACHMENT_LIMITS[type]
  const limit = Math.min(typeLimit, maxUploadBytes)
  if (size > limit) {
    const limitLabel = limit < MB
      ? `${Math.floor(limit / 1024)} KB`
      : `${Math.floor(limit / MB)} MB`
    throw new ChatMediaError(`El archivo supera el límite permitido de ${limitLabel}.`, 413, 'archivo_demasiado_grande')
  }

  return {
    type,
    contentType: contentType === 'audio/x-m4a' ? 'audio/mp4' : contentType,
    fileName,
    size,
    data: file.data,
  }
}

function parameterValue(header, parameter) {
  const match = new RegExp(`(?:^|;)\\s*${parameter}=(?:"([^"]*)"|([^;\\s]*))`, 'i').exec(header)
  return match?.[1] ?? match?.[2] ?? ''
}

export function parseChatMultipart(contentType, body, { maxUploadBytes = CHAT_ATTACHMENT_LIMITS.document } = {}) {
  if (!Buffer.isBuffer(body)) {
    throw new ChatMediaError('No se recibió el archivo. Intenta seleccionarlo de nuevo.')
  }
  if (body.byteLength > maxUploadBytes + 64 * 1024) {
    throw new ChatMediaError('La carga supera el límite permitido.', 413, 'archivo_demasiado_grande')
  }

  const header = String(contentType || '')
  if (!/^multipart\/form-data\b/i.test(header)) {
    throw new ChatMediaError('La solicitud debe incluir un archivo.')
  }
  const boundary = parameterValue(header, 'boundary')
  if (!boundary || boundary.length > 200 || /[\r\n]/.test(boundary)) {
    throw new ChatMediaError('No se pudo leer el límite de la carga.')
  }

  const marker = Buffer.from(`--${boundary}`)
  const fileMarker = Buffer.from('name="file"')
  let cursor = body.indexOf(marker)
  let file = null
  let caption = ''

  while (cursor !== -1) {
    const partStart = cursor + marker.length
    if (body.subarray(partStart, partStart + 2).toString() === '--') break
    const contentStartMarker = Buffer.from('\r\n\r\n')
    const headersEnd = body.indexOf(contentStartMarker, partStart)
    if (headersEnd === -1) throw new ChatMediaError('La carga del archivo está incompleta.')
    const nextBoundary = body.indexOf(marker, headersEnd + contentStartMarker.length)
    if (nextBoundary === -1) throw new ChatMediaError('La carga del archivo está incompleta.')
    let contentEnd = nextBoundary
    if (body.subarray(contentEnd - 2, contentEnd).toString() === '\r\n') contentEnd -= 2

    const headers = body.subarray(partStart, headersEnd).toString('latin1')
    const disposition = headers.split(/\r?\n/).find((line) => /^content-disposition:/i.test(line)) || ''
    const name = parameterValue(disposition, 'name')
    const fileName = parameterValue(disposition, 'filename')
    const data = body.subarray(headersEnd + contentStartMarker.length, contentEnd)

    if (name === 'file' && fileName) {
      if (file) throw new ChatMediaError('Envía un archivo a la vez.')
      const contentHeader = headers.split(/\r?\n/).find((line) => /^content-type:/i.test(line)) || ''
      file = {
        fileName: sanitizeChatFilename(fileName),
        contentType: contentHeader.slice(contentHeader.indexOf(':') + 1).trim() || 'application/octet-stream',
        data,
      }
    } else if (name === 'caption') {
      caption = data.toString('utf8').slice(0, 4000)
    }
    cursor = nextBoundary
  }

  if (!file) throw new ChatMediaError('No se encontró un archivo en la solicitud.')
  return { ...validateChatUpload(file, { maxUploadBytes }), caption }
}

export function attachmentMetadata(attachment, index) {
  const record = attachment && typeof attachment === 'object' ? attachment : {}
  const rawSize = Number(record.file_size ?? record.size)
  const latitude = Number(record.latitude ?? record.lat ?? record.coordinates?.latitude)
  const longitude = Number(record.longitude ?? record.lng ?? record.coordinates?.longitude)
  return {
    index,
    type: String(record.file_type || 'file').toLowerCase(),
    fileName: sanitizeChatFilename(record.filename || record.file_name || record.name),
    contentType: String(record.content_type || record.mime_type || '').slice(0, 120),
    size: Number.isSafeInteger(rawSize) && rawSize >= 0 ? rawSize : null,
    ...(Number.isFinite(latitude) && Number.isFinite(longitude)
      && latitude >= -90 && latitude <= 90 && longitude >= -180 && longitude <= 180
      ? { latitude, longitude }
      : {}),
  }
}

export function attachmentDisposition(fileName, { hideLongNumbers = false } = {}) {
  const safeName = sanitizeChatFilename(fileName, { hideLongNumbers })
    .replace(/[^\x20-\x7E]/g, '_')
    .replace(/["\\]/g, '_')
  return `attachment; filename="${safeName}"; filename*=UTF-8''${encodeURIComponent(sanitizeChatFilename(fileName, { hideLongNumbers }))}`
}
