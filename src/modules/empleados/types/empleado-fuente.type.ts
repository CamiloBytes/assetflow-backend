import { EstadoLaboral } from '@prisma/client';

export interface EmpleadoFuente {
  identificacion: string;
  nombre: string;
  tipoDocumento: string | null;
  campana: string | null;
  centroCosto: string | null;
  lineaServicio: string | null;
  estadoLaboral: EstadoLaboral;
  fechaRetiro: Date | null;
  fechaContratacion: Date | null;
}
