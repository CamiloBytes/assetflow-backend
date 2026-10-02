import type { Content, TableCell, TDocumentDefinitions } from 'pdfmake/interfaces';
import { prepararFirmaComoDataUrl } from '../../pdf/firma-imagen.util';
import {
  ANCHO_PAGINA_UTIL,
  BORDES_FORMULARIO,
  COLOR_NAVY,
  COLOR_TEAL,
  COLOR_TINTE_NAVY,
  FUENTE,
  avisoDocumentoControlado,
  barraSeccion,
  cuadroEncabezado,
  filaConsecutivo,
  filaFecha,
  franjaDeMarca,
  registrarImagenesComunes,
  tablaResponsables,
} from '../../pdf/pdf-layout.util';

export interface DatosActaCargaTemporal {
  codigoCarga: string;
  fecha: Date;
  campana: string;
  formador: { nombre: string; documento: string };
  entrega: { nombre: string; documento: string; cargo: string };
  filas: Array<{ documento: string; nombre: string; placa: string }>;
  firmaFormador: { buffer: Buffer; extension: 'png' | 'jpg' };
}

/**
 * Acta AGRUPADA de entrega temporal de diademas (misma identidad visual que la IT-F-44 de
 * entrega, ver EntregaDiademaGenerator): un solo documento por carga masiva con la tabla de
 * todas las asignaciones y UNA firma del formador responsable al final, en la misma hoja
 * (bloque `unbreakable`, así la firma nunca queda separada de sus datos ni sola en una página).
 * No usa ActaGenerator/GenerarActaDto porque estos están pensados para 1 persona = 1 acta.
 */
export function construirActaCargaTemporal(datos: DatosActaCargaTemporal): TDocumentDefinitions {
  const celdaEncabezado = (texto: string): TableCell => ({
    text: texto,
    bold: true,
    alignment: 'center',
    fillColor: COLOR_TINTE_NAVY,
    color: COLOR_NAVY,
  });

  const tablaAsignaciones: Content = {
    table: {
      headerRows: 1,
      dontBreakRows: true,
      widths: [26, 110, '*', 130],
      body: [
        [celdaEncabezado('N°'), celdaEncabezado('DOCUMENTO'), celdaEncabezado('NOMBRE'), celdaEncabezado('PLACA DIADEMA')],
        ...datos.filas.map((f, i): TableCell[] => [
          { text: String(i + 1), alignment: 'center' },
          { text: f.documento, alignment: 'center' },
          { text: f.nombre },
          { text: f.placa, alignment: 'center' },
        ]),
      ],
    },
    layout: BORDES_FORMULARIO,
  };

  const infoGeneral: Content = {
    table: {
      widths: [85, '*', 85, '*'],
      body: [
        [
          { text: 'Campaña', bold: true, fillColor: COLOR_TINTE_NAVY, color: COLOR_NAVY },
          { text: datos.campana, alignment: 'center' },
          { text: 'Carga N°', bold: true, fillColor: COLOR_TINTE_NAVY, color: COLOR_NAVY },
          { text: datos.codigoCarga, alignment: 'center' },
        ],
        [
          { text: 'Formador', bold: true, fillColor: COLOR_TINTE_NAVY, color: COLOR_NAVY },
          { text: datos.formador.nombre, alignment: 'center' },
          { text: 'N° Documento', bold: true, fillColor: COLOR_TINTE_NAVY, color: COLOR_NAVY },
          { text: datos.formador.documento, alignment: 'center' },
        ],
        [
          { text: 'Total diademas', bold: true, fillColor: COLOR_TINTE_NAVY, color: COLOR_NAVY },
          { text: String(datos.filas.length), alignment: 'center', colSpan: 3 },
          {},
          {},
        ],
      ],
    },
    layout: BORDES_FORMULARIO,
  };

  const declaracion: Content = {
    table: {
      widths: ['*'],
      body: [
        [
          {
            text:
              `Yo ${datos.formador.nombre}, identificado(a) con el documento ${datos.formador.documento}, certifico la recepción TEMPORAL de las ` +
              `${datos.filas.length} diademas relacionadas a continuación, asignadas por ATLANTIC QUANTUM INNOVATIONS S.A.S (ATLANTIC QI) para el ` +
              `grupo de la campaña ${datos.campana}. Me hago responsable de su custodia y de su entrega a los integrantes del grupo hasta que su ` +
              'vinculación sea formalizada y se realice la asignación definitiva, y declaro que las recibí en buen estado y en condición óptima ' +
              'para la labor.',
            alignment: 'justify',
          },
        ],
      ],
    },
    layout: BORDES_FORMULARIO,
  };

  const imagenFirma = prepararFirmaComoDataUrl(datos.firmaFormador.buffer, datos.firmaFormador.extension);
  const bloqueFirma: Content = {
    unbreakable: true,
    stack: [
      barraSeccion('FIRMA DEL FORMADOR'),
      {
        table: {
          widths: ['*'],
          heights: [66, 'auto'],
          body: [
            [{ image: imagenFirma, fit: [200, 62], alignment: 'center', verticalAlignment: 'middle' }],
            [{ text: 'FIRMA DEL FORMADOR RESPONSABLE DEL GRUPO', bold: true, alignment: 'center', fillColor: COLOR_TINTE_NAVY, color: COLOR_NAVY }],
          ],
        },
        layout: BORDES_FORMULARIO,
      },
      barraSeccion('DATOS DE RESPONSABLES'),
      tablaResponsables(
        [
          { etiqueta: 'Nombre Formador', valor: datos.formador.nombre },
          { etiqueta: 'N° Documento', valor: datos.formador.documento },
          { etiqueta: 'Fecha', valor: formatearFecha(datos.fecha) },
        ],
        [
          { etiqueta: 'Entrega (TI)', valor: datos.entrega.nombre },
          { etiqueta: 'N° Documento', valor: datos.entrega.documento },
          { etiqueta: 'Cargo Actual', valor: datos.entrega.cargo },
        ],
      ),
    ],
  };

  return {
    pageSize: 'LETTER',
    pageMargins: [24, 24, 24, 30],
    defaultStyle: { font: FUENTE, fontSize: 9.5 },
    images: registrarImagenesComunes(),
    footer: (pagina: number, total: number): Content => ({
      text: `${datos.codigoCarga} — Página ${pagina} de ${total}`,
      alignment: 'center',
      fontSize: 8,
      color: '#6F6E6F',
      margin: [0, 8, 0, 0],
    }),
    content: [
      franjaDeMarca(ANCHO_PAGINA_UTIL),
      cuadroEncabezado({
        codigo: 'IT-F-44',
        version: 'VERSION 4.0',
        vigencia: '26/09/2026',
        titulo: [
          { text: 'ACTA DE ENTREGA TEMPORAL DE ', color: COLOR_NAVY },
          { text: 'ACTIVOS TECNOLÓGICOS', italics: true, color: COLOR_TEAL },
        ],
      }),
      avisoDocumentoControlado(),
      filaConsecutivo(datos.codigoCarga),
      filaFecha(datos.fecha),
      barraSeccion('INFORMACIÓN GENERAL DE LA CARGA'),
      infoGeneral,
      barraSeccion('ACUSE DE RECIBIDO'),
      declaracion,
      barraSeccion('DETALLE DE ASIGNACIONES TEMPORALES'),
      tablaAsignaciones,
      bloqueFirma,
    ],
  };
}

function formatearFecha(fecha: Date): string {
  const d = `${fecha.getUTCDate()}`.padStart(2, '0');
  const m = `${fecha.getUTCMonth() + 1}`.padStart(2, '0');
  return `${d}/${m}/${fecha.getUTCFullYear()}`;
}
