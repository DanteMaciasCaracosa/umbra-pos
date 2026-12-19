export const CHAT_UPLOAD_LIMITS = {
  image: 5 * 1024 * 1024,
  video: 16 * 1024 * 1024,
  audio: 16 * 1024 * 1024,
  document: 100 * 1024 * 1024,
  sticker: 500 * 1024,
} as const
export const CHAT_STATIC_STICKER_LIMIT = 100 * 1024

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
const EXTENSION_TYPES: Record<string, string> = {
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
  '.webm': 'audio/webm',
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
}

export type ChatUploadKind = keyof typeof CHAT_UPLOAD_LIMITS

export function chatUploadKind(contentType: string): ChatUploadKind | null {
  const mime = contentType.split(';')[0].trim().toLowerCase()
  if (mime === 'image/jpeg' || mime === 'image/png') return 'image'
  if (mime === 'image/webp') return 'sticker'
  if (mime === 'video/mp4' || mime === 'video/3gpp') return 'video'
  if ([
    'audio/ogg', 'audio/mpeg', 'audio/aac', 'audio/amr', 'audio/mp4',
    'audio/x-m4a', 'audio/webm',
  ].includes(mime)) return 'audio'
  if (DOCUMENT_TYPES.has(mime)) return 'document'
  return null
}

export function isAnimatedWebpBytes(bytes: ArrayBuffer | Uint8Array) {
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  if (data.length < 20
    || String.fromCharCode(...data.subarray(0, 4)) !== 'RIFF'
    || String.fromCharCode(...data.subarray(8, 12)) !== 'WEBP') return false
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  const declaredEnd = view.getUint32(4, true) + 8
  if (declaredEnd > data.length || declaredEnd < 12) return false

  let hasAnimation = false
  let hasFrame = false
  for (let offset = 12; offset + 8 <= declaredEnd;) {
    const chunk = String.fromCharCode(...data.subarray(offset, offset + 4))
    const length = view.getUint32(offset + 4, true)
    const next = offset + 8 + length + (length % 2)
    if (next > declaredEnd) return false
    if (chunk === 'ANIM') hasAnimation = true
    if (chunk === 'ANMF') hasFrame = true
    offset = next
  }
  return hasAnimation && hasFrame
}

export async function validateChatUploadFile(
  file: Pick<File, 'name' | 'size' | 'type'> & { arrayBuffer?: () => Promise<ArrayBuffer> },
) {
  const extension = file.name.toLowerCase().match(/\.[^.]+$/)?.[0] || ''
  const kind = chatUploadKind(file.type || EXTENSION_TYPES[extension] || '')
  if (!kind) return 'Este tipo de archivo no se puede enviar por WhatsApp.'
  if (file.size <= 0) return 'El archivo está vacío.'
  const limit = CHAT_UPLOAD_LIMITS[kind]
  if (file.size > limit) {
    const limitMb = Math.max(1, Math.floor(limit / (1024 * 1024)))
    return `El archivo supera el límite de ${limitMb} MB.`
  }
  if (kind === 'sticker' && file.size > CHAT_STATIC_STICKER_LIMIT) {
    let animated = false
    try {
      if (file.arrayBuffer) animated = isAnimatedWebpBytes(await file.arrayBuffer())
    } catch {
      animated = false
    }
    if (!animated) return 'Los stickers estáticos no pueden superar los 100 KB.'
  }
  return null
}

export function chooseVoiceRecordingMimeType(isTypeSupported: (mime: string) => boolean) {
  return ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm']
    .find((mime) => isTypeSupported(mime)) || ''
}

export function voiceRecordingExtension(mime: string) {
  return mime.includes('mp4') ? 'm4a' : mime.includes('ogg') ? 'ogg' : 'webm'
}

export const CHAT_UPLOAD_ACCEPT = [
  'image/jpeg', 'image/png', 'image/webp',
  'video/mp4', 'video/3gpp',
  'audio/ogg', 'audio/mpeg', 'audio/aac', 'audio/amr', 'audio/mp4', 'audio/webm',
  '.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.txt', '.csv', '.zip',
].join(',')
