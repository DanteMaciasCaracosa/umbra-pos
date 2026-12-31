import React, { useState, useEffect, useMemo } from 'react'
import { ChevronDown, Minus, Plus, X } from 'lucide-react'
import { Ticket, CitaAdmin, BarberId } from '../../types'
import { fasesDelDia, nombreBarbero } from '../../utils/equipo'
import { ROSTER_CHANGE_DATE, SERVICES_LIST, calculateTicketTotals, getBarbersForDate, getServicePrice, normalizeBarberSelection } from '../../utils/calculations'
import { createFixedProductLine, getProductQuantity } from '../../utils/productCatalog'
import { createRecordId, formatCurrency, formatDateFull, formatTime, getLocalDateKey, montoATexto, montoTecleado } from '../../utils/formatting'
import { CampoDinero } from '../CampoDinero'
import { esAdmin } from '../../utils/adminAuth'

interface CrearTicketModalProps {
  onClose: () => void
  onSave: (ticket: Ticket, applyBarberSelectionToDay?: boolean) => void | Promise<void>
  editingTicket?: Ticket
  appointment?: CitaAdmin
  defaultDate?: string
  defaultBarbers?: BarberId[]
}

export const CrearTicketModal: React.FC<CrearTicketModalProps> = ({
  onClose, onSave, editingTicket, appointment, defaultDate, defaultBarbers,
}) => {
  const admin = esAdmin()
  const calculationDate = editingTicket?.date || defaultDate || getLocalDateKey()
  const isEditingTicket = Boolean(editingTicket)
  const ticketBarbersKey = editingTicket?.participatingBarbers?.join('|') || ''
  const defaultBarbersKey = defaultBarbers?.join('|') || ''
  const savedDayDefault = Array.isArray(defaultBarbers) && defaultBarbers.length > 0
    ? normalizeBarberSelection(defaultBarbers, calculationDate)
    : []
  const selectionDefaultKey = isEditingTicket ? '' : defaultBarbersKey
  const selectionKey = [editingTicket?.id || 'new', calculationDate, ticketBarbersKey, selectionDefaultKey].join(':')
  const initialBarbers = useMemo(() => normalizeBarberSelection(
    isEditingTicket
      ? (ticketBarbersKey ? ticketBarbersKey.split('|') : undefined)
      : (selectionDefaultKey ? selectionDefaultKey.split('|') : undefined),
    calculationDate
  ), [isEditingTicket, ticketBarbersKey, selectionDefaultKey, calculationDate])
  // Quien ya se fue solo aparece en los tickets donde ya estaba.
  const atienden = calculationDate < ROSTER_CHANGE_DATE ? getBarbersForDate(calculationDate) : fasesDelDia(calculationDate).map((x) => x.id)
  const roster = [...atienden, ...(isEditingTicket ? initialBarbers.filter((x) => !atienden.includes(x)) : [])]
  const [selectedServices, setSelectedServices] = useState<Record<string, number>>({})
  const [selectedBarbers, setSelectedBarbers] = useState<BarberId[]>(initialBarbers)
  const [showBarbers, setShowBarbers] = useState(false)
  const [applyBarbersToDay, setApplyBarbersToDay] = useState(false)
  const [powderQuantity, setPowderQuantity] = useState(0)
  const [tipText, setTipText] = useState('')
  const tip = montoTecleado(tipText) || 0
  // El mismo identificador en todos los intentos: si se perdió la respuesta, volver a guardar no cobra dos veces.
  const [nuevoId] = useState(createRecordId)
  const [notes, setNotes] = useState('')
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')

  useEffect(() => {
    setSelectedBarbers(initialBarbers)
    setShowBarbers(false)
    setApplyBarbersToDay(false)
    setPowderQuantity(getProductQuantity((editingTicket?.products || []).find((item) => item.id === 'polvo') || createFixedProductLine('polvo')))
    if (editingTicket) {
      // Cargar servicios
      const services: Record<string, number> = {}
      editingTicket.items.forEach((item) => {
        services[item.serviceId] = item.quantity
      })
      setSelectedServices(services)
      // Cargar propina y notas
      setTipText(montoATexto(editingTicket.tip))
      setNotes(editingTicket.notes || '')
    }
  }, [editingTicket, initialBarbers, selectionKey])

  const handleServiceToggle = (serviceId: string) => {
    setSelectedServices((prev) => {
      const newState = { ...prev }
      if (newState[serviceId]) {
        delete newState[serviceId]
      } else {
        newState[serviceId] = 1
      }
      return newState
    })
  }

  // «Aplicar al resto del día» solo se habilita si lo marcado es distinto de lo que ya viene marcado ese día.
  const delDia = normalizeBarberSelection(defaultBarbers, calculationDate)
  const marcados = roster.filter((x) => selectedBarbers.includes(x))
  const distinto = marcados.length > 0 && (marcados.length !== delDia.length || marcados.some((x) => !delDia.includes(x)))

  const items = Object.entries(selectedServices).map(([serviceId, quantity]) => ({
    serviceId,
    quantity,
  }))

  // Ceras históricas se conservan al editar, pero el único producto nuevo disponible es polvo.
  const legacyProducts = (editingTicket?.products || []).filter((item) => item.id !== 'polvo')
  const powder = createFixedProductLine('polvo', powderQuantity)
  const products = [...legacyProducts, ...(powderQuantity > 0 ? [powder] : [])]
  const totals = calculateTicketTotals(items, products, tip, calculationDate)

  const handleSave = async () => {
    if (items.length > 0 && selectedBarbers.length === 0) {
      setSaveError('Selecciona al menos un barbero.')
      return
    }
    if (items.length === 0 && products.length === 0 && tip === 0) {
      alert('Agrega al menos un servicio o producto')
      return
    }

    const now = new Date().toISOString()
    const ticket: Ticket = {
      id: editingTicket?.id || nuevoId,
      date: calculationDate,
      timestamp: editingTicket?.timestamp || (appointment?.status_cita === 'inasistencia' ? appointment.inicio : now),
      items,
      participatingBarbers: items.length ? roster.filter((barber) => selectedBarbers.includes(barber)) : [],
      ...(editingTicket?.registeredBy ? { registeredBy: editingTicket.registeredBy } : {}),
      ...(editingTicket?.registeredAt ? { registeredAt: editingTicket.registeredAt } : {}),
      ...(appointment ? {
        appointmentId: appointment.id,
        ...(admin ? {clientName: appointment.cliente_nombre || ''} : {}),
        ...(admin && appointment.cliente_telefono
          ? {clientPhone: appointment.cliente_telefono}
          : {}),
      } : editingTicket?.appointmentId ? {
        appointmentId: editingTicket.appointmentId,
        ...(admin ? {clientName: editingTicket.clientName || ''} : {}),
        ...(admin && editingTicket.clientPhone ? {clientPhone: editingTicket.clientPhone} : {}),
      } : {}),
       products,
      tip,
      total: totals.total,
      subtotal: totals.subtotal,
      notes,
    }

    setSaving(true)
    setSaveError('')
    try {
      await onSave(ticket, applyBarbersToDay && distinto && items.length > 0)
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : 'No se pudo guardar la visita.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 bg-black/50 z-[9999] flex flex-col items-center justify-end sm:justify-center p-0 sm:p-4">
      <div className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-3xl flex flex-col overflow-hidden border-t-2 sm:border-2 border-gray-300 max-h-[100dvh] sm:max-h-[90vh]">
        {/* Header */}
        <div className="flex items-center justify-between p-6 border-b-2 border-gray-300 bg-gray-50">
          <h2 className="text-2xl font-black text-black">
            {appointment?.status_cita === 'inasistencia'
              ? 'CORREGIR INASISTENCIA'
              : appointment ? 'REGISTRAR VISITA' : editingTicket ? 'EDITAR TICKET' : 'NUEVO TICKET'}
          </h2>
          <button
            onClick={onClose}
            className="p-2 hover:bg-gray-200 rounded-full transition-all"
          >
            <X className="w-6 h-6 text-black" />
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-6 space-y-8 bg-white">
          {appointment && (
            <div className="rounded-2xl border border-blue-200 bg-blue-50 p-4">
              <p className="mt-1 font-bold text-zinc-900">
                {appointment.cliente_nombre || (admin ? 'Cliente' : 'Cliente sin registro')}
                {admin && appointment.cliente_telefono ? ` · ${appointment.cliente_telefono}` : ''}
              </p>
              <p className="mt-1 text-sm text-zinc-600">
                {formatDateFull(appointment.inicio)} · {formatTime(appointment.inicio)}
              </p>
            </div>
          )}
          {/* Servicios */}
          <div>
            <h3 className="text-xs font-black text-gray-700 uppercase tracking-widest mb-4">
              Servicios
            </h3>
            <div className="grid grid-cols-2 gap-3">
              {SERVICES_LIST.map((service) => (
                <button
                  key={service.id}
                  onClick={() => handleServiceToggle(service.id)}
                  className={`p-4 rounded-2xl border-2 transition-all text-center font-bold ${
                    selectedServices[service.id]
                      ? 'border-black bg-black text-white'
                      : 'border-gray-300 bg-white text-black hover:border-black'
                  }`}
                >
                  <p className="text-sm">{service.name}</p>
                  <p className="text-lg font-black mt-2">${getServicePrice(service.id, calculationDate)}</p>
                </button>
              ))}
            </div>
          </div>

          {/* Productos disponibles durante una visita. Las ceras ya no se ofrecen. */}
          <div>
            <h3 className="mb-4 text-xs font-black uppercase tracking-widest text-gray-700">
              Productos
            </h3>
            <article className="rounded-2xl border-2 border-gray-200 bg-gray-50 p-4">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-bold text-gray-900">Polvo</p>
                  <p className="mt-1 text-sm text-gray-600">{formatCurrency(200)} por unidad</p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    aria-label="Quitar una unidad de polvo"
                    onClick={() => setPowderQuantity((value) => Math.max(0, value - 1))}
                    className="rounded-lg bg-white p-2 text-gray-800 shadow-sm"
                  >
                    <Minus className="h-4 w-4" />
                  </button>
                  <span className="min-w-6 text-center text-lg font-bold text-gray-900">{powderQuantity}</span>
                  <button
                    type="button"
                    aria-label="Agregar una unidad de polvo"
                    onClick={() => setPowderQuantity((value) => value + 1)}
                    className="rounded-lg bg-white p-2 text-gray-800 shadow-sm"
                  >
                    <Plus className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </article>
          </div>

          {/* Participating barbers; collapsed to keep ticket entry compact. */}
          <div className="overflow-hidden rounded-2xl border border-zinc-200 bg-white">
            <button
              type="button"
              aria-expanded={showBarbers}
              onClick={() => setShowBarbers((expanded) => !expanded)}
              className="flex w-full items-center justify-between px-4 py-3 text-sm font-bold text-zinc-800"
            >
              <span>Barberos</span>
              <ChevronDown className={`h-4 w-4 transition-transform ${showBarbers ? 'rotate-180' : ''}`} />
            </button>
            {showBarbers && (
              <div className="space-y-2 border-t border-zinc-100 px-4 py-3">
                {roster.map((barber) => (
                  <label key={barber} className="flex min-h-9 items-center gap-3 text-sm font-medium text-zinc-800">
                    <input
                      type="checkbox"
                      checked={selectedBarbers.includes(barber)}
                      onChange={(event) => {
                        setSaveError('')
                        setSelectedBarbers((current) => event.target.checked
                          ? roster.filter((name) => current.includes(name) || name === barber)
                          : current.filter((name) => name !== barber))
                      }}
                      className="h-4 w-4 accent-zinc-900"
                    />
                    {nombreBarbero(barber)}
                  </label>
                ))}
                {items.length > 0 && selectedBarbers.length === 0 && (
                  <p role="alert" className="text-xs font-semibold text-red-700">Selecciona al menos un barbero.</p>
                )}
                <label
                  htmlFor="apply-barbers-to-day"
                  className={`mt-2 flex items-start gap-3 rounded-xl border-2 px-3 py-3 transition-colors ${
                    !distinto
                      ? 'cursor-not-allowed border-zinc-100 bg-zinc-50 text-zinc-400'
                      : applyBarbersToDay && distinto
                        ? 'cursor-pointer border-amber-500 bg-amber-50 text-amber-950 shadow-sm'
                        : 'cursor-pointer border-zinc-200 bg-white text-zinc-700 hover:border-amber-400'
                  }`}
                >
                  <input
                    id="apply-barbers-to-day"
                    name="applyBarberSelectionToDay"
                    type="checkbox"
                    disabled={!distinto}
                    checked={applyBarbersToDay && distinto}
                    onChange={(event) => setApplyBarbersToDay(event.target.checked)}
                    className="mt-0.5 h-5 w-5 shrink-0 accent-amber-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600 focus-visible:ring-offset-2"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2 text-sm font-bold">
                      Aplicar al resto del día
                      {applyBarbersToDay && distinto && (
                        <span className="rounded-full bg-amber-600 px-2 py-0.5 text-[10px] font-black uppercase tracking-wide text-white">
                          Activado
                        </span>
                      )}
                    </span>
                    <span className="mt-1 block text-xs leading-5 opacity-80">
                      Guardar esta selección como predeterminada para los siguientes tickets de hoy.
                    </span>
                    {!applyBarbersToDay && savedDayDefault.length > 0 && (
                      <span className="mt-1 block text-xs font-semibold text-emerald-700">
                        Predeterminado guardado: {savedDayDefault.join(', ')}
                      </span>
                    )}
                  </span>
                </label>
              </div>
            )}
          </div>

          {/* Propina */}
          <div>
            <label className="block font-bold text-black mb-3 text-sm">PROPINA ($)</label>
            <div className="relative">
              <span className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-500 font-bold text-lg">
                $
              </span>
              <CampoDinero
                value={tipText}
                onChange={setTipText}
                etiqueta="Propina"
                placeholder="0"
                className="w-full pl-8 pr-4 py-3 bg-white border-2 border-gray-300 rounded-2xl text-black placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-black font-semibold text-lg"
              />
            </div>
          </div>

          {/* Notas */}
          <div>
            <label className="block font-bold text-black mb-3 text-sm">NOTAS (OPCIONAL)</label>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full px-4 py-3 bg-white border-2 border-gray-300 rounded-2xl text-black placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-black resize-none font-semibold"
              rows={3}
              placeholder="Detalles..."
            />
          </div>
        </div>

        {/* Footer */}
        <div className="border-t-2 border-gray-300 px-5 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))] space-y-3 bg-gray-50">
          {saveError && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">{saveError}</p>}
          <div>
            <div className="space-y-1 text-sm font-semibold">
              {totals.serviceSubtotal > 0 && (
                <div className="flex justify-between text-gray-700">
                  <span>Servicios</span>
                  <span>{formatCurrency(totals.serviceSubtotal)}</span>
                </div>
              )}
              {totals.tip > 0 && (
                <div className="flex justify-between text-green-600">
                  <span>Propina</span>
                  <span>+{formatCurrency(totals.tip)}</span>
                </div>
              )}
              <div className="flex justify-between text-black font-black text-xl">
                <span>TOTAL</span>
                <span>{formatCurrency(totals.total)}</span>
              </div>
            </div>
          </div>

          <div className="flex gap-3">
            <button
              onClick={onClose}
              className="flex-1 min-h-12 px-3 bg-gray-200 hover:bg-gray-300 text-black font-bold rounded-2xl transition-all"
            >
              CANCELAR
            </button>
            <button
              onClick={() => void handleSave()}
              disabled={saving || (items.length > 0 && selectedBarbers.length === 0)}
              className="flex-[2] min-h-12 px-3 py-3 bg-black hover:bg-gray-900 disabled:bg-zinc-400 text-white font-bold rounded-2xl transition-all text-lg leading-tight"
            >
              {saving ? 'GUARDANDO…' : appointment ? 'REGISTRAR VISITA' : 'GUARDAR'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
