import React, { useState } from 'react'
import { Boton, Chip, Hoja, Redondo } from './base'
import { corta, diaSemana, finDeMes, masMeses, mesLargo } from './reglas'

const dias = (mes: string) => Array.from({ length: Number(finDeMes(mes).slice(8)) }, (_, i) => `${mes}-${String(i + 1).padStart(2, '0')}`)

/** Mes con un día elegido o con un rango. */
export const Mes: React.FC<{
  mes: string; cambiaMes: (mes: string) => void; hoy: string; a: string; b?: string; elige: (k: string) => void; hasta?: string; grande?: boolean
}> = ({ mes, cambiaMes, hoy, a, b, elige, hasta, grande }) => (
  <div className="nv-mes">
    <div className="nv-mes-c">
      <h2 className={grande ? 'nv-mes-g' : ''}>{mesLargo(mes)}</h2>
      <Redondo i="atras" t={18} e="Mes anterior" onClick={() => cambiaMes(masMeses(mes, -1))} />
      <Redondo i="sigue" t={18} e="Mes siguiente" disabled={Boolean(hasta && mes >= hasta.slice(0, 7))} onClick={() => cambiaMes(masMeses(mes, 1))} />
    </div>
    <div className="nv-mes-d" aria-hidden="true">{['L', 'M', 'M', 'J', 'V', 'S', 'D'].map((x, i) => <span key={i}>{x}</span>)}</div>
    <div className="nv-mes-r">
      {dias(mes).map((k, i) => {
        const punta = k === a || k === b
        const dentro = Boolean(b) && a !== b && k >= a && k <= b!
        return (
          <span key={k} style={i ? undefined : { gridColumnStart: ((diaSemana(k) + 6) % 7) + 1 }} className={`${dentro ? 'nv-dentro' : ''} ${dentro && k === a ? 'nv-ini' : ''} ${dentro && k === b ? 'nv-fin' : ''}`}>
            <button type="button" disabled={Boolean(hasta && k > hasta)} aria-pressed={punta} aria-current={k === hoy ? 'date' : undefined} aria-label={corta(k)} onClick={() => elige(k)}>{i + 1}</button>
          </span>
        )
      })}
    </div>
  </div>
)

/** Atajo de fechas: nombre, primer día y último día. */
export type Opcion = [string, string, string]
export const HojaFechas: React.FC<{ a: string; b: string; hoy: string; cierra: () => void; elige: (a: string, b: string) => void; titulo?: string; opciones?: Opcion[] }> = ({ a: ia, b: ib, hoy, cierra, elige, titulo = 'Seleccione las fechas', opciones }) => {
  const [mes, setMes] = useState((ib || hoy).slice(0, 7))
  const [r, setR] = useState<{ a: string; b: string }>({ a: ia, b: ib })
  const toca = (k: string) => setR(!r.a || r.b ? { a: k, b: '' } : k < r.a ? { a: k, b: r.a } : { a: r.a, b: k })
  return (
    <Hoja titulo={titulo} cierra={cierra}>
      {opciones && (
        <>
          <div className="nv-chips-v">{opciones.map(([t, x, y]) => <Chip key={t} on={x === ia && y === ib} onClick={() => { elige(x, y); cierra() }}>{t}</Chip>)}</div>
          <p className="nv-otro">O elija un día o un periodo</p>
        </>
      )}
      <Mes mes={mes} cambiaMes={setMes} hoy={hoy} a={r.a} b={r.b} elige={toca} hasta={hoy} />
      <p className="nv-rango"><b>{corta(r.a)}</b> al <b className={r.b ? '' : 'nv-tenue'}>{r.b ? corta(r.b) : 'día final'}</b></p>
      <Boton onClick={() => { elige(r.a, r.b || r.a); cierra() }}>{r.b ? 'Mostrar' : 'Mostrar solo ese día'}</Boton>
    </Hoja>
  )
}
