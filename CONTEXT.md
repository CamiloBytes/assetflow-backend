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
src/
├── common/                  # decorators, enums, filters, guards compartidos
├── config/                  # validación de variables de entorno
├── prisma/                  # PrismaService + PrismaModule (global)
├── shared/mail/             # envío de notificaciones por correo
└── modules/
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
    └── licencias/               # Control de licenciamiento (SIN actas, ver sección propia)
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

### Dominio de Licencias
- **Licencia** → producto, fabricante, cantidades, costos, vencimiento, `idAreaResponsable` (→ `Area`), `idCampanaResponsable` (→ `Campana`, nuevo catálogo), `idProveedor` (→ `Proveedor`, opcional; `fabricante` sigue siendo texto libre). `campanaResponsable` (texto) queda **deprecado**: se resuelve automáticamente a `idCampanaResponsable` con find-or-create (mismo patrón que `obtenerOCrearArea` en el sync de RRHH), no se elimina el campo por compatibilidad con el frontend.
- **ConsumoLicencia** → `Licencia` + `Empleado` (asignación digital, sin acta). Unicidad **parcial**: un empleado solo puede tener un consumo *activo* por licencia (índice `WHERE activo = true`), pero puede volver a recibirla tras liberarla.
- **RenovacionLicencia** → historial de renovaciones; `Licencia.costo` se incrementa con cada renovación.
- **Campana** (nuevo) → catálogo de campañas responsables de costo, poblado por backfill de datos históricos + find-or-create en adelante.

### Enums Clave

| Enum | Valores |
|---|---|
| `EstadoActivo` | `DISPONIBLE`, `ASIGNADO`, `EN_GARANTIA`, `DADO_DE_BAJA` |
| `EstadoAsignacion` | `ASIGNADO`, `PENDIENTE_APROBACION`, `DEFINITIVA`, `DEVUELTA` |
| `TipoAsignacion` | `PERMANENTE`, `TEMPORAL` |
| `EstadoLicencia` | `ACTIVA`, `VENCIDA`, `SUSPENDIDA`, `CANCELADA` |
| `TipoLicencia` | `USO`, `VOLUMEN`, `SERVICIO`, `OTRO` |

> `EstadoLicencia`: `ACTIVA`/`SUSPENDIDA`/`CANCELADA` se fijan manualmente (`PATCH /licencias/:id/estado`). `VENCIDA` la fija únicamente `LicenciasVencimientosTask` (cron diario a la 1am). Las consultas de vigencia (`estadisticas`, `proximas-vencer`) **no dependen del cron**: derivan directamente de `fechaVencimiento`, así que son correctas incluso si el cron no ha corrido.

## Flujo Principal: Asignación de Diadema

```
1. GET  /empleados/buscar?q=nombre        → buscar empleado receptor
2. GET  /diademas/disponibles             → elegir diadema disponible
3. POST /asignaciones                     → registra (PERMANENTE o TEMPORAL)
4. POST /actas-generador/generar          → genera PDF firmado (async, polling)
5. GET  /diademas/estadisticas            → refrescar dashboard
```

> Pasos 2 y 5 usan `/diademas`, no `/activos`: desde esta iteración `/activos` excluye Diademas
> (lectura y escritura) y queda reservado para las categorías de Etapa 2 (PC, Pantallas, etc.).
> Hoy, sin esas categorías creadas, `/activos` devuelve vacío/cero en todo. Ver "Módulo Activos"
> más abajo.

### Asignaciones Temporales

- Se crean con `tipoAsignacion: "TEMPORAL"` y `idFormador`
- Si la persona no está en BD, se crea `Empleado` con `esTemporal=true`
- Al sincronizar empleados (`POST /empleados/sincronizar`), se detecta si el temporal fue contratado
- Se marca como `PENDIENTE_APROBACION`
- Un admin aprueba (`PATCH /asignaciones/:id/aprobar`) → se convierte en `PERMANENTE`
- O rechaza (`PATCH /asignaciones/:id/rechazar`) → vuelve a `ASIGNADO`

## Módulo Activos (genérico, multi-categoría — reservado para Etapa 2)

CRUD genérico sobre `Activo`, pensado para las categorías que se agreguen en Etapa 2 (PC,
Pantallas, etc.). **Excluye Diademas por completo** (lectura y escritura): con solo Diademas
existiendo hoy, `GET /activos` devuelve `[]`, `/activos/disponibles` devuelve vacío,
`/activos/estadisticas` devuelve todo en 0, y `POST /activos`/`/activos/lote`/`/activos/carga-historica`
rechazan `idCategoriaActivo: 1` con `400` señalando el endpoint de `/diademas` equivalente.
Esto evita que el mismo inventario aparezca duplicado, con forma distinta, en dos endpoints.

Constante compartida `CATEGORIA_DIADEMA_ID` en `src/common/constants/categorias-activo.constant.ts`
(usada por `activos.service.ts`, `activos.controller.ts` y `diademas.service.ts`).

## Módulo Diademas (API Dedicada)

Filtra/fija automáticamente `CategoriaActivo = 'Diademas'` (ID 1). Ya no es solo lectura: la
creación que antes vivía en `/activos` se movió aquí (`DiademasService` reutiliza
`ActivosService`/`ExcelHistoricoActivosService` inyectando esa categoría, en vez de duplicar la
lógica transaccional de alta — ver `diademas.module.ts` importando `ActivosModule`).

| Endpoint | Método | Rol | Descripción |
|---|---|---|---|
| `/diademas` | GET | Todos (lectura) | Listar diademas (paginado, filtros por estado, búsqueda libre) |
| `/diademas/disponibles` | GET | Todos (lectura) | Solo disponibles |
| `/diademas/estadisticas` | GET | Todos (lectura) | Total, disponibles, asignados, valor |
| `/diademas/:id` | GET | Todos (lectura) | Detalle con asignación actual |
| `/diademas` | POST | `ADMIN_ACTIVOS_TI` | Alta individual (antes `POST /activos`) |
| `/diademas/lote` | POST | `ADMIN_ACTIVOS_TI` | Alta por lote de compra (antes `POST /activos/lote`) |
| `/diademas/carga-historica` | POST | `ADMIN_ACTIVOS_TI` | Carga histórica desde Excel (antes `POST /activos/carga-historica`) |

## Módulo Licencias (API Dedicada)

Gestión de licencias de software (sin actas físicas, control digital). Deliberadamente
**no** importa nada de `actas`, `actas-generador`, `asignaciones` ni `activos` — dominio
totalmente independiente, como pide el negocio.

Implementación en 3 servicios (`licencias.module.ts`): `LicenciasService` (CRUD, estado,
catálogos de campaña/área), `ConsumoLicenciasService` (consumo, transaccional) y
`LicenciasCostosService` (estadísticas, vencimientos, costos — todo vía `groupBy`/`$queryRaw`,
sin agregar en memoria).

| Endpoint | Método | Rol | Descripción |
|---|---|---|---|
| `/licencias` | GET | Todos (lectura) | Listar (paginado, filtros) |
| `/licencias` | POST | ADMIN | Crear licencia |
| `/licencias/estadisticas` | GET | Todos (lectura) | Cantidades, vigencia, costo por campaña/área |
| `/licencias/proximas-vencer` | GET | Todos (lectura) | Próximas a vencer (días configurable) |
| `/licencias/costos` | GET | Todos (lectura) | Por campaña/área/producto/proveedor/periodo |
| `/licencias/campanas` | GET | Todos (lectura) | Campañas con licencias asociadas + costo |
| `/licencias/areas` | GET | Todos (lectura) | Áreas con licencias asociadas + costo |
| `/licencias/:id` | GET | Todos (lectura) | Detalle + consumos activos + renovaciones |
| `/licencias/:id` | PATCH | ADMIN | Actualizar |
| `/licencias/:id/estado` | PATCH | ADMIN | Cambiar a `ACTIVA`/`SUSPENDIDA`/`CANCELADA` |
| `/licencias/:id/consumo` | GET | Todos (lectura) | Histórico de consumos (activos + liberados) |
| `/licencias/:id/consumo` | POST | ADMIN | Asignar a empleado (transaccional, sin race condition) |
| `/licencias/:id/consumo/:consumoId` | PATCH | ADMIN | Editar observaciones del consumo |
| `/licencias/:id/consumo/:consumoId` | DELETE | ADMIN | Liberar (reasignable después) |
| `/licencias/:id/renovar` | POST | ADMIN | Renovar (valida `renovable`, no-`CANCELADA`, fecha futura; suma costo) |

`Todos (lectura)` = cualquier rol autenticado, incluido `INVITADO` (comportamiento heredado
del guard global: sin `@Roles`, cualquier usuario autenticado pasa — aquí se declara
explícito). `ADMIN` = `ADMIN_ACTIVOS_TI`/`ADMIN_SISTEMA`.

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
| `src/modules/licencias/` | 3 servicios (CRUD/consumo/costos) + `LicenciasVencimientosTask` (cron) |
| `src/common/constants/categorias-activo.constant.ts` | `CATEGORIA_DIADEMA_ID`, compartida entre `activos` y `diademas` |
| `API_FRONTEND.md` | Documentación completa de la API (1600+ líneas) |

## Estado Actual

- **Rama:** `feature/arquitectura-multi-dominio` (pushed a GitHub)
- **Migraciones:** Todas aplicadas (incluye `licencias_campana_proveedor`: catálogo `Campana`,
  FK `Proveedor`, índice único parcial en `consumo_licencias`, CHECK de cantidades)
- **Compilación:** verificar con `pnpm run build` antes de dar por bueno cualquier cambio —
  este archivo no debe volver a afirmar un resultado que no se corrió en el momento de editarlo
- **Documentación:** API_FRONTEND.md actualizada con todos los endpoints de licencias, y con la
  separación `/activos` (genérico, hoy vacío) vs `/diademas` (lectura + escritura)

## Qué Falta (pendiente para siguientes iteraciones)

- Agregar categorías de activos: PC, Pantallas, etc. — cuando se agreguen, `/activos` empieza
  a devolver datos reales (hoy está vacío porque Diademas es la única categoría y quedó excluida)
- **Frontend:** si algo del frontend todavía llama `/activos/disponibles`, `/activos/estadisticas`,
  `/activos/:id` o `POST /activos*` para diademas, hay que migrarlo a los equivalentes en
  `/diademas` — es un cambio de contrato, no solo de datos (ver API_FRONTEND.md sección 11/20)
- Crear generadores de actas para nuevos tipos de activo
- Migrar datos de licencias existentes si los hay
- Tests unitarios y de integración
- Endpoints de reportes/exportación
- Deprecar del todo `Licencia.campanaResponsable` (string) una vez el frontend consuma
  `idCampanaResponsable`/`campanaResponsableRel` — hoy coexisten por compatibilidad
- No hay endpoint para crear/editar `Campana` directamente: el catálogo se puebla por
  backfill histórico y find-or-create al crear/actualizar una licencia con `campanaResponsable`
