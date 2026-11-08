import { Module } from '@nestjs/common';
import { ReservasActivoController } from './reservas-activo.controller';
import { ReservasActivoService } from './reservas-activo.service';

@Module({
  controllers: [ReservasActivoController],
  providers: [ReservasActivoService],
  exports: [ReservasActivoService],
})
export class ReservasActivoModule {}
