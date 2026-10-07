import { BadRequestException, Injectable } from '@nestjs/common';
import { TipoActivoActa, TipoOperacionActa } from '@prisma/client';
import type { Content, TDocumentDefinitions } from 'pdfmake/interfaces';
import { ActaGenerator, ContextoActa, FirmasParaActa } from '../../interfaces/acta-generator.interface';
import { GenerarActaDto } from '../../dto/generar-acta.dto';
import { prepararFirmaComoDataUrl } from '../../pdf/firma-imagen.util';
import {
  ANCHO_PAGINA_UTIL,
  BORDES_FORMULARIO,
  COLOR_NAVY,
  COLOR_TEAL,
  FUENTE,
  avisoDocumentoControlado,
  barraSeccion,
  bloqueFirmas,
  cuadroEncabezado,
  filaConsecutivo,
  filaFecha,
  franjaDeMarca,
  registrarImagenesComunes,
  tablaInfoActivo,
  tablaResponsables,
} from '../../pdf/pdf-layout.util';

/**
 * Acta de retorno de diademas — diseño recreado en código a partir de la plantilla oficial
 * IT-F-49-V3 "ACTA DE RETORNO DE ACTIVOS TECNOLÓGICOS" (ver src/modules/actas-generador/
 * templates/diademas/IT-F-49-V3.xlsx, conservada como referencia de diseño; ver
 * ActaGenerator para por qué ya no se lee en tiempo de ejecución). Este generador sigue siendo
 * exclusivo de diademas — ver nota equivalente en EntregaDiademaGenerator sobre el campo
 * "ELEMENTO" fijo. En una devolución, quien "entrega" es el empleado que devuelve la diadema y
 * quien "recibe" es el técnico/IT que la recibe y certifica el concepto técnico (así lo define
 * la propia plantilla: la sección de Campaña/Proceso solo existe en el lado del empleado que
 * devuelve).
 */
@Injectable()
export class RetornoDiademaGenerator implements ActaGenerator {
  readonly tipoActivo = TipoActivoActa.DIADEMA;
  readonly tipoOperacion = TipoOperacionActa.DEVOLUCION;

  validar(dto: GenerarActaDto): void {
    if (!dto.activo.placaActivo) {
      throw new BadRequestException('Falta "activo.placaActivo" para el acta de retorno de diadema.');
    }
    if (!dto.activo.estadoDiadema) {
      throw new BadRequestException('Falta "activo.estadoDiadema" para el acta de retorno de diadema.');
    }
  }

  construirDocumento(dto: GenerarActaDto, consecutivo: string, firmas: FirmasParaActa, contexto?: ContextoActa): TDocumentDefinitions {
    const fecha = new Date(dto.fecha);
    const valorFormateado = dto.activo.valor != null ? `$ ${new Intl.NumberFormat('es-CO').format(dto.activo.valor)}` : '';

    const content: Content[] = [
      franjaDeMarca(ANCHO_PAGINA_UTIL),
      cuadroEncabezado({
        codigo: 'IT-F-49',
        version: 'VERSION 3.0',
        vigencia: '26/09/2026',
        titulo: [
          { text: 'ACTA DE RETORNO DE ', color: COLOR_NAVY },
          { text: 'ACTIVOS TECNOLÓGICOS', italics: true, color: COLOR_TEAL },
        ],
      }),
      avisoDocumentoControlado(),
      filaConsecutivo(consecutivo),
      filaFecha(fecha, 'FECHA DE\nDEVOLUCIÓN'),
      { text: '', margin: [0, 3, 0, 0] },
      barraSeccion('ACUSE DE ENTREGA'),
      this.filaAcuseEntrega(dto),
      this.parrafoCertificoDevolucion(),
      { text: '', margin: [0, 3, 0, 0] },
      {
        table: {
          widths: ['*'],
          body: [[{ text: 'INFORMACIÓN DEL ACTIVO QUE RETORNA', bold: true, italics: true, color: '#FFFFFF', fillColor: COLOR_NAVY, alignment: 'center' }]],
        },
        layout: BORDES_FORMULARIO,
      },
      tablaInfoActivo([
        { encabezado: 'ELEMENTO', ancho: 60, italico: true, valor: 'DIADEMA' },
        { encabezado: 'MARCA', ancho: 75, valor: dto.activo.marca },
        { encabezado: 'NÚMERO SERIAL', ancho: 100, valor: dto.activo.serial || 'N/A' },
        { encabezado: 'PLACA DE ACTIVO', ancho: 140, valor: dto.activo.placaActivo },
        { encabezado: 'ESTADO DEL ACTIVO', ancho: 110, italico: true, valor: dto.activo.estadoDiadema || '' },
        { encabezado: 'VALOR', ancho: '*', italico: true, valor: valorFormateado },
      ]),
      { text: '', margin: [0, 3, 0, 0] },
      ...this.seccionInspeccion(contexto),
      barraSeccion('OBSERVACIONES'),
      {
        table: { widths: ['*'], body: [[{ text: dto.observaciones || 'Sin observaciones' }]] },
        layout: BORDES_FORMULARIO,
      },
      { text: '', margin: [0, 3, 0, 0] },
      barraSeccion('CERTIFICACIÓN DE CONCEPTO TÉCNICO'),
      this.certificacionConceptoTecnico(dto),
      { text: '', margin: [0, 3, 0, 0] },
      bloqueFirmas({
        imagenEntrega: firmas.quienEntrega ? prepararFirmaComoDataUrl(firmas.quienEntrega.buffer, firmas.quienEntrega.extension) : undefined,
        imagenRecibe: firmas.quienRecibe ? prepararFirmaComoDataUrl(firmas.quienRecibe.buffer, firmas.quienRecibe.extension) : undefined,
        etiquetaEntrega: 'FIRMA EMPLEADO QUE ENTREGA',
        etiquetaRecibe: 'FIRMA EMPLEADO QUE RECIBE',
      }),
      barraSeccion('DATOS DE RESPONSABLES'),
      // Solo el lado del empleado que devuelve tiene Campaña/Proceso en esta plantilla (el
      // técnico que recibe no lo tiene) — se respeta tal cual está diseñada.
      tablaResponsables(
        [
          { etiqueta: 'Nombre Empleado', valor: dto.empleadoEntrega.nombre },
          { etiqueta: 'N° Documento', valor: dto.empleadoEntrega.documento },
          { etiqueta: 'Cargo Actual', valor: dto.empleadoEntrega.cargo || 'No identificado' },
          { etiqueta: 'Campaña/Proceso', valor: dto.empleadoEntrega.companiaProceso || 'No identificado' },
        ],
        [
          { etiqueta: 'Nombre Empleado', valor: dto.empleadoRecibe.nombre },
          { etiqueta: 'N° Documento', valor: dto.empleadoRecibe.documento },
          { etiqueta: 'Cargo Actual', valor: dto.empleadoRecibe.cargo || 'No identificado' },
        ],
      ),
    ];

    return {
      pageSize: 'LETTER',
      pageMargins: [24, 24, 24, 24],
      defaultStyle: { font: FUENTE, fontSize: 9.5 },
      images: registrarImagenesComunes(),
      content,
    };
  }

  /**
   * Resultado de la inspección de la devolución (daño físico, tipo de daño, placa, método de
   * identificación, resultado). Sale del informe consolidado que arma el backend; si la devolución
   * es anterior al cuestionario no hay informe y la sección simplemente no aparece.
   */
  private seccionInspeccion(contexto?: ContextoActa): Content[] {
    const informe = contexto?.informeDevolucion;
    if (!informe) return [];
    return [
      barraSeccion('INSPECCIÓN DE LA DEVOLUCIÓN'),
      {
        table: {
          widths: [190, '*'],
          body: informe.inspeccion.map((l) => [
            { text: l.etiqueta, bold: true },
            { text: l.valor },
          ]),
        },
        layout: BORDES_FORMULARIO,
      },
      { text: '', margin: [0, 3, 0, 0] },
    ];
  }

  private filaAcuseEntrega(dto: GenerarActaDto): Content {
    return {
      table: {
        widths: [20, '*', 220, '*'],
        body: [
          [
            { text: 'Yo', border: [false, false, false, false] },
            { text: dto.empleadoEntrega.nombre, bold: true, alignment: 'center', color: COLOR_NAVY },
            { text: 'Identificado con número de documento', alignment: 'center', border: [false, false, false, false] },
            { text: dto.empleadoEntrega.documento, bold: true, alignment: 'center', color: COLOR_NAVY },
          ],
        ],
      },
      layout: BORDES_FORMULARIO,
    };
  }

  private parrafoCertificoDevolucion(): Content {
    return {
      table: {
        widths: ['*'],
        body: [
          [
            {
              text:
                'Certifico la devolución de los activos entregados por ATLANTIC QUANTUM INNOVATIONS, como herramienta de trabajo requeridos para el desarrollo de las actividades que me fueron asignadas, estos se encuentran en buena condicion para trabajar, sin defectos y daños.',
              alignment: 'justify',
            },
          ],
        ],
      },
      layout: BORDES_FORMULARIO,
    };
  }

  /**
   * CERTIFICACIÓN DE CONCEPTO TÉCNICO (quien recibe). Completa nombre, documento y cargo de
   * quien recibe, subrayados, igual que en la plantilla oficial — el resto es texto legal
   * verbatim de IT-F-49-V3.
   */
  private certificacionConceptoTecnico(dto: GenerarActaDto): Content {
    return {
      table: {
        widths: ['*'],
        body: [
          [
            {
              text: [
                { text: 'Yo, ' },
                { text: dto.empleadoRecibe.nombre, decoration: 'underline', color: COLOR_NAVY, bold: true },
                { text: ' Identificado con número de documento ' },
                { text: dto.empleadoRecibe.documento, decoration: 'underline', color: COLOR_NAVY, bold: true },
                { text: ' en mi calidad de ' },
                { text: dto.empleadoRecibe.cargo || 'No identificado', decoration: 'underline', color: COLOR_NAVY, bold: true },
                { text: ' en ' },
                { text: 'ATLANTIC QUANTUM INNOVATIONS', bold: true },
                {
                  text: ' certifico que las condiciones físicas, técnicas y de funcionamiento, indicadas en el campo estado de los ',
                },
                { text: 'activos,', bold: true, italics: true },
                {
                  text:
                    ' reflejan mi criterio técnico como profesional acreditado para emitirlo; éste corresponde al resultado de la revisión del equipo y sus componentes, a los fines correspondientes de esta Certificación de devolución de ',
                },
                { text: 'Activos Tecnológicos.', bold: true, italics: true },
              ],
              alignment: 'justify',
            },
          ],
        ],
      },
      layout: BORDES_FORMULARIO,
    };
  }
}
