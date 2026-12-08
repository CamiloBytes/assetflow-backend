# Guía de reutilización del backend

## Antes de editar

1. Busca el caso de uso con `rg` en `src/common`, `src/modules/common` y los módulos relacionados. Abre la implementación, sus llamadas y sus pruebas.
2. Comprueba la ruta, los parámetros, la respuesta y los permisos en el controlador, el DTO y la documentación del frontend. Para traslados, revisa [el contrato por sede](frontend-traslados-sedes.md).
3. Si la pieza existente cubre la misma regla, úsala o amplíala y verifica a sus consumidores. Conserva las reglas específicas del módulo cuando difieran.
4. Actualiza esta guía al cambiar una interfaz compartida. Para reglas de negocio contrasta [el contexto](../CONTEXT.md) con el código y el esquema de la rama.

## Piezas disponibles

| Necesidad | Entrada, resultado y ejemplo | Qué verificar |
|---|---|---|
| [Validación HTTP](../src/main.ts) | `ValidationPipe` transforma el cuerpo o query a su DTO, aplica `class-validator` y rechaza campos desconocidos. | Las llamadas internas necesitan su propia validación cuando reciben datos sin pasar por HTTP. |
| [Escucha HTTP](../docs/seguridad-login-https.md) | `BACKEND_BIND_HOST` fija la dirección del proceso. En arranque directo el valor predeterminado es `127.0.0.1`. | En Docker, la dirección interna del contenedor y la publicación en loopback del host se configuran por separado. |
| [IDs](../src/common/transforms/entero-positivo.transform.ts) y [booleanos](../src/common/transforms/strict-boolean.transform.ts) | `@EnteroPositivo() @IsInt()` convierte enteros positivos y cadenas decimales. En un arreglo, usar también `@IsArray()` y `@IsInt({ each: true })`. `@StrictBoolean() @IsBoolean()` convierte `"false"` a `false` y acepta las formas documentadas de 0 y 1. | Opcionalidad, validación de cada elemento, límites propios del dominio y entradas multipart. |
| [Texto](../src/common/transforms/recortar-texto.transform.ts) | `@RecortarTexto()` recorta los extremos. `@TextoObligatorio(150)` exige una cadena no vacía de hasta 150 caracteres. | Límites, mensajes específicos y diferencia entre ausencia y cadena vacía. |
| [Lotes](../src/modules/activos/dto/datos-base-lote.dto.ts) y [licencias](../src/modules/licencias/dto/datos-comunes-licencia.dto.ts) | Extiende el DTO base para heredar los campos comunes y agrega los campos específicos. Dispositivos aporta `tipoDispositivo` y delega la creación del lote a `ActivosService.createLote`. | DTO anidado para unidades, permisos de la ruta y campos editables frente a campos de alta. |
| [Paginación](../src/common/pagination/paginacion.util.ts) | `paginarConsulta({ pagina, limite }, contar, traer)` devuelve `items` y metadatos. `traer` recibe `skip` y `take`. `metaPaginaEnIngles(resultado)` adapta la respuesta a `pagination.totalPages`. | Mismo filtro al contar y traer, orden, valores por defecto y límite del endpoint. |
| [Permisos](../src/modules/permisos/permisos.catalog.ts) y [sedes](../src/modules/permisos/sedes-acceso.service.ts) | Declara la capacidad con `@Permiso` y consulta `accesoDe(idUsuario, rol)` para las sedes de lectura y edición. Aplica [el alcance del inventario](../src/modules/permisos/inventario-acceso.service.ts) a consultas, detalles y escrituras según el caso. | Cobertura vencida, diferencias entre `VER` y `EDITAR`, y [cobertura de autorización](../src/common/guards/cobertura-autorizacion.spec.ts). |
| [Excel](../src/common/utils/validar-xlsx.util.ts) | `FileInterceptor('archivo', opcionesSubidaXlsx(maxBytes))` aplica límites y filtro XLSX. En importadores, `validarArchivoXlsx(buffer, limites?)` va antes de `XLSX.read`. | Formatos habilitados por ruta, límites de tamaño, columnas y mensajes por fila. El histórico de diademas usa `opcionesSubidaXlsx(maxBytes, true)` para admitir XLSX y XLSM. |
| [PDF](../src/modules/actas-generador/pdf/pdf-builder.service.ts), [firmas](../src/modules/actas-generador/services/firma.service.ts) y [almacenamiento](../src/modules/actas-generador/services/storage.service.ts) | `renderizarABuffer(definicion)` convierte una definición pdfmake en un PDF. Usa `FirmaService` para validar imágenes y `StorageService` para resolver rutas privadas. El [FA-F-22](../src/modules/traslados/actas/acta-traslado.layout.ts) se descarga en memoria. Con cuatro o más equipos agrupa por la categoría guardada en el acta y usa la descripción como alternativa para actas anteriores. | Formato, acceso, datos históricos, disponibilidad de las firmas y política de persistencia del documento. |
| [Consecutivos](../src/modules/common/services/consecutivo-operacion.service.ts) e historial | `generarParaTx(tx, fecha?)` devuelve el código `MOV-AAAA-NNNNNN`. Usa ese código y el actor real en las filas de `HistorialActivo`. Cuando hay varias unidades, `tx.historialActivo.createMany({ data })` escribe el grupo. | Una fila por unidad y operación en la misma transacción. Conserva el orden de bloqueo al tocar inventario concurrentemente. |
| [Reservas de activo](../src/modules/reservas-activo/reservas-activo.service.ts) | `exigirLibrePara(idActivo, idUsuario, tx?)` lanza 409 `ACTIVO_RESERVADO` si otro usuario tiene una reserva vigente. Asignar y cambiar la repiten dentro de `reclamarActivoDisponible`, después del `FOR UPDATE`, y solo borran la reserva propia o vencida. | Llamarla con `tx` tras bloquear el activo; la comprobación sin `tx` es solo una respuesta rápida. Traslado rechaza cualquier reserva vigente, sin consumir la propia. |
| [Notificaciones](../src/modules/notificaciones/notificaciones.service.ts) | `notificarUsuario(id, aviso)` o `notificarRol(rol, aviso, { idSede, excluirUsuarioId })`. El aviso contiene tipo, título, mensaje y datos. Ejecuta envíos independientes después de confirmar la operación. | Alcance por sede y rol, exclusiones y registro del destino cuando un envío falla. |

La [corrección de fecha del FA-F-22](frontend-traslados-sedes.md#corregir-la-fecha-del-acta) pide también los vigilantes de origen y destino. La salida guarda los datos documentales que se usan en ambos ejemplares y el historial de activos registra el cambio.

La [consulta de descuentos](../src/modules/solicitudes/solicitudes.service.ts) limita el listado, el conteo y el detalle a solicitudes resueltas dentro del alcance por sede del técnico. La cédula se toma de la asignación de origen.

## Verificación local

Antes de ejecutar Prisma, seeds o pruebas, carga `.env.local` con `set -a; . ./.env.local; set +a` y comprueba que la URL apunta a `127.0.0.1:5433/asses_flow_local` sin imprimir credenciales. Ejecuta `npm run build` y `npm test`. Para cambios en traslados, usa además `npx ts-node scripts/verificar-traslados-local.ts` con el mismo entorno local. Para cambios en reservas o en el reclamo de activos de asignar y cambiar, ejecuta `npx ts-node scripts/verificar-reserva-asignacion-local.ts`: inyecta una reserva ajena tras la comprobación temprana y verifica el 409, la reversión del estado y la reserva intacta.

## Medición de la serie mensual

La [serie de activos](../src/modules/estadisticas/estadisticas-activos.service.ts) mantiene la agrupación en Node. En PostgreSQL local se comparó con un prototipo de `count` y `groupBy` de Prisma por mes, con seis meses completos y el mes parcial de la última asignación operativa. Promedio de cinco ejecuciones por escenario.

| Filtro | Filas original / prototipo | Tiempo original / prototipo |
|---|---:|---:|
| Categoría operativa | 8 / 7 | 12,75 / 39,68 ms |
| Misma categoría y sede | 8 / 7 | 5,81 / 19,59 ms |

Los conteos coincidieron en la muestra. El ahorro de una fila vino acompañado de más consultas y mayor latencia, por lo que se conservó la implementación actual. La muestra es pequeña y no permite extrapolar el resultado a bases con más movimientos.
