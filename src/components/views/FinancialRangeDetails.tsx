import React, { useMemo, useState } from 'react'
import { formatCurrency } from '../../utils/formatting'
import { getExpenseDisplayName } from '../../utils/expenseDisplay'
import type { DailyRecord } from '../../types'
import type { FinancialStatData } from './FinancialStatAccordion'

const MoneyRow: React.FC<{
  label: string
  value: string
  tone?: 'normal' | 'income' | 'expense'
}> = ({ label, value, tone = 'normal' }) => {
  const color = tone === 'income' ? 'text-emerald-700' : tone === 'expense' ? 'text-red-700' : 'text-zinc-900'
  return (
    <div className="flex items-center justify-between gap-3 border-b border-zinc-100 py-2 last:border-b-0">
      <span className="min-w-0 text-xs text-zinc-600 sm:text-sm">{label}</span>
      <span className={`shrink-0 text-right text-xs font-bold sm:text-sm ${color}`}>{value}</span>
    </div>
  )
}

const formatLongDate = (dateKey: string) => new Date(`${dateKey}T12:00:00`).toLocaleDateString(
  'es-MX',
  { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }
)

const percentOf = (part: number, total: number) => (
  total > 0 ? `${((part / total) * 100).toFixed(1)}%` : '0.0%'
)

export const FinancialRangeDetails: React.FC<{
  data: FinancialStatData
  records: Record<string, DailyRecord>
}> = ({ data, records }) => {
  const [activePanel, setActivePanel] = useState<'summary' | 'expenses'>('summary')
  const [dailyView, setDailyView] = useState<'income' | 'expenses'>('income')
  const { summary, range, daily } = data

  const expenses = useMemo(() => Object.entries(records)
    .filter(([date]) => date >= range.from && date <= range.to)
    .flatMap(([date, record]) => (
      Array.isArray(record.expenses) ? record.expenses.map((expense) => ({ ...expense, date })) : []
    ))
    .sort((a, b) => new Date(b.timestamp || b.date).getTime() - new Date(a.timestamp || a.date).getTime()),
  [records, range.from, range.to])

  const dailyRows = useMemo(
    () => daily.filter((row) => dailyView === 'income' ? row.umbraIncome > 0 : row.expenses > 0),
    [daily, dailyView]
  )
  const dailyTotal = useMemo(
    () => dailyRows.reduce((sum, row) => sum + (dailyView === 'income' ? row.umbraIncome : row.expenses), 0),
    [dailyRows, dailyView]
  )

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-1 rounded-xl border border-zinc-200 bg-zinc-100 p-1 md:hidden">
        <button
          type="button"
          aria-pressed={activePanel === 'summary'}
          onClick={() => setActivePanel('summary')}
          className={`min-h-10 rounded-lg px-2 text-xs font-bold ${
            activePanel === 'summary' ? 'bg-zinc-900 text-white shadow-sm' : 'text-zinc-600'
          }`}
        >
          Resumen
        </button>
        <button
          type="button"
          aria-pressed={activePanel === 'expenses'}
          onClick={() => setActivePanel('expenses')}
          className={`min-h-10 rounded-lg px-2 text-xs font-bold ${
            activePanel === 'expenses' ? 'bg-zinc-900 text-white shadow-sm' : 'text-zinc-600'
          }`}
        >
          Gastos · {formatCurrency(summary.expenses)}
        </button>
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <article className={`${activePanel === 'summary' ? 'block' : 'hidden'} min-w-0 rounded-2xl border border-zinc-200 bg-white p-3 shadow-sm sm:p-5 md:block`}>
          <div className="mb-3 flex items-center justify-between gap-2">
            <h4 className="truncate text-sm font-bold text-zinc-900 sm:text-base">Resumen del periodo</h4>
            <span className="shrink-0 text-[9px] font-bold uppercase tracking-wide text-zinc-500">Finanzas</span>
          </div>
          <div className="rounded-xl bg-zinc-900 p-4 text-white">
            <p className="text-[10px] font-bold uppercase tracking-wider text-amber-400">Utilidad neta · después de gastos</p>
            <p className={`mt-1 break-words text-2xl font-black sm:text-3xl ${summary.ownerUtility >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
              {formatCurrency(summary.ownerUtility)}
            </p>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <div className="min-w-0 rounded-xl bg-emerald-50 p-3">
              <p className="text-[9px] font-bold uppercase leading-4 text-emerald-700">Ventas brutas (barbería)</p>
              <p className="mt-1 break-words text-sm font-black text-zinc-900">{formatCurrency(summary.totalIncome)}</p>
            </div>
            <div className="min-w-0 rounded-xl bg-red-50 p-3">
              <p className="text-[9px] font-bold uppercase leading-4 text-red-700">Gastos</p>
              <p className="mt-1 break-words text-sm font-black text-zinc-900">-{formatCurrency(summary.expenses)}</p>
            </div>
            <div className="min-w-0 rounded-xl bg-zinc-50 p-3">
              <p className="text-[9px] font-bold uppercase leading-4 text-zinc-500">Pago barberos</p>
              <p className="mt-1 break-words text-sm font-black text-zinc-900">-{formatCurrency(summary.barberPayout)}</p>
            </div>
            <div className="min-w-0 rounded-xl bg-zinc-50 p-3">
              <p className="text-[9px] font-bold uppercase leading-4 text-zinc-500">Tickets</p>
              <p className="mt-1 break-words text-sm font-black text-zinc-900">{summary.ticketCount.toLocaleString('es-MX')}</p>
            </div>
          </div>
          <details className="mt-3 rounded-xl border border-zinc-200 px-3">
            <summary className="cursor-pointer py-3 text-xs font-bold text-zinc-700">Ver desglose financiero</summary>
            <div className="border-t border-zinc-100 pb-1">
              <MoneyRow label="Servicios" value={formatCurrency(summary.serviceRevenue)} />
              <MoneyRow label="Productos" value={formatCurrency(summary.productRevenue)} />
              <MoneyRow label="Propinas (100% barberos)" value={formatCurrency(summary.tips)} />
              <MoneyRow label="Descuentos por retardo a UMBRA" value={formatCurrency(summary.lateDeductions)} tone="income" />
              <MoneyRow label="Ganado por UMBRA antes de gastos" value={formatCurrency(summary.managerGrossUtility)} tone="income" />
              <MoneyRow label="Venta promedio" value={formatCurrency(summary.averageTicket)} />
              <MoneyRow label="Gastos / ingresos" value={percentOf(summary.expenses, summary.totalIncome)} />
            </div>
          </details>
        </article>

        <article className={`${activePanel === 'expenses' ? 'block' : 'hidden'} min-w-0 rounded-2xl border border-zinc-200 bg-white p-3 shadow-sm sm:p-5 md:block`}>
          <div className="mb-3 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <h4 className="text-sm font-bold text-zinc-900 sm:text-base">Gastos del periodo</h4>
              <p className="text-[10px] font-semibold text-zinc-500">{expenses.length} registros</p>
            </div>
            <span className="shrink-0 text-sm font-black text-red-700">{formatCurrency(summary.expenses)}</span>
          </div>
          <div className="max-h-[52vh] overflow-y-auto rounded-xl border border-zinc-200">
            {expenses.length === 0 ? (
              <p className="p-5 text-center text-sm text-zinc-500">No hay gastos registrados en este periodo.</p>
            ) : (
              <ul className="divide-y divide-zinc-100">
                {expenses.map((expense) => (
                  <li key={`${expense.date}-${expense.id}`} className="flex items-center justify-between gap-3 px-3 py-3 sm:px-4">
                    <div className="min-w-0">
                      <p className="truncate text-xs font-bold text-zinc-900 sm:text-sm">{getExpenseDisplayName(expense)}</p>
                      <p className="text-[10px] text-zinc-500">{expense.date}</p>
                    </div>
                    <span className="shrink-0 text-xs font-bold text-red-700 sm:text-sm">-{formatCurrency(expense.amount)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </article>
      </div>

      <article className="min-w-0 rounded-2xl border border-zinc-200 bg-white p-3 shadow-sm sm:p-5">
        <div className="mb-3 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div className="min-w-0">
            <h4 className="text-sm font-bold text-zinc-900 sm:text-base">Desglose diario de UMBRA</h4>
            <p className="mt-1 text-[11px] leading-4 text-zinc-500">
              Ingreso después del pago a barberos; gastos por separado.
            </p>
          </div>
          <div role="group" aria-label="Seleccionar ingresos o gastos diarios"
            className="grid w-full grid-cols-2 gap-1 rounded-xl border border-zinc-200 bg-zinc-100 p-1 sm:w-auto sm:min-w-[280px]">
            <button
              type="button"
              aria-pressed={dailyView === 'income'}
              onClick={() => setDailyView('income')}
              className={`min-h-10 rounded-lg px-2 text-[10px] font-bold sm:text-xs ${
                dailyView === 'income' ? 'bg-emerald-700 text-white shadow-sm' : 'text-zinc-600 hover:bg-white'
              }`}
            >
              Ingresos para UMBRA
            </button>
            <button
              type="button"
              aria-pressed={dailyView === 'expenses'}
              onClick={() => setDailyView('expenses')}
              className={`min-h-10 rounded-lg px-2 text-[10px] font-bold sm:text-xs ${
                dailyView === 'expenses' ? 'bg-red-700 text-white shadow-sm' : 'text-zinc-600 hover:bg-white'
              }`}
            >
              Gastos diarios
            </button>
          </div>
        </div>

        <div className={`mb-3 flex items-center justify-between gap-3 rounded-xl p-3 ${
          dailyView === 'income' ? 'bg-emerald-50' : 'bg-red-50'
        }`}>
          <div className="min-w-0">
            <p className={`text-[9px] font-bold uppercase tracking-wide ${
              dailyView === 'income' ? 'text-emerald-700' : 'text-red-700'
            }`}>
              {dailyView === 'income' ? 'Generado para UMBRA · antes de gastos' : 'Gastos del periodo'}
            </p>
            <p className="mt-1 text-[10px] text-zinc-500">{data.rangeLabel}</p>
          </div>
          <p className={`shrink-0 text-lg font-black sm:text-xl ${
            dailyView === 'income' ? 'text-emerald-700' : 'text-red-700'
          }`}>
            {formatCurrency(dailyTotal)}
          </p>
        </div>

        <div className="max-h-[52vh] overflow-y-auto rounded-xl border border-zinc-200">
          {dailyRows.length === 0 ? (
            <p className="p-5 text-center text-sm text-zinc-500">
              {dailyView === 'income'
                ? 'No hay ingresos para UMBRA registrados en este periodo.'
                : 'No hay gastos registrados en este periodo.'}
            </p>
          ) : (
            <ul className="divide-y divide-zinc-100">
              {dailyRows.map((row) => {
                const amount = dailyView === 'income' ? row.umbraIncome : row.expenses
                return (
                  <li key={row.date} className="flex items-center justify-between gap-3 px-3 py-3 sm:px-4">
                    <span className="min-w-0 truncate text-xs font-semibold first-letter:uppercase text-zinc-800 sm:text-sm">{formatLongDate(row.date)}</span>
                    <span className={`shrink-0 text-xs font-bold sm:text-sm ${
                      dailyView === 'income' ? 'text-emerald-700' : 'text-red-700'
                    }`}>
                      {formatCurrency(amount)}
                    </span>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      </article>
    </div>
  )
}
