import type { Cell, Worksheet } from 'exceljs';

/** Limpia caracteres no permitidos en nombres de archivo (Windows/Linux) y colapsa espacios. */
export function limpiarNombreArchivo(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[/\\?%*:|"<>]/g, '')
    .trim()
    .replace(/\s+/g, '_')
    .toUpperCase();
}

/** Reemplaza el valor de una celda "etiqueta" (ej. "Nombre Empleado:") agregando el valor a
 * continuación, sin tocar la fuente/estilo de la celda (una sola celda = un solo estilo). */
export function agregarValorAEtiqueta(cell: Cell, etiquetaBase: string, valor: string): void {
  const separador = etiquetaBase.trim().endsWith(':') ? ' ' : ': ';
  cell.value = `${etiquetaBase.trim()}${separador}${valor}`;
}

/** Marca (con "X") la casilla de una opción y dejar la otra vacía; no toca ninguna otra celda. */
export function marcarCasilla(celdaSeleccionada: Cell): void {
  celdaSeleccionada.value = 'X';
  celdaSeleccionada.alignment = { ...celdaSeleccionada.alignment, horizontal: 'center', vertical: 'middle' };
}

/** Formatea un valor monetario simple: "$ 150.000". Si no hay valor, deja la celda vacía
 * (nunca se inventa un valor). */
export function formatearMoneda(valor: number | null | undefined): string {
  if (valor === null || valor === undefined) return '';
  return `$ ${new Intl.NumberFormat('es-CO').format(valor)}`;
}

/**
 * Reemplaza huecos en blanco dentro del PRIMER "run" de una celda de texto enriquecido (richText),
 * tipo "Yo,                Identificado con número de documento    ". Los demás runs (que suelen
 * llevar la negrita/cursiva del texto legal) quedan intactos; solo se tocan los espacios en blanco
 * del primer run, vía los patrones exactos que arma cada generador.
 */
export function completarParrafoConEspacios(cell: Cell, reemplazos: { patron: RegExp; reemplazo: string }[]): void {
  const valorActual = cell.value;
  if (!valorActual || typeof valorActual !== 'object' || !('richText' in valorActual)) return;
  const richText = (valorActual as { richText: { text: string }[] }).richText;
  if (!richText.length) return;

  let texto = richText[0].text;
  for (const { patron, reemplazo } of reemplazos) {
    texto = texto.replace(patron, reemplazo);
  }
  richText[0].text = texto;
  cell.value = { richText } as unknown as Cell['value'];
}

/** Devuelve la celda "maestra" de un merge (o la misma celda si no está fusionada). */
export function celda(ws: Worksheet, address: string): Cell {
  return ws.getCell(address);
}

/**
 * Inserta una imagen (firma) dentro de un rango de celdas (ej. la casilla de firma "B21:L21"),
 * escalada para llenar ese recuadro. `ws.workbook` es el mismo workbook que ya contiene la hoja
 * (ExcelJS mantiene esa referencia), por eso no hace falta recibirlo aparte.
 */
export function insertarImagenEnRango(ws: Worksheet, rango: string, buffer: Buffer, extension: 'png' | 'jpg'): void {
  // `as any` en las opciones: exceljs trae su propia copia de @types/node y su `Buffer` no es
  // nominalmente el mismo tipo que el de este proyecto, aunque en tiempo de ejecución es
  // exactamente el mismo Buffer de Node (mismo dato, mismo prototipo).
  const imageId = ws.workbook.addImage({ buffer, extension: extension === 'jpg' ? 'jpeg' : 'png' } as any);
  ws.addImage(imageId, rango);
}
