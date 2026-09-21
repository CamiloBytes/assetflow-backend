import { Module } from '@nestjs/common';
import { AsignacionesController } from './asignaciones.controller';
import { AsignacionesService } from './asignaciones.service';
import { EmpleadosModule } from '../empleados/empleados.module';
import { ActasGeneradorModule } from '../actas-generador/actas-generador.module';

@Module({
  imports: [EmpleadosModule, ActasGeneradorModule],
  controllers: [AsignacionesController],
  providers: [AsignacionesService],
})
export class AsignacionesModule {}
