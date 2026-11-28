# Contexto del Proyecto — AQI AssesFlow Backend

Antes de editar, consulta la [guía de reutilización del backend](docs/guia-reutilizacion-backend.md).

## Qué es

Backend NestJS para gestión de activos TI (diademas, licencias, empleados, actas con firmas digitales). API REST con autenticación cookie-based JWT, Prisma ORM, PostgreSQL.

## Stack

- **Framework:** NestJS 11
- **ORM:** Prisma 5.22
- **DB:** PostgreSQL 14+
- **Node:** 24.22.0 (declarado en `engines`; imagen `node:24.22.0-bookworm-slim`). El proceso en Docker
  corre como el usuario sin privilegios `aqi` (uid 1001), no como root.
- **Auth:** JWT cookie-based (access 15min / refresh 7d)
- **Docs:** Swagger en `http://localhost:3001/api/docs` — **solo fuera de producción**, o con
  `ENABLE_SWAGGER=true`. En producción `/api/docs` y su JSON devuelven `404`.
- **Base URL:** `http://localhost:3001/api/v1`
- **Health check:** `GET /api/v1/health` (público, sin datos de negocio). Ojo: es `/api/v1/health`,
  no `/api/health`, por el prefijo global `api` + versionado por URL.

## Roles

| Rol | Permisos |
|---|---|
| `ADMIN_SISTEMA` | Usuarios, roles, sync RRHH, todo |
| `ADMIN_ACTIVOS_TI` | CRUD activos, asignaciones, aprobaciones (nivel final), actas |
| `TECNICO` | Asignar/devolver, solicitudes bajas/descuentos, generar actas |
| `TECNICO_II` | Igual que `TECNICO` + aprobación de **primer nivel** de Solicitudes BAJA/DESCUENTO/REVISION generadas automáticamente por una devolución irregular (ver "Ciclo de Vida de Devoluciones") |
| `INVITADO` | Solo lectura |

Además de los roles hay **capacidades finas** en BD (`rol_permisos`, decorador `@Permiso`, catálogo en
`src/modules/permisos/permisos.catalog.ts`). En un handler con `@Permiso` la capacidad reemplaza a
`@Roles`, de modo que `ADMIN_SISTEMA` puede dar "permisos especiales" a un rol con
`PUT /permisos/roles/:nombre`. El techo vive en el catálogo (`rolPuedeRecibir`): `INVITADO` nunca recibe
nada y las capacidades `sensible` (aprobar, resolver, anular, carga histórica) no se extienden más allá
de sus roles `porDefecto`. Se aplica al guardar (400) y al evaluar (se ignoran filas fuera del techo).
Los cambios de permisos quedan en el log con el id de quien los hizo.
`cobertura-autorizacion.spec.ts` exige `@Roles`/`@Permiso`/`@Public` en toda mutación.

## Sedes de los activos

El stock se organiza por `Activo.idSede`. Las altas seleccionan la sede del catálogo `GET /sedes` y la carga histórica de diademas puede resolverla por alias. Los registros anteriores a la regla pueden tener la sede vacía.

Los cambios de sede de activos existentes se tramitan por traslados. El técnico solicita, el técnico nivel 2 del origen da la primera aprobación, el administrador de activos TI autoriza la salida y la recepción confirma el cambio a la sede destino. Consulta el [contrato de traslados y sedes](docs/frontend-traslados-sedes.md) para permisos, estados y actas FA-F-22.

## Seguridad transversal

- **Sesión:** JWT solo en cookies `HttpOnly` (access corto + refresh). Ya **no** se acepta
  `Authorization: Bearer` ni en HTTP ni en el socket. El refresh token se guarda como huella SHA-256
  (`refresh-token.util.ts`; bcrypt solo lee 72 bytes y no distinguía tokens de un mismo usuario).
- **CSRF:** `SameSite=Lax` + middleware de `Origin` (`origen-permitido.middleware.ts`): una mutación con
  `Origin` fuera de `CORS_ORIGIN` o del mismo host responde 403 (excepto el callback SAML).
- **Login:** 5 intentos/min por IP; 5 fallos seguidos bloquean la cuenta 15 min. Durante el bloqueo
  responde el mismo `401 "Credenciales inválidas"` (no revela que el correo existe).
- **SAML:** `validateInResponseTo` en `always` por defecto (`SAML_VALIDATE_IN_RESPONSE_TO=ifPresent` lo
  relaja; la caché de ids es en memoria, válida solo con una instancia).
- **Archivos:** los Excel se validan por contenido (`validar-xlsx.util.ts`: firma zip y tamaño
  descomprimido), multer limita tamaño/archivos/campos y los endpoints costosos tienen `@Throttle`.
- **Dependencias:** overrides en `pnpm-workspace.yaml`; `pnpm audit --prod --audit-level=high` debe quedar
  limpio (los moderate restantes necesitan Nest 11).

## Arquitectura de Módulos (27 módulos)

```
src/
├── common/                  # decorators, enums, filters, guards, transforms compartidos
├── config/                  # validación de variables de entorno
├── prisma/                  # PrismaService + PrismaModule (global)
├── shared/mail/             # envío de notificaciones por correo (exige TLS)
└── modules/
    ├── auth/                    # Login (con bloqueo de cuenta), logout, refresh, me, SAML opcional
    ├── permisos/                # Capacidades finas por rol/usuario (rol_permisos) y su techo en el catálogo
    ├── sedes/                   # Sedes, ciudades, alias y checklist de inventario por sede
    ├── casos-unidad-ajena/      # Revisión de devoluciones donde llegó una unidad distinta a la asignada
    ├── identificaciones-pendientes/ # Unidades que llegaron sin placa y esperan confirmar/descartar su identidad
    ├── usuarios/                # CRUD usuarios del sistema
    ├── roles/                   # Catálogo de roles
    ├── areas/                   # Áreas/campañas de empleados
    ├── empleados/               # Consulta de empleados; solo entran por la sync desde la BD de empleados (SQL Server)
    ├── proveedores/             # Catálogo de proveedores
    ├── lotes-compras/           # Lotes de compra a proveedores
    ├── categorias-activo/       # Categorías (hoy solo "Diademas")
    ├── estados/                 # Estados de activo (catálogo fijo)
    ├── tipos-activo/            # Marca/modelo por categoría
    ├── activos/                 # CRUD activos (genérico)
    ├── asignaciones/            # Asignar/devolver activos + aprobaciones
    ├── asignaciones-temporales/ # Carga masiva de asignaciones temporales desde Excel
    ├── solicitudes/             # Bajas y descuentos de activos
    ├── historial-activos/       # Bitácora de cambios
    ├── actas/                   # Actas internas (log de movimientos)
    ├── actas-generador/         # Generación PDF con firmas (strategy pattern)
    ├── estadisticas/            # Dashboard, métricas, reportes
    ├── notificaciones/          # Notificaciones internas + Socket.IO (/notificaciones, auth por cookie)
    ├── health/                  # Sonda de vida pública (GET /api/v1/health)
    ├── diademas/                # API dedicada para diademas (filtrado por categoría)
    └── licencias/               # Control de licenciamiento (SIN actas, ver sección propia)
```

## Base de Datos — Modelos Principales

### Dominio de Activos Físicos
- **Activo** → `TipoActivo` (marca/modelo) → `CategoriaActivo` (Diademas)
- **Asignacion** → `Activo` (original, `idActivo`) + `Empleado`. Desde el ciclo de vida de
  devoluciones, también `idActivoRecibido` (→ `Activo`, la unidad físicamente entregada al
  devolver, **nunca sustituye** a `idActivo`), `placaCoincide`, `diademaFuncional`,
  `diademaIdentificada` y reutiliza `estadoDevolucion`/`clasificacionObservacion` (antes
  existían en el schema pero ningún código vivo los escribía).
- **Solicitud** → `Activo` (`BAJA`/`DESCUENTO`/`REVISION`). Cuando `idAsignacionOrigen` no es
  null, la generó automáticamente una devolución irregular y requiere aprobación en dos niveles
  (`TECNICO_II` → `ADMIN_ACTIVOS_TI`/`ADMIN_SISTEMA`); si es null, sigue el flujo manual de un
  solo nivel que ya existía.
- **ReplaqueteoActivo** (nuevo) → enlaza una unidad `DADO_DE_BAJA` (irreversible, nunca se
  toca) con la fila **nueva** creada cuando reaparece funcional y se le asigna placa nueva.
- **HistorialActivo** → log de acciones sobre activos
- **ActaDocumento** → PDFs generados (asignación/devolución)
- **LoteCompra** → `Proveedor` (compras formales)
- **LoteCarga** → carga histórica desde Excel. Se identifica solo por `numero` (un archivo = un
  lote, todas sus sedes juntas) y apunta a un `Proveedor` (el de carga histórica: `CARGA
  HISTÓRICA`, NIT `900.532.450-9`, creado por find-or-create).
- **CargaHistorica** (nuevo) → estado persistido de cada ejecución de la carga histórica
  (`EN_ESPERA`/`EN_PROCESO`/`CARGADO`/`ERROR`) con `resumen`, `rutasReporte`, `idUsuario` y
  fechas; es lo que consulta el polling del frontend.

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
| `EstadoActivo` | `DISPONIBLE`, `ASIGNADO`, `EN_GARANTIA`, `DADO_DE_BAJA`, `EN_REVISION` (nuevo) |
| `EstadoAsignacion` | `ASIGNADO`, `PENDIENTE_APROBACION`, `DEFINITIVA`, `DEVUELTA` |
| `TipoAsignacion` | `PERMANENTE`, `TEMPORAL` |
| `TipoSolicitud` | `BAJA`, `DESCUENTO`, `REVISION` (nuevo) |
| `EstadoSolicitud` | `PENDIENTE`, `APROBADA_NIVEL_1` (nuevo), `APROBADA`, `RECHAZADA` |
| `ClasificacionMovimiento` | ...las de antes + `DIADEMA_DIFERENTE`, `SIN_PLACA_CONFIRMADA`, `SIN_PLACA_NO_IDENTIFICADA` (nuevas) |
| `EstadoLicencia` | `ACTIVA`, `VENCIDA`, `SUSPENDIDA`, `CANCELADA` |
| `TipoLicencia` | `USO`, `VOLUMEN`, `SERVICIO`, `OTRO` |

> `EstadoLicencia`: `ACTIVA`/`SUSPENDIDA`/`CANCELADA` se fijan manualmente (`PATCH /licencias/:id/estado`). `VENCIDA` la fija únicamente `LicenciasVencimientosTask` (cron diario a la 1am). Las consultas de vigencia (`estadisticas`, `proximas-vencer`) **no dependen del cron**: derivan directamente de `fechaVencimiento`, así que son correctas incluso si el cron no ha corrido.

## Flujo Principal: Asignación de Diadema

```
1. GET  /empleados/buscar?q=nombre        → buscar empleado receptor
2. GET  /dispositivos/disponibles             → elegir diadema disponible
3. POST /asignaciones                     → registra (PERMANENTE o TEMPORAL)
4. POST /actas-generador/generar          → genera PDF firmado (async, polling)
5. GET  /dispositivos/estadisticas            → refrescar dashboard
```

> Pasos 2 y 5 usan `/dispositivos`, no `/activos`: desde esta iteración `/activos` excluye Diademas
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

## Ciclo de Vida de Devoluciones (`AsignacionesService.devolver()`)

⚠️ **Cambio de contrato**: `PATCH /asignaciones/:id/devolucion` ya NO es un simple
`ASIGNADO → DISPONIBLE`. `DevolucionDto` cambió de forma — antes solo `observacionesDevolucion`
(opcional); ahora:

```ts
{
  sinPlaca?: boolean;              // true = se devuelve sin placa visible
  numeroActivoRecibido?: string;   // obligatorio si sinPlaca no es true
  mismaUnidadConfirmada?: boolean; // solo con sinPlaca=true: ¿se confirmó por otro medio?
  nuevaPlaca?: string;             // obligatorio solo si sinPlaca+mismaUnidadConfirmada+funcional
  funcional: boolean;              // obligatorio: evaluación física de la unidad recibida
  observacionesDevolucion?: string;
}
```

El backend decide TODO (nunca el frontend): identifica si la unidad físicamente entregada es
la misma que la asignada, si coincide su placa, y clasifica (`Asignacion.clasificacionObservacion`,
reutilizando `ClasificacionMovimiento`, que antes existía en el schema pero ningún código vivo
escribía):

| Situación | Clasificación | Efecto |
|---|---|---|
| Misma unidad, placa coincide, funcional | `DEVOLUCION_OK` | → `DISPONIBLE`, sin Solicitudes |
| Misma unidad, dañada (con o sin placa) | `DANO_FISICO` | → `EN_REVISION` + Solicitud `BAJA` + `DESCUENTO` |
| Sin placa, confirmada, funcional | `DEVOLUCION_OK` | Replaqueteo **inmediato en la misma fila** (`nuevaPlaca` obligatoria) → `DISPONIBLE` |
| Sin placa, no se pudo confirmar | `SIN_PLACA_NO_IDENTIFICADA` | → `EN_REVISION` + `BAJA` + `DESCUENTO` (sin activo recibido que auditar) |
| Placa de OTRA unidad (**el caso más importante**) | `DIADEMA_DIFERENTE` | Original → `EN_REVISION` + `BAJA` + `DESCUENTO`; unidad recibida → `EN_REVISION` + Solicitud `REVISION` propia |

Reglas duras (verificadas con tests, ver `asignaciones.service.spec.ts`):
- La diadema **originalmente asignada** (`idActivo`) nunca se sustituye por la **físicamente
  recibida** (`idActivoRecibido`) en la trazabilidad — ambos IDs quedan en la misma `Asignacion`.
- Ningún activo pasa a `DISPONIBLE` automáticamente salvo los dos casos de la tabla marcados
  arriba; todo lo demás queda `EN_REVISION` hasta que se resuelva la Solicitud correspondiente.
- Si la unidad recibida ya tiene una asignación abierta con otro empleado, o ya está
  `DADO_DE_BAJA`, se trata como anomalía/no se toca (nunca se sobreescribe silenciosamente) —
  ver `AsignacionesService.registrarActivoRecibidoDiferente()`.

### Aprobación en dos niveles (Solicitudes generadas por devolución)

Solo las `Solicitud` con `idAsignacionOrigen != null` (las que crea `devolver()` automáticamente)
pasan por dos niveles; las creadas manualmente (`POST /solicitudes`) siguen el flujo de un solo
nivel de siempre.

```
PENDIENTE → (TECNICO_II) → APROBADA_NIVEL_1 → (ADMIN_ACTIVOS_TI/ADMIN_SISTEMA) → APROBADA/RECHAZADA
         └→ (TECNICO_II rechaza) → RECHAZADA  (termina aquí, no llega al admin)
```

- `GET /solicitudes/pendientes-nivel1`, `PATCH /solicitudes/:id/aprobar-nivel1`,
  `PATCH /solicitudes/:id/rechazar-nivel1` — roles `TECNICO_II`/`ADMIN_ACTIVOS_TI`.
- `GET /solicitudes/pendientes` (cola del admin) ya no incluye las que faltan nivel 1.
- `PATCH /solicitudes/:id/aprobar`/`rechazar` (nivel final) rechaza con `403` si a una Solicitud
  con `idAsignacionOrigen` todavía le falta el nivel 1.
- Al aprobar una `BAJA` (como ya hacía) → `Activo` → `DADO_DE_BAJA`. Al aprobar una `REVISION`
  (nuevo) → `Activo` → `DISPONIBLE`. Rechazar cualquiera de las dos deja el activo tal cual
  (`EN_REVISION`) para que alguien decida manualmente qué hacer.

### Reaparición y replaqueteo (`POST /dispositivos/:id/reaparicion`)

Una diadema `DADO_DE_BAJA` **nunca revive su fila** (`activos.service.ts: cambiarEstado()` ya
hacía la baja irreversible, y esto se respeta). Si reaparece:

- **No funcional**: se confirma la baja, solo se audita (`HistorialActivo`), sin cambios.
- **Funcional**: se crea un `Activo` **nuevo** (`nuevaPlaca` obligatoria) enlazado al anterior
  vía `ReplaqueteoActivo`; la fila vieja sigue `DADO_DE_BAJA` para siempre. La placa vieja nunca
  se reutiliza porque esa fila nunca se borra (el `@unique` de `numeroActivo` la protege gratis)
  — `ActivosService.validarPlacaDisponible()` traduce ese choque a un `400` legible en vez de
  un P2002 crudo, tanto aquí como en cualquier alta nueva (`create`/`createLote`).

Roles: `TECNICO`/`TECNICO_II`/`ADMIN_ACTIVOS_TI`.

## Módulo Activos (genérico, multi-categoría — reservado para Etapa 2)

CRUD genérico sobre `Activo`, pensado para las categorías que se agreguen en Etapa 2 (PC,
Pantallas, etc.). **Excluye Diademas por completo** (lectura y escritura): con solo Diademas
existiendo hoy, `GET /activos` devuelve `[]`, `/activos/disponibles` devuelve vacío,
`/activos/estadisticas` devuelve todo en 0, y `POST /activos`/`/activos/lote`/`/activos/carga-historica`
rechazan `idCategoriaActivo: 1` con `400` señalando el endpoint de `/dispositivos` equivalente.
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
| `/dispositivos` | GET | Todos (lectura) | Listar diademas (paginado, filtros por estado, búsqueda libre) |
| `/dispositivos/disponibles` | GET | Todos (lectura) | Solo disponibles |
| `/dispositivos/estadisticas` | GET | Todos (lectura) | Total, disponibles, asignados, valor |
| `/dispositivos/:id` | GET | Todos (lectura) | Detalle con asignación actual |
| `/dispositivos` | POST | `ADMIN_ACTIVOS_TI` | Alta individual (antes `POST /activos`) |
| `/dispositivos/lote` | POST | `ADMIN_ACTIVOS_TI` | Alta por lote de compra (antes `POST /activos/lote`) |
| `/dispositivos/importar` | POST | `ADMIN_ACTIVOS_TI` | Carga masiva de inventario NUEVO desde Excel (multipart; crea el `LoteCompra`) |
| `/dispositivos/carga-historica` | POST | `ADMIN_SISTEMA` | **Carga histórica** (multipart, async): concilia ASIGNACION<->RETORNO de los Excel viejos. Responde `EN_ESPERA`; polling en `GET /dispositivos/carga-historica/:id`. Requiere permiso `DISPOSITIVOS_CARGA_HISTORICA` (por defecto solo `ADMIN_SISTEMA`) |
| `/dispositivos/carga-historica/:id` | GET | `ADMIN_SISTEMA` | Estado de una carga histórica (`EN_ESPERA`→`EN_PROCESO`→`CARGADO`\|`ERROR`) + resumen |
| `/dispositivos/:id/reaparicion` | POST | `TECNICO`/`TECNICO_II`/`ADMIN_ACTIVOS_TI` | Reaparición de una unidad `DADO_DE_BAJA` (ver "Ciclo de Vida de Devoluciones") |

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

- Solo `DIADEMA` tiene generador implementado
- El PDF se dibuja directamente en código (pdfmake, ver `pdf/`) — no hay Excel ni LibreOffice de por medio; los `.xlsx` oficiales en `templates/diademas/` se conservan solo como referencia de diseño, ya no los lee el código
- Generación **asíncrona** igual (`POST /actas-generador/generar` responde de inmediato, PDF en background), pero ahora toma milisegundos en vez de ~20s — el servidor ya no necesita LibreOffice instalado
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
| `src/common/transforms/strict-boolean.transform.ts` | `@StrictBoolean()`: evita que `"false"` se convierta en `true` |
| `src/common/filters/all-exceptions.filter.ts` | Fuerza mensaje genérico en cualquier 5xx (no fuga rutas ni SQL) |
| `src/common/utils/sanea-mensaje-error.util.ts` | Redacta lo que se persiste en `ActaDocumento.mensajeError` |
| `src/common/utils/ruta-excel.util.ts` | Confina las rutas de Excel a `IMPORTES_XLSX_PATH` |
| `src/common/utils/validar-imagen-firma.util.ts` | Cotas anti decompression-bomb sobre las firmas PNG |
| `src/modules/health/` | Sonda pública `GET /api/v1/health` |
| `src/modules/actas-generador/` | Strategy pattern para PDFs |
| `src/modules/licencias/` | 3 servicios (CRUD/consumo/costos) + `LicenciasVencimientosTask` (cron) |
| `src/common/constants/categorias-activo.constant.ts` | `CATEGORIA_DIADEMA_ID`, compartida entre `activos` y `diademas` |
| `src/modules/asignaciones/asignaciones.service.ts` | `devolver()` = máquina de estados del ciclo de vida de devoluciones |
| `src/modules/diademas/diademas.service.ts` | `reaparicion()` = replaqueteo de unidades dadas de baja |
| `src/modules/diademas/carga-historica/carga-historica-diademas.service.ts` | Motor de la carga histórica (inyectable): concilia y persiste. Reutiliza `scripts/lib/conciliacion-diademas/*` |
| `src/modules/diademas/carga-historica/carga-historica.service.ts` | Orquestación async + estado persistido (`EN_ESPERA`→`EN_PROCESO`→`CARGADO`/`ERROR`) + polling |
| `scripts/import-historico-diademas.ts` | Wrapper CLI delgado sobre `CargaHistoricaDiademasService` (dry-run + carga real) |
| `API_FRONTEND.md` | Documentación completa de la API (1600+ líneas) |

## Estado Actual

- **Rama:** `security/hardening-2026-11` (endurecimiento de seguridad sobre `feat/identificacion-y-replaqueteo`)
- **Migraciones:** `20261021120000_lote_carga_proveedor_y_cargas_historicas` (da a `LoteCarga` un
  `idProveedor` FK a `proveedores`; crea el enum `EstadoCargaHistorica` + la tabla
  `cargas_historicas` FK a `usuarios_sistema`) **ya aplicada en producción** (42 migraciones, sin
  drift) en el momento de escribirse esto. Hay 45 migraciones en el repo; las posteriores a esa
  (`solicitud_replaqueteo`, `casos_unidad_ajena`, `identificaciones_pendientes`) no consta que estén
  aplicadas en producción: confírmalo con `prisma migrate status` antes de desplegar.
- **Compilación:** verificar con `pnpm run build` antes de dar por bueno cualquier cambio —
  este archivo no debe volver a afirmar un resultado que no se corrió en el momento de editarlo
- **Tests:** `pnpm test` (Jest 30). Cifras exactas: córrelo, este archivo no las congela
- **Docker:** `docker build` + arranque real verificados. Ojo: el runtime **no** lleva ningún
  package manager, porque `pnpm exec` en el CMD lanzaba un `pnpm install` completo; el CLI de
  Prisma se invoca con `node node_modules/prisma/build/index.js`. `openssl` se instala en build
  **antes** de `prisma generate`, si no el Query Engine se genera para la libssl equivocada.
- **Documentación:** API_FRONTEND.md actualizada con todos los endpoints de licencias y del
  ciclo de vida de devoluciones; separación `/activos` (genérico, hoy vacío) vs `/dispositivos`
- **Carga histórica (endpoint async):** desplegada y probada end-to-end en producción. Los CSV de
  auditoría se escriben en `<ACTAS_STORAGE_PATH>/reportes/diademas` (NO en `cwd`: el contenedor
  corre como `aqi` (uid 1001) y `/app` no es escribible) y un fallo al escribir el reporte **no**
  aborta la carga. El permiso `DISPOSITIVOS_CARGA_HISTORICA` es por defecto solo de `ADMIN_SISTEMA`
  (lanzar y consultar progreso), y en producción ya se le retiró a `ADMIN_ACTIVOS_TI` (la siembra
  de permisos solo corre con `rol_permisos` vacía; en una BD con permisos ya poblados hay que
  ajustarlo con `PUT /permisos/roles/:nombre`).
  OJO despliegue: el bind mount `ACTAS_STORAGE_HOST_PATH` (por defecto `/storage`) debe pertenecer
  al uid 1001 en el host (`chown -R 1001:1001 /storage`), si no `StorageService.onModuleInit`
  falla con EACCES y el contenedor entra en bucle de reinicio.

## Qué Falta (pendiente para siguientes iteraciones)

- Agregar categorías de activos: PC, Pantallas, etc. — cuando se agreguen, `/activos` empieza
  a devolver datos reales (hoy está vacío porque Diademas es la única categoría y quedó excluida)
- **Frontend:** `DevolucionDto` cambió de forma (ya no es solo `observacionesDevolucion`) y hay
  4 endpoints nuevos (`aprobar-nivel1`/`rechazar-nivel1`/`pendientes-nivel1`/`reaparicion`) —
  cambio de contrato que el frontend tiene que adoptar, ver API_FRONTEND.md sección 12/13/20
- Si algo del frontend todavía llama `/activos/disponibles`, `/activos/estadisticas`,
  `/activos/:id` o `POST /activos*` para diademas, hay que migrarlo a los equivalentes en
  `/dispositivos` — es un cambio de contrato, no solo de datos (ver API_FRONTEND.md sección 11/20)
- Crear generadores de actas para nuevos tipos de activo
- Migrar datos de licencias existentes si los hay
- Endpoints de reportes/exportación
- Deprecar del todo `Licencia.campanaResponsable` (string) una vez el frontend consuma
  `idCampanaResponsable`/`campanaResponsableRel` — hoy coexisten por compatibilidad
- No hay endpoint para crear/editar `Campana` directamente: el catálogo se puebla por
  backfill histórico y find-or-create al crear/actualizar una licencia con `campanaResponsable`
- Rechazar una Solicitud `BAJA`/`DESCUENTO`/`REVISION` (en cualquier nivel) deja el activo
  `EN_REVISION` sin más automatismo — alguien debe decidir manualmente el siguiente paso
  (p. ej. abrir una `BAJA` aparte) con los flujos ya existentes

## Carga masiva de asignaciones temporales
Módulo `asignaciones-temporales` (`/asignaciones-temporales/carga-masiva`): valida un Excel (Documento, Nombre, Placa activo) y, en UNA transacción, crea `CargaTemporal` (código `TMP-AAAA-NNNN`, consecutivo con `pg_advisory_xact_lock`), las `Asignacion` TEMPORAL (`idCargaTemporal`), el cambio de estado de las diademas (filas bloqueadas con `FOR UPDATE` y revalidadas), `Acta` e historial en lote. Después genera, con el mismo `ActasGeneradorService.generarActa`, UN acta IT-F-44 por asesor (firma digital de cada asesor + una firma de TI). Campaña = `Area`; el formador se identifica por cédula/nombre (no es `UsuarioSistema`, `Asignacion.idFormador` queda null). Idempotencia: `@@unique([hashArchivo, idArea])`. `TipoOperacionActa.CARGA_TEMPORAL` quedó en el enum sin uso (Postgres no permite quitar valores fácilmente).
