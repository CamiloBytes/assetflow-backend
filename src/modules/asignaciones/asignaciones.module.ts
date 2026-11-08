import { Module } from '@nestjs/common';
import { AsignacionesController } from './asignaciones.controller';
import { AsignacionesService } from './asignaciones.service';
import { EmpleadosModule } from '../empleados/empleados.module';
import { ActasGeneradorModule } from '../actas-generador/actas-generador.module';
import { SolicitudesModule } from '../solicitudes/solicitudes.module';
import { CasosUnidadAjenaModule } from '../casos-unidad-ajena/casos-unidad-ajena.module';
import { IdentificacionesPendientesModule } from '../identificaciones-pendientes/identificaciones-pendientes.module';
import { ReservasActivoModule } from '../reservas-activo/reservas-activo.module';

@Module({
  imports: [EmpleadosModule, ActasGeneradorModule, SolicitudesModule, CasosUnidadAjenaModule, IdentificacionesPendientesModule, ReservasActivoModule],
  controllers: [AsignacionesController],
  providers: [AsignacionesService],
})
export class AsignacionesModule {}
