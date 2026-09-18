import { BadRequestException, Injectable, InternalServerErrorException } from '@nestjs/common';
import type { Worksheet } from 'exceljs';
import { TipoActivoActa, TipoOperacionActa } from '@prisma/client';
import { ActaGenerator, FirmasParaActa } from '../../interfaces/acta-generator.interface';
import { GenerarActaDto } from '../../dto/generar-acta.dto';
import {
  agregarValorAEtiqueta,
  celda,
  completarParrafoConEspacios,
  insertarImagenEnRango,
  limpiarNombreArchivo,
} from '../plantilla.utils';

/**
 * Plantilla oficial IT-F-49-V2 "ACTA DE RETORNO DE DIADEMAS". En una devolución, quien
 * "entrega" es el empleado que devuelve la diadema y quien "recibe" es el técnico/IT que la
 * recibe y certifica el concepto técnico (así lo define la propia plantilla: la sección de
 * Campaña/Proceso solo existe en el lado del empleado que devuelve).
 */
@Injectable()
export class RetornoDiademaGenerator implements ActaGenerator {
  readonly tipoActivo = TipoActivoActa.DIADEMA;
  readonly tipoOperacion = TipoOperacionActa.DEVOLUCION;
  readonly plantillaArchivo = 'diademas/IT-F-49-V2.xlsx';
  readonly plantillaHoja = 'ACTA RT';

  validar(dto: GenerarActaDto): void {
    if (!dto.activo.placaActivo) {
      throw new BadRequestException('Falta "activo.placaActivo" para el acta de retorno de diadema.');
    }
    if (!dto.activo.estadoDiadema) {
      throw new BadRequestException('Falta "activo.estadoDiadema" para el acta de retorno de diadema.');
    }
  }

  rellenar(ws: Worksheet, dto: GenerarActaDto, consecutivo: string, firmas: FirmasParaActa): void {
    const fecha = new Date(dto.fecha);

    // El archivo oficial trae fitToPage=false y el contenido no entra en el ancho de una
    // página (se parte en 2 tiras verticales al exportar) — a diferencia de IT-F-44, que sí
    // trae fitToPage=true. Se iguala aquí solo el ajuste de impresión/escala; no cambia
    // ninguna celda, estilo, imagen ni texto de la plantilla.
    ws.pageSetup.fitToPage = true;
    ws.pageSetup.fitToWidth = 1;
    ws.pageSetup.fitToHeight = 0;

    agregarValorAEtiqueta(celda(ws, 'B6'), 'CONSECUTIVO N°', consecutivo);

    celda(ws, 'E7').value = fecha.getUTCDate();
    celda(ws, 'I7').value = fecha.getUTCMonth() + 1;
    celda(ws, 'L7').value = fecha.getUTCFullYear();
    celda(ws, 'M7').value = '';
    celda(ws, 'N7').value = '';

    completarParrafoConEspacios(celda(ws, 'B10'), [
      { patron: /^Yo,\s+Identificado/, reemplazo: `Yo, ${dto.empleadoEntrega.nombre} Identificado` },
      { patron: /documento\s+$/, reemplazo: `documento ${dto.empleadoEntrega.documento} ` },
    ]);

    celda(ws, 'D13').value = dto.activo.marca;
    celda(ws, 'H13').value = dto.activo.serial || 'N/A';
    celda(ws, 'M13').value = dto.activo.placaActivo;
    celda(ws, 'Q13').value = dto.activo.estadoDiadema;

    celda(ws, 'B16').value = dto.observaciones || 'Sin observaciones';

    completarParrafoConEspacios(celda(ws, 'B19'), [
      { patron: /^Yo,\s+Identificado/, reemplazo: `Yo, ${dto.empleadoRecibe.nombre} Identificado` },
      { patron: /documento\s+en mi calidad de/, reemplazo: `documento ${dto.empleadoRecibe.documento} en mi calidad de` },
      { patron: /calidad de\s+en ATLANTIC/, reemplazo: `calidad de ${dto.empleadoRecibe.cargo || 'No identificado'} en ATLANTIC` },
    ]);

    // DATOS DE RESPONSABLES. Solo el lado del empleado que devuelve tiene Campaña/Proceso en
    // esta plantilla (el técnico que recibe no lo tiene) — se respeta tal cual está diseñada.
    agregarValorAEtiqueta(celda(ws, 'B26'), 'Nombre Empleado:', dto.empleadoEntrega.nombre);
    const celdaDocumentoEntrega = celda(ws, 'F27');
    celdaDocumentoEntrega.value = dto.empleadoEntrega.documento;
    celdaDocumentoEntrega.alignment = { ...celdaDocumentoEntrega.alignment, horizontal: 'left' };
    agregarValorAEtiqueta(celda(ws, 'B28'), 'Cargo Actual:', dto.empleadoEntrega.cargo || 'No identificado');
    agregarValorAEtiqueta(celda(ws, 'B29'), 'Campaña/Proceso:', dto.empleadoEntrega.companiaProceso || 'No identificado');

    agregarValorAEtiqueta(celda(ws, 'M26'), 'Nombre Empleado:', dto.empleadoRecibe.nombre);
    agregarValorAEtiqueta(celda(ws, 'M27'), 'N° Documento:', dto.empleadoRecibe.documento);
    agregarValorAEtiqueta(celda(ws, 'M28'), 'Cargo Actual:', dto.empleadoRecibe.cargo || 'No identificado');

    // La devolución NO exige firmas (no estaba en el alcance pedido), pero si el frontend las
    // manda igual se insertan en sus casillas (B23:L23 / M23:R23), por consistencia con entrega.
    try {
      if (firmas.quienEntrega) insertarImagenEnRango(ws, 'B23:L23', firmas.quienEntrega.buffer, firmas.quienEntrega.extension);
      if (firmas.quienRecibe) insertarImagenEnRango(ws, 'M23:R23', firmas.quienRecibe.buffer, firmas.quienRecibe.extension);
    } catch (err) {
      throw new InternalServerErrorException(`Error al insertar las firmas en la plantilla del acta: ${(err as Error).message}`);
    }
  }

}
