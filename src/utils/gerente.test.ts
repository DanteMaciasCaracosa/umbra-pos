import assert from 'node:assert/strict'
import test from 'node:test'
import {
  estadoFueraDeHorario,
  formatoHoraMexico,
  pareceTelefono,
  sanearDatosGerente,
  tiempoRestanteGerente,
} from './gerente.ts'
import type { HorarioSesionGerente } from './adminAuth.ts'

const schedule: HorarioSesionGerente = {
  abre: '09:00',
  cierra: '19:00',
  servidorAhora: '2026-12-17T15:00:00.000Z',
  cierraEn: '2026-12-18T01:00:00.000Z',
  reabreEn: '2026-12-18T15:00:00.000Z',
  diferenciaRelojMs: 0,
}

test('calcula el cierre usando la hora del servidor, no la zona o reloj del celular', () => {
  assert.equal(tiempoRestanteGerente(schedule, Date.parse('2026-12-18T00:59:00Z')), 60_000)
  assert.equal(tiempoRestanteGerente(schedule, Date.parse('2026-12-18T01:00:00Z')), 0)
  assert.equal(tiempoRestanteGerente({ ...schedule, diferenciaRelojMs: 5 * 60_000 },
    Date.parse('2026-12-18T00:55:00Z')), 0)
})

test('convierte el rechazo del servidor en una vista de reapertura legible', () => {
  assert.deepEqual(estadoFueraDeHorario({
    error_code: 'fuera_de_horario',
    abre_a: '09:00',
    cierra_a: '19:00',
    reabre_en: '2026-12-18T15:00:00.000Z',
    servidor_ahora: '2026-12-18T01:00:00.000Z',
  }), {
    abre: '09:00',
    cierra: '19:00',
    reabreEn: '2026-12-18T15:00:00.000Z',
    servidorAhora: '2026-12-18T01:00:00.000Z',
  })
  assert.match(formatoHoraMexico(schedule.reabreEn) || '', /viernes/i)
})

test('el filtro del gerente reconoce teléfonos y solo permite búsquedas con menos de diez dígitos', () => {
  assert.equal(pareceTelefono('442 123 4567'), true)
  assert.equal(pareceTelefono('Diego Mendoza'), false)
  assert.equal(pareceTelefono('Cita 17:00'), false)
})

test('limpia también el caché local antiguo del gerente sin perder datos operativos', () => {
  const numeroSintetico = '8'.repeat(10)
  assert.deepEqual(sanearDatosGerente({
    tickets: [{
      id: 'ticket-opaco',
      clientPhone: numeroSintetico,
      clientName: 'Nombre registrado de prueba',
      notes: `Aviso: ${numeroSintetico}`,
    }],
    cliente_telefono: numeroSintetico,
    contactoNoTipado: Number(numeroSintetico),
  }), {
    tickets: [{
      id: 'ticket-opaco',
      notes: 'Aviso: [número oculto]',
    }],
    contactoNoTipado: '[número oculto]',
  })
})
