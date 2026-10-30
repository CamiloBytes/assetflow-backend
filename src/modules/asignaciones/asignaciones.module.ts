import { Module } from '@nestjs/common';
import { AsignacionesController } from './asignaciones.controller';
import { AsignacionesService } from './asignaciones.service';
import { EmpleadosModule } from '../empleados/empleados.module';
import { ActasGeneradorModule } from '../actas-generador/actas-generador.module';
import { SolicitudesModule } from '../solicitudes/solicitudes.module';
import { CasosUnidadAjenaModule } from '../casos-unidad-ajena/casos-unidad-ajena.module';

@Module({
  imports: [EmpleadosModule, ActasGeneradorModule, SolicitudesModule, CasosUnidadAjenaModule],
  controllers: [AsignacionesController],
  providers: [AsignacionesService],
})
export class AsignacionesModule {}
