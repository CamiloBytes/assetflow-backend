# Guía de consumo de la API — AQI AssesFlow (para el frontend)

> **Traslados e inventario por sede:** consultar [la guía actualizada](docs/frontend-traslados-sedes.md) para el acceso automático por sede, las reservas de traslado y la verificación de salida/recepción.

Esta guía documenta **todos** los endpoints disponibles hoy en el backend, cómo autenticarse,
qué rol necesita cada uno y ejemplos reales de request/response. Está pensada para que el equipo
de frontend pueda integrar sin tener que leer el código del backend.

> Para poner el backend a correr localmente, ver `README.md`. Para desplegarlo en un servidor,
> ver `DEPLOYMENT.md`. Este documento es solo sobre **cómo consumir la API ya corriendo**.

---

## 1. Fundamentos

- **Base URL:** `http://<host>:<puerto>/api/v1` (en desarrollo local: `http://localhost:3001/api/v1`).
- **Content-Type:** `application/json` en todos los endpoints **excepto** la descarga de actas
  (`GET /actas-generador/:id/archivo`), que devuelve el binario del PDF.
- **Autenticación:** cookie de sesión `HttpOnly` en **todas** las rutas excepto `POST /auth/login`
  y `POST /auth/refresh` (las dos únicas rutas públicas). Ver sección 2 para el detalle completo —
  el frontend nunca maneja el JWT directamente, solo manda `credentials: 'include'`.
- **Formato de fechas:** ISO 8601 (`"2026-09-17"` o `"2026-09-17T00:00:00.000Z"`) tanto para
  enviar como para recibir.
- **Booleanos y números:** manda booleanos JSON reales (`true`/`false`) y números JSON reales
  (`0`/`1`). El backend acepta además `"true"`, `"false"`, `1` y `0` en los campos booleanos por
  compatibilidad con formularios, pero rechaza cualquier otra cosa con `400`; en los numéricos no
  hay conversión de strings. No construyas estos valores concatenando texto: un `"false"` que llega
  como string se interpretaba como `true`. Ver el detalle en la sección de devoluciones.

### 1.1. Desarrollo con proxy cuando el backend no está publicado

Cuando el backend corre en otro equipo de la red y el frontend sí tiene una URL pública, el
navegador debe llamar al frontend y no a la IP o puerto interno del backend:

```text
navegador -> https://app.tu-dominio.com/api/v1/* -> backend interno
```

En Next.js, configura el proxy en `next.config.js`:

```js
/** @type {import('next').NextConfig} */
const nextConfig = {
  async rewrites() {
    return [
      {
        source: '/api/v1/:path*',
        destination: `${process.env.BACKEND_INTERNAL_URL}/api/v1/:path*`,
      },
    ];
  },
};

module.exports = nextConfig;
```

La variable `BACKEND_INTERNAL_URL` debe existir únicamente en el entorno del servidor del
frontend; no debe tener el prefijo `NEXT_PUBLIC_`:

```env
BACKEND_INTERNAL_URL=http://<host-interno-backend>:4000
```

El frontend debe consumir siempre rutas relativas:

```ts
fetch('/api/v1/auth/config', { credentials: 'include' });
fetch('/api/v1/auth/login', {
  method: 'POST',
  credentials: 'include',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email, password }),
});
```

No uses `http://<host-interno-backend>:4000` ni `http://localhost:4000` en el código que ejecuta el
navegador. El proxy debe reenviar método, cuerpo, cookies y respuestas sin modificar la ruta.

### 1.2. Proxy y SAML corporativo

La URL que registraste en Microsoft Entra ID es correcta como callback público:

```text
https://app.tu-dominio.com/api/v1/auth/saml/callback
```

Debe coincidir exactamente con `SAML_CALLBACK_URL` en el `.env` del backend:

```env
SAML_CALLBACK_URL=https://app.tu-dominio.com/api/v1/auth/saml/callback
SAML_FRONTEND_URL=https://app.tu-dominio.com
```

El proxy debe reenviar estas rutas al backend interno y conservar el método HTTP:

```text
GET  /api/v1/auth/saml/login    -> GET  http://<host-interno-backend>:4000/api/v1/auth/saml/login
POST /api/v1/auth/saml/callback -> POST http://<host-interno-backend>:4000/api/v1/auth/saml/callback
GET  /api/v1/auth/saml/metadata -> GET  http://<host-interno-backend>:4000/api/v1/auth/saml/metadata
```

El frontend inicia SAML navegando a `/api/v1/auth/saml/login`; no debe usar `fetch`. Microsoft
publica el formulario de respuesta mediante `POST` al callback público, el proxy lo entrega al
backend, y el backend crea las cookies `HttpOnly` antes de redirigir a
`https://app.tu-dominio.com/dashboard`.

El proveedor de identidad y el backend deben usar la misma URL pública. No configures
`SAML_CALLBACK_URL=https://localhost:3000/...` si Microsoft no puede acceder a ese equipo.

### 1.3. Socket.IO y WebSocket

El rewrite REST anterior no siempre transporta correctamente WebSocket/Socket.IO. Para que las
notificaciones en tiempo real funcionen, el proxy público debe soportar `Upgrade` y `Connection`
para el namespace `/notificaciones`. Si no se habilita WebSocket, REST y SAML pueden funcionar,
pero el frontend no recibirá eventos en tiempo real; deberá consultar periódicamente
`GET /api/v1/notificaciones`.

### 1.4. Errores

Todos los errores (sin excepción) tienen esta forma, y **nunca** incluyen stack traces ni detalle
interno de SQL/Prisma:

```json
{
  "statusCode": 400,
  "path": "/api/v1/activos",
  "timestamp": "2026-09-17T18:09:19.223Z",
  "message": "Descripción legible del error (o un arreglo de strings si son varios errores de validación)"
}
```

Códigos que vas a ver: `400` (validación / regla de negocio), `401` (no autenticado / token
inválido o expirado), `403` (autenticado pero sin el rol requerido), `404` (no existe), `409`
(conflicto, ej. duplicado), `500` (error interno).

**`500` y cualquier otro `5xx` siempre traen `"Error interno del servidor"` en `message`.** El
backend sustituye el texto por completo en los 5xx (no solo cuando la excepción no viene
controlada, sino también cuando alguien la envuelve en una `HttpException` con el mensaje del
error original). Consecuencia práctica: **el frontend nunca puede parsear el detalle de un 5xx**,
aunque en desarrollo te sirva para diagnosing: el texto real queda solo en el log del servidor.
Para esos casos, muéstrale al usuario el mensaje genérico y registra el `path` + `timestamp` de la
respuesta para poder cruzarlo con los logs.

Los `4xx` sí traen el mensaje real y accionable (`"numeroActivo ya existe"`, `"Credenciales
inválidas"`, la lista de errores de validación). La única excepción sigue siendo la de abajo.

**Excepción puntual:** un puñado de endpoints agregan campos extra además de `message` cuando el
error trae detalle estructurado (hoy: la carga masiva de Excel — sección 20.10 — con un array
`errores: [{ fila, columna, mensaje }]`, y la devolución con cuestionario — sección 12 — con
`faltantes: string[]` y `noAplican: string[]`). Esos campos viajan **junto** a los cuatro de siempre, nunca
en su lugar. Si un endpoint documenta un campo así, es real y llega en la respuesta; si no lo
documenta, asume que solo tienes `statusCode/path/timestamp/message`. Esta excepción **no aplica a
los 5xx**, que siempre se reducen a los cuatro campos de siempre.

### 1.2. Filtros por query string

Los endpoints de listado que soportan filtros los reciben como **query params opcionales**; se
pueden combinar libremente y ninguno es obligatorio (omitir todos = traer todo).

### 1.3. Paginación (todo listado de más de 10 elementos)

Los listados paginan de **10 en 10** por defecto (en estadísticas, de **5 en 5**); máximo 100 por página (50 en estadísticas).

**Estándar (`pagina`, `limite`)** — es el que usan todos los listados nuevos:

```
GET /empleados?pagina=2&limite=10
→ { "items": [...], "total": 73, "pagina": 2, "limite": 10, "totalPaginas": 8 }
```

`pagina` desde 1; una página fuera de rango devuelve `items: []` con el `total` correcto. **Ya no devuelven un arreglo plano.**

| Endpoint | Modo | Notas |
|---|---|---|
| `GET /empleados`, `/empleados/inactivos-con-activos`, `/empleados/temporales-pendientes` | Siempre paginado | |
| `GET /empleados/casos-descuento` | Paginado | La lista `casosParaRevision` viene paginada y su meta en `paginacion.casosParaRevision` |
| `GET /usuarios`, `/lotes-compras`, `/actas`, `/notificaciones` | Siempre paginado | `/notificaciones` antes devolvía las últimas 50 |
| `GET /solicitudes/pendientes`, `/solicitudes/pendientes-nivel1` | Siempre paginado | |
| `GET /asignaciones/pendientes-aprobacion` | Siempre paginado | |
| `GET /actas-generador`, `/actas-generador/colaborador/:documento` | Siempre paginado | Antes `actas`/50 por defecto; ahora `items`/10 |
| `GET /sedes/:id/checklists` | Siempre paginado | Filtro `estado` se mantiene |
| `GET /licencias/proximas-vencer`, `/licencias/campanas`, `/licencias/areas` | Siempre paginado | |
| `GET /licencias/costos` | Listas `porCampana`, `porArea`, `porProducto`, `porProveedor` de 5 en 5 | Meta en `paginacion.<lista>`; `porPeriodo` (serie) no se pagina |
| **Catálogos para selects**: `/areas`, `/categorias-activo`, `/estados`, `/roles`, `/proveedores`, `/proveedores/admin/todos`, `/tipos-activo`, `/sedes`, `/usuarios/formadores`, `/asignaciones/empleado/:id/activas` | **Opcional** | Sin `pagina`/`limite` devuelven el arreglo completo de siempre (para llenar un `<select>`); con ellos devuelven el envelope. Para tablas administrativas, pide siempre `pagina` |
| `GET /historial-activos/activo/:id` | Opcional (`pagina`, `limite`) | La línea de tiempo se pide completa; para tablas usa paginación |

**Estadísticas (5 en 5)**: `GET /estadisticas/*` aceptan `pagina` y `limite`. Cada lista tabular **sigue siendo un arreglo**
(con los elementos de la página) y su meta va en el objeto `paginacion`, así que el resto de campos no cambia:

```json
{ "total": 3627, "porTipoActivo": [ /* 5 filas */ ], "porCategoria": [ /* 5 filas */ ],
  "paginacion": { "porTipoActivo": { "total": 12, "pagina": 1, "limite": 5, "totalPaginas": 3 },
                  "porCategoria":  { "total": 1,  "pagina": 1, "limite": 5, "totalPaginas": 1 } } }
```

Listas paginadas por endpoint: `inventario` (`porTipoActivo`, `porCategoria`), `solicitudes` (`detallePendientes`), `asignaciones` (`porArea`),
`garantias` (`porTipoActivo`, `proximasAVencer`), `empleados-inactivos` (`porArea`, `casosCriticos`; antes solo el top 10, ahora todos paginados),
`actas` (`porSede`), `activos/:categoria/retirados-por-campana` (`campanas`). Se mantienen completas las series para gráficos
(`tendenciaMensual`, `porMes`), los mapas por clave (`porEstado`, `porTipo`) y el `dashboard`. `pagina` y `limite` aplican a **todas** las listas
del mismo endpoint a la vez.

**Listados que ya paginaban con `page`/`limit`** (se mantienen sus nombres y su objeto `pagination: { page, limit, total, totalPages }`;
solo cambió el tamaño por defecto de 20 a **10**): `GET /dispositivos`, `/dispositivos/disponibles`, `/activos`, `/activos/disponibles`, `/licencias`,
`/licencias/:id/consumo`, `/asignaciones-temporales/carga-masiva`; `GET /empleados/buscar` ya usaba 10.

---

### Límites de subida y de frecuencia

- Los Excel se validan por contenido, no por nombre ni `Content-Type`: si el archivo no es un zip `.xlsx` real, o su contenido descomprimido supera ~100 MB, responde `400`. Cada subida admite **un solo archivo** (campo `archivo`) y hasta 20 campos de formulario.
- Límite global: 100 peticiones por minuto por IP (`429` si se excede). Más estrictos por IP: `POST /dispositivos/carga-historica` y `POST /activos/carga-historica` 3/min; `POST /dispositivos/importar` y `POST /asignaciones-temporales/validar` 10/min; `POST /actas-generador/generar` 20/min. Ante un `429`, espera un minuto antes de reintentar.
- `POST /actas-generador/generar`: los textos libres tienen tope (200 caracteres; `observaciones`, 2000) y responden `400` si lo superan.

## 2. Autenticación

**La sesión viaja en cookies `HttpOnly`, no en el body.** El frontend nunca lee ni guarda el JWT:
todas las llamadas de auth (y de cualquier endpoint protegido) deben ir con
`credentials: 'include'` (fetch) o `withCredentials: true` (axios) para que el navegador adjunte
las cookies automáticamente.

### SAML (SSO corporativo) — opcional

El backend admite cuenta local **y** SAML a la vez. `GET /auth/config` (público) devuelve `{ local, saml }` para
mostrar u ocultar los botones del login. Flujo SAML: el frontend navega (no `fetch`) a `GET /api/v1/auth/saml/login`;
el IdP vuelve a `POST /auth/saml/callback`, el backend pone las **mismas cookies de sesión** y redirige a
`<SAML_FRONTEND_URL>/dashboard` (o a `/login?error=saml` si falló). El usuario debe existir con el mismo correo (se vincula
en el primer ingreso) salvo que se active `SAML_AUTO_PROVISION=true`, que lo crea al primer ingreso con el correo y nombre que trae el IdP y el rol de `SAML_DEFAULT_ROLE` (por defecto `INVITADO`; un `ADMIN_SISTEMA` lo sube después con `PATCH /usuarios/:id`). Las cuentas solo-SAML no
tienen contraseña y no pueden usar `POST /auth/login`. Metadata del SP: `GET /auth/saml/metadata`. Variables en `.env.example`.

### `POST /auth/login` — público

```json
// Request
{ "email": "admin@tuempresa.com", "password": "ClaveSegura123!" }
```
```json
// Response 200 (el JWT NO va en el body — solo la identidad del usuario)
{ "user": { "id": 1, "email": "admin@tuempresa.com", "rol": "ADMIN_SISTEMA" } }
```
El backend pone dos cookies en la respuesta:

| Cookie | Vida | `Path` | Uso |
|---|---|---|---|
| `aqi_access_token` | `JWT_REFRESH_EXPIRES_IN` (10 min; el JWT interno vence en `JWT_ACCESS_EXPIRES_IN`, 1 min) | `/` | Se envía en cada request a la API |
| `aqi_refresh_token` | `JWT_REFRESH_EXPIRES_IN` (10 min) | `/api/v1/auth` | Solo viaja hacia `/auth/*` |

**Cierre por inactividad (ventana deslizante).** El JWT de access es corto (`1m`) y el refresh es la
ventana de inactividad (`10m`). La cookie de access dura lo mismo que el refresh para que el
navegador la siga enviando con el JWT vencido y el frontend lo renueve con `POST /auth/refresh`;
cada refresh reemplaza ambas cookies y reinicia los 10 minutos. Si pasan 10 minutos sin ninguna
renovación, las cookies vencen y la sesión termina. Con `JWT_ACCESS_EXPIRES_IN=1m` el cierre
real queda entre 9 y 10 minutos desde la última actividad (el frontend lo ajusta a 10 exactos con
su propio temporizador). Regla de configuración: el access debe ser mucho menor que el refresh.

Ambas son `HttpOnly` (inaccesibles desde JS) y `SameSite=Lax`. Son `Secure` en producción por
defecto; `COOKIE_SECURE=false` permite una instalación HTTP interna, pero no debe usarse fuera de
una red confiable porque las credenciales pueden viajar sin cifrado. La configuración recomendada
es `COOKIE_SECURE=true` detrás de HTTPS.

- Límite: **5 intentos por minuto por IP** (`429` si se excede).
- Tras 5 intentos fallidos seguidos con la misma cuenta, esa cuenta queda bloqueada 15 minutos.
  Durante el bloqueo el login responde `401 "Credenciales inválidas"`, **igual que con una
  contraseña errónea y aunque la contraseña sea la correcta**: el backend ya no dice que la cuenta
  está bloqueada (eso confirmaría que el correo existe). El frontend debe mostrar un texto que
  cubra ambos casos, p. ej. "Credenciales inválidas o cuenta bloqueada temporalmente; si el
  problema continúa, espera 15 minutos o contacta a TI".
- El mensaje de error es genérico ("Credenciales inválidas") tanto si el email no existe como si
  la contraseña es incorrecta o la cuenta está bloqueada — el frontend no puede (ni debe intentar)
  distinguir cuál fue.

### `POST /auth/refresh` — público

Sin body: el backend lee `aqi_refresh_token` de su propia cookie. Responde `{ "user": {...} }`
igual que login, y reemplaza ambas cookies (rotación). `401` si no hay cookie de refresh o es
inválida/expirada — en ese caso, a `/login`.

Estrategia recomendada: interceptor HTTP que, ante un `401`, llama a `/auth/refresh` una vez
(con `credentials: 'include'`) y reintenta la request original; si el refresh también falla,
redirigir a `/login?motivo=sesion-expirada`. Para que el cierre sea por inactividad **del usuario**
(y no por peticiones automáticas como notificaciones o refetch, que mantendrían viva la sesión
para siempre), el frontend cuenta la actividad real (ratón/teclado/scroll/touch), llama a
`GET /auth/me` (renovando si hace falta) como máximo una vez por minuto mientras hay actividad, y
a los 10 minutos sin actividad hace `POST /auth/logout` y va a `/login?motivo=inactividad`.

### `POST /auth/logout` — requiere sesión

Sin body. Invalida el `refreshToken` en el servidor y limpia (`clearCookie`) ambas cookies.
Responde `{ "success": true }`.

### `GET /auth/me` — requiere sesión

Sin params. Responde `{ "user": { "id", "email", "rol" } }` según la cookie actual, o `401` si no
hay sesión válida. Es la forma correcta de saber "quién está logueado" al cargar la app — nunca
decodificar el JWT en el cliente (ni se puede: la cookie es `HttpOnly`).

### Roles del sistema

| Rol | Uso típico |
|---|---|
| `ADMIN_SISTEMA` | Gestión de usuarios del sistema, roles, sincronización de empleados desde la base de datos de empleados |
| `ADMIN_ACTIVOS_TI` | Operación diaria: inventario, asignaciones, aprobación de solicitudes (nivel final), actas |
| `TECNICO` | Crear solicitudes de baja/descuento, asignar/devolver activos, generar actas |
| `TECNICO_II` | Igual que `TECNICO` + aprobación de **primer nivel** de Solicitudes generadas automáticamente por una devolución irregular (ver sección 13) |
| `INVITADO` | Solo lectura/consulta — sin acceso a ningún endpoint de creación, edición ni generación de actas |

El rol del usuario viaja dentro del JWT, pero el frontend nunca lo decodifica directamente (la
cookie es `HttpOnly`): usa `GET /auth/me` para saber el rol y adaptar la UI (mostrar/ocultar
acciones). La autorización real siempre la aplica el backend — nunca confiar solo en el frontend
para eso.

---

## 3. Usuarios del sistema — `ADMIN_SISTEMA`

| Método | Ruta | Body | Notas |
|---|---|---|---|
| GET | `/usuarios` | — | Lista todos (incluye `documento`) |
| POST | `/usuarios` | `{ email, nombre?, documento (≥5), password (≥8), idRol }` | Crea un usuario del sistema |
| PATCH | `/usuarios/:id` | `{ nombre?, email?, documento?, idRol? }` | Actualiza datos básicos y rol |
| PATCH | `/usuarios/:id/desactivar` | — | Desactiva el usuario (no puede loguear) |
| PATCH | `/usuarios/:id/activar` | — | Reactiva un usuario desactivado |

Todo el controller exige `ADMIN_SISTEMA`. `idRol` en el `PATCH` cambia el rol (`404` si el rol no existe) y
sirve también para cuentas SAML; aplica en el siguiente refresh o inicio de sesión del usuario.

**`documento` (cédula) es obligatorio al crear un usuario nuevo** — agregar este campo al formulario
de "crear usuario". Es el documento real que luego aparece en las actas (entrega/devolución)
cuando ese usuario firma como técnico; antes de este campo, el acta repetía el correo donde debía
ir la cédula. `409 Conflict` si ya existe un usuario con ese documento (mismo criterio que el
correo duplicado). Los usuarios creados antes de este campo quedan con `documento: null` hasta que
alguien se los complete con `PATCH /usuarios/:id`.

### Perfil propio — `/profile` (cualquier usuario autenticado)

Siempre opera sobre el usuario de la sesión; nunca se envía un id.

| Método | Ruta | Body | Notas |
|---|---|---|---|
| GET | `/profile` | — | `{ id, email, nombre, documento, telefono, rol, tieneFirma }` |
| PATCH | `/profile` | `{ documento?, telefono? }` | Ver reglas abajo |
| PUT / GET / DELETE | `/profile/firma` | `{ firma }` (dataURL PNG/JPEG) | Solo `ADMIN_SISTEMA`, `ADMIN_ACTIVOS_TI`, `TECNICO`, `TECNICO_II` con `PERFIL_FIRMA` |
| PUT | `/profile/firma/archivo` | `multipart/form-data`, campo `archivo` (imagen PNG/JPEG) | Misma restricción. Alternativa a subir un dataURL: ver «Firma como archivo» abajo |

**Firma como archivo (`PUT /profile/firma/archivo`)** — para que el usuario suba una imagen de su firma en lugar
de dibujarla. Ambas vías (dibujar y subir) dejan la misma firma en el perfil y responden
`{ success: true, tieneFirma: true }`.
- Enviar `multipart/form-data` con un único campo `archivo`. No fijar el header `Content-Type` a mano (el
  navegador agrega el boundary).
- Solo PNG o JPEG, máximo **3 MB**, un solo archivo. El tipo se decide por los **bytes reales** del archivo, no por
  la extensión ni por el `Content-Type` que declare el cliente: un `.svg`, `.php` o `.txt` renombrado a `.png` se
  rechaza con `400`.
- El **nombre del archivo se ignora**: el servidor genera la ruta (`firmas/usuarios/<id>.<ext>`). No existe ningún
  parámetro de nombre o ruta que enviar, así que valores como `../../x` no tienen efecto.
- Errores: `400` (campo `archivo` ausente, formato no permitido, vacío, muy pesado o contenido que no es PNG/JPEG
  válido), `401`/`403` (sesión o permiso `PERFIL_FIRMA`).
- Para la firma de **quien recibe** en un acta no hay endpoint de archivo: si el usuario sube una imagen, el
  frontend la convierte con `FileReader.readAsDataURL` y la envía en `firmaQuienRecibe` (ver §16.2).

Reglas de `PATCH /profile`:
- **`nombre` no se puede editar** (viene del IdP o lo gestiona `ADMIN_SISTEMA`); enviarlo responde `400`
  (`property nombre should not exist`).
- **`documento` (cédula) se carga una sola vez** (≥5 caracteres). Con una cédula ya registrada, intentar
  cambiarla responde `403` (*"La cédula ya fue registrada y no se puede modificar…"*); reenviar la misma se
  ignora. `409` si la usa otro usuario. Solo `ADMIN_SISTEMA` la corrige con `PATCH /usuarios/:id`.
- **`telefono`**: entre 7 y 15 dígitos, puede iniciar con `+` (`400` si no cumple). Editable las veces que quiera.

---

## 4. Roles — `ADMIN_SISTEMA`

| Método | Ruta | Notas |
|---|---|---|
| GET | `/roles` | Lista `ADMIN_SISTEMA`, `ADMIN_ACTIVOS_TI`, `TECNICO`, `TECNICO_II`, `INVITADO` con su `id` (usar el `id` para `idRol` al crear usuarios) |

---

## 5. Áreas (campañas/departamentos de empleados)

| Método | Ruta | Rol | Body |
|---|---|---|---|
| GET | `/areas` | cualquiera autenticado | — |

> **`area` = campaña = cliente.** Desde noviembre 2026 la sincronización de empleados llena `areas` con la
> columna **`Cliente`** de la base de empleados (CLARO COLOMBIA, SANITAS, VISTRA, LIBERTY…), no con su columna `Area`
> (que ahora es el departamento: OPERACIONES, TALENTO…, y ya no se usa). Tras la primera sincronización los empleados
> pasan de `OPERACIONES` a su cliente; en los selects de campaña, estadísticas (`idArea`, `retirados-por-campana`,
> `porArea`) y carga masiva temporal verás nombres de clientes. Los ejemplos con `"area": "OPERACIONES"` de esta guía son
> anteriores al cambio. Las áreas viejas sin empleados pueden seguir apareciendo en `GET /areas` hasta que se depuren.
| POST | `/areas` | `ADMIN_SISTEMA` | `{ nombre }` |

---

## 6. Proveedores

| Método | Ruta | Rol | Body |
|---|---|---|---|
| GET | `/proveedores` | cualquiera | — (solo proveedores activos, ordenados por nombre; úsalo para selectores) |
| GET | `/proveedores/admin/todos` | `ADMIN_ACTIVOS_TI` | — (activos e inactivos, para la pantalla de administración) |
| GET | `/proveedores/:id` | `ADMIN_ACTIVOS_TI` | — |
| POST | `/proveedores` | `ADMIN_ACTIVOS_TI` | `{ nombre, nit, contacto?, telefono? }` |
| PATCH | `/proveedores/:id` | `ADMIN_ACTIVOS_TI` | `{ nombre?, nit?, contacto?, telefono? }` (no acepta `estado`) |
| PATCH | `/proveedores/:id/desactivar` | `ADMIN_ACTIVOS_TI` | — (baja lógica: `estado = false`) |
| PATCH | `/proveedores/:id/activar` | `ADMIN_ACTIVOS_TI` | — (`estado = true`) |

Notas:
- No existe `DELETE`: un proveedor solo se desactiva. Los lotes y licencias que lo referencian conservan su historial.
- Un NIT repetido (al crear o editar) responde `409` con "Ya existe un proveedor con ese NIT".
- `404` si el id no existe. Un proveedor inactivo deja de aparecer en `GET /proveedores`.
- Respuesta de cada proveedor: `{ id, nombre, nit, contacto, telefono, estado, createdAt, updatedAt }`.

---

## 6.1. Sedes y ciudades

| Método | Ruta | Rol | Descripción |
|---|---|---|---|
| GET | `/sedes` | cualquiera autenticado | Sedes activas con sus alias. Filtro opcional **`?ciudades=BOGOTA,BARRANQUILLA`** (una o varias, separadas por coma) |
| GET | `/sedes/ciudades` | cualquiera autenticado | Ciudades con sedes activas: las opciones del **checklist de ciudades** |
| GET | `/sedes/:id` | cualquiera autenticado | Detalle de una sede |
| POST | `/sedes` | `ADMIN_ACTIVOS_TI` o `ADMIN_SISTEMA` | `{ codigo, nombre, ciudad?, alias? }` |

`GET /sedes/ciudades` responde:
```json
{
  "ciudades": [
    { "ciudad": "BARRANQUILLA", "totalSedes": 2, "sedes": [ { "id": 1, "codigo": "77-1", "nombre": "Calle 77 - 1" }, { "id": 2, "codigo": "77-2", "nombre": "Calle 77 - 2" } ] },
    { "ciudad": "BOGOTA", "totalSedes": 1, "sedes": [ { "id": 3, "codigo": "TOBERIN", "nombre": "Tobérín" } ] }
  ],
  "sedesSinCiudad": 0
}
```
- Las ciudades se guardan en **MAYÚSCULAS y sin tildes** (`BOGOTA`, no `Bogotá`). Para mostrarlas,
  formatea en el front. Al filtrar, el backend normaliza lo que mandes (`Bogotá` == `BOGOTA`).
- Una ciudad existe mientras tenga al menos una sede activa; no hay tabla de ciudades.
- **Toberín está en BOGOTA** (estaba sembrada por error como CALI; corregido).

---

## 7. Categorías de activo

Hoy existen "Diademas" (Etapa 1) y "YubiKey" (la crea la migración `20261104120000_yubikey`); el modelo ya soporta agregar más para PC/Pantallas en etapas futuras. Ambas se gestionan por `/dispositivos` (sección 20), no por `/activos`.

| Método | Ruta | Rol | Body |
|---|---|---|---|
| GET | `/categorias-activo` | cualquiera | — |
| POST | `/categorias-activo` | `ADMIN_SISTEMA` o `ADMIN_ACTIVOS_TI` | `{ nombreCategoria, descripcion? }` |

---

## 8. Estados de activo

Catálogo fijo, solo lectura: `DISPONIBLE`, `ASIGNADO`, `EN_GARANTIA`, `DADO_DE_BAJA`.

| Método | Ruta | Rol |
|---|---|---|
| GET | `/estados` | cualquiera |

---

## 9. Tipos de activo ("identificador padre")

Agrupa unidades físicas por marca/modelo dentro de una categoría (ej. `LOGITECH`,
`LOGITECH-H390`). **No se crea automáticamente** al dar de alta un activo — es un paso previo y
explícito.

| Método | Ruta | Rol | Notas |
|---|---|---|---|
| GET | `/tipos-activo?idCategoriaActivo=&marca=&q=` | cualquiera | `q` busca por coincidencia parcial en identificadorPadre/marca/modelo (ej. `q=LOGI` encuentra `LOGITECH`) |
| GET | `/tipos-activo/:id` | cualquiera | |
| POST | `/tipos-activo` | `ADMIN_ACTIVOS_TI` | `{ idCategoriaActivo, identificadorPadre, marca, modelo?, descripcion? }` |

```json
// POST /tipos-activo
{ "idCategoriaActivo": 1, "identificadorPadre": "LOGITECH-H390", "marca": "LOGITECH", "modelo": "H390" }
```
```json
// Response 201
{ "id": 10, "idCategoriaActivo": 1, "identificadorPadre": "LOGITECH-H390", "marca": "LOGITECH", "modelo": "H390", "descripcion": null, "createdAt": "...", "updatedAt": "..." }
```
`409` si `identificadorPadre` ya existe en esa categoría.

---

## 10. Lotes de compra

| Método | Ruta | Rol |
|---|---|---|
| GET | `/lotes-compras` | cualquiera |

**Query:** `pagina`, `limite` y `tipoDispositivo` (opcional: `DIADEMA` | `YUBIKEY`). Con `tipoDispositivo` solo
llegan los lotes de ese tipo; sin él, todos. Un valor distinto responde `400`.

Cada lote trae, además de sus campos y `proveedor`/`activos`, el campo **`tipoDispositivo`**
(`"DIADEMA"`, `"YUBIKEY"` o `null` si el lote no es de ninguno de los dos), calculado por la categoría de sus
activos. Sirve para separar los lotes en pantalla:

- Pantalla **Lotes → Diademas**: `GET /lotes-compras?tipoDispositivo=DIADEMA`.
- Pantalla **Lotes → YubiKey**: `GET /lotes-compras?tipoDispositivo=YUBIKEY`.

```json
{ "id": 1, "nombre": "LOTE-DIADEMAS-2026-001", "tipoDispositivo": "DIADEMA", "proveedor": { "...": "..." }, "activos": [ "..." ] }
```

> El tipo de un lote lo fija el tipo con el que se creó (`tipoDispositivo` en `POST /dispositivos/lote` o
> `/dispositivos/importar`). Para el **inventario** la separación ya existía: `GET /dispositivos?tipoDispositivo=...`.

(La creación de lotes de compra ocurre implícitamente al dar de alta un lote de activos, ver
sección 11 — no hay un `POST /lotes-compras` independiente.)

---

## 11. Activos (módulo genérico multi-categoría)

> ⚠️ **Cambio importante:** hasta ahora este módulo **era** el inventario de diademas — Diademas
> es la única categoría que existe, así que `/activos` devolvía exactamente lo mismo que
> `/dispositivos`. Ya no: **`/activos` excluye Diademas** (lectura y escritura) y queda reservado
> para las categorías de Etapa 2 (PC, Pantallas, etc.). Hoy, sin esas categorías todavía creadas,
> **todo este módulo devuelve vacío** (`GET /activos` → `{ items: [], ... }`, `GET /activos/disponibles` →
> `{ items: [], ... }`, `GET /activos/estadisticas` → todo en `0`) y sus `POST` rechazan
> `idCategoriaActivo: 1` con `400` ("Las diademas y YubiKey se gestionan desde /dispositivos...").
>
> **Para diademas, usa la sección 20 (`/dispositivos`)** — tiene los mismos endpoints de lectura que
> tenía aquí (`disponibles`, `estadisticas`, `:id`) más `POST /dispositivos`, `POST /dispositivos/lote` y
> `POST /dispositivos/carga-historica`, que reemplazan a los de este módulo para esa categoría.
>
> El contrato de filtros/paginación de esta sección sigue siendo válido — es lo que usará
> cualquier categoría nueva que se agregue — solo que hoy no tiene datos que mostrar.

Cada `Activo` pertenece a un `TipoActivo` (sección 9), opcionalmente a un `LoteCompra` (compra
formal a proveedor) o `LoteCarga` (carga histórica por sede/Excel), y tiene un `Estado`.

> **Todo activo pertenece a una sede** (diademas, CPU, monitores...; las licencias no). Cada sede maneja su
> propio stock. La sede se **elige de una lista** —`GET /sedes` devuelve las tres: `77-1`, `77-2` y
> `TOBERIN`— y se envía como `idSede` en toda alta (individual, lote, Excel, carga histórica). Nunca se
> escribe como texto, para que no haya variantes. Los listados y detalles devuelven `sede: { id, codigo, nombre }`
> (o `null` en los activos anteriores a esta regla que aún no se han completado).

### `GET /activos` — cualquiera autenticado

Filtros combinables (todos opcionales, en query string):

| Filtro | Ejemplo | Efecto |
|---|---|---|
| `estado` | `DISPONIBLE` | Estado exacto |
| `idCategoriaActivo` | `1` | Categoría exacta |
| `idTipoActivo` | `10` | Tipo/padre exacto por id |
| `idSede` | `1` | Solo los activos de esa sede (id de `GET /sedes`) |
| `sinSede` | `true` | Solo los activos que todavía no tienen sede (para completarlos con `PATCH /activos/:id`) |
| `identificadorPadre` | `LOGITECH-H390` | Tipo/padre exacto por nombre |
| `marca` | `LOGI` | Coincidencia parcial en la marca del tipo |
| `modelo` | `H390` | Coincidencia parcial en el modelo del tipo |
| `idLoteCompra` / `idLoteCarga` | `1` | Filtra por lote |
| `q` | `LOGI` o `1528-38059` | Búsqueda libre: numeroActivo, serial, identificadorPadre, marca o modelo — **un solo parámetro** cubre "buscar toda una marca" y "buscar una unidad puntual" |

```
GET /activos?q=DELL
GET /activos?idLoteCarga=1&marca=DELL
GET /activos?identificadorPadre=DELL-OPTIPLEX&estado=DISPONIBLE
```

También acepta `page` (1 por defecto) y `limit` (10 por defecto, máx. 100). Responde `{ items: [...], pagination: { page, limit, total, totalPages } }` (antes devolvía un arreglo plano).

```json
// Response 200 — ejemplo ilustrativo: hoy no hay categorías distintas a Diademas, así que "items" viene vacío
{ "items": [
  {
    "id": 1,
    "numeroActivo": "PC-000001",
    "idCategoriaActivo": 2,
    "idLoteCompra": null,
    "idLoteCarga": 1,
    "idSede": 1,
    "sede": { "id": 1, "codigo": "77-1", "nombre": "Calle 77 - 1" },
    "idTipoActivo": 20,
    "serial": null,
    "fechaIngreso": "2026-09-14T00:00:00.000Z",
    "valorActivo": "1500000",
    "valorDescuento": null,
    "idEstado": 2,
    "especificacionesTecnicas": null,
    "estado": { "id": 2, "nombreEstado": "ASIGNADO" },
    "categoria": { "id": 2, "nombreCategoria": "PC" },
    "tipoActivo": { "id": 20, "identificadorPadre": "DELL-OPTIPLEX", "marca": "DELL", "modelo": "OptiPlex 3000" },
    "loteCompra": null,
    "loteCarga": { "id": 1, "numero": 1, "sede": "772" },
    "marca": "DELL",
    "modelo": "OptiPlex 3000",
    "identificadorPadre": "DELL-OPTIPLEX",
    "responsable": "No identificado",
    "puesto": "No identificado"
  }
], "pagination": { "page": 1, "limit": 10, "total": 1, "totalPages": 1 } }
```
`marca`/`modelo`/`identificadorPadre` vienen "aplanados" en la raíz del objeto (además del
`tipoActivo` completo) para no obligar al frontend a navegar la relación en los casos simples.

`responsable`/`puesto` se calculan según el tipo de activo. Diademas (que ya no vive aquí, ver
aviso arriba) tenía una regla propia; cualquier categoría nueva de Etapa 2 cae en el default
`"No identificado"` hasta que se defina su propia regla de negocio.

### `GET /activos/estadisticas` — cualquiera autenticado

Mismos filtros que `GET /activos`, más `agruparPor` (`estado` por defecto, o `tipoActivo`).

**Cuando `agruparPor=estado` (default):** retorna el formato del dashboard con ratios calculados
por el backend. **No calculates los ratios en el frontend** — el backend es la fuente de verdad.

```
GET /activos/estadisticas
```
```json
// Hoy (sin categorías más allá de Diademas, que ya no cuenta aquí) esto es lo real: todo en 0.
{
  "total": 0,
  "assigned": 0,
  "available": 0,
  "assignedRatio": 0,
  "availableRatio": 0,
  "rma": 0,
  "totalInventoryValue": null,
  "inventoryValueAvailable": false
}
```

| Campo | Tipo | Descripción |
|---|---|---|
| `total` | number | Total de activos que coinciden con los filtros |
| `assigned` | number | Activos con estado `ASIGNADO` |
| `available` | number | Activos con estado `DISPONIBLE` |
| `assignedRatio` | number | `(assigned / total) * 100` — un decimal |
| `availableRatio` | number | `(available / total) * 100` — un decimal |
| `rma` | number | Activos con estado `EN_GARANTIA` |
| `totalInventoryValue` | null | Por ahora `null` — no hay datos de valor disponibles |
| `inventoryValueAvailable` | boolean | Siempre `false` hoy |

> **Nota:** el campo `porEstado` ya no se retorna en el formato default. Si necesitas el
> desglose por nombre de estado, usa `agruparPor=tipoActivo` (ver más abajo).

**Con filtros:**
```
GET /activos/estadisticas?estado=DISPONIBLE&idCategoriaActivo=2
GET /activos/estadisticas?q=DELL
```
`idCategoriaActivo=1` (Diademas) responde `400` — usa `GET /dispositivos/estadisticas`.

**Cuando `agruparPor=tipoActivo`:** retorna el desglose por tipo (compatibilidad con usos
avanzados de filtrado):
```
GET /activos/estadisticas?idLoteCarga=1&agruparPor=tipoActivo
```
```json
// Ejemplo ilustrativo (categoría "PC" de Etapa 2, aún no existe)
{
  "total": 1631,
  "porTipoActivo": [
    { "idTipoActivo": 20, "identificadorPadre": "DELL-OPTIPLEX", "marca": "DELL", "modelo": "OptiPlex 3000", "cantidad": 1424 },
    { "idTipoActivo": 21, "identificadorPadre": "HP-PROBOOK", "marca": "HP", "modelo": "ProBook", "cantidad": 9 }
  ]
}
```

### `GET /activos/:id` — cualquiera autenticado

Igual que un elemento de la lista, pero además incluye `asignaciones` (historial completo,
`empleado` incluido) y `historial` (bitácora de acciones sobre el activo). `404` si el activo es
una Diadema — usa `GET /dispositivos/:id`.

### `POST /activos` — `ADMIN_ACTIVOS_TI`

```json
{
  "numeroActivo": "PC-000026",
  "idCategoriaActivo": 2,
  "idTipoActivo": 20,
  "idSede": 1,
  "serial": "ABC123",
  "fechaIngreso": "2026-09-17",
  "valorActivo": 150000,
  "especificacionesTecnicas": {}
}
```
`idSede` es **obligatorio**: `400` si falta, si no existe o si la sede está desactivada. Queda en estado `DISPONIBLE`. `400` si `idTipoActivo` no existe o pertenece a otra categoría, o
si `idCategoriaActivo: 1` (Diademas — usa `POST /dispositivos`, sección 20).

### `POST /activos/lote` — `ADMIN_ACTIVOS_TI`

Da de alta un `LoteCompra` (a un proveedor) y todas sus unidades de una sola vez. Todas las
unidades comparten `idTipoActivo` (y por lo tanto marca/modelo). Igual que arriba, `400` si
`idCategoriaActivo: 1` — usa `POST /dispositivos/lote`. `idSede` es obligatorio y **todas las unidades del lote quedan en esa sede**.

```json
{
  "idProveedor": 3,
  "numeroFactura": "F-00123",
  "fechaIngreso": "2026-09-17",
  "valorTotal": 1500000,
  "idCategoriaActivo": 2,
  "idTipoActivo": 20,
  "idSede": 1,
  "unidades": [
    { "numeroActivo": "PC-000030" },
    { "numeroActivo": "PC-000031", "serial": "XYZ987" }
  ]
}
```

### `PATCH /activos/:id` — `ADMIN_SISTEMA`, `ADMIN_ACTIVOS_TI` (capacidad `ACTIVOS_EDITAR`)

Corrige `numeroActivo`, `serial`, `valorActivo` y/o completa la `idSede` de un activo que **no** sea diadema (para diademas es `PATCH /dispositivos/:id`, con el mismo cuerpo y las mismas reglas; ver "Corregir placa, serial o valor de un activo" en la sección 20). `TECNICO`, `TECNICO_II` e `INVITADO` reciben `403`.

### `POST /activos/carga-historica` — `ADMIN_ACTIVOS_TI`

Carga histórica genérica desde un Excel con hojas "Asignaciones"/"Devoluciones" (uso puntual, no
es el flujo diario). `{ filePath, idCategoriaActivo, idSede }` (`idSede` obligatorio: los activos que cree la carga quedan en esa sede) — `filePath` debe apuntar a un archivo ya
depositado en el servidor, nunca a una ruta arbitraria enviada por el navegador. `400` si
`idCategoriaActivo: 1` — usa `POST /dispositivos/carga-historica`.

### `GET /activos/disponibles` — cualquiera autenticado

Devuelve **únicamente** activos con estado `DISPONIBLE` (listos para asignación), con paginación.
**Para diademas usa `GET /dispositivos/disponibles`** (sección 20) — este endpoint ya no las incluye.
No uses `GET /activos?estado=DISPONIBLE` para esto tampoco — este endpoint está optimizado
y paginado.

**Parámetros (query string, todos opcionales):**

| Param | Tipo | Default | Descripción |
|---|---|---|---|
| `q` | string | — | Búsqueda por número de activo, serial, marca, modelo o identificador padre |
| `page` | number | 1 | Página (mínimo 1) |
| `limit` | number | 20 | Elementos por página (máximo 100) |

```
GET /activos/disponibles
GET /activos/disponibles?q=PC-003&page=1&limit=20
GET /activos/disponibles?q=DELL&limit=50
```

```json
// Response 200 — ejemplo ilustrativo (Etapa 2). Hoy: { "items": [], "pagination": { "page": 1, "limit": 20, "total": 0, "totalPages": 0 } }
{
  "items": [
    {
      "id": 1,
      "numeroActivo": "PC-000001",
      "serial": "SN123456",
      "marca": "DELL",
      "modelo": "OptiPlex 3000",
      "identificadorPadre": "DELL-OPTIPLEX"
    },
    {
      "id": 2,
      "numeroActivo": "PC-000002",
      "serial": null,
      "marca": "HP",
      "modelo": "ProBook",
      "identificadorPadre": "HP-PROBOOK"
    }
  ],
  "pagination": {
    "page": 1,
    "limit": 20,
    "total": 194,
    "totalPages": 10
  }
}
```

> **Importante:** los activos que aparecen aquí están **realmente disponibles** en la base de
> datos. No es un filtro del frontend sobre todos los activos.

---

## 12. Asignaciones (entregar / devolver un activo)

### `POST /asignaciones` — `TECNICO` o `ADMIN_ACTIVOS_TI`

#### Asignación permanente (default)

```json
{ "idActivo": 7854, "idEmpleado": 42, "observacionesEntrega": "Entrega inicial" }
```

#### Asignación temporal (empleado ya existe en BD, está INACTIVO)

```json
{
  "idActivo": 7854,
  "idEmpleado": 99,
  "observacionesEntrega": "Asesor de campaña temporal",
  "tipoAsignacion": "TEMPORAL",
  "idFormador": 15
}
```

#### Asignación temporal (persona NO está en la BD)

```json
{
  "idActivo": 7854,
  "tipoAsignacion": "TEMPORAL",
  "idFormador": 15,
  "nombrePersonaTemporal": "Juan Pérez",
  "identificacionPersonaTemporal": "12345678",
  "observacionesEntrega": "Temporal - campaña hispana"
}
```

- `tipoAsignacion`: `"PERMANENTE"` (default) o `"TEMPORAL"`.
- `idFormador` **obligatorio** para `TEMPORAL`: ID del usuario del sistema que actúa como formador/responsable.
- Cuando `TEMPORAL` sin `idEmpleado`: se crea automáticamente un registro de `Empleado` con `esTemporal=true`, `estadoLaboral=INACTIVO`.
- Cuando `TEMPORAL` con `idEmpleado`: el empleado debe existir y estar `INACTIVO`.
- La `Asignacion` se crea con `estadoAsignacion=ASIGNADO`.
- Efecto: crea la `Asignacion`, pasa el activo a `ASIGNADO`, genera una `Acta` (tipo
  `ASIGNACION`) y una entrada de `historial-activos`. Todo dentro de una **transacción**.

```json
// Response 201
{
  "success": true,
  "message": "Activo asignado permanentemente",
  "assignment": {
    "id": 501,
    "idActivo": 7854,
    "idEmpleado": 42,
    "fechaAsignacion": "2026-09-18T16:00:00.000Z",
    "tipoAsignacion": "PERMANENTE",
    "estadoAsignacion": "ASIGNADO"
  }
}
```

**Errores posibles:**
- `400` — `"El activo no está disponible para asignación"`
- `400` — `"No se puede asignar un activo permanentemente a un empleado inactivo"`
- `400` — `"Para asignaciones temporales se requiere idFormador"`
- `400` — `"Este empleado ya tiene un activo de la categoría \"...\" asignado (placa ..., asignación #...). Debe devolverlo antes de recibir otro de la misma categoría."` — un empleado no puede tener más de un activo activo (sin devolver) de la misma categoría (diadema, cámara, YubiKey, etc.) al mismo tiempo, sin importar si la asignación existente es `PERMANENTE` o `TEMPORAL`. Sí puede tener activos de categorías **distintas** simultáneamente (ej. una diadema + una cámara).
- `404` — `"Activo no encontrado"`, `"Empleado no encontrado"` o `"Formador no encontrado"`

> **Flujo en el frontend después de un 201:** refresca las estadísticas
> (`GET /dispositivos/estadisticas` si `idActivo` era una diadema; `GET /activos/estadisticas` para
> cualquier otra categoría) y la lista de disponibles (`GET /dispositivos/disponibles` /
> `GET /activos/disponibles`, según corresponda). Los números habrán cambiado automáticamente.

### Devolución guiada por preguntas (cuestionario de inspección)

> ⚠️ **Cambio de contrato (rompe el anterior).** Toda devolución —y la unidad que sale en un
> cambio— pasa por un **cuestionario de inspección**. El técnico **solo responde preguntas**; el
> backend calcula el **resultado**, el **estado final** y las **observaciones**. Ya **no existen**
> `sinPlaca`, `numeroActivoRecibido`, `mismaUnidadConfirmada` ni `checklist`, y **no hay ningún
> campo para elegir el resultado**: si envías `clasificacion`, `resultado`, `estadoFinal` o
> cualquier campo desconocido, responde `400` (`forbidNonWhitelisted`).

El frontend **no duplica reglas**: pinta el árbol que publica el backend y envía las respuestas.

#### `GET /asignaciones/devolucion/preguntas` — `TECNICO`, solo `TECNICO_II` (el Administrador de Activos ya no ve ni actúa en esta cola; recibe la solicitud cuando se aprueba)

Devuelve `{ version, preguntas: [...] }`. Cada pregunta:

| Campo | Significado |
|---|---|
| `id` | Nombre del campo en el body de la devolución |
| `texto` | Texto de la pregunta |
| `tipo` | `BOOLEAN`, `ENUM`, `ENUM_MULTI` (una o varias opciones) o `TEXTO` |
| `opciones` | `[{ valor, etiqueta }]` (en `BOOLEAN`: `true`/`false`) |
| `visibleSi` | Cuándo se muestra. Lista de grupos (**OR**) de condiciones (**AND**): `{ campo, es }`, `{ campo, noEs }` o `{ campo, incluye }`. `[]` = siempre |
| `obligatoria` | Si debe responderse cuando se muestra |
| `soloRoles` | Si existe, solo esos roles pueden responderla (el resto recibe `403`) |

Para decidir si mostrar una pregunta, evalúa su `visibleSi` contra las respuestas ya dadas. El
backend usa **exactamente la misma tabla** para validar.

#### `PATCH /asignaciones/:id/devolucion` — `TECNICO`, solo `TECNICO_II` (el Administrador de Activos ya no ve ni actúa en esta cola; recibe la solicitud cuando se aprueba)

**Árbol de preguntas** (resumen; la fuente de verdad es el endpoint de arriba):

```
funcional (siempre, obligatoria)
├─ funcional = true
│   ├─ danioFisico (obligatoria)
│   │   └─ danioFisico = true → tiposDanio[] (≥1), observacionDanio (si incluye OTRO),
│   │                           afectaFuncionamiento (obligatoria)
│   └─ (sin daño → no se pregunta nada más de la unidad)
└─ funcional = false
    ├─ fallasPrincipales[] (≥1; si incluye OTRA_FALLA → descripcionFalla;
    │                        si incluye DANO_FISICO → tiposDanio[] ≥1)
    └─ defectoFabricante (opcional; solo aquí y cuando un daño afecta el funcionamiento)

placaVisible (siempre, obligatoria)
├─ true  → numeroPlaca (obligatoria)
└─ false → identidadConfirmada (obligatoria)
            ├─ true → metodoConfirmacion (obligatoria; si OTRO_METODO → observacionMetodo)
            │         ├─ si SERIAL → serialRecibido (obligatoria: se COMPARA con el registrado)
            │         └─ solo si la unidad es funcional → nuevaPlaca (opcional, SOLO ADMIN_ACTIVOS_TI)
            └─ false → descripcionUnidadRecibida (obligatoria) + serialObservado (opcional)

observacionesDevolucion (opcional, complemento libre: nunca cambia el resultado)
```

**Body** (ejemplo: funcional, con daño que no afecta, placa visible):
```json
{
  "funcional": true,
  "danioFisico": true,
  "tiposDanio": ["CABLE_DETERIORADO"],
  "afectaFuncionamiento": false,
  "placaVisible": true,
  "numeroPlaca": "DIA-001"
}
```

| Campo | Tipo | Valores |
|---|---|---|
| `funcional` | boolean | — |
| `danioFisico` | boolean | solo si `funcional=true` |
| `tiposDanio` | string[] | `CARCASA_ROTA`, `DIADEMA_ROTA` (estructura), `CABLE_DETERIORADO`, `CONECTOR_DANADO`, `ALMOHADILLAS_DETERIORADAS`, `MICROFONO_DANADO`, `OTRO` |
| `observacionDanio` | string | obligatoria si `tiposDanio` incluye `OTRO` |
| `afectaFuncionamiento` | boolean | solo con `danioFisico=true` |
| `fallasPrincipales` | string[] | `NO_REPRODUCE_AUDIO`, `NO_FUNCIONA_MICROFONO`, `SIN_CONEXION`, `AUDIO_INTERMITENTE`, `MICROFONO_INTERMITENTE`, `CABLE_CONECTOR_DEFECTUOSO`, `NO_ENCIENDE_NO_DETECTADA`, `DANO_FISICO`, `OTRA_FALLA` |
| `descripcionFalla` | string | obligatoria si incluye `OTRA_FALLA` |
| `defectoFabricante` | boolean | opcional; sin respuesta se asume `false` |
| `placaVisible` | boolean | — |
| `numeroPlaca` | string | placa de la unidad físicamente entregada (puede no ser la asignada) |
| `identidadConfirmada` | boolean | solo con `placaVisible=false` |
| `metodoConfirmacion` | string | `SERIAL`, `INSPECCION`, `OTRO_METODO` |
| `observacionMetodo` | string | obligatoria con `OTRO_METODO` |
| `serialRecibido` | string | obligatoria con `metodoConfirmacion=SERIAL`: se compara con el serial registrado (ver abajo) |
| `descripcionUnidadRecibida` | string | obligatoria con `identidadConfirmada=false`: marca, modelo, color, señas. Es lo que luego permite comparar la unidad |
| `serialObservado` | string | opcional con `identidadConfirmada=false`: el serial que se alcance a ver |
| `nuevaPlaca` | string | **solo `ADMIN_ACTIVOS_TI`** (`403` para los demás) |
| `observacionesDevolucion` | string | opcional |

> ⚠️ **Los booleanos son estrictos** (igual que antes): `true`/`false` reales, o `"true"`, `"false"`,
> `1`, `0`. Cualquier otro valor da `400`. Manda siempre booleanos JSON de verdad.

**Validaciones del backend (`400`):**
- Falta una respuesta obligatoria que aplica → `faltantes: [...]` en el cuerpo del error.
- Se respondió una pregunta que **no aplica** según las anteriores (p. ej. `danioFisico` con
  `funcional=false`) → `noAplican: [...]`. Es información inconsistente: se rechaza, no se ignora.
- Un texto en blanco cuenta como no respondido.

El `403` (placa sin permiso) se evalúa **antes** que el `400`: a quien no puede registrar placas no
se le explica qué le falta.

**Qué decide el backend** (`resultado` = `Asignacion.clasificacionObservacion`, enum
`ClasificacionMovimiento`; no se reinventaron reglas, son las de siempre):

| Situación (derivada de las respuestas) | `resultado` | `estadoFinal` del activo | Efecto |
|---|---|---|---|
| Misma unidad, placa visible y coincide, funcional (con o sin daño que **no** afecta el funcionamiento) | `DEVOLUCION_OK` | `DISPONIBLE` | Sin Solicitudes. El daño queda registrado en la inspección y en el acta. |
| Funcional pero el daño **sí afecta** el funcionamiento | `DANO_FISICO` | `EN_REVISION` | Se trata como no funcional (ver siguiente fila). |
| Misma unidad, **no funcional** | `DANO_FISICO` | `EN_REVISION` | Solicitud `BAJA`; se agrega `DESCUENTO` si el checklist registra daño físico en esa misma unidad. |
| No funcional + `defectoFabricante=true` + garantía del lote **vigente** | `DANO_FISICO` | `EN_GARANTIA` | Sin Solicitudes (la resuelve un humano; no hay endpoint de cambio manual de estado de diadema). |
| Sin placa visible, identidad confirmada, funcional, **con** `nuevaPlaca` (solo admin) | `DEVOLUCION_OK` | `DISPONIBLE` | Replaquetea la misma fila y deja auditoría de la placa. |
| Sin placa visible, identidad confirmada, funcional, **sin** `nuevaPlaca` | `SIN_PLACA_CONFIRMADA` | `EN_REVISION` | **Pendiente de replaquetado** (`accionesPendientes: ["REGISTRAR_NUEVA_PLACA"]`). Nunca queda `DISPONIBLE`. Sin Solicitudes de baja/descuento. Abre una solicitud **`REPLAQUETEO`** `PENDIENTE` (viene en `solicitudesGeneradas`; sin nivel 1: la aprueba `ADMIN_ACTIVOS_TI` con la placa, sección 13). `PATCH /asignaciones/:id/replaquetear` es el atajo del administrador y **aprueba esa misma solicitud**. |
| Sin placa visible, identidad **no** confirmada | `SIN_PLACA_NO_IDENTIFICADA` | `EN_REVISION` | **Sin baja ni descuento automáticos** (no hay evidencia de pérdida, solo de que no se sabe). Abre una **identificación pendiente** (sección 13) y `accionesPendientes: ["VALIDAR_IDENTIDAD"]`. Al resolver la identificación se evalúan la unidad confirmada y el daño registrado. |
| Placa visible que **no** es la asignada (**el caso más importante**) | `DIADEMA_DIFERENTE` | `EN_REVISION` | Abre un **caso de revisión** (sección 13): la baja espera a que se resuelva. La asignada: `BAJA`. La recibida: `EN_REVISION` + `REVISION` propia, **salvo que siga asignada a otro empleado**, caso en que no se toca (nunca sustituye a la original: `idActivoRecibido` aparte de `idActivo`). |

**Response 200:**
```json
{
  "tipoMovimiento": "DEVOLUCION",
  "codigoOperacion": "MOV-2026-000042",
  "resultado": "SIN_PLACA_CONFIRMADA",
  "clasificacion": "SIN_PLACA_CONFIRMADA",
  "estadoFinal": "EN_REVISION",
  "observacionesGeneradas": "La unidad fue recibida funcional. No presenta daño físico. La placa de identificación no es visible. La identidad de la unidad se confirmó por otro medio (Serial). Resultado: Sin placa, identidad confirmada: requiere replaquetado. Estado final de la unidad: En revisión. Pendiente: registrar la nueva placa (replaquetado).",
  "accionesPendientes": ["REGISTRAR_NUEVA_PLACA"],
  "permisosRequeridos": { "REGISTRAR_NUEVA_PLACA": ["ADMIN_ACTIVOS_TI"] },
  "asignacion": { "id": 502, "idActivo": 7854, "fechaDevolucion": "2026-10-08T15:00:00.000Z" },
  "acta": { "id": 14655, "tipoMovimiento": "DEVOLUCION" },
  "placaCoincide": false,
  "activo": { "id": 7854, "numeroActivo": "DIA-001" },
  "activoRecibido": null,
  "empleado": { "id": 100 },
  "respuestas": { "funcional": true, "danioFisico": false, "placaVisible": false, "identidadConfirmada": true, "metodoConfirmacion": "SERIAL", "funcionalEfectivo": true },
  "informe": { "...": "ver GET /asignaciones/:id/devolucion" },
  "solicitudesGeneradas": []
}
```

- `clasificacion` es un alias de `resultado` (compatibilidad); usa `resultado`.
- `accionesPendientes`/`permisosRequeridos`: si hay una acción abierta, muéstrala **solo** a los roles
  listados en `permisosRequeridos` (el backend igual responde `403` al resto).
- `observacionesGeneradas` se redacta desde las respuestas. Lo que el técnico escribe en
  `observacionesDevolucion` se anexa al final ("Observación del técnico: …") y no influye en nada.

**Errores posibles:**
- `400` — inspección incompleta o inconsistente (`faltantes` / `noAplican`)
- `400` — `"Esta asignación ya fue devuelta"`
- `400` — `"No existe ningún activo registrado con la placa \"...\""` (`numeroPlaca` inexistente)
- `400` — `"La placa \"...\" ya está en uso por otro activo."` (`nuevaPlaca` repetida, solo admin)
- `400` — `"La placa \"...\" entregada corresponde a un activo con una asignación abierta (asignación #...). Esto es una anomalía que requiere revisión manual antes de continuar."`
- `403` — `nuevaPlaca` enviada por un rol que no es `ADMIN_ACTIVOS_TI`
- `404` — `"Asignación no encontrada"`

#### `PATCH /asignaciones/:id/replaquetear` — solo `ADMIN_ACTIVOS_TI`

Completa una devolución que quedó `SIN_PLACA_CONFIRMADA` (pendiente de replaquetado): registra la
placa nueva, deja la unidad `DISPONIBLE` y anota quién y cuándo. Body: `{ "nuevaPlaca": "DIA-200" }`.

Responde el **informe** actualizado (ver abajo), con `estadoFinal: "DISPONIBLE"`,
`accionesPendientes: []` y `placa.{anterior,nueva,cambiadaPor,fechaCambio}` rellenos.

- `403` — cualquier otro rol (`TECNICO`, `TECNICO_II`, `ADMIN_SISTEMA`, `INVITADO`)
- `400` — la devolución no está pendiente de replaquetado, ya fue replaquetada, la unidad ya no está
  `EN_REVISION`, o la placa ya está en uso
- `404` — asignación no encontrada

> Estos son **los únicos** caminos para registrar una placa en una devolución. El resto de roles
> responde `403` aunque el campo se envíe por API.

#### `GET /asignaciones/:id/devolucion` — `TECNICO`, `TECNICO_II`, `ADMIN_ACTIVOS_TI` o `ADMIN_SISTEMA`

Informe consolidado de una devolución ya procesada. Responde "¿por qué quedó así?":

```json
{
  "idAsignacion": 502,
  "tipoMovimiento": "DEVOLUCION",
  "codigoOperacion": "MOV-2026-000042",
  "fechaDevolucion": "2026-10-08T15:00:00.000Z",
  "realizadaPor": { "id": 7, "nombre": "Técnico Prueba" },
  "activo": { "id": 7854, "placaEsperada": "DIA-001" },
  "empleado": { "id": 100 },
  "estadoUnidad": "NO_FUNCIONAL",
  "respuestas": { "funcional": false, "fallasPrincipales": ["SIN_CONEXION"], "placaVisible": true, "numeroPlaca": "DIA-001", "funcionalEfectivo": false },
  "resultado": "DANO_FISICO",
  "estadoFinal": "EN_REVISION",
  "accionesPendientes": [],
  "permisosRequeridos": {},
  "observacionesGeneradas": "La unidad fue recibida no funcional. Falla principal: No tiene conexión. ...",
  "placa": { "esperada": "DIA-001", "recibida": "DIA-001", "coincide": true, "anterior": null, "nueva": null, "cambiadaPor": null, "fechaCambio": null },
  "inspeccion": [ { "etiqueta": "Estado de la unidad", "valor": "NO FUNCIONAL" }, { "etiqueta": "Resultado de la devolución", "valor": "..." } ],
  "acta": { "id": 14655 },
  "origen": "CUESTIONARIO"
}
```

`origen: "LEGADO"` = devolución anterior al cuestionario: solo se conserva lo que entonces se
guardaba (columnas + texto libre). `respuestas` queda incompleta y **no es una inspección completa**;
no la muestres como tal. `tipoMovimiento` es `CAMBIO` si la devolución ocurrió dentro de un cambio.

#### `POST /asignaciones/:id/cambio` — `TECNICO`, solo `TECNICO_II` (el Administrador de Activos ya no ve ni actúa en esta cola; recibe la solicitud cuando se aprueba)

Devuelve la unidad actual y entrega otra **en el mismo movimiento** (`tipoMovimiento = CAMBIO`;
ambas filas de historial y ambas actas comparten `codigoOperacion`). La unidad que sale pasa por el
**mismo cuestionario**, en el campo `devolucion` (obligatorio):

```json
{
  "idActivoNuevo": 2,
  "observacionesEntrega": "opcional",
  "devolucion": { "funcional": true, "danioFisico": false, "placaVisible": true, "numeroPlaca": "DIA-001" }
}
```

La respuesta trae, además de `activoRetirado`, `activoEntregado` y `solicitudesGeneradas`, el bloque
`devolucion: { resultado, estadoFinal, observacionesGeneradas, accionesPendientes, permisosRequeridos }`
de la unidad retirada. Una unidad no funcional genera `BAJA` cuando corresponde y se agrega `DESCUENTO` si el checklist confirma daño físico en esa unidad. La entrega de la nueva conserva sus validaciones, incluidas las de `nuevaPlaca`.

#### Acta PDF de la devolución

`POST /actas-generador/generar` con `tipoOperacion: "DEVOLUCION"` ya **no usa** las
`observaciones` ni el `estadoDiadema` que mande el frontend cuando la devolución se hizo con el
cuestionario: el backend los toma del informe (observaciones generadas; estado `FUNCIONAL` /
`NO FUNCIONAL`). El PDF ya **no** incluye la sección "INSPECCIÓN DE LA DEVOLUCIÓN": el detalle
vive en las observaciones generadas y en el informe de la devolución. Para devoluciones anteriores al cuestionario el acta se genera como siempre.

> El acta de devolución sigue documentando la unidad que el técnico tiene físicamente en sus manos
> (`activo.placaActivo`); si coincide o no con la asignada vive en el backend/`Asignacion`.

### `GET /asignaciones/empleado/:idEmpleado/activas` — cualquiera autenticado

Asignaciones abiertas (sin devolver) de un empleado, con el `activo` incluido.

### `GET /asignaciones/pendientes-aprobacion` — `ADMIN_ACTIVOS_TI`

Lista todas las asignaciones temporales detectadas como contrataciones pendientes de aprobación
(`estadoAsignacion=PENDIENTE_APROBACION`). La detección ocurre automáticamente al ejecutar
`POST /empleados/sincronizar`.

```json
// Response 200
[
  {
    "id": 502,
    "idActivo": 7855,
    "idEmpleado": 100,
    "idFormador": 15,
    "nombrePersonaTemporal": "Juan Pérez",
    "identificacionPersonaTemporal": "12345678",
    "fechaAsignacion": "2026-09-10T00:00:00.000Z",
    "fechaDeteccionContratacion": "2026-09-20T14:30:00.000Z",
    "empleado": { "id": 100, "nombre": "Juan Pérez", "identificacion": "12345678", "area": { "nombre": "Campaña Hispana" } },
    "activo": { "numeroActivo": "1528-38059", "tipoActivo": { "marca": "LOGITECH", "modelo": "H390" } },
    "formador": { "id": 15, "nombre": "Carlos Rodríguez" }
  }
]
```

### `PATCH /asignaciones/:id/aprobar` — `ADMIN_ACTIVOS_TI`

Aprueba una asignación temporal detectada como contratación, convirtiéndola en permanente.

```json
{
  "observacionesAprobacion": "Datos verificados con RRHH",
  "regenerarActa": true
}
```

- `regenerarActa` (opcional, default `false`): si es `true`, regenera el acta PDF existente
  cambiando el checkbox de TEMPORAL a PERMANENTE en la plantilla IT-F-44-V3.
- Efecto en BD:
  1. `Asignacion.estadoAsignacion` → `DEFINITIVA`
  2. `Asignacion.tipoAsignacion` → `PERMANENTE`
  3. `Asignacion.idUsuarioAprueba`, `fechaAprobacion`, `observacionesAprobacion` se guardan
  4. `Empleado.esTemporal` → `false` (ya es un empleado real)
  5. Se registra en `HistorialActivo` con `accion: "ASIGNACION_APROBADA"`
- Todo dentro de una **transacción**.

```json
// Response 200
{
  "success": true,
  "message": "Asignación aprobada y convertida a permanente",
  "assignment": { "id": 502, "estadoAsignacion": "DEFINITIVA" }
}
```

**Errores posibles:**
- `400` — `"Esta asignación no está pendiente de aprobación"`
- `400` — `"El empleado asociado no está activo"`
- `404` — `"Asignación no encontrada"`

### `PATCH /asignaciones/:id/rechazar` — `ADMIN_ACTIVOS_TI`

Rechaza una detección de contratación (la asignación temporal sigue vigente, vuelve a
`estadoAsignacion=ASIGNADO`). Útil cuando los datos no coinciden o no es la persona correcta.

```json
{
  "observacionesRechazo": "Número de documento no coincide con el registro de RRHH"
}
```

`observacionesRechazo` es **obligatorio**.

```json
// Response 200
{
  "success": true,
  "message": "Asignación rechazada, vuelve a estado ASIGNADO",
  "assignment": { "id": 502, "estadoAsignacion": "ASIGNADO" }
}
```

**Errores posibles:**
- `400` — `"Esta asignación no está pendiente de aprobación"`
- `400` — `"Las observaciones de rechazo son obligatorias"`
- `404` — `"Asignación no encontrada"`

---

### Estados del ciclo de vida de una asignación

| `estadoAsignacion` | Descripción |
|---------------------|-------------|
| `ASIGNADO` | Asignación activa (normal o temporal) |
| `PENDIENTE_APROBACION` | Persona detectada como contratada, esperando revisión del admin |
| `DEFINITIVA` | Aprobada y convertida a permanente |
| `DEVUELTA` | Activo devuelto |

---

## 13. Solicitudes (baja / descuento / revisión)

Dos orígenes posibles, con flujos de aprobación distintos:

- **Manual** (`POST /solicitudes`, como siempre existió): `idAsignacionOrigen = null`, un solo
  nivel de aprobación (`ADMIN_ACTIVOS_TI`).
- **Automática** (creada por `PATCH /asignaciones/:id/devolucion` cuando detecta una
  irregularidad, ver sección 12): `idAsignacionOrigen` apunta a la `Asignacion` que la generó,
  y requiere **dos niveles** de aprobación: primero `TECNICO_II`, después `ADMIN_ACTIVOS_TI`.

```
PENDIENTE ──(TECNICO_II aprueba)──> APROBADA_NIVEL_1 ──(ADMIN_ACTIVOS_TI aprueba)──> APROBADA
    │                                                                      └──(rechaza)──> RECHAZADA
    └──(TECNICO_II rechaza)──> RECHAZADA   (termina aquí, no llega al Administrador de Activos)
```

### `POST /solicitudes` — `TECNICO` o `ADMIN_ACTIVOS_TI`

```json
{ "idActivo": 7854, "tipoSolicitud": "BAJA", "motivo": "Diadema con daño físico irreparable" }
```
`tipoSolicitud`: `"BAJA"`, `"DESCUENTO"`, `"REVISION"` (este último, en la práctica, solo lo
genera automáticamente una devolución — ver sección 12) o `"REPLAQUETEO"` (ver abajo). `motivo`
mínimo 10 caracteres. `400` si el activo ya está `DADO_DE_BAJA` (salvo `REPLAQUETEO`), o si ya
existe una solicitud `PENDIENTE` para ese activo (el `REPLAQUETEO` solo choca con otro
`REPLAQUETEO` pendiente; convive con una `BAJA`). Envía
un correo de notificación al administrador de activos TI. Las solicitudes creadas aquí siempre
son de un solo nivel (`idAsignacionOrigen` queda `null`).

### `GET /solicitudes/pendientes` — `ADMIN_ACTIVOS_TI`

Cola accionable por el Administrador de Activos: solicitudes manuales `PENDIENTE` +
solicitudes de devolución que **ya pasaron el nivel 1** (`APROBADA_NIVEL_1`). Las que todavía
esperan nivel 1 no aparecen aquí — ver `GET /solicitudes/pendientes-nivel1`.

### `PATCH /solicitudes/:id/aprobar` / `PATCH /solicitudes/:id/rechazar` — `ADMIN_ACTIVOS_TI`

```json
{ "observacionesRespuesta": "Aprobado, se confirma daño irreparable" }
```
Decisión **final**. Si se **aprueba** una `BAJA`, el activo pasa a `DADO_DE_BAJA`: desde el
sistema no se cambia con `PATCH /activos/:id/estado` ni con ninguna otra solicitud. **La única
excepción** es una solicitud `REPLAQUETEO` aprobada (más abajo), que es como se reactiva una
unidad que reaparece (ver `POST /dispositivos/:id/reaparicion`, sección 20.8). Si se **aprueba** una
`REVISION`, el activo pasa a `DISPONIBLE`.
Rechazar una `BAJA` o `REVISION` conserva el estado del activo. Al rechazar un `DESCUENTO` en cualquiera de los dos niveles, el equipo pasa de `EN_REVISION` a `DISPONIBLE` si no tiene una asignación abierta ni un caso abierto de unidad ajena.

#### `REPLAQUETEO` — la unidad espera una placa del área encargada

Se pide con `POST /solicitudes` (`tipoSolicitud: "REPLAQUETEO"`) cuando una unidad necesita
placa: la placa no se puede leer, o una unidad ya dada de baja reapareció. Se admite sobre
unidades `DISPONIBLE`, `EN_REVISION` o `DADO_DE_BAJA` (`400` si está `ASIGNADA`). Una `DISPONIBLE`
pasa a `EN_REVISION` mientras espera, para que no se pueda asignar; una `DADO_DE_BAJA` sigue así
hasta que se apruebe. La solicitud guarda `placaAnterior` (la que tiene al pedirlo).

Cuando el área entrega la placa, `ADMIN_ACTIVOS_TI` **aprueba** enviando `placa`, que puede ser
**una nueva o la misma** que ya tenía:

```json
{ "placa": "DIA-900", "observacionesRespuesta": "Placa entregada por Compras" }
```

- `placa` es obligatoria al aprobar (`400` si falta). Si es distinta de la actual, no puede estar
  en uso por otro activo (`400`).
- Efecto: la **misma fila** queda `DISPONIBLE` con esa placa (conserva todo su historial) y la
  solicitud guarda `placaNueva`. Si estaba `DADO_DE_BAJA`, **se reactiva**: es la única vía que
  revierte una baja, solo por esta aprobación. Queda `REPLAQUETEO` en el historial con
  `placaAnterior`, `placaNueva`, `conservaPlaca` y `reactivadaDeBaja`.
- **Rechazar** no toca la unidad: sigue `EN_REVISION` (o `DADO_DE_BAJA`) con la observación.
- **Si nació de una devolución sin placa** (`idAsignacionOrigen != null`): se crea sola al registrar
  la devolución, **no pasa por nivel 1** (no aparece en `GET /solicitudes/pendientes-nivel1`; sale en
  `GET /solicitudes/pendientes` del administrador desde el primer momento, y `aprobar-nivel1` responde
  `400`). Al aprobarla se cierra el pendiente de esa devolución: `placaAnterior`/`placaNueva` y quién
  la registró quedan en la asignación, y el informe pasa a `DISPONIBLE` sin `accionesPendientes`.

- `400` si la solicitud ya fue resuelta antes.
- `403` si la solicitud tiene `idAsignacionOrigen` y todavía está `PENDIENTE` (le falta el nivel
  1) — usar primero `PATCH /solicitudes/:id/aprobar-nivel1`.

Envía correo al solicitante con la decisión.

### `GET /solicitudes/historial` — `ADMIN_ACTIVOS_TI` o `ADMIN_SISTEMA` (permiso `SOLICITUDES_VER_HISTORIAL`)

Solicitudes ya resueltas (`APROBADA` o `RECHAZADA`, también las rechazadas en nivel 1), la más reciente primero. Paginado (10): `{ items, total, pagina, limite, totalPaginas }`.

| Filtro | Ejemplo | Efecto |
|---|---|---|
| `estado` | `APROBADA` | Solo aprobadas o solo rechazadas (sin filtro, ambas) |
| `tipo` | `BAJA`, `DESCUENTO`, `REVISION`, `REPLAQUETEO` | Tipo de solicitud |
| `desde` / `hasta` | `2026-09-01` | Rango de la fecha de resolución (`hasta` inclusive) |
| `q` | `15281001-1873` | Número de activo, nombre o documento del colaborador |

Cada fila trae `activo`, `usuarioSolicita`, `usuarioApruebaNivel1`, `usuarioAprueba`, `asignacionOrigen.empleado`, `fechaAprobacionNivel1`, `fechaRespuesta` y las observaciones de ambos niveles.

### Aprobación de primer nivel (`TECNICO_II`) — solo Solicitudes de devolución

### `GET /solicitudes/descuentos` y `GET /solicitudes/descuentos/:id`

El permiso `DESCUENTOS_VER_HISTORIAL` habilita la consulta para `TECNICO`. Ambas rutas solo devuelven solicitudes `DESCUENTO` aprobadas o rechazadas de las sedes de lectura del técnico, según la sede actual del activo.

El listado acepta `pagina`, `limite` y `cedula`. La cédula compara el documento completo del colaborador de la asignación de origen y conserva los ceros iniciales. Sin ese filtro se incluyen las solicitudes manuales, con `asignacionOrigen: null`. La respuesta paginada incluye `items`, `total`, `pagina`, `limite` y `totalPaginas`. Ordena por `fechaRespuesta` descendente, con el ID como desempate.

Cada fila contiene `id`, `estadoSolicitud`, `fechaSolicitud`, `fechaRespuesta`, `motivo`, `activo.numeroActivo`, `activo.sede` (nombre o relación nula) y `asignacionOrigen.empleado` (nombre e identificación cuando existe). El detalle agrega `usuarioSolicita`, `usuarioApruebaNivel1`, `usuarioAprueba`, `fechaAprobacionNivel1`, `observacionesNivel1` y `observacionesRespuesta`. Si existe asignación de origen, agrega `fechaDevolucion`, `estadoDevolucion`, `clasificacionObservacion` y `observacionesDevolucion` dentro de `asignacionOrigen`.

Un permiso ausente devuelve `403`. Un descuento fuera del alcance o un ID que no corresponde a un descuento resuelto devuelve `404` en el detalle.

### `GET /solicitudes/pendientes-nivel1` — solo `TECNICO_II` (el Administrador de Activos ya no ve ni actúa en esta cola; recibe la solicitud cuando se aprueba)

Cola de Solicitudes generadas por una devolución (`idAsignacionOrigen != null`) que siguen
`PENDIENTE`. Incluye `asignacionOrigen.empleado` para saber a quién corresponde el caso.

### `PATCH /solicitudes/:id/aprobar-nivel1` — solo `TECNICO_II` (el Administrador de Activos ya no ve ni actúa en esta cola; recibe la solicitud cuando se aprueba)

```json
{ "observacionesRespuesta": "Revisado, procede" }
```
Pasa la solicitud a `APROBADA_NIVEL_1` (queda pendiente de la decisión final del Administrador
de Activos). `400` si no tiene `idAsignacionOrigen` (es manual, no requiere este paso) o si ya
no está `PENDIENTE`.

### `PATCH /solicitudes/:id/rechazar-nivel1` — solo `TECNICO_II` (el Administrador de Activos ya no ve ni actúa en esta cola; recibe la solicitud cuando se aprueba)

```json
{ "observacionesRespuesta": "No procede, fue un error de registro" }
```
**Termina el proceso aquí mismo**: la solicitud queda `RECHAZADA` sin llegar al Administrador de
Activos. Aplica la misma regla de disponibilidad para `DESCUENTO` que el rechazo final y envía correo al solicitante.

---

### Reporte semanal de bajas (correo automático)

Cada **viernes a las 5:00 pm (hora de Bogotá)** el backend envía un correo con la tabla de los activos
dados de baja esa semana (lunes 00:00 hasta el momento del envío) a todos los usuarios **activos** con rol
`TECNICO_II` o `ADMIN_ACTIVOS_TI`. Columnas: **Tipo** (categoría: CPU, Pantalla, Diadema…), **Serial**,
**Placa** y **Observación**. Cuenta una baja si el activo sigue `DADO_DE_BAJA` y se aprobó una solicitud
`BAJA` o se cambió su estado directamente esa semana (la carga histórica no cuenta). Sin bajas, igual se
envía un aviso de "sin bajas". Requiere el correo configurado (`MICROSOFT_*` y `MAIL_FROM`); sin eso se omite.

`POST /solicitudes/reporte-bajas/enviar` (`ADMIN_SISTEMA`, `ADMIN_ACTIVOS_TI`, sin body) dispara ahora el mismo
reporte de la semana en curso y responde `{ desde, hasta, totalBajas, destinatarios, enviados }`. Sirve para
probar el correo sin esperar al viernes.

### Casos de revisión: el empleado entregó una unidad distinta a la asignada

Cuando una devolución o un cambio recibe una placa que pertenece a **otro** activo
(`resultado: "DIADEMA_DIFERENTE"`), el backend abre un **caso de revisión** además de las
solicitudes de siempre. Es lo que consultan los usuarios de validación.

- La **unidad asignada** (la que debía devolver) queda `EN_REVISION` con su `BAJA`.
- La **unidad recibida** no se da por recibida como del empleado: **su asignación y su estado no se
  tocan**. Si seguía asignada a otro empleado, ese titular se conserva y la devolución se registra
  igual (antes respondía `400` y no quedaba evidencia).
- La observación del técnico (`observacionesDevolucion`) es **obligatoria** en este caso (mínimo 10
  caracteres). Una placa de otra categoría se rechaza con `400` (error de captura).
- **Mientras el caso está `ABIERTO`, la baja y cualquier descuento histórico asociado no se pueden aprobar** (ni
  `aprobar-nivel1` ni `aprobar`: `400` con el número del caso). Rechazarlas sí se puede. Si quien
  registró la devolución es `ADMIN_ACTIVOS_TI`, tampoco quedan aprobadas de entrada: pasan a su cola
  final como `APROBADA_NIVEL_1` y esperan igual.
- Se avisa por notificación (`CASO_UNIDAD_AJENA`) a `ADMIN_ACTIVOS_TI` y `TECNICO_II`.

#### `GET /casos-unidad-ajena` — `TECNICO_II`, `ADMIN_ACTIVOS_TI`, `ADMIN_SISTEMA` (permiso `CASOS_UNIDAD_AJENA_VER`)

Paginado (`pagina`, `limite`). Filtros: `estado` (`ABIERTO` | `RESUELTO`) y `q` (placa de cualquiera de
las dos unidades, o nombre/documento de quien la entregó o del titular). Más reciente primero.

#### `GET /casos-unidad-ajena/:id` — mismos roles

Todo lo que necesita quien valida, en una respuesta:

```json
{
  "id": 3,
  "estado": "ABIERTO",
  "fechaRecepcion": "2026-10-30T15:20:00.000Z",
  "codigoOperacion": "MOV-2026-000118",
  "unidadAsignada": { "id": 7854, "placa": "DIA-001", "marca": "Jabra", "modelo": "Evolve 20", "serial": null, "estadoActual": "EN_REVISION" },
  "unidadRecibida": { "id": 7860, "placa": "DIA-025", "marca": "Jabra", "modelo": "Evolve 20", "serial": "SN123", "estadoActual": "ASIGNADO", "estadoAlRecibirla": "ASIGNADO" },
  "entregadaPor": { "id": 100, "nombre": "Empleado 1", "identificacion": "1001" },
  "titularDeLaUnidadRecibida": { "id": 200, "nombre": "Empleado 2", "identificacion": "2002" },
  "sigueAsignadaAlTitular": true,
  "recibidaPor": { "id": 7, "nombre": "Técnico" },
  "observacionDelTecnico": "Trajo la diadema de un compañero",
  "casoEspejo": null,
  "solicitudesAsociadas": [{ "id": 61, "tipoSolicitud": "BAJA", "estadoSolicitud": "PENDIENTE", "idActivo": 7854 }],
  "resolucion": null,
  "historialUnidadRecibida": [ { "accion": "CASO_UNIDAD_AJENA_ABIERTO", "fechaAccion": "..." } ]
}
```
`estadoAlRecibirla` es el estado de la unidad recibida **antes** de esta devolución (`estadoActual` se
consulta en vivo). `titularDeLaUnidadRecibida` es `null` si estaba retirada (`DISPONIBLE`,
`DADO_DE_BAJA`, `EN_REVISION`…). `casoEspejo` aparece cuando hay un posible **intercambio**: el otro
empleado ya entregó la unidad que este tenía asignada, y este entregó la suya.

#### `PATCH /casos-unidad-ajena/:id/resolver` — solo `ADMIN_ACTIVOS_TI` (permiso `CASOS_UNIDAD_AJENA_RESOLVER`)

```json
{ "resolucion": "PRESTAMO_AUTORIZADO", "observaciones": "El jefe del área autorizó el préstamo" }
```
`observaciones`: mínimo 10 caracteres (queda como constancia). `400` si el caso ya fue resuelto.

| `resolucion` | Efecto |
|---|---|
| `DEVOLUCION_INCORRECTA_CONFIRMADA` | Sí entregó una unidad distinta. Cierra el caso y la baja **sigue su curso** normal. Aplica también a descuentos históricos asociados |
| `INTERCAMBIO_ENTRE_EMPLEADOS` | Dos empleados se intercambiaron las unidades. Exige el caso espejo (`400` si no existe) y **cierra los dos casos**, anulando las bajas y los descuentos históricos asociados de ambos |
| `PRESTAMO_AUTORIZADO` | Se anula la baja y cualquier descuento histórico asociado |
| `ERROR_DE_CAPTURA` | Se anula la baja y cualquier descuento histórico asociado |
| `DATO_INCONSISTENTE` | Solo libera el caso: decide la cola normal de solicitudes |

Al **anular** (`INTERCAMBIO_ENTRE_EMPLEADOS`, `PRESTAMO_AUTORIZADO`, `ERROR_DE_CAPTURA`) la baja y el
descuento pendientes se rechazan con una nota, y se abre una solicitud `REVISION` de la unidad
asignada para que alguien defina dónde está y en qué estado queda. **El sistema no reasigna las
unidades** (p. ej. en un intercambio): eso se hace con los flujos de asignación habituales.

### Confirmar por SERIAL se verifica contra el inventario

Cuando se confirma la identidad de una unidad sin placa con `metodoConfirmacion: "SERIAL"`, el
backend **compara** `serialRecibido` con el serial registrado (sin distinguir mayúsculas). Ya no
basta con declararlo:

| El serial leído… | Resultado |
|---|---|
| es el de la unidad asignada | Identidad **verificada** (`verificacionSerial: "COINCIDE"` en el historial) |
| la unidad asignada **no tiene serial** cargado | Se acepta lo declarado y queda anotado `NO_VERIFICABLE` (no había con qué contrastarlo) |
| es el de **otra unidad registrada** | La unidad recibida es esa: `DIADEMA_DIFERENTE`, con su caso de revisión y la observación obligatoria |
| no es de nadie y la asignada tiene **otro** serial | **No se confirma**: queda sin identificar, con `evidencia: "SERIAL_NO_COINCIDE"` |

`INSPECCION` y `OTRO_METODO` siguen siendo una declaración del técnico. El serial de un activo es
único: crear un activo (o un lote) con un serial repetido responde `400` indicando en cuál ya está.

### Identificaciones pendientes: llegó una unidad sin placa y no se pudo identificar

Si una unidad llega sin placa y el técnico no puede confirmar cuál es, **no se asume nada por el
modelo**. El backend deja constancia de lo observado para compararla después:

- La unidad asignada queda `EN_REVISION`, **sin** baja ni descuento automáticos.
- Se guarda la descripción, el serial que se alcanzó a ver, la observación del técnico, quién la
  entregó y el plazo (`fechaLimite`: 15 días). Se notifica (`IDENTIFICACION_PENDIENTE`) a
  `ADMIN_ACTIVOS_TI` y `TECNICO_II`.
- Pasado el plazo, un aviso diario (8:00 am, Bogotá) les recuerda las vencidas
  (`IDENTIFICACION_VENCIDA`). **No genera baja ni descuento por sí solo**: lo decide una persona.

#### `GET /identificaciones-pendientes` — `TECNICO_II`, `ADMIN_ACTIVOS_TI`, `ADMIN_SISTEMA` (permiso `IDENTIFICACIONES_VER`)

Paginado. Filtros: `estado` (`PENDIENTE`, `CONFIRMADA`, `DESCARTADA`), `vencidas=true` (pendientes con el
plazo vencido) y `q` (placa esperada, o nombre/documento de quien la entregó). Las más próximas a
vencer primero.

#### `GET /identificaciones-pendientes/:id` — mismos roles

```json
{
  "id": 4, "estado": "PENDIENTE", "evidencia": "NO_CONCLUYENTE",
  "fechaRecepcion": "2026-10-30T15:20:00.000Z", "fechaLimite": "2026-11-14T15:20:00.000Z", "vencida": false,
  "unidadEsperada": { "id": 7854, "placa": "DIA-001", "marca": "Jabra", "modelo": "Evolve 20", "serial": null, "estadoActual": "EN_REVISION" },
  "entregadaPor": { "id": 100, "nombre": "Empleado 1", "identificacion": "1001" },
  "descripcionDeLaUnidadRecibida": "Diadema negra, sin placa ni serial visible",
  "serialObservado": null,
  "observacionDelTecnico": "No se alcanza a leer",
  "candidatos": [
    { "tipoCoincidencia": "ASIGNACION_ESPERADA", "coincideSerial": null, "unidad": { "placa": "DIA-001", "...": "..." } },
    { "tipoCoincidencia": "SERIAL_EXACTO", "coincideSerial": true, "unidad": { "placa": "DIA-002", "...": "..." } },
    { "tipoCoincidencia": "SOLO_MODELO", "coincideSerial": null, "unidad": { "placa": "DIA-003", "...": "..." } }
  ],
  "advertencia": "Coincidir por modelo NO confirma que sea la misma unidad: solo el serial exacto o una inspección documentada lo hacen.",
  "resolucion": null
}
```
Los `candidatos` son **sugerencias para comparar**, nunca una asociación: `SERIAL_EXACTO` es lo que se
sabe; `SOLO_MODELO` (otras unidades del mismo modelo en `DISPONIBLE`/`EN_REVISION`) solo se parece.

#### `PATCH /identificaciones-pendientes/:id/confirmar` y `/descartar` — `TECNICO_II`, `ADMIN_ACTIVOS_TI` (permiso `IDENTIFICACIONES_RESOLVER`)

```json
{ "observaciones": "Se comparó con el inventario: es la DIA-001" }
```
`observaciones`: mínimo 10 caracteres (constancia). `400` si ya fue resuelta.

| Acción | Qué significa | Qué sigue |
|---|---|---|
| `confirmar` | La unidad que llegó **es** la que tenía asignada | Si **funciona**: solicitud `REPLAQUETEO` (necesita su placa). Si **no funciona**: `BAJA` y, con daño físico registrado, `DESCUENTO` |
| `descartar` | **No** es la asignada: esa no fue devuelta | `BAJA` de la unidad asignada |

Las solicitudes generadas nacen en la cola del administrador **sin aprobarse** (como "primer nivel
automático"): la decisión final sigue siendo de `ADMIN_ACTIVOS_TI`.

## 14. Historial de activos

### `GET /historial-activos/activo/:idActivo` — cualquiera autenticado

Bitácora completa de acciones sobre un activo (`INGRESO`, `ASIGNACION`, `DEVOLUCION`,
`SOLICITUD_BAJA`, `CAMBIO_ESTADO_...`, etc.), ordenada de más reciente a más antigua, con
`detalles` (JSON libre según la acción).

---

## 15. Empleados

### `GET /empleados` — cualquiera autenticado

Devuelve **todos** los empleados sin paginación. Solo úsalo para catálogos pequeños. Para el
selector de empleados al crear una asignación, usa `GET /empleados/buscar`.

### `GET /empleados/buscar` — cualquiera autenticado

**Endpoint principal para buscar empleados.** Realiza la búsqueda en el backend, nunca descarga
todos los empleados al frontend.

**Parámetros (query string, todos opcionales):**

| Param | Tipo | Default | Descripción |
|---|---|---|---|
| `q` | string | — | Búsqueda por nombre, identificación, winuser o cargo (coincidencia parcial, insensible a mayúsculas) |
| `page` | number | 1 | Página (mínimo 1) |
| `limit` | number | 10 | Elementos por página (máximo 50) |
| `estadoLaboral` | string | — | Filtrar por `ACTIVO` o `INACTIVO` |
| `idCategoriaActivoDisponible` | number | — | Excluye empleados que ya tengan un activo **sin devolver** de esta categoría (ver "Dos casos de uso" abajo) |

### Dos casos de uso de este mismo endpoint

No hay dos endpoints separados para asignación/devolución — es el mismo `GET /empleados/buscar`
con parámetros distintos según para qué lo estés usando:

| Caso de uso | Cómo llamarlo |
|---|---|
| **Selector al crear una asignación** (el empleado debe poder recibir el activo) | `estadoLaboral=ACTIVO` + `idCategoriaActivoDisponible=<id de la categoría del activo que vas a asignar>` (`1` para diademas) |
| **Selector al registrar una devolución** (el empleado puede estar activo o ya retirado) | Sin `estadoLaboral` (trae ambos) y sin `idCategoriaActivoDisponible` |

`idCategoriaActivoDisponible` implementa en el buscador la misma regla que ya valida el backend al
asignar (`AsignacionesService`, ver sección 12): un empleado no puede tener dos activos sin devolver
de la misma categoría al mismo tiempo. Úsalo para no ofrecer en el selector a alguien que el backend
igual va a rechazar con `400` al intentar asignárselo — pero **el backend revalida esto de todas
formas al crear la asignación**, así que nunca confíes solo en este filtro del buscador.

```
GET /empleados/buscar?q=jose&page=1&limit=10
GET /empleados/buscar?q=12345&estadoLaboral=ACTIVO
GET /empleados/buscar?q=perez&limit=20
GET /empleados/buscar?estadoLaboral=ACTIVO&idCategoriaActivoDisponible=1   // selector de asignación
GET /empleados/buscar?q=perez                                              // selector de devolución (activos + retirados)
```

```json
// Response 200
{
  "items": [
    {
      "id": 42,
      "identificacion": "1234567890",
      "nombre": "Jose Luis Fandiño",
      "area": "OPERACIONES",
      "cargo": "Soporte IT",
      "estadoLaboral": "ACTIVO"
    }
  ],
  "pagination": {
    "page": 1,
    "limit": 10,
    "total": 1,
    "totalPages": 1
  }
}
```

> **Importante:** los campos `area` y `cargo` pueden ser `null` si el empleado no tiene área
> asignada o no tiene cargo registrado.

### `GET /empleados/:id` — cualquiera autenticado (incluye `area` y sus `asignaciones` con `activo`)

> **No existe alta manual de empleados.** `POST /empleados` se eliminó (hoy responde `404`) y la capacidad
> `EMPLEADOS_CREAR` ya no existe. Un empleado solo entra cuando la base de datos de empleados lo trae
> con `POST /empleados/sincronizar` (o la sincronización nocturna). El frontend debe quitar el botón o
> formulario de "crear empleado". Las únicas excepciones son los empleados temporales que crea la carga
> masiva de asignaciones temporales (`esTemporal: true`) y los que crea la carga histórica de diademas.

### `GET /empleados/inactivos-con-activos` — `ADMIN_ACTIVOS_TI` o `ADMIN_SISTEMA`

Empleados inactivos que todavía tienen activos sin devolver — vista de control para gestión de
retiros.

```json
[
  {
    "id": 45, "nombre": "...", "identificacion": "...", "area": "OPERACIONES", "cargo": "...",
    "estadoLaboral": "INACTIVO", "diasDesdeDesactivacion": 12,
    "activosPendientes": [
      { "numeroActivo": "1528-38535", "marca": "LOGITECH", "modelo": null, "identificadorPadre": "LOGITECH", "estadoActual": "ASIGNADO", "fechaUltimaAsignacion": "..." }
    ]
  }
]
```

### `POST /empleados/sincronizar` — `ADMIN_SISTEMA` (el "botón" de traer los empleados desde la base de datos de empleados)

```json
{}
```
Sin body. Es de **solo lectura** sobre la tabla o vista de empleados de SQL Server (`RRHH_SQL_OBJETO`;
por defecto `[assesflow].[vw_employees_app_assesflow]`). La campaña del empleado sale de la columna `Cliente` de esa vista. Hace todo el pipeline: lee la base → valida columnas → compara y actualiza empleados → detecta retiros → cruza
retirados con sus diademas → clasifica devoluciones → verifica si ya hay un descuento
registrado → **detecta asignaciones temporales con empleados ahora contratados**.

```json
// Response 200
{
  "sincronizacionCubo": {  // el nombre de la clave se mantiene por compatibilidad
    "origen": "sqlserver://<host-rrhh>/<base-rrhh>/[assesflow].[vw_employees_app_assesflow]",
    "totalFilas": 34174,
    "nuevos": 0,
    "actualizados": 12,
    "retirados": 3,
    "sinCambios": 34150,
    "inconsistencias": [],
    "detectadosParaAprobacion": 2,
    "detallesDeteccion": [
      { "asignacionId": 502, "identificacion": "12345678", "nombre": "Juan Pérez", "idEmpleadoReal": 100 }
    ]
  },
  "analisisDescuentos": { "..." }
}
```

**Detección de contrataciones:** después del sync, se buscan asignaciones temporales activas
(`tipoAsignacion=TEMPORAL`, `estadoAsignacion=ASIGNADO`, `empleado.esTemporal=true`) cuya
identificación coincida con un empleado real (`esTemporal=false`, `estadoLaboral=ACTIVO`). Las
coincidencias se marcan automáticamente como `PENDIENTE_APROBACION` y aparecen en
`GET /asignaciones/pendientes-aprobacion` para que un `ADMIN_ACTIVOS_TI` las revise.
**Importante:** esto **no crea descuentos automáticamente** — solo clasifica y lista candidatos
para que un `ADMIN_ACTIVOS_TI` decida manualmente (vía `POST /solicitudes` con
`tipoSolicitud: "DESCUENTO"`).

### `GET /empleados/casos-descuento` — `ADMIN_SISTEMA` o `ADMIN_ACTIVOS_TI`

Igual al bloque `analisisDescuentos` de arriba, pero sin releer SQL Server (para refrescar la lista
tras ajustar reglas, sin volver a sincronizar toda la base).

### `GET /empleados/temporales-pendientes` — `ADMIN_ACTIVOS_TI`

Lista asignaciones temporales cuyas personas fueron detectadas como contratadas (pendientes de
aprobación). Es una vista independiente del sync, para consultar sin re-sincronizar.

```json
// Response 200
[
  {
    "id": 502,
    "idActivo": 7855,
    "idEmpleado": 100,
    "idFormador": 15,
    "nombrePersonaTemporal": "Juan Pérez",
    "identificacionPersonaTemporal": "12345678",
    "fechaDeteccionContratacion": "2026-09-20T14:30:00.000Z",
    "empleado": { "id": 100, "nombre": "Juan Pérez", "identificacion": "12345678", "area": { "nombre": "Campaña Hispana" } },
    "activo": { "numeroActivo": "1528-38059", "tipoActivo": { "marca": "LOGITECH", "modelo": "H390" } },
    "formador": { "id": 15, "nombre": "Carlos Rodríguez" }
  }
]
```

---

## 16. Actas — dos sistemas distintos, no confundir

### 16.1. `GET /actas` (trazabilidad interna, ligada a Asignacion)

Cada asignación/devolución del flujo diario (sección 12) genera automáticamente una fila aquí —
es un log interno, no el documento PDF firmado.

```
GET /actas?desde=2026-01-01&hasta=2026-12-31
```
```json
[
  { "id": 301, "tipoMovimiento": "ASIGNACION", "fechaGeneracion": "...", "asignacion": { "activo": {...}, "empleado": {...} }, "usuario": {...} }
]
```
`desde`/`hasta` opcionales (ISO). No requiere rol especial además de estar autenticado.

### 16.2. `/actas-generador` (el PDF oficial, con firmas) — `ADMIN_ACTIVOS_TI`  `ADMIN_SISTEMA`  `TECNICO`

Este es el que genera el **PDF oficial real**, con el mismo diseño de las plantillas oficiales de
la empresa (dibujado directamente en código, no vía Excel/LibreOffice — ver nota de rendimiento
abajo), firmas digitales incrustadas, y lo guarda en almacenamiento persistente (ver
`DEPLOYMENT.md` para el detalle de dónde vive físicamente).

### 16.2.1. Generación ASÍNCRONA — leer antes de integrar

`POST /actas-generador/generar` **no espera a que el PDF esté listo para responder** — el backend
responde de inmediato (bajo 100ms) con el acta en estado `"PROCESANDO"`, y el frontend debe hacer
**polling** a `GET /actas-generador/:id/estado` hasta que quede `"LISTA"` (o `"ERROR"`). El
contrato (async + polling) se mantiene igual aunque la generación del PDF en sí ya no tarda ~20s
(el acta se dibuja directamente en código, sin LibreOffice) — en la práctica queda `"LISTA"` casi
de inmediato, pero el frontend no debe asumir eso y debe seguir haciendo polling igual.

Flujo esperado en el frontend:

```
1. POST /actas-generador/generar        -> { id, estado: "PROCESANDO", urlEstado, ... }
2. Mostrar "Generando acta..." (spinner/estado de carga)
3. Cada 1-2s: GET /actas-generador/:id/estado (usa el mismo "urlEstado" que devolvió el paso 1)
4. Cuando estado === "LISTA"  -> usar "urlDescarga" para mostrar/descargar el PDF
   Cuando estado === "ERROR"  -> mostrar "mensajeError" y ofrecer reintentar
```

`POST /actas-generador/generar` y `GET /actas-generador/:id/estado` devuelven **exactamente el
mismo shape** — el frontend puede reutilizar un solo tipo/parser para ambos:

```json
{
  "id": 15,
  "success": true,
  "estado": "PROCESANDO",
  "yaExistia": false,
  "tipoActivo": "DIADEMA",
  "tipoOperacion": "DEVOLUCION",
  "consecutivo": "772-180926-4444",
  "version": 1,
  "archivo": null,
  "ruta": null,
  "firmaQuienEntrega": null,
  "firmaQuienRecibe": null,
  "urlDescarga": null,
  "urlEstado": "/api/v1/actas-generador/15/estado",
  "mensajeError": null
}
```

`estado` es uno de `"PROCESANDO"` / `"LISTA"` / `"ERROR"`:
- **`PROCESANDO`**: `archivo`, `ruta` y `urlDescarga` vienen `null`. Seguir haciendo polling.
- **`LISTA`**: ya están pobladas todas las rutas y `urlDescarga` apunta al PDF descargable.
- **`ERROR`**: la generación falló (ej. un dato inesperado al construir el PDF); `mensajeError` trae el
  detalle. Ofrecer al usuario volver a intentar (mismo `POST /generar` con el mismo body — ver
  comportamiento de reintento más abajo).
  > `mensajeError` se **persiste**, así que el texto que llega puede ser un mensaje redactado por
  > el backend ("Ocurrió un error interno al procesar la operación...") en vez del error original
  > de la librería: es deliberado, ese detalle contiene rutas del servidor y fragmentos de SQL y se
  > queda solo en el log del backend. Muéstralo tal cual, sin parsear.

**Doble-click / reintentar el mismo request mientras está `PROCESANDO`:** el backend detecta que
ya existe un acta con el mismo `tipoActivo`+`tipoOperacion`+`consecutivo` en curso y devuelve el
mismo registro (mismo `id`, `estado: "PROCESANDO"`) en vez de disparar una segunda conversión —
es seguro reintentar el `POST` sin duplicar trabajo.

#### `POST /actas-generador/generar`

```json
{
  "tipoActivo": "DIADEMA",
  "tipoOperacion": "ASIGNACION",
  "sede": "772",
  "idRegistro": 1234,
  "fecha": "2026-09-17",
  "activo": {
    "marca": "Logitech",
    "serial": "ABC123",
    "placaActivo": "AQ-00123",
    "valor": 150000,
    "tipoDiadema": "USB"
  },
  "asignacion": { "tipo": "PERMANENTE" },
  "empleadoEntrega": { "nombre": "(se ignora en ASIGNACION, ver nota)", "documento": "900123456", "cargo": "Administrador de Activos TI" },
  "empleadoRecibe": { "nombre": "Juan Perez", "documento": "789012", "cargo": "Analista", "companiaProceso": "Operaciones" },
  "firmaQuienEntrega": "data:image/png;base64,iVBORw0KGgo...",
  "firmaQuienRecibe": "data:image/png;base64,iVBORw0KGgo..."
}
```

Campos por `tipoOperacion`:

| Campo | ASIGNACION | DEVOLUCION |
|---|---|---|
| `asignacion.tipo` | **obligatorio** (`TEMPORAL`/`PERMANENTE`) | no aplica |
| `activo.estadoDiadema` | no aplica | **obligatorio** (`"CON NOVEDAD"` / `"SIN NOVEDAD"`) |
| `observaciones` | no aplica | opcional, texto libre |
| `firmaQuienEntrega` / `firmaQuienRecibe` | **ambas obligatorias** | opcionales |

`firmaQuienRecibe` puede venir de un canvas o de una imagen subida por el usuario (PNG/JPEG, ≤ 3 MB): en ambos casos se envía como dataURL (`data:image/png;base64,...`); para una imagen subida, convertirla con `FileReader.readAsDataURL`.

**Importante sobre la identidad de quien entrega/recibe como TÉCNICO — el backend NUNCA confía en
lo que mande el frontend para esto, en ninguna de las dos operaciones:**

- **ASIGNACION**: `empleadoEntrega.nombre`, `.documento` y `.cargo` se **ignoran** por completo y
  se reemplazan por los del usuario autenticado (nombre y documento de su cuenta; el cargo se
  deriva de su rol: `TECNICO` → "Técnico Nivel 1", `TECNICO_II` → "Técnico Nivel 2",
  `ADMIN_ACTIVOS_TI` → "Administrador de Activos TI", `ADMIN_SISTEMA` → "Administrador del
  Sistema"). Pueden mandar cualquier valor ahí (o ni mandarlo) — el PDF final siempre muestra la
  identidad real de quien está logueado.
- **DEVOLUCION**: mismo reemplazo, pero sobre `empleadoRecibe` (quien recibe la devolución y
  certifica el concepto técnico es el usuario autenticado, no `empleadoEntrega` — ese es el
  empleado que físicamente devuelve el activo, y ese sí viene de ustedes).

Esto es intencional — el frontend no puede hacerse pasar por otra persona como "quien entrega/
recibe"; solo captura la firma y los demás datos del formulario, la identidad del técnico la
determina siempre el token. Si el usuario autenticado no tiene `documento` cargado (cuenta creada
antes de que ese campo existiera), el acta muestra "No identificado" en ese campo — pídanle a un
`ADMIN_SISTEMA` que se lo complete con `PATCH /usuarios/:id`.

**Formato de las firmas:** string `data:image/<png|jpeg>;base64,<contenido>` — típicamente lo que
devuelve un `<canvas>.toDataURL('image/png')` en el navegador. Máximo ~3MB decodificado.

Toda la validación (DTO, firmas, identidad de quien entrega) sigue siendo **síncrona**: si algo
está mal formado, la respuesta sigue siendo un `400` inmediato, igual que antes. Solo la
conversión a PDF en sí pasó a ser asíncrona.

```json
// Response 201 — recién creada, todavía generándose
{
  "id": 15,
  "success": true,
  "estado": "PROCESANDO",
  "yaExistia": false,
  "tipoActivo": "DIADEMA",
  "tipoOperacion": "DEVOLUCION",
  "consecutivo": "772-180926-4444",
  "version": 1,
  "archivo": null,
  "ruta": null,
  "firmaQuienEntrega": null,
  "firmaQuienRecibe": null,
  "urlDescarga": null,
  "urlEstado": "/api/v1/actas-generador/15/estado",
  "mensajeError": null
}
```
- Si ya existe un acta **LISTA** para el mismo `tipoActivo`+`tipoOperacion`+`consecutivo` (mismo
  `sede`+`fecha`+`idRegistro`), la llamada **no duplica** — devuelve de inmediato
  `"yaExistia": true`, `"estado": "LISTA"` y los datos del acta ya generada (sin pasar por
  `PROCESANDO`). Para forzar una nueva versión (ej. corrigiendo un dato), agregar
  `"regenerar": true` al body.
- `ruta`/`firmaQuien...` son rutas internas del servidor — **el frontend no las usa
  directamente**, son solo informativas. Para mostrar/descargar el PDF, usar siempre
  `urlDescarga` (una vez `estado === "LISTA"`).

Errores propios de este endpoint (`400`, síncronos, antes de que empiece a generarse):
- `Falta "firmaQuienEntrega": es obligatoria para generar el acta de entrega de diadema.`
- `Falta "firmaQuienRecibe": es obligatoria...`
- `firmaQuienEntrega debe ser una imagen PNG o JPEG en base64: "data:image/png;base64,...."`
  (formato del string mal armado)
- `firmaQuienEntrega: el contenido de la imagen no corresponde a un PNG/JPEG válido...`
  (el string decodifica a algo que no es realmente una imagen)
- `No hay un generador de actas registrado para tipoActivo="PC" + tipoOperacion="ASIGNACION"`
  (combinación aún no implementada — hoy solo existe DIADEMA×ASIGNACION y DIADEMA×DEVOLUCION)

#### `GET /actas-generador` — listado de TODAS las actas

Solo `ADMIN_ACTIVOS_TI` por defecto y requiere la capacidad `ACTAS_LISTAR`: el `ADMIN_SISTEMA` puede quitarla
(o darla) por rol o por usuario desde `/v1/permisos`. Sin ella responde `403`. Si no la tienes, no pintes la vista
(`GET /v1/permisos/mias`).

Query opcional: `q` (documento, nombre, consecutivo o nombre de archivo), `documento` (exacto), `tipoOperacion`,
`estado`, `desde`, `hasta` (ISO), `pagina` (1..), `limite` (1..100, por defecto 10).

Respuesta: `{ items: [{ id, nombreArchivo, estado, tipoActivo, tipoOperacion, consecutivo, version, sede, fecha, codigoOperacion, documentoColaborador, nombreColaborador, generadoPor, urlDescarga }], total, pagina, limite, totalPaginas }`.
`urlDescarga` es `null` mientras el acta no esté `LISTA`.

#### `GET /actas-generador/colaborador/:documento` — nombres de las actas de un colaborador

Mismo permiso (`ACTAS_LISTAR`). Úsalo al seleccionar un colaborador en el listado. Respuesta:
`{ documento, items: [{ id, nombreArchivo, tipoOperacion, fecha, urlDescarga }], total, pagina, limite, totalPaginas }` (solo actas `LISTA`).

#### Nombre de los PDF

Cada PDF se guarda como `<documento>-<consecutivo>.pdf` (ej. `1043136986-711.pdf`; `-V2`, `-V3`… si se regenera),
dentro de `actas/AAAA/MM/<asignacion|devolucion|cambio>/`. El documento sale de la BD (colaborador de la asignación), no
del cliente. `nombreArchivo` en las respuestas ya trae este valor.

#### `GET /actas-generador/:id/estado`

Consulta el estado de un acta sin volver a generarla (es lo que se usa para el polling). Mismo
shape de respuesta que `POST /generar` (ver arriba). `404` si el `id` no existe.

#### `GET /actas-generador/:id/archivo`

Descarga el PDF ya generado (no genera nada nuevo). Devuelve el binario con
`Content-Type: application/pdf` y `Content-Disposition: inline`. En el navegador, para
mostrarlo o descargarlo:

```js
// La sesión viaja en la cookie HttpOnly: el frontend nunca ve el JWT, solo pide enviarla.
const res = await fetch(`${BASE_URL}/actas-generador/${id}/archivo`, {
  credentials: 'include',
});
const blob = await res.blob();
const url = URL.createObjectURL(blob);
window.open(url); // o asignarlo a un <a download> / <iframe>
```
- `404` si el acta no existe, o si el archivo ya no está en el almacenamiento del servidor.
- **`409`** si el acta todavía está `PROCESANDO` (no llamar este endpoint hasta que
  `GET /:id/estado` devuelva `"LISTA"`) o si terminó en `"ERROR"` (el mensaje del `409` trae el
  detalle del fallo).

---

## 17. Catálogo de enums (valores exactos, sensibles a mayúsculas)

| Enum | Valores |
|---|---|
| `EstadoActivo` | `DISPONIBLE`, `ASIGNADO`, `EN_GARANTIA`, `DADO_DE_BAJA`, `EN_REVISION` |
| `EstadoLaboral` | `ACTIVO`, `INACTIVO` |
| `TipoAsignacion` | `PERMANENTE`, `TEMPORAL` |
| `TipoSolicitud` | `BAJA`, `DESCUENTO`, `REVISION`, `REPLAQUETEO` |
| `EstadoSolicitud` | `PENDIENTE`, `APROBADA_NIVEL_1`, `APROBADA`, `RECHAZADA` |
| `TipoMovimiento` | `ASIGNACION` (en la UI se rotula "Entrega"), `DEVOLUCION`, `CAMBIO` |
| `TipoAfectacion` (tipos de daño físico, `tiposDanio`) | `CARCASA_ROTA`, `DIADEMA_ROTA`, `CABLE_DETERIORADO`, `ALMOHADILLAS_DETERIORADAS`, `MICROFONO_DANADO`, `CONECTOR_DANADO`, `OTRO` |
| `FallaFuncional` (`fallasPrincipales`) | `NO_REPRODUCE_AUDIO`, `NO_FUNCIONA_MICROFONO`, `SIN_CONEXION`, `AUDIO_INTERMITENTE`, `MICROFONO_INTERMITENTE`, `CABLE_CONECTOR_DEFECTUOSO`, `NO_ENCIENDE_NO_DETECTADA`, `DANO_FISICO`, `OTRA_FALLA` |
| `MetodoConfirmacionIdentidad` (`metodoConfirmacion`) | `SERIAL`, `INSPECCION`, `OTRO_METODO` |
| `EstadoCasoUnidadAjena` | `ABIERTO`, `RESUELTO` |
| `ResolucionCasoUnidadAjena` | `DEVOLUCION_INCORRECTA_CONFIRMADA`, `INTERCAMBIO_ENTRE_EMPLEADOS`, `PRESTAMO_AUTORIZADO`, `ERROR_DE_CAPTURA`, `DATO_INCONSISTENTE` |
| `AccionPendiente` (`accionesPendientes`) | `REGISTRAR_NUEVA_PLACA` (solo `ADMIN_ACTIVOS_TI`), `VALIDAR_IDENTIDAD` (`TECNICO_II`, `ADMIN_ACTIVOS_TI`) |
| `EstadoIdentificacion` | `PENDIENTE`, `CONFIRMADA`, `DESCARTADA` |
| `EvidenciaIdentificacion` | `NO_CONCLUYENTE`, `SERIAL_NO_COINCIDE` |
| `RolNombre` | `ADMIN_SISTEMA`, `ADMIN_ACTIVOS_TI`, `TECNICO`, `TECNICO_II`, `INVITADO` |
| `ClasificacionMovimiento` (resultado de devolución, en vivo o por cruce empleados↔diademas) | `DEVOLUCION_OK`, `DANO_FISICO`, `DESGASTE_USO`, `DEFECTO`, `PERDIDA`, `SIN_DEVOLUCION`, `DESCUENTO_YA_REALIZADO`, `PENDIENTE_REVISION`, `DIADEMA_DIFERENTE`, `SIN_PLACA_CONFIRMADA`, `SIN_PLACA_NO_IDENTIFICADA` |
| `TipoActivoActa` (actas-generador) | `DIADEMA`, `PC`, `PANTALLA`, `OTRO` (hoy solo `DIADEMA` tiene generador implementado) |
| `TipoOperacionActa` (actas-generador) | `ASIGNACION`, `DEVOLUCION` |
| `EstadoActaDocumento` (actas-generador, campo `estado`) | `PROCESANDO`, `LISTA`, `ERROR` |
| `EstadoCargaHistorica` (carga histórica de diademas, campo `estado`) | `EN_ESPERA`, `EN_PROCESO`, `CARGADO`, `ERROR` |
| `EstadoLicencia` | `ACTIVA`, `VENCIDA`, `SUSPENDIDA`, `CANCELADA` |
| `TipoLicencia` | `USO`, `VOLUMEN`, `SERVICIO`, `OTRO` |

---

## 18. Flujo end-to-end recomendado: asignar una diadema con acta firmada

```
1. GET /empleados/buscar?q=nombre                → buscar y seleccionar el empleado receptor
2. GET /dispositivos/disponibles?q=LOGI               → elegir la unidad física disponible a entregar
3. POST /asignaciones                             → registra la asignación en el sistema
     { idActivo, idEmpleado, tipoAsignacion }
4. Capturar en el frontend (canvas) la firma de quien entrega y de quien recibe
5. POST /actas-generador/generar                  → genera el PDF oficial firmado
     { tipoActivo: "DIADEMA", tipoOperacion: "ASIGNACION", sede, idRegistro, fecha,
       activo: {...}, asignacion: { tipo }, empleadoEntrega, empleadoRecibe,
       firmaQuienEntrega, firmaQuienRecibe }
6. Usar la "urlDescarga" de la respuesta para mostrar/descargar el PDF al usuario
7. GET /dispositivos/estadisticas                     → refrescar las tarjetas del dashboard
```

> Este flujo es específico de diademas (paso 2 y 7 usan `/dispositivos`, no `/activos` — ver aviso
> en la sección 11). Cuando exista otra categoría con acta implementada, el mismo patrón usa
> `/activos/disponibles` y `/activos/estadisticas` en su lugar.

Para la devolución, el mismo patrón con `PATCH /asignaciones/:id/devolucion` (paso 3) y
`tipoOperacion: "DEVOLUCION"` (paso 5) — las firmas ahí son opcionales.

---

## 19. Estadísticas y Dashboard — `GET /estadisticas/*`

Todos los endpoints de estadísticas aceptan **filtros opcionales por query string** y están
disponibles para **cualquier usuario autenticado**.

### Filtros comunes (opcionales en todos los endpoints)

| Param | Tipo | Default | Descripción |
|---|---|---|---|
| `desde` | string (ISO) | hace 30 días | Fecha inicio del periodo |
| `hasta` | string (ISO) | hoy | Fecha fin del periodo |
| `idCategoriaActivo` | number | — | Filtrar por categoría |
| `idTipoActivo` | number | — | Filtrar por tipo de activo |
| `idArea` | number | — | Filtrar por área / campaña (asignaciones, empleados inactivos y estadísticas de activos) |
| `idSede` | number | — | Filtrar por sede del catálogo (ver «Filtro por sede» abajo) |
| `mesesHistorico` | number | 6 | Solo `/activos/:categoria/*`: meses completos a analizar (3-24) |
| `margenPct` | number | 10 | Solo `compras-recomendadas`: colchón de seguridad en % (0-100) |
| `pagina`, `limite` | number | 1 / 5 | Paginan las listas tabulares de la respuesta (ver sección 1.3); `limite` máx. 50 |

### Filtro por sede (`idSede`) y estadísticas por categoría de activos

Todos los endpoints de `/estadisticas` aceptan `idSede` (id de `GET /sedes`). Aplica a **asignaciones, empleados
inactivos, actas, dashboard y diademas**; inventario, garantías y solicitudes no tienen sede y lo ignoran. La sede del
colaborador es texto libre (viene de RRHH), así que el backend la cruza por código, nombre y **alias** de la sede:
si una sede muestra 0 colaboradores, falta registrar el alias en `/sedes` (ej. `CALLE 77`, `CRA 22`). `404` si `idSede` no existe.

Las estadísticas de activos son **por categoría** y se resuelven contra `categorias_activo`: `:categoria` es el id o el nombre
(`1`, `diademas`, `pc`, `pantallas`…). Una categoría nueva queda cubierta sin cambios de backend. `GET /estadisticas/activos/categorias`
devuelve `[{ id, clave, nombre }]` (usa `clave` en la URL); `404` si la categoría no existe. Aceptan además `mesesHistorico`
(3-24, default 6; meses **completos**), `idArea` (campaña) e `idSede`, y excluyen la carga histórica inicial para no distorsionar promedios.
Todas las respuestas traen `categoria: { id, clave, nombre }`.

| Endpoint | Para qué | Respuesta clave |
|---|---|---|
| `GET /estadisticas/activos/:categoria/asignaciones-por-mes` | mes con más asignaciones y promedio mensual | `{ categoria, sede, mesesAnalizados, promedioMensualAsignaciones, mesPico: { mes, asignadas, promedioDiario } \| null, porMes: [{ mes, asignadas, devueltasReutilizables, devueltasConNovedad, parcial }] }` |
| `GET /estadisticas/activos/:categoria/compras-recomendadas` (todos los roles, incluido `INVITADO`, solo lectura) | unidades y monto a pedir a compras | `{ categoria, supuestos, proximoMes, proximoSemestre, formula, nota }`; cada periodo trae `{ periodo, demandaProyectada, necesidadConMargen, ofertaEstimada, unidadesRecomendadas, montoRecomendado }` |
| `GET /estadisticas/activos/:categoria/retirados-por-campana` | campañas con más retirados que tuvieron activos de la categoría | `{ categoria, periodo, totalRetirados, campanas: [{ posicion, idArea, campana, retirados, retiradosConActivoPendiente, activosPendientesDevolucion, porcentaje }] }` |

Alias retrocompatibles (deprecados): `/estadisticas/diademas/{asignaciones-por-mes,compras-recomendadas,retirados-por-campana}`
= `/estadisticas/activos/diademas/...`. **Licencias** se sumarán bajo `/estadisticas/licencias/...` (ver `src/modules/estadisticas/README.md`).

- **Compras**: `comprar = máx(0, ceil(demanda × meses × (1 + margen) − (disponibles + reutilizables × meses)))`, con `margenPct`
  (0-100, default 10). Demanda = promedio mensual de asignaciones nuevas; reutilizables = devoluciones sin novedad que vuelven al
  stock. `montoRecomendado` = unidades × `supuestos.costoUnitario` (promedio de los activos de la categoría ingresados en 12 meses; `null` si no hay
  valores). **Con `idSede` no se descuenta el stock** (no tiene sede): `supuestos.stockDescontado=false` y la cifra puede sobrestimar. Mostrar
  siempre `supuestos` y `nota` junto al número: es una estimación, no considera pedidos en tránsito.
Ejemplos (datos reales de diademas):

```json
// GET /estadisticas/activos/diademas/asignaciones-por-mes?idSede=2&mesesHistorico=6
{ "categoria": { "id": 1, "clave": "diademas", "nombre": "Diademas" },
  "sede": { "id": 2, "codigo": "77-2", "nombre": "Calle 77 - 2" },
  "mesesAnalizados": 6, "promedioMensualAsignaciones": 4.8,
  "mesPico": { "mes": "2026-09", "asignadas": 26, "promedioDiario": 0.9 },
  "porMes": [ { "mes": "2026-09", "asignadas": 26, "devueltasReutilizables": 11, "devueltasConNovedad": 2, "parcial": false },
              { "mes": "2026-10", "asignadas": 5, "devueltasReutilizables": 1, "devueltasConNovedad": 0, "parcial": true } ] }

// GET /estadisticas/activos/diademas/compras-recomendadas?margenPct=15
{ "categoria": { "id": 1, "clave": "diademas", "nombre": "Diademas" }, "sede": null,
  "supuestos": { "mesesAnalizados": 6, "margenSeguridadPct": 15, "demandaMensualPromedio": 4.8, "reutilizablesMensualPromedio": 2.7,
                 "disponiblesActuales": 282, "stockDescontado": true, "costoUnitario": 103277.58, "origenCosto": "PROMEDIO_ULTIMOS_12_MESES" },
  "proximoMes": { "periodo": "2026-11", "demandaProyectada": 4.8, "necesidadConMargen": 5.5, "ofertaEstimada": 284.7, "unidadesRecomendadas": 0, "montoRecomendado": 0 },
  "proximoSemestre": { "periodo": "2026-11 a 2027-04", "demandaProyectada": 29, "necesidadConMargen": 33.4, "ofertaEstimada": 298, "unidadesRecomendadas": 0, "montoRecomendado": 0 },
  "formula": "...", "nota": "..." }

// GET /estadisticas/activos/diademas/retirados-por-campana?desde=2026-01-01
{ "categoria": { "id": 1, "clave": "diademas", "nombre": "Diademas" }, "sede": null,
  "periodo": { "desde": "2026-01-01", "hasta": "2026-10-11" }, "totalRetirados": 2303,
  "campanas": [ { "posicion": 1, "idArea": 27, "campana": "CLARO COLOMBIA", "retirados": 619, "retiradosConActivoPendiente": 193, "activosPendientesDevolucion": 202, "porcentaje": 26.9 } ] }
```

`campanas` (y las demás listas tabulares) llegan paginadas de 5 en 5 con su meta en `paginacion` (sección 1.3); `posicion` es global, no de la página.

Notas para la UI: `parcial: true` = mes en curso (no entra en promedios; píntalo distinto). `montoRecomendado` es `null` si no hay costos
cargados. Si `unidadesRecomendadas` es 0, muestra "Stock suficiente" y no 0 pesos a secas. Los montos están en la moneda del
`valorActivo` (hoy COP, sin formato: formatea en el cliente).

- **Retirados**: colaborador `INACTIVO` (no temporal) con fecha de desactivación en `desde`..`hasta` (default: últimos 180 días) que tuvo
  al menos un activo de la categoría. `activosPendientesDevolucion` = activos suyos aún sin devolver. Sin área → campaña `SIN CAMPAÑA`.

### `GET /estadisticas/dashboard` — Resumen principal

Una sola llamada que devuelve un resumen de **todas** las métricas clave. Ideal para la página
principal del frontend.

```
GET /estadisticas/dashboard
GET /estadisticas/dashboard?desde=2026-07-01&hasta=2026-09-30
```

```json
{
  "periodo": { "desde": "2026-08-22", "hasta": "2026-09-21" },
  "inventario": {
    "total": 3831,
    "disponibles": 194,
    "asignados": 3637,
    "enGarantia": 0,
    "dadosDeBaja": 0,
    "valorTotal": 383100000
  },
  "solicitudes": {
    "pendientes": { "bajas": 3, "descuentos": 5 },
    "resueltasPeriodo": { "aprobadas": 12, "rechazadas": 2 },
    "tasaAprobacion": 85.7,
    "tiempoPromedioResolucionDias": 3.2
  },
  "asignaciones": {
    "abiertas": 3637,
    "cerradasPeriodo": 142,
    "duracionPromedioDias": 45.6
  },
  "empleadosInactivos": {
    "conActivosPendientes": 15,
    "totalActivosPendientes": 23,
    "valorPendiente": 2300000
  },
  "garantias": {
    "activas": 120,
    "vencenEn30Dias": 15,
    "vencenEn60Dias": 30
  },
  "actas": {
    "generadasPeriodo": 284,
    "tasaExito": 98.2
  }
}
```

### `GET /estadisticas/inventario` — Inventario por estado/tipo/categoría

```
GET /estadisticas/inventario
GET /estadisticas/inventario?idCategoriaActivo=1
GET /estadisticas/inventario?idTipoActivo=2&agruparPor=tipoActivo
```

```json
{
  "total": 3831,
  "porEstado": [
    { "estado": "DISPONIBLE", "cantidad": 194, "porcentaje": 5.1 },
    { "estado": "ASIGNADO", "cantidad": 3637, "porcentaje": 94.9 },
    { "estado": "EN_GARANTIA", "cantidad": 0, "porcentaje": 0 },
    { "estado": "DADO_DE_BAJA", "cantidad": 0, "porcentaje": 0 }
  ],
  "porTipoActivo": [
    { "idTipoActivo": 2, "identificadorPadre": "LOGITECH", "marca": "LOGITECH", "modelo": null, "cantidad": 1424, "valorTotal": 141000000 },
    { "idTipoActivo": 3, "identificadorPadre": "JABRA", "marca": "JABRA", "modelo": null, "cantidad": 9, "valorTotal": 891000 }
  ],
  "porCategoria": [
    { "categoria": "Diademas", "cantidad": 3831, "valorTotal": 383100000 }
  ],
  "valorTotalInventario": 383100000
}
```

### `GET /estadisticas/solicitudes` — Bajas y descuentos

Este es el endpoint principal para **estadísticas de bajas pendientes**. Incluye conteos por
estado/tipo, tendencia mensual, tiempo promedio de resolución, valor total de descuentos y
detalle de las solicitudes pendientes.

```
GET /estadisticas/solicitudes
GET /estadisticas/solicitudes?desde=2026-07-01&hasta=2026-09-30
GET /estadisticas/solicitudes?tipoSolicitud=BAJA
```

```json
{
  "porEstado": {
    "PENDIENTE": 8,
    "APROBADA": 24,
    "RECHAZADA": 4
  },
  "porTipo": {
    "BAJA": { "total": 18, "pendientes": 3, "aprobadas": 14, "rechazadas": 1 },
    "DESCUENTO": { "total": 18, "pendientes": 5, "aprobadas": 10, "rechazadas": 3 }
  },
  "tendenciaMensual": [
    { "mes": "2026-07", "bajas": 5, "descuentos": 3, "aprobadas": 6, "rechazadas": 1 },
    { "mes": "2026-08", "bajas": 7, "descuentos": 4, "aprobadas": 8, "rechazadas": 2 },
    { "mes": "2026-09", "bajas": 6, "descuentos": 5, "aprobadas": 10, "rechazadas": 1 }
  ],
  "tiempoPromedioResolucionDias": 3.2,
  "valorTotalDescuentosAprobados": 4500000,
  "detallePendientes": [
    {
      "id": 15,
      "tipoSolicitud": "BAJA",
      "activo": { "numeroActivo": "1528-38059", "marca": "LOGITECH", "modelo": null },
      "solicitante": "tecnico@empresa.com",
      "fechaSolicitud": "2026-09-10T14:30:00.000Z",
      "diasPendiente": 11,
      "motivo": "Diadema con daño físico irreparable"
    }
  ]
}
```

### `GET /estadisticas/asignaciones` — Asignaciones y devoluciones

```
GET /estadisticas/asignaciones
GET /estadisticas/asignaciones?idArea=3
GET /estadisticas/asignaciones?desde=2026-08-01
```

```json
{
  "abiertas": 3637,
  "cerradasPeriodo": 142,
  "duracionPromedioDias": 45.6,
  "porTipoAsignacion": { "PERMANENTE": 3600, "TEMPORAL": 37 },
  "devoluciones": { "sinNovedad": 120, "conNovedad": 22 },
  "porArea": [
    { "area": "OPERACIONES", "asignacionesActivas": 2800 },
    { "area": "SOPORTE", "asignacionesActivas": 450 }
  ],
  "tendenciaMensual": [
    { "mes": "2026-07", "asignaciones": 45, "devoluciones": 38 },
    { "mes": "2026-08", "asignaciones": 52, "devoluciones": 41 },
    { "mes": "2026-09", "asignaciones": 30, "devoluciones": 25 }
  ]
}
```

### `GET /estadisticas/garantias` — Garantías activas y próximas a vencer

```
GET /estadisticas/garantias
GET /estadisticas/garantias?idTipoActivo=2
```

```json
{
  "activas": 120,
  "vencenEn30Dias": 15,
  "vencenEn60Dias": 30,
  "vencenEn90Dias": 45,
  "porTipoActivo": [
    { "idTipoActivo": 2, "identificadorPadre": "LOGITECH", "activas": 80, "vencenEn30Dias": 10 }
  ],
  "proximasAVencer": [
    {
      "numeroActivo": "1528-38059",
      "marca": "LOGITECH",
      "fechaFinGarantia": "2026-10-15T00:00:00.000Z",
      "diasRestantes": 24,
      "loteCompra": { "proveedor": "Logitech Corp", "numeroFactura": "F-00123" }
    }
  ]
}
```

### `GET /estadisticas/empleados-inactivos` — Empleados retirados con activos pendientes

No acepta filtros de fecha (siempre muestra el estado actual).

```
GET /estadisticas/empleados-inactivos
```

```json
{
  "totalEmpleadosInactivosConActivos": 15,
  "totalActivosPendientes": 23,
  "valorTotalPendiente": 2300000,
  "porArea": [
    { "area": "OPERACIONES", "empleados": 10, "activosPendientes": 15 },
    { "area": "SOPORTE", "empleados": 5, "activosPendientes": 8 }
  ],
  "diasPromedioDesdeDesactivacion": 45.3,
  "casosCriticos": [
    {
      "empleado": { "nombre": "Juan Perez", "identificacion": "12345" },
      "area": "OPERACIONES",
      "diasDesdeDesactivacion": 120,
      "activosPendientes": 3,
      "valorPendiente": 300000
    }
  ]
}
```

### `GET /estadisticas/actas` — Documentos PDF generados

```
GET /estadisticas/actas
GET /estadisticas/actas?desde=2026-07-01&hasta=2026-09-30
```

```json
{
  "totalGeneradas": 542,
  "porEstado": { "LISTA": 530, "ERROR": 12, "PROCESANDO": 0 },
  "tasaExito": 97.8,
  "porTipoOperacion": { "ASIGNACION": 280, "DEVOLUCION": 262 },
  "porTipoActivo": { "DIADEMA": 542 },
  "porSede": [
    { "sede": "772", "cantidad": 320 },
    { "sede": "773", "cantidad": 222 }
  ],
  "tendenciaMensual": [
    { "mes": "2026-07", "generadas": 180, "errores": 5 },
    { "mes": "2026-08", "generadas": 195, "errores": 4 },
    { "mes": "2026-09", "generadas": 167, "errores": 3 }
  ]
}
```

---

## 20. Dispositivos: diademas y YubiKey (`/dispositivos`)

> ⚠️ **Cambio que rompe compatibilidad (breaking change):** `/diademas` **ya no existe**. Todo lo que
> estaba bajo `/diademas` ahora está bajo **`/dispositivos`**, sin alias. Además, las capacidades de
> permiso `DIADEMAS_*` se renombraron a `DISPOSITIVOS_*` (ver 20.0.1).

API dedicada para inventario, consulta **y alta** de **diademas y YubiKey**. Sin `tipoDispositivo` opera
sobre diademas (categoría "Diademas", ID 1), así que el comportamiento anterior se conserva. Antes, dar
de alta una diadema pasaba por `POST /activos`; ya no — `/activos` rechaza estas categorías (ver aviso
en la sección 11) y la creación vive aquí.

### 20.0.1 Guía de migración para el frontend

**1. Cambiar la URL base** (mismo método, mismo body, mismo response):

| Antes | Ahora |
|---|---|
| `GET /diademas` | `GET /dispositivos` |
| `GET /diademas/disponibles` | `GET /dispositivos/disponibles` |
| `GET /diademas/estadisticas` | `GET /dispositivos/estadisticas` |
| `GET /diademas/plantilla` | `GET /dispositivos/plantilla` |
| `GET /diademas/:id` | `GET /dispositivos/:id` |
| `POST /diademas` | `POST /dispositivos` |
| `PATCH /diademas/:id` | `PATCH /dispositivos/:id` |
| `POST /diademas/lote` | `POST /dispositivos/lote` |
| `POST /diademas/importar` | `POST /dispositivos/importar` |
| `POST /diademas/carga-historica` | `POST /dispositivos/carga-historica` |
| `GET /diademas/carga-historica/:id` | `GET /dispositivos/carga-historica/:id` |
| `POST /diademas/:id/reaparicion` | `POST /dispositivos/:id/reaparicion` |

Un `GET /diademas` ahora responde `404`. Busca y reemplaza en el front todas las llamadas y rutas que
apunten a `/diademas` (incluye los textos de error del backend que ya mencionan `/dispositivos`).

**2. Renombrar las capacidades de permiso** (`GET /permisos`, `GET /auth/me`, gestión de roles y de
permisos denegados por usuario). La migración `20261104130000_permisos_dispositivos` conserva las
asignaciones existentes; solo cambia la clave:

| Antes | Ahora |
|---|---|
| `DIADEMAS_CREAR` | `DISPOSITIVOS_CREAR` |
| `DIADEMAS_IMPORTAR` | `DISPOSITIVOS_IMPORTAR` |
| `DIADEMAS_REPORTAR_REAPARICION` | `DISPOSITIVOS_REPORTAR_REAPARICION` |
| `DIADEMAS_CARGA_HISTORICA` | `DISPOSITIVOS_CARGA_HISTORICA` |

Cualquier `if (permisos.includes('DIADEMAS_CREAR'))` (mostrar/ocultar botones) debe usar la clave nueva.

**3. Agregar el selector de tipo** en las pantallas de inventario: un campo "Tipo de activo"
(`DIADEMA` | `YUBIKEY`), que viaja como `tipoDispositivo` (ver 20.0). Si no se envía, es `DIADEMA`.

**4. Actas:** al generar el PDF usa `tipoActivo: "YUBIKEY"` para una YubiKey y `"DIADEMA"` para una diadema
(`POST /actas-generador/generar`, sección 16.2).

**5. Flujo mínimo para empezar con YubiKey:**
1. Crear un tipo de activo en la categoría "YubiKey" (sección 9; marca `YUBICO`). El id de la categoría sale de `GET /categorias-activo`.
2. `POST /dispositivos` con `tipoDispositivo: "YUBIKEY"`, `numeroActivo: "EC-Y00001"`, `idTipoActivo`, `idSede`, `fechaIngreso`
   (o `POST /dispositivos/lote`, o `POST /dispositivos/importar` con el Excel).
3. `GET /dispositivos/disponibles?tipoDispositivo=YUBIKEY` para elegir la unidad al asignar.
4. `POST /asignaciones` con el `idActivo` (sin cambios), y `POST /actas-generador/generar` con `tipoActivo: "YUBIKEY"`.
5. Devolución, cambio, baja y reaparición usan los mismos endpoints de siempre (`/asignaciones/...`, `/solicitudes`, `POST /dispositivos/:id/reaparicion`).

### 20.0 YubiKey: mismo módulo, selector `tipoDispositivo`

Las **YubiKey** se gestionan con estos mismos endpoints y el mismo ciclo de vida (alta, asignación,
devolución, baja, reaparición) y la misma acta (IT-F-44 / IT-F-49). Se elige con el campo
**`tipoDispositivo`**: `DIADEMA` (por defecto, si se omite) o `YUBIKEY`.

| Dónde va | Endpoints |
|---|---|
| **Query** | `GET /dispositivos`, `GET /dispositivos/disponibles`, `GET /dispositivos/estadisticas` |
| **Body / formulario** | `POST /dispositivos`, `POST /dispositivos/lote`, `POST /dispositivos/importar` |
| **No lo necesitan** (trabajan por id y sirven para ambos tipos) | `GET /dispositivos/:id`, `PATCH /dispositivos/:id`, `POST /dispositivos/:id/reaparicion` |

- **Placa YubiKey:** formato obligatorio `EC-Y` + 5 dígitos (ej. `EC-Y00001`). Si no cumple: `400`
  (`La placa "X" no tiene el formato de YUBIKEY (EC-Y00000).`; en lote/Excel se listan todos los errores).
  Las diademas no tienen formato obligatorio.
- **Categoría:** las YubiKey viven en la categoría "YubiKey" (distinta a Diademas), así que un empleado
  puede tener **una diadema y una YubiKey** a la vez (la exclusividad es por categoría).
- **`idTipoActivo`:** debe pertenecer a la categoría YubiKey (crear antes con `POST /tipos-activo`, ej. marca `YUBICO`).
  En el Excel de carga masiva, si la columna `marca` va vacía se usa `YUBICO`.
- **Lote automático:** el nombre sale `LOTE-YUBIKEY-<año>-<nnn>`.
- **Acta:** al llamar `POST /actas-generador/generar` envía `tipoActivo: "YUBIKEY"` (en vez de `"DIADEMA"`); el PDF
  muestra `YUBIKEY` en la columna ELEMENTO. `tipoActivo` ahora acepta `DIADEMA` y `YUBIKEY` (más los reservados `PC`, `PANTALLA`, `OTRO` sin generador aún).
  Al aprobar una asignación temporal, el acta regenerada conserva el tipo de la original.
- **`/activos` rechaza YubiKey** igual que diademas (`400`, usar `/dispositivos`), y las excluye de sus listados.
- **Aún solo para diademas:** carga masiva de asignaciones temporales, carga histórica y los textos del cuestionario de devolución
  (siguen diciendo "diadema"; pendiente de definición de negocio).

> **Acceso lectura (GET):** Todos los roles autenticados.
> **Acceso escritura (POST):** Solo `ADMIN_ACTIVOS_TI` (permiso `DISPOSITIVOS_CREAR`/`DISPOSITIVOS_IMPORTAR`).
> La carga histórica (sección 20.7) es la excepción: solo `ADMIN_SISTEMA` la puede lanzar y ver su
> progreso (permiso `DISPOSITIVOS_CARGA_HISTORICA`).

### 20.1 Listar diademas

```
GET /dispositivos?estado=DISPONIBLE&q=LOGI&page=1&limit=20
```

| Parámetro | Tipo | Requerido | Descripción |
|-----------|------|-----------|-------------|
| `estado` | `EstadoActivo` | No | Filtrar por estado: `DISPONIBLE`, `ASIGNADO`, `EN_GARANTIA`, `DADO_DE_BAJA` |
| `q` | `string` | No | Búsqueda libre por número de activo, serial, marca o modelo |
| `idSede` | `number` | No | Solo las diademas de esa sede (id de `GET /sedes`) |
| `sinSede` | `boolean` | No | `true` = solo las que todavía no tienen sede |
| `custodio` | `string` | No | Busca por nombre o identificación del **custodio actual** (quien la tiene asignada ahora mismo, sin devolver). Nunca por historial — ver nota abajo |
| `page` | `number` | No | Página (default: 1) |
| `limit` | `number` | No | Elementos por página (default: 20, max: 100) |

> **`custodio` es el campo que alimenta la columna "Custodio / Ubicación" del inventario.** Cada
> item trae su `custodio` resuelto por el backend (`{ id, nombre }` o `null`) — el frontend **no
> tiene que reconstruir la relación** buscando la asignación por su cuenta. Se calcula a partir de
> la asignación **abierta** (`fechaDevolucion: null`) de esa diadema, nunca de la última asignación
> histórica: una diadema que Juan Pérez tuvo hace 3 meses y ya devolvió trae `custodio: null`
> (o el nombre de quien la tenga ahora), jamás "Juan Pérez".

```
GET /dispositivos?estado=ASIGNADO&custodio=Juan%20Perez&page=1&limit=20
```

**Response:**
```json
{
  "items": [
    {
      "id": 45,
      "numeroActivo": "DIA-000045",
      "serial": "SN-DIA-45",
      "marca": "LOGITECH",
      "modelo": "H390",
      "identificadorPadre": null,
      "estado": "ASIGNADO",
      "sede": { "id": 1, "codigo": "77-1", "nombre": "Calle 77 - 1" },
      "lote": { "id": 1, "nombre": "LOTE-DIADEMAS-2026-001", "numeroFactura": "F-00123", "fechaIngreso": "2026-09-17T00:00:00.000Z", "proveedor": { "id": 3, "nombre": "LOGITECH S.A." } },
      "custodio": { "id": 100, "nombre": "JUAN PEREZ" },
      "valorActivo": 150000,
      "fechaIngreso": "2026-07-15T10:00:00.000Z"
    }
  ],
  "pagination": { "page": 1, "limit": 20, "total": 3831, "totalPages": 192 }
}
```

> **Lote:** cada diadema trae `lote`, el lote con el que se anexó (`{ id, nombre, numeroFactura, fechaIngreso,
> proveedor: { id, nombre } }`), tanto en el listado como en `GET /dispositivos/:id`. Para mostrarlo basta `lote?.nombre`
> (ej. `LOTE-DIADEMAS-2026-001`, el que genera la carga por lote desde Excel). Es `null` si la diadema no tiene lote
> (por ejemplo, una dada de alta una a una sin `idLoteCompra`); `lote.nombre` también puede ser `null` en los lotes
> creados por `POST /dispositivos/lote`, que no lo autogenera.

### 20.2 Diademas disponibles

```
GET /dispositivos/disponibles?q=LOGI&idSede=1&page=1&limit=20
```

Solo retorna diademas con estado `DISPONIBLE`. `idSede` (opcional) limita a las de esa sede: es el stock disponible de la sede. Cada item incluye su `sede`.

### 20.3 Estadísticas de diademas

```
GET /dispositivos/estadisticas
```

**Response:**
```json
{
  "total": 3831,
  "disponibles": 1200,
  "asignados": 2500,
  "enGarantia": 80,
  "dadosDeBaja": 51,
  "valorTotal": 574650000
}
```

### 20.4 Obtener diadema por ID

```
GET /dispositivos/:id
```

**Response:**
```json
{
  "id": 45,
  "numeroActivo": "DIA-000045",
  "serial": "SN-DIA-45",
  "marca": "LOGITECH",
  "modelo": "H390",
  "identificadorPadre": null,
  "estado": "ASIGNADO",
  "sede": { "id": 1, "codigo": "77-1", "nombre": "Calle 77 - 1" },
  "lote": { "id": 1, "nombre": "LOTE-DIADEMAS-2026-001", "numeroFactura": "F-00123", "fechaIngreso": "2026-09-17T00:00:00.000Z", "proveedor": { "id": 3, "nombre": "LOGITECH S.A." } },
  "custodio": { "id": 100, "nombre": "Juan Pérez" },
  "valorActivo": 150000,
  "fechaIngreso": "2026-07-15T10:00:00.000Z",
  "asignacionActual": {
    "id": 12,
    "empleado": { "id": 100, "nombre": "Juan Pérez" }
  }
}
```
`custodio` es un atajo del mismo dato que ya trae `asignacionActual.empleado` (mismo `id`/`nombre`) —
se agrega aquí para que el detalle use el mismo campo `custodio` que el listado (sección 20.1), sin
que el frontend tenga que manejar dos formas distintas de leer "quién la tiene ahora".

### 20.5 Dar de alta una diadema individual

```
POST /dispositivos
Content-Type: application/json
```

Igual que el antiguo `POST /activos`, pero sin `idCategoriaActivo` (siempre Diademas):

```json
{
  "numeroActivo": "DIA-000026",
  "idTipoActivo": 10,
  "idSede": 1,
  "serial": "ABC123",
  "fechaIngreso": "2026-09-17",
  "valorActivo": 150000,
  "especificacionesTecnicas": {}
}
```
Queda en estado `DISPONIBLE`. Para una YubiKey agrega `"tipoDispositivo": "YUBIKEY"` y una placa `EC-Y00000`
(ver 20.0). `400` si `idTipoActivo` no existe o no pertenece a la categoría del dispositivo. **Response:** objeto `Activo` completo (mismo shape que devolvía `POST /activos`).

### Corregir placa, serial o valor de un activo

```
PATCH /dispositivos/:id        (diademas)
PATCH /activos/:id         (el resto de categorías; rechaza diademas con 404)
Content-Type: application/json
```

Para arreglar errores de digitación. **Roles:** solo `ADMIN_SISTEMA` y `ADMIN_ACTIVOS_TI` (capacidad `ACTIVOS_EDITAR`; los técnicos e `INVITADO` reciben `403`, y no se les puede conceder). Todos los campos son opcionales, pero hay que enviar al menos uno:

```json
{ "numeroActivo": "DIA-000026", "serial": "ABC123", "valorActivo": 150000, "idSede": 1 }
```

- Solo se aceptan esos campos; cualquier otro (`idEstado`, `idTipoActivo`, `idCategoriaActivo`, `fechaIngreso`...) responde `400`. El estado, el tipo y la categoría no se corrigen por aquí.
- `idSede` **solo sirve para completar** un activo que todavía no tiene sede. Si ya tiene una, cambiarla es un **traslado** y responde `400` (esa función se hará aparte).
- `numeroActivo` y `serial`: texto sin espacios sobrantes, no vacío. `400` si la placa o el serial ya los tiene **otro** activo (el serial se compara sin distinguir mayúsculas). `valorActivo`: número ≥ 0 con hasta 2 decimales.
- `400` si los valores enviados ya son los que tiene el activo, y `400` si el activo está **dado de baja** (definitivo, no se edita). `404` si no existe o es de otra categoría.
- Cada corrección queda en el historial del activo (`accion: "CORRECCION_DATOS"`) con el valor anterior y el nuevo de cada campo y el usuario que la hizo.
- Las actas ya generadas **no se regeneran**: conservan la placa y el valor que tenían al emitirse.
- Límite: 30 por minuto por IP.

**Response:** objeto `Activo` actualizado.

### 20.6 Dar de alta un lote de diademas

```
POST /dispositivos/lote
Content-Type: application/json
```

Igual que el antiguo `POST /activos/lote`, sin `idCategoriaActivo`. Da de alta un `LoteCompra` y
todas sus unidades de una sola vez; todas comparten `idTipoActivo` y `idSede`.

```json
{
  "idProveedor": 3,
  "numeroFactura": "F-00123",
  "fechaIngreso": "2026-09-17",
  "valorTotal": 1500000,
  "idTipoActivo": 10,
  "idSede": 1,
  "unidades": [
    { "numeroActivo": "DIA-000030" },
    { "numeroActivo": "DIA-000031", "serial": "XYZ987" }
  ]
}
```

### 20.7 Carga histórica de diademas desde Excel (multipart, asíncrona)

> Solo `ADMIN_SISTEMA` (permiso `DISPOSITIVOS_CARGA_HISTORICA`). Es la
> conciliación real ASIGNACION<->RETORNO de los Excel históricos viejos (varias sedes), NO el alta
> de inventario nuevo — para eso está `POST /dispositivos/importar`. Solo el admin puede **lanzar** la
> carga y **consultar** su progreso (`GET /dispositivos/carga-historica/:id`).

```
POST /dispositivos/carga-historica
Content-Type: multipart/form-data
```

| Campo | Tipo | Obligatorio | Descripción |
|---|---|---|---|
| `archivo` | file | sí | Excel `.xlsx`/`.xlsm` con hojas de ASIGNACION y RETORNO |
| `lote` | number | no (default `1`) | Número de `LoteCarga` destino. TODAS las unidades del archivo caen en ese lote, sin importar la sede (el lote además queda enlazado al proveedor `CARGA HISTÓRICA`, NIT `900.532.450-9`) |

La sede de cada activo se toma del texto de sede que trae el Excel, resuelto contra el catálogo (código o alias, sin distinguir mayúsculas ni tildes). Si un texto no coincide con ninguna sede, esos activos se cargan **sin sede** y quedan visibles con `GET /dispositivos?sinSede=true` para completarlos con `PATCH /dispositivos/:id`.

La respuesta es inmediata (no espera el procesamiento):

```json
{
  "id": 7,
  "numeroLote": 1,
  "nombreArchivo": "sedes-2026.xlsm",
  "estado": "EN_ESPERA",
  "mensajeError": null,
  "resumen": null,
  "rutasReporte": null,
  "fechaInicio": "2026-10-21T20:00:00.000Z",
  "fechaFin": null
}
```

El frontend hace **polling** sobre el estado hasta que salga de `EN_ESPERA`/`EN_PROCESO`:

```
GET /dispositivos/carga-historica/:id
```

```json
{
  "id": 7,
  "numeroLote": 1,
  "nombreArchivo": "sedes-2026.xlsm",
  "estado": "CARGADO",
  "mensajeError": null,
  "resumen": {
    "totalAsignaciones": 1200, "totalRetornos": 800, "conciliados": { "DEVOLUCION_OK": 700 },
    "creadas": 1180, "yaExistian": 20, "devoluciones": 790, "erroresPorFila": 0,
    "activosTotales": 1500, "activosPorEstado": { "DISPONIBLE": 900, "ASIGNADO": 400, "DADO_DE_BAJA": 200 }
  },
  "rutasReporte": { "detalle": "/var/lib/aqi-assesflow/storage/reportes/diademas/conciliacion-....csv" },
  "fechaInicio": "2026-10-21T20:00:00.000Z",
  "fechaFin": "2026-10-21T20:03:12.000Z"
}
```

Estados: `EN_ESPERA` → `EN_PROCESO` → `CARGADO` | `ERROR` (si falla, el detalle queda en
`mensajeError`). Misma lógica que el script `pnpm run import:historico-diademas` (este script es
un wrapper delgado del mismo servicio).

> Decisión de negocio: los casos irregulares históricos NO generan `Solicitud`; se fija el estado
> final del activo (`DISPONIBLE`/`DADO_DE_BAJA`/`EN_REVISION`) porque son hechos ya consumados.
> Correr dos veces los mismos archivos no duplica (idempotente por cédula+placa+fecha).

### 20.8 Reaparición de una diadema que se daba por perdida

> Solo `TECNICO_II` y `ADMIN_ACTIVOS_TI` (permiso `DISPOSITIVOS_REPORTAR_REAPARICION`); el `TECNICO` recibe 403 y no debe ver la acción.

```
POST /dispositivos/:id/reaparicion
Content-Type: application/json
```

Para cuando una unidad que se daba por perdida aparece físicamente. Aplica a dos casos: la unidad
ya está `DADO_DE_BAJA`, o está `EN_REVISION` con su `BAJA` todavía sin decisión final. Cualquier
otro estado responde `400`. Es siempre la **misma fila** (misma unidad física, conserva su
historial); ya no se crea una fila nueva.

**Body:**
```json
{ "funcional": true, "motivo": "Apareció en bodega" }
```

| Campo | Tipo | Requerido | Descripción |
|---|---|---|---|
| `funcional` | boolean | Sí | Evaluación física de la unidad reaparecida |
| `nuevaPlaca` | string | No | **Solo `ADMIN_ACTIVOS_TI`** (`403` para otro rol). Si ya tiene la placa: nueva, o la misma de la unidad. Sin ella se crea la solicitud de replaqueteo |
| `motivo` | string | No | Texto libre |

**`funcional: true` sin `nuevaPlaca` (lo normal):**
- Se crea una solicitud `REPLAQUETEO` `PENDIENTE` (sección 13). La unidad queda como estaba
  (`DADO_DE_BAJA`, o `EN_REVISION`) hasta que `ADMIN_ACTIVOS_TI` la apruebe con la placa que
  entregue el área.
- Si había una `BAJA` sin decisión final, se **rechaza automáticamente** («la unidad reapareció»).
  Los `DESCUENTO` no se tocan: se listan en `descuentosPendientes` para que quien decide los revise.
- `400` si ya hay un replaqueteo pendiente de esa unidad (en ese caso no se cancela nada).

**`funcional: true` con `nuevaPlaca` (administrador con la placa a la mano):** se aprueba en el
acto: la unidad queda `DISPONIBLE` con esa placa (se reactiva si estaba `DADO_DE_BAJA`) y la
solicitud queda `APROBADA`. `400` si la placa la usa otro activo.

**Response (`funcional: true`):**
```json
{
  "activo": { "id": 7857, "numeroActivo": "DIA-001", "...": "..." },
  "solicitud": { "id": 52, "tipoSolicitud": "REPLAQUETEO", "estadoSolicitud": "PENDIENTE", "placaAnterior": "DIA-001", "placaNueva": null },
  "bajasCanceladas": [48],
  "descuentosPendientes": [49],
  "mensaje": "Reaparición registrada: queda pendiente la placa. ADMIN_ACTIVOS_TI la registra al aprobar la solicitud de replaqueteo."
}
```

**`funcional: false`:** se confirma la baja, sin solicitud ni cambio de estado.
```json
{ "activo": { "id": 7857, "numeroActivo": "DIA-001", "...": "..." }, "solicitud": null, "bajasCanceladas": [], "descuentosPendientes": [], "mensaje": "Reaparición registrada: la unidad no es funcional, se confirma la baja (sin cambios de estado)." }
```

> Las reapariciones anteriores a este cambio crearon una fila nueva enlazada en la tabla
> `replaqueteos_activo`; esos registros se conservan, pero ya no se crean nuevos.

### 20.9 Descargar la plantilla oficial de Excel

```
GET /dispositivos/plantilla
```

Roles: cualquiera autenticado. Devuelve el binario del archivo (`Content-Type:
application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`, `Content-Disposition: attachment;
filename="plantilla-carga-diademas.xlsx"`) — igual que la descarga de un acta (sección 16.2.1), no JSON.
En el navegador:

```js
const res = await fetch(`${BASE_URL}/dispositivos/plantilla`, { credentials: 'include' });
const blob = await res.blob();
const url = URL.createObjectURL(blob);
const a = document.createElement('a');
a.href = url;
a.download = 'plantilla-carga-diademas.xlsx';
a.click();
```

El archivo trae dos hojas:
- **"Datos"** — la que se llena y se vuelve a subir. Encabezado fijo (no renombrar):
  `numero_activo | marca | modelo | serial | valor_unitario`.
- **"Instrucciones"** — qué es obligatorio y qué significa cada columna (para que el usuario final la lea en Excel, no hace falta traducirla en el frontend).

| Columna | Obligatoria | Descripción |
|---|---|---|
| `numero_activo` | Sí | Placa única. No puede repetirse en el archivo ni existir ya en el sistema. |
| `marca` | Sí | Ej. `LOGITECH`. |
| `modelo` | No | Ej. `H390`. Si se deja vacío, el tipo de activo se agrupa solo por marca. |
| `serial` | No | Si se informa, debe ser único (ni repetido en el archivo ni ya existente). |
| `valor_unitario` | No | Solo números, sin separador de miles ni símbolo de moneda. |

Cada fila es una unidad física distinta. El proveedor, la factura y la fecha de ingreso **no van en el
Excel** — se mandan como campos del formulario al subir el archivo (sección 20.10).

### 20.10 Carga masiva de diademas nuevas (sube el Excel ya lleno)

```
POST /dispositivos/importar
Content-Type: multipart/form-data
```

Roles: `ADMIN_ACTIVOS_TI`. Recibe el archivo lleno con la plantilla de 20.9 **y crea automáticamente
el lote de compra** (no hay que crear el lote a mano antes) — todas las unidades del archivo quedan
en un solo `LoteCompra`, con nombre autogenerado tipo `LOTE-DIADEMAS-2026-001` (consecutivo por
categoría + año, nunca se repite).

**Campos del formulario (multipart, junto al archivo):**

| Campo | Tipo | Requerido | Descripción |
|---|---|---|---|
| `archivo` | file (.xlsx) | **Sí** | El Excel lleno con la hoja "Datos" de la plantilla. Máximo 5MB. |
| `idProveedor` | number | Sí | Id de un proveedor existente (`GET /proveedores`). |
| `idSede` | number | **Sí** | Sede de **todas** las unidades del archivo (id de `GET /sedes`: 77-1, 77-2 o TOBERIN). Se elige en el formulario, no va en el Excel: **un archivo por sede**. |
| `ordenCompra` | string | No | — |
| `numeroFactura` | string | No | — |
| `fechaIngreso` | string (ISO) | Sí | Fecha de ingreso compartida por todas las unidades del lote. |
| `fechaInicioGarantia` | string (ISO) | No | — |
| `fechaFinGarantia` | string (ISO) | No | — |

```js
const form = new FormData();
form.append('archivo', archivoSeleccionado); // el File del <input type="file">
form.append('idProveedor', '3');
form.append('idSede', '1'); // id de la sede elegida en el selector (GET /sedes)
form.append('fechaIngreso', '2026-09-28');
form.append('numeroFactura', 'F-00456');

const res = await fetch(`${BASE_URL}/dispositivos/importar`, {
  method: 'POST',
  credentials: 'include',
  body: form, // NUNCA fijar Content-Type manualmente: el navegador pone el boundary correcto
});
```

**Qué hace el backend con el archivo (todo dentro de una transacción, todo o nada):**
1. Valida que el proveedor exista.
2. Lee la hoja "Datos" y valida **todas** las filas antes de tocar la base de datos: campos
   obligatorios, placas y seriales duplicados dentro del archivo, placas y seriales que ya existen
   en el sistema, `valor_unitario` no numérico.
3. Si hay **cualquier** error, no se crea nada (ni el lote ni un solo activo) y responde `400` con
   el detalle fila por fila (ver abajo).
4. Si todo es válido: crea el `LoteCompra` (nombre autogenerado), resuelve/crea un `TipoActivo` por
   cada combinación marca+modelo distinta que traiga el archivo (no hace falta crearlos antes), y
   crea cada `Activo` en estado `DISPONIBLE` con `idLoteCompra` apuntando al lote nuevo.

**Response 201 (éxito):**
```json
{
  "lote": {
    "id": 14,
    "nombre": "LOTE-DIADEMAS-2026-003",
    "idProveedor": 3,
    "numeroFactura": "F-00456",
    "fechaIngreso": "2026-09-28T00:00:00.000Z",
    "valorTotal": 115000,
    "cantidadActivos": 2
  },
  "activos": [
    { "id": 26761, "numeroActivo": "DIA-000201", "serial": "SN-1", "valorActivo": 55000 },
    { "id": 26762, "numeroActivo": "DIA-000202", "serial": null, "valorActivo": 60000 }
  ]
}
```

**Response 400 (archivo con errores — no se creó nada):**
```json
{
  "statusCode": 400,
  "message": "El archivo tiene 2 error(es). No se cargó ningún registro (todo o nada).",
  "errores": [
    { "fila": 3, "columna": "numero_activo", "mensaje": "Campo obligatorio vacío." },
    { "fila": 5, "columna": "numero_activo", "mensaje": "La placa \"DIA-000199\" ya existe en el sistema." }
  ]
}
```
`fila` es el número de fila real en Excel (la fila 1 es el encabezado, los datos empiezan en la 2).
Usa `fila`+`columna` para resaltar la celda exacta en la UI si tu grilla lo permite; si no, basta con
listar los errores en una tabla.

**Otros errores posibles:**
- `400` — `"El archivo debe ser un Excel (.xlsx)."` (extensión o `Content-Type` inválido)
- `400` — `"Debes adjuntar el archivo Excel en el campo \"archivo\"."` (no se envió el file)
- `400` — `"No existe el proveedor con id ...".`
- `400` — `"El archivo no contiene filas de datos..."` (solo encabezado o vacío)
- `413` — archivo mayor a 5MB

---

## 20b. Bloqueo temporal al asignar (estilo "asiento de cine")

Cuando un técnico elige una diadema/YubiKey para asignarla, se **bloquea 5 minutos** para los demás.
Varias personas pueden ver la misma unidad en la lista; la primera que la selecciona se la queda.

| Endpoint | Qué hace |
|---|---|
| `POST /reservas-activo/:idActivo` | Bloquea el activo 5 min. Llamarlo otra vez (el mismo usuario) **renueva** los 5 min. Responde `200 { idActivo, expiraEn, segundosRestantes }`. |
| `DELETE /reservas-activo/:idActivo` | Libera el bloqueo propio (cancelar / cerrar el formulario). Idempotente; no toca el de otro. |

Permiso: `ASIGNACIONES_CREAR` (roles técnico, técnico II, admin activos TI).

**Errores 409** (siempre mostrar el mensaje y refrescar la lista):
- `code: "ACTIVO_RESERVADO"` → `{ message, reservadoPor, expiraEn }`: otro técnico la tiene bloqueada.
- Activo ya no disponible, o `POST /asignaciones` / `POST /asignaciones/:id/cambio` con
  "El activo ya fue asignado por otro usuario" (dos personas confirmaron a la vez; gana una).

**`GET /dispositivos/disponibles`** ahora trae por cada item:
`bloqueada` (true = la tiene OTRO, deshabilitarla), `reservadaPorMi` y `reserva: { reservadoPor, expiraEn } | null`.
No se ocultan: pintarlas deshabilitadas con "Siendo asignada por X".

**Tiempo real (WebSocket)** — mismo socket de notificaciones (namespace `/notificaciones`, cookie de sesión).
Evento `dispositivo:disponibilidad` para técnico, técnico II y admin activos TI:

```json
{ "idActivo": 12, "accion": "RESERVADA", "idUsuario": 5, "reservadoPor": "Ana Pérez", "expiraEn": "2026-11-07T15:05:00.000Z" }
{ "idActivo": 12, "accion": "LIBERADA" }
{ "idActivo": 12, "accion": "ASIGNADA" }
```
- `RESERVADA`: si `idUsuario` no es el tuyo, deshabilita la unidad con "Siendo asignada por X" hasta `expiraEn`.
- `LIBERADA`: vuelve a ser seleccionable. `ASIGNADA`: quítala de la lista (también cuando entra por carga masiva temporal).
- **No hay evento cuando el bloqueo vence solo**: el front debe tratar como libre una reserva cuyo `expiraEn` ya pasó.
- Al (re)conectar el socket, recarga `GET /dispositivos/disponibles` por si se perdieron eventos. Mantén un refresco lento (~30 s) como respaldo.
- La carga masiva temporal responde 409 `ACTIVO_RESERVADO` (con `placas`) si alguna diadema está bloqueada por otro técnico.

**Flujo recomendado en el front**
1. Al seleccionar la unidad → `POST /reservas-activo/:id`. Si 409, avisar y recargar la lista.
2. Mostrar cuenta regresiva con `expiraEn`; renovar (mismo POST) cuando falten ~60 s si el formulario sigue abierto.
3. Confirmar con `POST /asignaciones` (consume el bloqueo solo). Si se cancela o se cambia de unidad → `DELETE`.
4. Si cierra la pestaña sin liberar, el bloqueo vence solo a los 5 min.
5. Escuchar `dispositivo:disponibilidad` para ver bloqueos al instante (arriba); el refresco periódico queda de respaldo.

---

## 20c. Actualización automática de pantallas (WebSocket `datos:actualizado`)

Para no recargar la página: **cada POST/PUT/PATCH/DELETE que termina bien** avisa por el socket de
notificaciones (`/notificaciones`, cookie de sesión) a todos los usuarios conectados. El aviso **no trae
datos** (cada usuario sigue viendo solo lo que su rol permite): dice qué cambió para que el front vuelva
a pedir el GET que tenga en pantalla.

```json
{ "recurso": "asignaciones", "recursos": ["asignaciones","dispositivos","activos","empleados","actas","solicitudes","historial-activos","estadisticas","sedes"],
  "metodo": "POST", "idUsuario": 5, "fecha": "2026-11-07T15:00:00.000Z" }
```

- `recurso` = primer segmento de la ruta (`/api/v1/<recurso>/...`). `recursos` = todo lo que quedó desactualizado
  (incluye `recurso` y los relacionados: asignar una diadema también cambia dispositivos, estadísticas, etc.).
- Ráfagas (cargas masivas, varias operaciones seguidas) se agrupan en **un solo aviso** (~300 ms).
- `idUsuario` es quien hizo el cambio: puede ignorarse si la pantalla ya se actualizó con la respuesta del propio POST.
- No avisan: `auth`, `profile`, `health`, `notificaciones` y `reservas-activo` (esas tienen sus eventos propios, ver 20b).
- **No avisan los cambios hechos por tareas internas** (sincronización de empleados, cron de licencias, carga histórica
  en segundo plano): ahí sigue haciendo falta recargar o un refresco periódico.

**Implementación sugerida (React Query / SWR)**
```ts
socket.on('datos:actualizado', ({ recursos }) => {
  recursos.forEach((r) => queryClient.invalidateQueries({ queryKey: [r] })); // la clave debe empezar por el recurso
});
socket.on('connect', () => queryClient.invalidateQueries()); // al reconectar se pudieron perder avisos
```

---

## 21. Licencias (API dedicada)

API para gestión de licencias de software: inventario, consumos, renovaciones y costos.
Es un dominio **totalmente independiente** de diademas/activos físicos: no genera actas ni
usa el flujo de asignaciones.

> **CRUD, estado, consumo (escritura) y renovaciones:** Solo `ADMIN_ACTIVOS_TI` y `ADMIN_SISTEMA`.
> **Lectura (GET):** Todos los roles autenticados, incluido `INVITADO`.

### 21.1 Crear licencia

```
POST /licencias
Content-Type: application/json
```

**Body:**
```json
{
  "producto": "Microsoft 365 Business Standard",
  "fabricante": "Microsoft",
  "tipoLicencia": "VOLUMEN",
  "cantidadAdquirida": 50,
  "fechaAdquisicion": "2026-01-15",
  "fechaVencimiento": "2027-01-15",
  "costo": 12500000,
  "costoRenovacion": 12500000,
  "idAreaResponsable": 1,
  "idCampanaResponsable": 3,
  "campanaResponsable": "Campaña Operaciones 2026",
  "idProveedor": 2,
  "renovable": true,
  "observaciones": "Licencia para equipo de operaciones"
}
```

Todos los campos de campaña/área/proveedor son opcionales.

- `idCampanaResponsable`: id de una campaña ya existente en el catálogo (`GET /licencias/campanas`).
- `campanaResponsable`: **deprecado**, string libre. Si se envía y no se envía `idCampanaResponsable`,
  el backend resuelve o crea la campaña automáticamente por nombre (find-or-create) y la usa como
  `idCampanaResponsable`. Se mantiene solo por compatibilidad; usar `idCampanaResponsable` cuando
  la campaña ya exista.
- `idProveedor`: id de un proveedor del catálogo `GET /proveedores` (rol `ADMIN_ACTIVOS_TI` para crearlos).
  `fabricante` sigue siendo un campo de texto independiente (ej. "Microsoft" como fabricante,
  el revendedor como `idProveedor`).

**Response:** Objeto `Licencia` completo, con `areaResponsable`, `campanaResponsableRel` y
`proveedor` incluidos (objetos `{ id, nombre, ... }` o `null`).

### 21.2 Listar licencias

```
GET /licencias?estado=ACTIVA&q=microsoft&page=1&limit=20
```

| Parámetro | Tipo | Requerido | Descripción |
|-----------|------|-----------|-------------|
| `estado` | `EstadoLicencia` | No | `ACTIVA`, `VENCIDA`, `SUSPENDIDA`, `CANCELADA` |
| `q` | `string` | No | Búsqueda por producto, fabricante, campaña o proveedor |
| `page` | `number` | No | Página (default: 1) |
| `limit` | `number` | No | Elementos por página (default: 20, max: 100) |

Todos los parámetros se validan (`ValidationPipe` + DTO): un `estado` fuera del enum, o un
`page`/`limit` no numérico o fuera de rango, responde `400` en vez de ignorarse silenciosamente.

**Response:**
```json
{
  "items": [
    {
      "id": 1,
      "producto": "Microsoft 365 Business Standard",
      "fabricante": "Microsoft",
      "tipoLicencia": "VOLUMEN",
      "cantidadAdquirida": 50,
      "cantidadUtilizada": 35,
      "cantidadDisponible": 15,
      "estado": "ACTIVA",
      "fechaAdquisicion": "2026-01-15T00:00:00.000Z",
      "fechaVencimiento": "2027-01-15T00:00:00.000Z",
      "costo": 12500000,
      "costoRenovacion": 12500000,
      "areaResponsable": "Operaciones",
      "campanaResponsable": "Campaña Operaciones 2026",
      "proveedor": "Microsoft LATAM",
      "renovable": true
    }
  ],
  "pagination": { "page": 1, "limit": 20, "total": 3, "totalPages": 1 }
}
```

### 21.3 Obtener licencia por ID

```
GET /licencias/:id
```

Retorna la licencia con sus **consumos activos** (`consumosActivos`) y `renovaciones`
históricas. Para el histórico completo de consumos (incluidos los liberados), usar
`GET /licencias/:id/consumo` (21.6).

### 21.4 Actualizar licencia

```
PATCH /licencias/:id
Content-Type: application/json
```

**Body (parcial):** mismos campos que la creación (21.1), todos opcionales. No incluye
`estado` (usar 21.5) ni `cantidadAdquirida`/`fechaAdquisicion` (inmutables tras crear).

```json
{
  "costoRenovacion": 13000000,
  "observaciones": "Actualización de precio"
}
```

### 21.5 Cambiar estado

```
PATCH /licencias/:id/estado
Content-Type: application/json
```

**Body:**
```json
{ "estado": "SUSPENDIDA", "observaciones": "Pendiente de pago" }
```

`estado` acepta `ACTIVA`, `SUSPENDIDA` o `CANCELADA`. **No acepta `VENCIDA`**: ese estado lo
fija únicamente el cron diario (`LicenciasVencimientosTask`) a partir de `fechaVencimiento`.

### 21.6 Listar consumos de una licencia

```
GET /licencias/:id/consumo?activo=true&page=1&limit=20
```

| Parámetro | Tipo | Requerido | Descripción |
|-----------|------|-----------|-------------|
| `activo` | `boolean` | No | `true` = solo activos, `false` = solo liberados. Si se omite, trae ambos (histórico completo). |
| `page` / `limit` | `number` | No | Paginado (default 1 / 20, max 100) |

**Response:**
```json
{
  "items": [
    {
      "id": 1,
      "empleado": { "id": 100, "nombre": "Juan Pérez", "identificacion": "1234567890" },
      "activo": true,
      "fechaAsignacion": "2026-09-22T14:30:00.000Z",
      "fechaLiberacion": null,
      "observaciones": "Asignación para campaña 2026"
    }
  ],
  "pagination": { "page": 1, "limit": 20, "total": 1, "totalPages": 1 }
}
```

### 21.7 Registrar consumo de licencia (asignar a empleado)

```
POST /licencias/:id/consumo
Content-Type: application/json
```

**Body:**
```json
{
  "idEmpleado": 100,
  "observaciones": "Asignación para campaña 2026"
}
```

**Validaciones (atómicas, sin condición de carrera):**
- La licencia debe estar en estado `ACTIVA`.
- Debe haber licencias disponibles (`cantidadUtilizada < cantidadAdquirida`) — verificado y
  reservado dentro de la misma transacción que el incremento del contador, así que dos
  requests concurrentes por el último cupo no pueden pasar ambas.
- El empleado no debe tener ya una licencia **activa** del mismo producto. Si el empleado
  tuvo esta licencia antes y la liberó, se reactiva su consumo anterior (no se crea uno nuevo).

**Response:** objeto `ConsumoLicencia` con el `empleado` incluido.

### 21.8 Editar observaciones de un consumo

```
PATCH /licencias/:id/consumo/:consumoId
Content-Type: application/json
```

**Body:** `{ "observaciones": "texto actualizado" }`

### 21.9 Liberar consumo de licencia (desasignar de empleado)

```
DELETE /licencias/:id/consumo/:consumoId
```

Libera el cupo (`cantidadUtilizada` -1, nunca por debajo de 0). El empleado puede volver a
recibir la misma licencia más adelante (21.7 reactiva en vez de fallar).

### 21.10 Renovar licencia

```
POST /licencias/:id/renovar
Content-Type: application/json
```

**Body:**
```json
{
  "costoRenovacion": 13000000,
  "fechaVencimientoNueva": "2028-01-15",
  "observaciones": "Renovación anual"
}
```

**Validaciones:**
- La licencia debe tener `renovable: true`.
- La licencia no puede estar `CANCELADA`.
- `fechaVencimientoNueva` debe ser posterior a la fecha de vencimiento actual (o a hoy, si ya venció).

**Efecto:** registra la renovación en `renovaciones_licencias`, actualiza `fechaVencimiento`,
`costoRenovacion` y **suma** `costoRenovacion` al `costo` total de la licencia (antes se perdía:
los reportes de costos nunca reflejaban el dinero de las renovaciones). `estado` vuelve a `ACTIVA`.

**Response:**
```json
{
  "renovacion": { "id": 1, "idLicencia": 1, "costoRenovacion": 13000000, "fechaVencimientoNueva": "2028-01-15T00:00:00.000Z", "..." : "..." },
  "licencia": { "id": 1, "costo": 25500000, "fechaVencimiento": "2028-01-15T00:00:00.000Z", "..." : "..." }
}
```

### 21.11 Catálogo de campañas

```
GET /licencias/campanas
```

Campañas que tienen al menos una licencia asociada, con su costo total. Se pueblan por
find-or-create al crear/actualizar una licencia con `campanaResponsable` (21.1/21.4).

```json
[{ "id": 3, "nombre": "Campaña Operaciones 2026", "totalLicencias": 4, "costoTotal": 37500000 }]
```

### 21.12 Catálogo de áreas con licencias

```
GET /licencias/areas
```

Igual que 21.11, pero sobre `Area` (el catálogo completo de áreas está en `GET /areas`).

```json
[{ "id": 1, "nombre": "Operaciones", "totalLicencias": 2, "costoTotal": 12500000 }]
```

### 21.13 Estadísticas de licencias

```
GET /licencias/estadisticas
```

`vencidas` y `proximasAVencer` se calculan a partir de `fechaVencimiento` (no dependen de que
el cron ya haya corrido). `totalDisponibles` = `totalAdquiridas` - `totalUtilizadas`.

**Response:**
```json
{
  "total": 3,
  "activas": 2,
  "vencidas": 1,
  "suspendidas": 0,
  "canceladas": 0,
  "proximasAVencer": 1,
  "totalAdquiridas": 65,
  "totalUtilizadas": 50,
  "totalDisponibles": 15,
  "costoTotal": 37500000,
  "costoPorCampana": { "Campaña Operaciones 2026": 12500000, "Campaña Soporte 2026": 25000000 },
  "costoPorArea": { "Operaciones": 12500000, "Soporte TI": 25000000 }
}
```

### 21.14 Licencias próximas a vencer

```
GET /licencias/proximas-vencer?dias=30
```

| Parámetro | Tipo | Requerido | Descripción |
|-----------|------|-----------|-------------|
| `dias` | `number` | No | Días de anticipación (default: 30) |

Ventana cerrada `[hoy, hoy + dias]`: ya no incluye licencias que ya vencieron.

### 21.15 Costos de licencias

```
GET /licencias/costos?agrupacion=producto&desde=2026-01-01&hasta=2026-12-31
```

| Parámetro | Tipo | Requerido | Descripción |
|-----------|------|-----------|-------------|
| `agrupacion` | `campana`\|`area`\|`producto`\|`proveedor`\|`periodo` | No | Si se omite, la respuesta incluye las 5 agrupaciones |
| `desde` / `hasta` | `string` (ISO 8601) | No | Filtra por `fechaAdquisicion` |

`porProveedor` usa el proveedor real (`idProveedor`) cuando existe; si una licencia no tiene
proveedor asignado, cae a `fabricante`. `porPeriodo` agrupa por mes (`YYYY-MM`) de `fechaAdquisicion`.
Todas las agregaciones se calculan en PostgreSQL (`groupBy`/`$queryRaw`), no en memoria.

**Response (sin `agrupacion`, todas las dimensiones):**
```json
{
  "totalGeneral": 37500000,
  "porCampana": { "Campaña Operaciones 2026": 12500000, "Campaña Soporte 2026": 25000000 },
  "porArea": { "Operaciones": 12500000, "Soporte TI": 25000000 },
  "porProducto": { "Microsoft 365 Business Standard": 25000000, "Adobe Creative Cloud": 12500000 },
  "porProveedor": { "Microsoft LATAM": 25000000, "Adobe": 12500000 },
  "porPeriodo": { "2026-01": 20000000, "2026-06": 17500000 }
}
```

---

## 22. Swagger UI (Documentación interactiva)

El backend expone Swagger UI en:

```
http://localhost:3001/api/docs
```

> **En producción Swagger está apagado.** `/api/docs` y su JSON solo se sirven si
> `NODE_ENV` no es `production`, o si se define `ENABLE_SWAGGER=true` en el servidor. En un
> despliegue normal ambos devuelven `404`.

Allí puedes:
- Ver todos los endpoints disponibles con sus parámetros.
- Probar requests directamente desde el navegador.
- Ver los DTOs de request/response documentados.
- Copiar ejemplos de cURL.

> **Nota:** para autenticarte en Swagger, primero haz login vía `POST /auth/login` y copia el
> valor de la cookie `aqi_access_token` desde las DevTools del navegador (Application → Cookies).
> Luego en Swagger, haz clic en "Authorize" y pega el token.

---

## 23. Health check

```
GET /api/v1/health
```

**Público** (no requiere cookie ni token), pensado para el orquestador y los monitores. No
expone datos de negocio: solo confirma que el proceso está respondiendo.

```json
{
  "status": "ok",
  "timestamp": "2026-10-03T17:20:02.606Z"
}
```

> Ojo con la ruta: es `/api/v1/health`, no `/api/health` (prefijo global `api` + versionado por
> URL). El `healthcheck` de `docker-compose.yml` apunta a esta.

---

## 21. Carga masiva de asignaciones temporales (`/api/v1/asignaciones-temporales/carga-masiva`)

Un formador recibe un grupo de diademas de una campaña nueva. La carga (`TMP-AAAA-NNNN`) agrupa y traza las asignaciones; **cada asesor tiene su propia acta IT-F-44** (la misma de la asignación individual, marcada TEMPORAL), con la firma digital del asesor. Roles: `TECNICO`, `TECNICO_II`, `ADMIN_ACTIVOS_TI` (consultas también `ADMIN_SISTEMA`). Campaña = `Area` (`GET /areas`; la tabla se llena desde la columna `Cliente` de la base de empleados: CLARO COLOMBIA, SANITAS…). El formador se identifica por cédula + nombre (no necesita ser usuario del sistema).

| Paso | Endpoint | Notas |
|---|---|---|
| Plantilla | `GET /plantilla` | `.xlsx` con columnas **Documento, Nombre, Placa activo** (sin columna de firma) |
| Validar | `POST /validar` (multipart: `archivo` .xlsx ≤5MB, `idArea`, `cedulaFormador`, `nombreFormador`) | No guarda nada. Máx. 200 filas |
| Errores | `POST /errores` body `{ filas: [{fila, documento, nombre, placa, errores[]}] }` | Devuelve `.xlsx` con los rechazados |
| Confirmar | `POST /confirmar` body `{ idArea, cedulaFormador, nombreFormador, sede, firmaEntrega, filas:[{documento,nombre,placa,firma}], nombreArchivo? }` | Revalida todo en una transacción; todo o nada |
| Listar / detalle | `GET /`, `GET /:id` | `?idArea=&q=&page=&limit=`. El detalle trae el acta de cada asesor |

Las firmas (`firmaEntrega` de TI, una para todas las actas; `firma` de cada asesor) son data URL PNG/JPEG. El Excel **no** lleva firmas (si trae una columna "Firma asesor" se ignora): cada asesor firma en pantalla **después** de validar, y en `/confirmar` cada fila debe llevar su `firma`. El body puede ser grande (hasta ~15 MB).

**Respuesta de `/validar`:** `{ campana, formador, resumen:{totalRegistros, registrosValidos, registrosConErrores}, puedeConfirmar, filas:[{fila, documento, nombre, placa, idActivo?, estado:'VALIDO'|'ERROR', errores[]}] }`. Solo se puede confirmar si `puedeConfirmar` es `true`.

**Errores por fila:** Documento/Nombre/Placa vacío, Placa no existe, no es diadema, ya está asignada, no disponible (estado), repetida en el archivo, Documento repetido, persona inactiva, persona con diadema ya asignada.

**Respuesta de `/confirmar`:** `{ success, message, carga:{id, codigo, campana, formador, asignacionesCreadas, diademasProcesadas}, actas:{total, generandose, conError:[{idAsignacion, mensaje}]} }`. Los PDF se arman en segundo plano: consultar `GET /:id` (`actas:{listas, procesando, conError}` y `asignaciones[].acta.{estado, urlDescarga}`) y descargar cada uno con `/actas-generador/:id/archivo`. Un acta en `ERROR` se reintenta con `POST /actas-generador/generar` (`regenerar: true`, `idRegistro` = id de la asignación) reenviando las firmas.

Errores: `400` con `errores[]` si la carga dejó de ser válida entre validar y confirmar; `409` si el mismo contenido ya se registró para esa campaña (devuelve el código existente).

Notas: las personas que no existen se crean como empleados temporales (`esTemporal=true`, `INACTIVO`, con la campaña como área), por lo que el flujo normal de detección de contratación → aprobación sigue funcionando; la asignación temporal se conserva en el historial (`ASIGNACION_TEMPORAL` con `codigoCarga`, campaña y formador).

## Permisos configurables por rol

Hay **dos niveles**: (1) el rol define el *tope* de capacidades (matriz rol × capacidad) y (2) el
`ADMIN_SISTEMA` puede, **usuario por usuario**, elegir cuáles de las opciones de su rol conserva (p. ej.
un `TECNICO` concreto sin `ACTIVOS_CREAR`). Permiso efectivo = capacidades del rol − las quitadas al usuario.
Un usuario sin ajustes hereda todo su rol. Un usuario nunca puede tener algo que su rol no tiene. `INVITADO` es el rol de **solo lectura**:
por defecto no tiene ninguna capacidad de escritura. Roles: `ADMIN_SISTEMA`, `ADMIN_ACTIVOS_TI`,
`TECNICO`, `TECNICO_II`, `INVITADO`.

### Endpoints

| Método y ruta | Quién | Respuesta |
|---|---|---|
| `GET /v1/permisos/mias` | cualquier sesión | `{ "permisos": [...] }` capacidades **efectivas** del usuario (rol − quitadas) |
| `GET /v1/permisos` | `ADMIN_SISTEMA` | `{ "capacidades": [{ "clave", "grupo", "etiqueta" }], "roles": [{ "nombre", "descripcion", "permisos": [clave] }] }` |
| `GET /v1/permisos/usuarios/:id` | `ADMIN_SISTEMA` | `{ idUsuario, email, nombre, rol, capacidades: [{ clave, grupo, etiqueta, habilitado }] }` solo con las capacidades **del rol** del usuario; `habilitado` = lo que tiene hoy |
| `PUT /v1/permisos/usuarios/:id` | `ADMIN_SISTEMA` | body `{ "permisos": [clave] }` = las que el usuario **sí** tendrá (subconjunto de las de su rol; `400` si incluye alguna que el rol no tiene). Responde igual que el GET |
| `PUT /v1/permisos/roles/:nombre` | `ADMIN_SISTEMA` | body `{ "permisos": [clave] }` **reemplaza** todas las capacidades del rol; responde `{ "nombre", "permisos" }`. `400` si alguna clave no existe |

`GET /v1/usuarios` incluye `permisosPersonalizados: boolean` (el usuario tiene menos capacidades que su rol).

El cambio aplica de inmediato en el backend; el usuario afectado ve el efecto al refrescar
`GET /v1/permisos/mias` (recomendado: llamarlo al iniciar sesión y al volver a enfocar la app).
Un `403` con "No tienes permisos para realizar esta acción" significa que el rol perdió la capacidad.

### Catálogo de capacidades (`clave` → qué habilita)

**Asignaciones y actas**: `ASIGNACIONES_CREAR` crear asignaciones · `ASIGNACIONES_DEVOLVER` devoluciones y
cambios de unidad · `ACTAS_GENERAR` generar/descargar actas · `ASIGNACIONES_APROBAR_TEMPORAL` aprobar/rechazar
temporales · `ASIGNACIONES_TEMPORALES_GESTIONAR` cargar temporales por grupo · `ASIGNACIONES_TEMPORALES_VER` ver cargas.

**Inventario**: `ACTIVOS_CREAR` crear activos y lotes · `ACTIVOS_EDITAR` corregir placa, serial y valor (solo `ADMIN_SISTEMA` y `ADMIN_ACTIVOS_TI`) · `DISPOSITIVOS_CREAR` crear diademas y lotes ·
`DISPOSITIVOS_IMPORTAR` importar Excel · `DISPOSITIVOS_CARGA_HISTORICA` ejecutar/consultar la carga
histórica desde Excel (por defecto solo `ADMIN_SISTEMA`) · `DISPOSITIVOS_REPORTAR_REAPARICION` · `CATEGORIAS_ACTIVO_CREAR` ·
`TIPOS_ACTIVO_CREAR` · `CHECKLIST_SEDE_OPERAR` operar checklist por sede · `CHECKLIST_SEDE_ANULAR` anular verificaciones.

**Bajas y descuentos**: `SOLICITUDES_CREAR` · `SOLICITUDES_VER_COLAS` · `SOLICITUDES_APROBAR_NIVEL1` ·
`SOLICITUDES_APROBAR_FINAL` · `DESCUENTOS_VER_ANALISIS` · `EMPLEADOS_INACTIVOS_VER_DETALLE`.

**Colaboradores**: `EMPLEADOS_TEMPORALES_VER`.
**Licencias**: `LICENCIAS_GESTIONAR` crear, editar, asignar y renovar.
**Catálogos**: `PROVEEDORES_CREAR` · `PROVEEDORES_GESTIONAR` · `AREAS_CREAR` · `SEDES_ADMINISTRAR`.
**Perfil**: `PERFIL_FIRMA` firma propia en el perfil.

La fuente de verdad es `GET /v1/permisos` (no hardcodear la lista en el frontend: pintar la matriz desde `capacidades`).

### Reglas de UI

- Mostrar/ocultar/deshabilitar botones y rutas según `permisos/mias`; el backend igual valida (`403`).
- Los endpoints de lectura (listados, detalle) no requieren capacidad: `INVITADO` los ve, pero no debe ver acciones de escritura.
- Gestión de usuarios, pantalla de permisos y sincronización RRHH son siempre solo `ADMIN_SISTEMA` (por rol, no por capacidad).
- Defaults sembrados al primer arranque reproducen el comportamiento previo por rol. Capacidades nuevas
  del catálogo en el futuro aparecen sin asignar a nadie hasta que el admin las conceda.
- Quitar una capacidad al **rol** (matriz) la quita a todos sus usuarios; quitarla a un **usuario** solo le afecta a él.
  En la pantalla de un usuario muestra únicamente las opciones de su rol (las que el rol no tiene no se pueden activar).
