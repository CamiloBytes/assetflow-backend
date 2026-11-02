import { Module } from '@nestjs/common';
import { NotificacionesModule } from '../notificaciones/notificaciones.module';
import { SolicitudesModule } from '../solicitudes/solicitudes.module';
import { IdentificacionesPendientesController } from './identificaciones-pendientes.controller';
import { IdentificacionesPendientesService } from './identificaciones-pendientes.service';
import { IdentificacionesVencidasTask } from './identificaciones-vencidas.task';

@Module({
  imports: [NotificacionesModule, SolicitudesModule],
  controllers: [IdentificacionesPendientesController],
  providers: [IdentificacionesPendientesService, IdentificacionesVencidasTask],
  // AsignacionesModule lo importa para abrir la identificación dentro de la transacción de la devolución.
  exports: [IdentificacionesPendientesService],
})
export class IdentificacionesPendientesModule {}
