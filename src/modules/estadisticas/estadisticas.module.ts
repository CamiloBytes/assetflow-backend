import { Module } from '@nestjs/common';
import { EstadisticasController } from './estadisticas.controller';
import { EstadisticasService } from './estadisticas.service';
import { CategoriaEstadisticaService } from './categoria-estadistica.service';
import { EstadisticasActivosService } from './estadisticas-activos.service';
import { SedeFiltroService } from './sede-filtro.service';

@Module({
  controllers: [EstadisticasController],
  providers: [EstadisticasService, SedeFiltroService, EstadisticasActivosService, CategoriaEstadisticaService],
})
export class EstadisticasModule {}
