import { Module } from '@nestjs/common';
import { NotificacionesModule } from '../notificaciones/notificaciones.module';
import { CasosUnidadAjenaController } from './casos-unidad-ajena.controller';
import { CasosUnidadAjenaService } from './casos-unidad-ajena.service';

@Module({
  imports: [NotificacionesModule],
  controllers: [CasosUnidadAjenaController],
  providers: [CasosUnidadAjenaService],
  // AsignacionesModule lo importa para abrir el caso dentro de la transacción de la devolución.
  exports: [CasosUnidadAjenaService],
})
export class CasosUnidadAjenaModule {}
