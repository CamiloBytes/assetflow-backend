# Despliegue de AQI AssesFlow (backend)

Esta guía permite dejar el backend funcionando en un servidor empresarial nuevo (Linux o
Windows Server) **sin modificar código fuente**. Todo lo que cambia entre entornos (rutas,
credenciales, host de BD) vive en variables de entorno (`.env`).

Principio central: **la aplicación es reemplazable, los datos no**. El código (`backend/`) se
puede borrar y reinstalar en cualquier momento. La base de datos PostgreSQL y la carpeta de
almacenamiento (`ACTAS_STORAGE_PATH`) son las dos cosas persistentes de la empresa — nunca deben
vivir dentro del directorio de la aplicación, y ambas deben estar en la estrategia de backup.

```
Servidor
│
├── Aplicación               (se reemplaza en cada actualización)
│   └── /opt/aqi-assesflow/backend/      (Linux)
│   └── D:\AQI-AssesFlow\backend\        (Windows)
│
└── Datos persistentes        (sobreviven a cualquier actualización)
    ├── PostgreSQL             (otro servicio, con su propio backup)
    └── /storage/                          (partición /dev/sdb128)
        D:\AQI-AssesFlow\storage\          (Windows)
        └── actas/AAAA/MM/*.pdf
        └── firmas/entrega|recibe/AAAA/MM/*.png
```

---

## 1. Requisitos

| Componente | Versión / detalle |
|---|---|
| Sistema operativo | Linux (Ubuntu 22.04+/Debian 12+ recomendado) o Windows Server 2019+ |
| Node.js | 24.22.0 (declarado en `engines` de `package.json`; la imagen de Docker usa `node:24.22.0-bookworm-slim`) |
| Gestor de paquetes | pnpm (versión fijada en `package.json` → `packageManager`, se activa con `corepack enable`). Los ajustes de pnpm (`allowBuilds`, `overrides`) viven en `pnpm-workspace.yaml`, no en `package.json` |
| PostgreSQL | 14 o superior |
| Espacio en disco | Variable según volumen de actas (ver sección 8, "Capacidad") |
| Usuario del sistema | Un usuario dedicado sin privilegios de administrador/root (ver sección 4) |
| Acceso a internet | Solo necesario en el servidor de build/CI para `pnpm install`; el servidor de producción puede no tenerlo si se despliega un `dist/` + `node_modules/` ya construidos |

No asumas que el servidor final es igual a tu máquina de desarrollo: pueden cambiar el
sistema operativo, el usuario, las rutas y la disponibilidad de internet. Todo lo que el backend
necesita saber sobre el entorno se configura por variables de entorno, nunca hardcodeado.

---

## 2. Directorios

Definir estas tres ubicaciones ANTES de instalar (el administrador del servidor las crea; el
backend crea las subcarpetas dentro de ellas automáticamente):

```
Directorio de aplicación (se reemplaza en cada despliegue):
  Linux:   /opt/aqi-assesflow/backend
  Windows: D:\AQI-AssesFlow\backend

Directorio de almacenamiento persistente (actas + firmas, NUNCA se borra):
  Linux:   /storage (partición /dev/sdb128)
  Windows: D:\AQI-AssesFlow\storage

Directorio de logs (según cómo se ejecute el proceso — ver sección 7):
  Linux (systemd):  journalctl -u aqi-assesflow (o redirigir a /var/log/aqi-assesflow/)
  Windows (servicio): donde lo configure el gestor de servicio usado (NSSM, PM2, etc.)
```

**Importante:** el directorio de almacenamiento debe estar **fuera** del directorio de
aplicación. Si quedara dentro (ej. `backend/storage`), un redespliegue que reemplace `backend/`
completo borraría las actas ya generadas.

---

## 3. Crear las carpetas (administrador del servidor)

### Linux

```bash
sudo mkdir -p /opt/aqi-assesflow/backend
sudo mkdir -p /var/lib/aqi-assesflow/storage

# Usuario dedicado que ejecutará el backend (sin privilegios de administrador)
sudo useradd --system --create-home --shell /usr/sbin/nologin aqi-assesflow

sudo chown -R aqi-assesflow:aqi-assesflow /opt/aqi-assesflow /var/lib/aqi-assesflow
```

### Windows Server

```powershell
New-Item -ItemType Directory -Force -Path "D:\AQI-AssesFlow\backend"
New-Item -ItemType Directory -Force -Path "D:\AQI-AssesFlow\storage"

# Crear (o reutilizar) una cuenta de servicio dedicada, ej. "svc-aqi-assesflow",
# y otorgarle permisos sobre D:\AQI-AssesFlow\storage con icacls:
icacls "D:\AQI-AssesFlow\storage" /grant "svc-aqi-assesflow:(OI)(CI)M"
```

## 4. Permisos

El usuario que ejecuta el proceso Node (`aqi-assesflow` en Linux, la cuenta de servicio en
Windows) necesita, y **solo** necesita:

| Recurso | Permiso |
|---|---|
| `ACTAS_STORAGE_PATH` (y todo su contenido) | lectura, escritura, creación de archivos y subdirectorios |
| Directorio de aplicación (`dist/`, `node_modules/`, plantillas) | lectura y ejecución |
| PostgreSQL | credenciales propias de la app (`DATABASE_URL`), con permisos solo sobre su base de datos |

**No** otorgar al proceso permisos de administrador/root, ni acceso de escritura sobre el
directorio de aplicación en producción (evita que un bug o una inyección pueda modificar el
propio código desplegado). El backend valida esto al arrancar: `StorageService.onModuleInit()`
intenta crear y escribir un archivo de prueba en `ACTAS_STORAGE_PATH` y **el proceso no arranca**
si no puede — es preferible fallar al iniciar que fallar silenciosamente al generar la primera acta.

**Firmas fijas de traslados (FA-F-22):** el backend crea `<ACTAS_STORAGE_PATH>/firmas/traslados/fijas/`. Hay que copiar ahí `autorizador.png` y `autorizado.png` (ver el `LEEME.txt` de la carpeta). Sin ellas, la descarga de actas de traslado responde 409; no afecta a ninguna otra operación. Son datos privados: no se versionan.

---

## 5. Variables de entorno

Copiar `.env.example` a `.env` dentro del directorio de aplicación y completar. Referencia
completa (ver también `.env.example`, que el backend no lee — es solo documentación):

| Variable | Obligatoria | Descripción |
|---|---|---|
| `NODE_ENV` | Sí | `production` en el servidor |
| `REQUIRE_HTTPS` | No | Activo por defecto en producción: `HttpsGuard` responde 403 a toda petición no cifrada (requiere `TRUST_PROXY=loopback` y Nginx con `X-Forwarded-Proto https`). No se puede desactivar en producción. Única excepción HTTP: GET/HEAD del healthcheck desde loopback sin cabeceras de proxy |
| `COOKIE_SECURE` | No | `true` por defecto en producción. `false` solo fuera de producción; se rechaza al arrancar en producción |
| `PORT` | Sí | Puerto HTTP del backend |
| `DATABASE_URL` | Sí | Cadena de conexión PostgreSQL |
| `JWT_ACCESS_SECRET` / `JWT_REFRESH_SECRET` | Sí | ≥32 caracteres, distintos entre sí y por entorno |
| `JWT_ACCESS_EXPIRES_IN` / `JWT_REFRESH_EXPIRES_IN` | Sí | Ej. `15m` / `7d` |
| `CORS_ORIGIN` | Sí | Orígenes del frontend, separados por coma. Deben coincidir **exactamente** (esquema, host y puerto) con el que ve el navegador: además de CORS, el backend responde 403 a toda mutación (POST/PUT/PATCH/DELETE) cuyo `Origin` no esté aquí ni sea el mismo host |
| `CSP_CONNECT_SRC` | No | Orígenes HTTP/WebSocket del backend para `connect-src`, separados por coma; se generan automáticamente las variantes `http/ws` o `https/wss` |
| `ACTAS_STORAGE_PATH` | **Sí en producción** (el backend no arranca sin ella si `NODE_ENV=production`) | Raíz persistente de actas/firmas — ver sección 2 |
| `ACTAS_TEMP_PATH` | No | Por defecto `<ACTAS_STORAGE_PATH>/.tmp`. Cambiarla solo si se quiere el temporal en otro disco (ej. un disco más rápido) |
| `RRHH_SQL_SERVER` / `RRHH_SQL_PORT` / `RRHH_SQL_DATABASE` / `RRHH_SQL_USER` / `RRHH_SQL_PASSWORD` | Sí | Conexión de solo lectura a la base de datos de empleados en SQL Server, única fuente de empleados (no hay alta manual). |
| `RRHH_SQL_OBJETO` | No | Tabla o vista de la que se leen los empleados (`esquema.objeto`, solo letras, dígitos y `_`). Por defecto `assesflow.vw_employees_app_assesflow`. La sincronización consulta ese objeto exclusivamente y espera las columnas `Nombre Completo`, `Identificacion`, `TipoDocumento`, `FechaIngreso`, `FechaRetiro`, `Estado`, `Area`, `Centro Costo` y `Linea Servicio` |
| `IMPORTES_XLSX_PATH` | No | Carpeta del servidor desde la que se resuelven las rutas de los Excel de carga. Por defecto `uploads/importaciones`. **Las rutas que manda el cliente solo pueden caer dentro de esta carpeta**: el backend rechaza absolutas, `..` y extensiones distintas de `.xlsx` |
| `TRUST_PROXY` | No | Capas de proxy confiables para que `req.ip` sea la IP real del cliente. Necesario si hay Nginx/traefik delante, o el rate limiting del login agrupa a todos en el mismo cubo. En producción usar IPs/CIDR de los proxies reales (`loopback` si Nginx está en el mismo host); no se admiten números de saltos. **Nunca `true`**: haría confiar en `X-Forwarded-For`, que controla el cliente |
| `ENABLE_SWAGGER` | No | `true` o `false`. Swagger (`/api/docs`) **no se sirve en producción** salvo que se ponga esto en `true` |
| `SEED_ADMIN_PASSWORD` | Solo al ejecutar el seed | Mínimo 12 caracteres. Sin ella el seed aborta: no existe contraseña por defecto para el admin |
| `MICROSOFT_TENANT_ID` / `MICROSOFT_CLIENT_ID` / `MICROSOFT_CLIENT_SECRET` / `MAIL_FROM` | No | Notificaciones por correo mediante Microsoft Graph. Requiere permiso de aplicación `Mail.Send` y consentimiento administrativo. El secreto debe inyectarse como secreto del entorno, nunca versionarse |

Ejemplo Linux:

```env
NODE_ENV=production
PORT=3001
DATABASE_URL=postgresql://aqi_user:CAMBIAR_ESTA_CLAVE@127.0.0.1:5432/aqi_assesflow?schema=public
JWT_ACCESS_SECRET=<generar con el comando de abajo>
JWT_REFRESH_SECRET=<generar con el comando de abajo>
JWT_ACCESS_EXPIRES_IN=15m
JWT_REFRESH_EXPIRES_IN=7d
CORS_ORIGIN=https://intranet.miempresa.com
CSP_CONNECT_SRC=https://api.miempresa.com
RRHH_SQL_SERVER=<host-rrhh>
RRHH_SQL_PORT=1433
RRHH_SQL_DATABASE=<base-rrhh>
RRHH_SQL_USER=<usuario_de_solo_lectura>
RRHH_SQL_PASSWORD=<guardar_fuera_del_repositorio>
ACTAS_STORAGE_PATH=/var/lib/aqi-assesflow/storage
```

Ejemplo Windows Server:

```env
NODE_ENV=production
PORT=3001
DATABASE_URL=postgresql://aqi_user:CAMBIAR_ESTA_CLAVE@127.0.0.1:5432/aqi_assesflow?schema=public
JWT_ACCESS_SECRET=<generar con el comando de abajo>
JWT_REFRESH_SECRET=<generar con el comando de abajo>
JWT_ACCESS_EXPIRES_IN=15m
JWT_REFRESH_EXPIRES_IN=7d
CORS_ORIGIN=https://intranet.miempresa.com
CSP_CONNECT_SRC=https://api.miempresa.com
ACTAS_STORAGE_PATH=D:\AQI-AssesFlow\storage
```

Generar un secreto JWT seguro:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
```

**Nunca** subir `.env` a Git (ya está en `.gitignore`); versionar solo `.env.example`.

---

## 6. Generación de actas (PDF) — ya NO requiere LibreOffice

El generador de actas antes rellenaba la plantilla `.xlsx` oficial y usaba LibreOffice en modo
headless para convertirla a PDF (~20s por acta, porque arrancar LibreOffice desde cero domina el
tiempo). Esto cambió: el PDF se dibuja directamente en código (pdfmake,
`src/modules/actas-generador/pdf/`), toma milisegundos, y **el servidor ya no necesita tener
LibreOffice instalado** — si lo instalaste para una versión anterior del backend, puede
desinstalarse sin problema.

Las fuentes (`pdf/fonts/*.ttf`) y el logo (`pdf/assets/logo-atlantic.png`) que usa el generador
van empaquetados dentro del propio backend (`nest-cli.json` los copia a `dist/` en el build) —
no hay nada adicional que instalar en el servidor para esto. Los `.xlsx` oficiales en
`src/modules/actas-generador/templates/` se conservan solo como referencia de diseño; el código
no los lee.

---

## 7. Instalación y ejecución del backend

### Opción recomendada: Docker Compose en servidor Linux

El archivo `docker-compose.yml` publica el backend únicamente en la interfaz local del
servidor (`127.0.0.1:3001` por defecto). PostgreSQL vive en otro servidor y no se ejecuta
en este Compose. El frontend
debe consumir la API mediante un proxy inverso del servidor, por ejemplo
`https://intranet.miempresa.com/api` hacia `http://127.0.0.1:3001/api`.

```bash
cd /opt/aqi-assesflow/backend
cp .env.docker.example .env
# Editar .env: DATABASE_URL, secretos, CORS_ORIGIN y rutas persistentes.
sudo mkdir -p /storage
sudo chown -R 1001:1001 /storage

docker compose up -d --build
docker compose ps
docker compose logs -f backend
```

Por defecto el contenedor no ejecuta migraciones al iniciar. Para consultar el estado sin
cambiar la base remota:

```bash
docker compose run --rm backend status
```

Después de hacer un backup, aplicar migraciones explícitamente:

```bash
docker compose run --rm backend migrate
```

Solo se puede habilitar la migración automática con `MIGRAR_AL_ARRANCAR=true`; se recomienda
mantenerla en `false` para producción.

El almacenamiento de actas se monta desde `ACTAS_STORAGE_HOST_PATH=/storage`, que corresponde
a la partición `/dev/sdb128`. Dentro del contenedor se utiliza `/var/lib/aqi-assesflow/storage`.

El proceso corre como el usuario sin privilegios `aqi` (uid 1001), no como root: un RCE en la
API da control del proceso y no del contenedor. Solo `/var/lib/aqi-assesflow/storage` es
escribible; el resto de la imagen es de lectura.

El healthcheck consulta `GET /api/v1/health` (público y sin datos de negocio). No usar
`/api/docs` para esto: Swagger no se sirve en producción salvo con `ENABLE_SWAGGER=true`.

El frontend del mismo servidor debe consumir el backend mediante el proxy inverso hacia
`http://127.0.0.1:3001`; los navegadores no necesitan conocer la red interna de Docker.

```bash
# 1. Copiar el código al directorio de aplicación (git clone, o copiar el artefacto de build)
cd /opt/aqi-assesflow/backend

# 2. Habilitar pnpm (versión fijada en package.json)
corepack enable
corepack prepare pnpm@12.4.2 --activate

# 3. Instalar dependencias
pnpm install --frozen-lockfile --prod=false   # se necesita prisma (dev) para generar el cliente

# 4. Configurar variables de entorno
cp .env.example .env
# editar .env con los valores reales del servidor (sección 5)

# 5. Generar el cliente de Prisma y aplicar migraciones
pnpm exec prisma generate
pnpm exec prisma migrate deploy      # NO usar "migrate dev" en producción

# 6. (primera vez) sembrar catálogos base (roles, categoría Diademas, estados...)
#    REQUIERE SEED_ADMIN_PASSWORD en el .env (mínimo 12 caracteres): el seed aborta si falta,
#    porque no existe contraseña por defecto para el usuario administrador.
pnpm exec prisma db seed

# 7. Compilar
pnpm run build

# 8. Ejecutar
node dist/src/main.js
```

Si se ejecuta directamente en el host (sin Docker), `ACTAS_STORAGE_PATH` debe ser la ruta
física de la partición persistente, por ejemplo `/storage`. La ruta
`/var/lib/aqi-assesflow/storage` solo existe dentro del contenedor Docker y no debe usarse al
arrancar Node directamente.

En Linux se recomienda correrlo como servicio `systemd` (reinicio automático, logs centralizados):

```ini
# /etc/systemd/system/aqi-assesflow.service
[Unit]
Description=AQI AssesFlow backend
After=network.target postgresql.service

[Service]
Type=simple
User=aqi-assesflow
Group=aqi-assesflow
WorkingDirectory=/opt/aqi-assesflow/backend
EnvironmentFile=/opt/aqi-assesflow/backend/.env
ExecStart=/usr/bin/node dist/src/main.js
Restart=on-failure
RestartSec=5
NoNewPrivileges=true

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now aqi-assesflow
sudo systemctl status aqi-assesflow
journalctl -u aqi-assesflow -f      # logs en vivo
```

En Windows Server, usar el Administrador de tareas o NSSM/PM2 para registrarlo como servicio
apuntando a `node dist\src\main.js` con el `.env` en el mismo directorio.

---

## 8. Directorio temporal y limpieza

Cada generación de acta crea un subdirectorio único dentro de `ACTAS_TEMP_PATH` (por defecto
`<ACTAS_STORAGE_PATH>/.tmp/<uuid>/`) para el `.xlsx` intermedio y la conversión a PDF. Ese
subdirectorio **se borra automáticamente al terminar la generación** (éxito o error, vía
`finally`), así que no debería acumular archivos. Si el proceso se interrumpe abruptamente (ej.
corte de energía a mitad de una conversión) pueden quedar subcarpetas huérfanas — son seguras de
borrar manualmente; no contienen el documento final (ese ya está en `actas/`).

Recomendado: una tarea programada semanal que borre subcarpetas de `.tmp/` con más de 1 día de
antigüedad, como red de seguridad:

```bash
find /storage/.tmp -maxdepth 1 -mtime +1 -exec rm -rf {} \;
```

**`ACTAS_TEMP_PATH` no debe incluirse en el backup** (ver sección 9) — es solo trabajo en curso.

### Capacidad de almacenamiento

Cada acta (PDF, 1 página + firmas incrustadas) pesa aproximadamente 90-110 KB; cada firma PNG
capturada desde un canvas, unos pocos KB a algunas decenas de KB según resolución. Para
dimensionar disco: `(actas/año esperadas) × 120 KB × 2` (holgura) da un estimado conservador.
Con miles de actas al año, el volumen sigue siendo del orden de cientos de MB, no de GB — no es
el cuello de botella típico, pero igual debe monitorearse el espacio libre del volumen donde vive
`ACTAS_STORAGE_PATH`.

---

## 9. Backup y restauración

El sistema tiene **dos** fuentes de información persistente que deben respaldarse **juntas y de
forma consistente**: la base de datos (metadata + rutas) y el almacenamiento de archivos (los
documentos en sí). Un backup de solo PostgreSQL deja rutas que apuntan a archivos que no existen;
un backup de solo `storage/` deja archivos sin metadata para encontrarlos.

### Qué respaldar

```
1. PostgreSQL          → pg_dump de la base completa
2. ACTAS_STORAGE_PATH  → actas/ y firmas/ (EXCLUIR .tmp/)
```

### Backup — Linux

```bash
STAMP=$(date +%Y%m%d_%H%M%S)
BACKUP_DIR=/var/backups/aqi-assesflow
mkdir -p "$BACKUP_DIR"

# 1. Base de datos
pg_dump -h 127.0.0.1 -U aqi_user -d aqi_assesflow -F c -f "$BACKUP_DIR/db_${STAMP}.dump"

# 2. Almacenamiento (excluyendo temporales)
tar --exclude='.tmp' -czf "$BACKUP_DIR/storage_${STAMP}.tar.gz" -C / storage
```

Automatizar con `cron` (ej. diario) y copiar el resultado fuera del servidor (otro host, S3,
cinta, etc. — un backup que vive en el mismo disco que respalda no protege contra la falla de ese
disco).

### Restauración

```bash
# 1. Restaurar base de datos (BD ya creada y vacía)
pg_restore -h 127.0.0.1 -U aqi_user -d aqi_assesflow --clean --if-exists db_XXXX.dump

# 2. Restaurar almacenamiento
tar -xzf storage_XXXX.tar.gz -C /var/lib/aqi-assesflow

# 3. Verificar permisos tras restaurar (tar puede cambiar el owner)
chown -R 1001:1001 /storage
```

Restaurar SIEMPRE ambos juntos, del mismo momento en el tiempo — restaurar la BD de ayer con el
storage de hoy (o viceversa) deja registros sin archivo o archivos sin registro.

### Windows Server

Usar `pg_dump.exe`/`pg_restore.exe` del mismo modo, y respaldar `D:\AQI-AssesFlow\storage` con
la herramienta de backup ya estandarizada en la empresa (Windows Server Backup, Veeam, etc.),
excluyendo la subcarpeta `.tmp`.

---

## 10. Actualizar el backend (sin perder datos)

La aplicación es lo único que cambia; BD y `storage/` no se tocan:

```bash
# 1. Backup preventivo (sección 9) — SIEMPRE antes de actualizar
# 2. Detener el servicio
sudo systemctl stop aqi-assesflow

# 3. Reemplazar el código (nueva versión de dist/ + node_modules/, o git pull + build)
cd /opt/aqi-assesflow/backend
git pull                    # o desplegar el nuevo artefacto
corepack prepare pnpm@12.4.2 --activate
pnpm install --frozen-lockfile
pnpm run build

# 4. Aplicar migraciones nuevas de Prisma, si las hay (no borra datos existentes)
pnpm exec prisma migrate deploy

# 5. Reiniciar
sudo systemctl start aqi-assesflow
sudo systemctl status aqi-assesflow
```

`ACTAS_STORAGE_PATH` y la base de datos nunca están dentro de lo que este proceso reemplaza —
las actas y firmas generadas antes de la actualización siguen exactamente donde estaban.

---

## 11. Verificar que todo funciona (checklist post-instalación)

```bash
# 1. El proceso arrancó y encontró el almacenamiento
journalctl -u aqi-assesflow -n 50 --no-pager
# Debe aparecer: "[StorageService] Almacenamiento de actas listo en: ..."
#                "Nest application successfully started"

# 2. El backend responde
# (-c guarda la cookie de sesión HttpOnly; el login no devuelve el JWT ni se acepta "Authorization")
curl -i http://localhost:3001/api/v1/auth/login -X POST -c /tmp/aqi-cookies.txt \
  -H "Content-Type: application/json" -d '{"email":"...","password":"..."}'

# 3. Generar un acta de prueba (con un usuario ADMIN_ACTIVOS_TI/ADMIN_SISTEMA autenticado)
curl -X POST http://localhost:3001/api/v1/actas-generador/generar \
  -b /tmp/aqi-cookies.txt -H "Content-Type: application/json" \
  -d '{ ... payload de prueba ... }'
# Debe devolver success:true, con "ruta" relativa y "urlDescarga"

# 4. Confirmar que el archivo quedó físicamente en el sitio correcto
ls -la /storage/actas/$(date +%Y)/$(date +%m)/

# 5. Descargarlo por el endpoint controlado (no por el filesystem)
curl -i http://localhost:3001/api/v1/actas-generador/<id>/archivo \
  -b /tmp/aqi-cookies.txt -o /tmp/prueba-descarga.pdf
file /tmp/prueba-descarga.pdf   # debe decir "PDF document"
```

Si el paso 3 falla, revisar el `mensajeError` del acta (`GET /actas-generador/:id/estado`) y la
sección 6. Si falla con un error de permisos de almacenamiento, revisar la sección 4.

---

## 12. Seguridad de las actas (ya implementado, documentado para referencia)

- Las actas y firmas **nunca** se sirven como archivos estáticos públicos (no hay ninguna ruta
  tipo `/uploads/actas/` navegable).
- La descarga (`GET /api/actas-generador/:id/archivo`) exige autenticación JWT + rol
  (`ADMIN_ACTIVOS_TI`/`ADMIN_SISTEMA`), recibe únicamente un `id` numérico, resuelve la ruta desde
  la base de datos (nunca desde un parámetro del cliente) y valida que la ruta resuelta permanezca
  dentro de `ACTAS_STORAGE_PATH` antes de leer el archivo (protección contra path traversal).
- En la base de datos solo se guarda la ruta **relativa** a `ACTAS_STORAGE_PATH` — mover el
  almacenamiento a otro disco/servidor no requiere tocar ningún registro.

---

## 13. Resumen de variables de entorno

Ver `.env.example` en la raíz del repositorio para la lista completa y comentada.

---

## 14. Checklist de seguridad antes de producir

Marcar cada punto en el servidor real. Lo que depende del entorno no se puede comprobar desde el código.

**Configuración**
- [ ] `NODE_ENV=production` y `COOKIE_SECURE=true` con HTTPS delante. El backend rechaza COOKIE_SECURE=false en producción.
- [ ] `CORS_ORIGIN` es exactamente el origen del frontend (incluido el puerto). Si queda mal, el síntoma es `403` en todo `POST/PUT/PATCH/DELETE` con el login funcionando.
- [ ] `TRUST_PROXY` coincide con los proxies reales (`loopback` con Nginx en el mismo host; IP/CIDR preciso para un proxy externo; nunca `true` ni un número de saltos en producción). Sin él, el límite de login agrupa a todos los usuarios por la IP del proxy.
- [ ] `JWT_ACCESS_SECRET` y `JWT_REFRESH_SECRET` ≥ 32 caracteres, distintos entre sí y distintos a los de otros entornos.
- [ ] `ENABLE_SWAGGER` sin definir o `false`.
- [ ] SAML (si se usa): `SAML_WANT_RESPONSE_SIGNED=true`, `SAML_AUTO_PROVISION=false`. `SAML_VALIDATE_IN_RESPONSE_TO` queda en `always`: el acceso iniciado desde el portal del proveedor de identidad (IdP-initiated) deja de funcionar; solo `ifPresent` lo permite, a costa de aceptar respuestas que no corresponden a un login pedido. La caché de peticiones SAML está en memoria: con más de una instancia del backend hay que volver a `ifPresent` o compartir la caché.
- [ ] Secretos (`DATABASE_URL`, `RRHH_SQL_PASSWORD`, `MICROSOFT_CLIENT_SECRET`) inyectados desde el entorno o un gestor de secretos, nunca versionados. Los `.env*` no van en la imagen (`.dockerignore`) ni en Git.

**Sistema de archivos**
- [ ] `ACTAS_STORAGE_PATH` fuera del directorio de la aplicación y, con Docker, el bind mount propiedad del uid 1001 (`chown -R 1001:1001 /storage`). Permisos 750 o más estrictos; no 777.
- [ ] Los volcados de base de datos (`backups/`) con permisos 600 y la carpeta 700, y fuera del servidor de la aplicación si es posible. Contienen datos personales de empleados.
- [ ] `IMPORTES_XLSX_PATH` es una carpeta propia, escribible solo por quien sube los Excel.

**Datos y permisos de la aplicación**
- [ ] Antes de desplegar esta versión, revisar `rol_permisos` en producción: el backend ahora ignora (y registra con `warn`) las filas que den a un rol una capacidad fuera de su techo (`INVITADO` nada; las `sensible` solo a sus roles por defecto). Consulta las filas y confirma que nadie pierda un acceso que necesita.
- [ ] En una instalación **nueva**, comprobar que cada rol operativo tiene capacidades en `rol_permisos` (`SELECT r.nombre, count(*) FROM rol_permisos p JOIN roles r ON r.id = p.id_rol GROUP BY 1;`). Una migración que añade una capacidad deja la tabla con una fila y, con versiones anteriores a la corrección, la siembra de permisos por defecto no corría: todos los roles recibían 403. Hoy la siembra se completa al arrancar si la tabla solo tiene `ACTIVOS_EDITAR`.
- [ ] Todos los usuarios tendrán que **iniciar sesión de nuevo una vez** tras el despliegue: el refresh token se guarda con otro formato y los anteriores ya no validan.
- [ ] Avisar al frontend: el login ya no distingue "cuenta bloqueada" de "credenciales inválidas", y ni la API ni Socket.IO aceptan `Authorization: Bearer` ni `auth.token`.

**Sedes de los activos**
- [ ] Tras `prisma migrate deploy` (migración `activos_sede`), las sedes `77-1`, `77-2` y `TOBERIN` existen (la migración las crea si faltan) y los activos que venían de una carga histórica con una sede reconocible quedan rellenados. El resto queda **sin sede** y hay que completarlo: lístalos con `GET /diademas?sinSede=true` (o `GET /activos?sinSede=true`) y asigna la sede con `PATCH /diademas/:id` o `PATCH /activos/:id` con `{ "idSede": ... }` (solo funciona mientras el activo no tenga sede). O en BD: `SELECT count(*) FROM activos WHERE id_sede IS NULL;`.
- [ ] El frontend envía `idSede` en toda alta de activos (individual, lote, Excel y carga histórica genérica); sin él el backend responde `400`.

**Mantenimiento**
- [ ] `pnpm audit --prod --audit-level=high` en CI o en cada despliegue. Debe salir sin vulnerabilidades high/critical; los `moderate` pendientes (`file-type`, `qs`, `uuid`, `minimatch`, `@nestjs/core`) requieren Nest 11.
- [ ] `pnpm install --frozen-lockfile` en el build (el `Dockerfile` ya lo hace). Los `overrides` de seguridad están en `pnpm-workspace.yaml`; no los quites al actualizar.
- [ ] Revisar los logs tras el despliegue: advertencias de permisos ignorados, de cuentas bloqueadas (con id de cuenta e IP) y de `COOKIE_SECURE`.
- [ ] Un administrador no puede hoy desbloquear una cuenta antes de los 15 minutos; si lo necesitas, hay que hacerlo en BD (`intentos_fallidos = 0`, `bloqueado_hasta = NULL`).
