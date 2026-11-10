# Runbook de preproducción

Pasos y verificaciones para pasar AssesFlow a producción **una vez aprobada** por la dirección. Se marca cada punto en el servidor real: lo que depende del entorno no se puede comprobar desde el código.

> Los responsables son los acordados para la Etapa 1. Las decisiones marcadas **⚠ por decidir** quedan abiertas hasta confirmarlas con la dirección.

## 0. Responsables

| Frente | Responsable |
|---|---|
| Autenticación SAML y notificaciones | Lizbeidy Coneo (Service Desk) |
| Base de datos y servidor | Leonard Escorcia · German Payares Ayola |
| Pruebas integrales y salida | Camilo Parra · Jose Fandiño |
| Aprobación final | Dirección *(⚠ por decidir quién firma)* |

## 1. Aseguramiento del código
- [ ] Repositorio definido y con acceso restringido: **⚠ por decidir dónde se aloja** y quién lo administra.
- [ ] Rama de producción protegida (revisión obligatoria, sin *push* directo).
- [ ] `pnpm audit --prod --audit-level=high` sin vulnerabilidades high/critical.
- [ ] `pnpm test` y compilación (`pnpm run build`) en verde.
- [ ] Sin secretos en el repositorio (`.env*`, llaves, volcados): revisar historial y `.gitignore`.
- [ ] Dependencias fijadas (`--frozen-lockfile`) y `overrides` de seguridad conservados.

## 2. Aseguramiento de la base de datos
- [ ] Usuario de aplicación **sin** privilegios de administrador; usuario de RRHH **solo lectura**.
- [ ] Acceso a la base restringido a la red interna y al servidor de la aplicación.
- [ ] `prisma migrate status` sin pendientes.
- [ ] Respaldo diario configurado, **copia fuera del servidor** y **restauración probada**.
- [ ] Volcados con permiso `600` y carpeta `700`.
- [ ] **⚠ por decidir** quién autoriza el acceso a la base y cómo se registra.

## 3. Aseguramiento del servidor
- [ ] HTTPS delante, `NODE_ENV=production`, `COOKIE_SECURE=true`.
- [ ] `CORS_ORIGIN` exactamente igual al origen del frontend.
- [ ] `TRUST_PROXY` igual al número real de proxies.
- [ ] Puerto del backend **solo** accesible desde el proxy (publicado en `127.0.0.1`).
- [ ] `ACTAS_STORAGE_PATH` fuera de la aplicación; permisos `750`; dueño `1001` con Docker.
- [ ] `ENABLE_SWAGGER` sin definir o `false`.
- [ ] Reglas de red hacia SQL Server (RRHH) y hacia Microsoft (Graph y SAML).
- [ ] Reloj del servidor sincronizado (las tareas programadas usan hora de Colombia).

## 4. Autenticación y notificaciones
- [ ] `SAML_ENABLED=true`, certificado del proveedor vigente, `SAML_CALLBACK_URL` real.
- [ ] `SAML_WANT_RESPONSE_SIGNED=true` y `SAML_AUTO_PROVISION=false`.
- [ ] Probado: ingreso con Microsoft de un usuario por **cada rol**.
- [ ] Probado: un usuario no registrado en AssesFlow **no** entra.
- [ ] Notificaciones por correo (`Mail.Send` con consentimiento de administrador) probadas con un destinatario real.
- [ ] Notificaciones en la página (campana) probadas.

## 5. Datos iniciales
- [ ] `migrate deploy` y seed ejecutados; usuario administrador con contraseña propia (≥ 12 caracteres).
- [ ] **Permisos por rol sembrados**: cada rol operativo tiene capacidades (consulta del [manual técnico, §10](manual-tecnico-soporte.md#10-solución-de-problemas)). Es un error clásico en instalaciones nuevas.
- [ ] Sedes `77-1`, `77-2` y `TOBERIN` creadas; ningún activo sin sede.
- [ ] Empleados sincronizados y campaña (columna *Cliente*) correcta.
- [ ] Usuarios creados con el **rol mínimo** necesario (ver [gobierno de roles](gobierno-roles-y-acceso.md)).
- [ ] Inventario de la **campaña piloto** censado y cargado, y cada diadema asignada a su portador y **fecha de corte** definida, sin cargar historial ([plan de piloto](plan-piloto.md)), con **respaldo previo**.

## 6. Despliegue
1. Congelar cambios y avisar a los usuarios.
2. **Respaldo** de base y almacenamiento.
3. Desplegar versión (`docker compose up -d --build`) y `prisma migrate deploy`.
4. Verificar: `GET /api/v1/health` → 200; logs sin errores; login; acta de prueba generada y descargada.
5. Ejecutar el [plan de pruebas](plan-pruebas-aceptacion.md) sobre producción (casos críticos).
6. Avisar que el servicio está disponible; todos inician sesión de nuevo una vez.

## 7. Reversión (si algo falla)
1. Detener el servicio.
2. Volver a la versión anterior del código.
3. Si hubo migraciones destructivas: restaurar el respaldo **de base y almacenamiento juntos**.
4. Iniciar, verificar y comunicar.

> Antes de desplegar, confirme si las migraciones nuevas son reversibles; si no, la reversión es **restaurar el respaldo**.

## 8. Traspaso al soporte de la aplicación
- [ ] Sesiones de conocimiento con el área que dará soporte (funcionamiento y [manual técnico](manual-tecnico-soporte.md)).
- [ ] Acceso al repositorio, a los registros y a la base entregado según la matriz de acceso.
- [ ] Contactos y escalamiento completados (sección 11 del manual técnico).
- [ ] Manuales de usuario entregados ([índice](../manuales/README.md)).

## 9. Cierre
- [ ] Todos los puntos anteriores marcados o con excepción justificada.
- [ ] [Acta de aceptación](plan-pruebas-aceptacion.md#acta-de-aceptación) firmada.
