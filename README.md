# AQI AssesFlow - Backend (Etapa 1: Gestión de diademas)

Backend en NestJS + TypeScript + Prisma para la gestión de activos empresariales.

## Requisitos
- Node.js 20+
- PostgreSQL 14+

## Puesta en marcha

```bash
pnpm install

cp .env.example .env
# edita .env: DATABASE_URL, JWT_ACCESS_SECRET, JWT_REFRESH_SECRET (mínimo 32 caracteres),
# CORS_ORIGIN y credenciales de correo (MAIL_*)

pnpm prisma generate
pnpm prisma migrate dev --name init

# crea roles, estados y un usuario admin inicial
pnpm prisma db seed

pnpm run start:dev
```

La API queda disponible en `http://localhost:3000/api/v1`.

## Flujo recomendado para poblar la Etapa 1

1. **Login** con el usuario admin creado por el seed (`admin@tuempresa.com`).
2. Crear las **áreas**, **proveedores** y la **categoría** "Diademas" (`POST /categorias-activo`).
3. Sincronizar **empleados** desde el Excel/cubo de RRHH (`ExcelEmpleadosService.sincronizarDesdeArchivo`,
   expuesto como tarea programada o endpoint según decidas).
4. Ejecutar la **carga histórica** de diademas: `POST /activos/carga-historica` con la ruta del Excel
   (hojas "Asignaciones" y "Devoluciones") y el id de la categoría "Diademas".
5. A partir de ahí, el flujo diario:
   - Ingreso por lote: `POST /activos/lote`
   - Asignar: `POST /asignaciones`
   - Devolver: `PATCH /asignaciones/:id/devolucion`
   - Solicitar baja/descuento: `POST /solicitudes`
   - Aprobar/rechazar: `PATCH /solicitudes/:id/aprobar` o `/rechazar`

## Seguridad implementada

- JWT (access 15min / refresh 7 días), refresh token hasheado en BD.
- Bloqueo de cuenta tras 5 intentos fallidos (15 min).
- Guards globales: `JwtAuthGuard` + `RolesGuard` (todo protegido por defecto, `@Public()` para excepciones).
- Rate limiting global (100 req/min) + throttle específico en login (5/min).
- Helmet, compression, CORS restringido por `CORS_ORIGIN`.
- Validación estricta de DTOs (`whitelist`, `forbidNonWhitelisted`, `transform`).
- Validación de variables de entorno al arrancar (`src/config/env.validation.ts`).
- Filtro global de excepciones: nunca expone stack traces ni detalles de Prisma al cliente.
- Contraseñas y refresh tokens con bcrypt (12 rondas).

## Estructura

Ver `src/modules/*` — un módulo por dominio, alineado 1:1 con las tablas del diagrama.
`src/shared/*` contiene servicios transversales (correo). `src/common/*` contiene guards,
decoradores y filtros reutilizables en toda la app.

## Pendiente para producción

- Reemplazar `CORREO_ADMIN_ACTIVOS_TI` hardcodeado en `solicitudes.service.ts` por una
  consulta real (ej: primer usuario con rol `ADMIN_ACTIVOS_TI`).
- Endpoint/cron para disparar `ExcelEmpleadosService.sincronizarDesdeArchivo` periódicamente.
- Subida de archivos (multer) para los Excel de carga histórica, con validación de tipo/tamaño.
- Tests unitarios y e2e (estructura de `test/` lista para Jest).
- Generación real de PDF para las actas (`actas.contenidoActa` guarda hoy solo una referencia).
