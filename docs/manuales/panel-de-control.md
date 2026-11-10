# Guía: estadísticas del Panel de Control

**Quién la ve:** todos los roles, incluido Invitado · **Dónde:** menú **Panel de Control**

El panel resume el estado del inventario con **seis indicadores**. Al pulsar uno se abre su detalle con gráficas; pulse **Cerrar** para volver.

> Las capturas son de datos de prueba y pueden diferir ligeramente de la versión actual (por ejemplo, filtros por sede y categoría, o estadísticas de YubiKey).

![Panel de Control con los seis indicadores](img/panel-control.png)

| Indicador | Qué muestra |
|---|---|
| **Inventario Total** | Unidades en total, cuántas están disponibles y cuántas asignadas, con su valor |
| **Asignaciones Abiertas** | Asignaciones vigentes y cuántas se cerraron en el período, con el promedio de días de duración |
| **Solicitudes Pendientes** | Bajas y descuentos por resolver y la tasa de aprobación |
| **Garantías Activas** | Garantías vigentes y cuántas vencen en 30 y 60 días |
| **Retirados con Activos** | Personas ya retiradas que aún tienen activos pendientes, y el valor en riesgo |
| **Actas Generadas** | Actas del período y la tasa de éxito en su generación |

## Inventario
Distribución de las unidades por estado (Disponible, Asignado, En revisión, Dado de baja) y por tipo o marca.

![Detalle de Inventario](img/panel-inventario.png)

## Asignaciones
Tendencia mensual de asignaciones y devoluciones, distribución por tipo (Permanente o Temporal) y por área, y un resumen de las devoluciones del período (sin novedad, con novedad, cerradas y días promedio).

![Detalle de Asignaciones](img/panel-asignaciones.png)
![Detalle de Asignaciones: por tipo y por área](img/panel-asignaciones-detalle.png)

## Solicitudes de baja y descuento
Tendencia mensual (aprobadas, bajas, descuentos y rechazadas), distribución por estado y por tipo de solicitud.

![Detalle de Solicitudes](img/panel-solicitudes.png)
![Detalle de Solicitudes: estado y tipo](img/panel-solicitudes-detalle.png)

## Garantías
Próximos vencimientos, garantías por tipo o marca y las diez que vencen primero.

![Detalle de Garantías](img/panel-garantias.png)

## Retirados con activos
Empleados inactivos por área, total de activos pendientes, valor en riesgo y días promedio desde la desactivación. La lista de **casos críticos** ordena a quienes llevan más días sin devolver.

![Detalle de Retirados](img/panel-retirados.png)
![Casos críticos](img/panel-retirados-casos-criticos.png)

> La tabla de casos críticos y el detalle de retirados solo están disponibles para quien tiene permiso de **ver retirados con activos pendientes** (Administrador de Activos TI y del Sistema por defecto). En las capturas de este manual los nombres y documentos están ocultos.

## Actas
Tendencia mensual de generación, actas por tipo de operación y por sede, y resumen (total, lotes, con error y tasa de éxito).

![Detalle de Actas](img/panel-actas.png)
![Detalle de Actas: por tipo y sede](img/panel-actas-detalle.png)

## Inventario por categoría
Desde **Inventario & Lotes** se consulta cada categoría con su tarjetero (total, en uso, disponible, valor) y el listado con filtros.

![Inventario de diademas](img/inventario-diademas.png)
![Inventario de activos](img/inventario-activos.png)
