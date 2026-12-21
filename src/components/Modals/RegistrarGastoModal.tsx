import React, { useState, useEffect } from 'react'
import { X } from 'lucide-react'
import { Expense } from '../../types'
import { createRecordId, formatNumberInput, getLocalDateKey, parseMoneyInput } from '../../utils/formatting'

interface RegistrarGastoModalProps {
  onClose: () => void
  onSave: (expense: Expense) => void
  editingExpense?: Expense
  defaultDate?: string
}

// El gasto solo tiene descripcion y monto. Se resta directo de la ganancia de UMBRA.
export const RegistrarGastoModal: React.FC<RegistrarGastoModalProps> = ({
  onClose,
  onSave,
  editingExpense,
  defaultDate,
}) => {
  const [description, setDescription] = useState('')
  const [amount, setAmount] = useState('')

  // Precarga los datos del gasto cuando se está editando
  useEffect(() => {
    if (editingExpense) {
      setDescription(editingExpense.description || '')
      setAmount(editingExpense.amount.toString())
    }
  }, [editingExpense])

  const handleSave = () => {
    const parsedAmount = parseMoneyInput(amount)
    if (!description.trim()) {
      alert('Escribe una descripción para identificar este gasto.')
      return
    }
    if (parsedAmount === null || parsedAmount <= 0) {
      alert('Ingresa un monto mayor a cero.')
      return
    }

    const now = new Date().toISOString()
    const expense: Expense = {
      ...(editingExpense || {} as Expense),
      id: editingExpense?.id || createRecordId(),
      date: editingExpense?.date || defaultDate || getLocalDateKey(),
      timestamp: editingExpense?.timestamp || now,
      description: description.trim(),
      amount: parsedAmount,
    }

    onSave(expense)
  }

  return (
    <div className="fixed inset-0 bg-black/50 z-[9999] flex flex-col items-center justify-end sm:justify-center p-0 sm:p-4">
      <div className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-3xl flex flex-col overflow-hidden border-t-2 sm:border-2 border-gray-300 max-h-[100dvh] sm:max-h-[90vh]">
        {/* Header */}
        <div className="flex items-center justify-between p-6 border-b-2 border-gray-300 bg-gray-50">
          <h2 className="text-2xl font-black text-black">REGISTRAR GASTO</h2>
          <button
            onClick={onClose}
            className="p-2 hover:bg-gray-200 rounded-full transition-all"
          >
            <X className="w-6 h-6 text-black" />
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6 bg-white">
          {/* Descripción */}
          <div>
            <label className="block font-bold text-black mb-3 text-sm">DESCRIPCIÓN</label>
            <input
              type="text"
              placeholder="Ej: Papel de secado"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full px-4 py-3 bg-white border-2 border-gray-300 rounded-2xl text-black placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-black font-semibold"
            />
          </div>

          {/* Monto */}
          <div>
            <label className="block font-bold text-black mb-3 text-sm">MONTO ($)</label>
            <div className="relative">
              <span className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-500 font-bold text-lg">
                $
              </span>
              <input
                type="text"
                inputMode="decimal"
                placeholder="0.00"
              value={amount ? formatNumberInput(amount) : ''}
              onChange={(e) => {
                const num = parseMoneyInput(e.target.value)
                setAmount(num === null ? '' : String(num))
                }}
                className="w-full pl-8 pr-4 py-3 bg-white border-2 border-gray-300 rounded-2xl text-black placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-black font-semibold text-lg"
              />
            </div>
          </div>

        </div>

        {/* Footer */}
        <div className="border-t-2 border-gray-300 p-6 space-y-3 bg-gray-50">
          <button
            onClick={handleSave}
            className="w-full py-4 bg-black hover:bg-gray-900 text-white font-bold rounded-2xl transition-all text-lg"
          >
            GUARDAR
          </button>
          <button
            onClick={onClose}
            className="w-full py-4 bg-gray-300 hover:bg-gray-400 text-black font-bold rounded-2xl transition-all"
          >
            CANCELAR
          </button>
        </div>
      </div>
    </div>
  )
}
