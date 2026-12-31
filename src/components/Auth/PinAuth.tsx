import React, { useState } from 'react'
import { setAdminPin, Rol, Permiso } from '../../utils/adminAuth'
import { FueraDeHorario } from './FueraDeHorario'
import type { EstadoFueraDeHorario } from '../../utils/gerente'
import { estadoFueraDeHorario } from '../../utils/gerente'
import { TecladoPin } from '../../nuevo/Acceso'

interface PinAuthProps {
  onAuthSuccess: () => void
  horarioBloqueado?: EstadoFueraDeHorario | null
}

export const PinAuth: React.FC<PinAuthProps> = ({ onAuthSuccess, horarioBloqueado = null }) => {
  const [pin, setPin] = useState('')
  const [error, setError] = useState('')
  const [checking, setChecking] = useState(false)
  const [bloqueo, setBloqueo] = useState<EstadoFueraDeHorario | null>(horarioBloqueado)

  const verifyPin = async (value: string) => {
    setChecking(true)
    try {
      const response = await fetch('/api/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin: value }),
      })
      const result = await response.json().catch(() => ({})) as {
        role?: Rol
        permissions?: Permiso[]
        error?: string
        error_code?: string
        abre_a?: string
        cierra_a?: string
        reabre_en?: string | null
        servidor_ahora?: string
        horario?: {
          abre: string
          cierra: string
          servidorAhora: string
          cierraEn: string | null
          reabreEn: string | null
        }
      }
      if (result.error_code === 'fuera_de_horario') {
        setPin('')
        setBloqueo(estadoFueraDeHorario(result))
        return
      }
      if (!response.ok || (result.role !== 'admin' && result.role !== 'gerente')) {
        throw new Error(result.error || 'No se pudo verificar el acceso. Inténtalo de nuevo.')
      }
      setAdminPin(
        value,
        result.role,
        Array.isArray(result.permissions) ? result.permissions : [],
        result.horario,
      )
      setBloqueo(null)
      setError('')
      setTimeout(() => onAuthSuccess(), 200)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo verificar el acceso.')
      setPin('')
    } finally {
      setChecking(false)
    }
  }

  const handlePinInput = (digit: string) => {
    if (checking) return
    if (pin.length < 6) {
      const newPin = pin + digit
      setPin(newPin)

      if (newPin.length === 6) {
        void verifyPin(newPin)
      }
    }
  }

  const handleDelete = () => {
    setPin(pin.slice(0, -1))
    setError('')
  }

  if (bloqueo) {
    return <FueraDeHorario horario={bloqueo} onReintentar={() => setBloqueo(null)} />
  }

  return (
    <TecladoPin
      puestos={pin.length}
      revisando={checking}
      error={error}
      pon={(digito) => { if (!pin) setError(''); handlePinInput(digito) }}
      borra={() => { if (!checking) handleDelete() }}
    />
  )
}
