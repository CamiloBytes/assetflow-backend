import { Module } from '@nestjs/common';
import { ActasGeneradorModule } from '../actas-generador/actas-generador.module';
import { ReservasActivoModule } from '../reservas-activo/reservas-activo.module';
import { AsignacionesTemporalesController } from './asignaciones-temporales.controller';
import { CargaMasivaTemporalesService } from './carga-masiva-temporales.service';

@Module({
  imports: [ActasGeneradorModule, ReservasActivoModule],
  controllers: [AsignacionesTemporalesController],
  providers: [CargaMasivaTemporalesService],
})
export class AsignacionesTemporalesModule {}
