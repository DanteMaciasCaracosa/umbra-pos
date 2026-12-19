const PRIVATE_MANAGER_FIELD = /(telefono|phone|whatsapp|telnum|contactnumber|idchatwoot|clientname|customername)/i
const PHONE_CANDIDATE = /(?<!\d)\+?\(?\d[\d ().-]*\d\)?(?!\d)/gu

// UUID y fechas traen muchos dígitos seguidos, pero no son teléfonos.
const NOT_A_PHONE = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|(?<!\d)(?:19|20)\d{2}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?(?!\d))/gi
const IDENTIFIER_KEY = /^(?:id|.*Id|.*Ids|.*_id)$/
const MEXICAN_PHONE = /^(?:52)?1?[2-9]\d{9}$/

// Tapa toda corrida de 10+ dígitos, sin excepciones. Es lo que hacía el filtro
// anterior: sirve para reconocer copias que un panel todavía trae en memoria.
export function maskDigitRuns(value) {
  return String(value).replace(PHONE_CANDIDATE, (candidate) => (
    (candidate.match(/\d/g) || []).length >= 10 ? '[número oculto]' : candidate
  ))
}

export function sanitizeManagerText(value) {
  // split con grupo de captura: las posiciones impares son UUID o fechas.
  return String(value).split(NOT_A_PHONE).map((part, index) => (index % 2 ? part : maskDigitRuns(part))).join('')
}

export function isPrivateManagerField(key) {
  return PRIVATE_MANAGER_FIELD.test(String(key).replace(/[^a-z0-9]/gi, ''))
}

// Un identificador se deja intacto salvo que sea, completo, un teléfono.
function keepsIdentifier(key, value) {
  if (!IDENTIFIER_KEY.test(key) || !['string', 'number'].includes(typeof value)) return false
  return !MEXICAN_PHONE.test(String(value).replace(/[\s().+-]/g, ''))
}

export function sanitizeManagerOutput(value) {
  // Las fechas (y cualquier objeto con toJSON) se limpian tal como viajarán en el JSON;
  // recorrer sus propiedades las convertiría en {} y el gerente vería «Invalid Date».
  if (value && typeof value === 'object' && typeof value.toJSON === 'function') {
    return sanitizeManagerOutput(value.toJSON())
  }
  if (typeof value === 'string') return sanitizeManagerText(value)
  if (typeof value === 'number') {
    // Marcas de tiempo en milisegundos (años 2001 a 2096).
    if (Number.isInteger(value) && value >= 1e12 && value < 4e12) return value
    return sanitizeManagerText(String(value)) === String(value) ? value : '[número oculto]'
  }
  if (Array.isArray(value)) return value.map(sanitizeManagerOutput)
  if (!value || typeof value !== 'object') return value

  const clean = {}
  for (const [key, item] of Object.entries(value)) {
    if (isPrivateManagerField(key)) continue
    clean[key] = keepsIdentifier(key, item) ? item : sanitizeManagerOutput(item)
  }
  return clean
}

function sanitizedHeaderValue(name, value) {
  if (Array.isArray(value)) return value.map((item) => sanitizedHeaderValue(name, item))
  if (typeof value !== 'string') return value
  return sanitizeManagerText(value)
}

export function sanitizeManagerResponse(req, res, next) {
  if (req.adminRol !== 'gerente') return next()

  const originalJson = res.json.bind(res)
  res.json = (body) => originalJson(sanitizeManagerOutput(body))

  const originalSet = res.set.bind(res)
  const setSanitized = (field, value) => {
    if (typeof field === 'object' && field !== null) {
      const headers = Object.fromEntries(Object.entries(field).map(([name, item]) => [
        name, sanitizedHeaderValue(name, item),
      ]))
      return originalSet(headers)
    }
    return originalSet(field, sanitizedHeaderValue(field, value))
  }
  res.set = setSanitized
  res.header = setSanitized

  const originalSetHeader = res.setHeader.bind(res)
  res.setHeader = (name, value) => originalSetHeader(name, sanitizedHeaderValue(name, value))

  return next()
}

export function sanitizeManagerRequest(req, _res, next) {
  if (req.adminRol === 'gerente' && req.body && typeof req.body === 'object') {
    req.body = sanitizeManagerOutput(req.body)
  }
  return next()
}
