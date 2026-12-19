import { PERMISSIONS, requirePermission } from './auth.js'
import { AiAssistantError } from './ai-assistant.js'
import { chatErrorResponse } from './chat-routes.js'
import { ChatError } from './chat-service.js'

export function registerAiRoutes(router, { chatService, assistant, logger = console } = {}) {
  const canReply = requirePermission(PERMISSIONS.CHAT_REPLY)
  const run = async (req, res, resolveConversation) => {
    try {
      const view = await resolveConversation()
      const result = await assistant.run({
        role: req.adminRol,
        action: req.body?.accion,
        tone: req.body?.tono,
        text: req.body?.texto,
        question: req.body?.pregunta,
        conversation: view.messages,
        sensitiveNames: [view.cliente?.nombre],
        conversationId: view.conversation?.id,
        citaId: view.citaId,
      })
      return res.json(result)
    } catch (error) {
      if (error instanceof ChatError) {
        const response = chatErrorResponse(error)
        return res.status(response.status).json(response.body)
      }
      if (error instanceof AiAssistantError) {
        return res.status(error.status).json({ error: error.message, code: error.code })
      }
      logger.error('No se pudo usar el asistente de redacción.')
      return res.status(502).json({
        error: 'No pude usar el asistente ahora. Intenta de nuevo en unos segundos.',
        code: 'ia_error',
      })
    }
  }

  router.post('/chat/cita/:citaId/ia', canReply, (req, res) => run(
    req,
    res,
    () => chatService.getChatByAppointment(req.params.citaId, { role: req.adminRol }),
  ))
  router.post('/chat/:telefono/ia', canReply, (req, res) => {
    if (req.adminRol !== 'admin') {
      return res.status(403).json({ error: 'Esta función solo está disponible para administración.' })
    }
    return run(req, res, () => chatService.getChat(req.params.telefono, { role: req.adminRol }))
  })
}
