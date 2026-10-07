import type { Content, CustomTableLayout, Size, TableCell } from 'pdfmake/interfaces';
import { logoAtlanticDataUrl } from './logo.util';

/** Fuente usada en toda el acta — ver pdf-builder.service.ts (Liberation Sans Narrow, compatible
 * en métricas con la "Arial Narrow" de la plantilla oficial original). */
export const FUENTE = 'ArialNarrow';

// Paleta de marca Atlantic QI, tomada directamente de los píxeles del logo (ver
// assets/logo-atlantic.png) — no son colores inventados, son los reales de la identidad visual.
export const COLOR_NAVY = '#132066'; // círculo superior + wordmark "atlantic"
export const COLOR_PURPURA = '#650066'; // círculo inferior izquierdo del logo
export const COLOR_TEAL = '#00ACA9'; // gota del logo
export const COLOR_GRIS_MARCA = '#6F6E6F'; // "Quantum Innovations" del logo
/** Tinte muy claro de navy, para los encabezados "secundarios" (FECHA DE ENTREGA, ELEMENTO/MARCA/
 * ...) — crea una jerarquía de 3 niveles con las barras de sección (navy sólido) y las celdas de
 * dato (blancas), en vez del gris plano de la plantilla original. */
export const COLOR_TINTE_NAVY = '#E7E9F4';

export const ANCHO_PAGINA_UTIL = 564; // LETTER 612pt - 24pt de margen a cada lado

/** Layout de tabla "de formulario": bordes finos y poco relleno — reemplaza la grilla más suelta
 * que trae pdfmake por defecto, para que se vea como un formulario oficial y no como una tabla de
 * datos cualquiera. Se reutiliza en todas las tablas del acta. */
export const BORDES_FORMULARIO: CustomTableLayout = {
  hLineWidth: () => 0.75,
  vLineWidth: () => 0.75,
  hLineColor: () => '#3A3A3A',
  vLineColor: () => '#3A3A3A',
  paddingLeft: () => 4,
  paddingRight: () => 4,
  paddingTop: () => 3,
  paddingBottom: () => 3,
};

/** Franja decorativa de 3 colores (navy/púrpura/teal, los mismos del logo) en todo el ancho de la
 * página — un guiño sutil a la identidad de marca en vez de empezar el acta en seco con la tabla
 * del encabezado. */
export function franjaDeMarca(anchoUtil: number): Content {
  const tercio = anchoUtil / 3;
  return {
    canvas: [
      { type: 'rect', x: 0, y: 0, w: tercio, h: 4, color: COLOR_NAVY },
      { type: 'rect', x: tercio, y: 0, w: tercio, h: 4, color: COLOR_PURPURA },
      { type: 'rect', x: tercio * 2, y: 0, w: anchoUtil - tercio * 2, h: 4, color: COLOR_TEAL },
    ],
    margin: [0, 0, 0, 6],
  };
}

/** Barra de sección navy, de ancho completo, con el título centrado en blanco y negrita (ej.
 * "FIRMAS") — el acento de color fuerte que marca cada sección principal del acta. */
export function barraSeccion(texto: string): Content {
  return {
    table: { widths: ['*'], body: [[{ text: texto, bold: true, color: '#FFFFFF', fillColor: COLOR_NAVY, alignment: 'center' }]] },
    layout: BORDES_FORMULARIO,
  };
}

/**
 * Encabezado institucional común a ambas actas: logo a la izquierda, "FORMATO" + título del acta
 * al centro, y el bloque código/versión/vigencia/restringido a la derecha — igual en diseño al
 * de la plantilla oficial (ver inspección de IT-F-44-V4/IT-F-49-V3).
 */
export function cuadroEncabezado(opts: { codigo: string; version: string; vigencia: string; titulo: Content[] }): Content {
  const lineaInfo = (texto: string): TableCell => ({ text: texto, bold: true, fontSize: 8.5, alignment: 'center', fillColor: COLOR_TINTE_NAVY, color: COLOR_NAVY });
  return {
    table: {
      widths: [95, '*', 92],
      body: [
        [
          { image: 'logo', fit: [82, 46], alignment: 'center', margin: [0, 6, 0, 6] },
          {
            stack: [
              { text: 'FORMATO', bold: true, fontSize: 15, alignment: 'center', color: COLOR_NAVY, margin: [0, 2, 0, 3] },
              { text: opts.titulo, bold: true, fontSize: 12.5, alignment: 'center', margin: [0, 0, 0, 3] },
            ],
          },
          {
            table: {
              widths: ['*'],
              body: [
                [lineaInfo(`CÓDIGO: ${opts.codigo}`)],
                [lineaInfo(opts.version)],
                [lineaInfo(`VIGENCIA: ${opts.vigencia}`)],
                [lineaInfo('RESTRINGIDO')],
              ],
            },
            layout: {
              hLineWidth: (i: number) => (i === 0 || i === 4 ? 0 : 0.5),
              vLineWidth: () => 0,
              hLineColor: () => '#B9C0DE',
              paddingLeft: () => 2,
              paddingRight: () => 2,
              paddingTop: () => 2,
              paddingBottom: () => 2,
            },
            margin: [0, 0, 0, 0],
          },
        ],
      ],
    },
    layout: BORDES_FORMULARIO,
  };
}

/** Línea de aviso de documento controlado, en cursiva, centrada — idéntica en ambas actas. */
export function avisoDocumentoControlado(): Content {
  return {
    text: '"Este es un documento electrónicamente controlado y publicado. Cualquier copia impresa debe ser verificada o comparada con la versión electrónica antes de su uso"',
    italics: true,
    fontSize: 8.5,
    alignment: 'center',
    margin: [0, 3, 0, 3],
  };
}

export function registrarImagenesComunes(): Record<string, string> {
  return { logo: logoAtlanticDataUrl() };
}

/** Fila "CONSECUTIVO N°: valor", ancho completo, negrita centrada. */
export function filaConsecutivo(consecutivo: string): Content {
  return {
    table: { widths: ['*'], body: [[{ text: `CONSECUTIVO N°: ${consecutivo}`, bold: true, alignment: 'center' }]] },
    layout: BORDES_FORMULARIO,
  };
}

/**
 * Fila "FECHA ... | DIA n | MES n | AÑO n".
 *
 * La etiqueta es parametrizable porque "FECHA DE ENTREGA" no describe la fecha de una devolución
 * ni de un cambio: en IT-F-49 la fecha es la del movimiento que se documenta. El default se
 * mantiene para no tocar el acta de entrega.
 */
export function filaFecha(fecha: Date, etiqueta: string = 'FECHA DE\nENTREGA'): Content {
  const celdaEtiqueta = (texto: string): TableCell => ({ text: texto, bold: true, fillColor: COLOR_TINTE_NAVY, color: COLOR_NAVY, alignment: 'center' });
  const celdaValor = (texto: string | number): TableCell => ({ text: String(texto), alignment: 'center' });
  return {
    table: {
      widths: [90, 40, 30, 40, 30, 50, '*'],
      body: [
        [
          celdaEtiqueta(etiqueta),
          celdaEtiqueta('DIA'),
          celdaValor(fecha.getUTCDate()),
          celdaEtiqueta('MES'),
          celdaValor(fecha.getUTCMonth() + 1),
          celdaEtiqueta('AÑO'),
          celdaValor(fecha.getUTCFullYear()),
        ],
      ],
    },
    layout: BORDES_FORMULARIO,
  };
}

export interface ColumnaInfoActivo {
  encabezado: string;
  ancho: Size;
  italico?: boolean;
  valor: string;
}

/** Tabla "INFORMACIÓN DEL ACTIVO [ASIGNADO|QUE RETORNA]": encabezados grises + una fila de datos.
 * El número y ancho de columnas varía entre entrega (5) y retorno (6, agrega ESTADO DEL
 * ACTIVO) — por eso se recibe la lista completa de columnas en vez de fijarla aquí. */
export function tablaInfoActivo(columnas: ColumnaInfoActivo[]): Content {
  return {
    table: {
      widths: columnas.map((c) => c.ancho),
      body: [
        columnas.map((c) => ({ text: c.encabezado, bold: true, italics: !!c.italico, fillColor: COLOR_TINTE_NAVY, color: COLOR_NAVY, alignment: 'center' })),
        columnas.map((c) => ({ text: c.valor || ' ', alignment: 'center' })),
      ],
    },
    layout: BORDES_FORMULARIO,
  };
}

export interface CampoResponsable {
  etiqueta: string;
  valor: string;
}

/**
 * Grilla "DATOS DE RESPONSABLES": dos personas lado a lado (izquierda/derecha), cada una con su
 * lista de campos etiqueta→valor. Los dos lados pueden tener distinta cantidad de filas (ej. en
 * el acta de devolución solo el lado del empleado que devuelve tiene "Campaña/Proceso") — el
 * último campo del lado más corto ocupa las filas que le faltan (rowSpan), igual que en la
 * plantilla oficial, en vez de dejar una fila vacía con bordes sueltos.
 */
export function tablaResponsables(izquierda: CampoResponsable[], derecha: CampoResponsable[]): Content {
  const filas = Math.max(izquierda.length, derecha.length);
  const body: TableCell[][] = [];

  for (let i = 0; i < filas; i++) {
    const fila: TableCell[] = [];
    for (const lado of [izquierda, derecha]) {
      if (i < lado.length) {
        const esUltimaConSobrante = i === lado.length - 1 && lado.length < filas;
        const rowSpan = esUltimaConSobrante ? filas - i : 1;
        fila.push({ text: lado[i].etiqueta, bold: true, rowSpan, verticalAlignment: 'middle', fillColor: COLOR_TINTE_NAVY, color: COLOR_NAVY });
        fila.push({ text: lado[i].valor, alignment: 'center', rowSpan, verticalAlignment: 'middle' });
      } else {
        fila.push({}, {});
      }
    }
    body.push(fila);
  }

  return {
    table: { widths: [85, '*', 85, '*'], body },
    layout: BORDES_FORMULARIO,
  };
}

/** Bloque "FIRMAS": barra de sección + dos casillas de firma lado a lado + sus etiquetas debajo,
 * igual en ambas actas (lo único que cambia es si las firmas son obligatorias). */
export function bloqueFirmas(opts: { imagenEntrega?: string; imagenRecibe?: string; etiquetaEntrega: string; etiquetaRecibe: string }): Content {
  const celdaFirma = (imagen?: string): TableCell =>
    imagen ? { image: imagen, fit: [200, 62], alignment: 'center', verticalAlignment: 'middle' } : { text: '', verticalAlignment: 'middle' };

  return {
    stack: [
      barraSeccion('FIRMAS'),
      {
        table: {
          widths: ['*', '*'],
          heights: [66, 'auto'],
          body: [
            [celdaFirma(opts.imagenEntrega), celdaFirma(opts.imagenRecibe)],
            [
              { text: opts.etiquetaEntrega, bold: true, alignment: 'center', fillColor: COLOR_TINTE_NAVY, color: COLOR_NAVY },
              { text: opts.etiquetaRecibe, bold: true, alignment: 'center', fillColor: COLOR_TINTE_NAVY, color: COLOR_NAVY },
            ],
          ],
        },
        layout: BORDES_FORMULARIO,
      },
    ],
  };
}
