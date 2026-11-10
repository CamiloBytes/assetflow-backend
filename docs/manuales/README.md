# Manuales de usuario — AQI AssesFlow

Documentación para quienes usan el aplicativo (Etapa 1: diademas y YubiKey).

## Cómo está organizada

| Documento | Para quién | Contenido |
|---|---|---|
| [Manual general](manual-general.md) | Todos | Qué es AssesFlow, cómo entrar, el menú y las reglas clave |
| [Matriz de permisos](matriz-permisos.md) | Todos, Soporte, auditoría | Qué puede hacer cada rol (generada desde el código) |
| [Técnico Nivel 1](roles/tecnico-nivel-1.md) | Técnicos que entregan y reciben diademas | Asignar, devolver, actas, solicitudes |
| [Técnico Nivel 2](roles/tecnico-nivel-2.md) | Técnicos que validan novedades | Todo lo del Nivel 1 + revisión de primer nivel |
| [Administrador de Activos TI](roles/admin-activos-ti.md) | Quien decide y administra el inventario | Inventario, decisión final, actas, proveedores |
| [Administrador del Sistema](roles/admin-sistema.md) | Quien administra accesos | Usuarios, roles, permisos, sincronización |
| [Invitado](roles/invitado.md) | Consulta | Solo lectura |
| [Estadísticas del Panel de Control](panel-de-control.md) | Todos | Qué significa cada indicador y gráfica |
| [Asignar una diadema](guias-rapidas/asignar-diadema.md) | Técnicos | Guía rápida de 1 página |
| [Devolver una diadema](guias-rapidas/devolver-diadema.md) | Técnicos | Con y sin novedad |
| [Asignación temporal por Excel](guias-rapidas/asignacion-temporal-excel.md) | Técnicos y Admin. de Activos | Carga por grupo y conversión al contratar |
| [Solicitudes de baja y descuento](guias-rapidas/solicitud-baja-descuento.md) | Técnicos y administradores | Quién aprueba qué y en qué orden |
| [Leer y generar un acta](guias-rapidas/leer-acta.md) | Todos los que firman | Firma, descarga y regeneración |
| [Guía de plantillas Excel](guia-plantillas-excel.md) | Admin. de Activos, técnicos | Columnas, reglas y errores de las tres cargas masivas |
| [Preguntas frecuentes](preguntas-frecuentes.md) | Todos | Qué hacer ante los mensajes y problemas más comunes |

Para **entregar, desplegar y operar** el aplicativo (Soporte, TI, dirección) vea la [documentación de entrega](../entrega/README.md).

## Qué cubre cada manual

Cada manual por rol responde cuatro preguntas: **qué ve en el menú**, **qué puede hacer**, **qué no puede hacer**
y **a quién acudir** cuando necesita algo que su rol no permite.

## Estado de la documentación

- Los textos de botones y menús salen del aplicativo. Las capturas están en `img/` (optimizadas, máx. 1600 px de ancho)
  y con **datos personales ocultos** (correos, cédulas, nombres, firmas). Donde aún falta una imagen aparece
  `📷 Captura pendiente`: tomarla con un usuario de prueba y **ocultar los datos personales** antes de guardarla en `img/`.
- La **matriz de permisos se regenera** con `pnpm exec ts-node -T scripts/generar-matriz-permisos.ts`
  cada vez que cambie el catálogo (`src/modules/permisos/permisos.catalog.ts`).
- Los permisos son configurables por el Administrador del Sistema. Los manuales describen los valores
  **por defecto**; si una opción no aparece en pantalla, probablemente el rol o el usuario no la tiene asignada.

## Glosario

| Término | Significado |
|---|---|
| **Activo / diadema / YubiKey** | Bien individual que se controla por separado, con placa única |
| **Placa** | Número que identifica la unidad física (`numeroActivo`) |
| **Disponible** | Lista para asignarse |
| **Asignado** | Entregada a un colaborador; cuenta como su asignación vigente |
| **En revisión** | Unidad con una novedad pendiente de decisión; no se puede asignar |
| **Dado de baja** | Fuera del inventario de forma definitiva (no se revierte) |
| **Asignación vigente** | La diadema que una persona tiene hoy; solo puede tener una |
| **Asignación temporal** | Entrega a un asesor en capacitación, antes de su contratación; también ocupa el cupo único |
| **Novedad** | Daño, placa distinta o unidad sin placa detectados al devolver |
| **Solicitud** | Trámite de baja, descuento o revisión que debe aprobarse |
| **Acta** | Documento PDF firmado de la entrega o devolución |
| **Sede** | Ubicación del activo (77-1, 77-2, TOBERIN); se elige de una lista |
