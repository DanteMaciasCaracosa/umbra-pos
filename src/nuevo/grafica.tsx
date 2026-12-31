// Gráficas que responden al dedo: se toca o se desliza y arriba se lee ese punto.
import React, { useEffect, useRef, useState } from 'react'
import { pesos, type Barra } from './reglas'

/** Barras de ventas. Siempre hay una elegida; de entrada, la última con ventas. Con el teclado se recorre con las flechas. */
export const Grafica: React.FC<{ titulo: string; barras: Barra[] }> = ({ titulo, barras }) => {
  const caja = useRef<HTMLDivElement>(null)
  const [elegida, setElegida] = useState<number | null>(null)
  if (!barras.length) return null
  let i = elegida ?? barras.length - 1
  if (elegida === null) while (i > 0 && !barras[i].valor) i -= 1
  const x = barras[i]
  const tope = Math.max(1, ...barras.map((y) => y.valor))
  const pon = (n: number) => setElegida(Math.max(0, Math.min(barras.length - 1, n)))
  const sigue = (e: React.PointerEvent) => {
    const r = caja.current!.getBoundingClientRect()
    pon(Math.floor(((e.clientX - r.left) / r.width) * barras.length))
  }
  return (
    <div className="nv-grafica">
      <p>{x.texto}</p>
      <div><b>{pesos(x.valor)}</b><span>{x.tickets} {x.tickets === 1 ? 'ticket' : 'tickets'}</span></div>
      <div
        ref={caja} role="slider" tabIndex={0} aria-label={titulo} aria-valuemin={1} aria-valuemax={barras.length} aria-valuenow={i + 1} aria-valuetext={`${x.texto}: ${pesos(x.valor)}`}
        className={`nv-barras ${barras.length > 14 ? 'nv-muchas' : ''}`}
        onPointerDown={(e) => { e.currentTarget.setPointerCapture?.(e.pointerId); sigue(e) }}
        onPointerMove={(e) => { if (e.pointerType === 'mouse' || e.buttons) sigue(e) }}
        onKeyDown={(e) => { const n = { ArrowLeft: i - 1, ArrowRight: i + 1, Home: 0, End: barras.length - 1 }[e.key]; if (n !== undefined) { e.preventDefault(); pon(n) } }}
      >
        {barras.map((y, n) => <div key={n} className={n === i ? 'nv-on' : ''}><i style={{ height: Math.max(4, Math.round((y.valor / tope) * 120)) }} /><span>{y.etiqueta}</span></div>)}
      </div>
    </div>
  )
}

export interface Parte { id: string; nombre: string; nota: string; valor: number; tono: string }
const CENTRO = 100
/** El dinero del día en un anillo. Al tocar o recorrer una parte, en el centro se lee de quién es y cuánto; al tocar el centro, vuelve el total. */
export const Anillo: React.FC<{ partes: Parte[]; children: React.ReactNode }> = ({ partes, children }) => {
  const caja = useRef<HTMLDivElement>(null)
  const [elegida, setElegida] = useState('')
  const visibles = partes.filter((x) => x.valor > 0)
  const total = visibles.reduce((n, x) => n + x.valor, 0)
  const hueco = visibles.length > 1 ? 1.1 : 0
  const x = visibles.find((y) => y.id === elegida)
  const datos = useRef({ visibles, total })
  useEffect(() => { datos.current = { visibles, total } })
  useEffect(() => {
    const el = caja.current!
    /** Qué parte está bajo el dedo: '' en el centro, null fuera del anillo. */
    const parteEn = (px: number, py: number, siguiendo: boolean): string | null => {
      const r = el.getBoundingClientRect()
      const dx = px - (r.left + r.width / 2)
      const dy = py - (r.top + r.height / 2)
      const lejos = Math.hypot(dx, dy) / (r.width / 2)
      if (!siguiendo && lejos > 1.12) return null
      if (lejos < (siguiendo ? .25 : .66)) return siguiendo ? null : ''
      const vuelta = (((Math.atan2(dx, -dy) / (2 * Math.PI)) + 1) % 1) * datos.current.total
      let va = 0
      for (const y of datos.current.visibles) { va += y.valor; if (vuelta <= va) return y.id }
      return null
    }
    let sigue = false
    const baja = (px: number, py: number) => { const p = parteEn(px, py, false); sigue = Boolean(p); if (p !== null) setElegida(p) }
    const mueve = (px: number, py: number) => { const p = parteEn(px, py, true); if (p) setElegida(p) }
    // Sobre el anillo el dedo recorre la gráfica; en el resto, la pantalla se desplaza como siempre.
    const alTocar = (e: TouchEvent) => { if (e.touches.length === 1) baja(e.touches[0].clientX, e.touches[0].clientY); else sigue = false }
    const alMover = (e: TouchEvent) => { if (!sigue) return; e.preventDefault(); mueve(e.touches[0].clientX, e.touches[0].clientY) }
    const alRaton = (e: PointerEvent) => { if (e.pointerType !== 'mouse') return; const p = parteEn(e.clientX, e.clientY, false); setElegida(p || '') }
    const alSalir = (e: PointerEvent) => { if (e.pointerType === 'mouse') setElegida('') }
    el.addEventListener('touchstart', alTocar, { passive: true })
    el.addEventListener('touchmove', alMover, { passive: false })
    el.addEventListener('pointermove', alRaton)
    el.addEventListener('pointerleave', alSalir)
    return () => { el.removeEventListener('touchstart', alTocar); el.removeEventListener('touchmove', alMover); el.removeEventListener('pointermove', alRaton); el.removeEventListener('pointerleave', alSalir) }
  }, [])
  const monto = x ? pesos(x.valor) : ''
  let va = 0
  return (
    <div ref={caja} className={`nv-anillo ${x ? 'nv-marcado' : ''}`}>
      <svg viewBox="0 0 200 200" aria-hidden="true">
        <circle cx={CENTRO} cy={CENTRO} r="88" fill="none" stroke="#f0f0f0" strokeWidth="18" />
        {visibles.map((y) => {
          const parte = (y.valor / total) * 100
          const inicio = va
          va += parte
          return <circle key={y.id} cx={CENTRO} cy={CENTRO} r="88" fill="none" stroke={y.tono} strokeWidth={y.id === elegida ? 24 : 18} className={y.id === elegida ? 'nv-on' : ''} pathLength={100} strokeDasharray={`${Math.max(.6, parte - hueco)} 100`} strokeDashoffset={-(inicio + hueco / 2)} transform="rotate(-90 100 100)" />
        })}
      </svg>
      <div aria-live="polite">{x ? <><p>{x.nombre}</p><b style={{ '--n': monto.length } as React.CSSProperties}>{monto}</b><small>{x.nota}</small></> : children}</div>
    </div>
  )
}
