// Quién trabaja cada día, cuánto conserva y cómo se llama. Lo guarda el servidor (server/equipo.js) y llega con la caja;
// mientras no llega se usa el equipo con el que se abrió esta versión.
import type { Barbero, BarberId } from '../types'

const INICIO = '2026-10-05'
const SIEMPRE = '2026-01-01'
const EQUIPO_BASE: Barbero[] = [
  { id: 'Sebastián', nombre: 'Sebastián', gerente: true, fase: 3, periodos: [{ desde: INICIO, hasta: null }], porcentajes: [{ desde: SIEMPRE, conserva: 80 }, { desde: '2026-12-01', conserva: 60 }] },
  { id: 'David', nombre: 'David', gerente: false, fase: 2, periodos: [{ desde: INICIO, hasta: null }], porcentajes: [{ desde: SIEMPRE, conserva: 60 }] },
  { id: 'Ángel', nombre: 'Ángel', gerente: false, fase: 1, periodos: [{ desde: INICIO, hasta: null }], porcentajes: [{ desde: SIEMPRE, conserva: 60 }] },
]
let equipo = EQUIPO_BASE
export const ponerEquipo = (lista?: Barbero[] | null) => { equipo = lista?.length ? lista : EQUIPO_BASE }

export const trabaja = (barbero: Barbero, fecha: string): boolean => barbero.periodos.some((x) => x.desde <= fecha && (!x.hasta || fecha <= x.hasta))
/** Sigue atendiendo ese día: quien se fue a media jornada ya no entra en tickets nuevos, fases ni limpieza. */
export const atiende = (barbero: Barbero, fecha: string): boolean => barbero.periodos.some((x) => x.desde <= fecha && (!x.hasta || fecha < x.hasta || (fecha === x.hasta && !x.ya)))
/** A quiénes se les paga ese día, en el orden de alta, que es el que decide a quién le toca el centavo que sobra. */
export const idsDelDia = (fecha?: string): BarberId[] => equipo.filter((x) => (fecha ? trabaja(x, fecha) : x.periodos.some((y) => !y.hasta))).map((x) => x.id)
export const quienesAtienden = (fecha: string): BarberId[] => equipo.filter((x) => atiende(x, fecha)).map((x) => x.id)
export const conservaDe = (id: BarberId, fecha?: string): number => {
  const lista = equipo.find((x) => x.id === id)?.porcentajes || []
  return (fecha ? lista.filter((x) => x.desde <= fecha).pop() : lista[lista.length - 1])?.conserva ?? 0
}
export const barbero = (id: BarberId): Barbero | undefined => equipo.find((x) => x.id === id)
export const nombreBarbero = (id: BarberId): string => barbero(id)?.nombre || id
/** Los que atienden ese día, en el orden de sus fases. */
export const fasesDelDia = (fecha: string): Barbero[] => equipo.filter((x) => atiende(x, fecha)).sort((a, b) => a.fase - b.fase)
