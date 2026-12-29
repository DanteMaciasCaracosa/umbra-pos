import React, { useCallback, useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { Waitlist } from './Waitlist'
import { ClientSearch } from './ClientSearch'
import { ClientProfile } from './ClientProfile'
import { CitaAdministracionDetalle, CitasAdministracion } from './CitasAdministracion'
import type { CitaAdmin, ChatInboxItem } from '../../types'
import { getMexicoDateKey } from '../../utils/formatting'
import { ChatInbox } from './ChatInbox'
import { ClientChat } from './ClientChat'
import { useChatAttention } from '../../context/ChatAttentionContext'
import { esAdmin } from '../../utils/adminAuth'
import { precargarBandeja } from '../../utils/chatInbox'
import { buscarConversacion } from '../../utils/enlaceChat'

interface CitasProps {
  // Conversación que hay que abrir al entrar (botón del correo «pide un asesor»); se avisa cuando ya se abrió o no se encontró.
  chatDelCorreo?: number | null
  onChatDelCorreo?: () => void
}

export const Citas: React.FC<CitasProps> = ({ chatDelCorreo = null, onChatDelCorreo }) => {
  const admin = esAdmin()
  const [selectedClient, setSelectedClient] = useState<{telefono: string; nombre: string} | null>(null)
  const [selectedAppointment, setSelectedAppointment] = useState<CitaAdmin | null>(null)
  const [section, setSection] = useState<'agenda' | 'clientes' | 'chats'>(chatDelCorreo ? 'chats' : 'agenda')
  const [avisoChat, setAvisoChat] = useState('')
  const [selectedChat, setSelectedChat] = useState<{
    telefono?: string
    citaId?: number
    nombre: string
  } | null>(null)
  const { enabled: chatEnabled, count: chatAttentionCount } = useChatAttention()
  const [agendaDate, setAgendaDate] = useState(() => getMexicoDateKey(Date.now()))
  const [agendaRefreshKey, setAgendaRefreshKey] = useState(0)

  useEffect(() => {
    if (chatEnabled) void precargarBandeja()
  }, [chatEnabled])

  const abrirChat = useCallback((item: ChatInboxItem) => {
    setAvisoChat('')
    setSelectedChat(admin
      ? { telefono: item.telefono, nombre: item.nombre }
      : { citaId: item.citaId, nombre: item.nombre })
  }, [admin])

  useEffect(() => {
    if (!chatDelCorreo) return
    let vigente = true
    buscarConversacion(chatDelCorreo)
      .then((item) => {
        if (!vigente) return
        if (item) abrirChat(item)
        else setAvisoChat('No encontré el chat del correo entre los más recientes. Búscalo aquí.')
      })
      .catch(() => {
        if (vigente) setAvisoChat('No se pudo abrir el chat del correo. Búscalo aquí.')
      })
      .finally(() => {
        if (vigente) onChatDelCorreo?.()
      })
    return () => {
      vigente = false
    }
  }, [abrirChat, chatDelCorreo, onChatDelCorreo])

  if (selectedChat) {
    return (
      <ClientChat
        telefono={selectedChat.telefono}
        citaId={selectedChat.citaId}
        nombre={selectedChat.nombre}
        backLabel="Conversaciones"
        onBack={() => setSelectedChat(null)}
      />
    )
  }

  if (selectedClient) {
    return (
      <ClientProfile
        telefono={selectedClient.telefono}
        nombre={selectedClient.nombre}
        onBack={() => setSelectedClient(null)}
      />
    )
  }

  if (selectedAppointment) {
    return (
      <CitaAdministracionDetalle
        cita={selectedAppointment}
        onBack={() => setSelectedAppointment(null)}
        onViewClient={(telefono, nombre) => {
          if (admin) setSelectedClient({telefono, nombre})
        }}
        onChanged={() => setAgendaRefreshKey((value) => value + 1)}
      />
    )
  }

  return (
    <div className="min-h-full bg-zinc-50 pb-4">
      <header className="border-b border-zinc-200 bg-white px-4 py-4 sm:px-6 sm:py-5">
        <div className="sm:flex sm:items-end sm:justify-between sm:gap-6">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-zinc-900 sm:text-4xl">
              {admin ? 'Clientes y agenda' : 'Agenda y atención'}
            </h1>
            <p className="mt-1 hidden text-sm text-zinc-500 sm:block">
              {admin ? 'Turnos, cola de espera y conversaciones' : 'Agenda, lista de espera y chats autorizados'}
            </p>
          </div>
          <div className={`mt-4 grid gap-1 sm:mt-0 ${chatEnabled ? 'grid-cols-3' : 'grid-cols-2'} rounded-2xl border border-zinc-200 bg-zinc-50 p-1 [&>button]:rounded-xl sm:min-w-[24rem]`} role="group" aria-label="Secciones de citas">
          <button
            type="button"
            aria-pressed={section === 'agenda'}
            onClick={() => setSection('agenda')}
            className={`min-h-11 px-1 py-2 text-xs font-bold sm:text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900 ${section === 'agenda' ? 'bg-zinc-900 text-white' : 'text-zinc-500 hover:bg-white'}`}
          >
            Agenda
          </button>
          <button
            type="button"
            aria-pressed={section === 'clientes'}
            onClick={() => setSection('clientes')}
            className={`min-h-11 px-1 py-2 text-xs font-bold sm:text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900 ${section === 'clientes' ? 'bg-zinc-900 text-white' : 'text-zinc-500 hover:bg-white'}`}
          >
            {admin ? 'Clientes y cola' : 'Lista de espera'}
          </button>
          {chatEnabled && (
            <button
              type="button"
              aria-pressed={section === 'chats'}
              onClick={() => setSection('chats')}
              className={`relative min-h-11 px-1 py-2 text-xs font-bold sm:text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900 ${section === 'chats' ? 'bg-zinc-900 text-white' : 'text-zinc-500 hover:bg-white'}`}
            >
              Chats
              {chatAttentionCount > 0 && (
                <span className="ml-1.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-red-600 px-1 align-middle text-[10px] font-bold text-white">
                  {chatAttentionCount}
                </span>
              )}
            </button>
          )}
          </div>
        </div>
      </header>
      {section === 'agenda' ? (
        <CitasAdministracion
          selectedDate={agendaDate}
          onDateChange={setAgendaDate}
          refreshKey={agendaRefreshKey}
          onSelect={setSelectedAppointment}
          onOpenChat={(cita) => setSelectedChat(admin
            ? { telefono: cita.cliente_telefono || undefined, nombre: cita.cliente_nombre || 'Cliente' }
            : { citaId: cita.id, nombre: cita.cliente_nombre || 'Cliente sin registro' })}
        />
      ) : section === 'chats' ? (
        chatDelCorreo ? (
          <p role="status" className="flex items-center justify-center gap-2 px-4 py-16 text-sm font-semibold text-zinc-500">
            <Loader2 size={18} className="animate-spin" aria-hidden="true" /> Abriendo el chat…
          </p>
        ) : (
          <>
            {avisoChat && (
              <p role="status" className="border-b border-amber-200 bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-900 sm:px-6">
                {avisoChat}
              </p>
            )}
            <ChatInbox onOpen={abrirChat} />
          </>
        )
      ) : (
        <div className={admin ? 'grid items-start gap-5 p-4 sm:p-6 xl:grid-cols-[minmax(0,1.15fr)_minmax(320px,0.85fr)]' : ''}>
          {admin && (
            <section className="min-w-0 overflow-hidden rounded-3xl border border-zinc-200 bg-white">
              <div className="border-b border-zinc-200 px-4 py-4">
                <h2 className="text-base font-bold text-zinc-900 sm:text-lg">Clientes</h2>
                <p className="mt-1 text-sm text-zinc-500">Busca por nombre o teléfono registrado.</p>
              </div>
              <ClientSearch onSelect={(telefono, nombre) => setSelectedClient({telefono, nombre})} />
            </section>
          )}
          <section className={admin ? 'min-w-0 overflow-hidden rounded-3xl border border-zinc-200 bg-white' : ''}>
            {admin && (
              <div className="border-b border-zinc-200 px-4 py-4">
                <h2 className="text-base font-bold text-zinc-900 sm:text-lg">Cola de espera</h2>
                <p className="mt-1 text-sm text-zinc-500">Solicitudes activas y sus horarios.</p>
              </div>
            )}
            <Waitlist />
          </section>
        </div>
      )}
    </div>
  )
}
