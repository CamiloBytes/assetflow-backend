# Contexto del Proyecto — AQI AssesFlow Backend

## Qué es

Backend NestJS para gestión de activos TI (diademas, licencias, empleados, actas con firmas digitales). API REST con autenticación cookie-based JWT, Prisma ORM, PostgreSQL.

## Stack

- **Framework:** NestJS 10
- **ORM:** Prisma 5.22
- **DB:** PostgreSQL 14+
- **Auth:** JWT cookie-based (access 15min / refresh 7d)
- **Docs:** Swagger en `http://localhost:3001/api/docs`
- **Base URL:** `http://localhost:3001/api/v1`

## Roles

| Rol | Permisos |
|---|---|
| `ADMIN_SISTEMA` | Usuarios, roles, sync RRHH, todo |
| `ADMIN_ACTIVOS_TI` | CRUD activos, asignaciones, aprobaciones, actas |
| `TECNICO` | Asignar/devolver, solicitudes bajas/descuentos, generar actas |
| `INVITADO` | Solo lectura |

## Arquitectura de Módulos (19 módulos)

```
src/modules/
├── auth/                    # Login, logout, refresh, me
├── usuarios/                # CRUD usuarios del sistema
├── roles/                   # Catálogo de roles
├── areas/                   # Áreas/campañas de empleados
├── empleados/               # CRUD empleados + sync desde Excel RRHH
├── proveedores/             # Catálogo de proveedores
├── lotes-compras/           # Lotes de compra a proveedores
├── categorias-activo/       # Categorías (hoy solo "Diademas")
├── estados/                 # Estados de activo (catálogo fijo)
├── tipos-activo/            # Marca/modelo por categoría
├── activos/                 # CRUD activos (genérico)
├── asignaciones/            # Asignar/devolver activos + aprobaciones
├── solicitudes/             # Bajas y descuentos de activos
├── historial-activos/       # Bitácora de cambios
├── actas/                   # Actas internas (log de movimientos)
├── actas-generador/         # Generación PDF con firmas (strategy pattern)
├── estadisticas/            # Dashboard, métricas, reportes
├── diademas/                # API dedicada para diademas (filtrado por categoría)
└── licencias/               # API dedicada para licencias de software
```

## Base de Datos — Modelos Principales

### Dominio de Activos Físicos
- **Activo** → `TipoActivo` (marca/modelo) → `CategoriaActivo` (Diademas)
- **Asignacion** → `Activo` + `Empleado` (permanente o temporal)
- **Solicitud** → `Activo` (baja o descuento)
- **HistorialActivo** → log de acciones sobre activos
- **ActaDocumento** → PDFs generados (asignación/devolución)
- **LoteCompra** → `Proveedor` (compras formales)
- **LoteCarga** → carga histórica desde Excel

### Dominio de Empleados
- **Empleado** → `Area` (con `esTemporal` para empleados creados por asignación temporal)
- **UsuarioSistema** → `Rol` (usuarios que operan el sistema)

### Dominio de Licencias (nuevo)
- **Licencia** → producto, fabricante, cantidades, costos, vencimiento
- **ConsumoLicencia** → `Licencia` + `Empleado` (asignación digital)
- **RenovacionLicencia** → historial de renovaciones

### Enums Clave

| Enum | Valores |
|---|---|
| `EstadoActivo` | `DISPONIBLE`, `ASIGNADO`, `EN_GARANTIA`, `DADO_DE_BAJA` |
| `EstadoAsignacion` | `ASIGNADO`, `PENDIENTE_APROBACION`, `DEFINITIVA`, `DEVUELTA` |
| `TipoAsignacion` | `PERMANENTE`, `TEMPORAL` |
| `EstadoLicencia` | `ACTIVA`, `VENCIDA`, `SUSPENDIDA`, `CANCELADA` |
| `TipoLicencia` | `USO`, `VOLUMEN`, `SERVICIO`, `OTRO` |

## Flujo Principal: Asignación de Diadema

```
1. GET  /empleados/buscar?q=nombre        → buscar empleado receptor
2. GET  /activos/disponibles              → elegir diadema disponible
3. POST /asignaciones                     → registra (PERMANENTE o TEMPORAL)
4. POST /actas-generador/generar          → genera PDF firmado (async, polling)
5. GET  /activos/estadisticas             → refrescar dashboard
```

### Asignaciones Temporales

- Se crean con `tipoAsignacion: "TEMPORAL"` y `idFormador`
- Si la persona no está en BD, se crea `Empleado` con `esTemporal=true`
- Al sincronizar empleados (`POST /empleados/sincronizar`), se detecta si el temporal fue contratado
- Se marca como `PENDIENTE_APROBACION`
- Un admin aprueba (`PATCH /asignaciones/:id/aprobar`) → se convierte en `PERMANENTE`
- O rechaza (`PATCH /asignaciones/:id/rechazar`) → vuelve a `ASIGNADO`

## Módulo Diademas (API Dedicada)

Filtra automáticamente por `CategoriaActivo = 'Diademas'` (ID 1).

| Endpoint | Método | Descripción |
|---|---|---|
| `/diademas` | GET | Listar diademas (paginado, filtros por estado, búsqueda libre) |
| `/diademas/disponibles` | GET | Solo disponibles |
| `/diademas/estadisticas` | GET | Total, disponibles, asignados, valor |
| `/diademas/:id` | GET | Detalle con asignación actual |

## Módulo Licencias (API Dedicada)

Gestión de licencias de software (sin actas físicas, control digital).

| Endpoint | Método | Rol | Descripción |
|---|---|---|---|
| `/licencias` | GET | Todos | Listar (paginado, filtros) |
| `/licencias` | POST | ADMIN | Crear licencia |
| `/licencias/:id` | GET | Todos | Detalle + consumos + renovaciones |
| `/licencias/:id` | PATCH | ADMIN | Actualizar |
| `/licencias/:id/consumo` | POST | ADMIN | Asignar a empleado |
| `/licencias/:id/consumo/:consumoId` | DELETE | ADMIN | Liberar |
| `/licencias/:id/renovar` | POST | ADMIN | Renovar con nuevo vencimiento |
| `/licencias/estadisticas` | GET | Todos | Totales, por estado, costos |
| `/licencias/proximas-vencer` | GET | Todos | Próximas a vencer (días configurable) |
| `/licencias/costos` | GET | Todos | Desglose por campaña/área/proveedor |

## Módulo Actas (Generador PDF)

Strategy pattern: cada tipo de activo tiene su generador.

- Solo `DIADEMA` tiene generador implementado (`templates/diademas/`)
- Generación **asíncrona**: `POST /actas-generador/generar` responde de inmediato, PDF se genera en background (~20s)
- Frontend hace **polling** a `GET /actas-generador/:id/estado` hasta `LISTA`
- Firmas digitales en base64 (PNG/JPEG)
- Regeneración posible con `regenerar: true`

## Archivos Clave

| Archivo | Propósito |
|---|---|
| `prisma/schema.prisma` | Schema completo de BD |
| `src/app.module.ts` | Registro de todos los módulos |
| `src/common/guards/` | JWT + Roles guards |
| `src/common/decorators/` | `@CurrentUser()`, `@Roles()`, `@Public()` |
| `src/modules/actas-generador/` | Strategy pattern para PDFs |
| `API_FRONTEND.md` | Documentación completa de la API (1600+ líneas) |

## Estado Actual

- **Rama:** `feature/arquitectura-multi-dominio` (pushed a GitHub)
- **Migraciones:** Todas aplicadas
- **Compilación:** Exitosa (`pnpm run build`)
- **Documentación:** API_FRONTEND.md actualizada con todos los endpoints

## Qué Falta (pendiente para siguientes iteraciones)

- Agregar categorías de activos: PC, Pantallas, etc.
- Crear generadores de actas para nuevos tipos de activo
- Migrar datos de licencias existentes si los hay
- Tests unitarios y de integración
- Endpoints de reportes/exportación
