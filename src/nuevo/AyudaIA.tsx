import React, { useState } from 'react'
import { solicitarAyudaIA, type ChatAiAction, type ChatAiTone, type ChatReference } from '../utils/adminApi'
import { Boton, Chip, Falla, Fila, Hoja, Texto, useAccion } from './base'

const TONOS: ChatAiTone[] = ['Profesional', 'Amable', 'Casual', 'Directo', 'Seguro']
const CON_TEXTO: Array<[ChatAiAction, string, string]> = [['mejorar', 'Mejorar el mensaje', 'Más claro, con el mismo sentido'], ['corregir', 'Corregir ortografía', 'Sin cambiar las palabras'], ['tono', 'Cambiar el tono', 'Usted elige cómo debe sonar']]
const SIN_TEXTO: Array<[ChatAiAction, string, string]> = [['sugerir', 'Sugerir una respuesta', 'Según lo que se ha hablado'], ['resumir', 'Resumir la conversación', 'No cambia su mensaje'], ['preguntar', 'Pedir otra cosa', 'Con sus propias palabras']]

/** La IA solo prepara el texto; nada se envía hasta que usted toca Enviar. */
export const AyudaIA: React.FC<{ referencia: ChatReference; texto: string; usa: (t: string) => void; cierra: () => void }> = ({ referencia, texto, usa, cierra }) => {
  const [paso, setPaso] = useState<'' | 'tono' | 'preguntar'>('')
  const [pregunta, setPregunta] = useState('')
  const [r, setR] = useState<{ accion: ChatAiAction; texto: string; quedan: number } | null>(null)
  const { ocupado, error, haz } = useAccion()
  const hay = Boolean(texto.trim())
  const pide = (accion: ChatAiAction, tono?: ChatAiTone) => haz(async () => {
    const x = await solicitarAyudaIA(referencia, {
      accion, ...(tono ? { tono } : {}), ...(['mejorar', 'tono', 'corregir', 'preguntar'].includes(accion) ? { texto } : {}), ...(accion === 'preguntar' ? { pregunta: pregunta.trim() } : {}),
    })
    setR({ accion, texto: x.resultado, quedan: x.restantes })
  }, 'No se pudo preparar el texto.')
  const elige = (a: ChatAiAction) => { if (a === 'tono' || a === 'preguntar') setPaso(a); else void pide(a) }
  const resumen = r?.accion === 'resumir'
  return (
    <Hoja titulo={resumen ? 'Resumen' : r ? 'Propuesta' : 'Ayuda para redactar'} sub={r ? `Quedan ${r.quedan} usos hoy.` : undefined} cierra={cierra}>
      <Falla>{error}</Falla>
      {ocupado ? <p className="nv-hoja-s" role="status">Preparando el texto…</p> : r ? (
        <>
          {resumen ? <p className="nv-ia-r">{r.texto}</p> : <textarea className="nv-campo nv-area" rows={5} maxLength={4000} aria-label="Propuesta" value={r.texto} onChange={(e) => setR({ ...r, texto: e.target.value })} />}
          <div className="nv-pila">
            {resumen ? <Boton onClick={cierra}>Listo</Boton> : <Boton disabled={!r.texto.trim()} onClick={() => usa(r.texto)}>Usar</Boton>}
            <Boton tipo="gris" onClick={() => { setR(null); setPaso('') }}>Regresar</Boton>
          </div>
        </>
      ) : paso === 'tono' ? (
        <div className="nv-chips-v">{TONOS.map((x) => <Chip key={x} on={false} onClick={() => { void pide('tono', x) }}>{x}</Chip>)}</div>
      ) : paso === 'preguntar' ? (
        <>
          <textarea className="nv-campo nv-area" rows={3} maxLength={1000} aria-label="Qué necesita" placeholder="Por ejemplo, hágalo más corto" value={pregunta} onChange={(e) => setPregunta(e.target.value)} />
          <Boton disabled={!pregunta.trim()} onClick={() => { void pide('preguntar') }}>Pedir</Boton>
        </>
      ) : <div>{[...(hay ? CON_TEXTO : []), ...SIN_TEXTO].map(([a, t, d]) => <div key={a} className="nv-linea"><Fila onClick={() => elige(a)}><Texto a={t} b={d} /></Fila></div>)}</div>}
    </Hoja>
  )
}
