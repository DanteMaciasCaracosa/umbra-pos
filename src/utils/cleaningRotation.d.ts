export interface CleaningAssignment {
  barber: string
  lot: 1 | 2
  tasks: string[]
}

export interface CleaningWeek {
  weekNumber: number
  mondayDate: string
  thursdayDate: string
  monday: CleaningAssignment[]
  thursday: CleaningAssignment
}

export function getCleaningRotationWeeks(referenceDate: string, count?: number, quienes?: (fecha: string) => string[]): CleaningWeek[]
export function formatCleaningDate(date: string): string
