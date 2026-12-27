import { useEffect, useRef } from 'react'

/** Vuelve a pedir los datos cada `cadaMs` mientras la pantalla está a la vista, y en cuanto se regresa a ella. */
export function useActualizacionAutomatica(actualizar: () => Promise<unknown>, cadaMs = 10_000) {
  const ultima = useRef(actualizar)
  useEffect(() => { ultima.current = actualizar })
  useEffect(() => {
    let ocupado = false
    const revisar = () => {
      if (ocupado || document.visibilityState !== 'visible') return
      ocupado = true
      void ultima.current().catch(() => undefined).finally(() => { ocupado = false })
    }
    const timer = window.setInterval(revisar, cadaMs)
    document.addEventListener('visibilitychange', revisar)
    window.addEventListener('focus', revisar)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', revisar)
      window.removeEventListener('focus', revisar)
    }
  }, [cadaMs])
}
