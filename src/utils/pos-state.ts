import type { DailyRecord, Ticket } from '../types'

export interface RestoreRegisteredVisitsResult {
  records: Record<string, DailyRecord>
  restoredVisits: number
}

// A 409 from the state endpoint protects an audited visit that was missing
// from a stale local snapshot. Restore only those server-owned records while
// retaining the rest of the pending local state.
export const restoreMissingRegisteredVisits = (
  pendingRecords: Record<string, DailyRecord>,
  currentServerRecords: Record<string, DailyRecord>
): RestoreRegisteredVisitsResult => {
  const records = { ...pendingRecords }
  let restoredVisits = 0

  for (const [date, serverRecord] of Object.entries(currentServerRecords || {})) {
    const serverTickets = Array.isArray(serverRecord?.tickets) ? serverRecord.tickets : []
    const auditedTickets = serverTickets.filter((ticket: Ticket) => Boolean(ticket?.registeredBy))
    if (!auditedTickets.length) continue

    const localRecord = records[date]
    if (!localRecord) {
      // Restore the full day when its entire local record is missing so saved
      // expenses and closing data for that day are preserved too.
      records[date] = { ...serverRecord, tickets: [...serverTickets] }
      restoredVisits += auditedTickets.length
      continue
    }

    const localTickets = Array.isArray(localRecord.tickets) ? localRecord.tickets : []
    const localIds = new Set(localTickets.map((ticket) => String(ticket?.id ?? '')))
    const missingTickets = auditedTickets.filter((ticket) => !localIds.has(String(ticket.id ?? '')))
    if (!missingTickets.length) continue

    records[date] = { ...localRecord, tickets: [...localTickets, ...missingTickets] }
    restoredVisits += missingTickets.length
  }

  return { records, restoredVisits }
}
