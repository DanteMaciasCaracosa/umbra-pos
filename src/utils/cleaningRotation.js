const DAY_MS = 24 * 60 * 60 * 1000
const WEEK_MS = 7 * DAY_MS
const START_MONDAY = Date.UTC(2026, 9, 12)

const MONDAY_ROTATION = [
  ['Sebastián', 'Ángel'],
  ['David', 'Sebastián'],
  ['Ángel', 'David'],
]
const THURSDAY_ROTATION = ['David', 'Ángel', 'Sebastián']
const MONDAY_START_LOT = { Ángel: 2, David: 1, Sebastián: 1 }

const MONDAY_TASKS = {
  1: ['Limpiar espejos, superficies y objetos.', 'Barrer afuera.'],
  2: ['Barrer y trapear la barbería.', 'Lavar el baño.'],
}
const THURSDAY_TASKS = {
  1: ['Limpiar espejos, superficies y objetos.', 'Lavar toallas y trapos.'],
  2: ['Limpiar espejos, superficies y objetos.', 'Lavar las capas.'],
}

function parseDateKey(value) {
  const match = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!match) throw new Error('La fecha debe estar en formato YYYY-MM-DD.')
  const timestamp = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
  if (new Date(timestamp).toISOString().slice(0, 10) !== value) throw new Error('La fecha no es válida.')
  return timestamp
}

function mondayOf(timestamp) {
  const date = new Date(timestamp)
  const weekday = date.getUTCDay()
  const offset = (weekday + 6) % 7
  return timestamp - offset * DAY_MS
}

function dateKey(timestamp) {
  return new Date(timestamp).toISOString().slice(0, 10)
}

function mondayLotFor(barber, weekIndex) {
  let previousMondayTurns = 0
  for (let previousWeek = 0; previousWeek < weekIndex; previousWeek += 1) {
    if (MONDAY_ROTATION[previousWeek % MONDAY_ROTATION.length].includes(barber)) {
      previousMondayTurns += 1
    }
  }
  return ((MONDAY_START_LOT[barber] - 1 + previousMondayTurns) % 2) + 1
}

function assignment(barber, lot, tasks) {
  return { barber, lot, tasks: [...tasks[lot]] }
}

export function getCleaningRotationWeeks(referenceDate, count = 3) {
  if (!Number.isInteger(count) || count < 1 || count > 12) {
    throw new Error('La cantidad de semanas debe estar entre 1 y 12.')
  }
  const referenceMonday = Math.max(mondayOf(parseDateKey(referenceDate)), START_MONDAY)
  const firstWeekIndex = Math.floor((referenceMonday - START_MONDAY) / WEEK_MS)

  return Array.from({ length: count }, (_, offset) => {
    const weekIndex = firstWeekIndex + offset
    const monday = referenceMonday + offset * WEEK_MS
    const mondayAssignments = MONDAY_ROTATION[weekIndex % MONDAY_ROTATION.length]
      .map((barber) => assignment(barber, mondayLotFor(barber, weekIndex), MONDAY_TASKS))
    const thursdayBarber = THURSDAY_ROTATION[weekIndex % THURSDAY_ROTATION.length]
    const thursdayLot = (weekIndex % 2) + 1

    return {
      weekNumber: weekIndex + 1,
      mondayDate: dateKey(monday),
      thursdayDate: dateKey(monday + 3 * DAY_MS),
      monday: mondayAssignments,
      thursday: assignment(thursdayBarber, thursdayLot, THURSDAY_TASKS),
    }
  })
}

export function formatCleaningDate(date) {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString('es-MX', {
    timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
  })
}
