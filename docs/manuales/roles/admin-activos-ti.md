# Manual del Administrador de Activos TI

**Su función:** administrar el inventario y **tomar la decisión final** sobre bajas, descuentos y casos de unidad distinta. También puede operar asignaciones y devoluciones.

## 1. Qué ve en el menú

Todo el menú operativo: **Panel de Control**, **Inventario & Lotes**, **Asignaciones & Actas** (Gestión, **Pendientes de Aprobación**, Asignación por Grupo), **Actas**, **Sedes & Verificación**, **Proveedores**, **Control Retirados**, **Bajas & Descuentos**, **Trazabilidad & Garantías**, **Auditoría & Historial**.

No ve *Usuarios & Roles* ni *Roles y permisos* (solo Administrador del Sistema).

## 2. Qué puede hacer

### Inventario
| Tarea | Dónde |
|---|---|
| Crear diademas/YubiKey y lotes; crear activos | Inventario & Lotes |
| Importar diademas o YubiKey desde Excel (plantilla `plantilla-carga-diademas.xlsx`) | Inventario → importar |
| Corregir placa, serial o valor de un activo | Inventario → fila |
| Crear categorías y tipos de activo | Inventario & Lotes |
| Gestionar licencias (crear, editar, asignar, renovar) | Inventario → Licencias |
| Reportar reaparición de una diadema dada de baja | Inventario → fila |
| Anular una verificación de inventario | Sedes & Verificación |

> **Todo activo pertenece a una sede** (77-1, 77-2, TOBERIN), que se elige de la lista al crearlo. Cambiar la sede de un activo ya existente aún no está disponible (traslado pendiente).

### Operación
- Asignar y devolver, igual que un técnico: [Asignar](../guias-rapidas/asignar-diadema.md), [Devolver](../guias-rapidas/devolver-diadema.md).
- **Actas**: listado general de todas las actas, descarga y regeneración: [Leer un acta](../guias-rapidas/leer-acta.md).
- **Asignaciones temporales**: aprobar o rechazar las que pasan a contratación en *Pendientes de Aprobación*: [guía](../guias-rapidas/asignacion-temporal-excel.md).

### Decisiones
| Tarea | Dónde | Regla |
|---|---|---|
| **Decisión final** de una solicitud | Bajas & Descuentos | Solo si ya pasó el Nivel 1 (las generadas por devolución) |
| Resolver un caso de unidad distinta a la asignada | Bajas & Descuentos | Decisión suya; el Nivel 2 solo lo consulta |
| Confirmar o descartar una unidad recibida sin placa | Bajas & Descuentos | También puede el Técnico N2 |
| Ver análisis de descuentos y retirados con activos pendientes | Bajas & Descuentos / Control Retirados | Solo consulta |
| Ver contrataciones detectadas | Pendientes de Aprobación | — |
| Ver historial de solicitudes resueltas | Bajas & Descuentos | — |

Detalle de cada decisión: [Solicitudes de baja y descuento](../guias-rapidas/solicitud-baja-descuento.md).

### Catálogos
Proveedores (crear, editar, activar/desactivar) y sedes (registrar y alias).

## 3. Reglas que debe conocer

- **Baja aprobada = definitiva.** La diadema pasa a *Dado de baja* y no se revierte.
- Aprobar una solicitud de *revisión* deja la unidad *Disponible*. Rechazar una solicitud deja la unidad *En revisión* hasta que se decida qué hacer.
- **No hay autoaprobación:** el Nivel 2 valida y usted decide al final.
- Toda decisión guarda responsable, fecha y motivo (consulte **Auditoría & Historial**).

## 4. Qué no puede hacer (y a quién acudir)

| Necesita… | Pida a… |
|---|---|
| Crear usuarios, cambiar roles o permisos | Administrador del Sistema |
| Sincronizar empleados con la base de empleados | Administrador del Sistema |
| Carga histórica de diademas desde Excel | Administrador del Sistema |
