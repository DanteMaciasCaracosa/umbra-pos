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

// Los tres de siempre siguen su rol; con otro equipo se turnan en orden: dos el lunes y uno el jueves, cambiando de tareas en cada turno.
const deSiempre = (lista) => lista.length === THURSDAY_ROTATION.length && THURSDAY_ROTATION.every((x) => lista.includes(x))
function lunesDeOtroEquipo(lista, semana) {
  if (!lista.length) return []
  if (lista.length === 1) return [{ barber: lista[0], lot: 1, tasks: [...MONDAY_TASKS[1], ...MONDAY_TASKS[2]] }]
  return [0, 1].map((i) => assignment(lista[(semana + i) % lista.length], i + 1, MONDAY_TASKS))
}

/** quienes(fecha) devuelve los identificadores de quienes trabajan ese día, en el orden de sus fases. */
export function getCleaningRotationWeeks(referenceDate, count = 3, quienes = () => THURSDAY_ROTATION) {
  if (!Number.isInteger(count) || count < 1 || count > 12) {
    throw new Error('La cantidad de semanas debe estar entre 1 y 12.')
  }
  const referenceMonday = Math.max(mondayOf(parseDateKey(referenceDate)), START_MONDAY)
  const firstWeekIndex = Math.floor((referenceMonday - START_MONDAY) / WEEK_MS)

  return Array.from({ length: count }, (_, offset) => {
    const weekIndex = firstWeekIndex + offset
    const monday = referenceMonday + offset * WEEK_MS
    const thursday = monday + 3 * DAY_MS
    const delLunes = quienes(dateKey(monday))
    const delJueves = quienes(dateKey(thursday))
    const mondayAssignments = deSiempre(delLunes)
      ? MONDAY_ROTATION[weekIndex % MONDAY_ROTATION.length].map((barber) => assignment(barber, mondayLotFor(barber, weekIndex), MONDAY_TASKS))
      : lunesDeOtroEquipo(delLunes, weekIndex)
    const n = Math.max(1, delJueves.length)
    const [thursdayBarber, thursdayLot] = deSiempre(delJueves)
      ? [THURSDAY_ROTATION[weekIndex % THURSDAY_ROTATION.length], (weekIndex % 2) + 1]
      : [delJueves[(weekIndex + 2) % n] || '', (Math.floor(weekIndex / n) % 2) + 1]

    return {
      weekNumber: weekIndex + 1,
      mondayDate: dateKey(monday),
      thursdayDate: dateKey(thursday),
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
