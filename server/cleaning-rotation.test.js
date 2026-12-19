import test from 'node:test'
import assert from 'node:assert/strict'
import { getCleaningRotationWeeks } from '../src/utils/cleaningRotation.js'

test('inicia el lunes 12 y rota personas/lotes como pidió el usuario', () => {
  const [week1, week2, week3, week4] = getCleaningRotationWeeks('2026-10-12', 4)

  assert.equal(week1.mondayDate, '2026-10-12')
  assert.deepEqual(week1.monday.map(({ barber, lot }) => [barber, lot]), [['Sebastián', 1], ['Ángel', 2]])
  assert.deepEqual([week1.thursday.barber, week1.thursday.lot], ['David', 1])

  assert.deepEqual(week2.monday.map(({ barber, lot }) => [barber, lot]), [['David', 1], ['Sebastián', 2]])
  assert.deepEqual([week2.thursday.barber, week2.thursday.lot], ['Ángel', 2])
  assert.deepEqual(week2.thursday.tasks, ['Limpiar espejos, superficies y objetos.', 'Lavar las capas.'])

  assert.deepEqual(week3.monday.map(({ barber, lot }) => [barber, lot]), [['Ángel', 1], ['David', 2]])
  assert.deepEqual([week3.thursday.barber, week3.thursday.lot], ['Sebastián', 1])
  assert.deepEqual(week3.thursday.tasks, ['Limpiar espejos, superficies y objetos.', 'Lavar toallas y trapos.'])

  assert.deepEqual(week4.monday.map(({ barber, lot }) => [barber, lot]), [['Sebastián', 1], ['Ángel', 2]])
  assert.deepEqual([week4.thursday.barber, week4.thursday.lot], ['David', 2])
})

test('las tareas que acompaña cada lote son distintas según el día', () => {
  const [week] = getCleaningRotationWeeks('2026-10-12', 1)
  const mondayLot1 = week.monday.find(({ barber }) => barber === 'Sebastián')
  const mondayLot2 = week.monday.find(({ barber }) => barber === 'Ángel')

  assert.deepEqual(mondayLot1.tasks, ['Limpiar espejos, superficies y objetos.', 'Barrer afuera.'])
  assert.deepEqual(mondayLot2.tasks, ['Barrer y trapear la barbería.', 'Lavar el baño.'])
  assert.deepEqual(week.thursday.tasks, ['Limpiar espejos, superficies y objetos.', 'Lavar toallas y trapos.'])
})

test('una consulta anterior al inicio se ancla a la semana del 12 de octubre', () => {
  assert.equal(getCleaningRotationWeeks('2026-10-05', 1)[0].mondayDate, '2026-10-12')
})
