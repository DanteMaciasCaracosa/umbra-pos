# Inventario de rutas del servidor (generado automáticamente, a verificar a mano)

Columnas: línea de `server/index.js`, líneas del manejador, método, ruta completa, si el **teléfono va en la URL**, cuántas veces aparece «telefono/phone» en el manejador, si la **respuesta JSON parece incluirlo**, y si el manejador ya revisa el rol.

El gerente entra por `router.use(requireAdmin)` (línea indicada abajo), o sea: **hoy puede llamar TODA ruta `/api/admin/*` salvo las que revisan el rol**.

| Línea | Líneas | Método | Ruta | Tel. en URL | Menciones tel. | JSON con tel. | Rol |
|---|---|---|---|---|---|---|---|
| 385 | 40 | POST | `/webhooks/stripe` | no | 0 | no | - |
| 425 | 608 | POST | `/internal/stripe/payment-links` | no | 31 | **posible** | - |
| 1033 | 6 | GET | `/api/health` | no | 0 | no | - |
| 1039 | 183 | POST | `/internal/no-show-appeals/start` | no | 25 | **posible** | - |
| 1222 | 138 | POST | `/internal/no-show-appeals` | no | 24 | **posible** | - |
| 1360 | 24 | POST | `/internal/no-show-appeals/:id/report-sent` | no | 0 | no | - |
| 1384 | 30 | POST | `/internal/no-show-appeals/:id/claim-report` | no | 0 | no | - |
| 1414 | 23 | POST | `/internal/no-show-appeals/:id/report-failed` | no | 0 | no | - |
| 1437 | 7 | POST | `/api/auth` | no | 0 | no | - |
| 1444 | 13 | GET | `/api/state` | no | 0 | no | revisa rol |
| 1457 | 99 | PUT | `/api/state` | no | 3 | **posible** | revisa rol |
| 1556 | 53 | POST | `/api/admin/reset-state` | no | 0 | no | revisa rol |
| 1609 | 145 | GET | `/api/admin/waitlist` | no | 11 | no | - |
| 1754 | 63 | GET | `/api/admin/clientes` | no | 11 | **posible** | - |
| 1817 | 100 | GET | `/api/admin/clientes/:telefono` | **SÍ** | 18 | **posible** | - |
| 1917 | 99 | POST | `/api/admin/clientes/:telefono/inasistencias` | **SÍ** | 19 | **posible** | revisa rol |
| 2016 | 110 | GET | `/api/admin/citas` | no | 4 | **posible** | - |
| 2126 | 496 | POST | `/api/admin/citas/:id/corregir-asistencia` | no | 36 | **posible** | revisa rol |
| 2622 | 337 | POST | `/api/admin/visitas` | no | 13 | **posible** | revisa rol |
| 2959 | 165 | PUT | `/api/admin/visitas/:ticketId` | no | 2 | **posible** | revisa rol |
| 3124 | 218 | DELETE | `/api/admin/visitas/:ticketId` | no | 0 | no | revisa rol, helper de rol |
| 3342 | 41 | GET | `/api/admin/citas/:id` | no | 3 | **posible** | - |
| 3383 | 74 | GET | `/api/admin/clientes/:telefono/citas` | **SÍ** | 12 | **posible** | - |
| 3457 | 181 | POST | `/api/admin/citas/:id/cancelar` | no | 2 | **posible** | revisa rol, helper de rol |
| 3638 | 224 | POST | `/api/admin/citas/:id/inasistencia` | no | 19 | **posible** | - |
| 3862 | 54 | POST | `/api/admin/clientes/:telefono/ban` | **SÍ** | 14 | **posible** | - |
| 3916 | 49 | POST | `/api/admin/clientes/:telefono/unban` | **SÍ** | 12 | **posible** | - |
| 3965 | 28 | POST | `/api/admin/retardos/preview` | no | 0 | no | revisa rol |
| 3993 | 52 | POST | `/api/admin/retardos` | no | 0 | no | revisa rol |
| 4045 | 75 | PUT | `/api/admin/retardos/:id` | no | 0 | no | revisa rol, helper de rol |
| 4120 | 44 | DELETE | `/api/admin/retardos/:id` | no | 0 | no | revisa rol, helper de rol |
| 4164 | 45 | GET | `/api/admin/retardos` | no | 0 | no | - |
| 4209 | 77 | GET | `/api/admin/financial-summary` | no | 0 | no | revisa rol, helper de rol |
| 4286 | 138 | USE | `/api/admin` | no | 0 | no | - |
