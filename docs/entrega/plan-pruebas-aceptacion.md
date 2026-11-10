# Plan de pruebas integrales y aceptación — Etapa 1

Demuestra que AssesFlow controla el **ciclo completo de diademas**. Cada criterio de cierre de la Etapa 1 se prueba con casos concretos. Responsables: **Camilo Parra** y **Jose Fandiño**, con el Administrador de Activos TI y usuarios del área.

**Cómo usarlo:** ejecute cada caso con un usuario del rol indicado, anote el resultado y guarde la **evidencia** (captura o acta). Un criterio se acepta cuando **todos** sus casos pasan.

**Estados:** ☐ pendiente · ✅ aprobado · ❌ falló (abrir hallazgo)

## Criterio 1 — Cada diadema se identifica individualmente y tiene historial

| ID | Caso | Rol | Resultado esperado | Estado |
|---|---|---|---|---|
| C1.1 | Crear una diadema con placa y serial únicos | Admin. Activos | Queda *Disponible*, con sede | ☐ |
| C1.2 | Crear otra con la misma placa | Admin. Activos | El sistema la rechaza con mensaje claro | ☐ |
| C1.3 | Consultar el historial de una diadema | Cualquiera | Muestra ingreso, asignaciones y devoluciones | ☐ |
| C1.4 | Importar un Excel con una fila errónea | Admin. Activos | **No** se carga nada; se indica la fila | ☐ |

## Criterio 2 — Bloquea la segunda asignación vigente (incluida la temporal)

| ID | Caso | Rol | Resultado esperado | Estado |
|---|---|---|---|---|
| C2.1 | Asignar una diadema a un colaborador sin asignación | Técnico N1 | Asignada; acta generada | ☐ |
| C2.2 | Intentar asignarle una segunda | Técnico N1 | Bloqueada, muestra el motivo | ☐ |
| C2.3 | Dos usuarios eligen la misma diadema a la vez | Técnicos | Solo uno puede continuar (reserva ~5 min) | ☐ |
| C2.4 | Asignar a quien ya tiene una **temporal** | Técnico N1 | Bloqueada por la misma regla | ☐ |

## Criterio 3 — La asignación temporal se convierte al registrarse la contratación

| ID | Caso | Rol | Resultado esperado | Estado |
|---|---|---|---|---|
| C3.1 | Carga temporal con Excel válido | Técnico N1 | Carga `TMP-…`, un acta por asesor | ☐ |
| C3.2 | Repetir el mismo archivo y campaña | Técnico N1 | Rechazado (no se duplica) | ☐ |
| C3.3 | Sincronizar empleados con el asesor ya contratado | Admin. Sistema | Aparece en *Pendientes de Aprobación* | ☐ |
| C3.4 | Aprobar la conversión | Admin. Activos | Pasa a **permanente**; historial conservado | ☐ |
| C3.5 | Rechazar la conversión | Admin. Activos | Vuelve a **temporal** | ☐ |

## Criterio 4 — Asignaciones y devoluciones generan las actas normalizadas

| ID | Caso | Rol | Resultado esperado | Estado |
|---|---|---|---|---|
| C4.1 | Acta de entrega tras asignar | Técnico N1 | PDF con datos, firma del colaborador y del técnico | ☐ |
| C4.2 | Acta de devolución tras devolver | Técnico N1 | PDF con evaluación de la unidad | ☐ |
| C4.3 | Generar sin firma del técnico cargada | Técnico N1 | El sistema avisa y no genera | ☐ |
| C4.4 | Regenerar un acta | Admin. Activos | Se genera de nuevo sin perder el original | ☐ |
| C4.5 | Descargar el acta desde el listado | Admin. Activos | Descarga el PDF correcto | ☐ |

## Criterio 5 — Solicitudes conservan estado, responsables, decisión y motivo; la baja aprobada es definitiva

| ID | Caso | Rol | Resultado esperado | Estado |
|---|---|---|---|---|
| C5.1 | Devolver una diadema **sin novedad** | Técnico N1 | Queda *Disponible*, sin solicitudes | ☐ |
| C5.2 | Devolver una **dañada** | Técnico N1 | *En revisión* + solicitudes de baja y descuento | ☐ |
| C5.3 | Devolver con **placa de otra unidad** | Técnico N1 | Ambas unidades *En revisión*; caso de unidad distinta | ☐ |
| C5.4 | Devolver **sin placa** sin poder confirmar | Técnico N1 | *En revisión* + baja y descuento | ☐ |
| C5.5 | Aprobar una baja | Admin. Activos | Unidad *Dada de baja*, definitiva | ☐ |
| C5.6 | Intentar reactivar la unidad dada de baja | Cualquiera | No es posible; si reaparece se crea una **nueva** | ☐ |
| C5.7 | Revisar el historial de la solicitud | Admin. Activos | Muestra responsables, fechas y motivo | ☐ |

## Criterio 6 — No existe autoaprobación: Nivel 2 valida y Admin. de Activos decide

| ID | Caso | Rol | Resultado esperado | Estado |
|---|---|---|---|---|
| C6.1 | Técnico N1 intenta revisar una solicitud | Técnico N1 | Sin acceso (403 / no ve la cola) | ☐ |
| C6.2 | Nivel 2 aprueba el Nivel 1 | Técnico N2 | Pasa a *Aprobada nivel 1* | ☐ |
| C6.3 | Nivel 2 intenta dar la decisión final | Técnico N2 | Bloqueado | ☐ |
| C6.4 | Admin. de Activos decide **antes** del Nivel 1 | Admin. Activos | Bloqueado hasta que pase el Nivel 1 | ☐ |
| C6.5 | Nivel 2 rechaza | Técnico N2 | Termina rechazada, no llega al Administrador | ☐ |
| C6.6 | Admin. de Activos decide con motivo | Admin. Activos | Queda *Aprobada* o *Rechazada* con motivo | ☐ |

## Criterio 7 — Notificaciones en página y por correo

| ID | Caso | Rol | Resultado esperado | Estado |
|---|---|---|---|---|
| C7.1 | Se crea una solicitud para revisar | — | Aviso en la **campana** del responsable | ☐ |
| C7.2 | Misma solicitud | — | **Correo** recibido por el destinatario correcto | ☐ |
| C7.3 | Reporte semanal de bajas (viernes 17:00) | — | Correo recibido con el resumen | ☐ |
| C7.4 | Un cambio de otro usuario | Cualquiera | La pantalla se actualiza sola | ☐ |

## Criterio 8 — Datos conciliados; permisos, autenticación y soporte validados

| ID | Caso | Rol | Resultado esperado | Estado |
|---|---|---|---|---|
| C8.1 | Cuadrar el inventario del sistema con el físico en una sede | Técnico | Diferencias explicadas | ☐ |
| C8.2 | Comparar empleados sincronizados contra la base de RRHH | Admin. Sistema | Coinciden; campaña correcta | ☐ |
| C8.3 | Ingreso por SAML con un usuario de **cada rol** | Todos | Cada uno ve el menú de su rol | ☐ |
| C8.4 | Usuario no registrado intenta entrar por SAML | — | No entra | ☐ |
| C8.5 | Invitado intenta crear, modificar o aprobar | Invitado | Sin botones; las llamadas directas dan 403 | ☐ |
| C8.6 | Quitar una capacidad a un usuario y comprobarlo | Admin. Sistema | El usuario pierde esa acción | ☐ |
| C8.7 | Restaurar un respaldo en un entorno de prueba | Soporte | Datos y actas íntegros | ☐ |
| C8.8 | Soporte resuelve un caso con el manual técnico | Soporte | Resuelto sin ayuda del desarrollo | ☐ |

## Registro de hallazgos

| # | Caso | Descripción | Gravedad (alta/media/baja) | Responsable | Estado |
|---|---|---|---|---|---|
| | | | | | |

**Regla de salida:** sin hallazgos de gravedad **alta** abiertos; los de gravedad media tienen plan y fecha.

## Acta de aceptación

**Proyecto:** AQI AssesFlow — Etapa 1 (diademas) · **Fecha:** ____ / ____ / ________ · **Versión:** ________

| Criterio | Resultado | Observaciones |
|---|---|---|
| 1. Identificación individual e historial | ☐ Aceptado ☐ Con reservas | |
| 2. Bloqueo de segunda asignación | ☐ Aceptado ☐ Con reservas | |
| 3. Conversión de asignación temporal | ☐ Aceptado ☐ Con reservas | |
| 4. Actas normalizadas | ☐ Aceptado ☐ Con reservas | |
| 5. Solicitudes y baja definitiva | ☐ Aceptado ☐ Con reservas | |
| 6. Sin autoaprobación | ☐ Aceptado ☐ Con reservas | |
| 7. Notificaciones | ☐ Aceptado ☐ Con reservas | |
| 8. Datos, permisos, autenticación y soporte | ☐ Aceptado ☐ Con reservas | |

Con la aprobación de estos criterios se cierra el alcance de diademas y se inicia la configuración y carga de las categorías de TI (Etapa 2).

| Rol | Nombre | Firma | Fecha |
|---|---|---|---|
| Responsable de pruebas | Camilo Parra | | |
| Responsable de pruebas | Jose Fandiño | | |
| Administrador de Activos TI | | | |
| Soporte / Infraestructura | | | |
| Aprobación (dirección) | | | |
