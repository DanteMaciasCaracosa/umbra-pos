import React, { useEffect, useState } from 'react'
import { Minus, Plus, X } from 'lucide-react'
import type { Ticket } from '../../types'
import { calculateTicketTotals } from '../../utils/calculations'
import { createFixedProductLine, getProductQuantity } from '../../utils/productCatalog'
import { createRecordId, formatCurrency, getLocalDateKey } from '../../utils/formatting'
import { esAdmin } from '../../utils/adminAuth'

interface RegistrarProductoModalProps {
  onClose: () => void
  onSave: (ticket: Ticket) => void | Promise<void>
  defaultDate?: string
  editingTicket?: Ticket
}

export const RegistrarProductoModal: React.FC<RegistrarProductoModalProps> = ({
  onClose, onSave, defaultDate, editingTicket,
}) => {
  const [quantity, setQuantity] = useState(0)
  const [nuevoId] = useState(createRecordId)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const admin = esAdmin()
  const date = editingTicket?.date || defaultDate || getLocalDateKey()
  const product = createFixedProductLine('polvo', quantity)
  const preservedHistoricalProducts = editingTicket?.products.filter((item) => item.id !== 'polvo') || []
  const products = [...preservedHistoricalProducts, ...(quantity > 0 ? [product] : [])]
  const items = editingTicket?.items || []
  const tip = editingTicket?.tip || 0
  const totals = calculateTicketTotals(items, products, tip, date)
  const unitMargin = product.amount > 0 && product.quantity
    ? (product.amount / product.quantity) - (product.cost || 0)
    : 200 - 116.6

  useEffect(() => {
    if (editingTicket) {
      setQuantity(getProductQuantity(editingTicket.products.find((item) => item.id === 'polvo') || createFixedProductLine('polvo')))
    }
  }, [editingTicket])

  const save = async () => {
    if (quantity < 1) {
      setError('Selecciona al menos una unidad.')
      return
    }
    const now = new Date().toISOString()
    const ticket: Ticket = {
      id: editingTicket?.id || nuevoId,
      date,
      timestamp: editingTicket?.timestamp || now,
      items,
      ...(editingTicket?.participatingBarbers
        ? {participatingBarbers: editingTicket.participatingBarbers} : {}),
      ...(editingTicket?.registeredBy ? {registeredBy: editingTicket.registeredBy} : {}),
      ...(editingTicket?.registeredAt ? {registeredAt: editingTicket.registeredAt} : {}),
      ...(editingTicket?.appointmentId ? {
        appointmentId: editingTicket.appointmentId,
        ...(editingTicket.appointmentStart ? {appointmentStart: editingTicket.appointmentStart} : {}),
        ...(admin ? {clientName: editingTicket.clientName || ''} : {}),
        ...(admin && editingTicket.clientPhone ? {clientPhone: editingTicket.clientPhone} : {}),
      } : {}),
      products,
      tip,
      subtotal: totals.subtotal,
      total: totals.total,
      ...(editingTicket?.notes ? {notes: editingTicket.notes} : {}),
    }

    setSaving(true)
    setError('')
    try {
      await onSave(ticket)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo guardar la venta.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-[9999] flex flex-col items-center justify-end bg-black sm:justify-center sm:bg-black/50 sm:p-4">
      <div className="flex max-h-[100dvh] w-full flex-col overflow-hidden rounded-t-3xl border-t-2 border-zinc-200 bg-white sm:max-h-[90vh] sm:max-w-md sm:rounded-3xl sm:border-2">
        <header className="flex items-center justify-between border-b border-zinc-200 bg-zinc-50 p-5">
          <h2 className="text-xl font-black text-zinc-900">{editingTicket ? 'EDITAR PRODUCTO' : 'VENTA DE PRODUCTO'}</h2>
          <button type="button" aria-label="Cerrar" onClick={onClose} className="rounded-full p-2 hover:bg-zinc-200">
            <X className="h-5 w-5" />
          </button>
        </header>

        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          <article className="rounded-2xl border border-zinc-200 bg-zinc-50 p-4">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 className="font-bold text-zinc-900">Polvo</h3>
                <p className="mt-1 text-sm text-zinc-600">{formatCurrency(200)} por unidad</p>
                <p className="mt-1 text-xs text-zinc-500">Costo {formatCurrency(116.6)} · Margen {formatCurrency(unitMargin)} por unidad</p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <button type="button" aria-label="Quitar una unidad" onClick={() => setQuantity((value) => Math.max(0, value - 1))}
                  className="rounded-lg bg-white p-2 text-zinc-800 shadow-sm">
                  <Minus className="h-4 w-4" />
                </button>
                <span className="min-w-6 text-center text-lg font-bold text-zinc-900">{quantity}</span>
                <button type="button" aria-label="Agregar una unidad" onClick={() => setQuantity((value) => value + 1)}
                  className="rounded-lg bg-white p-2 text-zinc-800 shadow-sm">
                  <Plus className="h-4 w-4" />
                </button>
              </div>
            </div>
          </article>
        </div>

        <footer className="space-y-3 border-t border-zinc-200 bg-zinc-50 p-5">
          {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-700">{error}</p>}
          <div className="flex items-center justify-between rounded-xl bg-white p-4 font-bold">
            <span>Venta de polvo</span>
            <span>{formatCurrency(product.amount)}</span>
          </div>
          <button type="button" disabled={saving} onClick={() => void save()}
            className="w-full rounded-2xl bg-zinc-900 py-4 font-bold text-white disabled:bg-zinc-400">
            {saving ? 'GUARDANDO…' : 'GUARDAR'}
          </button>
          <button type="button" onClick={onClose}
            className="w-full rounded-2xl bg-zinc-200 py-3 font-bold text-zinc-900">
            Cancelar
          </button>
        </footer>
      </div>
    </div>
  )
}
