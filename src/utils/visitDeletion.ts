export const NO_SHOW_WINDOW_MS = 2 * 60 * 60 * 1000

export const AFTER_TWO_HOURS_DELETE_WARNING =
  'Ya transcurrieron 2 horas desde la cita. Si eliminas el registro, la cita se marcará inmediatamente como inasistencia y se enviará la notificación de WhatsApp al cliente. ¿Deseas continuar?'

const BEFORE_TWO_HOURS_DELETE_WARNING =
  'Se eliminará el ticket y la cita volverá a Pendiente. Si no registras nuevamente la visita antes de que se cumplan 2 horas desde la cita, el sistema la marcará automáticamente como inasistencia y enviará la notificación correspondiente. ¿Deseas continuar?'

export const isNoShowDueForVisit = (appointmentStart?: string, now = Date.now()): boolean => {
  if (!appointmentStart) return false
  const start = new Date(appointmentStart).getTime()
  return Number.isFinite(start) && now >= start + NO_SHOW_WINDOW_MS
}

export interface VisitDeletionConfirmationError extends Error {
  confirmationRequired?: boolean
}

export interface VisitDeletionOptions {
  appointmentStart?: string
  now?: number
  confirm: (message: string) => boolean
  deleteVisit: (confirmAfterTwoHours: boolean) => Promise<unknown>
}

export async function confirmAndDeleteVisit({
  appointmentStart,
  now = Date.now(),
  confirm,
  deleteVisit,
}: VisitDeletionOptions): Promise<{deleted: boolean; confirmedAfterTwoHours: boolean}> {
  const afterTwoHours = isNoShowDueForVisit(appointmentStart, now)
  const warning = appointmentStart
    ? afterTwoHours ? AFTER_TWO_HOURS_DELETE_WARNING : BEFORE_TWO_HOURS_DELETE_WARNING
    : '¿Eliminar este registro?'
  if (!confirm(warning)) return {deleted: false, confirmedAfterTwoHours: false}

  try {
    await deleteVisit(afterTwoHours)
    return {deleted: true, confirmedAfterTwoHours: afterTwoHours}
  } catch (error) {
    const confirmationRequired = typeof error === 'object' && error !== null
      && 'confirmationRequired' in error
      && (error as VisitDeletionConfirmationError).confirmationRequired === true
    if (!confirmationRequired) throw error
    if (!confirm(AFTER_TWO_HOURS_DELETE_WARNING)) {
      return {deleted: false, confirmedAfterTwoHours: false}
    }
    await deleteVisit(true)
    return {deleted: true, confirmedAfterTwoHours: true}
  }
}
