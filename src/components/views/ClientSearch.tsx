import React, { useState, useEffect, useCallback } from 'react'
import { Search, User, Phone, Users, Ban, Loader2 } from 'lucide-react'
import { getClientes } from '../../utils/adminApi'
import { ClienteResumen } from '../../types'

interface ClientSearchProps {
  // El padre abre el perfil del cliente y desde ahí se puede consultar su historial de citas.
  onSelect: (telefono: string, nombre: string) => void
}

export const ClientSearch: React.FC<ClientSearchProps> = ({ onSelect }) => {
  const [search, setSearch] = useState('')
  const [debounced, setDebounced] = useState('')
  const [data, setData] = useState<ClienteResumen[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const t = setTimeout(() => setDebounced(search), 300)
    return () => clearTimeout(t)
  }, [search])

  const load = useCallback(async () => {
    if (!debounced.trim()) {
      setData([])
      setError('')
      return
    }
    setLoading(true)
    setError('')
    try {
      const res = await getClientes({ search: debounced, page: 1, limit: 20 })
      setData(res.data)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [debounced])

  useEffect(() => {
    load()
  }, [load])

  const hayConsulta = debounced.trim().length > 0

  return (
    <div className="border-b border-zinc-200">
      <div className="px-4 py-4 sm:px-5">
        <div className="relative">
          <Search className="absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-zinc-500" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por nombre o teléfono"
            aria-label="Buscar cliente por nombre o teléfono"
            autoComplete="off"
            className="rounded-2xl min-h-12 w-full border border-zinc-200 bg-white py-3 pl-12 pr-4 text-base font-medium text-zinc-900 placeholder:text-zinc-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900"
          />
        </div>
      </div>

      {hayConsulta && (
        <div className="space-y-2 px-4 pb-4 sm:px-5">
          {error ? (
            <p role="alert" className="rounded-xl border-l-4 border-red-600 bg-white p-3 text-sm font-bold text-zinc-900">{error}</p>
          ) : loading ? (
            <div role="status" className="flex items-center justify-center gap-2 py-6 font-medium text-zinc-500">
              <Loader2 className="w-4 h-4 animate-spin" /> Buscando...
            </div>
          ) : data.length === 0 ? (
            <div className="text-center py-6">
              <Users className="mx-auto mb-2 h-8 w-8 text-zinc-500" />
              <p className="text-sm font-medium text-zinc-500">Sin resultados</p>
            </div>
          ) : (
            <>
              {data.map((c) => (
                <button
                  key={c.telefono}
                  onClick={() => onSelect(c.telefono, c.nombre || '')}
                  className="flex min-h-16 w-full items-center gap-3 mb-2 rounded-2xl border border-zinc-200 bg-white px-3 py-3 text-left transition-colors hover:bg-zinc-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-zinc-900"
                >
                  <div className="rounded-full flex h-10 w-10 shrink-0 items-center justify-center bg-zinc-900 text-white">
                    <User className="w-4 h-4" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="truncate font-bold text-zinc-900">{c.nombre || 'Sin nombre'}</p>
                    <p className="mt-0.5 flex items-center gap-1 text-xs font-medium text-zinc-500">
                      <Phone className="w-3 h-3" /> {c.telefono}
                    </p>
                    <div className="flex flex-wrap gap-1.5 mt-1.5">
                      <span className="rounded-lg border border-zinc-200 px-1.5 py-0.5 text-[11px] font-bold text-zinc-500">
                        {c.visitas} visitas
                      </span>
                      {(c.inasistencias || 0) > 0 && (
                        <span className="rounded-lg border border-red-600 px-1.5 py-0.5 text-[11px] font-bold text-red-600">
                          {c.inasistencias} inasist.
                        </span>
                      )}
                      {c.estado === 'baneado' && (
                        <span className="rounded-lg flex items-center gap-1 border border-red-600 px-1.5 py-0.5 text-[11px] font-bold text-red-600">
                          <Ban className="w-3 h-3" /> Baneado
                        </span>
                      )}
                    </div>
                  </div>
                </button>
              ))}
            </>
          )}
        </div>
      )}
    </div>
  )
}
