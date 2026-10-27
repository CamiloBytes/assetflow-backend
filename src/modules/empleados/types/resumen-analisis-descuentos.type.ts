import { CasoParaRevision } from './caso-para-revision.type';

export interface ResumenAnalisisDescuentos {
  empleadosRetiradosConDiademas: number;
  asignacionesAnalizadas: number;
  clasificaciones: Record<string, number>;
  casosParaRevision: CasoParaRevision[];
}
