# Manual del Administrador del Sistema

**Su función:** controlar **quién entra y qué puede hacer**. Configura usuarios, roles y permisos, y mantiene la sincronización de empleados.
Por defecto **no** opera asignaciones ni devoluciones, ni decide solicitudes: esa separación es intencional.

## 1. Qué ve en el menú

**Panel de Control**, **Inventario & Lotes** (consulta), **Asignaciones & Actas** (consulta de cargas temporales y *Pendientes de Aprobación*), **Sedes & Verificación**, **Control Retirados**, **Bajas & Descuentos** (consulta e historial), **Trazabilidad & Garantías**, **Auditoría & Historial**, **Usuarios & Roles** y **Roles y permisos**.

## 2. Tareas exclusivas (nadie más puede hacerlas)

| Tarea | Dónde |
|---|---|
| Crear usuarios, asociarlos a un rol, activarlos o desactivarlos | Usuarios & Roles |
| Cambiar los permisos de un **rol** | Roles y permisos |
| Quitarle capacidades a un **usuario** concreto | Usuarios & Roles → **Permisos del usuario** (y **Restablecer al rol** para volver a lo normal) |
| Sincronizar empleados con la base de empleados | Usuarios & Roles → **Sincronizar empleados** → **Sincronizar ahora** |
| Ejecutar y consultar la **carga histórica** de diademas desde Excel | Inventario |

> Los empleados **no se crean a mano**: entran solo por la sincronización con la base de empleados.
> La **campaña** de cada empleado se toma de la columna *Cliente* de esa base.

## 3. Cómo gestionar permisos

1. **Roles y permisos** → elija el rol → marque o desmarque capacidades → guarde.
2. Para un usuario concreto, abra **Permisos del usuario** en su fila y desmarque lo que **no** debe poder hacer. Un usuario solo puede tener un **subconjunto** de lo que tiene su rol (no se le puede dar más).
3. Cada cambio queda registrado con quién lo hizo.

**Límites (techo de capacidades):**
- **Invitado** nunca recibe capacidades.
- Las capacidades **sensibles** (aprobar, resolver, anular, carga histórica) solo se pueden quitar o devolver a los roles que ya las tienen por defecto; **no** se extienden a otros. Ver [Matriz de permisos](../matriz-permisos.md).
- Gestionar usuarios, permisos y sincronización siguen siendo solo suyos, para que nunca se pierda el acceso para corregir permisos.

> ⚠️ Si un rol deja de funcionar de un momento a otro, revise primero *Roles y permisos*: un rol sin capacidades responde "No tienes permisos para realizar esta acción" en todo.

## 4. Buenas prácticas de acceso

- Asigne el **rol mínimo** que la persona necesita; use permisos por usuario antes que cambiar un rol completo.
- No comparta cuentas: las actas y el historial identifican a la persona que firma.
- Retire el acceso el mismo día que alguien deja el cargo.
- Revise **Auditoría & Historial** periódicamente.
- Tras un despliegue nuevo, todos los usuarios deben iniciar sesión una vez.

## 5. Qué puede ver pero no hacer

Asignar, devolver, crear solicitudes o aprobar el Nivel 1 y la decisión final (según permisos por defecto). Si necesita operar, solicite que lo haga un técnico o el Administrador de Activos TI, o asigne esa capacidad conscientemente.
