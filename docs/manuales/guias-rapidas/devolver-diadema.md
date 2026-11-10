# Guía rápida: devolver una diadema

**Quién:** Técnico Nivel 1, Técnico Nivel 2, Administrador de Activos TI · **Dónde:** Asignaciones & Actas → **Gestión** → **Devolución**

## Qué pasa según lo que registre

El sistema decide el resultado a partir de las respuestas de inspección; usted no elige el estado final.

```mermaid
flowchart LR
    A([Devolución]) --> B[Técnico N1 recibe la diadema<br/>y registra su condición]
    B --> C{¿Hay daño u otra novedad?}
    C -- No --> D([Estado: Disponible])
    C -- Sí --> E[Técnico N2 valida el caso<br/>y sus soportes]
    E --> F[Admin. de Activos toma<br/>la decisión final]
    F --> G{¿Se aprueba?}
    G -- Sí --> H[Ejecutar la acción autorizada]
    G -- No --> I[Mantener estado previo<br/>y guardar el motivo]
    H --> J([Decisión registrada])
    I --> J
```

| Situación al recibir | Resultado |
|---|---|
| Misma unidad, funcional, placa correcta | **Disponible**, sin solicitudes |
| Misma unidad, dañada | **En revisión** + solicitudes de **baja** y **descuento** |
| Sin placa, se confirma que es la misma y funciona | Se coloca la placa nueva y queda **Disponible** |
| Sin placa, no se puede confirmar | **En revisión** + baja y descuento |
| Placa de **otra** unidad | La original queda **En revisión** (baja y descuento); la recibida queda **En revisión** con una solicitud de revisión |

## Pasos
1. En **Gestión**, elija **Tipo de operación: Devolución**.
2. Busque al colaborador. Verá sus **dispositivos actualmente asignados**.
   - Si no tiene ninguno: *Este colaborador no tiene diademas asignadas actualmente.*
3. Elija la **diadema a devolver**.
4. Complete la **Evaluación de la unidad** (cuestionario de inspección). Las preguntas obligatorias sin responder aparecen resaltadas.
   - Indique si la unidad es **funcional**.
   - Digite la **placa** de la unidad que realmente recibe. Si no tiene placa visible, marque **sin placa** e indique si pudo confirmar por otro medio que es la misma.
   - Si recibe una unidad distinta, explique en *Observaciones* por qué no es la asignada.
5. Recoja la **firma del colaborador que devuelve**.
6. Pulse **DEVOLVER**. Se muestra el **resultado de la devolución** y se genera el acta.

**Cambio de unidad:** si el colaborador devuelve una diadema y recibe otra en el mismo acto, use *Cambio de unidad* ("Devuelve esta diadema y recibe otra en el mismo acto"). Además de la devolución, firma la entrega de la nueva.

![Devolución: colaborador y diadema a devolver](../img/devolver-1-colaborador-dispositivo.png)
*Devolución de Diadema: se busca al colaborador y se elige la diadema que entrega.*

![Devolución: sede, operación e inspección](../img/devolver-2-sede-operacion-inspeccion.png)
*Tipo de operación (Devolución o Cambio de unidad) e inspección de la unidad recibida.*

![Devolución: inspección y firma de quien devuelve](../img/devolver-3-inspeccion-firma.png)
*Preguntas de inspección (¿funcional?, ¿daño físico?, ¿placa visible?), número de placa recibida y firma de recepción.*

> 📷 Captura pendiente: modal con el resultado de la devolución.

## Reglas
- La unidad **asignada originalmente** nunca se reemplaza por la que se recibe: ambas quedan en el historial.
- **Ninguna** unidad con novedad vuelve a Disponible automáticamente.
- Una unidad que la persona devuelve pero ya figura con otro empleado o dada de baja se trata como **anomalía**: no se modifica sin revisión.
- Lo que sigue (revisión y decisión) lo hacen el Técnico Nivel 2 y el Administrador de Activos. Ver [Solicitudes](solicitud-baja-descuento.md).
