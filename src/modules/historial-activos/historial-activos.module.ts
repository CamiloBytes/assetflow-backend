import { Module } from '@nestjs/common';
import { HistorialActivosController } from './historial-activos.controller';
import { HistorialActivosService } from './historial-activos.service';

@Module({
  controllers: [HistorialActivosController],
  providers: [HistorialActivosService],
})
export class HistorialActivosModule {}
