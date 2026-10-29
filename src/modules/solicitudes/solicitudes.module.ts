import { Module } from '@nestjs/common';
import { NotificacionesModule } from '../notificaciones/notificaciones.module';
import { ReporteBajasSemanalService } from './reporte-bajas-semanal.service';
import { ReporteBajasSemanalTask } from './reporte-bajas-semanal.task';
import { SolicitudesController } from './solicitudes.controller';
import { SolicitudesService } from './solicitudes.service';

@Module({
  imports: [NotificacionesModule],
  controllers: [SolicitudesController],
  providers: [SolicitudesService, ReporteBajasSemanalService, ReporteBajasSemanalTask],
  // AsignacionesModule lo importa para crear Solicitudes (BAJA/DESCUENTO/REVISION) dentro de
  // la misma transacción que procesa una devolución irregular.
  exports: [SolicitudesService],
})
export class SolicitudesModule {}
