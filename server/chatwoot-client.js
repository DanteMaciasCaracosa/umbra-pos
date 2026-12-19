// Cliente mínimo de la API de Chatwoot. Solo lo usa el servidor: el navegador
// nunca habla directo con Chatwoot ni conoce el token.

export class ChatwootError extends Error {
  constructor(message, status = 502) {
    super(message)
    this.name = 'ChatwootError'
    this.status = status
  }
}

export function createChatwootClient({
  baseUrl,
  attachmentPublicUrl,
  accountId,
  token,
  fetchImpl = globalThis.fetch,
  timeoutMs = 10000,
} = {}) {
  const root = `${String(baseUrl || '').replace(/\/+$/, '')}/api/v1/accounts/${encodeURIComponent(String(accountId || ''))}`
  const internalOrigin = new URL(String(baseUrl || 'http://localhost')).origin
  const allowedAttachmentHosts = new Set([
    new URL(internalOrigin).host.toLowerCase(),
    ...(attachmentPublicUrl ? [new URL(attachmentPublicUrl).host.toLowerCase()] : []),
  ])

  async function request(path, { method = 'GET', query, body } = {}) {
    if (!token) throw new ChatwootError('El chat no está configurado en el servidor (falta CHATWOOT_API_TOKEN).', 503)
    const params = new URLSearchParams()
    for (const [key, value] of Object.entries(query || {})) {
      if (value !== undefined && value !== null && value !== '') params.set(key, String(value))
    }
    const queryString = params.toString()
    const url = `${root}${path}${queryString ? `?${queryString}` : ''}`
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    let response
    const isFormData = typeof FormData !== 'undefined' && body instanceof FormData
    try {
      response = await fetchImpl(url, {
        method,
        headers: {
          ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
          Accept: 'application/json',
          api_access_token: token,
        },
        body: body === undefined ? undefined : isFormData ? body : JSON.stringify(body),
        signal: controller.signal,
      })
    } catch (error) {
      throw new ChatwootError(`No se pudo conectar con Chatwoot: ${error?.name === 'AbortError' ? 'tiempo agotado' : error?.message}`)
    } finally {
      clearTimeout(timer)
    }
    let data = null
    try {
      data = await response.json()
    } catch {
      data = null
    }
    if (!response.ok) {
      const status = response.status === 404 ? 404 : 502
      throw new ChatwootError(`Chatwoot respondió ${response.status} en ${method} ${path}`, status)
    }
    return data
  }

  const listOf = (data) => (Array.isArray(data?.payload) ? data.payload : Array.isArray(data) ? data : [])

  return {
    configured: Boolean(token),
    request,
    async searchContacts(q) {
      return listOf(await request('/contacts/search', { query: { q, include_contacts: true } }))
    },
    async getContact(id) {
      const data = await request(`/contacts/${encodeURIComponent(String(id))}`)
      return data?.payload && !Array.isArray(data.payload) ? data.payload : data
    },
    async contactConversations(contactId) {
      return listOf(await request(`/contacts/${encodeURIComponent(String(contactId))}/conversations`))
    },
    async getConversation(conversationId) {
      return request(`/conversations/${encodeURIComponent(String(conversationId))}`)
    },
    async listMessages(conversationId, { before } = {}) {
      return listOf(await request(`/conversations/${encodeURIComponent(String(conversationId))}/messages`, {
        query: { before },
      }))
    },
    async listConversations({ inboxId, page = 1 } = {}) {
      const data = await request('/conversations', {
        query: { status: 'all', assignee_type: 'all', page, inbox_id: inboxId, sort_by: 'last_activity_at_desc' },
      })
      return Array.isArray(data?.data?.payload) ? data.data.payload : listOf(data)
    },
    // Mensaje de agente humano: saliente, público y SIN umbra_bot, para que el
    // flujo de n8n lo trate igual que una respuesta escrita en Chatwoot y
    // pause al bot.
    async sendAgentMessage(conversationId, content, { attachments = [] } = {}) {
      if (!Array.isArray(attachments) || attachments.length === 0) {
        return request(`/conversations/${encodeURIComponent(String(conversationId))}/messages`, {
          method: 'POST',
          body: { content, message_type: 'outgoing', private: false, content_type: 'text' },
        })
      }
      const form = new FormData()
      form.append('content', String(content || ''))
      form.append('message_type', 'outgoing')
      form.append('private', 'false')
      form.append('content_type', 'text')
      for (const attachment of attachments) {
        const blob = new Blob([attachment.data], { type: attachment.contentType })
        form.append('attachments[]', blob, attachment.fileName)
      }
      return request(`/conversations/${encodeURIComponent(String(conversationId))}/messages`, {
        method: 'POST',
        body: form,
      })
    },
    async fetchAttachment(sourceUrl, { range } = {}) {
      if (!token) throw new ChatwootError('El chat no está configurado en el servidor.', 503)
      const url = new URL(String(sourceUrl || ''), internalOrigin)
      if (!['http:', 'https:'].includes(url.protocol)
        || !allowedAttachmentHosts.has(url.host.toLowerCase())
        || url.username
        || url.password) {
        throw new ChatwootError('El adjunto no está disponible desde un origen permitido.', 400)
      }
      // Si Chatwoot devuelve un dominio público configurado, usa el host interno
      // de la API para que el archivo no salga de la red privada del servidor.
      url.protocol = new URL(internalOrigin).protocol
      url.host = new URL(internalOrigin).host
      if (range && !/^bytes=\d*-\d*$/.test(String(range))) {
        throw new ChatwootError('El rango solicitado no es válido.', 400)
      }
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), timeoutMs)
      let response
      try {
        response = await fetchImpl(url.href, {
          method: 'GET',
        headers: {
          Accept: '*/*',
          api_access_token: token,
          ...(range ? { Range: range } : {}),
        },
        redirect: 'manual',
        signal: controller.signal,
        })
      } catch (error) {
        throw new ChatwootError(`No se pudo obtener el adjunto${error?.name === 'AbortError' ? ' a tiempo' : ''}.`)
      } finally {
        clearTimeout(timer)
      }
      if (!response.ok && response.status !== 206) {
        throw new ChatwootError('Chatwoot no pudo entregar el adjunto.', response.status === 404 ? 404 : 502)
      }
      return response
    },
  }
}
