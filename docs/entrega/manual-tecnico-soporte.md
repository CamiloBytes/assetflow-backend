# Manual técnico para Soporte y TI

Para quienes **reciben el aplicativo y lo sostienen**: instalar, configurar, respaldar, actualizar y diagnosticar fallos.
Complementa a [`DEPLOYMENT.md`](../../DEPLOYMENT.md) (detalle de instalación), [`API_FRONTEND.md`](../../API_FRONTEND.md) (contrato de la API) y [`CONTEXT.md`](../../CONTEXT.md) (reglas de negocio).

## 1. Arquitectura

```mermaid
flowchart LR
    U([Usuario<br/>navegador]) --> F[Frontend<br/>Next.js]
    F -->|/api/v1| B[Backend<br/>NestJS]
    U -.->|WebSocket<br/>Socket.IO| B
    B --> P[(PostgreSQL)]
    B --> S[(Almacenamiento<br/>actas y firmas)]
    B -->|solo lectura| R[(SQL Server<br/>base de empleados)]
    B -->|Microsoft Graph| M[[Correo]]
    U -->|SAML| I[[Proveedor de identidad<br/>Microsoft]]
    I -->|aserción| B
```

| Componente | Tecnología | Notas |
|---|---|---|
| Frontend | Next.js 16, React 19, Tailwind | Reenvía `/api/v1/*` al backend; solo cookie HttpOnly, sin tokens en el navegador |
| Backend | NestJS 11 sobre Express 5, Prisma | API REST versionada `/api/v1`, Swagger desactivado en producción |
| Base de datos | PostgreSQL | Metadatos, historial, permisos y rutas de archivos |
| Almacenamiento | Sistema de archivos (`ACTAS_STORAGE_PATH`) | PDF de actas y PNG de firmas; **no** se sirven como estáticos |
| Empleados | SQL Server (vista de solo lectura) | Única fuente de empleados; no hay alta manual |
| Correo | Microsoft Graph (`Mail.Send`) | Notificaciones por correo |
| Tiempo real | Socket.IO | Avisos `datos:actualizado` tras cada escritura |

**Principio:** la aplicación es reemplazable; los datos no. Lo persistente es **PostgreSQL** y **el almacenamiento de actas**: ambos van en el respaldo y fuera del directorio de la aplicación.

## 2. Requisitos y directorios

Ver [`DEPLOYMENT.md` §1–4](../../DEPLOYMENT.md). Resumen:

| Qué | Recomendación |
|---|---|
| Servidor | Linux con Docker Compose (opción recomendada) o Windows Server |
| Usuario de ejecución | Cuenta dedicada sin privilegios de administrador (uid 1001 en Docker) |
| Almacenamiento | Fuera de la aplicación; permisos `750`; con Docker, `chown -R 1001:1001 /storage` |
| Red | Backend solo accesible desde el proxy interno; HTTPS delante |

## 3. Configuración (variables de entorno)

Lista completa en [`DEPLOYMENT.md` §5](../../DEPLOYMENT.md) y `.env.example`. Las críticas:

| Variable | Para qué | Error típico |
|---|---|---|
| `DATABASE_URL` | Conexión a PostgreSQL | El backend no arranca |
| `JWT_ACCESS_SECRET` / `JWT_REFRESH_SECRET` | Firma de sesiones (≥ 32 caracteres, distintos entre sí) | No arranca |
| `CORS_ORIGIN` | Origen **exacto** del frontend (esquema, host y puerto) | Login funciona pero toda escritura responde **403** |
| `COOKIE_SECURE` | `true` con HTTPS | Cookies sin cifrar si queda en `false` |
| `TRUST_PROXY` | Saltos de proxy reales (`1`; nunca `true`) | El límite de intentos agrupa a todos por la IP del proxy |
| `ACTAS_STORAGE_PATH` | Raíz de actas y firmas | No arranca en producción sin ella |
| `RRHH_SQL_*` | Conexión de solo lectura a la base de empleados | La sincronización falla |
| `SAML_*` | Inicio de sesión con Microsoft (ver §5) | El botón Microsoft falla |
| `MICROSOFT_*` / `MAIL_FROM` | Correo por Graph | No salen correos |
| `ENABLE_SWAGGER` | Dejar sin definir o `false` | Documentación expuesta |

Los **secretos** (`DATABASE_URL`, `RRHH_SQL_PASSWORD`, `MICROSOFT_CLIENT_SECRET`, `SAML_IDP_CERT`) se inyectan desde el entorno o un gestor de secretos; **nunca** en Git ni en la imagen.

## 4. Despliegue

```bash
# Docker Compose (recomendado)
cp .env.example .env        # completar valores del servidor
docker compose up -d --build
```

Primera vez (base vacía):

1. `pnpm exec prisma migrate deploy` — crea el esquema y aplica las migraciones.
2. `pnpm exec prisma db seed` — roles, estados, categoría Diademas, sedes y el usuario administrador inicial. **Requiere `SEED_ADMIN_PASSWORD`** (≥ 12 caracteres); no hay contraseña por defecto.
3. Sincronizar empleados (botón **Sincronizar ahora** de Usuarios & Roles, o `POST /empleados/sincronizar`).
4. Cargar el inventario ([guía de plantillas](../manuales/guia-plantillas-excel.md)).

Contenedor endurecido: sistema de archivos de solo lectura, sin capacidades extra, `no-new-privileges`, y puerto publicado solo en `127.0.0.1`.

**Verificación rápida:**

| Prueba | Esperado |
|---|---|
| `GET /api/v1/health` (público) | 200 |
| Logs de arranque | "Almacenamiento de actas listo" y "Nest application successfully started" |
| Iniciar sesión y generar un acta de prueba | PDF en `actas/AAAA/MM/` y descarga correcta |

## 5. Autenticación

- **Cuenta local:** correo y contraseña (bcrypt). 5 intentos fallidos bloquean 15 minutos; el mensaje es genérico.
- **Microsoft (SAML):** habilitar con `SAML_ENABLED=true` y configurar `SAML_ENTRY_POINT`, `SAML_ISSUER`, `SAML_CALLBACK_URL` y `SAML_IDP_CERT`; los atributos de correo y nombre se ajustan con `SAML_EMAIL_ATTRIBUTE` y `SAML_NAME_ATTRIBUTE`.
  - Recomendado en producción: `SAML_WANT_RESPONSE_SIGNED=true`, `SAML_AUTO_PROVISION=false` (el usuario **debe existir** antes en AssesFlow).
  - `SAML_VALIDATE_IN_RESPONSE_TO` queda en `always`: el acceso iniciado desde el portal del proveedor de identidad deja de funcionar. Solo `ifPresent` lo permite.
  - La caché de peticiones SAML está **en memoria**: con más de una instancia del backend hay que usar `ifPresent` o compartir la caché.
- **Sesión:** cookie HttpOnly (access 15 min, refresh 7 días). No se acepta `Authorization: Bearer`. Tras un despliegue de seguridad, todos deben iniciar sesión una vez.

## 6. Integraciones y tareas programadas

| Tarea | Cuándo (hora de Colombia) | Qué hace |
|---|---|---|
| Sincronización de empleados | Todos los días 23:59 | Lee la vista de RRHH y actualiza empleados, altas y retiros; detecta contrataciones de temporales |
| Aviso de identificaciones vencidas | Todos los días 08:00 | Avisa de unidades recibidas sin identificar que llevan demasiado tiempo |
| Reporte semanal de bajas | Viernes 17:00 | Envía por correo el resumen de la semana |
| Vencimiento de licencias | Todos los días 01:00 (hora del servidor) | Marca como vencidas las licencias que cumplieron |

Cada tarea evita ejecutarse dos veces a la vez y registra el error en el log si falla. La sincronización también se puede lanzar a mano.

## 7. Copias de seguridad y restauración

Hay **dos** cosas que respaldar **juntas y del mismo momento**:

1. **PostgreSQL** (`pg_dump -F c`).
2. **Almacenamiento de actas** (`actas/` y `firmas/`; **excluir** `.tmp/`).

Un respaldo de solo uno de los dos deja registros sin archivo o archivos sin registro.

| Regla | Detalle |
|---|---|
| Frecuencia | Diaria; además **antes de cada actualización** y **antes de una carga histórica** |
| Ubicación | Copia fuera del servidor (el respaldo en el mismo disco no protege del fallo del disco) |
| Permisos | Volcados con permiso `600`; contienen datos personales de empleados |
| Prueba | Restaurar en un entorno aparte al menos una vez antes de salir a producción |
| Restaurar | Siempre BD y almacenamiento juntos; luego revisar el dueño de `/storage` |

Comandos de respaldo y restauración: [`DEPLOYMENT.md` §9](../../DEPLOYMENT.md).

## 8. Actualizar la aplicación

1. **Respaldo** (sección 7).
2. Detener el servicio, reemplazar el código (`git pull` o nuevo artefacto) y `pnpm install --frozen-lockfile && pnpm run build`.
3. `pnpm exec prisma migrate deploy` (no borra datos).
4. Iniciar, revisar los logs y repetir la verificación rápida.

Los pasos completos y la reversión están en el [runbook de preproducción](runbook-preproduccion.md).

## 9. Monitoreo y registros

- **Salud:** `GET /api/v1/health` (lo usa el *healthcheck* de Docker cada 30 s).
- **Logs:** `docker compose logs -f` o `journalctl -u aqi-assesflow`. Buscar: `Se ignora … ese rol no puede recibirla` (permisos fuera de su techo), cuentas bloqueadas (con id e IP), `COOKIE_SECURE` y errores de tareas programadas.
- **Espacio libre** del volumen de actas (cada acta pesa ~100 KB).
- **Auditoría funcional:** pantalla *Auditoría & Historial*; los cambios de permisos quedan en el log con quién los hizo.
- **Vulnerabilidades:** `pnpm audit --prod --audit-level=high` en cada despliegue.

## 10. Solución de problemas

| Síntoma | Causa probable | Qué revisar o hacer |
|---|---|---|
| Login correcto, pero **toda escritura da 403** | `CORS_ORIGIN` no coincide exactamente con el origen del navegador | Corregir esquema, host y puerto en `CORS_ORIGIN` |
| **Todos los roles** reciben "No tienes permisos…" | `rol_permisos` vacía o casi vacía (instalación nueva) | `SELECT r.nombre, count(*) FROM rol_permisos p JOIN roles r ON r.id = p.id_rol GROUP BY 1;` — si faltan roles, reiniciar el backend (la siembra completa los permisos por defecto) |
| Un rol perdió una capacidad | Fila fuera del techo del catálogo; el backend la ignora y avisa en el log | Revisar el log y los permisos del rol en *Roles y permisos* |
| Usuarios bloqueados | 5 intentos fallidos | Esperan 15 min; si es urgente, en BD: `intentos_fallidos = 0`, `bloqueado_hasta = NULL` |
| "Iniciar sesión con Microsoft" falla | Usuario inexistente en AssesFlow, certificado del IdP vencido o `SAML_CALLBACK_URL` incorrecta | Revisar `SAML_*` y el log |
| Entrada desde el portal de Microsoft no funciona | `SAML_VALIDATE_IN_RESPONSE_TO=always` | Es el comportamiento seguro; entrar por la pantalla de AssesFlow |
| El límite de intentos afecta a todos | `TRUST_PROXY` mal configurado detrás de un proxy | Poner el número real de saltos |
| La sincronización de empleados falla | Credenciales o red hacia SQL Server, o la vista cambió de columnas | Probar conexión; verificar `RRHH_SQL_*` y `RRHH_SQL_OBJETO` |
| No salen correos | Falta permiso `Mail.Send` o consentimiento de administrador en Microsoft | Revisar la aplicación en Entra ID y `MICROSOFT_*` |
| Las actas fallan | Almacenamiento sin permisos o sin espacio | Dueño `1001`, permisos `750`, espacio libre; luego **Reintentar acta** |
| Las pantallas no se actualizan solas | WebSocket bloqueado por el proxy o `CSP_CONNECT_SRC` incompleto | Permitir `wss://` hacia el backend |
| Activos sin sede | Provienen de antes de la regla de sedes | `GET /dispositivos?sinSede=true` y completar la sede; o `SELECT count(*) FROM activos WHERE id_sede IS NULL;` |
| Excel rechazado "no es válido" | No es `.xlsx` real o supera el tope | Guardar de nuevo como `.xlsx`; topes: 5 MB (importar y temporales), 30 MB (histórica) |

## 11. Responsables y contactos

| Área | Responsable | Contacto |
|---|---|---|
| Autenticación SAML y notificaciones | Lizbeidy Coneo (Service Desk) | *por definir* |
| Base de datos y servidor | Leonard Escorcia · German Payares Ayola | *por definir* |
| Pruebas integrales y salida | Camilo Parra · Jose Fandiño | *por definir* |
| Soporte de la aplicación una vez entregada | *por definir (área de desarrollo / soporte de aplicaciones)* | *por definir* |
