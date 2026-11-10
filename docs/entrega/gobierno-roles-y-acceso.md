# Gobierno de roles y acceso

> **BORRADOR para validar con la dirección y Soporte.** Describe cómo está diseñado el aplicativo y propone la política de uso. Lo marcado **⚠ por decidir** requiere una decisión de la empresa.

## 1. Principios

1. **Mínimo privilegio:** cada persona recibe el rol más bajo que le permite trabajar.
2. **Separación de funciones:** quien registra no valida y quien valida no decide.
3. **Sin autoaprobación:** ningún rol puede aprobar su propia gestión.
4. **Trazabilidad:** toda acción queda con responsable, fecha, observaciones y soportes.
5. **Irreversibilidad controlada:** una baja aprobada es definitiva; no se "revive" una unidad.

## 2. Roles

| Rol | Función | Decide |
|---|---|---|
| **Técnico Nivel 1** | Opera: asigna, devuelve, genera actas, reporta novedades | Nada sobre bajas ni descuentos |
| **Técnico Nivel 2** | Operación + **valida** (primer nivel) las novedades | Aprueba o rechaza el Nivel 1; no la decisión final |
| **Administrador de Activos TI** | Administra inventario y **decide** (nivel final) | Aprueba o rechaza bajas, descuentos y casos de unidad distinta |
| **Administrador del Sistema** | Administra **accesos**: usuarios, roles, permisos, sincronización | No opera ni decide por defecto |
| **Invitado** | Consulta | Nada |

Matriz detallada: [matriz de permisos](../manuales/matriz-permisos.md).

## 3. Separación de funciones

| Paso | Quién lo hace | Quién **no** puede |
|---|---|---|
| Registrar una devolución con novedad | Técnico N1 / N2 | — |
| Revisar la solicitud (Nivel 1) | Técnico N2 | Técnico N1; Admin. de Activos (no antes de que pase el N1) |
| Decisión final | Administrador de Activos TI | Técnico N1 y N2 |
| Crear usuarios y dar permisos | Administrador del Sistema | Cualquier otro rol |
| Cargar inventario | Administrador de Activos TI | Técnicos |
| Carga histórica masiva | Administrador del Sistema | Los demás |

Los permisos **sensibles** (aprobar, resolver, anular, carga histórica) están protegidos por un **techo** en el sistema: solo pueden darse a los roles previstos; ni siquiera el Administrador del Sistema puede extenderlos a otros. **Invitado** nunca recibe capacidades.

## 4. Ciclo de vida de un acceso

| Momento | Quién solicita | Quién aprueba | Quién ejecuta |
|---|---|---|---|
| **Alta** | Jefe inmediato | *⚠ por decidir (Administrador de Activos TI)* | Administrador del Sistema |
| **Cambio de rol** | Jefe inmediato | *⚠ por decidir* | Administrador del Sistema |
| **Permiso especial** | Jefe inmediato, con justificación | *⚠ por decidir* | Administrador del Sistema |
| **Baja** (retiro o cambio de cargo) | RRHH / jefe inmediato | — | Administrador del Sistema, **el mismo día** |

- Todo usuario debe existir **antes** de poder entrar por SAML (no se crean cuentas automáticamente).
- Cada solicitud de acceso se guarda con fecha, solicitante y aprobador. **⚠ por decidir** dónde (correo, ticket de Service Desk).
- Los cambios de permisos quedan registrados en el log del sistema con quién los hizo.

## 5. Revisión periódica
- **Trimestral:** listar usuarios activos, su rol y sus permisos personalizados; confirmar que siguen siendo necesarios.
- **Mensual:** revisar usuarios con permisos personalizados y cuentas sin actividad.
- Dejar **evidencia** de cada revisión (fecha, responsable, ajustes). **⚠ por decidir** quién firma.

## 6. Cuentas privilegiadas
- Un número reducido de **Administradores del Sistema**; nunca cuentas compartidas.
- La contraseña del administrador inicial del *seed* se cambia en el primer uso y se guarda en un gestor de secretos.
- Quien administra accesos **no** debería ser quien decide bajas; si por tamaño del equipo coinciden, documentar la excepción y compensarla con revisión periódica.

## 7. Evidencias para auditoría

| Qué se quiere demostrar | Dónde se ve |
|---|---|
| Quién entregó o recibió una unidad | Historial del activo y acta firmada |
| Quién validó y quién decidió una baja | Solicitud (estado, responsables, motivo) y *Auditoría & Historial* |
| Quién cambió permisos | Log del backend (cambios de rol y de usuario con su autor) |
| Quién tiene qué acceso hoy | *Usuarios & Roles* y *Roles y permisos* |

## 8. Excepciones
Toda excepción (rol temporal, permiso especial) se documenta con **motivo, aprobador, fecha de inicio y fecha de fin**, y se retira al vencer.
