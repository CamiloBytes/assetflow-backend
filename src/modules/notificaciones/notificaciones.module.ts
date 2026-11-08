import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { NotificacionesController } from './notificaciones.controller';
import { NotificacionesGateway } from './notificaciones.gateway';
import { NotificacionesService } from './notificaciones.service';

@Module({
  // Sin configurar (igual que AuthModule): el secreto se pasa explícito en cada
  // sign/verify — ver NotificacionesGateway.handleConnection().
  imports: [JwtModule.register({})],
  controllers: [NotificacionesController],
  providers: [NotificacionesGateway, NotificacionesService],
  exports: [NotificacionesService, NotificacionesGateway],
})
export class NotificacionesModule {}
