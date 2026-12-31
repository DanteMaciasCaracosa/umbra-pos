import React, { Suspense, lazy, useCallback, useEffect, useState } from 'react'
import { PosProvider, usePos } from './context/PosContext'
import { PinAuth } from './components/Auth/PinAuth'
import { LoadingScreen } from './components/LoadingScreen'
import { BottomTabs, Tab } from './components/Navigation/BottomTabs'
import { CajaHoy } from './components/views/CajaHoy'
import { Dashboard } from './components/views/Dashboard'
import { Citas } from './components/views/Citas'
import { Barberos } from './components/views/Barberos'
import { Registros } from './components/views/Registros'
import { ChatAttentionProvider, useChatAttention } from './context/ChatAttentionContext'
import { BotFallosProvider, useBotFallos } from './context/BotFallosContext'
import { BotFallos } from './components/views/BotFallos'
import { clearAdminPin, getHorarioGerente, getRol, esAdmin } from './utils/adminAuth'
import { tiempoRestanteGerente } from './utils/gerente'
import { leerEnlaceChat } from './utils/enlaceChat'
import type { EstadoFueraDeHorario } from './utils/gerente'
import { guardarDiseno, leerDiseno, type Diseno } from './nuevo/diseno'
import { LimiteNuevo } from './nuevo/LimiteNuevo'
import { Preparando } from './nuevo/Acceso'

// Solo lo descarga el administrador: el gerente sigue con las pantallas de siempre.
const AppNueva = lazy(() => import('./nuevo/AppNueva'))

const AppContent: React.FC = () => {
  const { isAuthenticated, isStateReady, setIsAuthenticated, navHidden, syncError, retrySync } = usePos()
  const [horarioBloqueado, setHorarioBloqueado] = useState<EstadoFueraDeHorario | null>(null)
  const [avisoCierre, setAvisoCierre] = useState(false)

  useEffect(() => {
    if (!isAuthenticated || getRol() !== 'gerente') {
      setAvisoCierre(false)
      return
    }
    const horario = getHorarioGerente()
    if (!horario) return

    const remaining = tiempoRestanteGerente(horario)
    if (remaining === null) return
    const cerrarSesion = () => {
      setHorarioBloqueado({
        abre: horario.abre,
        cierra: horario.cierra,
        reabreEn: horario.reabreEn,
        servidorAhora: horario.cierraEn,
      })
      setAvisoCierre(false)
      clearAdminPin()
      setIsAuthenticated(false)
    }
    const revisarCierre = () => {
      const restante = tiempoRestanteGerente(horario)
      if (restante === null) return
      if (restante <= 0) cerrarSesion()
      else if (restante <= 5 * 60 * 1000) setAvisoCierre(true)
    }
    if (remaining <= 0) {
      cerrarSesion()
      return
    }

    const cierreTimer = window.setTimeout(cerrarSesion, remaining)
    if (remaining <= 5 * 60 * 1000) setAvisoCierre(true)
    const avisoTimer = remaining <= 5 * 60 * 1000
      ? null
      : window.setTimeout(() => setAvisoCierre(true), remaining - 5 * 60 * 1000)
    document.addEventListener('visibilitychange', revisarCierre)
    return () => {
      window.clearTimeout(cierreTimer)
      if (avisoTimer !== null) window.clearTimeout(avisoTimer)
      document.removeEventListener('visibilitychange', revisarCierre)
    }
  }, [isAuthenticated, setIsAuthenticated])

  useEffect(() => {
    const alCerrarHorario = (event: Event) => {
      const detail = (event as CustomEvent<EstadoFueraDeHorario>).detail
      if (detail) setHorarioBloqueado(detail)
      setAvisoCierre(false)
      clearAdminPin()
      setIsAuthenticated(false)
    }
    window.addEventListener('umbra:gerente-fuera-de-horario', alCerrarHorario)
    return () => window.removeEventListener('umbra:gerente-fuera-de-horario', alCerrarHorario)
  }, [setIsAuthenticated])

  if (!isAuthenticated) {
    return (
      <PinAuth
        onAuthSuccess={() => {
          setHorarioBloqueado(null)
          setIsAuthenticated(true)
        }}
        horarioBloqueado={horarioBloqueado}
      />
    )
  }

  if (!isStateReady) {
    return esAdmin() && leerDiseno() === 'nuevo' ? <Preparando /> : <LoadingScreen />
  }

  // El punto rojo del chat se consulta solo con sesión iniciada.
  return (
    <ChatAttentionProvider>
      <BotFallosProvider>
        <ConDiseno
          navHidden={navHidden}
          syncError={syncError}
          retrySync={retrySync}
          avisoCierre={avisoCierre}
        />
      </BotFallosProvider>
    </ChatAttentionProvider>
  )
}

interface LayoutProps {
  navHidden: boolean
  syncError: string | null
  retrySync: () => void
  avisoCierre: boolean
  /** Solo el administrador puede pasar al diseño nuevo. */
  alNuevo?: () => void
}

const ConDiseno: React.FC<LayoutProps> = (props) => {
  const admin = esAdmin()
  const [diseno, setDiseno] = useState<Diseno>(() => (admin ? leerDiseno() : 'anterior'))
  const cambia = (nuevo: Diseno) => {
    guardarDiseno(nuevo)
    setDiseno(nuevo)
  }
  useEffect(() => {
    // Ya se leyó ?diseno=…: se quita para que al recargar mande lo que se elija después.
    const busqueda = new URLSearchParams(window.location.search)
    if (!busqueda.has('diseno')) return
    busqueda.delete('diseno')
    window.history.replaceState(null, '', `${window.location.pathname}${busqueda.toString() ? `?${busqueda}` : ''}`)
  }, [])
  if (admin && diseno === 'nuevo') {
    return (
      <LimiteNuevo alAnterior={() => cambia('anterior')}>
        <Suspense fallback={<Preparando />}>
          <AppNueva alAnterior={() => cambia('anterior')} />
        </Suspense>
      </LimiteNuevo>
    )
  }
  return <AuthenticatedLayout {...props} alNuevo={admin ? () => cambia('nuevo') : undefined} />
}

const AuthenticatedLayout: React.FC<LayoutProps> = ({
  navHidden,
  syncError,
  retrySync,
  avisoCierre,
  alNuevo,
}) => {
  const horarioGerente = getHorarioGerente()
  const { enabled: chatEnabled, count: chatAttentionCount } = useChatAttention()
  const { enabled: fallosEnabled, attention: fallosAttention } = useBotFallos()
  // Si llegó por el botón del correo «pide un asesor», entra directo a la conversación de ese cliente.
  const [chatDelCorreo, setChatDelCorreo] = useState(() => (chatEnabled ? leerEnlaceChat(window.location.search) : null))
  const [activeTab, setActiveTab] = useState<Tab>(chatDelCorreo ? 'citas' : 'caja')

  useEffect(() => {
    // Ya se leyó: se quita de la dirección para que al recargar no vuelva a abrir el mismo chat.
    if (new URLSearchParams(window.location.search).has('chat')) {
      window.history.replaceState(null, '', window.location.pathname)
    }
  }, [])

  const terminarEnlace = useCallback(() => setChatDelCorreo(null), [])

  return (
    <div className="flex h-[100dvh] w-full flex-col bg-white pt-[env(safe-area-inset-top)]">
      <header className="z-20 flex h-10 shrink-0 items-center justify-between border-b border-white/10 bg-zinc-950 px-4">
        <img
          src="/logos/Logo-transparente-en-letras-blancas.png"
          alt="UMBRA Barbería"
          className="h-5 w-auto max-w-28 object-contain"
        />
        {alNuevo ? (
          <button type="button" onClick={alNuevo} className="flex h-full items-center px-1 text-xs font-bold text-white underline underline-offset-4">
            Usar el diseño nuevo
          </button>
        ) : (
          <span className="text-[9px] font-bold uppercase tracking-[0.24em] text-zinc-400">Punto de venta</span>
        )}
      </header>
      {/* Main Content */}
      <main className="min-h-0 flex-1 overflow-y-auto bg-white">
        {syncError && (
          <div role="alert" className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs font-semibold text-amber-900">
            <span>{syncError}</span>
            <button type="button" onClick={retrySync} className="shrink-0 rounded-lg bg-amber-900 px-3 py-2 text-white">
              Reintentar
            </button>
          </div>
        )}
        {avisoCierre && !syncError && !esAdmin() && (
          <p role="status" className="sticky top-0 z-30 border-b border-amber-300 bg-amber-50 px-4 py-3 text-sm font-bold text-amber-950">
            Tu sesión se cerrará a las {horarioGerente?.cierra || '19:00'}. Guarda los cambios pendientes.
          </p>
        )}
        {activeTab === 'caja' && <CajaHoy />}
        {activeTab === 'dashboard' && <Dashboard />}
        {activeTab === 'registros' && <Registros />}
        {activeTab === 'citas' && <Citas chatDelCorreo={chatDelCorreo} onChatDelCorreo={terminarEnlace} />}
        {activeTab === 'barberos' && <Barberos />}
        {activeTab === 'fallos' && fallosEnabled && <BotFallos />}
      </main>

      {/* Bottom Navigation - se oculta cuando hay un modal abierto */}
      {!navHidden && (
        <BottomTabs
          activeTab={activeTab}
          onTabChange={setActiveTab}
          attentionTabs={{ citas: chatAttentionCount > 0, fallos: fallosAttention }}
          showFallos={fallosEnabled}
        />
      )}
    </div>
  )
}

const App: React.FC = () => {
  return (
    <PosProvider>
      <AppContent />
    </PosProvider>
  )
}

export default App
