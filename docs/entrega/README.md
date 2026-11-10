# Documentación de entrega — AQI AssesFlow

Para **entregar, desplegar, operar y aceptar** el aplicativo. Los manuales para usuarios están en [`../manuales/`](../manuales/README.md).

| Documento | Para quién | Para qué |
|---|---|---|
| [Manual técnico para Soporte y TI](manual-tecnico-soporte.md) | Soporte, infraestructura, desarrollo | Arquitectura, configuración, copias de seguridad, monitoreo y solución de problemas |
| [Runbook de preproducción](runbook-preproduccion.md) | Responsables del paso a producción | Lista de verificación de código, base de datos, servidor, accesos, despliegue y reversión |
| [Plan de pruebas y aceptación](plan-pruebas-aceptacion.md) | Responsables de pruebas, dirección | Casos por cada criterio de cierre y acta de aceptación |
| [Gobierno de roles y acceso](gobierno-roles-y-acceso.md) | Dirección, Administrador del Sistema, auditoría | Política de roles, separación de funciones y ciclo de vida de los accesos |
| [Plan de piloto](plan-piloto.md) | Líderes del proyecto y dirección | Cómo empezar, participantes, indicadores y criterios de salida |
| [Plan de capacitación](plan-capacitacion.md) | Líderes del proyecto y áreas | Sesiones por rol, ejercicios y calendario |

## Documentos técnicos de referencia (raíz del repositorio)

| Archivo | Contenido |
|---|---|
| [`DEPLOYMENT.md`](../../DEPLOYMENT.md) | Instalación detallada, variables de entorno, respaldos y checklist de seguridad |
| [`API_FRONTEND.md`](../../API_FRONTEND.md) | Contrato de la API (endpoints, roles, cuerpos y ejemplos) |
| [`CONTEXT.md`](../../CONTEXT.md) | Reglas de negocio y modelo de datos |
| [`README.md`](../../README.md) | Puesta en marcha y seguridad implementada |

## Cómo se relacionan

```mermaid
flowchart LR
    A[Manuales de usuario] --> B[Plan de capacitación]
    B --> C[Plan de piloto]
    D[Plan de pruebas y aceptación] --> C
    E[Manual técnico] --> F[Runbook de preproducción]
    G[Gobierno de roles] --> F
    C --> H([Aceptación])
    F --> H
```

## Pendientes de decisión (resumen)
Los documentos marcan con **⚠ por decidir** lo que depende de la empresa:

- Dónde se aloja el repositorio y quién lo administra.
- Quién autoriza el acceso a la base de datos y a los accesos de usuarios.
- **Qué campaña** será el piloto (la forma ya está decidida: sin historial; censo físico, carga y asignación a quien tiene hoy cada diadema, y desde la **fecha de corte** la campaña se rige solo por el aplicativo).
- Quién firma la aceptación final.
- Quién da soporte a la aplicación una vez entregada (área de desarrollo / soporte de aplicaciones).
