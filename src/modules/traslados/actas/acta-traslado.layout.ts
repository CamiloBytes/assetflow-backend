import type { Content, ContentTable, CustomTableLayout, TableCell, TDocumentDefinitions } from 'pdfmake/interfaces';
import { FUENTE, registrarImagenesComunes } from '../../actas-generador/pdf/pdf-layout.util';
import type { ActaTrasladoSnapshot, ElementoActa } from './acta-traslado.types';

/**
 * Formato FA-F-22 «Autorización de entrada y salida de equipos y materiales» (v5.0, vigencia
 * 14/05/2026, RESTRINGIDO), carta horizontal. Es un generador exclusivo de traslados: reutiliza
 * fuente, logo y renderizador del módulo de actas, pero no comparte plantilla ni DTO con ellas.
 * El formato firmado detalla hasta tres equipos. A partir del cuarto se usa un adjunto.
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
const MAX_EQUIPOS_EN_FORMATO = 3;
const LINEA = 0.75;
const HOJA = { ancho: 792, alto: 612, margenH: 24, margenSup: 18, margenInf: 26 };

export const na = (v: string | null | undefined): string => (v && v.trim() ? v.trim() : 'NA');

export function formatoFechaHoraColombia(iso: string | null): { fecha: string; hora: string } {
  if (!iso) return { fecha: '', hora: '' };
  const partes = new Intl.DateTimeFormat('es-CO', { timeZone: 'America/Bogota', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(iso));
  const v = (t: string) => partes.find(p => p.type === t)?.value ?? '';
  return { fecha: `${v('day')}/${v('month')}/${v('year')}`, hora: `${v('hour')}:${v('minute')}` };
}

export function fechaDocumental(acta: ActaTrasladoSnapshot): string | null {
  return acta.fechaActa ?? (formatoFechaHoraColombia(acta.fecha).fecha.split('/').reverse().join('-') || null);
}

const tituloCiudad = (c: string | null) => c ? c.toLowerCase().replace(/(^|[\s-])\S/g, m => m.toUpperCase()) : 'NA';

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
  const fecha = a.fechaActa ? a.fechaActa.split('-').reverse().join('/') : formatoFechaHoraColombia(a.fecha).fecha;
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

function contarPorCategoria(elementos: ElementoActa[]): Map<string, number> {
  const cantidades = new Map<string, number>();
  for (const elemento of elementos) {
    const categoria = na(elemento.categoria ?? elemento.descripcion).toUpperCase();
    cantidades.set(categoria, (cantidades.get(categoria) ?? 0) + 1);
  }
  return cantidades;
}

function tablaPrincipal(filas: string[][]): Content {
  const enc = (t: string): TableCell => ({ text: t, alignment: 'center', fontSize: TAM_FILA, margin: [0, 3, 0, 2] });
  const dato = (t: string): TableCell => ({ text: t, alignment: 'center', fontSize: TAM_FILA, margin: [2, 2, 2, 1] });
  return {
    table: {
      widths: [px(63), px(279), px(110), px(84), px(164), '*'],
      headerRows: 1,
      dontBreakRows: true,
      body: [
        ['CANTIDAD', 'DESCRIPCION', 'MODELO', 'MARCA', 'SERIAL', 'No. ACTIVO FIJO'].map(enc),
        ...filas.map(fila => fila.map(dato)),
      ],
    },
    layout: LAYOUT_CELDAS,
  };
}

function adjunto(acta: ActaTrasladoSnapshot, codigoOperacion: string, elementos: ElementoActa[], mixto: boolean): Content {
  const columnas = ['MODELO', 'MARCA', 'SERIAL', 'No. ACTIVO FIJO'];
  if (mixto) columnas.unshift('DESCRIPCION');
  const filas = elementos.map(elemento => {
    const datos = [elemento.modelo, elemento.marca, elemento.serial, elemento.placa];
    if (mixto) datos.unshift(elemento.descripcion);
    return datos.map(valor => ({ text: na(valor) }));
  });
  return {
    pageBreak: 'before',
    stack: [
      { text: 'ADJUNTO — DETALLE DE EQUIPOS', fontSize: 14, bold: true, margin: [0, 0, 0, 5] },
      { text: `${CODIGO_FORMATO} · ${acta.etapa} · ${codigoOperacion} · ${acta.sedeOrigen.codigo} → ${acta.sedeDestino.codigo}`, margin: [0, 0, 0, 10] },
      {
        fontSize: TAM_FILA,
        table: {
          widths: columnas.map(() => '*'),
          headerRows: 1,
          dontBreakRows: true,
          body: [columnas.map(text => ({ text, bold: true, fillColor: '#e5e5e5' })), ...filas],
        },
      },
    ],
  };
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

function hoja(a: ActaTrasladoSnapshot, resumen: Content, f: FirmasFijas): Content {
  const cuerpo: Content[] = [
    cabecera(), bloqueDatos(a),
    { text: 'DESCRIPCIÓN DE LOS ELEMENTOS:', alignment: 'center', fontSize: TAM, margin: [0, 2, 0, 3] },
    resumen, bloqueObservaciones(a.observaciones), bloqueFirmas(f),
  ];
  // Marco exterior del formato + separadores horizontales entre secciones (cabecera | datos | título | tabla | resto).
  return { table: { widths: ['*'], body: cuerpo.map(c => [{ stack: [c] }]) },
    layout: { hLineWidth: (i: number, n: { table: { body: unknown[] } }) => (i === 0 || i === 1 || i === 2 || i === 3 || i === n.table.body.length ? LINEA : 0), vLineWidth: () => LINEA, hLineColor: () => '#000', vLineColor: () => '#000', paddingLeft: () => 0, paddingRight: () => 0, paddingTop: () => 0, paddingBottom: () => 0 } } as ContentTable;
}

export function definirActaTraslado(acta: ActaTrasladoSnapshot, firmas: FirmasFijas, codigoOperacion: string): TDocumentDefinitions {
  const elementos = acta.elementos ?? [];
  const conAdjunto = elementos.length > MAX_EQUIPOS_EN_FORMATO;
  const cantidades = contarPorCategoria(elementos);
  const filas = conAdjunto
    ? Array.from(cantidades, ([categoria, cantidad]) => [String(cantidad), categoria, 'ADJUNTO', 'ADJUNTO', 'ADJUNTO', 'ADJUNTO'])
    : elementos.map(elemento => ['1', na(elemento.descripcion), na(elemento.modelo), na(elemento.marca), na(elemento.serial), na(elemento.placa)]);
  const content = [hoja(acta, tablaPrincipal(filas), firmas)];
  if (conAdjunto) {
    const descripciones = new Set(elementos.map(elemento => na(elemento.descripcion).toUpperCase()));
    content.push(adjunto(acta, codigoOperacion, elementos, cantidades.size > 1 || descripciones.size > 1));
  }
  return {
    pageSize: 'LETTER', pageOrientation: 'landscape',
    pageMargins: [HOJA.margenH, HOJA.margenSup, HOJA.margenH, HOJA.margenInf],
    defaultStyle: { font: FUENTE, fontSize: TAM },
    info: { title: `${CODIGO_FORMATO} ${acta.etapa} ${acta.sedeOrigen.codigo} -> ${acta.sedeDestino.codigo}`, subject: 'Autorización de entrada y salida de equipos y materiales' },
    images: { ...registrarImagenesComunes(), firmaAutorizador: firmas.autorizador.dataUrl, firmaAutorizado: firmas.autorizado.dataUrl },
    footer: conAdjunto
      ? (actual: number, total: number) => ({ text: `${codigoOperacion} · Hoja ${actual} de ${total}`, alignment: 'right', fontSize: 7.5, margin: [0, 4, HOJA.margenH, 0] })
      : undefined,
    content,
  };
}
