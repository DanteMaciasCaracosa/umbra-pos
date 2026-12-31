// Entrada del POS con el diseño nuevo. Solo dibuja: quién puede entrar lo sigue decidiendo PinAuth con el servidor.
import React, { useEffect, useRef } from 'react'
import LOGO from './img/logo.webp'
import { Icono } from './iconos'
import './letra.css'
import './acceso.css'

/** En el navegador, la barra del teléfono toma el color de la pantalla. */
export const useBarra = (color: string) => {
  useEffect(() => {
    const m = document.querySelector('meta[name="theme-color"]')
    const previo = m?.getAttribute('content') || ''
    m?.setAttribute('content', color)
    return () => { m?.setAttribute('content', previo) }
  }, [color])
}

export const TecladoPin: React.FC<{ puestos: number; revisando: boolean; error: string; pon: (digito: string) => void; borra: () => void }> = ({ puestos, revisando, error, pon, borra }) => {
  useBarra('#000000')
  const teclas = useRef({ pon, borra })
  useEffect(() => { teclas.current = { pon, borra } })
  useEffect(() => {
    const alTeclear = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return
      if (/^\d$/.test(e.key)) teclas.current.pon(e.key)
      else if (e.key === 'Backspace') teclas.current.borra()
    }
    window.addEventListener('keydown', alTeclear)
    return () => window.removeEventListener('keydown', alTeclear)
  }, [])
  return (
    <div className="na">
      <img src={LOGO} alt="UMBRA Barbería" width={400} height={110} className="na-logo" />
      <h1 role="alert" className={error ? 'na-error' : ''}>{error || 'Ingrese su PIN'}</h1>
      <div key={error} role="img" aria-label={`${puestos} de 6 dígitos`} className={`na-puntos ${revisando ? 'na-revisa' : ''} ${error && !puestos ? 'na-mal' : ''}`}>
        {[0, 1, 2, 3, 4, 5].map((i) => <i key={i} className={i < puestos ? 'na-on' : ''} />)}
      </div>
      <div className="na-teclas">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => <button key={d} type="button" disabled={revisando} onClick={() => pon(d)}>{d}</button>)}
        <span />
        <button type="button" disabled={revisando} onClick={() => pon('0')}>0</button>
        <button type="button" aria-label="Borrar" disabled={revisando || !puestos} onClick={borra}><Icono n="borrar" t={28} /></button>
      </div>
    </div>
  )
}

export const Preparando: React.FC = () => {
  useBarra('#000000')
  return <div role="status" aria-label="Cargando el POS" className="na na-carga"><img src={LOGO} alt="UMBRA Barbería" width={400} height={110} className="na-logo" /><span><i /></span></div>
}
