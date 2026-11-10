# Manual del Técnico Nivel 2

**Su función:** todo lo del Técnico Nivel 1 **más** la **revisión de primer nivel**: valida los casos que genera una devolución con novedad y revisa sus soportes. **No toma la decisión final**; esa es del Administrador de Activos TI.

> Todo lo operativo (asignar, devolver, actas, cargas temporales, solicitudes, perfil y firma) funciona igual que para el
> [Técnico Nivel 1](tecnico-nivel-1.md). Este manual solo describe lo adicional.

## 1. Qué más ve en el menú

- **Bajas & Descuentos** con las **colas de solicitudes**, los **casos de unidad distinta a la asignada** y las **unidades recibidas sin identificar**.

## 2. Qué más puede hacer

| Tarea | Dónde | Resultado |
|---|---|---|
| Revisar una solicitud (Nivel 1) | Bajas & Descuentos → cola de Nivel 1 | La aprueba y pasa al Administrador, o la rechaza y termina |
| Ver los casos de unidad distinta a la asignada | Bajas & Descuentos | Consulta; **no** los resuelve |
| Confirmar o descartar la identidad de una unidad recibida sin placa | Bajas & Descuentos → identificaciones | Cierra el caso de identificación |
| Reportar la reaparición de una diadema dada de baja | Inventario → fila de la diadema | Ver sección 4 |

## 3. Cómo se revisa una solicitud (Nivel 1)

Las solicitudes que crea el sistema por una devolución con novedad siguen dos niveles:

```mermaid
flowchart LR
    A([Devolución con novedad]) --> B[Solicitud PENDIENTE]
    B --> C{¿Revisión Nivel 1<br/>Técnico N2?}
    C -- Aprueba --> D[APROBADA_NIVEL_1]
    C -- Rechaza --> E([RECHAZADA<br/>termina aquí])
    D --> F{¿Decisión final<br/>Admin. de Activos?}
    F -- Aprueba --> G([APROBADA])
    F -- Rechaza --> H([RECHAZADA])
```

1. Abra **Bajas & Descuentos** y entre a la cola de Nivel 1.
2. Revise el caso: qué pasó en la devolución, observaciones, evaluación de la unidad y soportes.
3. **Aprobar** (pasa al Administrador de Activos) o **Rechazar** (la solicitud termina). En ambos casos escriba el motivo.

**Regla de separación:** usted valida, el Administrador de Activos decide. No existe autoaprobación: la decisión final no se puede hacer desde el Nivel 1.

## 4. Reaparición de una diadema dada de baja

Una diadema dada de baja **nunca revive**. Si reaparece:

- **No funcional:** se confirma la baja y solo queda auditado.
- **Funcional:** se crea una unidad **nueva** con una placa nueva, enlazada a la anterior; la fila vieja sigue dada de baja para siempre y su placa no se reutiliza.

## 5. Qué no puede hacer

| Necesita… | Pida a… |
|---|---|
| Decisión final de una solicitud | Administrador de Activos TI |
| Resolver un caso de unidad distinta a la asignada | Administrador de Activos TI |
| Crear inventario o importar | Administrador de Activos TI |
| Cambiar permisos o usuarios | Administrador del Sistema |
