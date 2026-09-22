import { Module } from '@nestjs/common';
import { TiposActivoController } from './tipos-activo.controller';
import { TiposActivoService } from './tipos-activo.service';

@Module({
  controllers: [TiposActivoController],
  providers: [TiposActivoService],
  exports: [TiposActivoService],
})
export class TiposActivoModule {}
