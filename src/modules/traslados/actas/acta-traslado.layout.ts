import type { Content, ContentTable, CustomTableLayout, TableCell, TDocumentDefinitions } from 'pdfmake/interfaces';
import { FUENTE, registrarImagenesComunes } from '../../actas-generador/pdf/pdf-layout.util';
import type { ActaTrasladoSnapshot, ElementoActa } from './acta-traslado.types';

/**
 * Formato FA-F-22 «Autorización de entrada y salida de equipos y materiales» (v5.0, vigencia
 * 14/05/2026, RESTRINGIDO), carta horizontal. Es un generador exclusivo de traslados: reutiliza
 * fuente, logo y renderizador del módulo de actas, pero no comparte plantilla ni DTO con ellas.
 * Cada hoja repite el formato completo (cabecera, datos, observaciones y firmas) con su tramo de
 * elementos; nunca se parte una fila ni se recorta un dato.
 */
export const CODIGO_FORMATO = 'FA-F-22';
export const VERSION_FORMATO = '5.0';
export const VIGENCIA_FORMATO = '14/05/2026';
/** Firmantes impresos: son fijos del formato, NO los usuarios que operaron el traslado. */
export const AUTORIZADOR_FIJO = 'JOSE GUILLERMO FIGUEROA - JEFE DE SERVICIOS TI';
export const AUTORIZADO_FIJO = 'KERLYN MERCADO - LIDER DE LOGISTICA IT';

export interface FirmaImagen { dataUrl: string; ancho: number; alto: number }
export interface FirmasFijas { autorizador: FirmaImagen; autorizado: FirmaImagen }

const PX = 744 / 862; // la captura de referencia mide 862 px de ancho; la hoja útil, 744 pt
const px = (n: number) => Math.round(n * PX * 10) / 10;
const TAM = 9.5; // texto general
const TAM_FILA = 9; // filas de la tabla de elementos
const LINEA = 0.75;
const HOJA = { ancho: 792, alto: 612, margenH: 24, margenSup: 18, margenInf: 26 };

// Alto aproximado (pt) de las partes fijas y de cada línea, para repartir elementos sin cortar filas.
const ALTO_FIJO = 412; // cabecera + datos + títulos + firmas con 1 línea de observaciones (calibrado con el PDF real; ver spec)
const ALTO_LINEA = 10.6;
const ALTO_FILA_BASE = 15;
const ANCHO_OBSERVACIONES = 730;

export const na = (v: string | null | undefined): string => (v && v.trim() ? v.trim() : 'NA');

export function formatoFechaHoraColombia(iso: string | null): { fecha: string; hora: string } {
  if (!iso) return { fecha: '', hora: '' };
  const partes = new Intl.DateTimeFormat('es-CO', { timeZone: 'America/Bogota', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(iso));
  const v = (t: string) => partes.find(p => p.type === t)?.value ?? '';
  return { fecha: `${v('day')}/${v('month')}/${v('year')}`, hora: `${v('hour')}:${v('minute')}` };
}

const tituloCiudad = (c: string | null) => c ? c.toLowerCase().replace(/(^|[\s-])\S/g, m => m.toUpperCase()) : 'NA';

const estimarLineas = (texto: string, ancho: number, tam: number) => Math.max(1, Math.ceil((texto.length * tam * 0.5 * 1.18) / Math.max(ancho - 4, 10)));

function altoFila(e: ElementoActa): number {
  const lineas = Math.max(
    estimarLineas(na(e.descripcion), px(279) - 6, TAM_FILA), estimarLineas(na(e.modelo), px(110) - 6, TAM_FILA),
    estimarLineas(na(e.marca), px(84) - 6, TAM_FILA), estimarLineas(na(e.serial), px(164) - 6, TAM_FILA),
    estimarLineas(na(e.placa), px(162) - 6, TAM_FILA));
  return ALTO_FILA_BASE + (lineas - 1) * ALTO_LINEA;
}

/** Reparte los elementos en hojas según el espacio real que dejan las observaciones. Siempre ≥ 1 fila por hoja. */
export function repartirElementos(elementos: ElementoActa[], observaciones: string | null): ElementoActa[][] {
  const lineasObs = observaciones ? observaciones.split('\n').reduce((n, l) => n + estimarLineas(l, ANCHO_OBSERVACIONES, TAM), 0) : 1;
  const disponible = HOJA.alto - HOJA.margenSup - HOJA.margenInf - ALTO_FIJO - Math.max(0, lineasObs - 1) * ALTO_LINEA - ALTO_FILA_BASE /* encabezado de la tabla */;
  const hojas: ElementoActa[][] = [];
  let actual: ElementoActa[] = [], usado = 0;
  for (const e of elementos) {
    const alto = altoFila(e);
    if (actual.length && usado + alto > disponible) { hojas.push(actual); actual = []; usado = 0; }
    actual.push(e); usado += alto;
  }
  hojas.push(actual); // sin elementos queda una hoja con la tabla vacía (no ocurre con traslados reales)
  return hojas;
}

// Capas de capa de dibujo: cada celda declara qué bordes quiere; el layout solo pone el grosor.
const LAYOUT_CELDAS: CustomTableLayout = { hLineWidth: () => LINEA, vLineWidth: () => LINEA, hLineColor: () => '#000', vLineColor: () => '#000', paddingLeft: () => 0, paddingRight: () => 0, paddingTop: () => 0, paddingBottom: () => 0 };
const SIN: [boolean, boolean, boolean, boolean] = [false, false, false, false];
const SUBRAYADO: [boolean, boolean, boolean, boolean] = [false, false, false, true];
const celda = (content: Content | string, borde = SIN, extra: Record<string, unknown> = {}): TableCell => ({ ...(typeof content === 'string' ? { text: content } : { stack: [content] }), border: borde, fontSize: TAM, margin: [0, 2, 0, 1], ...extra } as TableCell);
const hueco = (): TableCell => ({ text: '', border: SIN });

function caja(marcada: boolean, ancho: number, alto = 19): TableCell {
  return { border: SIN, margin: [0, 0, 0, 0], table: { widths: [ancho], heights: [alto], body: [[{ text: marcada ? 'X' : '', alignment: 'center', fontSize: 10, margin: [0, 2, 0, 0] }]] }, layout: { hLineWidth: () => 1.6, vLineWidth: () => 1.6, hLineColor: () => '#000', vLineColor: () => '#000', paddingLeft: () => 0, paddingRight: () => 0, paddingTop: () => 0, paddingBottom: () => 0 } } as TableCell;
}

/** Una línea de campos: anchos en px de la captura (el último es '*'). */
function fila(columnas: Array<{ w: number | '*'; c: TableCell }>, margenSup = 5): Content {
  return { margin: [px(3), margenSup, 0, 0], table: { widths: columnas.map(x => (x.w === '*' ? '*' : px(x.w))), body: [columnas.map(x => x.c)] }, layout: LAYOUT_CELDAS } as ContentTable;
}
const etiqueta = (t: string, alineacion: 'left' | 'right' = 'left') => celda({ text: t, alignment: alineacion, margin: [0, 0, alineacion === 'right' ? 5 : 0, 0] } as Content);
const valor = (t: string) => celda({ text: t, margin: [3, 0, 0, 0] }, SUBRAYADO);

/** Casillas marcadas del formato: exclusivamente el proceso del ejemplar y la propiedad declarada en la salida. */
export function marcasDelActa(a: Pick<ActaTrasladoSnapshot, 'etapa' | 'propiedadElementos'>) {
  return { entrada: a.etapa === 'ENTRADA', salida: a.etapa === 'SALIDA', atlantic: a.propiedadElementos === 'ATLANTIC', tercero: a.propiedadElementos === 'TERCERO' };
}

function bloqueDatos(a: ActaTrasladoSnapshot): Content {
  const m = marcasDelActa(a), salida = m.salida;
  // La hora no se imprime: la escribe a mano el vigilante (con su firma) en el papel.
  const { fecha } = formatoFechaHoraColombia(a.fecha);
  const hora = '';
  const tercero = m.tercero;
  return { stack: [
    fila([{ w: 249, c: etiqueta('SELECCIONAR EL PROCESO:') }, { w: 59, c: etiqueta('ENTRADA', 'right') }, { w: 56, c: caja(!salida, px(47)) }, { w: 79, c: hueco() }, { w: 51, c: etiqueta('SALIDA', 'right') }, { w: 56, c: caja(salida, px(43)) }, { w: '*', c: hueco() }], 7),
    fila([{ w: 63, c: etiqueta('CIUDAD:') }, { w: 146, c: valor(tituloCiudad(a.ciudad)) }, { w: 43, c: hueco() }, { w: 91, c: etiqueta('FECHA:') }, { w: 155, c: valor(fecha) }, { w: 40, c: hueco() }, { w: 55, c: etiqueta('HORA:') }, { w: 150, c: valor(hora) }, { w: '*', c: hueco() }], 8),
    fila([{ w: 63, c: etiqueta('ORIGEN:') }, { w: 146, c: valor(na(a.sedeOrigen.codigo)) }, { w: 43, c: hueco() }, { w: 91, c: etiqueta('DESTINO:') }, { w: 155, c: valor(na(a.sedeDestino.codigo)) }, { w: '*', c: hueco() }], 7),
    fila([{ w: 337, c: etiqueta('NOMBRE Y CARGO DEL AUTORIZADOR DEL MOVIMIENTO:') }, { w: 448, c: valor(AUTORIZADOR_FIJO) }, { w: '*', c: hueco() }], 8),
    fila([{ w: 337, c: etiqueta('NOMBRE Y CARGO DEL AUTORIZADO:') }, { w: 448, c: valor(AUTORIZADO_FIJO) }, { w: '*', c: hueco() }], 7),
    fila([{ w: 160, c: etiqueta('PROPIEDAD DEL ELEMENTO:') }, { w: 69, c: etiqueta('ATLANTIC', 'right') }, { w: 46, c: caja(m.atlantic, px(42)) }, { w: 74, c: hueco() }, { w: 64, c: etiqueta('TERCERO', 'right') }, { w: 60, c: caja(tercero, px(56)) }, { w: 36, c: hueco() }, { w: 48, c: etiqueta('¿CUÁL?') }, { w: 162, c: valor(tercero ? na(a.nombreTercero) : '') }, { w: '*', c: hueco() }], 7),
    fila([{ w: 207, c: etiqueta('NOMBRE DEL VIGILANTE EN TURNO:') }, { w: 254, c: valor(a.nombreVigilante.trim()) }, { w: '*', c: hueco() }], 7),
  ], margin: [0, 0, 0, 10] };
}

function tablaElementos(rows: ElementoActa[]): Content {
  const enc = (t: string): TableCell => ({ text: t, alignment: 'center', fontSize: TAM_FILA, margin: [0, 3, 0, 2] });
  const dato = (t: string): TableCell => ({ text: t, alignment: 'center', fontSize: TAM_FILA, margin: [2, 2, 2, 1] });
  return { table: { widths: [px(63), px(279), px(110), px(84), px(164), '*'], dontBreakRows: true,
    body: [['CANTIDAD', 'DESCRIPCION', 'MODELO', 'MARCA', 'SERIAL', 'No. ACTIVO FIJO'].map(enc), ...rows.map(e => ['1', na(e.descripcion), na(e.modelo), na(e.marca), na(e.serial), na(e.placa)].map(dato))] },
    layout: { hLineWidth: (i: number, n: { table: { body: unknown[] } }) => (i === 0 || i === n.table.body.length || i === 1 ? LINEA : 0), vLineWidth: () => LINEA, hLineColor: () => '#000', vLineColor: () => '#000', paddingLeft: () => 0, paddingRight: () => 0, paddingTop: () => 0, paddingBottom: () => 0 } } as ContentTable;
}

function bloqueObservaciones(texto: string | null): Content {
  return { stack: [
    { text: 'Observaciones:', fontSize: TAM, margin: [px(3), 14, 0, 2] },
    { table: { widths: ['*'], body: [[{ text: texto ?? ' ', fontSize: TAM, margin: [px(3), 2, 4, 2], border: SUBRAYADO }], [{ text: ' ', fontSize: TAM, margin: [0, 2, 0, 2], border: SUBRAYADO }]] }, layout: LAYOUT_CELDAS },
  ] };
}

function bloqueFirmas(f: FirmasFijas): Content {
  const ALTO = 50;
  const firma = (img: FirmaImagen | null, clave: string): TableCell => img
    ? { image: clave, width: img.ancho, height: img.alto, margin: [4, ALTO - img.alto - 1, 0, 0], border: SUBRAYADO }
    : { text: '', border: SUBRAYADO };
  const rotulo = (t: string): TableCell => ({ text: t, fontSize: 7.5, margin: [0, 2, 0, 0], border: SIN });
  return { margin: [px(3), 4, 0, 6], table: { widths: [px(147), px(46), px(184), px(27), px(176), px(45), px(146), '*'], heights: [ALTO, 'auto'],
    body: [
      [firma(f.autorizador, 'firmaAutorizador'), hueco(), firma(f.autorizado, 'firmaAutorizado'), hueco(), firma(null, ''), hueco(), firma(null, ''), hueco()],
      [rotulo('FIRMA DEL AUTORIZADOR'), hueco(), rotulo('FIRMA DEL AUTORIZADO'), hueco(), rotulo('FIRMA ACTIVOS FIJOS'), hueco(), rotulo('FIRMA DEL VIGILANTE'), hueco()],
    ] }, layout: LAYOUT_CELDAS } as ContentTable;
}

function cabecera(): Content {
  const info = (t: string, ultimo = false): TableCell => ({ text: t, alignment: 'center', fontSize: TAM, margin: [0, 3.2, 0, 0], border: [false, false, false, !ultimo] });
  return { table: { widths: [px(167), '*', px(163)], heights: [px(70)], body: [[
    { image: 'logo', fit: [px(150), px(56)], alignment: 'center', margin: [0, 6, 0, 0], border: [false, false, true, false] },
    { border: [false, false, true, false], table: { widths: ['*'], heights: [px(36), px(34)], body: [[{ text: 'FORMATOS', alignment: 'center', fontSize: 10, margin: [0, 10, 0, 0], border: SUBRAYADO }], [{ text: 'AUTORIZACIÓN DE ENTRADA Y SALIDA DE EQUIPOS Y MATERIALES', alignment: 'center', fontSize: 10, margin: [0, 10, 0, 0], border: SIN }]] }, layout: LAYOUT_CELDAS },
    { border: SIN, table: { widths: ['*'], heights: [px(17), px(17), px(18), px(18)], body: [[info(`CÓDIGO: ${CODIGO_FORMATO}`)], [info(`VERSIÓN: ${VERSION_FORMATO}`)], [info(`VIGENCIA: ${VIGENCIA_FORMATO}`)], [info('RESTRINGIDO', true)]] }, layout: LAYOUT_CELDAS },
  ]] }, layout: LAYOUT_CELDAS } as ContentTable;
}

function hoja(a: ActaTrasladoSnapshot, rows: ElementoActa[], f: FirmasFijas, primera: boolean): Content {
  const cuerpo: Content[] = [
    cabecera(), bloqueDatos(a),
    { text: 'DESCRIPCIÓN DE LOS ELEMENTOS:', alignment: 'center', fontSize: TAM, margin: [0, 2, 0, 3] },
    tablaElementos(rows), bloqueObservaciones(a.observaciones), bloqueFirmas(f),
  ];
  // Marco exterior del formato + separadores horizontales entre secciones (cabecera | datos | título | tabla | resto).
  return { ...(primera ? {} : { pageBreak: 'before' as const }), table: { widths: ['*'], body: cuerpo.map(c => [{ stack: [c] }]) },
    layout: { hLineWidth: (i: number, n: { table: { body: unknown[] } }) => (i === 0 || i === 1 || i === 2 || i === 3 || i === n.table.body.length ? LINEA : 0), vLineWidth: () => LINEA, hLineColor: () => '#000', vLineColor: () => '#000', paddingLeft: () => 0, paddingRight: () => 0, paddingTop: () => 0, paddingBottom: () => 0 } } as ContentTable;
}

export function definirActaTraslado(acta: ActaTrasladoSnapshot, firmas: FirmasFijas): TDocumentDefinitions {
  const hojas = repartirElementos(acta.elementos ?? [], acta.observaciones);
  return {
    pageSize: 'LETTER', pageOrientation: 'landscape',
    pageMargins: [HOJA.margenH, HOJA.margenSup, HOJA.margenH, HOJA.margenInf],
    defaultStyle: { font: FUENTE, fontSize: TAM },
    info: { title: `${CODIGO_FORMATO} ${acta.etapa} ${acta.sedeOrigen.codigo} -> ${acta.sedeDestino.codigo}`, subject: 'Autorización de entrada y salida de equipos y materiales' },
    images: { ...registrarImagenesComunes(), firmaAutorizador: firmas.autorizador.dataUrl, firmaAutorizado: firmas.autorizado.dataUrl },
    footer: hojas.length > 1 ? (actual: number, total: number) => ({ text: `Hoja ${actual} de ${total}`, alignment: 'right', fontSize: 7.5, margin: [0, 4, HOJA.margenH, 0] }) : undefined,
    content: hojas.map((rows, i) => hoja(acta, rows, firmas, i === 0)),
  };
}
