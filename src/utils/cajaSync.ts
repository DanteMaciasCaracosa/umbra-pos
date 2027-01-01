import type { Barbero, DailyRecord, RetardoBarbero } from '../types'
import { ponerEquipo } from './equipo'

// Copia de la caja que ve este aparato. El servidor es la única verdad: cada movimiento se manda solo, y después se piden
// los días que cambiaron (por este aparato o por cualquier otro).
export interface EstadoCaja {
  records: Record<string, DailyRecord>
  /** null mientras no se hayan podido leer: nunca se calcula un pago «sin retardos» por falta de datos. */
  retardos: RetardoBarbero[] | null
  equipo: Barbero[] | null
  /** Cambia cada vez que cambia cualquier número de la caja. */
  version: string
  hoy: string
  epoch: number
  error: string | null
}

export class ErrorCaja extends Error {
  constructor(message: string, readonly status?: number, readonly code?: string, readonly datos?: Record<string, unknown>) {
    super(message)
  }
}

export type PedirCaja = (ruta: string, metodo: 'POST' | 'PUT' | 'DELETE', cuerpo: unknown, epoch: number) => Promise<Record<string, unknown>>

interface RespuestaCambios {
  sinCambios?: boolean
  epoch: number
  version: string
  hoy: string
  dias: Record<string, DailyRecord>
  huellas: Record<string, string>
  borrados: string[]
  retardosHuella: string
  retardos?: RetardoBarbero[]
  equipoHuella?: string
  equipo?: Barbero[]
}

const SIN_CONEXION = 'Sin conexión con el servidor: los números de Caja pueden no estar al día.'

export class CajaSync {
  estado: EstadoCaja = { records: {}, retardos: null, equipo: null, version: '', hoy: '', epoch: 0, error: null }
  private huellas: Record<string, string> = {}
  private retardosHuella = ''
  private equipoHuella = ''
  private pendientes = 0
  private movimientos = 0
  private enCurso: Promise<void> | null = null

  constructor(private readonly pedir: PedirCaja, private readonly alCambiar: (estado: EstadoCaja) => void = () => undefined) {}

  private poner(cambio: Partial<EstadoCaja>) {
    this.estado = { ...this.estado, ...cambio }
    this.alCambiar(this.estado)
  }

  /** Trae lo que haya cambiado. Si falla, deja lo que ya se veía y lo avisa. */
  refrescar(): Promise<void> {
    if (this.enCurso) return this.enCurso
    this.enCurso = this.leer().finally(() => { this.enCurso = null })
    return this.enCurso
  }

  private async leer(): Promise<void> {
    for (;;) {
      const alEmpezar = this.movimientos
      let respuesta: RespuestaCambios
      try {
        respuesta = await this.pedir('/caja/cambios', 'POST', {
          version: this.estado.version, dias: this.huellas, retardos: this.retardosHuella, equipo: this.equipoHuella,
        }, this.estado.epoch) as unknown as RespuestaCambios
      } catch (cause) {
        this.poner({ error: cause instanceof ErrorCaja && cause.status ? cause.message : SIN_CONEXION })
        throw cause
      }
      // Si mientras tanto se guardó algo aquí, esta lectura pudo salir antes: se vuelve a pedir.
      if (alEmpezar !== this.movimientos) continue
      if (this.pendientes > 0) return
      if (respuesta.sinCambios) {
        if (this.estado.error || this.estado.hoy !== respuesta.hoy) this.poner({ error: null, hoy: respuesta.hoy })
        return
      }
      const records = { ...this.estado.records, ...respuesta.dias }
      const huellas = { ...this.huellas, ...respuesta.huellas }
      for (const fecha of respuesta.borrados) {
        delete records[fecha]
        delete huellas[fecha]
      }
      this.huellas = huellas
      this.retardosHuella = respuesta.retardosHuella
      this.equipoHuella = respuesta.equipoHuella || ''
      // Primero el equipo: los pagos que se calculan con estos días dependen de él.
      if (respuesta.equipo) ponerEquipo(respuesta.equipo)
      this.poner({
        records, version: respuesta.version, hoy: respuesta.hoy, epoch: respuesta.epoch, error: null,
        ...(respuesta.retardos ? { retardos: respuesta.retardos } : {}), ...(respuesta.equipo ? { equipo: respuesta.equipo } : {}),
      })
      return
    }
  }

  /** Guarda un movimiento y muestra el resultado real del servidor. Si no se guardó, lanza el motivo. */
  async guardar<T>(movimiento: () => Promise<T>): Promise<T> {
    this.pendientes += 1
    let resultado: T
    try {
      resultado = await movimiento()
    } catch (cause) {
      this.terminar()
      // Pudo guardarse aunque no llegara la respuesta: se muestra lo que de verdad quedó.
      void this.refrescar().catch(() => undefined)
      throw cause
    }
    this.terminar()
    // Ya quedó guardado: si esta lectura falla se avisa arriba y se reintenta sola, no se pide capturarlo otra vez.
    await this.refrescar().catch(() => undefined)
    return resultado
  }

  private terminar() {
    this.pendientes -= 1
    this.movimientos += 1
  }

  private mover(ruta: string, metodo: 'POST' | 'PUT' | 'DELETE', cuerpo: unknown) {
    return this.guardar(() => this.pedir(ruta, metodo, cuerpo, this.estado.epoch))
  }

  agregarGasto(fecha: string, gasto: { id: string }) { return this.mover('/caja/gastos', 'POST', { fecha, gasto }) }
  corregirGasto(fecha: string, id: string, gasto: object) {
    return this.mover(`/caja/gastos/${encodeURIComponent(id)}`, 'PUT', { fecha, gasto })
  }
  eliminarGasto(fecha: string, id: string) { return this.mover(`/caja/gastos/${encodeURIComponent(id)}`, 'DELETE', { fecha }) }
  /** Sin monto, el servidor toma como contado lo que de verdad se vendió ese día. */
  cerrarDia(fecha: string, closingCash: number | null) { return this.mover('/caja/cierre', 'POST', { fecha, closingCash }) }
  reabrirDia(fecha: string) { return this.mover('/caja/reabrir', 'POST', { fecha }) }
  acomodarLimpieza(fecha: string, acomodar: boolean) { return this.mover('/caja/limpieza', 'POST', { fecha, acomodar }) }
}
