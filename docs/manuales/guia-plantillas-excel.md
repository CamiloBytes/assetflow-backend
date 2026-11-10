# Guía de plantillas Excel (cargas masivas)

Hay tres cargas por Excel. En todas rige la misma regla: **todo o nada**. Si una sola fila tiene un error, **no se carga nada** y el sistema indica el detalle fila por fila; corrija y vuelva a subir.

| Carga | Para qué | Quién | Formato | Tope |
|---|---|---|---|---|
| [Importar diademas/YubiKey](#1-importar-diademas-o-yubikey) | Dar de alta unidades nuevas de golpe | Administrador de Activos TI | `.xlsx` | 5 MB |
| [Asignación temporal por grupo](#2-asignación-temporal-por-grupo) | Entregar diademas a asesores en capacitación | Técnicos y Administrador de Activos TI | `.xlsx` | 5 MB y **200 filas** |
| [Carga histórica](#3-carga-histórica) | Pasar al sistema el inventario que ya existía | Administrador del Sistema | `.xlsx` / `.xlsm` | 30 MB |

**Reglas comunes**
- Use solo `.xlsx` (no `.xls`, `.csv` ni `.ods`). El sistema comprueba el **contenido**, no solo el nombre: un archivo renombrado se rechaza.
- **No cambie** el nombre de la hoja `Datos` ni el de las columnas.
- Cada fila es **una unidad física distinta**.
- Descargue siempre la plantilla oficial desde el aplicativo; es la forma de tener el formato vigente.

---

## 1. Importar diademas o YubiKey

**Dónde:** Inventario & Lotes → Diademas (o YubiKey) → importar · **Plantilla:** `plantilla-carga-diademas.xlsx` (hojas `Datos` e `Instrucciones`).

### Columnas de la hoja `Datos`

| Columna | Obligatoria | Qué poner |
|---|:-:|---|
| `numero_activo` | **Sí** | Placa única. No puede repetirse en el archivo ni existir ya en el sistema |
| `marca` | **Sí** | Marca del tipo de activo (ej. `LOGITECH`) |
| `modelo` | No | Modelo (ej. `H390`). Vacío = se agrupa solo por marca |
| `serial` | No | Serial de fábrica. Si se informa, debe ser único |
| `valor_unitario` | No | Solo números, **sin** separador de miles ni símbolo de moneda |

### Lo que se indica al subir (no va en el Excel)
**Proveedor**, **sede** y **fecha de ingreso** (obligatorios) y, si los tiene, orden de compra, número de factura y fechas de inicio y fin de garantía. Aplican a todas las unidades del archivo.

### Errores comunes
| Mensaje | Causa |
|---|---|
| Placa ya existente o repetida | Dos filas con la misma placa, o una placa que ya está en el sistema (una placa de una unidad dada de baja **nunca** se reutiliza) |
| Serial duplicado | Mismo serial en dos filas o ya registrado |
| Valor inválido | Escribió `$ 350.000` en lugar de `350000` |
| Sin sede | Todo activo exige una sede; elíjala al subir |

---

## 2. Asignación temporal por grupo

**Dónde:** Asignaciones & Actas → Asignación por Grupo → **Asignar Diadema a Grupo Nuevo** · Se descarga la plantilla oficial dentro del modal.

![Modal de asignación por grupo](img/asignacion-grupo-2-archivo.png)

### Columnas

| Columna | Obligatoria | Qué poner |
|---|:-:|---|
| `Documento` | **Sí** | Identificación del asesor. Se aceptan formatos como `1.001.234.567` o con espacios: el sistema los normaliza. **Es la clave** para reconocerlo cuando lo contraten |
| `Nombre` | **Sí** | Nombre del asesor |
| `Placa activo` | **Sí** | Placa de la diadema que se le entrega (también se acepta el encabezado `Placa`) |

- Se lee la hoja `Datos`; si no existe, la primera hoja. Las filas vacías se ignoran.
- Los encabezados toleran mayúsculas, tildes y espacios (`Placa Activo`, `PLACA ACTIVO`).
- **Máximo 200 filas** por carga.

### Reglas
- Cada placa debe existir y estar **Disponible**.
- Un asesor **no** puede tener otra asignación vigente (la temporal ocupa el cupo único).
- Hay una **campaña** (área) y una **sede** por carga; el formador se identifica por cédula y nombre.
- **No se puede repetir el mismo archivo** para la misma campaña.
- Resultado: un código de carga `TMP-AAAA-NNNN` y **un acta por asesor**.

Detalle y conversión al contratar: [guía de asignación temporal](guias-rapidas/asignacion-temporal-excel.md).

---

## 3. Carga histórica

**Dónde:** Inventario (solo **Administrador del Sistema**) · se hace **una vez**, al arrancar.

Sirve para pasar al sistema el inventario que ya se llevaba en los Excel "Formato asignación y retorno":
hojas de **asignación** y de **retorno**, de una o varias sedes.

- El sistema **concilia** asignaciones con retornos y clasifica cada caso; las anomalías (duplicados, retornos sin asignación, filas con error) quedan en un **reporte detallado** (CSV de auditoría).
- Todas las unidades quedan en un **lote** asociado al proveedor "CARGA HISTÓRICA", y la **sede** se toma del texto del Excel por alias.
- Corre **en segundo plano**: se consulta el avance y el resumen al terminar (totales, conciliados, ya existentes, errores por fila, activos por estado).
- Antes de ejecutarla en producción: haga una **prueba con un archivo pequeño** y revise el reporte.

> Esta carga cambia mucho inventario a la vez. Haga **backup de la base de datos** antes de ejecutarla (ver [manual técnico](../entrega/manual-tecnico-soporte.md#7-copias-de-seguridad-y-restauración)).

---

## Lista de verificación antes de subir cualquier Excel
- [ ] Está en `.xlsx` y partió de la plantilla oficial.
- [ ] No cambié nombres de hoja ni de columnas.
- [ ] Sin filas duplicadas; placas y seriales únicos.
- [ ] Valores solo numéricos; documentos sin letras.
- [ ] Revisé que las placas existen y están Disponibles (carga temporal).
