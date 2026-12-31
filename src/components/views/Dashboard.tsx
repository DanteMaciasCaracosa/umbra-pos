import React, { useState, useEffect, useCallback } from 'react'
import { usePos } from '../../context/PosContext'
import { idsDelDia, nombreBarbero } from '../../utils/equipo'
import type { FinancialSummary } from '../../utils/calculations'
import { formatCurrency } from '../../utils/formatting'
import { esAdmin, getAdminPin } from '../../utils/adminAuth'
import { getFinancialPeriods } from '../../utils/adminApi'
import { FinancialStatAccordion } from './FinancialStatAccordion'
import { FinancialRangeDetails } from './FinancialRangeDetails'

const percentOf = (part: number, total: number) => (
  total > 0 ? `${((part / total) * 100).toFixed(1)}%` : '0.0%'
)

const MoneyRow: React.FC<{
  label: string
  value: string
  tone?: 'normal' | 'income' | 'expense'
}> = ({ label, value, tone = 'normal' }) => {
  const color = tone === 'income' ? 'text-emerald-600' : tone === 'expense' ? 'text-red-600' : 'text-zinc-900'
  return (
    <div className="flex items-center justify-between gap-4 py-2 border-b border-zinc-100 last:border-b-0">
      <span className="text-sm text-zinc-600">{label}</span>
      <span className={`text-sm font-bold text-right ${color}`}>{value}</span>
    </div>
  )
}

const CompactMetric: React.FC<{
  label: string
  value: string
  tone?: 'normal' | 'income' | 'expense'
}> = ({ label, value, tone = 'normal' }) => {
  const color = tone === 'income' ? 'text-emerald-700' : tone === 'expense' ? 'text-red-700' : 'text-zinc-900'
  return (
    <div className="min-w-0 py-2.5">
      <p className="min-h-8 text-[11px] leading-4 text-zinc-600 sm:text-xs">{label}</p>
      <p className={`mt-1 min-w-0 break-words text-sm font-bold leading-5 tabular-nums ${color}`}>{value}</p>
    </div>
  )
}

const PeriodSummaryCard: React.FC<{
  title: string
  subtitle: string
  data: FinancialSummary
  monthly: boolean
  compact?: boolean
}> = ({ title, subtitle, data, monthly, compact = false }) => {
  const umbraAmount = monthly ? data.ownerUtility : data.managerGrossUtility
  return (
    <article className="min-w-0 rounded-3xl border border-zinc-200 bg-white p-4 shadow-sm sm:p-5">
      <div className="mb-3 flex items-end justify-between gap-3">
        <h3 className="text-base font-bold text-zinc-900 sm:text-lg">{title}</h3>
        <span className="text-right text-xs font-semibold text-zinc-500">{subtitle}</span>
      </div>
      {compact ? (
        <>
          <div className="mb-3 rounded-2xl bg-zinc-900 p-4 text-white">
            <p className="text-[10px] font-bold uppercase tracking-wider text-amber-400">
              {monthly ? 'Utilidad neta' : 'Ganado por UMBRA'}
            </p>
            <p className={`mt-1 text-2xl font-black ${umbraAmount < 0 ? 'text-red-400' : 'text-amber-300'}`}>
              {formatCurrency(umbraAmount)}
            </p>
          </div>
          <div className="grid grid-cols-2 gap-x-4 rounded-2xl bg-zinc-50 px-3 sm:gap-x-6">
            <CompactMetric label="Ventas brutas (barbería)" value={formatCurrency(data.totalIncome)} tone="income" />
            <CompactMetric label="Gastos" value={`-${formatCurrency(data.expenses)}`} tone="expense" />
            <CompactMetric label="Pago barberos" value={`-${formatCurrency(data.barberPayout)}`} />
            <CompactMetric label="Tickets" value={data.ticketCount.toLocaleString('es-MX')} />
          </div>
          <details className="mt-3 rounded-xl border border-zinc-200 px-3">
            <summary className="cursor-pointer py-3 text-xs font-bold text-zinc-700">Ver desglose completo</summary>
            <div className="border-t border-zinc-100 pb-1">
              <MoneyRow label="Servicios" value={formatCurrency(data.serviceRevenue)} />
              <MoneyRow label="Productos" value={formatCurrency(data.productRevenue)} />
              <MoneyRow label="Propinas" value={formatCurrency(data.tips)} />
              <MoneyRow label="Descuentos por retardo a UMBRA" value={formatCurrency(data.lateDeductions)} tone="income" />
              <MoneyRow label="Venta promedio" value={formatCurrency(data.averageTicket)} />
              <MoneyRow label="Gastos / ingresos" value={percentOf(data.expenses, data.totalIncome)} />
            </div>
          </details>
        </>
      ) : (
        <div className="space-y-0">
          <MoneyRow label="Ventas brutas (barbería)" value={formatCurrency(data.totalIncome)} tone="income" />
          <MoneyRow label="Servicios" value={formatCurrency(data.serviceRevenue)} />
          <MoneyRow label="Productos" value={formatCurrency(data.productRevenue)} />
          <MoneyRow label="Propinas" value={formatCurrency(data.tips)} />
          <MoneyRow label="Gastos" value={`-${formatCurrency(data.expenses)}`} tone="expense" />
          <MoneyRow label="Descuentos por retardo a UMBRA" value={formatCurrency(data.lateDeductions)} tone="income" />
          <MoneyRow label="Pago a barberos" value={`-${formatCurrency(data.barberPayout)}`} />
          <MoneyRow
            label={monthly ? 'Utilidad neta del mes' : 'Ganado por UMBRA'}
            value={formatCurrency(umbraAmount)}
            tone={umbraAmount >= 0 ? 'income' : 'expense'}
          />
          <MoneyRow label="Transacciones" value={data.ticketCount.toLocaleString('es-MX')} />
          <MoneyRow label="Venta promedio" value={formatCurrency(data.averageTicket)} />
          <MoneyRow label="Gastos / ingresos" value={percentOf(data.expenses, data.totalIncome)} />
        </div>
      )}
    </article>
  )
}

interface OwnerPeriodCard {
  title: string
  subtitle: string
  data: FinancialSummary
}

const OwnerBreakdownCard: React.FC<{ card: OwnerPeriodCard }> = ({ card }) => {
  const entries = Object.entries(card.data.barbers)
  const total = entries.reduce((sum, [, barber]) => sum + barber.umbraGenerated, 0)
  return (
    <article className="rounded-3xl border border-zinc-200 bg-white p-4 shadow-sm sm:p-5">
      <div className="mb-4">
        <h4 className="text-base font-bold text-zinc-900 sm:text-lg">{card.title}</h4>
        <p className="text-xs font-semibold text-zinc-500">{card.subtitle}</p>
      </div>
      <div className="mb-3 flex items-center justify-between gap-3 rounded-xl bg-zinc-900 p-3 text-white">
        <span className="text-xs font-semibold sm:text-sm">Total generado para UMBRA</span>
        <span className="shrink-0 whitespace-nowrap font-bold text-amber-400">{formatCurrency(total)}</span>
      </div>
      <div className="space-y-2">
        {entries.map(([barber, row]) => (
          <div key={barber} className="rounded-xl bg-zinc-50 p-3">
            <div className="mb-1 flex items-center justify-between gap-3">
              <span className="font-bold text-zinc-900">{nombreBarbero(barber)}</span>
              <span className="font-bold text-emerald-700">{formatCurrency(row.umbraGenerated)}</span>
            </div>
            <p className="text-xs text-zinc-500">Retención de servicios: {formatCurrency(row.deductions)}</p>
            <p className="text-xs text-zinc-500">Descuentos por retardo: {formatCurrency(row.lateDeductions)}</p>
          </div>
        ))}
      </div>
      <p className="mt-3 text-xs text-zinc-500">Retenciones más descuentos por retardo; no incluye ventas de productos.</p>
    </article>
  )
}

const isFullCalendarMonth = (from: string, to: string) => {
  const [year, month] = from.split('-').map(Number)
  const lastDay = new Date(year, month, 0).getDate()
  return from.slice(0, 7) === to.slice(0, 7)
    && from.endsWith('-01')
    && Number(to.slice(-2)) === lastDay
}

export const Dashboard: React.FC = () => {
  const { records, currentDate, versionCaja } = usePos()
  const admin = esAdmin()
  const [showResetModal, setShowResetModal] = useState(false)
  const [resetPin, setResetPin] = useState('')
  const [resetError, setResetError] = useState('')
  const [managerBarberEarnings, setManagerBarberEarnings] = useState<Record<string, number> | null>(null)
  const [financialError, setFinancialError] = useState('')

  const refreshFinancials = useCallback(async () => {
    if (admin) {
      setManagerBarberEarnings(null)
      setFinancialError('')
      return
    }
    try {
      const response = await getFinancialPeriods(currentDate)
      if (!('barberEarnings' in response)) {
        throw new Error('El servidor no devolvió los pagos de los barberos.')
      }
      setManagerBarberEarnings(response.barberEarnings)
      setFinancialError('')
    } catch (error) {
      setManagerBarberEarnings(null)
      setFinancialError(error instanceof Error ? error.message : 'No se pudo cargar el resumen financiero.')
    }
  }, [admin, currentDate])

  useEffect(() => { void refreshFinancials() }, [refreshFinancials, versionCaja])

  const handleResetData = async () => {
    if (!admin) return
    try {
      const pin = getAdminPin()
      if (!pin) throw new Error('La sesión expiró. Vuelve a ingresar tu PIN.')
      const response = await fetch('/api/admin/reset-state', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-umbra-pin': pin },
        body: JSON.stringify({confirmPin: resetPin}),
      })
      const result = await response.json().catch(() => ({})) as {error?: string}
      if (!response.ok) throw new Error(result.error || 'No se pudieron reiniciar los datos de Caja.')
    } catch (error) {
      setResetError(error instanceof Error ? error.message : 'No se pudieron borrar los datos.')
      return
    }

    localStorage.removeItem('pos_records')
    localStorage.removeItem('pos_records_admin')
    localStorage.removeItem('pos_records_gerente')
    localStorage.removeItem('pos_pending_sync_admin')
    localStorage.removeItem('pos_pending_sync_gerente')
    localStorage.removeItem('pos_records_epoch_admin')
    localStorage.removeItem('pos_records_epoch_gerente')
    setResetPin('')
    setShowResetModal(false)
    setResetError('')
    window.location.reload()
  }

  return (
    <div className="min-h-full bg-zinc-50 pb-4">
      {/* Header */}
      <div className="px-4 pt-5 pb-5 border-b border-zinc-200 sm:px-6 sm:py-8">
        <div className="flex items-center justify-between mb-4">
          <h1 className="min-w-0 truncate text-2xl font-bold tracking-tight text-zinc-900 sm:text-4xl">Dashboard</h1>
          {admin && (
            <button
              onClick={() => setShowResetModal(true)}
              className="shrink-0 rounded-xl bg-red-600 px-2.5 py-2 text-[11px] font-bold text-white transition-all hover:bg-red-700 sm:px-4 sm:text-sm"
            >
              Resetear Datos
            </button>
          )}
        </div>
      </div>

      {admin ? (
        <section className="px-4 py-5 sm:px-6 sm:py-8">
          <div className="mb-4">
            <h2 className="text-lg font-bold text-zinc-900 sm:text-xl">ESTADÍSTICAS ADMINISTRATIVAS</h2>
            <p className="mt-1 text-xs text-zinc-500">Expande cada sección y elige el periodo que quieras consultar.</p>
          </div>

          <div className="space-y-3">
            <FinancialStatAccordion
              title="Resumen de ingresos y utilidad"
              description="Ventas, gastos, pago a barberos, utilidad neta y tickets."
              currentDate={currentDate}
            >
              {({ summary, rangeLabel, range }) => (
                <PeriodSummaryCard
                  title="Resumen del periodo"
                  subtitle={rangeLabel}
                  data={summary}
                  monthly={isFullCalendarMonth(range.from, range.to)}
                  compact
                />
              )}
            </FinancialStatAccordion>

            <FinancialStatAccordion
              title="Utilidad, gastos y actividad diaria"
              description="Desglose financiero, gastos registrados e ingreso diario para UMBRA."
              currentDate={currentDate}
            >
              {(data) => <FinancialRangeDetails data={data} records={records} />}
            </FinancialStatAccordion>

            <FinancialStatAccordion
              title="Generado para UMBRA por barbero"
              description="Retenciones de servicios y descuentos por retardo en el periodo."
              currentDate={currentDate}
            >
              {({ summary, rangeLabel }) => (
                <OwnerBreakdownCard card={{
                  title: 'Detalle de generación por barbero',
                  subtitle: rangeLabel,
                  data: summary,
                }} />
              )}
            </FinancialStatAccordion>

            <FinancialStatAccordion
              title="Pagos y retenciones a barberos"
              description="Pago neto, monto bruto y deducciones por barbero."
              currentDate={currentDate}
            >
              {({ summary }) => {
                const barbers = Object.entries(summary.barbers)
                return barbers.length ? (
                  <div className="space-y-2">
                    {barbers.map(([barber, data]) => (
                      <article key={barber} className="rounded-xl border border-zinc-200 bg-white p-3 sm:p-4">
                        <div className="flex items-center justify-between gap-3">
                          <h4 className="min-w-0 truncate text-sm font-bold text-zinc-900">{nombreBarbero(barber)}</h4>
                          <p className="shrink-0 text-base font-bold text-emerald-700 sm:text-lg">{formatCurrency(data.netEarnings)}</p>
                        </div>
                        <div className="mt-2 flex flex-wrap justify-between gap-x-4 gap-y-1 text-[10px] text-zinc-500 sm:text-xs">
                          <span>Bruto: {formatCurrency(data.grossEarnings)}</span>
                          <span>Retención de servicios: {formatCurrency(data.deductions)}</span>
                          <span>Descuentos por retardo: {formatCurrency(data.lateDeductions)}</span>
                        </div>
                        <p className="mt-2 text-xs font-semibold text-zinc-700">
                          Generado para UMBRA: {formatCurrency(data.umbraGenerated)}
                        </p>
                      </article>
                    ))}
                  </div>
                ) : (
                  <p className="rounded-xl border border-zinc-200 bg-zinc-50 p-5 text-center text-sm text-zinc-500">
                    No hay pagos ni retenciones registrados en este periodo.
                  </p>
                )
              }}
            </FinancialStatAccordion>
          </div>
        </section>
      ) : (
        <section className="px-4 py-5 sm:px-6 sm:py-8">
          <h2 className="mb-2 text-xl font-bold text-zinc-900">PAGO NETO POR BARBERO · HOY</h2>
          <div className="mt-5 space-y-3">
            {idsDelDia(currentDate).map((barber) => (
              <div key={barber} className="flex items-center justify-between gap-4 rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm">
                <p className="font-bold text-zinc-900">{nombreBarbero(barber)}</p>
                <p className={`whitespace-nowrap text-xl font-bold ${managerBarberEarnings && (managerBarberEarnings[barber] || 0) < 0 ? 'text-red-600' : 'text-emerald-600'}`}>
                  {managerBarberEarnings
                    ? formatCurrency(managerBarberEarnings[barber] || 0)
                    : 'Cargando…'}
                </p>
              </div>
            ))}
          </div>
        </section>
      )}

      {financialError && (
        <p role="alert" className="mx-4 mb-6 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700 sm:mx-6">
          No pude cargar el resumen financiero: {financialError}
        </p>
      )}
      {/* Reset Data Modal */}
      {showResetModal && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-[60] p-4">
          <div className="bg-white rounded-3xl p-8 w-full max-w-sm space-y-6 border border-zinc-200 shadow-[0_20px_60px_rgba(0,0,0,0.12)]">
            <div className="text-center">
              <h2 className="text-2xl font-bold text-zinc-900">¿Estás seguro?</h2>
              <p className="text-sm text-zinc-600 mt-2">
                Se reiniciarán Caja, gastos y retardos. Clientes y citas se conservarán.
              </p>
            </div>

            <div>
              <input
                type="password"
                inputMode="numeric"
                value={resetPin}
                onChange={(e) => {
                  // Solo dígitos, máximo 6
                  const onlyDigits = e.target.value.replace(/[^\d]/g, '').slice(0, 6)
                  setResetPin(onlyDigits)
                  setResetError('')
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && resetPin.length === 6) {
                    handleResetData()
                  }
                }}
                maxLength={6}
                placeholder="Ingresa PIN"
                className="w-full px-4 py-3 border-2 border-zinc-300 rounded-2xl text-zinc-900 placeholder-zinc-400 focus:outline-none focus:ring-2 focus:ring-zinc-900 font-bold text-lg text-center tracking-widest"
              />
              {resetError && (
                <p className="text-sm text-red-600 mt-2 font-medium">{resetError}</p>
              )}
            </div>

            <div className="flex gap-3">
              <button
                onClick={() => {
                  setShowResetModal(false)
                  setResetPin('')
                  setResetError('')
                }}
                className="flex-1 py-4 rounded-2xl bg-zinc-100 hover:bg-zinc-200 text-zinc-900 font-bold transition-all"
              >
                Cancelar
              </button>
              <button
                onClick={handleResetData}
                disabled={resetPin.length !== 6}
                className="flex-1 py-4 rounded-2xl bg-red-600 hover:bg-red-700 disabled:bg-red-300 text-white font-bold transition-all"
              >
                Resetear
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
