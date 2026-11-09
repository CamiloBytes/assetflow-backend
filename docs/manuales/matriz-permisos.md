# Matriz de permisos por rol

> **Archivo generado automáticamente** desde `src/modules/permisos/permisos.catalog.ts`
> (`pnpm exec ts-node -T scripts/generar-matriz-permisos.ts`). No se edita a mano.

Muestra los permisos **por defecto** de cada rol. El **Administrador del Sistema** puede cambiarlos en
*Roles y permisos* (y quitarle capacidades a un usuario concreto), así que lo que ve un usuario puede ser
menos de lo que indica esta tabla. Para saber qué puede hacer una persona hoy, revise *Roles y permisos*.

Leyenda: ✅ lo tiene por defecto · — no lo tiene · 🔒 **sensible**: solo se puede dar a los roles marcados ✅,
nunca extender a otros (aprobar, resolver, anular, carga histórica). **Invitado** nunca recibe ninguna capacidad.

## Asignaciones y actas

| Qué permite | Téc. N1 | Téc. N2 | Admin. Activos | Admin. Sistema | Invitado |
|---|:-:|:-:|:-:|:-:|:-:|
| Crear asignaciones | ✅ | ✅ | ✅ | — | — |
| Registrar devoluciones y cambios de unidad | ✅ | ✅ | ✅ | — | — |
| Generar y descargar actas | ✅ | ✅ | ✅ | ✅ | — |
| Ver el listado de todas las actas | — | — | ✅ | — | — |
| Aprobar/rechazar asignaciones temporales 🔒 | — | — | ✅ | ✅ | — |
| Cargar asignaciones temporales por grupo | ✅ | ✅ | ✅ | — | — |
| Ver cargas de asignaciones temporales | ✅ | ✅ | ✅ | ✅ | — |

## Inventario

| Qué permite | Téc. N1 | Téc. N2 | Admin. Activos | Admin. Sistema | Invitado |
|---|:-:|:-:|:-:|:-:|:-:|
| Crear activos y lotes de activos | — | — | ✅ | — | — |
| Corregir placa, serial y valor de un activo | ✅ | ✅ | ✅ | ✅ | — |
| Crear diademas/YubiKey y sus lotes | — | — | ✅ | — | — |
| Importar diademas/YubiKey desde Excel | — | — | ✅ | — | — |
| Reportar reaparición de diademas/YubiKey | — | ✅ | ✅ | — | — |
| Ejecutar y consultar la carga histórica de diademas desde Excel 🔒 | — | — | — | ✅ | — |
| Crear categorías de activo | — | — | ✅ | ✅ | — |
| Crear tipos de activo | — | — | ✅ | — | — |
| Operar checklist de inventario por sede | ✅ | ✅ | ✅ | ✅ | — |
| Anular verificaciones de inventario 🔒 | — | — | ✅ | ✅ | — |

## Bajas y descuentos

| Qué permite | Téc. N1 | Téc. N2 | Admin. Activos | Admin. Sistema | Invitado |
|---|:-:|:-:|:-:|:-:|:-:|
| Crear solicitudes | ✅ | ✅ | ✅ | — | — |
| Ver las colas de solicitudes | — | ✅ | ✅ | — | — |
| Revisar solicitudes (Nivel 1) 🔒 | — | ✅ | — | — | — |
| Aprobar/rechazar solicitudes (decisión final) 🔒 | — | — | ✅ | — | — |
| Ver el historial de solicitudes resueltas | — | — | ✅ | ✅ | — |
| Ver los casos de unidad distinta a la asignada | — | ✅ | ✅ | ✅ | — |
| Resolver los casos de unidad distinta a la asignada 🔒 | — | — | ✅ | — | — |
| Ver las unidades recibidas sin identificar | — | ✅ | ✅ | ✅ | — |
| Confirmar o descartar la identidad de una unidad recibida sin placa 🔒 | — | ✅ | ✅ | — | — |
| Ver el análisis de descuentos | — | — | ✅ | ✅ | — |
| Ver retirados con activos pendientes | — | — | ✅ | ✅ | — |

## Colaboradores

| Qué permite | Téc. N1 | Téc. N2 | Admin. Activos | Admin. Sistema | Invitado |
|---|:-:|:-:|:-:|:-:|:-:|
| Ver contrataciones detectadas | — | — | ✅ | ✅ | — |

## Licencias

| Qué permite | Téc. N1 | Téc. N2 | Admin. Activos | Admin. Sistema | Invitado |
|---|:-:|:-:|:-:|:-:|:-:|
| Crear, editar, asignar y renovar licencias | — | — | ✅ | ✅ | — |

## Catálogos

| Qué permite | Téc. N1 | Téc. N2 | Admin. Activos | Admin. Sistema | Invitado |
|---|:-:|:-:|:-:|:-:|:-:|
| Crear proveedores | — | — | ✅ | — | — |
| Administrar proveedores (editar, activar/desactivar) | — | — | ✅ | — | — |
| Crear áreas | — | — | — | ✅ | — |
| Registrar sedes y alias | — | — | ✅ | ✅ | — |

## Perfil

| Qué permite | Téc. N1 | Téc. N2 | Admin. Activos | Admin. Sistema | Invitado |
|---|:-:|:-:|:-:|:-:|:-:|
| Tener firma propia en el perfil | ✅ | ✅ | ✅ | ✅ | — |

## Siempre solo del Administrador del Sistema

No dependen del catálogo ni se pueden delegar, para que nadie pierda el acceso a gestionar permisos:

- Crear y administrar usuarios y asignarles rol.
- Cambiar los permisos de un rol o de un usuario (*Roles y permisos*).
- Sincronizar empleados con la base de empleados.

## Consulta (lectura)

Todos los roles, incluido **Invitado**, pueden consultar el Panel de Control, el inventario, las estadísticas y las
compras recomendadas. Invitado no puede crear, modificar, aprobar ni descargar documentos de gestión.
