import { BadRequestException, Injectable, InternalServerErrorException } from '@nestjs/common';
import { TipoActivoActa, TipoOperacionActa } from '@prisma/client';
import type { Content, TableCell, TDocumentDefinitions } from 'pdfmake/interfaces';
import { ActaGenerator, FirmasParaActa } from '../../interfaces/acta-generator.interface';
import { GenerarActaDto } from '../../dto/generar-acta.dto';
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
  bloqueFirmas,
  cuadroEncabezado,
  filaConsecutivo,
  filaFecha,
  franjaDeMarca,
  registrarImagenesComunes,
  tablaInfoActivo,
  tablaResponsables,
} from '../../pdf/pdf-layout.util';

/** La compañía siempre difiere el descuento por pérdida/daño en 3 cuotas (regla de negocio fija,
 * no configurable por acta — así lo pidió el usuario). */
const CUOTAS_DESCUENTO = '3';

/**
 * Acta de entrega de diademas — diseño recreado en código a partir de la plantilla oficial
 * IT-F-44-V4 "ACTA DE ENTREGA DE ACTIVOS TECNOLÓGICOS" (ver src/modules/actas-generador/
 * templates/diademas/IT-F-44-V4.xlsx, que se conserva como referencia de diseño pero ya no se
 * lee en tiempo de ejecución — ver ActaGenerator para el porqué). Este generador sigue siendo
 * exclusivo de diademas (tipoActivo = DIADEMA abajo) aunque la plantilla original ya era
 * genérica para "Activos Tecnológicos" — por eso el campo "ELEMENTO" se deja fijo en "DIADEMA";
 * cuando se agreguen otros tipos de activo (Etapa 2) ese valor deberá parametrizarse.
 */
@Injectable()
export class EntregaDiademaGenerator implements ActaGenerator {
  readonly tipoActivo: TipoActivoActa = TipoActivoActa.DIADEMA;
  /** Texto de la columna ELEMENTO; las subclases (YubiKey) lo sobreescriben. */
  protected readonly etiquetaElemento: string = 'DIADEMA';
  readonly tipoOperacion = TipoOperacionActa.ASIGNACION;

  validar(dto: GenerarActaDto): void {
    if (!dto.asignacion?.tipo) {
      throw new BadRequestException('Falta "asignacion.tipo" (TEMPORAL o PERMANENTE) para el acta de entrega de diadema.');
    }
    if (!dto.activo.placaActivo) {
      throw new BadRequestException('Falta "activo.placaActivo" para el acta de entrega de diadema.');
    }
    // El acta de entrega SIEMPRE requiere ambas firmas. La del técnico que entrega no viene en el
    // DTO: ActasGeneradorService la toma del perfil del usuario autenticado (y falla si no la
    // tiene), así que aquí solo se exige la del empleado que recibe.
    if (!dto.firmaQuienRecibe) {
      throw new BadRequestException('Falta "firmaQuienRecibe": es obligatoria para generar el acta de entrega de diadema.');
    }
  }

  construirDocumento(dto: GenerarActaDto, consecutivo: string, firmas: FirmasParaActa): TDocumentDefinitions {
    const fecha = new Date(dto.fecha);
    if (!firmas.quienEntrega || !firmas.quienRecibe) {
      // validar() ya lo exige; esto es solo para que TypeScript sepa que no son undefined abajo.
      throw new InternalServerErrorException('Firmas faltantes al momento de construir el acta de entrega.');
    }

    const valorFormateado = dto.activo.valor != null ? new Intl.NumberFormat('es-CO').format(dto.activo.valor) : '';

    const content: Content[] = [
      franjaDeMarca(ANCHO_PAGINA_UTIL),
      cuadroEncabezado({
        codigo: 'IT-F-44',
        version: 'VERSION 4.0',
        vigencia: '26/09/2026',
        titulo: [
          { text: 'ACTA DE ENTREGA DE ', color: COLOR_NAVY },
          { text: 'ACTIVOS TECNOLÓGICOS', italics: true, color: COLOR_TEAL },
        ],
      }),
      avisoDocumentoControlado(),
      filaConsecutivo(consecutivo),
      filaFecha(fecha),
      this.filaTipoAsignacion(dto.asignacion!.tipo),
      barraSeccion('ACUSE DE RECIBIDO'),
      this.filaAcuseRecibido(dto),
      this.parrafoActivosAsignados(),
      this.barraInformacionActivo(),
      tablaInfoActivo([
        { encabezado: 'ELEMENTO', ancho: 70, italico: true, valor: this.etiquetaElemento },
        { encabezado: 'MARCA', ancho: 90, valor: dto.activo.marca },
        { encabezado: 'NÚMERO SERIAL', ancho: 130, valor: dto.activo.serial || 'N/A' },
        { encabezado: 'PLACA DE ACTIVO', ancho: 180, valor: dto.activo.placaActivo },
        { encabezado: 'VALOR', ancho: '*', valor: valorFormateado ? `$ ${valorFormateado}` : '' },
      ]),
      barraSeccion('CLAUSULA DE COMPROMISO'),
      this.clausulaDeCompromiso(dto, valorFormateado),
      bloqueFirmas({
        imagenEntrega: prepararFirmaComoDataUrl(firmas.quienEntrega.buffer, firmas.quienEntrega.extension),
        imagenRecibe: prepararFirmaComoDataUrl(firmas.quienRecibe.buffer, firmas.quienRecibe.extension),
        etiquetaEntrega: 'FIRMA EMPLEADO QUE ENTREGA',
        etiquetaRecibe: 'FIRMA EMPLEADO QUE RECIBE',
      }),
      barraSeccion('DATOS DE RESPONSABLES'),
      tablaResponsables(
        [
          { etiqueta: 'Nombre Empleado', valor: dto.empleadoEntrega.nombre },
          { etiqueta: 'N° Documento', valor: dto.empleadoEntrega.documento },
          { etiqueta: 'Cargo Actual', valor: dto.empleadoEntrega.cargo || 'No identificado' },
        ],
        [
          { etiqueta: 'Nombre Empleado', valor: dto.empleadoRecibe.nombre },
          { etiqueta: 'N° Documento', valor: dto.empleadoRecibe.documento },
          { etiqueta: 'Cargo Actual', valor: dto.empleadoRecibe.cargo || 'No identificado' },
          { etiqueta: 'Campaña/Proceso', valor: dto.empleadoRecibe.companiaProceso || 'No identificado' },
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

  private filaTipoAsignacion(tipo: 'TEMPORAL' | 'PERMANENTE'): Content {
    const etiqueta = (texto: string): TableCell => ({ text: texto, alignment: 'center', border: [false, false, false, false] });
    const casilla = (marcada: boolean): TableCell => ({
      text: marcada ? 'X' : '',
      alignment: 'center',
      bold: true,
      color: COLOR_TEAL,
      fillColor: marcada ? COLOR_TINTE_NAVY : undefined,
      border: [true, true, true, true],
    });
    return {
      table: {
        widths: [130, 20, '*', 150, 20],
        body: [[etiqueta('ASIGACION TEMPORAL'), casilla(tipo === 'TEMPORAL'), etiqueta(''), etiqueta('ASIGNACION PERMANENTE'), casilla(tipo === 'PERMANENTE')]],
      },
      layout: BORDES_FORMULARIO,
    };
  }

  private filaAcuseRecibido(dto: GenerarActaDto): Content {
    return {
      table: {
        widths: [20, '*', 150, 70, 160],
        body: [
          [
            { text: 'Yo', border: [false, false, false, false] },
            { text: dto.empleadoRecibe.nombre, bold: true, alignment: 'center', color: COLOR_NAVY },
            { text: 'Identificado con número de documento', alignment: 'center', border: [false, false, false, false] },
            { text: dto.empleadoRecibe.documento, bold: true, alignment: 'center', color: COLOR_NAVY },
            { text: 'por medio de la presente certifico la recepción de', alignment: 'center', border: [false, false, false, false] },
          ],
        ],
      },
      layout: BORDES_FORMULARIO,
    };
  }

  private parrafoActivosAsignados(): Content {
    return {
      table: {
        widths: ['*'],
        body: [
          [
            {
              text: [
                { text: 'los activos asignados por ' },
                { text: 'ATLANTIC QUANTUM INNOVATIONS S.A.S', bold: true },
                { text: ', en adelante ' },
                { text: 'ATLANTIC QI', bold: true },
                {
                  text: ', como herramienta de trabajo requerida para el desarrollo de las actividades que me fueron asignadas. Declaro que los he recibido en buen estado, sin defectos o daños, y en una condicion optima para la labor que desempeño para ',
                },
                { text: 'ATLANTIC QI', bold: true },
              ],
              alignment: 'justify',
            },
          ],
        ],
      },
      layout: BORDES_FORMULARIO,
    };
  }

  private barraInformacionActivo(): Content {
    return {
      table: {
        widths: ['*'],
        body: [
          [
            {
              text: [{ text: 'INFORMACIÓN DEL ' }, { text: 'ACTIVO ', italics: true }, { text: 'ASIGNADO' }],
              bold: true,
              color: '#FFFFFF',
              fillColor: COLOR_NAVY,
              alignment: 'center',
            },
          ],
        ],
      },
      layout: BORDES_FORMULARIO,
    };
  }

  /**
   * CLAUSULA DE COMPROMISO: completa los huecos en blanco de la declaración legal — nombre y
   * cédula de quien recibe, y si se conoce el valor de la diadema, el valor a descontar en caso
   * de pérdida/daño (mismo valor en sus dos apariciones). Las cuotas del descuento siempre son 3
   * (regla de negocio fija). El texto es verbatim el de la plantilla oficial IT-F-44-V4.
   */
  private clausulaDeCompromiso(dto: GenerarActaDto, valorDescuento: string): Content {
    const parrafo1 =
      `Yo ${dto.empleadoRecibe.nombre} Identificado(a) con la cédula de ciudadanía ${dto.empleadoRecibe.documento} declaro que he recibido los activos indicados anteriormente en buen estado, sin defectos o daños, y en una condición óptima para la labor que desempeño para ATLANTIC QI.\n` +
      'Reconozco que esta herramienta de trabajo está bajo mi responsabilidad y me comprometo a aplicar los procedimientos establecidos por la compañía de que tratan sobre los mismos.\n' +
      'Así mismo, entiendo que: cualquier daño ocasionado a los activos conllevará a un proceso de investigación por parte de Atlantic QI, quien determinará si este daño es atribuible al empleado, para proceder con el descuento del valor de las reparaciones o de reposición de los activos, en los términos establecidos en los procedimientos de Administración de activos vigentes, de igual manera se aplicarán los descuentos correspondientes a los casos de pérdida.\n' +
      'Reconozco que al finalizar mi relación laboral con Atlantic QI, debo realizar la devolución de los activos en un tiempo no mayor a 2 (dos) días hábiles, por lo que, en caso de incumplimiento de este período, entiendo y acepto que Atlantic QI me traslade cualquier costo por la no devolución de estos activos. Me comprometo a dar cumplimiento a lo contenido en el presente documento durante la vigencia de mi vinculación con Atlantic QI, inclusive hasta que realice la devolución efectiva de los activos que se me asignan en este documento.\n' +
      'Me doy por enterado que: los activos dañados ya sea de manera involuntaria, por negligencia, mal uso o robo, seguirá un proceso de investigación, dónde adicionalmente se determinará la cobertura de la garantía. Si se tratare de daño y éste no está cubierto por la garantía, según lo determinado por el fabricante o proveedor, y se debe a negligencia o mal uso del empleado, éste asumirá el valor de la reposición del valor de los activos, de igual manera se aplicarán los descuentos correspondientes a los casos de pérdida.';

    const lineaDescuento1 = valorDescuento
      ? `Autorizo a ATLANTIC QUANTUM INNOVATIONS, para que, en caso de pérdida o daño descuente el valor de $ ${valorDescuento} de mi próxima quincena, diferido a ${CUOTAS_DESCUENTO} cuota(s).`
      : 'Autorizo a ATLANTIC QUANTUM INNOVATIONS, para que, en caso de pérdida o daño descuente el valor de $ __________ de mi próxima quincena, diferido a _____ cuota(s).';

    const lineaDescuento2 = valorDescuento
      ? `Así mismo, si al momento de mi retiro de la compañía no hago la devolución de la misma o presento saldo pendiente por pérdida o daño, autorizo a ATLANTIC QUANTUM INNOVATIONS a descontar el valor de $ ${valorDescuento} de mi salario, bonificaciones, vacaciones y cualquier otro concepto derivado de mi liquidación definitiva de Prestaciones Sociales.`
      : 'Así mismo, si al momento de mi retiro de la compañía no hago la devolución de la misma o presento saldo pendiente por pérdida o daño, autorizo a ATLANTIC QUANTUM INNOVATIONS a descontar el valor de $ __________ de mi salario, bonificaciones, vacaciones y cualquier otro concepto derivado de mi liquidación definitiva de Prestaciones Sociales.';

    return {
      table: {
        widths: ['*'],
        body: [[{ text: `${parrafo1}\n${lineaDescuento1}\n${lineaDescuento2}`, alignment: 'justify', fontSize: 8.5, lineHeight: 1.1 }]],
      },
      layout: BORDES_FORMULARIO,
    };
  }
}
