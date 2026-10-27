import { ResultadoDeteccionContratacion } from './resultado-deteccion-contratacion.type';

export interface ResumenSincronizacionCubo {
  origen: string;
  totalFilas: number;
  nuevos: number;
  actualizados: number;
  retirados: number;
  sinCambios: number;
  inconsistencias: string[];
  detectadosParaAprobacion: number;
  detallesDeteccion: ResultadoDeteccionContratacion[];
}
