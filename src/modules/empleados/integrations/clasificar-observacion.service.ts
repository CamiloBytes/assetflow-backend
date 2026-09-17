import { Injectable } from '@nestjs/common';
import { ClasificacionMovimiento } from '@prisma/client';
import {
  PALABRAS_DANO_FISICO,
  PALABRAS_DESGASTE_USO,
  PALABRAS_PERDIDA,
} from './clasificacion-observaciones.config';

function normalizarTexto(valor: string | null | undefined): string {
  return (valor ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .trim();
}

function contieneAlguna(texto: string, palabras: string[]): boolean {
  return palabras.some((p) => texto.includes(normalizarTexto(p)));
}

/**
 * Clasifica el texto de una observación de devolución. Solo mira el texto: no sabe nada de
 * fechas, empleados ni descuentos ya existentes (eso lo decide quien orquesta el cruce, porque
 * ahí sí importa el estado del empleado y si ya hay una Solicitud de descuento registrada).
 */
@Injectable()
export class ClasificarObservacionService {
  clasificarTexto(observacion: string | null | undefined, huboNovedad: boolean | null): ClasificacionMovimiento {
    const texto = normalizarTexto(observacion);

    if (huboNovedad === false) return ClasificacionMovimiento.DEVOLUCION_OK;

    if (!texto) return ClasificacionMovimiento.PENDIENTE_REVISION;

    if (contieneAlguna(texto, PALABRAS_PERDIDA)) return ClasificacionMovimiento.PERDIDA;
    if (contieneAlguna(texto, PALABRAS_DANO_FISICO)) return ClasificacionMovimiento.DANO_FISICO;
    if (contieneAlguna(texto, PALABRAS_DESGASTE_USO)) return ClasificacionMovimiento.DESGASTE_USO;

    // Volvió "con novedad" pero el texto no calza con ninguna lista conocida.
    if (huboNovedad === true) return ClasificacionMovimiento.DEFECTO;

    return ClasificacionMovimiento.PENDIENTE_REVISION;
  }
}
