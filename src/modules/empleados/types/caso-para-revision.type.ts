import { ClasificacionMovimiento } from '@prisma/client';

export interface CasoParaRevision {
  empleado: { id: number; identificacion: string; nombre: string };
  activo: { id: number; numeroActivo: string };
  clasificacion: ClasificacionMovimiento;
  fechaAsignacion: Date;
  fechaDevolucion: Date | null;
  observacionesDevolucion: string | null;
}
