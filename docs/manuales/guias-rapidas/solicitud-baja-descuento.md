# Guía rápida: solicitudes de baja y descuento

**Dónde:** menú **Bajas & Descuentos**

Hay dos orígenes, y cambian quién interviene:

| Origen | Niveles | Quién interviene |
|---|---|---|
| **Automática**: la crea el sistema al devolver una unidad con novedad | **Dos** | Técnico Nivel 2 revisa → Administrador de Activos decide |
| **Manual**: la crea un técnico o administrador | **Uno** | Administrador de Activos decide |

## Solicitud automática (por devolución)

```mermaid
flowchart LR
    A([Devolución con novedad]) --> B[Solicitud PENDIENTE]
    B --> C{Revisión Nivel 1<br/>Técnico N2}
    C -- Rechaza --> D([RECHAZADA<br/>termina aquí])
    C -- Aprueba --> E[APROBADA_NIVEL_1]
    E --> F{Decisión final<br/>Admin. de Activos}
    F -- Aprueba --> G([APROBADA])
    F -- Rechaza --> H([RECHAZADA])
```

**Técnico Nivel 2:** abra la cola de Nivel 1, revise la devolución y sus soportes, y apruebe o rechace con motivo.
**Administrador de Activos:** solo ve en su cola las que ya pasaron el Nivel 1. Aprueba o rechaza con motivo.

## Qué ocurre al decidir

| Tipo | Si se **aprueba** | Si se **rechaza** |
|---|---|---|
| **Baja** | La unidad pasa a **Dado de baja**, **definitivo** | Queda **En revisión** hasta decidir qué hacer |
| **Descuento** | Queda registrado el descuento al colaborador | Queda registrado el rechazo y el motivo |
| **Revisión** (unidad recibida distinta) | La unidad vuelve a **Disponible** | Queda **En revisión** |

## Crear una solicitud manual
1. **Bajas & Descuentos** → crear solicitud.
2. Elija el tipo (baja o descuento), la unidad o colaborador y escriba el motivo con los soportes.
3. Envíe. Queda **Pendiente** para el Administrador de Activos.

## Casos relacionados
- **Unidad distinta a la asignada:** el Nivel 2 lo ve; **lo resuelve el Administrador de Activos**.
- **Unidad recibida sin identificar:** el Nivel 2 o el Administrador confirma o descarta su identidad.
- **Reaparece una diadema dada de baja:** nunca revive; si funciona se crea una unidad nueva con otra placa.

## Reglas
- **No hay autoaprobación:** quien revisa no decide el nivel final.
- Todo queda con responsable, fecha, observaciones y motivo en **Auditoría & Historial**.
- El **motivo es obligatorio** al aprobar o rechazar.

> 📷 Captura pendiente: cola de Nivel 1 y modal de decisión.
