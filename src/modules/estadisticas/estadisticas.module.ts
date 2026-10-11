import { Module } from '@nestjs/common';
import { EstadisticasController } from './estadisticas.controller';
import { EstadisticasService } from './estadisticas.service';
import { EstadisticasDiademasService } from './estadisticas-diademas.service';
import { SedeFiltroService } from './sede-filtro.service';

@Module({
  controllers: [EstadisticasController],
  providers: [EstadisticasService, SedeFiltroService, EstadisticasDiademasService],
})
export class EstadisticasModule {}
