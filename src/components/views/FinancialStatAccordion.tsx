import React, { useEffect, useId, useRef, useState } from 'react'
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react'
import { getFinancialRange } from '../../utils/adminApi'
import { usePos } from '../../context/PosContext'
import type { DailyUmbraFinancialTotal, FinancialRangeResponse } from '../../utils/adminApi'
import type { FinancialSummary } from '../../utils/calculations'

export interface DateRange {
  from: string
  to: string
}

export interface FinancialStatData {
  range: DateRange
  rangeLabel: string
  summary: FinancialSummary
  daily: DailyUmbraFinancialTotal[]
}

interface FinancialStatAccordionProps {
  title: string
  description: string
  currentDate: string
  children: (data: FinancialStatData) => React.ReactNode
}

type Preset = 'this-month' | 'this-week' | 'previous-week' | 'previous-month' | 'custom'

const parseDate = (dateKey: string) => {
  const [year, month, day] = dateKey.split('-').map(Number)
  return new Date(year, month - 1, day, 12)
}

const dateKey = (date: Date) => (
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
)

const shiftDays = (dateKeyValue: string, days: number) => {
  const date = parseDate(dateKeyValue)
  date.setDate(date.getDate() + days)
  return dateKey(date)
}

const getWeekRange = (date: string): DateRange => {
  const mondayOffset = (parseDate(date).getDay() + 6) % 7
  const from = shiftDays(date, -mondayOffset)
  return { from, to: shiftDays(from, 6) }
}

const getPresetRange = (preset: Preset, currentDate: string): DateRange => {
  const reference = parseDate(currentDate)
  if (preset === 'this-month') {
    const from = dateKey(new Date(reference.getFullYear(), reference.getMonth(), 1, 12))
    const to = dateKey(new Date(reference.getFullYear(), reference.getMonth() + 1, 0, 12))
    return { from, to }
  }
  if (preset === 'this-week') return getWeekRange(currentDate)
  if (preset === 'previous-week') {
    const thisWeek = getWeekRange(currentDate)
    return { from: shiftDays(thisWeek.from, -7), to: shiftDays(thisWeek.to, -7) }
  }
  const firstOfCurrentMonth = new Date(reference.getFullYear(), reference.getMonth(), 1, 12)
  const previousMonth = new Date(firstOfCurrentMonth)
  previousMonth.setMonth(previousMonth.getMonth() - 1)
  const from = dateKey(new Date(previousMonth.getFullYear(), previousMonth.getMonth(), 1, 12))
  const to = dateKey(new Date(firstOfCurrentMonth.getFullYear(), firstOfCurrentMonth.getMonth(), 0, 12))
  return { from, to }
}

const formatDate = (value: string, options: Intl.DateTimeFormatOptions = {}) => (
  new Intl.DateTimeFormat('es-MX', { day: 'numeric', month: 'short', ...options }).format(parseDate(value))
)

const formatRange = ({ from, to }: DateRange) => (
  from === to
    ? formatDate(from, { year: 'numeric' })
    : `${formatDate(from, { year: from.slice(0, 4) !== to.slice(0, 4) ? 'numeric' : undefined })} – ${formatDate(to, { year: 'numeric' })}`
)

const calendarMonthLabel = (year: number, month: number) => (
  new Intl.DateTimeFormat('es-MX', { month: 'long', year: 'numeric' }).format(new Date(year, month, 1, 12))
)

const RangeCalendar: React.FC<{
  initialRange: DateRange
  onApply: (range: DateRange) => void
}> = ({ initialRange, onApply }) => {
  const [start, setStart] = useState(initialRange.from)
  const [end, setEnd] = useState(initialRange.to)
  const [view, setView] = useState(() => {
    const initial = parseDate(initialRange.from || dateKey(new Date()))
    return { year: initial.getFullYear(), month: initial.getMonth() }
  })
  const firstWeekday = (new Date(view.year, view.month, 1, 12).getDay() + 6) % 7
  const daysInMonth = new Date(view.year, view.month + 1, 0).getDate()
  const cells: Array<string | null> = [
    ...Array.from({ length: firstWeekday }, () => null),
    ...Array.from({ length: daysInMonth }, (_, index) => (
      dateKey(new Date(view.year, view.month, index + 1, 12))
    )),
  ]
  const weekdayLabels = ['L', 'M', 'M', 'J', 'V', 'S', 'D']

  const selectDate = (selected: string) => {
    if (!start || (start && end)) {
      setStart(selected)
      setEnd('')
      return
    }
    if (selected < start) {
      setStart(selected)
      setEnd(start)
      return
    }
    setEnd(selected)
  }

  const moveMonth = (amount: number) => {
    const next = new Date(view.year, view.month + amount, 1, 12)
    setView({ year: next.getFullYear(), month: next.getMonth() })
  }

  return (
    <div className="mt-3 w-full max-w-sm rounded-2xl border border-zinc-200 bg-white p-3 shadow-lg sm:p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <button
          type="button"
          aria-label="Mes anterior"
          onClick={() => moveMonth(-1)}
          className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-zinc-700 hover:bg-zinc-100 focus:outline-none focus:ring-2 focus:ring-zinc-900"
        >
          <ChevronLeft size={18} />
        </button>
        <h4 className="text-sm font-bold first-letter:uppercase text-zinc-900">{calendarMonthLabel(view.year, view.month)}</h4>
        <button
          type="button"
          aria-label="Mes siguiente"
          onClick={() => moveMonth(1)}
          className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-zinc-700 hover:bg-zinc-100 focus:outline-none focus:ring-2 focus:ring-zinc-900"
        >
          <ChevronRight size={18} />
        </button>
      </div>

      <div className="grid grid-cols-7 gap-y-1 text-center">
        {weekdayLabels.map((day, index) => (
          <span key={`${day}-${index}`} className="grid h-8 place-items-center text-[10px] font-bold text-zinc-400">
            {day}
          </span>
        ))}
        {cells.map((cell, index) => {
          if (!cell) return <span key={`blank-${index}`} aria-hidden="true" />
          const selectedStart = cell === start
          const selectedEnd = cell === end
          const inRange = Boolean(start && end && cell > start && cell < end)
          return (
            <button
              key={cell}
              type="button"
              aria-label={formatDate(cell, { weekday: 'long', year: 'numeric' })}
              aria-pressed={selectedStart || selectedEnd}
              onClick={() => selectDate(cell)}
              className={`mx-auto grid h-9 w-9 place-items-center rounded-full text-xs font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-zinc-900 ${
                selectedStart || selectedEnd
                  ? 'bg-zinc-900 text-white'
                  : inRange
                    ? 'rounded-none bg-zinc-200 text-zinc-800'
                    : 'text-zinc-700 hover:bg-zinc-100'
              }`}
            >
              {Number(cell.slice(-2))}
            </button>
          )
        })}
      </div>

      <div className="mt-3 grid grid-cols-2 gap-2">
        <div className="min-w-0 rounded-xl border border-zinc-200 px-3 py-2">
          <p className="text-[9px] font-bold uppercase tracking-wide text-zinc-400">Inicio</p>
          <p className="truncate text-xs font-semibold text-zinc-800">{start ? formatDate(start, { year: 'numeric' }) : 'Selecciona'}</p>
        </div>
        <div className="min-w-0 rounded-xl border border-zinc-200 px-3 py-2">
          <p className="text-[9px] font-bold uppercase tracking-wide text-zinc-400">Fin</p>
          <p className="truncate text-xs font-semibold text-zinc-800">{end ? formatDate(end, { year: 'numeric' }) : 'Selecciona'}</p>
        </div>
      </div>
      <p className="mt-2 min-h-4 text-center text-[11px] font-medium text-zinc-500">
        {start && end ? formatRange({ from: start, to: end }) : 'Selecciona primero el inicio y después el final'}
      </p>
      <button
        type="button"
        disabled={!start || !end}
        onClick={() => onApply({ from: start, to: end })}
        className="mt-2 min-h-10 w-full rounded-xl bg-zinc-900 px-4 text-xs font-bold text-white transition-colors hover:bg-zinc-700 disabled:cursor-not-allowed disabled:bg-zinc-300"
      >
        Aplicar rango
      </button>
    </div>
  )
}

export const FinancialStatAccordion: React.FC<FinancialStatAccordionProps> = ({
  title,
  description,
  currentDate,
  children,
}) => {
  const panelId = useId()
  const [expanded, setExpanded] = useState(false)
  const [preset, setPreset] = useState<Preset>('this-month')
  const [range, setRange] = useState(() => getPresetRange('this-month', currentDate))
  const [moreOpen, setMoreOpen] = useState(false)
  const [calendarOpen, setCalendarOpen] = useState(false)
  const [response, setResponse] = useState<FinancialRangeResponse | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const { versionCaja, refrescarCaja } = usePos()
  const periodoMostrado = useRef('')

  useEffect(() => {
    if (preset === 'custom') return
    setRange(getPresetRange(preset, currentDate))
  }, [currentDate, preset])

  useEffect(() => {
    if (!expanded) return
    let cancelled = false
    // Si solo cambió un número de la caja, se actualiza sin quitar lo que se está viendo.
    if (periodoMostrado.current !== `${range.from}_${range.to}`) setLoading(true)
    setError('')
    // La lista de gastos sale de la caja de este aparato: se pone al día junto con los totales.
    void refrescarCaja().catch(() => undefined)
    getFinancialRange(range.from, range.to, true)
      .then((result) => {
        if (cancelled) return
        periodoMostrado.current = `${range.from}_${range.to}`
        setResponse(result)
      })
      .catch((requestError) => {
        if (!cancelled) {
          periodoMostrado.current = ''
          setResponse(null)
          setError(requestError instanceof Error
            ? requestError.message
            : 'No se pudieron cargar las estadísticas de este periodo.')
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => { cancelled = true }
  }, [expanded, range.from, range.to, versionCaja, refrescarCaja])

  const choosePreset = (nextPreset: Exclude<Preset, 'custom'>) => {
    setPreset(nextPreset)
    setRange(getPresetRange(nextPreset, currentDate))
    setCalendarOpen(false)
    setMoreOpen(false)
  }

  const applyCustomRange = (nextRange: DateRange) => {
    setPreset('custom')
    setRange(nextRange)
    setCalendarOpen(false)
    setMoreOpen(false)
  }

  const data: FinancialStatData | null = response
    ? {
        range,
        rangeLabel: formatRange(range),
        summary: response.summary,
        daily: response.daily || [],
      }
    : null

  return (
    <section className="overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-sm">
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls={panelId}
        onClick={() => setExpanded((value) => !value)}
        className="flex min-h-[72px] w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-zinc-50 sm:px-5"
      >
        <span className="min-w-0">
          <span className="block truncate text-sm font-bold text-zinc-900 sm:text-base">{title}</span>
          <span className="mt-0.5 block text-[11px] leading-4 text-zinc-500 sm:text-xs">{description}</span>
        </span>
        <span className="flex shrink-0 items-center gap-2">
          <span className="hidden rounded-full bg-zinc-100 px-2.5 py-1 text-[9px] font-bold uppercase tracking-wide text-zinc-500 sm:inline">
            {expanded ? 'Abierto' : 'Contraído'}
          </span>
          <ChevronDown
            size={18}
            aria-hidden="true"
            className={`text-zinc-500 transition-transform ${expanded ? 'rotate-180' : ''}`}
          />
        </span>
      </button>

      {expanded && (
        <div id={panelId} className="border-t border-zinc-100 px-3 pb-4 pt-3 sm:px-5 sm:pb-5">
          <div className="grid grid-cols-3 gap-1 rounded-xl border border-zinc-200 bg-zinc-100 p-1">
            <button
              type="button"
              aria-pressed={preset === 'this-month'}
              onClick={() => choosePreset('this-month')}
              className={`min-h-10 rounded-lg px-2 text-[11px] font-bold transition-colors sm:text-xs ${
                preset === 'this-month' ? 'bg-zinc-900 text-white shadow-sm' : 'text-zinc-600 hover:bg-white'
              }`}
            >
              Este mes
            </button>
            <button
              type="button"
              aria-pressed={preset === 'this-week'}
              onClick={() => choosePreset('this-week')}
              className={`min-h-10 rounded-lg px-2 text-[11px] font-bold transition-colors sm:text-xs ${
                preset === 'this-week' ? 'bg-zinc-900 text-white shadow-sm' : 'text-zinc-600 hover:bg-white'
              }`}
            >
              Esta semana
            </button>
            <div className="relative">
              <button
                type="button"
                aria-expanded={moreOpen}
                aria-haspopup="menu"
                onClick={() => setMoreOpen((value) => !value)}
                className={`flex min-h-10 w-full items-center justify-center gap-1 rounded-lg px-2 text-[11px] font-bold transition-colors sm:text-xs ${
                  moreOpen || preset === 'previous-week' || preset === 'previous-month' || preset === 'custom'
                    ? 'bg-zinc-900 text-white shadow-sm'
                    : 'text-zinc-600 hover:bg-white'
                }`}
              >
                Más
                <ChevronDown size={13} aria-hidden="true" />
              </button>
              {moreOpen && (
                <div role="menu" className="absolute right-0 top-[calc(100%+6px)] z-20 w-44 overflow-hidden rounded-xl border border-zinc-200 bg-white p-1 shadow-xl">
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => choosePreset('previous-week')}
                    className="min-h-10 w-full rounded-lg px-3 text-left text-xs font-semibold text-zinc-700 hover:bg-zinc-100"
                  >
                    Semana anterior
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => choosePreset('previous-month')}
                    className="min-h-10 w-full rounded-lg px-3 text-left text-xs font-semibold text-zinc-700 hover:bg-zinc-100"
                  >
                    Mes anterior
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMoreOpen(false)
                      setCalendarOpen(true)
                    }}
                    className="flex min-h-10 w-full items-center gap-2 rounded-lg px-3 text-left text-xs font-semibold text-zinc-700 hover:bg-zinc-100"
                  >
                    <CalendarDays size={14} aria-hidden="true" />
                    Personalizado
                  </button>
                </div>
              )}
            </div>
          </div>

          {calendarOpen && (
            <RangeCalendar
              key={`${range.from}-${range.to}`}
              initialRange={preset === 'custom' ? range : { from: '', to: '' }}
              onApply={applyCustomRange}
            />
          )}

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] font-semibold text-zinc-700">
              Periodo aplicado: <span className="inline-block first-letter:uppercase">{formatRange(range)}</span>
            </p>
            {preset === 'custom' && (
              <button
                type="button"
                onClick={() => setCalendarOpen((value) => !value)}
                className="rounded-lg px-2 py-1 text-[10px] font-bold text-zinc-600 underline decoration-zinc-300 underline-offset-2 hover:text-zinc-900"
              >
                Editar rango
              </button>
            )}
          </div>

          {loading && (
            <p className="mt-3 rounded-xl border border-zinc-200 bg-zinc-50 px-4 py-3 text-xs text-zinc-500">
              Calculando estadísticas…
            </p>
          )}
          {error && (
            <p role="alert" className="mt-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">
              {error}
            </p>
          )}
          {!loading && !error && data && <div className="mt-4">{children(data)}</div>}
        </div>
      )}
    </section>
  )
}
