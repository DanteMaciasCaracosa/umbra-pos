import React, { Suspense, lazy, useEffect, useState } from 'react'
import { PosProvider, usePos } from './context/PosContext'
import { PinAuth } from './components/Auth/PinAuth'
import { ChatAttentionProvider } from './context/ChatAttentionContext'
import { clearAdminPin, getHorarioGerente, getRol } from './utils/adminAuth'
import { tiempoRestanteGerente } from './utils/gerente'
import type { EstadoFueraDeHorario } from './utils/gerente'
import { LimiteNuevo } from './nuevo/LimiteNuevo'
import { Preparando } from './nuevo/Acceso'

// Las mismas pantallas para los dos roles; dentro, cada quien ve y hace solo lo suyo.
const AppNueva = lazy(() => import('./nuevo/AppNueva'))

const AppContent: React.FC = () => {
  const { isAuthenticated, isStateReady, setIsAuthenticated } = usePos()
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
    return <Preparando />
  }

  // El punto rojo del chat se consulta solo con sesión iniciada.
  return (
    <ChatAttentionProvider>
      <LimiteNuevo>
        <Suspense fallback={<Preparando />}>
          <AppNueva avisoCierre={avisoCierre} />
        </Suspense>
      </LimiteNuevo>
    </ChatAttentionProvider>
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
