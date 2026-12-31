import React from 'react'

// Si una pantalla falla, el administrador nunca se queda en blanco: vuelve a cargar y regresa al inicio.
export class LimiteNuevo extends React.Component<{ children: React.ReactNode }, { mal: boolean }> {
  state = { mal: false }

  static getDerivedStateFromError() {
    return { mal: true }
  }

  componentDidCatch(error: unknown) {
    console.error('Pantalla del administrador:', error)
  }

  render() {
    if (!this.state.mal) return this.props.children
    const boton = 'flex min-h-14 w-full items-center justify-center rounded-full px-5 text-base font-semibold'
    return (
      <div role="alert" className="flex h-[100dvh] flex-col items-center justify-center gap-2 bg-white px-8 text-center">
        <h1 className="text-2xl font-semibold text-black">No se pudo mostrar esta pantalla</h1>
        <p className="mb-6 max-w-sm text-base text-zinc-600">Sus datos están guardados. Vuelva a cargar para seguir trabajando.</p>
        <div className="flex w-full max-w-sm flex-col gap-3">
          <button type="button" onClick={() => window.location.reload()} className={`${boton} bg-black text-white`}>Volver a cargar</button>
        </div>
      </div>
    )
  }
}
