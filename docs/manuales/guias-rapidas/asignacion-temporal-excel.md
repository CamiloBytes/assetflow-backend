# Guía rápida: asignación temporal por Excel (campañas hispanas)

**Quién carga:** Técnico Nivel 1/2, Administrador de Activos TI · **Quién aprueba la conversión:** Administrador de Activos TI o del Sistema
**Dónde:** Asignaciones & Actas → **Asignación por Grupo** y **Pendientes de Aprobación**

Sirve para entregar diademas a un grupo de asesores **en capacitación, antes de su contratación**. La diadema temporal queda reservada y **cuenta para la regla de una por persona**.

```mermaid
flowchart LR
    A([Capacitación<br/>antes de la contratación]) --> B[/Carga temporal por Excel<br/>con identificador de persona/]
    B --> C[Diadema reservada<br/>cuenta para el cupo único]
    C --> D{¿Contratación registrada<br/>en la base de empleados?}
    D -- Sí --> E[Conversión a asignación regular<br/>Admin. aprueba]
    D -- No --> C
    E --> F([Asignación regular<br/>historial conservado])
```

## 1. Preparar el Excel
Una fila por asesor, con las columnas:

| Columna | Contenido |
|---|---|
| **Documento** | Identificación del asesor. **Obligatoria**: permite reconocerlo al formalizar la contratación |
| **Nombre** | Nombre del asesor |
| **Placa activo** | Placa de la diadema que se le entrega |

- Cada placa debe existir y estar **Disponible**.
- No repita placas ni asesores con una asignación vigente.
- El sistema valida el archivo por contenido; use solo `.xlsx`.

## 2. Cargar
1. **Asignación por Grupo** → **Asignar grupo**.
2. Elija la **campaña** (área) y el **formador**; cargue el Excel.
3. Revise la validación: si hay errores se indican por fila y **no se crea nada** hasta corregirlos (todo se registra o nada).
4. Confirme. El sistema crea la **carga** con un código `TMP-AAAA-NNNN`, deja las diademas asignadas y genera **un acta por asesor** (con la firma de cada asesor y una firma de TI).

**Importante:** el mismo archivo no se puede cargar dos veces para la misma campaña. Si un acta falla, use **Reintentar acta** en el detalle de la carga.

## 3. Cuando el asesor es contratado
1. Un administrador **sincroniza empleados** con la base de empleados.
2. Si el documento coincide, la asignación pasa a **Pendiente de aprobación** y aparece en **Pendientes de Aprobación** (también como *contratación detectada*).
3. El administrador **aprueba** → la asignación pasa a **Permanente** y se vincula al registro laboral (el historial se conserva).
   **Rechaza** → vuelve a **Temporal**.

## Preguntas frecuentes
| Pregunta | Respuesta |
|---|---|
| ¿Puede el asesor recibir otra diadema mientras es temporal? | No: la temporal ya ocupa su cupo único |
| ¿Qué pasa si el documento no coincide al contratar? | No se detecta la contratación; corrija el identificador y vuelva a sincronizar |
| ¿Dónde veo las cargas anteriores? | En **Asignación por Grupo** (detalle de cada carga) |

![Asignar grupo: campaña y formador](../img/asignacion-grupo-1-formador.png)
*Paso 1 del modal: campaña, cédula y nombre del formador, y sede.*

![Asignar grupo: archivo Excel](../img/asignacion-grupo-2-archivo.png)
*Paso 2: descargar la plantilla oficial, seleccionar el Excel (Documento, Nombre y Placa activo) y **Validar archivo**.*
