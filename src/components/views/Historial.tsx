import React, { useState, useEffect, useMemo } from 'react'
import { ChevronDown, Lock, Plus } from 'lucide-react'
import { usePos } from '../../context/PosContext'
import {
  calculateDailyEarnings,
  calculateFinancialSummary,
  calculateTicketTotal,
  calculateTicketServiceAndTipTotal,
  getTicketBarbers,
  getServicePrice,
  SERVICES_LIST,
} from '../../utils/calculations'
import { formatCurrency, formatDateFull, formatTime, parseMoneyInput } from '../../utils/formatting'
import { CrearTicketModal } from '../Modals/CrearTicketModal'
import { RegistrarGastoModal } from '../Modals/RegistrarGastoModal'
import { RegistrarProductoModal } from '../Modals/RegistrarProductoModal'
import { Ticket, Expense } from '../../types'
import { esAdmin } from '../../utils/adminAuth'
import { getRetardos } from '../../utils/adminApi'
import type { RetardoBarbero } from '../../types'
import {
  calculateProductCost,
  calculateProductGrossMargin,
  getPowderSaleTickets,
  getProductQuantity,
  isProductOnlyTicket,
} from '../../utils/productCatalog'
import { getExpenseDisplayName } from '../../utils/expenseDisplay'
import { confirmAndDeleteVisit } from '../../utils/visitDeletion'
import { canViewRecordDate } from '../../utils/historyAccess'

interface HistorialProps {
  embedded?: boolean
  onSaved?: () => void
}

interface SummaryAccordionProps {
  id: string
  title: string
  count: string
  total: string
  totalTone: 'income' | 'expense'
  expanded: boolean
  onToggle: () => void
  children: React.ReactNode
}

const SummaryAccordion: React.FC<SummaryAccordionProps> = ({
  id, title, count, total, totalTone, expanded, onToggle, children,
}) => (
  <section className="rounded-2xl border border-zinc-200 bg-white p-3">
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={expanded}
      aria-controls={`${id}-content`}
      className="flex w-full items-center justify-between gap-3 text-left"
    >
      <span className="min-w-0">
        <span className="block font-bold text-zinc-900">{title}</span>
        <span className="block text-xs text-zinc-500">{count}</span>
      </span>
      <span className="flex shrink-0 items-center gap-2">
        <span className={`font-bold ${totalTone === 'income' ? 'text-emerald-700' : 'text-red-600'}`}>{total}</span>
        <ChevronDown className={`h-4 w-4 text-zinc-500 transition-transform ${expanded ? 'rotate-180' : ''}`} />
      </span>
    </button>
    {expanded && <div id={`${id}-content`} className="mt-3 space-y-2 border-t border-zinc-100 pt-3">{children}</div>}
  </section>
)

export const Historial: React.FC<HistorialProps> = ({ embedded = false, onSaved }) => {
  const {
    records,
    currentDate,
    closeDay,
    updateClosingCash,
    reopenDay,
    addTicket,
    updateTicket,
    deleteTicket,
    addExpense,
    updateExpense,
    deleteExpense,
    setNavHidden,
  } = usePos()
  const admin = esAdmin()

  const [expandedDate, setExpandedDate] = useState<string | null>(null)
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(() => new Set())
  const [reopenConfirmDate, setReopenConfirmDate] = useState<string | null>(null)

  // Edición de tickets/gastos de un día específico
  const [modalDate, setModalDate] = useState<string | null>(null)
  const [showTicketModal, setShowTicketModal] = useState(false)
  const [showProductModal, setShowProductModal] = useState(false)
  const [showExpenseModal, setShowExpenseModal] = useState(false)
  const [editingTicket, setEditingTicket] = useState<Ticket | null>(null)
  const [editingProductSale, setEditingProductSale] = useState<{date: string; ticket: Ticket} | null>(null)
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null)
  const [retardos, setRetardos] = useState<RetardoBarbero[]>([])
  const [searchText, setSearchText] = useState('')

  const sortedDates = useMemo(() => {
    const query = searchText.trim().toLowerCase()
    return Object.keys(records).filter((date) => {
      if (!canViewRecordDate(date, admin, currentDate)) return false
      if (!query) return true
      const record = records[date]
      const values = [date]
      for (const ticket of Array.isArray(record.tickets) ? record.tickets : []) {
        values.push('ingreso', 'ticket', ticket.id, admin ? ticket.clientName || '' : '', ...(ticket.items || []).map((item) => item.serviceId),
          ...(ticket.products || []).map((product) => product.name))
      }
      for (const expense of Array.isArray(record.expenses) ? record.expenses : []) values.push('gasto', expense.description)
      return values.some((value) => String(value || '').toLowerCase().includes(query))
    }).sort().reverse()
  }, [records, searchText, admin, currentDate])

  // El gerente ve el historial de ingresos pero no los gastos.

  // Oculta la barra de navegación cuando hay un modal abierto
  useEffect(() => {
    setNavHidden(showTicketModal || showProductModal || showExpenseModal || !!reopenConfirmDate)
    return () => setNavHidden(false)
  }, [showTicketModal, showProductModal, showExpenseModal, reopenConfirmDate, setNavHidden])

  useEffect(() => {
    let cancelled = false
    getRetardos().then(({ data }) => {
      if (!cancelled) setRetardos(data)
    }).catch(() => {
      if (!cancelled) setRetardos([])
    })
    return () => { cancelled = true }
  }, [])

  const capitalizeDate = (date: string) => {
    const texto = formatDateFull(date + 'T00:00:00')
    return texto.charAt(0).toUpperCase() + texto.slice(1)
  }

  const getServiceName = (serviceId: string) =>
    SERVICES_LIST.find((s) => s.id === serviceId)?.name || serviceId

  const isGroupExpanded = (key: string) => expandedGroups.has(key)
  const toggleGroup = (key: string) => {
    setExpandedGroups((current) => {
      const next = new Set(current)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  // --- Handlers de edición ---
  const openAddTicket = (date: string) => {
    setModalDate(date)
    setEditingTicket(null)
    setShowTicketModal(true)
  }
  const openProductSale = (date: string, ticket?: Ticket) => {
    setModalDate(date)
    setEditingProductSale(ticket ? {date, ticket} : null)
    setShowProductModal(true)
  }
  const openEditTicket = (date: string, t: Ticket) => {
    if (!admin && (t.registeredBy
      ? t.registeredBy !== 'gerente'
      : Boolean(t.appointmentId))) {
      window.alert('Solo puedes corregir visitas que registraste tú.')
      return
    }
    setModalDate(date)
    setEditingTicket(t)
    setShowTicketModal(true)
  }
  const openAddExpense = (date: string) => {
    setModalDate(date)
    setEditingExpense(null)
    setShowExpenseModal(true)
  }
  const openEditExpense = (date: string, e: Expense) => {
    setModalDate(date)
    setEditingExpense({...e, description: getExpenseDisplayName(e)})
    setShowExpenseModal(true)
  }

  const handleSaveTicket = async (ticket: Ticket, applyBarberSelectionToDay = false) => {
    if (!modalDate) return
    if (editingTicket) await updateTicket(modalDate, editingTicket.id, ticket, applyBarberSelectionToDay)
    else await addTicket(modalDate, ticket, applyBarberSelectionToDay)
    setShowTicketModal(false)
    setEditingTicket(null)
    onSaved?.()
  }
  const handleSaveProductSale = async (ticket: Ticket) => {
    if (!modalDate) return
    if (editingProductSale) await updateTicket(editingProductSale.date, editingProductSale.ticket.id, ticket)
    else await addTicket(modalDate, ticket)
    setShowProductModal(false)
    setEditingProductSale(null)
    onSaved?.()
  }
  const handleDeleteTicket = async (date: string, ticket: Ticket) => {
    if (!admin && ticket.registeredBy !== 'gerente') return
    try {
      const result = await confirmAndDeleteVisit({
        appointmentStart: ticket.appointmentStart,
        confirm: (message) => window.confirm(message),
        deleteVisit: (confirmAfterTwoHours) => deleteTicket(date, ticket.id, confirmAfterTwoHours),
      })
      if (result.deleted) onSaved?.()
    } catch (error) {
      window.alert(error instanceof Error ? error.message : 'No se pudo eliminar el registro.')
    }
  }
  const handleSaveExpense = (expense: Expense) => {
    if (!modalDate) return
    if (editingExpense) updateExpense(modalDate, editingExpense.id, expense)
    else addExpense(modalDate, expense)
    setShowExpenseModal(false)
    setEditingExpense(null)
    onSaved?.()
  }

  const handleDeleteExpense = (date: string, expense: Expense) => {
    if (!window.confirm(`¿Eliminar "${getExpenseDisplayName(expense)}" por ${formatCurrency(expense.amount)}?`)) return
    deleteExpense(date, expense.id)
    onSaved?.()
  }

  const handleEditClosingCash = (date: string, currentAmount: number) => {
    const raw = window.prompt('Total contado para esta fecha:', String(currentAmount))
    if (raw === null) return
    const amount = parseMoneyInput(raw)
    if (amount === null) {
      window.alert('Ingresa un total contado válido, por ejemplo 1250.00.')
      return
    }
    updateClosingCash(date, amount)
    onSaved?.()
  }

  const handleCloseHistoricalDay = (date: string) => {
    const record = records[date]
    if (!record) return
    const totalIncome = record.tickets.reduce((sum, ticket) => sum + calculateTicketTotal(ticket, date), 0)
    const raw = window.prompt('Total contado para esta fecha:', totalIncome.toFixed(2))
    if (raw === null) return
    const amount = parseMoneyInput(raw)
    if (amount === null) {
      window.alert('Ingresa un total contado válido, por ejemplo 1250.00.')
      return
    }
    closeDay(date, amount)
    onSaved?.()
  }

  return (
    <div className={embedded ? 'bg-zinc-50' : 'bg-zinc-50 min-h-full pb-4'}>
      {/* Header */}
      <div className={`px-6 pt-8 ${embedded ? 'pb-4 text-left' : 'pb-8 text-center'} border-b border-zinc-200`}>
        {embedded
          ? <h2 className="text-2xl font-bold tracking-tight text-zinc-900">Historial</h2>
          : <h1 className="text-4xl font-bold tracking-tight text-zinc-900">Historial</h1>}
      </div>

      {/* Content */}
      <div className="px-6 py-8">
        {!admin && (
          <p className="mb-4 rounded-xl border border-zinc-200 bg-white px-4 py-3 text-xs font-medium text-zinc-600">
            Como gerente, aquí se muestran los registros de hoy y de los 7 días anteriores.
          </p>
        )}
        <label className="mb-5 block">
          <span className="mb-2 block text-xs font-bold uppercase tracking-wider text-zinc-500">Buscar registros</span>
          <input
            type="search"
            value={searchText}
            onChange={(event) => setSearchText(event.target.value)}
            placeholder="Servicio, producto, gasto o fecha…"
            className="w-full rounded-2xl border border-zinc-300 bg-white px-4 py-3 text-sm font-medium text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-zinc-900"
          />
        </label>
        {sortedDates.length === 0 ? (
          <div className="text-center py-12 text-zinc-500">
            <p className="font-medium">Sin registros</p>
          </div>
        ) : (
          <div className="space-y-3">
            {sortedDates.map((date) => {
              const record = records[date]
              const visibleExpenses = (Array.isArray(record.expenses) ? record.expenses : [])
              const dayRetardos = retardos.filter((retardo) => retardo.attendanceDate === date)
              const daySummary = calculateFinancialSummary([{ date, record }], dayRetardos)
              const dayEarnings = calculateDailyEarnings(record.tickets, date, dayRetardos)
              const currentBarberEarnings = Object.values(dayEarnings)
              const umbraEarnings = daySummary.managerGrossUtility
              const allTicketsDesc = [...record.tickets].sort(
                (a, b) =>
                  new Date(b.timestamp || b.date).getTime() -
                  new Date(a.timestamp || a.date).getTime()
              )
              const ticketsDesc = allTicketsDesc.filter((ticket) => !isProductOnlyTicket(ticket))
              const powderSalesDesc = getPowderSaleTickets(allTicketsDesc)
              const serviceEntries = ticketsDesc.flatMap((ticket) => (
                (ticket.items || []).map((item, index) => ({
                  key: `${ticket.id}-${index}`,
                  ticket,
                  serviceId: item.serviceId,
                  quantity: Number(item.quantity || 0),
                  amount: getServicePrice(item.serviceId, date) * Number(item.quantity || 0),
                }))
              ))
              const dailyIncome = ticketsDesc.reduce((sum, ticket) => (
                sum + calculateTicketServiceAndTipTotal(ticket.items, ticket.tip, date)
              ), 0)
              const dailyPowderIncome = powderSalesDesc.reduce((sum, ticket) => (
                sum + (ticket.products || []).filter((product) => product.id === 'polvo')
                  .reduce((productsTotal, product) => productsTotal + Number(product.amount || 0), 0)
              ), 0)
              const dailyPowderCount = powderSalesDesc.reduce((sum, ticket) => (
                sum + (ticket.products || []).filter((product) => product.id === 'polvo').reduce(
                  (units, product) => units + getProductQuantity(product), 0
                )
              ), 0)
              const dailyServiceCount = serviceEntries.reduce((sum, item) => sum + item.quantity, 0)
              const dailyServiceIncome = serviceEntries.reduce((sum, item) => sum + item.amount, 0)
              const dailyExpenseTotal = visibleExpenses.reduce((sum, expense) => sum + Number(expense.amount || 0), 0)
              const incomeGroupKey = `${date}:income`
              const servicesGroupKey = `${date}:services`
              const productsGroupKey = `${date}:products`
              const expensesGroupKey = `${date}:expenses`
              const isOpen = !record.isClosed

              return (
                <div
                  key={date}
                  className="bg-white border border-zinc-200 rounded-2xl p-4 shadow-sm hover:shadow-md transition-all"
                >
                  <button
                    onClick={() => setExpandedDate(expandedDate === date ? null : date)}
                    className="w-full flex items-center justify-between text-left"
                  >
                    <div className="flex-1">
                      <p className="font-bold text-zinc-900 text-lg">{capitalizeDate(date)}</p>
                      <p className="text-sm text-zinc-500 mt-1 font-medium">
                        {ticketsDesc.length} tickets · {powderSalesDesc.length} productos
                        {admin && ` · ${visibleExpenses.length} gastos`}{' '}
                        {record.isClosed ? '· ✓ Cerrado' : '· Abierto'}
                      </p>
                    </div>
                    <div className="ml-3 flex shrink-0 flex-col items-end text-right">
                      {admin && (
                        <>
                          <span className="text-xs font-semibold text-zinc-500">Ganado por UMBRA</span>
                          <span className="text-lg font-bold text-emerald-700">{formatCurrency(umbraEarnings)}</span>
                        </>
                      )}
                      <ChevronDown
                        className={`w-4 h-4 text-zinc-400 mt-1 transition-transform ${
                          expandedDate === date ? 'rotate-180' : ''
                        }`}
                      />
                    </div>
                  </button>

                  {expandedDate === date && (
                    <div className="mt-4 pt-4 border-t border-zinc-200 space-y-5">
                      {/* Controles de edición */}
                      {record.isClosed ? (
                        <button
                          onClick={() => setReopenConfirmDate(date)}
                          className="w-full py-3 rounded-2xl bg-zinc-900 hover:bg-zinc-800 text-white font-bold transition-all flex items-center justify-center gap-2"
                        >
                          <Lock className="w-4 h-4" />
                          Reabrir para editar
                        </button>
                      ) : (
                        <div className="flex gap-2">
                          <button
                            onClick={() => openAddTicket(date)}
                            className="flex-1 rounded-2xl bg-zinc-900 py-3 text-sm font-bold text-white transition-all hover:bg-zinc-800"
                          >
                            <Plus className="mr-1 inline h-4 w-4" /> Ticket
                          </button>
                          <button
                            onClick={() => openProductSale(date)}
                            className="flex-1 rounded-2xl border-2 border-zinc-200 bg-white py-3 text-sm font-bold text-zinc-900 transition-all hover:bg-zinc-50"
                          >
                            <Plus className="mr-1 inline h-4 w-4" /> Producto
                          </button>
                          {admin && (
                            <button
                              onClick={() => openAddExpense(date)}
                              className="flex-1 rounded-2xl border-2 border-zinc-200 bg-white py-3 text-sm font-bold text-zinc-900 transition-all hover:bg-zinc-50"
                            >
                              <Plus className="mr-1 inline h-4 w-4" /> Gasto
                            </button>
                          )}
                        </div>
                      )}
                      {!record.isClosed && (
                        <button type="button" onClick={() => handleCloseHistoricalDay(date)}
                          className="w-full rounded-xl border border-zinc-300 bg-white px-4 py-3 text-sm font-bold text-zinc-800">
                          Registrar cierre de día
                        </button>
                      )}

                      <section>
                        <h4 className="text-xs font-bold text-zinc-600 uppercase tracking-wider mb-2">
                          Reparto del día
                        </h4>
                        <div className="space-y-2">
                          {currentBarberEarnings.map((earning) => (
                            <div key={earning.barber} className="bg-zinc-50 p-3 rounded-xl flex items-center justify-between">
                              <span className="font-semibold text-zinc-900">{earning.barber}</span>
                              <span className={`font-bold ${earning.netEarnings < 0 ? 'text-red-600' : 'text-emerald-600'}`}>
                                {formatCurrency(earning.netEarnings)}
                              </span>
                            </div>
                          ))}
                          <div className="bg-zinc-900 p-3 rounded-xl flex items-center justify-between gap-4">
                            <span className="font-semibold text-white">
                              Ganado por UMBRA
                            </span>
                            <span className="font-bold text-amber-400 whitespace-nowrap">{formatCurrency(umbraEarnings)}</span>
                          </div>
                        </div>
                      </section>

                      <div className="space-y-3">
                        <SummaryAccordion
                          id={`${date}-income`}
                          title="Tickets"
                          count={`${ticketsDesc.length} ${ticketsDesc.length === 1 ? 'ticket' : 'tickets'}`}
                          total={formatCurrency(dailyIncome)}
                          totalTone="income"
                          expanded={isGroupExpanded(incomeGroupKey)}
                          onToggle={() => toggleGroup(incomeGroupKey)}
                        >
                          {ticketsDesc.length === 0 ? (
                            <p className="text-sm text-zinc-400">Sin tickets</p>
                          ) : ticketsDesc.map((ticket) => {
                            const canEditTicket = admin || ticket.registeredBy === 'gerente'
                              || (!ticket.registeredBy && !ticket.appointmentId)
                            const canUndoTicket = (isOpen || admin && date === currentDate || Boolean(ticket.appointmentId))
                              && (admin || ticket.registeredBy === 'gerente')
                            return (
                            <div key={ticket.id} className="rounded-xl bg-zinc-50 p-3 text-sm">
                              <div className="flex items-start justify-between gap-3">
                                <div className="min-w-0 flex-1">
                                  <p className="font-semibold text-zinc-900">
                                    {(ticket.items || []).map((item) => `${getServiceName(item.serviceId)} ×${item.quantity}`).join(' + ')
                                      || 'Propina registrada'}
                                  </p>
                                  <p className="mt-1 text-xs text-zinc-500">{formatTime(ticket.timestamp || ticket.date)}</p>
                                  {admin && ticket.clientName && <p className="mt-1 text-xs text-zinc-600">Cliente: {ticket.clientName}</p>}
                                  {(ticket.products || []).map((product, index) => (
                                    <p key={`${ticket.id}-product-${index}`} className="mt-1 text-xs text-zinc-600">
                                      {product.name || product.id || 'Producto'}: {formatCurrency(product.amount)}
                                    </p>
                                  ))}
                                  {(ticket.items || []).length > 0 && (
                                    <p className="mt-1 text-xs text-zinc-600">
                                      Participaron: {getTicketBarbers(ticket, date).join(', ')}
                                    </p>
                                  )}
                                  {ticket.tip > 0 && <p className="mt-1 text-xs text-emerald-700">Propina: {formatCurrency(ticket.tip)}</p>}
                                </div>
                                <p className="shrink-0 font-bold text-emerald-600">
                                  +{formatCurrency(calculateTicketServiceAndTipTotal(
                                    ticket.items, ticket.tip, date
                                  ))}
                                </p>
                              </div>
                              {(canEditTicket || canUndoTicket) && (
                                <div className="mt-3 flex gap-2">
                                  {canEditTicket && (
                                    <button
                                      onClick={() => openEditTicket(date, ticket)}
                                      className="flex-1 rounded-lg bg-zinc-200 py-1.5 text-xs font-medium text-zinc-900 hover:bg-zinc-300"
                                    >
                                      Editar
                                    </button>
                                  )}
                                  {canUndoTicket && (
                                    <button
                                      onClick={() => void handleDeleteTicket(date, ticket)}
                                      className="flex-1 rounded-lg bg-red-50 py-1.5 text-xs font-medium text-red-700 hover:bg-red-100"
                                    >
                                      Eliminar registro
                                    </button>
                                  )}
                                </div>
                              )}
                            </div>
                            )
                          })}
                        </SummaryAccordion>

                        {serviceEntries.length > 0 && (
                          <SummaryAccordion
                            id={`${date}-services`}
                            title="Servicios"
                            count={`${dailyServiceCount} ${dailyServiceCount === 1 ? 'servicio' : 'servicios'}`}
                            total={formatCurrency(dailyServiceIncome)}
                            totalTone="income"
                            expanded={isGroupExpanded(servicesGroupKey)}
                            onToggle={() => toggleGroup(servicesGroupKey)}
                          >
                            {serviceEntries.map((item) => (
                              <div key={item.key} className="flex items-center justify-between gap-3 rounded-xl bg-zinc-50 p-3 text-sm">
                                <div>
                                  <p className="font-semibold text-zinc-900">{getServiceName(item.serviceId)} ×{item.quantity}</p>
                                  <p className="text-xs text-zinc-500">{formatTime(item.ticket.timestamp || item.ticket.date)}</p>
                                  {admin && item.ticket.clientName && <p className="mt-1 text-xs text-zinc-600">Cliente: {item.ticket.clientName}</p>}
                                  <p className="mt-1 text-xs text-zinc-600">
                                    Participaron: {getTicketBarbers(item.ticket, date).join(', ')}
                                  </p>
                                </div>
                                <p className="shrink-0 font-bold text-emerald-600">+{formatCurrency(item.amount)}</p>
                              </div>
                            ))}
                          </SummaryAccordion>
                        )}

                        {powderSalesDesc.length > 0 && (
                          <SummaryAccordion
                            id={`${date}-products`}
                            title="Productos"
                            count={`${powderSalesDesc.length} ventas · ${dailyPowderCount} unidades`}
                            total={formatCurrency(dailyPowderIncome)}
                            totalTone="income"
                            expanded={isGroupExpanded(productsGroupKey)}
                            onToggle={() => toggleGroup(productsGroupKey)}
                          >
                            {powderSalesDesc.map((ticket) => {
                              const canEditTicket = admin || ticket.registeredBy === 'gerente'
                                || (!ticket.registeredBy && !ticket.appointmentId)
                                || (!ticket.registeredBy && !ticket.appointmentId)
                              const canUndoTicket = isProductOnlyTicket(ticket)
                                && (isOpen || admin && date === currentDate)
                                && (admin || ticket.registeredBy === 'gerente')
                              return (
                                <article key={ticket.id} className="rounded-xl bg-zinc-50 p-3 text-sm">
                                  {(ticket.products || []).filter((product) => product.id === 'polvo').map((product, index) => {
                                    const quantity = getProductQuantity(product)
                                    const cost = calculateProductCost(product) || 0
                                    const margin = calculateProductGrossMargin(product) || 0
                                    return (
                                      <div key={`${ticket.id}-polvo-${index}`} className="flex items-start justify-between gap-3">
                                        <div>
                                          <p className="font-semibold text-zinc-900">Polvo ×{quantity}</p>
                                          <p className="text-xs text-zinc-500">{formatTime(ticket.timestamp || ticket.date)}</p>
                                          <p className="text-[11px] text-zinc-500">Costo {formatCurrency(cost)} · Margen {formatCurrency(margin)}</p>
                                        </div>
                                        <p className="shrink-0 font-bold text-emerald-600">+{formatCurrency(product.amount)}</p>
                                      </div>
                                    )
                                  })}
                                  {(canEditTicket || canUndoTicket) && (
                                    <div className="mt-3 flex gap-2">
                                      {canEditTicket && (
                                        <button type="button" onClick={() => openProductSale(date, ticket)}
                                          className="flex-1 rounded-lg bg-zinc-200 py-1.5 text-xs font-medium text-zinc-900 hover:bg-zinc-300">
                                          Editar
                                        </button>
                                      )}
                                      {canUndoTicket && (
                                        <button type="button" onClick={() => void handleDeleteTicket(date, ticket)}
                                          className="flex-1 rounded-lg bg-red-50 py-1.5 text-xs font-medium text-red-700 hover:bg-red-100">
                                          Eliminar registro
                                        </button>
                                      )}
                                    </div>
                                  )}
                                </article>
                              )
                            })}
                          </SummaryAccordion>
                        )}

                        {admin && visibleExpenses.length > 0 && (
                          <SummaryAccordion
                            id={`${date}-expenses`}
                            title="Gastos"
                            count={`${visibleExpenses.length} ${visibleExpenses.length === 1 ? 'gasto' : 'gastos'}`}
                            total={`-${formatCurrency(dailyExpenseTotal)}`}
                            totalTone="expense"
                            expanded={isGroupExpanded(expensesGroupKey)}
                            onToggle={() => toggleGroup(expensesGroupKey)}
                          >
                            {visibleExpenses.map((expense) => (
                              <div key={expense.id} className="rounded-xl bg-zinc-50 p-3 text-sm">
                                <div className="flex items-start justify-between gap-3">
                                  <div className="min-w-0 flex-1">
                                    <p className="font-semibold text-zinc-900">{getExpenseDisplayName(expense)}</p>
                                    <p className="mt-1 text-xs text-zinc-500">{formatTime(expense.timestamp || expense.date)}</p>
                                  </div>
                                  <p className="shrink-0 font-bold text-red-600">-{formatCurrency(expense.amount)}</p>
                                </div>
                                {isOpen && (
                                  <div className="mt-3 flex gap-2">
                                    <button
                                      onClick={() => openEditExpense(date, expense)}
                                      className="flex-1 rounded-lg bg-zinc-200 py-1.5 text-xs font-medium text-zinc-900 hover:bg-zinc-300"
                                    >
                                      Editar
                                    </button>
                                    <button
                                      onClick={() => handleDeleteExpense(date, expense)}
                                      className="flex-1 rounded-lg bg-red-50 py-1.5 text-xs font-medium text-red-700 hover:bg-red-100"
                                    >
                                      Eliminar
                                    </button>
                                  </div>
                                )}
                              </div>
                            ))}
                          </SummaryAccordion>
                        )}
                      </div>

                      {/* Cierre */}
                      {record.isClosed && record.closingCash !== undefined && (
                        <div className="bg-emerald-50 p-4 rounded-xl border border-emerald-200">
                          <p className="text-xs font-bold text-emerald-700 mb-2">CIERRE</p>
                          <div className="space-y-1 text-sm font-medium text-zinc-900">
                            <div className="flex justify-between">
                              <span>Total contado:</span>
                              <span>{formatCurrency(record.closingCash)}</span>
                            </div>
                            {record.discrepancy !== undefined && (
                              <div
                                className={`flex justify-between ${
                                  Math.abs(record.discrepancy) < 0.01
                                    ? 'text-emerald-600'
                                    : 'text-red-600'
                                }`}
                              >
                                <span>Descuadre:</span>
                                <span>{formatCurrency(record.discrepancy)}</span>
                              </div>
                            )}
                            {admin && (
                              <button type="button" onClick={() => handleEditClosingCash(date, Number(record.closingCash))}
                                className="mt-3 w-full rounded-xl border border-emerald-300 bg-white px-3 py-2 text-xs font-bold text-emerald-900">
                                Editar total contado
                              </button>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* Modales de edición */}
      {showTicketModal && (
        <CrearTicketModal
          editingTicket={editingTicket || undefined}
          defaultDate={modalDate || undefined}
          defaultBarbers={modalDate ? records[modalDate]?.barberSelectionDefault : undefined}
          onClose={() => {
            setShowTicketModal(false)
            setEditingTicket(null)
          }}
          onSave={handleSaveTicket}
        />
      )}

      {showExpenseModal && (
        <RegistrarGastoModal
          editingExpense={editingExpense || undefined}
          defaultDate={modalDate || undefined}
          onClose={() => {
            setShowExpenseModal(false)
            setEditingExpense(null)
          }}
          onSave={handleSaveExpense}
        />
      )}

      {showProductModal && modalDate && (
        <RegistrarProductoModal
          editingTicket={editingProductSale?.ticket}
          defaultDate={modalDate}
          onClose={() => { setShowProductModal(false); setEditingProductSale(null) }}
          onSave={handleSaveProductSale}
        />
      )}

      {/* Confirmación para reabrir un día cerrado */}
      {reopenConfirmDate && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-[9999] p-4">
          <div className="bg-white rounded-3xl p-8 w-full max-w-sm space-y-6 border border-zinc-200 shadow-[0_20px_60px_rgba(0,0,0,0.12)]">
            <div className="text-center">
              <h2 className="text-2xl font-bold text-zinc-900">Reabrir Día</h2>
            </div>

            <div className="flex gap-3">
              <button
                onClick={() => setReopenConfirmDate(null)}
                className="flex-1 py-4 rounded-2xl bg-zinc-100 hover:bg-zinc-200 text-zinc-900 font-bold transition-all"
              >
                Cancelar
              </button>
              <button
                onClick={() => {
                  reopenDay(reopenConfirmDate)
                  setReopenConfirmDate(null)
                  onSaved?.()
                }}
                className="flex-1 py-4 rounded-2xl bg-zinc-900 hover:bg-zinc-800 text-white font-bold transition-all"
              >
                Reabrir
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
