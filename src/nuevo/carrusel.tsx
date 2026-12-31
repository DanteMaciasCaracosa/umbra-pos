// Una tarjeta a la vez: se pasa con el dedo o con las flechas. La anterior queda a la izquierda y la siguiente a la derecha.
import React, { useCallback, useEffect, useLayoutEffect, useRef } from 'react'
import { Icono } from './iconos'

const QUIETO_MS = 90
export const Carrusel: React.FC<{ claves: string[]; actual: string; elige: (clave: string) => void; nombre: string; anterior: string; siguiente: string; children: React.ReactNode[] }> = ({ claves, actual, elige, nombre, anterior, siguiente, children }) => {
  const pista = useRef<HTMLDivElement>(null)
  const i = Math.max(0, claves.indexOf(actual))
  const vivo = useRef({ i, claves, elige, clave: '', dedo: false, reloj: 0 })
  useLayoutEffect(() => { Object.assign(vivo.current, { i, claves, elige }) })
  const lleva = useCallback((suave: boolean) => {
    const el = pista.current
    const meta = (el?.children[vivo.current.i] as HTMLElement | undefined)?.offsetLeft
    if (!el || meta === undefined || Math.abs(el.scrollLeft - meta) < 2) return
    el.scrollTo({ left: meta, behavior: suave && !window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'auto' })
  }, [])
  // Si cambia la tarjeta, se desliza; si solo cambió su lugar en la fila (entró otra cita), se acomoda sin que se note.
  useLayoutEffect(() => {
    const otra = vivo.current.clave !== '' && vivo.current.clave !== actual
    vivo.current.clave = actual
    lleva(otra)
  }, [actual, i, claves.length, lleva])
  useEffect(() => {
    const o = new ResizeObserver(() => lleva(false))
    o.observe(pista.current!)
    const v = vivo.current
    return () => { o.disconnect(); window.clearTimeout(v.reloj) }
  }, [lleva])
  const alQuedarQuieta = () => {
    const v = vivo.current
    window.clearTimeout(v.reloj)
    v.reloj = window.setTimeout(() => {
      const el = pista.current
      if (!el || v.dedo || !el.clientWidth) return
      const n = Math.max(0, Math.min(v.claves.length - 1, Math.round(el.scrollLeft / el.clientWidth)))
      if (n !== v.i) v.elige(v.claves[n])
    }, QUIETO_MS)
  }
  const dedo = (x: boolean) => () => { vivo.current.dedo = x; if (!x) alQuedarQuieta() }
  return (
    <div className="nv-carrusel" role="group" aria-roledescription="carrusel" aria-label={nombre}>
      <div ref={pista} onScroll={alQuedarQuieta} onTouchStart={dedo(true)} onTouchEnd={dedo(false)} onTouchCancel={dedo(false)}>
        {children.map((x, n) => <section key={claves[n]} aria-hidden={n !== i || undefined} {...(n === i ? {} : { inert: '' })}>{x}</section>)}
      </div>
      {i > 0 && <button type="button" aria-label={anterior} onClick={() => elige(claves[i - 1])}><Icono n="atras" t={22} /></button>}
      {i < claves.length - 1 && <button type="button" aria-label={siguiente} onClick={() => elige(claves[i + 1])}><Icono n="sigue" t={22} /></button>}
    </div>
  )
}
