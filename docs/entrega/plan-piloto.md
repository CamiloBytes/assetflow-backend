# Plan de piloto — Etapa 1

> **Decisión tomada:** el piloto se hace con **una sola campaña**. **No se carga historial.** Se **censa** físicamente sus diademas, se cargan al sistema y cada una se **asigna a la persona que la tiene hoy**. Ese momento es la **fecha de corte**: a partir de ella, **todo** movimiento de esa campaña se registra **solo en AssesFlow**.
>
> Los plazos son una propuesta. El plan de la Etapa 1 prevé la semana 7 para pulir y la **semana 8 para el piloto**. Falta definir **qué campaña**.

## 1. Objetivo
Validar con uso real que AssesFlow controla el ciclo completo de diademas en una campaña acotada, con su inventario real cuadrado contra el físico, **antes** de extenderlo a toda la operación.

## 1.1 La fecha de corte

Es el punto de partida del piloto: la **foto de hoy** de la campaña.

| Antes de la fecha de corte | Desde la fecha de corte |
|---|---|
| Lo que hubo antes (asignaciones y devoluciones pasadas) **no se migra** | El **historial de cada diadema empieza** ese día en AssesFlow |
| Solo se toma **quién tiene cada diadema hoy** | Toda entrega, devolución, novedad, baja o descuento de la campaña se registra **solo** en el aplicativo |
| El Excel anterior se **archiva** como consulta del pasado | El Excel anterior **deja de actualizarse** para esa campaña |

**Regla:** desde la fecha de corte no se llevan dos registros paralelos para la campaña. Si algo se mueve y no está en AssesFlow, **no existió**.

## 2. Cómo funciona

```mermaid
flowchart LR
    A([Elegir campaña]) --> B[Censar diademas<br/>en físico]
    B --> C[/Armar el Excel de carga/]
    C --> D[Importar y cuadrar<br/>contra el censo]
    D --> E[Asignar cada diadema<br/>a quien la tiene]
    E --> F[Operar la campaña<br/>en AssesFlow]
    F --> G{¿Cumple los<br/>indicadores?}
    G -- Sí --> H([Extender a más campañas])
    G -- No --> I[Corregir y repetir]
    I --> F
```

## 3. Alcance
- **Incluye:** las diademas y los colaboradores de la campaña piloto; asignación, devolución con y sin novedad, actas, solicitudes de baja y descuento (dos niveles), notificaciones y permisos por rol.
- **No incluye:** el **historial anterior** de la campaña ni de su personal, otras campañas, la carga histórica general, ni activos de TI (Etapa 2) y otros bienes (Etapa 3).

## 4. Participantes

| Rol en el piloto | Quién |
|---|---|
| Líderes del piloto y pruebas | Camilo Parra · Jose Fandiño |
| Censo físico | *por definir* (técnicos con un responsable de la campaña) |
| Operación (Técnicos N1 y N2) | *por definir* |
| Decisión (Administrador de Activos TI) | *por definir* |
| Administración de accesos | *por definir* (Administrador del Sistema) |
| Soporte técnico | Lizbeidy Coneo (Service Desk) · Leonard Escorcia · German Payares Ayola |
| **Campaña piloto** | ⚠ **por definir** |

**Cómo elegir la campaña (sugerencia):** tamaño manejable, un responsable que acompañe, empleados correctamente sincronizados con su campaña (columna *Cliente* de la base de empleados) y poca rotación durante la semana del piloto.

## 5. Paso 1 — Censo físico de la campaña

Se verifica **diadema por diadema**, en físico, y se registra:

| Dato | Para qué |
|---|---|
| Placa | Es el identificador único; debe ser legible y no repetirse |
| Serial | Evita duplicados; opcional pero recomendado |
| Marca y modelo | Agrupa el inventario por tipo |
| Valor | Para el control de descuentos |
| Estado físico (funcional, dañada) | Define si queda disponible o en revisión |
| **Quién la tiene** (cédula y nombre) | Para asignarla a su portador |
| Sede | Todo activo pertenece a una sede (77-1, 77-2, TOBERIN) |

Casos que hay que resolver **durante** el censo:

| Caso | Qué hacer |
|---|---|
| Diadema **sin placa** visible | Asignarle una placa nueva y registrarla antes de la carga |
| Diadema **sin portador** (en bodega) | Queda **Disponible** |
| Persona con **dos** diademas | Solo se permite una vigente: decidir cuál queda y devolver la otra |
| Portador **no aparece** en la base de empleados | Corregir en RRHH y sincronizar; no se crean empleados a mano |
| Diadema **dañada** | Se carga y se maneja por el proceso de novedad, sin asignarla |
| Placa **repetida** en dos unidades | Resolver antes de cargar |

> Una persona que ya tiene una diadema no puede recibir otra: el censo debe dejar **una sola** por persona.

## 6. Paso 2 — Carga del inventario
1. **Respaldo** de la base y del almacenamiento ([manual técnico, §7](manual-tecnico-soporte.md#7-copias-de-seguridad-y-restauración)).
2. Armar el Excel con la [plantilla de importación](../manuales/guia-plantillas-excel.md#1-importar-diademas-o-yubikey) (`numero_activo`, `marca`, `modelo`, `serial`, `valor_unitario`).
3. Indicar al subir: proveedor, **sede** y fecha de ingreso.
4. Si hay errores, **no se carga nada**: corregir las filas indicadas y subir de nuevo.
5. **Cuadrar**: el total en *Inventario* debe ser igual al del censo.

## 7. Paso 3 — Asignar a quien la tiene hoy (fecha de corte)
Para cada diadema con portador, desde **Asignaciones & Actas → Gestión** (*Entrega / Asignación*):

1. Buscar al colaborador (debe estar activo y sincronizado).
2. Elegir su diadema por placa y la **sede**.
3. Tipo **Permanente** (o **Temporal** si es un asesor en capacitación, ver [guía](../manuales/guias-rapidas/asignacion-temporal-excel.md)).
4. Recoger la **firma del colaborador**; el técnico firma con la suya (cargada en *Mi perfil*).
5. **ASIGNAR**: queda el acta y la diadema figura **Asignada** a esa persona.

Esto formaliza la custodia: cada persona queda con su **acta firmada**, que será el primer registro de su diadema en el sistema. Al terminar este paso queda marcada la **fecha de corte**. Para varios asesores temporales a la vez use la [carga por grupo](../manuales/guias-rapidas/asignacion-temporal-excel.md).

**Control del avance:** llevar una lista (cuántas diademas, cuántas asignadas, cuántas pendientes) y cerrar el paso cuando el sistema coincida con el censo.

## 8. Paso 4 — La campaña se rige por el aplicativo
Desde la fecha de corte, **todo** movimiento de la campaña se registra en AssesFlow: entregas nuevas, devoluciones (con y sin novedad), cambios de unidad y solicitudes de baja y descuento. El Excel anterior se **archiva** (solo consulta del pasado) y deja de ser la fuente de verdad **para esa campaña**.

- Avisar a la campaña **la fecha de corte** y el cambio de forma de trabajo.
- Nadie entrega ni recibe una diadema por fuera del aplicativo.
- Las diademas que se devuelvan a bodega y se vuelvan a entregar pasan por el mismo flujo.

## 9. Preparación (antes del piloto)
- [ ] Aprobación para salir a un entorno de uso real ([runbook](runbook-preproduccion.md)).
- [ ] Campaña elegida y responsable asignado.
- [ ] Usuarios creados con su rol y **firma cargada**.
- [ ] Empleados de la campaña sincronizados.
- [ ] Censo terminado y Excel validado.
- [ ] **Fecha de corte** definida y comunicada a la campaña.
- [ ] Excel anterior de la campaña **archivado** (solo lectura) para consulta del pasado.
- [ ] Participantes capacitados ([plan de capacitación](plan-capacitacion.md)).
- [ ] Respaldo previo hecho y restauración probada.

## 10. Cronograma propuesto

| Día | Actividad |
|---|---|
| Previo | Censo, armado del Excel, capacitación y comunicación de la fecha de corte |
| 1 | Respaldo, importación y cuadre contra el censo |
| 1–2 | Asignación de cada diadema a su portador, con acta firmada → **fecha de corte** |
| 3 | Desde aquí, la campaña opera **solo** en AssesFlow: entregas y devoluciones nuevas |
| 3–4 | Casos con novedad: daño, placa distinta, sin placa → revisión y decisión |
| 5 | Revisión: indicadores, hallazgos y decisión de continuar |

## 11. Soporte durante el piloto
- Un **canal único** de reporte (*por definir*), con tiempo de respuesta acordado.
- Registro de **hallazgos** con captura y hora ([formato](plan-pruebas-aceptacion.md#registro-de-hallazgos)).
- Revisión diaria breve con el equipo (15 minutos).
- Los cambios al aplicativo se agrupan y se despliegan fuera del horario de operación.

## 12. Indicadores de éxito (propuestos)

| Indicador | Meta |
|---|---|
| Diademas del censo cargadas y cuadradas con el físico | 100 % |
| Diademas asignadas a su portador con acta firmada | 100 % de las que tienen portador |
| Movimientos de la campaña registrados fuera del aplicativo tras la fecha de corte | 0 |
| Entregas duplicadas a una misma persona | 0 |
| Operaciones nuevas con acta generada y firmada | 100 % |
| Casos con novedad resueltos dentro del ciclo de aprobación | 100 % |
| Hallazgos de gravedad **alta** abiertos | 0 |
| Satisfacción de los usuarios del piloto | *por definir* |

## 13. Riesgos y respuesta

| Riesgo | Respuesta |
|---|---|
| Censo incompleto o con placas ilegibles | Revisión cruzada con el responsable de la campaña antes de cargar |
| Portadores que no están en la base de empleados | Corregir en RRHH y sincronizar antes de asignar |
| Diademas que cambian de manos durante el censo | Congelar movimientos de la campaña mientras se censa y se asigna |
| La campaña sigue usando el Excel después de la fecha de corte | Comunicar la fecha, archivar el Excel y revisar a diario que no haya movimientos fuera del aplicativo |
| Alguien necesita un dato anterior a la fecha de corte | Consultarlo en el Excel archivado; el historial en AssesFlow empieza en la fecha de corte |
| Permisos incorrectos para algún usuario | Corregir en *Permisos del usuario*; revisar la [matriz](../manuales/matriz-permisos.md) |
| Fallo de actas o de correo | [Manual técnico, §10](manual-tecnico-soporte.md#10-solución-de-problemas) |
| Error grave en datos | Restaurar el respaldo (base y almacenamiento juntos) |

## 14. Criterios de salida
- Indicadores de la sección 12 cumplidos.
- Sin hallazgos altos abiertos; los medios con plan y fecha.
- [Acta de aceptación](plan-pruebas-aceptacion.md#acta-de-aceptación) firmada.
- Decisión explícita: **extender a más campañas**, **extender el piloto** o **corregir y repetir**. Sobre el historial anterior: la carga histórica general es una decisión **aparte** y posterior; el piloto no depende de ella.
