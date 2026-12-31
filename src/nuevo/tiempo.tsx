// Las horas y los días son la forma de leer este diseño: la hora en grande con sus minutos arriba, y los días en una tira.
import React, { useEffect, useRef, useState } from 'react'
import { Hoja, Redondo } from './base'
import { Mes } from './calendario'
import { MESES, abreviado, hora, larga, masDias, porHora } from './reglas'

/** 5:20 con la hora en grande y los minutos arriba. */
export const Reloj: React.FC<{ v: string; l?: number }> = ({ v, l = 56 }) => {
  const [h, m] = hora(v).split(':')
  return <span className="nv-reloj" role="img" aria-label={`${h}:${m}`} style={{ fontSize: l }}><b>{h}</b><i>{m}</i></span>
}

/** Tarjetas por hora: a la izquierda la hora, a la derecha un renglón por cada minuto. `ahora` pinta de negro las que están pasando. */
export function Horas<T>({ lista, cuando, ahora, fila }: { lista: T[]; cuando: (x: T) => string; ahora?: boolean; fila: (x: T, minuto: React.ReactNode) => React.ReactNode }) {
  return (
    <div className="nv-horas">
      {porHora(lista, cuando).map((g) => (
        <section key={g.h + g.lista[0].min} className={`nv-hora ${ahora ? 'nv-ahora' : ''}`}>
          <b aria-hidden="true">{g.h}</b>
          <div>{g.lista.map(({ x, min }) => fila(x, <span className="nv-minuto"><i>{g.h}</i>:{min}</span>))}</div>
        </section>
      ))}
    </div>
  )
}

/** Un día en cuadro: «Mié 30». */
export const Dia: React.FC<{ k: string; l?: number; negro?: boolean }> = ({ k, l = 58, negro }) => (
  <span className={`nv-dia-c ${negro ? 'nv-negro' : ''}`} style={{ width: l }} aria-hidden="true"><small>{abreviado(k)}</small><b>{Number(k.slice(8))}</b></span>
)

/** Tira de días para elegir uno; el calendario queda a un toque para los que no caben. */
export const Dias: React.FC<{ dia: string; hoy: string; elige: (k: string) => void; hasta?: string; atras?: number }> = ({ dia, hoy, elige, hasta = hoy, atras = 20 }) => {
  const [abierto, setAbierto] = useState(false)
  const [mes, setMes] = useState(dia.slice(0, 7))
  const tira = useRef<HTMLDivElement>(null)
  const primero = useRef(true)
  const ini = dia < masDias(hoy, -atras) ? masDias(dia, -6) : masDias(hoy, -atras)
  const fin = dia < masDias(hoy, -atras) ? masDias(dia, 14) : hasta
  const dias: string[] = []
  for (let k = ini; k <= fin; k = masDias(k, 1)) dias.push(k)
  useEffect(() => {
    const e = tira.current
    const on = e?.querySelector<HTMLElement>('[aria-pressed=true]')
    if (!e || !on) return
    const centra = () => {
      e.scrollTo({ left: on.offsetLeft - (e.clientWidth - on.offsetWidth) / 2, behavior: primero.current ? 'auto' : 'smooth' })
      primero.current = false
    }
    centra()
    // En computadora el ancho cambia al abrir el panel: el día elegido no debe quedar escondido.
    const medidor = new ResizeObserver(centra)
    medidor.observe(e)
    return () => medidor.disconnect()
  }, [dia, ini])
  return (
    <div className="nv-dias">
      <div ref={tira}>
        {dias.map((k) => (
          <button key={k} type="button" aria-pressed={k === dia} aria-label={larga(k)} onClick={() => elige(k)}>
            <small>{k === hoy ? 'Hoy' : k.endsWith('-01') ? MESES[Number(k.slice(5, 7)) - 1].slice(0, 3) : abreviado(k)}</small><b>{Number(k.slice(8))}</b>
          </button>
        ))}
      </div>
      <Redondo i="calendario" e="Elegir el día en el calendario" onClick={() => { setMes(dia.slice(0, 7)); setAbierto(true) }} />
      {abierto && (
        <Hoja titulo="Seleccione el día" cierra={() => setAbierto(false)}>
          <Mes mes={mes} cambiaMes={setMes} hoy={hoy} a={dia} hasta={hasta} elige={(k) => { elige(k); setAbierto(false) }} />
        </Hoja>
      )}
    </div>
  )
}
