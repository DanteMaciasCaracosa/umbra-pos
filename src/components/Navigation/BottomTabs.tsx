import React from 'react'
import { DollarSign, BarChart3, Users, Scissors, FileText, Bot } from 'lucide-react'
import { esAdmin } from '../../utils/adminAuth'

export type Tab = 'caja' | 'dashboard' | 'registros' | 'citas' | 'barberos' | 'fallos'

interface BottomTabsProps {
  activeTab: Tab
  onTabChange: (tab: Tab) => void
  // Pestañas con punto rojo (p. ej. un cliente pidió hablar con un asesor).
  attentionTabs?: Partial<Record<Tab, boolean>>
  // Fallos del bot: la pestaña solo existe para quien tiene ese permiso (administrador).
  showFallos?: boolean
}

export const BottomTabs: React.FC<BottomTabsProps> = ({ activeTab, onTabChange, attentionTabs = {}, showFallos = false }) => {
  const admin = esAdmin()
  // El buscador de clientes y la lista de espera viven dentro de Citas.
  const tabs: { id: Tab; label: string; icon: typeof DollarSign }[] = admin
    ? [
      { id: 'caja', label: 'Caja', icon: DollarSign },
      { id: 'dashboard', label: 'Dashboard', icon: BarChart3 },
      { id: 'registros', label: 'Registros', icon: FileText },
      { id: 'citas', label: 'Clientes', icon: Users },
      { id: 'barberos', label: 'Barberos', icon: Scissors },
      ...(showFallos ? [{ id: 'fallos' as const, label: 'Bot', icon: Bot }] : []),
    ]
    : [
      { id: 'caja', label: 'Caja', icon: DollarSign },
      { id: 'registros', label: 'Registros', icon: FileText },
      { id: 'citas', label: 'Agenda', icon: Users },
      // Rotación de limpieza (aseo) y retardos: el gerente también los necesita.
      { id: 'barberos', label: 'Barberos', icon: Scissors },
    ]

  return (
    <nav
      aria-label="Navegación principal"
      style={{ marginBottom: 'max(0.5rem, env(safe-area-inset-bottom))' }}
      className="relative z-40 mx-auto flex w-[calc(100%-1.5rem)] max-w-xl shrink-0 justify-around gap-0.5 rounded-3xl bg-zinc-950 px-1.5 py-2 shadow-[0_12px_40px_rgba(0,0,0,0.2)] sm:mb-3 sm:w-[600px]"
    >
      {tabs.map(({ id, label, icon: Icon }) => (
        <button
          key={id}
          onClick={() => onTabChange(id)}
          aria-label={attentionTabs[id] ? `${label}: ${id === 'fallos' ? 'hay fallos del bot por revisar' : 'hay clientes esperando respuesta'}` : label}
          className={`relative ${tabs.length > 5 ? 'flex-auto px-1' : 'flex-1 px-1'} flex flex-col items-center gap-1 py-3 rounded-full transition-all ${
            activeTab === id ? 'bg-white text-zinc-900' : 'text-zinc-400 hover:text-white'
          }`}
        >
          <span className="relative">
            <Icon className="w-5 h-5" />
            {attentionTabs[id] && (
              <span className={`absolute -right-1.5 -top-1 h-2.5 w-2.5 rounded-full bg-red-500 ring-2 ${activeTab === id ? 'ring-white' : 'ring-zinc-950'}`} aria-hidden="true" />
            )}
          </span>
          <span className={`font-medium ${tabs.length > 5 ? 'text-[11px] tracking-tight min-[400px]:text-xs' : 'text-xs'}`}>{label}</span>
        </button>
      ))}
    </nav>
  )
}
