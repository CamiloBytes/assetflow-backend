import { Module } from '@nestjs/common';
import { ActivosController } from './activos.controller';
import { ActivosService } from './activos.service';
import { ExcelHistoricoActivosService } from './importers/excel-historico.service';
import { ExcelLoteActivosService } from './importers/excel-lote.service';

@Module({
  controllers: [ActivosController],
  providers: [ActivosService, ExcelHistoricoActivosService, ExcelLoteActivosService],
  // Los tres se reutilizan desde DiademasModule para las nuevas rutas de creación (ver
  // diademas.controller.ts): Diademas usa la misma lógica de alta, solo con
  // idCategoriaActivo fijado a CATEGORIA_DIADEMA_ID.
  exports: [ActivosService, ExcelHistoricoActivosService, ExcelLoteActivosService],
})
export class ActivosModule {}
