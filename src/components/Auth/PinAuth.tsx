import React, { useState } from 'react'
import { Delete } from 'lucide-react'
import { setAdminPin, Rol, Permiso } from '../../utils/adminAuth'
import { FueraDeHorario } from './FueraDeHorario'
import type { EstadoFueraDeHorario } from '../../utils/gerente'
import { estadoFueraDeHorario } from '../../utils/gerente'
import { TecladoPin } from '../../nuevo/Acceso'
import { leerDiseno } from '../../nuevo/diseno'

interface PinAuthProps {
  onAuthSuccess: () => void
  horarioBloqueado?: EstadoFueraDeHorario | null
}

export const PinAuth: React.FC<PinAuthProps> = ({ onAuthSuccess, horarioBloqueado = null }) => {
  const [pin, setPin] = useState('')
  const [error, setError] = useState('')
  const [checking, setChecking] = useState(false)
  const [bloqueo, setBloqueo] = useState<EstadoFueraDeHorario | null>(horarioBloqueado)
  // Antes del PIN no se sabe quién entra: la entrada nueva es para todos, salvo donde se eligió el diseño anterior.
  const [nuevo] = useState(() => leerDiseno() === 'nuevo')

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

  if (nuevo) {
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

  return (
    <div className="fixed inset-0 bg-zinc-50 flex flex-col items-center justify-center p-3 sm:p-6 z-50 overflow-y-auto">
      <div className="w-full max-w-sm flex flex-col items-center justify-center">
        {/* Header */}
        <div className="text-center mb-8 sm:mb-16">
          <img
            src="/logos/Logo-transparente-letras-negras.png"
            alt="UMBRA Barbería"
            className="mx-auto w-56 max-w-[68vw] object-contain sm:w-72"
          />
          <p className="mt-3 text-[10px] font-bold uppercase tracking-[0.28em] text-zinc-500">
            Punto de venta
          </p>
        </div>

        {/* PIN Display Circles */}
        <div className="flex gap-2 sm:gap-3 justify-center mb-6 sm:mb-14">
          {[0, 1, 2, 3, 4, 5].map((index) => (
            <div
              key={index}
              className={`w-8 h-8 sm:w-11 sm:h-11 rounded-full border-2 flex items-center justify-center text-sm sm:text-lg font-bold transition-all ${
                pin[index]
                  ? 'border-zinc-400 bg-zinc-100'
                  : 'border-zinc-300 bg-white'
              }`}
            >
              {pin[index] ? '●' : ''}
            </div>
          ))}
        </div>

        {error && (
          <p className="text-red-500 text-xs sm:text-sm font-bold mb-6 sm:mb-10 text-center">{error}</p>
        )}

        {/* PIN Pad */}
      <div className="w-full space-y-2 sm:space-y-3 mb-6 sm:mb-8">
          {/* Row 1 */}
          <div className="grid grid-cols-3 gap-2 sm:gap-3">
            {['1', '2', '3'].map((digit) => (
              <button
                key={digit}
                onClick={() => handlePinInput(digit)}
                disabled={checking}
                className="py-3 sm:py-4 text-lg sm:text-2xl font-bold rounded-xl sm:rounded-2xl bg-white text-zinc-900 border-2 border-zinc-200 hover:bg-zinc-50 active:scale-95 transition-all shadow-sm"
              >
                {digit}
              </button>
            ))}
          </div>

          {/* Row 2 */}
          <div className="grid grid-cols-3 gap-2 sm:gap-3">
            {['4', '5', '6'].map((digit) => (
              <button
                key={digit}
                onClick={() => handlePinInput(digit)}
                disabled={checking}
                className="py-3 sm:py-4 text-lg sm:text-2xl font-bold rounded-xl sm:rounded-2xl bg-white text-zinc-900 border-2 border-zinc-200 hover:bg-zinc-50 active:scale-95 transition-all shadow-sm"
              >
                {digit}
              </button>
            ))}
          </div>

          {/* Row 3 */}
          <div className="grid grid-cols-3 gap-2 sm:gap-3">
            {['7', '8', '9'].map((digit) => (
              <button
                key={digit}
                onClick={() => handlePinInput(digit)}
                disabled={checking}
                className="py-3 sm:py-4 text-lg sm:text-2xl font-bold rounded-xl sm:rounded-2xl bg-white text-zinc-900 border-2 border-zinc-200 hover:bg-zinc-50 active:scale-95 transition-all shadow-sm"
              >
                {digit}
              </button>
            ))}
          </div>

          {/* Row 4 - Zero */}
          <button
            onClick={() => handlePinInput('0')}
            disabled={checking}
            className="w-full py-3 sm:py-4 text-lg sm:text-2xl font-bold rounded-xl sm:rounded-2xl bg-white text-zinc-900 border-2 border-zinc-200 hover:bg-zinc-50 active:scale-95 transition-all shadow-sm"
          >
            0
          </button>
        </div>

        {/* Delete Button */}
        <button
          onClick={handleDelete}
          disabled={pin.length === 0 || checking}
          className="w-full py-3 sm:py-4 rounded-xl sm:rounded-2xl bg-zinc-900 hover:bg-zinc-800 disabled:bg-zinc-300 text-white font-bold text-sm sm:text-base active:scale-95 transition-all disabled:cursor-not-allowed flex items-center justify-center gap-2 shadow-sm"
        >
          <Delete className="w-4 h-4 sm:w-5 sm:h-5" />
          Borrar
        </button>
      </div>
    </div>
  )
}
