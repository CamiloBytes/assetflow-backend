import { Module } from '@nestjs/common';
import { ActasGeneradorModule } from '../actas-generador/actas-generador.module';
import { AsignacionesTemporalesController } from './asignaciones-temporales.controller';
import { CargaMasivaTemporalesService } from './carga-masiva-temporales.service';

@Module({
  imports: [ActasGeneradorModule],
  controllers: [AsignacionesTemporalesController],
  providers: [CargaMasivaTemporalesService],
})
export class AsignacionesTemporalesModule {}
