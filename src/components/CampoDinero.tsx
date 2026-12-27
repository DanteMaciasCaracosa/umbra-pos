import React from 'react'
import { teclearMonto } from '../utils/formatting'

interface CampoDineroProps {
  /** Texto tal como se ve («1,250.5»). Su valor se obtiene con montoTecleado. */
  value: string
  onChange: (texto: string) => void
  className: string
  placeholder?: string
  etiqueta: string
}

export const CampoDinero: React.FC<CampoDineroProps> = ({ value, onChange, className, placeholder = '0.00', etiqueta }) => (
  <input
    type="text"
    inputMode="decimal"
    autoComplete="off"
    aria-label={etiqueta}
    value={value}
    onChange={(event) => {
      const origen = (event.nativeEvent as InputEvent).inputType
      onChange(teclearMonto(event.target.value, origen === 'insertFromPaste' || origen === 'insertReplacementText'))
    }}
    placeholder={placeholder}
    className={className}
  />
)
