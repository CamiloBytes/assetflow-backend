# Integración: traslados entre sedes e inventario autorizado

Todas las rutas son relativas a `/api/v1`. Usar la sesión existente mediante cookie HttpOnly y `credentials: 'include'`. Enviar JSON con IDs numéricos; los usuarios, las fechas y el origen se derivan en el servidor.

## Qué cambia en inventario

El backend limita los resultados automáticamente, sin depender del selector `idSede` del frontend:

| Rol | Lectura de inventario | Operación por sede |
| --- | --- | --- |
| TECNICO | Sede principal | Sede principal |
| TECNICO_II | Principal + coberturas VER/EDITAR vigentes | Principal + coberturas EDITAR vigentes |
| ADMIN_ACTIVOS_TI | Global | Global |
| ADMIN_SISTEMA | Global | No opera traslados |
| INVITADO | Global, comportamiento previo | Solo consulta |

Un técnico sin sede obtiene listas vacías. Activos sin sede solo aparecen para los roles de lectura global. Las coberturas se consultan en cada petición y caducan sin necesidad de renovar sesión.

Se aplica a listados, disponibles, detalle y estadísticas de `/dispositivos` y `/activos`, al historial por activo/operación y a las métricas de stock del dashboard y estadísticas. Un detalle fuera de alcance devuelve 404. Enviar `idSede` ajena o `sinSede=true` no amplía los resultados. Las reservas, asignaciones individuales y confirmaciones masivas también verifican permisos de sede.

Conservar los contratos de paginación actuales del inventario (`items` y `pagination` con `page`, `limit`, `total`, `totalPages`). No filtrar en el navegador una lista global descargada: consumir la respuesta ya autorizada por el servidor. Los avisos de disponibilidad por WebSocket también se dirigen a usuarios con acceso a la sede. Los eventos generales `datos:actualizado` de traslados, usuarios y permisos incluyen los recursos de inventario/estadísticas para invalidar sus cachés; no envían placas ni conteos globales.

## Estados y efectos

| Estado del traslado | Estado de sus activos | Sede de los activos |
| --- | --- | --- |
| PENDIENTE_SALIDA | RESERVADO_TRASLADO | Origen |
| APROBADO_NIVEL_1 (falta la aprobación final del admin) | RESERVADO_TRASLADO | Origen |
| EN_TRANSITO | EN_TRANSITO | Origen, hasta recepción |
| RECIBIDO | DISPONIBLE | Destino |
| RECHAZADO | DISPONIBLE | Origen |
| CANCELADO | DISPONIBLE | Origen |

Mostrar «Reservado para traslado» y «En tránsito» como estados propios. Ninguno es seleccionable para asignación ni permite correcciones/cambios de estado genéricos. Los resúmenes de inventario añaden `reservadosTraslado` y `enTransito`; el desglose general por estado también incluye ambos.

**La salida requiere validación de nivel 2 y aprobación final de Activos TI. La recepción se confirma en un paso.**

1. **Nivel 1** (`PATCH /traslados/:id/aprobar-nivel-1`): un **TECNICO_II con EDITAR en la sede origen**, distinto del solicitante. Captura los datos del acta (vigilante, propiedad…). Estado → `APROBADO_NIVEL_1`; los equipos siguen `RESERVADO_TRASLADO`.
   Si el solicitante es **TECNICO_II**, captura los datos del acta al crear. La solicitud queda `APROBADO_NIVEL_1` y pasa directamente a la bandeja y notificación del administrador. Los equipos quedan reservados en origen.
2. **Aprobación final** (`PATCH /traslados/:id/autorizar-salida`, sin body): solo **ADMIN_ACTIVOS_TI**. Estado → `EN_TRANSITO`, se congela el acta y se habilitan los PDF. El administrador no puede dar el nivel 1 ni saltarse ese paso (409).
3. **Recepción** (`confirmar-recepcion`): un solo paso, TECNICO_II con EDITAR en la sede destino (o ADMIN_ACTIVOS_TI).

Rechazar: en `PENDIENTE_SALIDA`, TECNICO_II EDITAR en origen o ADMIN; en `APROBADO_NIVEL_1`, solo ADMIN. Cancelar (solicitante o ADMIN) sigue disponible en ambos estados previos a la salida.

## Permisos efectivos

Consultar GET `/permisos/mias` para mostrar botones según las capacidades realmente concedidas:

| Capacidad | Roles que pueden recibirla | Uso |
| --- | --- | --- |
| TRASLADOS_CREAR | TECNICO, TECNICO_II | Solicitar |
| TRASLADOS_VERIFICAR | TECNICO_II, ADMIN_ACTIVOS_TI | Nivel 1, aprobación final, rechazar y recibir (el rol decide qué paso le toca) |
| TRASLADOS_CANCELAR | TECNICO, TECNICO_II, ADMIN_ACTIVOS_TI | Cancelar antes de salir |

Son capacidades sensibles: no se conceden a otros roles. El backend valida además sede, estado, solicitante y cobertura vigente. ADMIN_SISTEMA no puede verificar ni cancelar traslados.

## Crear solicitud

POST `/traslados` — respuesta 201:

```json
{
  "idsActivos": [101, 102],
  "idSedeDestino": 2,
  "motivo": "Reposición de stock para la sede destino"
}
```

- Selección de 1 a 500 activos, sin duplicados, disponibles, todos en una misma sede origen activa y distinta de destino.
- Motivo obligatorio entre 3 y 1000 caracteres; se recortan espacios externos.
- El solicitante debe tener acceso EDITAR a origen. La sede origen se obtiene de los activos.
- Para `TECNICO_II`, incluir `datosSalida` con los mismos campos del formulario de salida de esta guía. La respuesta inicial es `APROBADO_NIVEL_1`. Para `TECNICO`, la respuesta inicial es `PENDIENTE_SALIDA`.
- Se permiten categorías distintas en un grupo, incluidas diademas y YubiKey.
- No se aceptan activos con asignación personal abierta, reserva de asignación vigente o solicitud pendiente incompatible. Una reserva de traslado no vence a los cinco minutos: se libera rechazando/cancelando o recibiendo el traslado.
- La operación es todo o nada. Al crear, los activos pasan inmediatamente a RESERVADO_TRASLADO y salen de disponibles, pero siguen visibles en el inventario de origen.

Ejemplo parcial de respuesta:

```json
{
  "id": 50,
  "codigoOperacion": "MOV-2026-000123",
  "idSedeOrigen": 1,
  "idSedeDestino": 2,
  "idSolicitante": 10,
  "estado": "PENDIENTE_SALIDA",
  "motivo": "Reposición de stock para la sede destino",
  "items": [
    { "id": 70, "idTraslado": 50, "idActivo": 101, "numeroActivo": "DIA-00101", "serial": "SN-101", "vigente": true },
    { "id": 71, "idTraslado": 50, "idActivo": 102, "numeroActivo": "EC-Y00102", "serial": null, "vigente": true }
  ]
}
```

La respuesta incluye también `sedeOrigen`, `sedeDestino`, fechas de solicitud/salida/recepción/cierre, IDs de quien autoriza/recibe/cierra y motivo de cierre. Las relaciones de usuarios no están incluidas: no asumir nombres de solicitante/verificador en este objeto. `items.numeroActivo` y `serial` son instantáneas para la trazabilidad; destino puede consultarlas desde el traslado antes de tener esos activos en su inventario.

## Bandejas y detalle

- GET `/traslados?estado=PENDIENTE_SALIDA&idSedeOrigen=1&pagina=1&limite=10`.
- GET `/traslados?estado=APROBADO_NIVEL_1&pagina=1&limite=10` para la aprobación final.
- GET `/traslados?estado=EN_TRANSITO&idSedeDestino=2&pagina=1&limite=10`.
- GET `/traslados/:id` devuelve el traslado con sus unidades y sedes; 404 si no es visible.

El listado usa paginación en español, distinta del inventario:

```json
{
  "items": [],
  "total": 0,
  "pagina": 1,
  "limite": 10,
  "totalPaginas": 0
}
```

Para técnicos, una fila es visible si pueden leer origen **o** destino. Tener cobertura VER permite consultar la bandeja/detalle, sin habilitar acciones. Administradores e invitados tienen consulta global. Un técnico de origen conserva el historial del traslado aunque, tras recibirlo, ya no pueda consultar el activo en el inventario de destino.

## Acciones: PATCH, respuesta 200

| Ruta | Body | Quién puede actuar | Resultado |
| --- | --- | --- | --- |
| `/traslados/:id/aprobar-nivel-1` | **Obligatorio** (ver «Formulario de salida») | TECNICO_II EDITAR en origen, distinto del solicitante | APROBADO_NIVEL_1 |
| `/traslados/:id/autorizar-salida` | Sin body | Solo ADMIN_ACTIVOS_TI, con nivel 1 previo | EN_TRANSITO |
| `/traslados/:id/confirmar-recepcion` | Ninguno | Nivel 2 EDITAR en destino o ADMIN_ACTIVOS_TI | RECIBIDO |
| `/traslados/:id/rechazar` | `{ "motivo": "No se autoriza la salida" }` | Nivel 2 EDITAR en origen o ADMIN_ACTIVOS_TI | RECHAZADO |
| `/traslados/:id/cancelar` | `{ "motivo": "Ya no se requiere el envío" }` | Solicitante con acceso vigente a origen, o ADMIN_ACTIVOS_TI | CANCELADO |

- El parámetro es el ID del traslado, no un ID de activo.
- Las respuestas de las cuatro acciones, de la creación y de las lecturas llevan `actas` (ver más abajo).
- Quien creó la solicitud no puede autorizar su propia salida, aunque sea nivel 2.
- Rechazo y cancelación solo se admiten antes de salir; liberan todas las unidades en origen.
- Recepción es siempre del grupo completo. No ofrecer selección de una parte ni enviar IDs de unidades para recibir parcialmente.
- Si falta alguna unidad, no confirmar todavía. No existe en esta entrega un flujo de devolución, pérdida o cancelación después de salir.
- Una segunda ejecución o transición fuera de orden devuelve 409 y no vuelve a modificar equipos.
- Cada transición escribe historial por unidad y comparte el código MOV del traslado.
- Hay avisos al solicitante y a los verificadores correspondientes por sede. No usar la bandeja ni los endpoints de aprobación de bajas para estos traslados.

## Actas de salida y entrada (formato FA-F-22)

Cada traslado produce dos PDF independientes, «Autorización de entrada y salida de equipos y materiales»
(FA-F-22 v5.0): **salida** para el comando de seguridad de la sede origen y **entrada** para el de la sede
destino. Se generan al descargar (carta horizontal); el backend no los guarda ni los registra en el módulo de
actas de asignación.

### Formulario de salida (`PATCH /traslados/:id/aprobar-nivel-1`)

Lo llena el técnico nivel 2, al crear su propio traslado o al verificar el de un técnico de nivel 1. El administrador usa esos datos para la aprobación final. Sin estos datos responde 400:

```json
{
  "nombreVigilante": "Samiento",
  "nombreVigilanteEntrada": "Gómez",
  "propiedadElementos": "TERCERO",
  "nombreTercero": "Proveedor XYZ SAS",
  "observaciones": "Traslado de teclados"
}
```

| Campo | Regla |
| --- | --- |
| `nombreVigilante` | Obligatorio, ≤ 150 caracteres, se recorta. Vigilante de la sede **origen**. |
| `nombreVigilanteEntrada` | Obligatorio, ≤ 150. Vigilante de la sede **destino**, declarado ya para imprimir el acta de entrada junto con la de salida. |
| `propiedadElementos` | Obligatorio: `ATLANTIC` o `TERCERO` (selector de dos opciones). |
| `nombreTercero` | Obligatorio solo si `TERCERO` (campo «¿Cuál?»); se ignora con `ATLANTIC`. |
| `observaciones` | **Obligatorio**, ≤ 500 caracteres. |

### Recepción (`PATCH /traslados/:id/confirmar-recepcion`)

**Sin body y sin formulario de datos.** La sede destino no llena nada: el técnico nivel 2 solo confirma que llegaron todos los equipos
(casilla de confirmación). El vigilante destino, las observaciones y la propiedad ya los declaró la sede origen en el nivel 1; el acta de
entrada definitiva los reutiliza, con la fecha de la salida y la hora sin imprimir.

### Descarga

| Ruta | Disponible cuando | Archivo |
| --- | --- | --- |
| `GET /traslados/:id/actas/salida/archivo` | Estado `EN_TRANSITO` o `RECIBIDO` | `FA-F-22-SALIDA-<sedeOrigen>-<codigoOperacion>.pdf` |
| `GET /traslados/:id/actas/entrada/archivo` | Estado `EN_TRANSITO` o `RECIBIDO` (tras la aprobación final; **no espera la recepción**) | `FA-F-22-ENTRADA-<sedeDestino>-<codigoOperacion>.pdf` |

La sede que autoriza la salida imprime **las dos actas** de una vez. Antes de que la otra sede reciba, la de
entrada sale con los elementos y la propiedad de la salida, pero con el **vigilante destino declarado en el nivel 1** y **la misma fecha de la salida** (sale el mismo día) y las observaciones del nivel 1; la **hora nunca se imprime**: la escribe a mano el vigilante con su firma; tras la recepción se descarga igual (mismo vigilante, observaciones y fecha).

Responden `application/pdf` con `Content-Disposition: attachment`; descargar con `fetch(..., { credentials:
'include' })` y `blob()` (o `apiGetBlob`) y abrir/imprimir el blob. Requieren poder **leer el traslado** y la
capacidad **`ACTAS_GENERAR`** (`GET /permisos/mias`): mostrar los botones solo con ambas. Se pueden descargar
e imprimir desde cualquiera de las dos sedes. Un `TECNICO_II` con lectura del traslado y
`ACTAS_GENERAR` ve ambos botones en el detalle a partir de la aprobación final.

Con hasta tres equipos, el formato FA-F-22 muestra una fila por unidad en el acta. Con cuatro o más,
el formato firmado muestra una fila por categoría con su cantidad y `ADJUNTO` en modelo, marca,
serial y placa. El mismo PDF incluye un adjunto con el detalle de todas las unidades y repite
los encabezados cuando la tabla ocupa varias páginas. En traslados mixtos, el adjunto incluye la
descripción de cada unidad. Las actas guardadas sin categoría usan la descripción registrada para
el resumen.
El detalle registrado al autorizar la salida se reutiliza también en el ejemplar de entrada.

### Corregir la fecha del acta

En el detalle del traslado, muestra **Editar fecha del acta** cuando el usuario tenga rol
`ADMIN_ACTIVOS_TI`, permiso `TRASLADOS_VERIFICAR` y un acta de salida disponible. El campo de
fecha se precarga con `fechaActa` (formato `AAAA-MM-DD`), incluida en el listado y el detalle.
Su valor inicial es el día de la aprobación final en Colombia.

Al cambiar la fecha, vuelve a pedir el **vigilante de turno en origen** (`nombreVigilante`) y el
**vigilante de turno en destino** (`nombreVigilanteEntrada`). Abre ambos campos vacíos y exige
los dos nombres, con un máximo de 150 caracteres por campo.

Envía `PATCH /api/v1/traslados/:id/actas/fecha` con este cuerpo:

```json
{
  "fechaActa": "2026-12-04",
  "nombreVigilante": "Vigilante de origen",
  "nombreVigilanteEntrada": "Vigilante de destino"
}
```

La respuesta `200` devuelve `{ "fechaActa": "2026-12-04" }`. Las próximas descargas imprimen
la nueva fecha y el nombre correspondiente a cada sede, incluso si el traslado ya fue recibido.
`fechaSalida` y `fechaRecepcion` conservan las marcas operativas. El historial de los equipos
registra la fecha y los nombres anteriores y nuevos.
La API responde `400` si la fecha o algún nombre es inválido, `403` para otros roles y `409`
cuando el traslado aún no tiene acta.

`GET /traslados` y `GET /traslados/:id` incluyen ahora `actas: { salida: boolean, entrada: boolean }` para
habilitar cada botón (ambas son `true` desde que se autoriza la salida). Las
instantáneas (vigilantes, elementos…) **no** viajan en esas respuestas.

| Código | Cuándo | Qué hacer |
| --- | --- | --- |
| 400 | Falta vigilante/propiedad/tercero o hay campos no permitidos al confirmar | Marcar el campo; los mensajes vienen por campo |
| 403 | Sin `ACTAS_GENERAR` (p. ej. INVITADO) | Ocultar el botón; refrescar permisos |
| 404 | El traslado no es visible para el usuario | Cerrar el detalle |
| 409 | La salida aún no tiene la aprobación final | Botones deshabilitados con «Disponible cuando se autorice la salida» |
| 409 | Traslado anterior al formato (sin vigilante/elementos guardados) | Mostrar el mensaje: no se reconstruye información retroactiva |
| 409 | Faltan las firmas fijas o no son PNG válidos | Mostrar el mensaje; avisar al administrador (no afecta a las operaciones del traslado) |

### Qué contiene el PDF

- Una fila por activo (cantidad 1) con descripción, modelo, marca, serial y placa; `NA` si falta el dato. Los
  elementos se **congelan al autorizar la salida** y la entrada reutiliza esos mismos: cambios posteriores en
  placas, seriales o catálogo no alteran el documento histórico.
- Ciudad: la de la sede del paso (origen en salida, destino en entrada; `NA` si no está registrada). Fecha y
  hora: las del paso confirmado, en horario de Colombia.
- Se marca únicamente ENTRADA o SALIDA según el ejemplar, y ATLANTIC/TERCERO según la salida.
- Autorizador y autorizado son **fijos del formato** (JOSE GUILLERMO FIGUEROA — JEFE DE SERVICIOS TI; KERLYN
  MERCADO — LIDER DE LOGISTICA IT) y no tienen relación con quién operó en el aplicativo: el solicitante, quien
  autoriza y quien recibe siguen en `idSolicitante`/`idAutoriza`/`idRecibe`. Las firmas de activos fijos y del
  vigilante se dejan en blanco para firmar a mano.
- **Firmas fijas (despliegue):** el backend crea `<ACTAS_STORAGE_PATH>/firmas/traslados/fijas/` (en desarrollo,
  `storage/firmas/traslados/fijas/`, carpeta privada y fuera de git) con un `LEEME.txt`. Colocar ahí
  `autorizador.png` (Figueroa) y `autorizado.png` (Mercado), PNG de hasta 3 MB; se insertan conservando su
  proporción y se releen en cada descarga, así que se pueden reemplazar sin reiniciar.

## Comportamiento de la interfaz

1. Cargar disponibles de la sede autorizada. La selección de origen proviene de los equipos; elegir destino desde el catálogo de sedes.
2. Solicitar, mostrar código MOV y refrescar disponibles, inventario y métricas. Deshabilitar asignación/edición de unidades comprometidas.
3. Mostrar la bandeja de origen con «Aprobar (nivel 1)» (formulario de salida: vigilante, propiedad, tercero y observaciones) solo a TECNICO_II con EDITAR distinto del solicitante, y «Aprobación final de salida» solo a ADMIN_ACTIVOS_TI en estado `APROBADO_NIVEL_1`; ocultar autoaprobación y acciones para cobertura VER. Al pasar a `EN_TRANSITO` ofrecer «Descargar acta de salida» y «Descargar acta de entrada» (se imprimen juntas).
4. Mostrar recepción pendiente en destino al pasar a EN_TRANSITO. Confirmar explícitamente la recepción de **todas** las placas con la casilla de confirmación (sin campos que llenar) y volver a ofrecer la descarga de la entrada, ya con los datos de recepción.
5. Al recibir, refrescar ambas bandejas y las consultas de inventario: origen deja de ver los activos y destino los incorpora como disponibles.
6. En 403 actualizar permisos/sedes; en 404 cerrar detalles fuera de alcance; en 409 recargar traslado e inventario antes de reintentar. No repetir mutaciones automáticamente después de una desconexión sin consultar su resultado.

## Verificación y despliegue

Cambios aditivos: dos migraciones crean tablas, estados y permisos; los activos/usuarios existentes conservan su sede. `prisma/seed.ts` ya utiliza Object.values(EstadoActivo), por lo que incorpora automáticamente los estados nuevos. No rellenar sedes históricas con valores supuestos.

La migración `20261127140000_traslados_salida_dos_niveles` añade el estado `APROBADO_NIVEL_1` y las columnas `id_aprobador_nivel1`, `fecha_nivel1` y `datos_salida`; los traslados en `PENDIENTE_SALIDA` anteriores pasan por el nivel 1 normalmente. La migración `20261127130000_traslados_actas_fa_f_22` añade las columnas JSON opcionales `acta_salida` y `acta_entrada`; los traslados anteriores quedan sin ellas y su descarga responde 409.

Se proporciona `scripts/verificar-traslados-local.ts`: usa HTTP real en puerto efímero, cookies JWT y permisos/Prisma reales contra `127.0.0.1:5433/asses_flow_local`. Comprueba aislamiento de inventario y métricas, cobertura VER/vencida, reservas, salida/recepción, autoaprobación, rechazo/cancelación y carreras concurrentes (dos solicitudes, dos recepciones y asignación contra traslado). Crea fixtures con prefijo TEST-TR y los elimina al terminar. No inicia cron ni conecta con RRHH/correo.

Antes de cada ejecución de Prisma, seed o tests:

```bash
set -a; . ./.env.local; set +a
node -e 'const u=new URL(process.env.DATABASE_URL); if(u.hostname!=="127.0.0.1"||u.port!=="5433"||u.pathname!=="/asses_flow_local") process.exit(1)'
npx ts-node scripts/verificar-traslados-local.ts
```

Docker y despliegue quedan a cargo del usuario. Las pruebas y migraciones de esta entrega se ejecutan únicamente en la BD local.
