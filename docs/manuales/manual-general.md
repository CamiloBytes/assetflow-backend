# Manual general de AQI AssesFlow

Aplicativo de **control de inventario**: registra cada activo (hoy diademas y YubiKey), a quién se asigna, su devolución, su historial completo y los documentos (actas) que respaldan cada movimiento. Sirve para saber **dónde está cada activo, quién lo tiene y qué le pasó** durante toda su vida útil.

> Este manual explica el aplicativo en general. Lo que puede hacer cada persona depende de su rol: lea después el
> [manual de su rol](README.md) y las [guías rápidas](README.md).

## 1. Qué resuelve

| Necesidad | Cómo la cubre AssesFlow |
|---|---|
| Saber qué tiene cada colaborador | Cada activo se controla por separado, con placa única y responsable |
| Evitar entregas duplicadas | Una sola asignación vigente por persona (incluida la temporal) |
| Dejar constancia | Acta normalizada y firmada en cada entrega y devolución |
| No perder los casos con novedad | Daño, placa distinta o unidad sin placa pasan por revisión y aprobación |
| Rendir cuentas | Historial y auditoría de quién hizo qué y cuándo |

## 2. Cómo ingresar

1. Abra la dirección del aplicativo que le entregó TI.
2. Elija una de dos formas:
   - **Iniciar sesión con Microsoft** (cuenta corporativa, inicio de sesión único).
   - **Correo y contraseña** (cuenta local), si su organización la habilitó para usted.
3. La sesión caduca por inactividad: verá "Tu sesión expiró. Vuelve a iniciar sesión para continuar."

![Inicio de sesión](img/login.png)

**Importante**
- Sus accesos los crea el **Administrador del Sistema**. Si no puede entrar, pídale que revise su usuario.
- Tras 5 intentos fallidos la cuenta se bloquea 15 minutos.
- No comparta su usuario: las actas y el historial quedan a su nombre.

## 3. Recorrido por la pantalla

Arriba: buscador de colaboradores, notificaciones (campana), aviso de firma pendiente y su perfil. A la izquierda: el menú. Qué opciones ve depende de su rol.

| Menú | Para qué sirve |
|---|---|
| **Panel de Control** | Indicadores y gráficas del inventario ([guía](panel-de-control.md)) |
| **Inventario & Lotes** | Consultar y administrar diademas, YubiKey, activos y licencias; ingresos por lote |
| **Asignaciones & Actas** | **Gestión** (entregar/recibir), **Pendientes de Aprobación** y **Asignación por Grupo** |
| **Actas** | Listado general de actas (Administrador de Activos TI) |
| **Sedes & Verificación** | Sedes y verificación de inventario por sede |
| **Proveedores** | Catálogo de proveedores |
| **Control Retirados** | Personas retiradas que aún tienen activos |
| **Bajas & Descuentos** | Solicitudes, casos de unidad distinta e identificaciones pendientes |
| **Trazabilidad & Garantías** | Historial de cada activo y garantías |
| **Auditoría & Historial** | Registro de movimientos y decisiones |
| **Usuarios & Roles** / **Roles y permisos** | Solo Administrador del Sistema |

Su **perfil** (arriba a la derecha) guarda sus datos y su **firma para las actas**, que se carga una sola vez.

![Mi perfil](img/mi-perfil-firma.png)

## 4. Cómo viaja un activo

```mermaid
flowchart LR
    A([Ingreso al inventario]) --> B[Disponible]
    B -->|Asignación| C[Asignado]
    C -->|Devolución sin novedad| B
    C -->|Devolución con novedad| D[En revisión]
    D -->|Baja aprobada| E([Dado de baja<br/>definitivo])
    D -->|Revisión aprobada| B
```

| Estado | Qué significa |
|---|---|
| **Disponible** | Lista para entregarse |
| **Asignado** | Con un colaborador; cuenta como su asignación vigente |
| **En revisión** | Con una novedad por decidir; no se puede asignar |
| **En garantía** | Enviada a garantía |
| **Dado de baja** | Fuera del inventario de forma **definitiva**; si la unidad reaparece se crea una nueva con otra placa |

## 5. Las cuatro reglas que más importan

1. **Una asignación vigente por persona.** Si ya tiene una diadema —también si es temporal— no se le puede dar otra.
2. **Toda devolución se evalúa.** Una novedad nunca deja la unidad disponible por sí sola: pasa por revisión y aprobación.
3. **Quien revisa no decide.** El Técnico Nivel 2 valida y el Administrador de Activos TI decide; no hay autoaprobación.
4. **Todo deja rastro.** Cada movimiento guarda responsable, fecha, observaciones y soportes.

## 6. Procesos principales

| Proceso | Guía |
|---|---|
| Entregar una diadema | [Asignar una diadema](guias-rapidas/asignar-diadema.md) |
| Recibir una diadema | [Devolver una diadema](guias-rapidas/devolver-diadema.md) |
| Capacitación antes de la contratación | [Asignación temporal por Excel](guias-rapidas/asignacion-temporal-excel.md) |
| Bajas y descuentos | [Solicitudes](guias-rapidas/solicitud-baja-descuento.md) |
| Documentos firmados | [Leer y generar un acta](guias-rapidas/leer-acta.md) |
| Cargas masivas | [Guía de plantillas Excel](guia-plantillas-excel.md) |

## 7. Notificaciones y tiempo real

- La **campana** avisa de eventos que le conciernen (por ejemplo, solicitudes por revisar).
- Las pantallas se **actualizan solas** cuando otra persona hace un cambio, y una diadema que alguien está entregando se **reserva unos 5 minutos** para que no se entregue dos veces.

## 8. Primer día: lista rápida

- [ ] Ingresó con su usuario.
- [ ] Cargó su **firma** en *Mi perfil* (si su rol genera actas).
- [ ] Revisó el menú de su rol y leyó su manual.
- [ ] Probó la guía de su proceso principal con un registro de práctica.
- [ ] Sabe a quién escribir si algo no funciona: [preguntas frecuentes](preguntas-frecuentes.md).
