# Preguntas frecuentes y solución de problemas

Organizadas por lo que usted ve en pantalla. Si nada aquí lo resuelve, escriba a **Soporte** con: qué intentaba hacer, el mensaje exacto, su usuario y la hora.

## Acceso y sesión

| Qué ve | Causa probable | Qué hacer |
|---|---|---|
| "Tu sesión expiró. Vuelve a iniciar sesión" | La sesión caducó por inactividad | Inicie sesión de nuevo |
| No deja entrar con la contraseña correcta | Cuenta bloqueada tras 5 intentos fallidos (el mensaje no lo dice, por seguridad) | Espere 15 minutos |
| Todos tuvieron que iniciar sesión otra vez | Se desplegó una versión nueva | Es normal; ocurre una vez |
| "Iniciar sesión con Microsoft" falla | Su usuario no existe en AssesFlow o no está activo | Pida al Administrador del Sistema que lo cree o lo active |

## Permisos

| Qué ve | Causa probable | Qué hacer |
|---|---|---|
| "No tienes permisos para realizar esta acción" | Su rol, o su usuario, no tiene esa capacidad | Consulte la [matriz de permisos](matriz-permisos.md) y pida revisión al Administrador del Sistema |
| Un botón o menú que un compañero sí ve | Los permisos pueden ser distintos por usuario | Pida revisar *Permisos del usuario* |
| Quiero aprobar pero no me deja | Aprobar es una capacidad **sensible**: solo la tienen los roles previstos (Nivel 2 revisa, Admin. de Activos decide) | No se puede extender a otros roles |
| Soy Invitado y no veo nada de gestión | El rol es de solo lectura | Pida un cambio de rol al Administrador del Sistema |

## Asignar y devolver

| Qué ve | Causa probable | Qué hacer |
|---|---|---|
| El sistema bloquea la asignación y muestra un motivo | El colaborador ya tiene una asignación vigente (incluida una temporal) | Registre primero su devolución |
| No aparece la diadema que busco | No está *Disponible*, o la tiene reservada otra persona (unos 5 minutos) | Revise su estado en Inventario; espere o elija otra |
| "Aún no tienes firma en tu perfil" | No cargó su firma | Cárguela en *Mi perfil* (se puede **una sola vez**) |
| Falta la firma del colaborador | No se recogió | Pídale que firme en pantalla |
| Aparece un colaborador "Asesor aún no contratado formalmente" | Es una asignación temporal | Ver [asignación temporal](guias-rapidas/asignacion-temporal-excel.md) |
| El colaborador no aparece en el buscador | Los empleados llegan **solo** por sincronización con la base de empleados; no se crean a mano | Pida al Administrador del Sistema que sincronice, o verifique que esté en la base |
| Devolví una diadema y quedó "En revisión" | Se registró un daño, una placa distinta o una unidad sin placa | Es lo esperado: sigue el trámite de revisión ([guía](guias-rapidas/solicitud-baja-descuento.md)) |
| Me equivoqué al registrar una devolución | Las operaciones quedan en el historial y no se editan | Avise al Administrador de Activos TI con el detalle |

## Actas

| Qué ve | Qué hacer |
|---|---|
| El acta tarda en estar lista | Espere unos segundos y recargue |
| El acta falló | El Administrador de Activos TI puede **regenerarla**; en cargas temporales use **Reintentar acta** |
| Aparece la firma equivocada | La firma sale de *Mi perfil*; consulte al Administrador del Sistema |
| No veo el menú *Actas* | El listado general es del Administrador de Activos TI; el resto descarga el acta al terminar cada operación |

## Cargas masivas por Excel

| Qué ve | Qué hacer |
|---|---|
| "El archivo no es un Excel (.xlsx) válido" | Guarde como **.xlsx** (no .xls, .csv ni .ods) |
| "Faltan columnas en el Excel" | Descargue la plantilla y no cambie nombres de columnas ni de la hoja *Datos* |
| El archivo tiene errores y no cargó nada | Es **todo o nada**: corrija las filas indicadas y vuelva a subirlo |
| "Ya existe" una placa o serial | Cada placa y serial deben ser únicos, en el archivo y en el sistema |
| La carga temporal no deja repetir el archivo | El mismo archivo no se puede cargar dos veces para la misma campaña |

Detalle: [Guía de plantillas Excel](guia-plantillas-excel.md).

## Datos y pantallas

| Qué ve | Qué hacer |
|---|---|
| Los números del panel no coinciden con lo que esperaba | Revise el **período** y los filtros de sede y categoría; algunos indicadores (solicitudes pendientes, actas, garantías) muestran el estado actual y no varían con el período |
| Un activo no tiene sede | Los activos anteriores a la regla de sedes pueden estar sin sede; pida al Administrador de Activos TI que la complete |
| Quiero cambiar la sede de un activo ya registrado | El **traslado** entre sedes aún no está disponible |
| Una diadema dada de baja reapareció | Una baja es definitiva: se crea una unidad **nueva** con otra placa ([Técnico Nivel 2](roles/tecnico-nivel-2.md)) |

## Cuándo escalar
- **Usuario, rol o permisos:** Administrador del Sistema.
- **Decisión sobre una solicitud, inventario o actas:** Administrador de Activos TI.
- **El aplicativo no responde, errores repetidos o lentitud:** Soporte de aplicaciones (ver [manual técnico](../entrega/manual-tecnico-soporte.md)).
