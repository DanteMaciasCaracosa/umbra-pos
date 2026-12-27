// Almacena el PIN, el rol y los permisos en memoria tras autenticarse.
// admin  -> duenos de la barberia (acceso total, incluye gastos)
// gerente -> todo menos gastos
// Los permisos los decide el servidor por rol; aquí solo sirven para mostrar u
// ocultar botones. El backend vuelve a validarlos en cada petición.
export type Rol = 'admin' | 'gerente'
export type Permiso = 'chat:leer' | 'chat:responder' | 'bot-fallos:ver' | 'bot-fallos:gestionar'

export interface HorarioSesionGerente {
  abre: string
  cierra: string
  servidorAhora: string
  cierraEn: string | null
  reabreEn: string | null
  diferenciaRelojMs: number
}

let adminPin: string | null = null
let adminRol: Rol = 'admin'
let adminPermisos: Permiso[] = []
let horarioGerente: HorarioSesionGerente | null = null

// Lo que se guarda en memoria de una sesión (por ejemplo, la bandeja de chats) se borra al salir o cambiar de rol.
const alCambiar = new Set<() => void>()
export const alCambiarSesion = (limpiar: () => void) => {
  alCambiar.add(limpiar)
}
const avisarCambio = () => alCambiar.forEach((limpiar) => limpiar())

export const setAdminPin = (
  pin: string,
  rol: Rol = 'admin',
  permisos: Permiso[] = [],
  horario?: Omit<HorarioSesionGerente, 'diferenciaRelojMs'>,
) => {
  if (pin !== adminPin || rol !== adminRol) avisarCambio()
  adminPin = pin
  adminRol = rol
  adminPermisos = [...permisos]
  const recibidoEn = Date.now()
  const servidorEn = Date.parse(horario?.servidorAhora || '')
  horarioGerente = rol === 'gerente' && horario && Number.isFinite(servidorEn)
    ? { ...horario, diferenciaRelojMs: servidorEn - recibidoEn }
    : null
}

export const getAdminPin = (): string | null => adminPin

export const getRol = (): Rol => adminRol

export const getHorarioGerente = (): HorarioSesionGerente | null => horarioGerente

export const esAdmin = (): boolean => adminRol === 'admin'

export const tienePermiso = (permiso: Permiso): boolean => adminPermisos.includes(permiso)

export const clearAdminPin = () => {
  avisarCambio()
  adminPin = null
  adminRol = 'admin'
  adminPermisos = []
  horarioGerente = null
}
