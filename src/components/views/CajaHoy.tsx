import React, { useState, useEffect } from 'react'
import { ChevronDown, Lock } from 'lucide-react'
import { usePos } from '../../context/PosContext'
import { CrearTicketModal } from '../Modals/CrearTicketModal'
import { RegistrarGastoModal } from '../Modals/RegistrarGastoModal'
import { RegistrarProductoModal } from '../Modals/RegistrarProductoModal'
import { SERVICES_LIST, getServicePrice, getTicketBarbers, calculateTicketTotal, calculateTicketTotals, calculateFinancialSummary } from '../../utils/calculations'
import { formatCurrency, formatDateFull, formatNumberInput, formatTime, parseMoneyInput } from '../../utils/formatting'
import { Ticket, Expense, RetardoBarbero, CitaAdmin } from '../../types'
import { esAdmin } from '../../utils/adminAuth'
import { getRetardos } from '../../utils/adminApi'
import { CitasCaja } from './CitasCaja'
import { CitaAdministracionDetalle } from './CitasAdministracion'
import { ClientChat } from './ClientChat'
import { ClientSearch } from './ClientSearch'
import { ClientProfile } from './ClientProfile'
import { getExpenseDisplayName } from '../../utils/expenseDisplay'
import { confirmAndDeleteVisit } from '../../utils/visitDeletion'
import {
  calculateProductCost,
  calculateProductGrossMargin,
  getProductQuantity,
  isProductOnlyTicket,
  isPowderSaleTicket,
} from '../../utils/productCatalog'

type ViewTab = 'tickets' | 'productos' | 'gastos'

export const CajaHoy: React.FC = () => {
  const {
    currentDate,
    records,
    getOrCreateRecord,
    addTicket,
    updateTicket,
    deleteTicket,
    addExpense,
    updateExpense,
    deleteExpense,
    closeDay,
    updateClosingCash,
    setNavHidden,
  } = usePos()

  const [showTicketModal, setShowTicketModal] = useState(false)
  const [showProductModal, setShowProductModal] = useState(false)
  const [showExpenseModal, setShowExpenseModal] = useState(false)
  const [showClosing, setShowClosing] = useState(false)
  const [closingCash, setClosingCash] = useState('')
  const [editingClosure, setEditingClosure] = useState(false)
  const [expandedTicket, setExpandedTicket] = useState<string | null>(null)
  const [expandedExpense, setExpandedExpense] = useState<string | null>(null)
  const [editingTicket, setEditingTicket] = useState<Ticket | null>(null)
  const [editingProductSale, setEditingProductSale] = useState<Ticket | null>(null)
  const [selectedAppointmentForDetail, setSelectedAppointmentForDetail] = useState<CitaAdmin | null>(null)
  const [selectedChatAppointment, setSelectedChatAppointment] = useState<CitaAdmin | null>(null)
  const [selectedClient, setSelectedClient] = useState<{telefono: string; nombre: string} | null>(null)
  const [citasRefreshToken, setCitasRefreshToken] = useState(0)
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null)
  const [activeTab, setActiveTab] = useState<ViewTab>('tickets')
  const [todayRetardos, setTodayRetardos] = useState<RetardoBarbero[]>([])

  useEffect(() => {
    let cancelled = false
    getRetardos({ from: currentDate, to: currentDate })
      .then(({ data }) => { if (!cancelled) setTodayRetardos(data) })
      .catch(() => { if (!cancelled) setTodayRetardos([]) })
    return () => { cancelled = true }
  }, [currentDate])

  // El gerente opera la caja pero no ve ni toca nada de gastos.
  const admin = esAdmin()

  // Oculta la barra de navegación cuando cualquier modal está abierto
  useEffect(() => {
    const anyModalOpen =
      showTicketModal || showProductModal || showExpenseModal || showClosing
    setNavHidden(anyModalOpen)
    return () => setNavHidden(false)
  }, [showTicketModal, showProductModal, showExpenseModal, showClosing, setNavHidden])

  const formatDateSpanish = (dateString: string) => {
    const date = new Date(dateString + 'T00:00:00')
    return date.toLocaleDateString('es-ES', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    })
      .split(' ')
      .map((word, i) => (i === 0 ? word.charAt(0).toUpperCase() + word.slice(1) : word))
      .join(' ')
  }

  const record = getOrCreateRecord(currentDate)

  const totalIncome = record.tickets.reduce((sum, t) => sum + calculateTicketTotal(t, currentDate), 0)
  const dailySummary = calculateFinancialSummary([{ date: currentDate, record }], todayRetardos)
  const serviceTickets = record.tickets.filter((ticket) => !isProductOnlyTicket(ticket))
  const powderSales = record.tickets.filter(isPowderSaleTicket)

  const handleSaveTicket = async (ticket: Ticket, applyBarberSelectionToDay = false) => {
    if (editingTicket) {
      await updateTicket(currentDate, editingTicket.id, ticket, applyBarberSelectionToDay)
      setEditingTicket(null)
    } else {
      await addTicket(currentDate, ticket, applyBarberSelectionToDay)
      if (ticket.appointmentId) setCitasRefreshToken((current) => current + 1)
    }
    setShowTicketModal(false)
  }

  const handleSaveProductSale = async (ticket: Ticket) => {
    if (editingProductSale) await updateTicket(currentDate, editingProductSale.id, ticket)
    else await addTicket(currentDate, ticket)
    setShowProductModal(false)
    setEditingProductSale(null)
  }

  const handleSaveExpense = (expense: Expense) => {
    if (editingExpense) {
      updateExpense(currentDate, editingExpense.id, expense)
      setEditingExpense(null)
    } else {
      addExpense(currentDate, expense)
    }
    setShowExpenseModal(false)
  }

  const handleCloseDay = () => {
    const cash = closingCash ? parseMoneyInput(closingCash) : totalIncome
    if (cash === null) return
    if (editingClosure) updateClosingCash(currentDate, cash)
    else closeDay(currentDate, cash)
    setShowClosing(false)
    setEditingClosure(false)
  }

  const handleEditTicket = (ticket: Ticket) => {
    if (!admin && (ticket.registeredBy
      ? ticket.registeredBy !== 'gerente'
      : Boolean(ticket.appointmentId))) {
      window.alert('Solo puedes corregir visitas que registraste tú.')
      return
    }
    setEditingTicket(ticket)
    setShowTicketModal(true)
  }

  const handleDeleteTicket = async (ticket: Ticket) => {
    if (!admin && ticket.registeredBy !== 'gerente') return
    try {
      const result = await confirmAndDeleteVisit({
        appointmentStart: ticket.appointmentStart,
        confirm: (message) => window.confirm(message),
        deleteVisit: (confirmAfterTwoHours) => deleteTicket(currentDate, ticket.id, confirmAfterTwoHours),
      })
      if (result.deleted && ticket.appointmentId) setCitasRefreshToken((current) => current + 1)
    } catch (error) {
      window.alert(error instanceof Error ? error.message : 'No se pudo eliminar el registro.')
    }
  }

  const handleEditExpense = (expense: Expense) => {
    setEditingExpense({...expense, description: getExpenseDisplayName(expense)})
    setShowExpenseModal(true)
  }

  const handleDeleteExpense = (expense: Expense) => {
    if (!window.confirm(`¿Eliminar el registro "${getExpenseDisplayName(expense)}" por ${formatCurrency(expense.amount)}?`)) return
    deleteExpense(currentDate, expense.id)
  }

  const getServiceName = (serviceId: string) => {
    return SERVICES_LIST.find((s) => s.id === serviceId)?.name || serviceId
  }

  const serviceCount = record.tickets.reduce((acc, ticket) => {
    ticket.items.forEach((item) => {
      if (!acc[item.serviceId]) acc[item.serviceId] = 0
      acc[item.serviceId] += item.quantity
    })
    return acc
  }, {} as Record<string, number>)

  const allServiceCounts = Object.values(records).reduce((counts, dayRecord) => {
    for (const ticket of Array.isArray(dayRecord.tickets) ? dayRecord.tickets : []) {
      for (const item of Array.isArray(ticket.items) ? ticket.items : []) {
        counts[item.serviceId] = (counts[item.serviceId] || 0) + Number(item.quantity || 0)
      }
    }
    return counts
  }, {} as Record<string, number>)
  const allServicesTotal = Object.values(allServiceCounts).reduce((sum, count) => sum + count, 0)

  const serviceTicketsDesc = [...serviceTickets].sort((a, b) => (
    new Date(b.timestamp || b.date).getTime() - new Date(a.timestamp || a.date).getTime()
  ))
  const powderSalesDesc = [...powderSales].sort((a, b) => (
    new Date(b.timestamp || b.date).getTime() - new Date(a.timestamp || a.date).getTime()
  ))

  if (selectedClient) {
    return (
      <ClientProfile
        telefono={selectedClient.telefono}
        nombre={selectedClient.nombre}
        onBack={() => setSelectedClient(null)}
      />
    )
  }

  if (selectedChatAppointment) {
    return (
      <ClientChat
        citaId={selectedChatAppointment.id}
        nombre={selectedChatAppointment.cliente_nombre || ''}
        backLabel="Caja Hoy"
        onBack={() => setSelectedChatAppointment(null)}
      />
    )
  }

  if (selectedAppointmentForDetail) {
    return (
      <CitaAdministracionDetalle
        desdeCaja
        cita={selectedAppointmentForDetail}
        dayClosed={record.isClosed}
        onBack={() => setSelectedAppointmentForDetail(null)}
        onChanged={() => setCitasRefreshToken((current) => current + 1)}
         onViewClient={(telefono, nombre) => {
           if (admin) setSelectedClient({telefono, nombre})
         }}
      />
    )
  }

  return (
    <div className="bg-zinc-50 min-h-full flex flex-col pb-4">
      {/* Header */}
      <div className="border-b border-zinc-200 px-4 py-4 text-left sm:px-6 sm:py-8 sm:text-center">
        <h1 className="text-2xl font-bold tracking-tight text-zinc-900 sm:text-4xl">Caja Hoy</h1>
        <p className="mt-1 text-xs font-medium first-letter:uppercase text-zinc-500 sm:mt-3 sm:text-sm">{formatDateSpanish(currentDate)}</p>
      </div>

      {admin && (
        <section className="border-b border-zinc-200 bg-zinc-50 pb-1">
          <ClientSearch onSelect={(telefono, nombre) => setSelectedClient({telefono, nombre})} />
        </section>
      )}

      <CitasCaja
        date={currentDate}
        tickets={record.tickets}
        refreshToken={citasRefreshToken}
        onSelect={(cita) => setSelectedAppointmentForDetail(cita)}
        onOpenChat={setSelectedChatAppointment}
      />

      {/* Quick Actions */}
      {!record.isClosed && (
      <div className={`grid gap-3 border-b border-zinc-200 px-6 py-4 ${admin ? 'grid-cols-3' : 'grid-cols-2'}`}>
        <button
          onClick={() => {
            setEditingTicket(null)
            setShowTicketModal(true)
          }}
          className="w-full rounded-2xl bg-zinc-900 px-2 py-3 text-sm font-bold text-white shadow-sm transition-all hover:bg-zinc-800 sm:text-base"
        >
          + Ticket
        </button>
        <button
          onClick={() => {
            setEditingProductSale(null)
            setShowProductModal(true)
          }}
          className="w-full rounded-2xl border-2 border-zinc-200 bg-white px-2 py-3 text-sm font-bold text-zinc-900 shadow-sm transition-all hover:bg-zinc-50 sm:text-base"
        >
          + Producto
        </button>
        {admin && (
          <button
            onClick={() => {
              setEditingExpense(null)
              setShowExpenseModal(true)
            }}
            className="w-full rounded-2xl border-2 border-zinc-200 bg-white px-2 py-3 text-sm font-bold text-zinc-900 shadow-sm transition-all hover:bg-zinc-50 sm:text-base"
          >
            + Gasto
          </button>
        )}
      </div>
      )}

      {/* Tabs */}
      <div className="px-6 mt-6 mb-6 flex gap-2 sm:gap-4">
        <button
          onClick={() => setActiveTab('tickets')}
          className={`flex-1 py-3 text-sm font-bold rounded-2xl transition-all sm:text-base ${
            activeTab === 'tickets'
              ? 'bg-zinc-900 text-white shadow-sm'
              : 'bg-white text-zinc-600 border border-zinc-200'
          }`}
        >
          Tickets ({serviceTickets.length})
        </button>
        <button
          onClick={() => setActiveTab('productos')}
          className={`flex-1 py-3 text-sm font-bold rounded-2xl transition-all sm:text-base ${
            activeTab === 'productos'
              ? 'bg-zinc-900 text-white shadow-sm'
              : 'bg-white text-zinc-600 border border-zinc-200'
          }`}
        >
          Productos ({powderSales.length})
        </button>
        {admin && (
          <button
            onClick={() => setActiveTab('gastos')}
            className={`flex-1 py-3 font-bold rounded-2xl transition-all ${
              activeTab === 'gastos'
                ? 'bg-zinc-900 text-white shadow-sm'
                : 'bg-white text-zinc-600 border border-zinc-200'
            }`}
          >
            Gastos ({record.expenses.length})
          </button>
        )}
      </div>

      {/* Content */}
      <div className="px-6 space-y-6 mb-6">
        {/* TICKETS VIEW */}
        {activeTab === 'tickets' && (
          <div className="space-y-6">
            {/* Servicios Grid */}
            {serviceTickets.length > 0 && (
              <div>
                <h3 className="text-xs font-bold text-zinc-600 uppercase tracking-wider mb-4">
                  Servicios Vendidos
                </h3>
                <div className="grid grid-cols-2 gap-3">
                  {SERVICES_LIST.map((service) => {
                    const count = serviceCount[service.id] || 0
                    return (
                      <div
                        key={service.id}
                        className={`rounded-2xl p-4 text-center transition-all border-2 ${
                          count > 0
                            ? 'bg-zinc-900 text-white border-zinc-900 shadow-sm'
                            : 'bg-white text-zinc-700 border-zinc-200'
                        }`}
                      >
                        <p className="text-sm font-bold">{service.name}</p>
                        <p className="text-2xl font-bold mt-2">{count}x</p>
                        <p className="text-xs opacity-70 mt-1">${getServicePrice(service.id, currentDate)}</p>
                      </div>
                    )
                  })}
                </div>
              </div>
            )}

            {/* Tickets List */}
            <div>
              {serviceTickets.length === 0 ? (
                <div className="text-center py-12">
                  <p className="text-zinc-500 font-medium">Sin tickets</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {serviceTicketsDesc.map((ticket) => (
                    <div
                      key={ticket.id}
                      className="bg-white border border-zinc-200 rounded-2xl p-4 shadow-sm hover:shadow-md transition-all"
                    >
                      <button
                        onClick={() =>
                          setExpandedTicket(expandedTicket === ticket.id ? null : ticket.id)
                        }
                        className="w-full flex items-center justify-between text-left"
                      >
                        <div>
                          <p className="font-bold text-zinc-900">
                            {[
                              ...ticket.items.map((item) => getServiceName(item.serviceId)),
                              ...(ticket.products || []).map((product) => product.name || product.id || 'Producto'),
                            ].join(' + ') || 'Propina'}
                          </p>
                          <div className="mt-2 space-y-1">
                            <p className="text-xs text-zinc-500 font-medium">
                              {formatDateFull(ticket.timestamp || ticket.date)}
                            </p>
                            <p className="text-xs text-zinc-400">
                              {formatTime(ticket.timestamp || ticket.date)}
                            </p>
                          </div>
                        </div>
                        <div className="text-right">
                          <p className="text-xl font-bold text-zinc-900">
                            {formatCurrency(calculateTicketTotals(
                              ticket.items, ticket.products || [], ticket.tip, ticket.date || currentDate
                            ).total)}
                          </p>
                          <ChevronDown
                            className={`w-4 h-4 text-zinc-400 mt-1 transition-transform mx-auto ${
                              expandedTicket === ticket.id ? 'rotate-180' : ''
                            }`}
                          />
                        </div>
                      </button>

                      {expandedTicket === ticket.id && (
                        <div className="mt-4 pt-4 border-t border-zinc-200 space-y-3">
                          {ticket.items.map((item, idx) => (
                            <div key={idx} className="flex justify-between text-sm">
                              <span className="text-zinc-600">
                                {getServiceName(item.serviceId)} x{item.quantity}
                              </span>
                              <span className="font-bold text-zinc-900">
                                {formatCurrency(
                                  getServicePrice(item.serviceId, ticket.date || currentDate) * item.quantity
                                )}
                              </span>
                            </div>
                          ))}
                          {(ticket.products || []).map((product, idx) => (
                            <div key={`product-${idx}`} className="flex justify-between text-sm">
                              <span className="text-zinc-600">{product.name || product.id || 'Producto'}</span>
                              <span className="font-bold text-zinc-900">{formatCurrency(product.amount)}</span>
                            </div>
                          ))}
                          {admin && ticket.clientName && (
                            <div className="flex justify-between gap-3 border-t border-zinc-100 pt-2 text-sm">
                              <span className="text-zinc-600">Cliente</span>
                              <span className="text-right font-semibold text-zinc-900">{ticket.clientName}</span>
                            </div>
                          )}
                          {(ticket.items || []).length > 0 && (
                            <div className="flex justify-between gap-3 text-sm">
                              <span className="text-zinc-600">Participaron</span>
                              <span className="text-right font-semibold text-zinc-900">
                                {getTicketBarbers(ticket, currentDate).join(', ')}
                              </span>
                            </div>
                          )}
                          {ticket.tip > 0 && (
                            <div className="flex justify-between text-sm pt-2 border-t border-zinc-200">
                              <span className="text-zinc-600">Propina</span>
                              <span className="font-bold text-emerald-600">
                                +{formatCurrency(ticket.tip)}
                              </span>
                            </div>
                          )}

                          {ticket.notes && (
                            <div className="pt-3 border-t border-zinc-200">
                              <p className="text-xs font-semibold text-zinc-600 mb-1">NOTAS</p>
                              <p className="text-sm text-zinc-700">{ticket.notes}</p>
                            </div>
                          )}

                          <div className="flex gap-2 pt-3">
                            {(admin || ticket.registeredBy === 'gerente' || (!ticket.registeredBy && !ticket.appointmentId)) && (
                              <button
                                onClick={() => handleEditTicket(ticket)}
                                className="flex-1 py-2 text-sm font-medium rounded-lg bg-zinc-100 hover:bg-zinc-200 text-zinc-900"
                              >
                                Editar
                              </button>
                            )}
                            {(admin || ticket.registeredBy === 'gerente') && (
                              <button
                                onClick={() => void handleDeleteTicket(ticket)}
                                className="flex-1 py-2 text-sm font-medium rounded-lg bg-red-50 hover:bg-red-100 text-red-700"
                              >
                                Eliminar registro
                              </button>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {activeTab === 'productos' && (
          <div className="space-y-3">
            {powderSales.length === 0 ? (
              <div className="py-10 text-center text-sm font-medium text-zinc-500">Sin ventas de productos</div>
            ) : powderSalesDesc.map((ticket) => {
              const powder = ticket.products.find((product) => product.id === 'polvo')
              if (!powder) return null
              const quantity = getProductQuantity(powder)
              const cost = calculateProductCost(powder) || 0
              const margin = calculateProductGrossMargin(powder) || 0
              const canUndoProduct = isProductOnlyTicket(ticket)
                && (admin || ticket.registeredBy === 'gerente')
              return (
                <article key={ticket.id} className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm">
                  <button type="button" onClick={() => setExpandedTicket(expandedTicket === ticket.id ? null : ticket.id)}
                    className="flex w-full items-center justify-between gap-3 text-left">
                    <span className="min-w-0">
                      <span className="block font-bold text-zinc-900">Polvo ×{quantity}</span>
                      <span className="mt-1 block text-xs text-zinc-500">{formatDateFull(ticket.timestamp || ticket.date)} · {formatTime(ticket.timestamp || ticket.date)}</span>
                    </span>
                    <span className="shrink-0 text-right">
                      <span className="block text-lg font-bold text-emerald-700">{formatCurrency(powder.amount)}</span>
                      <ChevronDown className={`ml-auto mt-1 h-4 w-4 text-zinc-400 transition-transform ${expandedTicket === ticket.id ? 'rotate-180' : ''}`} />
                    </span>
                  </button>
                  {expandedTicket === ticket.id && (
                    <div className="mt-3 space-y-2 border-t border-zinc-100 pt-3 text-sm">
                      <div className="flex justify-between"><span className="text-zinc-500">Costo</span><span>{formatCurrency(cost)}</span></div>
                      <div className="flex justify-between"><span className="text-zinc-500">Margen bruto</span><span className="font-bold text-emerald-700">{formatCurrency(margin)}</span></div>
                      {(admin || ticket.registeredBy === 'gerente' || (!ticket.registeredBy && !ticket.appointmentId)) && (
                        <div className="flex gap-2 pt-2">
                          <button type="button" onClick={() => { setEditingProductSale(ticket); setShowProductModal(true) }}
                            className="flex-1 rounded-lg bg-zinc-100 py-2 text-sm font-medium text-zinc-900">Editar</button>
                          {canUndoProduct && (
                            <button type="button" onClick={() => void handleDeleteTicket(ticket)}
                              className="flex-1 rounded-lg bg-red-50 py-2 text-sm font-medium text-red-700">Eliminar registro</button>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </article>
              )
            })}
          </div>
        )}

        {/* GASTOS VIEW */}
        {activeTab === 'gastos' && admin && (
          <div className="space-y-4">
            {record.expenses.length === 0 ? (
              <div className="text-center py-12">
                <p className="text-zinc-500 font-medium">Sin gastos</p>
              </div>
            ) : (
              <div className="space-y-3">
                {record.expenses.map((expense) => (
                  <div
                    key={expense.id}
                    className="bg-white border border-zinc-200 rounded-2xl p-4 shadow-sm hover:shadow-md transition-all"
                  >
                    <button
                      onClick={() =>
                        setExpandedExpense(expandedExpense === expense.id ? null : expense.id)
                      }
                      className="w-full flex items-center justify-between text-left"
                    >
                      <div>
                         <p className="font-bold text-zinc-900">{getExpenseDisplayName(expense)}</p>
                        <div className="mt-2 space-y-1">
                          <p className="text-xs text-zinc-500">
                            {formatDateFull(expense.timestamp || expense.date)}
                          </p>
                          <p className="text-xs text-zinc-400">
                            {formatTime(expense.timestamp || expense.date)}
                          </p>
                        </div>
                      </div>
                      <div className="text-right">
                        <p className="text-xl font-bold text-red-600">
                          -{formatCurrency(expense.amount)}
                        </p>
                        <ChevronDown
                          className={`w-4 h-4 text-zinc-400 mt-1 transition-transform mx-auto ${
                            expandedExpense === expense.id ? 'rotate-180' : ''
                          }`}
                        />
                      </div>
                    </button>

                    {expandedExpense === expense.id && (
                      <div className="mt-4 pt-4 border-t border-zinc-200 space-y-2 text-sm">
                        {expense.affectedWorkers && expense.affectedWorkers.length > 0 && (
                          <>
                            <div className="flex justify-between">
                              <span className="text-zinc-600">Afecta a:</span>
                              <span className="font-bold text-zinc-900">
                                {expense.affectedWorkers.join(', ')}
                              </span>
                            </div>
                            <div className="flex justify-between">
                              <span className="text-zinc-600">Por persona:</span>
                              <span className="font-bold text-zinc-900">
                                {formatCurrency(expense.amount / expense.affectedWorkers.length)}
                              </span>
                            </div>
                          </>
                        )}

                        {expense.notes && (
                          <div className="pt-2 border-t border-zinc-200">
                            <p className="text-xs font-semibold text-zinc-600 mb-1">NOTAS</p>
                            <p className="text-sm text-zinc-700">{expense.notes}</p>
                          </div>
                        )}

                        <div className="flex gap-2 pt-3">
                          <button
                            onClick={() => handleEditExpense(expense)}
                            className="flex-1 py-2 text-sm font-medium rounded-lg bg-zinc-100 hover:bg-zinc-200 text-zinc-900"
                          >
                            Editar
                          </button>
                          <button
                            onClick={() => handleDeleteExpense(expense)}
                            className="flex-1 py-2 text-sm font-medium rounded-lg bg-red-50 hover:bg-red-100 text-red-700"
                          >
                            Eliminar
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Cerrar Día (parte de la sección de tickets) */}
      <div className="px-6 mb-8">
        {!record.isClosed && (
          <button
            onClick={() => { setEditingClosure(false); setClosingCash(''); setShowClosing(true) }}
            className="w-full py-4 bg-zinc-900 text-white font-bold rounded-2xl hover:bg-zinc-800 transition-all flex items-center justify-center gap-2 shadow-sm"
          >
            <Lock className="w-5 h-5" />
            Cerrar Día
          </button>
        )}

        {record.isClosed && (
          <div className="bg-emerald-50 p-4 rounded-2xl border border-emerald-300 text-center">
            <p className="text-sm font-bold text-emerald-700">✓ DÍA CERRADO</p>
            {record.discrepancy !== undefined && (
              <p className="text-xs text-emerald-600 mt-1 font-medium">
                Descuadre: {formatCurrency(record.discrepancy)}
              </p>
            )}
            <button
              type="button"
              onClick={() => { setClosingCash(String(record.closingCash ?? '')); setEditingClosure(true); setShowClosing(true) }}
              className="mt-3 rounded-xl border border-emerald-300 bg-white px-4 py-2 text-sm font-bold text-emerald-900"
            >
              Editar cierre
            </button>
          </div>
        )}
      </div>

      {/* Ganado por UMBRA antes de gastos */}
      {admin && (
        <div className="px-6 mb-6">
          <div className="rounded-3xl bg-zinc-900 p-6 text-center text-white shadow-sm">
            <p className="text-sm font-medium opacity-70">GANADO POR UMBRA</p>
            <p className="mt-2 text-4xl font-bold">{formatCurrency(dailySummary.managerGrossUtility)}</p>
          </div>
        </div>
      )}
      <section className="px-6 pb-8">
        <div className="mb-4 flex items-end justify-between gap-3">
          <h3 className="font-bold text-zinc-900">ESTADÍSTICAS DE SERVICIOS</h3>
          <span className="rounded-full bg-zinc-900 px-3 py-1.5 text-sm font-bold text-white">
            {allServicesTotal}
          </span>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {SERVICES_LIST.map((service) => (
            <article key={service.id} className="rounded-2xl border border-zinc-200 bg-white p-4 text-center shadow-sm">
              <p className="text-sm font-semibold text-zinc-600">{service.name}</p>
              <p className="mt-2 text-2xl font-black text-zinc-900">{allServiceCounts[service.id] || 0}</p>
            </article>
          ))}
        </div>
      </section>
      {/* Modals */}
      {showTicketModal && (
        <CrearTicketModal
          editingTicket={editingTicket || undefined}
          defaultDate={currentDate}
          defaultBarbers={record.barberSelectionDefault}
          onClose={() => {
            setShowTicketModal(false)
            setEditingTicket(null)
          }}
          onSave={handleSaveTicket}
        />
      )}

      {showProductModal && (
        <RegistrarProductoModal
          editingTicket={editingProductSale || undefined}
          defaultDate={currentDate}
          onClose={() => { setShowProductModal(false); setEditingProductSale(null) }}
          onSave={handleSaveProductSale}
        />
      )}

      {showExpenseModal && (
        <RegistrarGastoModal
          editingExpense={editingExpense || undefined}
          onClose={() => {
            setShowExpenseModal(false)
            setEditingExpense(null)
          }}
          onSave={handleSaveExpense}
        />
      )}

      {/* Closing Modal */}
      {showClosing && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-[50] p-4">
          <div className="bg-white rounded-3xl p-8 w-full max-w-sm space-y-6 border border-zinc-200 shadow-[0_20px_60px_rgba(0,0,0,0.12)]">
            <div className="text-center">
              <h2 className="text-2xl font-bold text-zinc-900">CERRAR DÍA</h2>
            </div>

            <div>
              <label className="block font-bold text-zinc-900 mb-3 text-sm">
                TOTAL CONTADO
              </label>
              <div className="relative">
                <span className="absolute left-4 top-1/2 -translate-y-1/2 text-zinc-400 font-bold text-lg">
                  $
                </span>
                <input
                  type="text"
                  inputMode="decimal"
                  value={closingCash ? formatNumberInput(closingCash) : ''}
                  onChange={(e) => {
                    const parsed = parseMoneyInput(e.target.value)
                    setClosingCash(parsed === null ? '' : String(parsed))
                  }}
                  placeholder="0.00"
                  className="w-full pl-8 pr-4 py-3 bg-zinc-50 border border-zinc-300 rounded-2xl text-zinc-900 placeholder-zinc-400 focus:outline-none focus:ring-2 focus:ring-zinc-900 font-bold text-lg"
                />
              </div>
            </div>

            <div className="space-y-3">
              <button
                onClick={handleCloseDay}
                className="w-full py-4 rounded-2xl bg-zinc-900 hover:bg-zinc-800 text-white font-bold transition-all"
              >
                {editingClosure ? 'Guardar cierre' : 'Cerrar Día'}
              </button>
              <button
                onClick={() => setShowClosing(false)}
                className="w-full py-4 rounded-2xl bg-zinc-200 hover:bg-zinc-300 text-zinc-900 font-bold transition-all"
              >
                Cancelar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
