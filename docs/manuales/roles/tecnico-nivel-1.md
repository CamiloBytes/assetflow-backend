# Manual del Técnico Nivel 1

**Su función:** entregar y recibir diademas/YubiKey, dejar el acta firmada y reportar cualquier novedad.
**No decide** sobre bajas ni descuentos: eso lo valida el Técnico Nivel 2 y lo aprueba el Administrador de Activos TI.

## 1. Primer ingreso

1. Entre con su correo y contraseña (o por *Inicia sesión* si su empresa usa inicio de sesión único).
2. Abra **Mi perfil** (su nombre, arriba a la derecha) y complete cédula, teléfono y **su firma**.
   - La firma **solo se puede cargar una vez**; revísela bien antes de guardar.
   - Sin firma cargada no puede generar actas ("Falta cargarla en Mi perfil").
3. Si la sesión expira verá "Tu sesión expiró. Vuelve a iniciar sesión para continuar."

![Pantalla de inicio de sesión](../img/login.png)
*Inicio de sesión: con correo y contraseña, o con la cuenta Microsoft (SAML).*

![Mi perfil con el bloque de firma](../img/mi-perfil-firma.png)
*Mi perfil: cédula, teléfono y firma para las actas (estado "Pendiente" hasta que se guarda).*

## 2. Qué ve en el menú

- **Panel de Control** (resumen y gráficas).
- **Inventario & Lotes**: Diademas, YubiKey, Activos, Licencias (consulta).
- **Asignaciones & Actas**: **Gestión**, y **Asignación por Grupo** (cargas temporales).
- **Sedes & Verificación**.
- **Bajas & Descuentos** (para crear solicitudes).
- **Trazabilidad & Garantías** y **Auditoría & Historial**.

No ve: *Pendientes de Aprobación*, *Actas* (listado general), *Control Retirados*, *Proveedores*, *Usuarios & Roles*, *Roles y permisos*.

## 3. Qué puede hacer

| Tarea | Dónde | Guía |
|---|---|---|
| Entregar una diadema a un colaborador | Asignaciones & Actas → Gestión | [Asignar una diadema](../guias-rapidas/asignar-diadema.md) |
| Recibir una diadema (con o sin novedad) | Asignaciones & Actas → Gestión | [Devolver una diadema](../guias-rapidas/devolver-diadema.md) |
| Cambiar una unidad por otra en el mismo acto | Gestión → *Cambio de unidad* | [Devolver una diadema](../guias-rapidas/devolver-diadema.md) |
| Cargar asignaciones temporales por Excel | Asignaciones & Actas → Asignación por Grupo | [Asignación temporal](../guias-rapidas/asignacion-temporal-excel.md) |
| Generar y descargar actas | Al terminar la operación | [Leer un acta](../guias-rapidas/leer-acta.md) |
| Corregir placa, serial o valor de un activo | Inventario → fila del activo | — |
| Operar la verificación de inventario de una sede | Sedes & Verificación | — |
| Crear una solicitud de baja o descuento | Bajas & Descuentos | [Solicitudes](../guias-rapidas/solicitud-baja-descuento.md) |

## 4. Reglas que debe conocer

- **Una diadema por persona.** Si el colaborador ya tiene una asignación vigente —incluida una temporal— el sistema bloquea la nueva y muestra el motivo.
- Al **seleccionar** una diadema para entregarla, otros usuarios no pueden tomarla durante unos 5 minutos; si no concluye la operación, se libera sola.
- **Toda devolución se evalúa.** Si hay daño u otra novedad, el sistema **no** deja la unidad disponible: pasa a *En revisión* y se abre el trámite de baja y descuento. Usted no decide ese resultado; lo calcula el sistema según lo que registre.
- Registre las observaciones con claridad: quedan en el historial y en el acta.

## 5. Qué no puede hacer (y a quién acudir)

| Necesita… | Pida a… |
|---|---|
| Aprobar, rechazar o revisar una solicitud | Técnico Nivel 2 (revisión) o Administrador de Activos TI (decisión final) |
| Crear diademas, lotes o importar inventario | Administrador de Activos TI |
| Aprobar una asignación temporal ya contratada | Administrador de Activos TI |
| Cambiar su rol, o recuperar un acceso | Administrador del Sistema |

## 6. Problemas frecuentes

| Síntoma | Causa probable | Qué hacer |
|---|---|---|
| "No tienes permisos para realizar esta acción" | Su rol o usuario no tiene esa capacidad | Pedir revisión al Administrador del Sistema |
| No aparece la diadema que busca | No está *Disponible* o la tiene seleccionada otra persona | Revise su estado en Inventario; espere unos minutos |
| No deja asignar | El colaborador ya tiene una asignación vigente | Registre primero su devolución |
| No genera el acta | Falta su firma o la del colaborador | Cargue su firma en *Mi perfil*; pida firmar al colaborador |
