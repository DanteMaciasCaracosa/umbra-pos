// Qué diseño ve el administrador en este aparato. El gerente siempre ve el de siempre.
const CLAVE = 'umbra-diseno-admin'
export type Diseno = 'nuevo' | 'anterior'

// ?diseno=anterior sirve aunque el diseño nuevo no abra.
export const leerDiseno = (busqueda = window.location.search): Diseno => {
  const pedido = new URLSearchParams(busqueda).get('diseno')
  if (pedido === 'nuevo' || pedido === 'anterior') { guardarDiseno(pedido); return pedido }
  try { return localStorage.getItem(CLAVE) === 'anterior' ? 'anterior' : 'nuevo' } catch { return 'nuevo' }
}
export const guardarDiseno = (diseno: Diseno) => {
  try { localStorage.setItem(CLAVE, diseno) } catch { /* Sin almacenamiento: vale solo hasta recargar. */ }
}
