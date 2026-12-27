// Rutas del chat con clientes. Se montan dentro del router /api/admin, que ya
// valida el PIN y calcula el rol; aquí cada ruta exige además su permiso.
// No importa express: recibe cualquier router con get/post (útil en pruebas).
import { Readable } from 'node:stream'
import { PERMISSIONS, requirePermission } from './auth.js'
import { ChatError } from './chat-service.js'
import { ChatwootError } from './chatwoot-client.js'
import { ChatMediaError, attachmentDisposition, parseChatMultipart } from './chat-media.js'

export function chatErrorResponse(error) {
  if (error instanceof ChatMediaError) {
    return { status: error.status, body: { error: error.message, code: error.code } }
  }
  if (error instanceof ChatError) {
    if (error.code === 'fuera_de_ventana') {
      return {
        status: error.status,
        body: {
          error_code: 'fuera_de_ventana',
          ventana: error.details?.ventana ?? null,
          error: error.message,
        },
      }
    }
    return { status: error.status, body: { error: error.message, ...(error.code ? { code: error.code } : {}) } }
  }
  if (error instanceof ChatwootError) {
    if (error.status === 503) return { status: 503, body: { error: 'El chat aún no está configurado en el servidor.' } }
    if (error.status === 404) return { status: 404, body: { error: 'No se encontró la conversación en Chatwoot.' } }
    return { status: 502, body: { error: 'No se pudo conectar con Chatwoot. Intenta de nuevo en unos segundos.' } }
  }
  return { status: 500, body: { error: 'Error interno del chat.' } }
}

export function registerChatRoutes(router, service, {
  logger = console,
  eventBroker,
  uploadParser = (_req, _res, next) => next(),
  maxUploadBytes,
} = {}) {
  const handle = (label, fn) => async (req, res) => {
    try {
      return res.json(await fn(req))
    } catch (error) {
      const { status, body } = chatErrorResponse(error)
      if (status >= 500) logger.error(`${label} error:`, error?.code || error?.name || 'error')
      return res.status(status).json(body)
    }
  }
  const canRead = requirePermission(PERMISSIONS.CHAT_READ)
  const canReply = requirePermission(PERMISSIONS.CHAT_REPLY)
  const streamAttachment = async (req, res, serviceCall) => {
    try {
      const { response, metadata } = await serviceCall()
      const remoteType = response.headers?.get?.('content-type') || metadata.contentType || 'application/octet-stream'
      const safeType = /^(image\/(?:jpeg|png|webp)|video\/(?:mp4|3gpp)|audio\/(?:ogg|mpeg|aac|amr|mp4|x-m4a)|application\/(?:pdf|msword|vnd\.|zip|x-zip)|text\/(?:plain|csv))\b/i
        .test(remoteType) ? remoteType : 'application/octet-stream'
      const headers = {
        'Content-Type': safeType,
        'Content-Disposition': attachmentDisposition(metadata.fileName, { hideLongNumbers: req.adminRol === 'gerente' }),
        'X-Content-Type-Options': 'nosniff',
      }
      const rangeHeaders = ['accept-ranges', 'content-range', 'content-length']
      for (const name of rangeHeaders) {
        const value = response.headers?.get?.(name)
        if (value && /^[\w/;= -]+$/.test(value)) headers[name] = value
      }
      res.status(response.status).set(headers)
      if (!response.body) return res.end()
      const stream = typeof response.body.getReader === 'function'
        ? Readable.fromWeb(response.body)
        : response.body
      stream.on('error', () => {
        if (res.headersSent) res.destroy()
        else res.status(502).json({ error: 'No se pudo transferir el archivo.' })
      })
      return stream.pipe(res)
    } catch (error) {
      const { status, body } = chatErrorResponse(error)
      if (status >= 500) logger.error('GET archivo de chat error:', error?.code || error?.name || 'error')
      return res.status(status).json(body)
    }
  }

  router.get('/chat/eventos', canRead, async (req, res) => {
    res.status(200).set({
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    })
    res.flushHeaders?.()
    res.write(': conectado\n\n')
    res.write(`event: chat\ndata: ${JSON.stringify({
      tipo: eventBroker?.configured ? 'canal_listo' : 'canal_sin_webhook',
      at: new Date().toISOString(),
    })}\n\n`)

    let active = true
    const timers = new Set()
    const send = (event) => {
      if (!active) return
      try {
        res.write(`event: chat\ndata: ${JSON.stringify(event)}\n\n`)
      } catch {
        cleanup()
      }
    }
    const cleanup = () => {
      if (!active) return
      active = false
      clearInterval(ping)
      for (const timer of timers) clearTimeout(timer)
      timers.clear()
      unsubscribe?.()
    }
    const unsubscribe = eventBroker?.subscribe(async (event) => {
      if (req.adminRol === 'gerente') {
        const access = await service.managerAppointmentForConversation(event.conversationId)
        if (access) {
          send({ tipo: event.type, citaId: access.citaId, at: event.at })
        }
        return
      }
      send({ tipo: event.type, conversationId: event.conversationId, at: event.at })
    })
    const ping = setInterval(() => {
      if (active) res.write(': ping\n\n')
    }, 25_000)
    ping.unref?.()
    res.on?.('close', cleanup)

    if (active && req.adminRol === 'gerente') {
      try {
        const current = await service.inbox({ role: 'gerente', page: 1 })
        for (const item of current.items) {
          const closesAt = Date.parse(item.ventanaHasta || '')
          if (!Number.isFinite(closesAt)) continue
          const timer = setTimeout(() => {
            timers.delete(timer)
            send({ tipo: 'ventana_cerrada', citaId: item.citaId, at: new Date().toISOString() })
          }, Math.max(0, closesAt - Date.now() + 1))
          timers.add(timer)
        }
      } catch {
        // La consulta periódica mantiene la bandeja disponible si falla el stream.
      }
    }
  })
  router.get('/chat', canRead, handle('GET /chat', (req) => service.inbox({
    page: req.query?.page,
    query: req.query?.q,
    filter: req.query?.filtro,
    role: req.adminRol,
    fresh: req.query?.fresco === '1',
  })))
  router.get('/chat/atencion', canRead, handle('GET /chat/atencion', () => service.attentionSummary()))
  router.get('/chat/atencion/citas', canRead, handle('GET /chat/atencion/citas', (req) =>
    service.appointmentAttentionSummary({ role: req.adminRol })))
  router.post('/chat/cita/:citaId/atendida', canReply, handle('POST /chat/cita/:citaId/atendida', (req) =>
    service.markAppointmentAttended(req.params.citaId, { role: req.adminRol })))
  router.delete('/chat/cita/:citaId/atendida', canReply, handle('DELETE /chat/cita/:citaId/atendida', (req) =>
    service.undoAppointmentAttended(req.params.citaId, { role: req.adminRol })))
  router.get('/chat/cita/:citaId', canRead, handle('GET /chat/cita/:citaId', (req) =>
    service.getChatByAppointment(req.params.citaId, { before: req.query?.before, role: req.adminRol })))
  router.post('/chat/cita/:citaId/mensajes', canReply, handle('POST /chat/cita/:citaId/mensajes', (req) =>
    service.sendReplyByAppointment(req.params.citaId, {
      content: req.body?.content,
      role: req.adminRol,
    })))
  router.post('/chat/cita/:citaId/archivos', canReply, uploadParser, handle(
    'POST /chat/cita/:citaId/archivos',
    (req) => {
      const parsed = parseChatMultipart(req.get?.('content-type') || req.headers?.['content-type'], req.body, {
        maxUploadBytes,
      })
      return service.sendAttachmentByAppointment(req.params.citaId, {
        content: parsed.caption,
        file: parsed,
        role: req.adminRol,
      })
    },
  ))
  router.get('/chat/cita/:citaId/adjuntos/:messageId/:attachmentIndex', canRead, (req, res) =>
    streamAttachment(req, res, () => service.getChatAttachmentByAppointment(
      req.params.citaId,
      req.params.messageId,
      req.params.attachmentIndex,
      { role: req.adminRol, range: req.get?.('range') },
    )))
  router.post('/chat/:telefono/archivos', canReply, uploadParser, handle(
    'POST /chat/:telefono/archivos',
    (req) => {
      if (req.adminRol !== 'admin') throw new ChatError('Esta ruta solo está disponible para administración.', 403)
      const parsed = parseChatMultipart(req.get?.('content-type') || req.headers?.['content-type'], req.body, {
        maxUploadBytes,
      })
      return service.sendAttachmentReply({
        telefono: req.params.telefono,
        content: parsed.caption,
        file: parsed,
        role: req.adminRol,
      })
    },
  ))
  router.get('/chat/:telefono/adjuntos/:messageId/:attachmentIndex', canRead, (req, res) =>
    streamAttachment(req, res, () => service.getChatAttachment(
      req.params.telefono,
      req.params.messageId,
      req.params.attachmentIndex,
      { role: req.adminRol, range: req.get?.('range') },
    )))
  router.post('/chat/:conversationId/atendida', canReply, handle('POST /chat/:conversationId/atendida', (req) =>
    service.markConversationAttended(req.params.conversationId, { role: req.adminRol })))
  router.delete('/chat/:conversationId/atendida', canReply, handle('DELETE /chat/:conversationId/atendida', (req) =>
    service.undoConversationAttended(req.params.conversationId, { role: req.adminRol })))
  router.get('/chat/:telefono', canRead, handle('GET /chat/:telefono', (req) =>
    service.getChat(req.params.telefono, { before: req.query?.before, role: req.adminRol })))
  router.post('/chat/:telefono/mensajes', canReply, handle('POST /chat/:telefono/mensajes', (req) =>
    service.sendReply({ telefono: req.params.telefono, content: req.body?.content, role: req.adminRol })))
}
