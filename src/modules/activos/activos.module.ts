import { Module } from '@nestjs/common';
import { ActivosController } from './activos.controller';
import { ActivosService } from './activos.service';
import { ExcelHistoricoActivosService } from './importers/excel-historico.service';

@Module({
  controllers: [ActivosController],
  providers: [ActivosService, ExcelHistoricoActivosService],
  exports: [ActivosService],
})
export class ActivosModule {}
