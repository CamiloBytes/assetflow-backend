import { Module } from '@nestjs/common';
import { LicenciasController } from './licencias.controller';
import { LicenciasService } from './licencias.service';
import { ConsumoLicenciasService } from './consumo-licencias.service';
import { LicenciasCostosService } from './licencias-costos.service';
import { LicenciasVencimientosTask } from './licencias-vencimientos.task';

@Module({
  controllers: [LicenciasController],
  providers: [LicenciasService, ConsumoLicenciasService, LicenciasCostosService, LicenciasVencimientosTask],
})
export class LicenciasModule {}
