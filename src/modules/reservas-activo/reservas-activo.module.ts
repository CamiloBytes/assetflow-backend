import { Module } from '@nestjs/common';
import { NotificacionesModule } from '../notificaciones/notificaciones.module';
import { ReservasActivoController } from './reservas-activo.controller';
import { ReservasActivoService } from './reservas-activo.service';

@Module({
  imports: [NotificacionesModule],
  controllers: [ReservasActivoController],
  providers: [ReservasActivoService],
  exports: [ReservasActivoService],
})
export class ReservasActivoModule {}
