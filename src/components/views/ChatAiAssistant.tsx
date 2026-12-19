import React, { useEffect, useRef, useState } from 'react'
import { ArrowLeft, Check, Loader2, Sparkles, X } from 'lucide-react'
import {
  solicitarAyudaIA,
  type ChatAiAction,
  type ChatAiTone,
  type ChatReference,
} from '../../utils/adminApi'

interface ChatAiAssistantProps {
  reference: ChatReference
  text: string
  onUse: (text: string) => void
}

const TONES: ChatAiTone[] = ['Profesional', 'Casual', 'Directo', 'Seguro', 'Amable']

const ACTIONS: Array<{ action: ChatAiAction; label: string; description: string }> = [
  { action: 'mejorar', label: 'Mejorar respuesta', description: 'Más clara y natural, con el mismo sentido.' },
  { action: 'tono', label: 'Cambiar tono', description: 'Elige cómo quieres que suene.' },
  { action: 'corregir', label: 'Corregir ortografía', description: 'Corrige sin reescribir.' },
  { action: 'sugerir', label: 'Sugerir una respuesta', description: 'Propone un borrador con el contexto del chat.' },
  { action: 'resumir', label: 'Resumir la conversación', description: 'Muestra un resumen sin tocar tu borrador.' },
  { action: 'preguntar', label: 'Preguntar a la IA', description: 'Pide un cambio con tus propias palabras.' },
]

interface ResultState {
  action: ChatAiAction
  text: string
  remaining: number
}

export const ChatAiAssistant: React.FC<ChatAiAssistantProps> = ({ reference, text, onUse }) => {
  const dialog = useRef<HTMLDialogElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const closeButton = useRef<HTMLButtonElement>(null)
  const questionField = useRef<HTMLTextAreaElement>(null)
  const resultHeading = useRef<HTMLHeadingElement>(null)
  const [open, setOpen] = useState(false)
  const [action, setAction] = useState<ChatAiAction | null>(null)
  const [tone, setTone] = useState<ChatAiTone>('Casual')
  const [question, setQuestion] = useState('')
  const [result, setResult] = useState<ResultState | null>(null)
  const [editedResult, setEditedResult] = useState('')
  const [editing, setEditing] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const element = dialog.current
    if (!element || !open) return
    if (!element.open) element.showModal()
    closeButton.current?.focus()
  }, [open])

  useEffect(() => {
    if (action === 'preguntar' && !result) questionField.current?.focus()
    if (result) resultHeading.current?.focus()
  }, [action, result])

  const openAssistant = () => {
    setAction(null)
    setQuestion('')
    setResult(null)
    setEditing(false)
    setError('')
    setOpen(true)
  }

  const closeAssistant = () => {
    if (dialog.current?.open) dialog.current.close()
    else setOpen(false)
    setLoading(false)
    setError('')
  }

  const runAction = async (selected: ChatAiAction, selectedTone?: ChatAiTone) => {
    setLoading(true)
    setError('')
    try {
      const response = await solicitarAyudaIA(reference, {
        accion: selected,
        ...(selected === 'tono' ? { tono: selectedTone || tone } : {}),
        ...(selected === 'mejorar' || selected === 'tono' || selected === 'corregir' || selected === 'preguntar'
          ? { texto: text }
          : {}),
        ...(selected === 'preguntar' ? { pregunta: question.trim() } : {}),
      })
      setResult({ action: selected, text: response.resultado, remaining: response.restantes })
      setEditedResult(response.resultado)
      setEditing(false)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo pedir ayuda para redactar.')
    } finally {
      setLoading(false)
    }
  }

  const useResult = () => {
    if (!result || result.action === 'resumir') return
    onUse(editing ? editedResult : result.text)
    closeAssistant()
  }

  const discardResult = () => {
    setResult(null)
    setEditing(false)
    setAction(null)
    setError('')
  }

  const onDialogClose = () => {
    setOpen(false)
    trigger.current?.focus()
  }

  const isSummary = result?.action === 'resumir'

  return (
    <>
      <button
        ref={trigger}
        type="button"
        onClick={openAssistant}
        aria-label="Abrir ayuda para redactar"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls="chat-ai-assistant"
        className="rounded-xl inline-flex h-11 min-w-11 items-center justify-center gap-2 border border-red-600 px-3 text-sm font-bold text-red-800 hover:bg-red-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900"
      >
        <Sparkles className="h-4 w-4" aria-hidden="true" />
        <span className="hidden sm:inline">Ayuda para redactar</span>
        <span className="sm:hidden">IA</span>
      </button>

      <dialog
        ref={dialog}
        id="chat-ai-assistant"
        onClose={onDialogClose}
        onClick={(event) => {
          if (event.target === event.currentTarget) closeAssistant()
        }}
        aria-modal="true"
        aria-labelledby="chat-ai-title"
        className="rounded-t-3xl sm:rounded-3xl fixed inset-x-0 top-auto bottom-0 m-0 max-h-[88dvh] w-full max-w-none overflow-y-auto border border-zinc-300 bg-white p-0 text-zinc-950 shadow-xl backdrop:bg-zinc-950/55 sm:inset-x-auto sm:bottom-24 sm:right-6 sm:w-[min(25rem,calc(100vw-3rem))]"
      >
        <div className="border-t-4 border-red-600 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-4 sm:pb-4">
          <div className="mb-3 flex items-start gap-3">
            {action && !result && (
              <button
                type="button"
                onClick={() => { setAction(null); setError('') }}
                aria-label="Volver a las opciones"
                className="rounded-xl inline-flex min-h-11 min-w-11 items-center justify-center border border-zinc-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-zinc-900"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
            <div className="min-w-0 flex-1">
              <h2 id="chat-ai-title" className="text-base font-bold">
                {isSummary ? 'Resumen de la conversación' : result ? 'Vista previa' : 'Ayuda para redactar'}
              </h2>
              <p className="mt-1 text-sm leading-5 text-zinc-600">
                {isSummary
                  ? 'El resumen no cambia el texto que estás escribiendo.'
                  : result
                    ? `Te quedan ${result.remaining} usos hoy.`
                    : 'La IA prepara un borrador; tú decides si lo usas.'}
              </p>
            </div>
            <button
              ref={closeButton}
              type="button"
              onClick={closeAssistant}
              aria-label="Cerrar ayuda para redactar"
              className="inline-flex min-h-11 min-w-11 items-center justify-center text-zinc-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-zinc-900"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>

          {error && (
            <p role="alert" className="rounded-xl mb-3 border-l-4 border-red-600 bg-red-50 px-3 py-2 text-sm font-semibold text-red-800">
              {error}
            </p>
          )}

          {loading ? (
            <p role="status" aria-live="polite" aria-busy="true" className="flex min-h-24 items-center justify-center gap-2 text-sm font-semibold text-zinc-700">
              <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
              Preparando una propuesta…
            </p>
          ) : result ? (
            <section aria-live="polite" className="space-y-3">
              <h3 ref={resultHeading} tabIndex={-1} className="sr-only">
                {isSummary ? 'Resumen listo' : 'Borrador listo'}
              </h3>
              {editing && !isSummary ? (
                <div>
                  <label htmlFor="chat-ai-edit" className="mb-1 block text-sm font-semibold">Edita la propuesta</label>
                  <textarea
                    id="chat-ai-edit"
                    value={editedResult}
                    onChange={(event) => setEditedResult(event.target.value)}
                    maxLength={4000}
                    rows={5}
                    className="rounded-xl min-h-32 w-full resize-y border border-zinc-400 px-3 py-2 text-base leading-6 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-zinc-900"
                  />
                </div>
              ) : (
                <div className="rounded-xl max-h-[45dvh] overflow-y-auto border-l-4 border-red-600 bg-zinc-100 px-3 py-3">
                  <p className="whitespace-pre-wrap break-words text-sm leading-6">
                    {result.text}
                  </p>
                </div>
              )}
              <div className="flex flex-wrap justify-end gap-2 pt-1">
                {isSummary ? (
                  <button
                    type="button"
                    onClick={closeAssistant}
                    className="rounded-xl min-h-11 border border-zinc-400 px-4 text-sm font-bold hover:bg-zinc-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900"
                  >
                    Cerrar resumen
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={discardResult}
                      className="rounded-xl min-h-11 border border-zinc-400 px-4 text-sm font-bold hover:bg-zinc-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900"
                    >
                      Descartar
                    </button>
                    {!editing && (
                      <button
                        type="button"
                        onClick={() => { setEditedResult(result.text); setEditing(true) }}
                        className="rounded-xl min-h-11 border border-zinc-400 px-4 text-sm font-bold hover:bg-zinc-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900"
                      >
                        Editar
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={useResult}
                      disabled={editing && !editedResult.trim()}
                      className="rounded-xl inline-flex min-h-11 items-center gap-2 bg-zinc-950 px-4 text-sm font-bold text-white hover:bg-zinc-800 disabled:opacity-45 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900"
                    >
                      <Check className="h-4 w-4" aria-hidden="true" />
                      Usar
                    </button>
                  </>
                )}
              </div>
            </section>
          ) : action === 'tono' ? (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {TONES.map((item) => (
                <button
                  key={item}
                  type="button"
                  onClick={() => { setTone(item); void runAction('tono', item) }}
                  disabled={loading || !text.trim()}
                  className="rounded-xl min-h-11 border border-zinc-300 px-3 text-left text-sm font-bold hover:border-red-600 hover:bg-red-50 disabled:opacity-45 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900"
                >
                  {item}
                </button>
              ))}
              {!text.trim() && <p className="text-sm text-zinc-600 sm:col-span-2">Escribe una respuesta para cambiar su tono.</p>}
            </div>
          ) : action === 'preguntar' ? (
            <form
              className="space-y-3"
              onSubmit={(event) => { event.preventDefault(); void runAction('preguntar') }}
            >
              <label htmlFor="chat-ai-question" className="block text-sm font-semibold">¿Qué quieres cambiar?</label>
              <textarea
                ref={questionField}
                id="chat-ai-question"
                value={question}
                onChange={(event) => setQuestion(event.target.value)}
                maxLength={1000}
                rows={3}
                placeholder="Por ejemplo: hazlo más corto"
                className="rounded-xl min-h-24 w-full resize-y border border-zinc-400 px-3 py-2 text-base leading-6 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-zinc-900"
              />
              <button
                type="submit"
                disabled={!question.trim() || loading}
                className="rounded-xl inline-flex min-h-11 w-full items-center justify-center gap-2 bg-zinc-950 px-4 text-sm font-bold text-white hover:bg-zinc-800 disabled:opacity-45 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900"
              >
                <Sparkles className="h-4 w-4" aria-hidden="true" />
                Preguntar
              </button>
            </form>
          ) : (
            <div className="divide-y divide-zinc-200 border-y border-zinc-200">
              {ACTIONS.map(({ action: item, label, description }) => (
                <button
                  key={item}
                  type="button"
                  onClick={() => {
                    setAction(item)
                    if (item !== 'tono' && item !== 'preguntar') void runAction(item)
                  }}
                  disabled={loading || (['mejorar', 'corregir'].includes(item) && !text.trim())}
                  className="flex min-h-14 w-full flex-col justify-center py-2 text-left disabled:opacity-45 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900"
                >
                  <span className="text-sm font-bold">{label}</span>
                  <span className="text-xs leading-5 text-zinc-600">{description}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </dialog>
    </>
  )
}
