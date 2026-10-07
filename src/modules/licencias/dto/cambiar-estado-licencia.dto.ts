import { EstadoLicencia } from '@prisma/client';
import { IsEnum, IsIn, IsOptional, IsString } from 'class-validator';

// VENCIDA no se acepta aquí: solo la asigna el cron de vencimientos (LicenciasVencimientosTask)
// a partir de fechaVencimiento. Esta vía manual es para SUSPENDIDA/CANCELADA/ACTIVA.
const ESTADOS_MANUALES = ['ACTIVA', 'SUSPENDIDA', 'CANCELADA'] as const;

export class CambiarEstadoLicenciaDto {
  @IsEnum(EstadoLicencia)
  @IsIn(ESTADOS_MANUALES)
  estado!: Exclude<EstadoLicencia, 'VENCIDA'>;

  @IsOptional()
  @IsString()
  observaciones?: string;
}
