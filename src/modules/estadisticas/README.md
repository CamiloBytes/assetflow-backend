# Módulo de estadísticas — cómo crece

## Capas

| Pieza | Qué es | ¿Se toca al agregar PC / pantallas / licencias? |
|---|---|---|
| `utils/proyeccion.util.ts` | Funciones puras: series por mes, `calcularCompra`. Sin Prisma, sin dominio. | No; se reutiliza. |
| `sede-filtro.service.ts` | Traduce `idSede` (catálogo) a los textos libres de sede (código, nombre, alias). | No. Se inyecta donde haga falta. |
| `categoria-estadistica.service.ts` | Resuelve `:categoria` (id o nombre) contra `categorias_activo`. | **No**: crear la categoría en la BD basta. |
| `estadisticas-activos.service.ts` | Estadísticas de UNA categoría de activos (asignaciones/mes, compras, retirados por campaña). Recibe la categoría; no asume diademas. | No. |
| `estadisticas.service.ts` | Dashboard y métricas transversales (inventario, solicitudes, garantías, actas). | Solo para sumar tarjetas nuevas al dashboard. |

## Agregar una categoría de activos (PC, Pantallas...)

1. Crear la fila en `categorias_activo` (por la API de categorías o seed).
2. Listo: `GET /estadisticas/activos/<id|nombre>/{asignaciones-por-mes,compras-recomendadas,retirados-por-campana}`.
   `GET /estadisticas/activos/categorias` lista las claves válidas para el frontend.

Si esa categoría necesita reglas propias (p. ej. PC se renueva por obsolescencia, no por demanda), no
ramifiques con `if (categoria.id === ...)` dentro de `estadisticas-activos.service.ts`: crea una
estrategia aparte que reutilice `utils/proyeccion.util.ts` y enrútala por categoría en el controlador.

## Agregar licencias

Licencias NO son activos (no tienen asignaciones ni stock físico): sus datos viven en el módulo
`licencias` (`LicenciasCostosService`: costos por campaña/área/proveedor, vencimientos, consumo).
Para exponerlas aquí:

1. `estadisticas-licencias.service.ts` que **delegue** en `LicenciasCostosService` (importar `LicenciasModule`);
   no dupliques consultas de licencias en este módulo.
2. Rutas bajo `GET /estadisticas/licencias/...` en el controlador (mismo prefijo, mismo `FiltrosEstadisticasDto`
   con `idSede`/`idArea`/`desde`/`hasta`).
3. Proyección de compra de licencias (puestos/asientos): reutiliza `calcularCompra` con
   demanda = altas mensuales de consumo, reutilizables = bajas liberadas, disponibles = puestos libres.
4. Sumar una sección `licencias` al `dashboard()` solo cuando el servicio exista (el dashboard ya
   arma cada sección por separado: una nueva no afecta a las demás).

## Reglas para no romper el contrato con el frontend

- Las listas tabulares se paginan en el controlador con `paginarListas` (5 por página); los servicios devuelven todo, porque el dashboard necesita las listas completas. Las series para gráficos no se paginan.
- Los campos de respuesta son neutros ("activos", no "diademas"); la categoría va en `categoria`.
- Añadir campos es seguro; renombrar/quitar no. Si hay que cambiar uno, mantén el viejo hasta que el frontend migre.
- Los alias `/estadisticas/diademas/*` son retrocompatibles (equivalen a `/activos/diademas/*`).
- Toda cifra estimada devuelve sus `supuestos` y `nota`; el frontend debe mostrarlos.
- Filtros que una métrica no soporta se ignoran y se documentan (p. ej. `idSede` en inventario).
