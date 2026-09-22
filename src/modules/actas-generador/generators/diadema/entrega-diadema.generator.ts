import { BadRequestException, Injectable, InternalServerErrorException } from '@nestjs/common';
import type { Worksheet } from 'exceljs';
import { TipoActivoActa, TipoOperacionActa } from '@prisma/client';
import { ActaGenerator, FirmasParaActa } from '../../interfaces/acta-generator.interface';
import { GenerarActaDto } from '../../dto/generar-acta.dto';
import {
  agregarValorAEtiqueta,
  celda,
  formatearMoneda,
  insertarImagenEnRango,
  limpiarNombreArchivo,
  marcarCasilla,
} from '../plantilla.utils';

/**
 * Plantilla oficial IT-F-44-V3 "ACTA DE ENTREGA DE DIADEMAS". Mapeo de celdas verificado
 * abriendo la plantilla real (fila a fila, merges y casillas). Solo se tocan los campos
 * dinámicos listados abajo; todo lo demás (logo, encabezado, cláusula de compromiso, firmas,
 * formato visual) queda exactamente como en el archivo oficial.
 */
@Injectable()
export class EntregaDiademaGenerator implements ActaGenerator {
  readonly tipoActivo = TipoActivoActa.DIADEMA;
  readonly tipoOperacion = TipoOperacionActa.ASIGNACION;
  readonly plantillaArchivo = 'diademas/IT-F-44-V3.xlsx';
  readonly plantillaHoja = 'IT-F-44';

  validar(dto: GenerarActaDto): void {
    if (!dto.asignacion?.tipo) {
      throw new BadRequestException('Falta "asignacion.tipo" (TEMPORAL o PERMANENTE) para el acta de entrega de diadema.');
    }
    if (!dto.activo.placaActivo) {
      throw new BadRequestException('Falta "activo.placaActivo" para el acta de entrega de diadema.');
    }
    // El acta de entrega SIEMPRE requiere ambas firmas (ver requerimiento de firmas digitales).
    // La de devolución no las exige (no se inventa esa regla para un flujo que no la pidió).
    if (!dto.firmaQuienEntrega) {
      throw new BadRequestException('Falta "firmaQuienEntrega": es obligatoria para generar el acta de entrega de diadema.');
    }
    if (!dto.firmaQuienRecibe) {
      throw new BadRequestException('Falta "firmaQuienRecibe": es obligatoria para generar el acta de entrega de diadema.');
    }
  }

  rellenar(ws: Worksheet, dto: GenerarActaDto, consecutivo: string, firmas: FirmasParaActa): void {
    const fecha = new Date(dto.fecha);

    // Print area original (B2:R22) no incluye la sección "DATOS DE RESPONSABLES" (filas 23-27);
    // se amplía para que sí se imprima, sin tocar ningún otro ajuste de la plantilla.
    ws.pageSetup.printArea = 'B2:R27';

    agregarValorAEtiqueta(celda(ws, 'B6'), 'CONSECUTIVO N°', consecutivo);

    celda(ws, 'E7').value = fecha.getUTCDate();
    celda(ws, 'I7').value = fecha.getUTCMonth() + 1;
    celda(ws, 'L7').value = fecha.getUTCFullYear();
    celda(ws, 'M7').value = '';
    celda(ws, 'N7').value = '';

    if (dto.asignacion!.tipo === 'TEMPORAL') marcarCasilla(celda(ws, 'F9'));
    else marcarCasilla(celda(ws, 'Q9'));

    celda(ws, 'C12').value = dto.empleadoRecibe.nombre;
    celda(ws, 'N12').value = dto.empleadoRecibe.documento;

    celda(ws, 'D16').value = dto.activo.marca;
    celda(ws, 'G16').value = dto.activo.serial || 'N/A';
    celda(ws, 'K16').value = dto.activo.placaActivo;
    celda(ws, 'P16').value = formatearMoneda(dto.activo.valor);
    celda(ws, 'R16').value = dto.activo.tipoDiadema || '';

    // DATOS DE RESPONSABLES. La plantilla NO tiene casilla de Compañía/Proceso para quien
    // entrega (solo para quien recibe) — no se inventa una celda que la plantilla no tiene.
    agregarValorAEtiqueta(celda(ws, 'B24'), 'Nombre Empleado', dto.empleadoEntrega.nombre);
    agregarValorAEtiqueta(celda(ws, 'B25'), 'N° Documento', dto.empleadoEntrega.documento);
    agregarValorAEtiqueta(celda(ws, 'B26'), 'Cargo Actual', dto.empleadoEntrega.cargo || 'No identificado');

    agregarValorAEtiqueta(celda(ws, 'M24'), 'Nombre Empleado', dto.empleadoRecibe.nombre);
    agregarValorAEtiqueta(celda(ws, 'M25'), 'N° Documento', dto.empleadoRecibe.documento);
    agregarValorAEtiqueta(celda(ws, 'M26'), 'Cargo Actual', dto.empleadoRecibe.cargo || 'No identificado');
    agregarValorAEtiqueta(celda(ws, 'M27'), 'Campaña/Proceso', dto.empleadoRecibe.companiaProceso || 'No identificado');

    // Firmas: B21:L21 (quien entrega) y M21:R21 (quien recibe), justo encima de las etiquetas
    // "FIRMA EMPLEADO QUE ENTREGA/RECIBE" de la fila 22. Ambas son obligatorias (validar()).
    try {
      if (!firmas.quienEntrega || !firmas.quienRecibe) {
        throw new Error('firmas faltantes al momento de insertar en la plantilla');
      }
      insertarImagenEnRango(ws, 'B21:L21', firmas.quienEntrega.buffer, firmas.quienEntrega.extension);
      insertarImagenEnRango(ws, 'M21:R21', firmas.quienRecibe.buffer, firmas.quienRecibe.extension);
    } catch (err) {
      throw new InternalServerErrorException(`Error al insertar las firmas en la plantilla del acta: ${(err as Error).message}`);
    }
  }

}
