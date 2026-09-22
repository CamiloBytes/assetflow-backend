import { Module } from '@nestjs/common';
import { EmpleadosController } from './empleados.controller';
import { EmpleadosService } from './empleados.service';
import { ClasificarObservacionService } from './integrations/clasificar-observacion.service';
import { ExcelEmpleadosService } from './integrations/excel-empleados.service';
import { RevisarDescuentosService } from './integrations/revisar-descuentos.service';

@Module({
  controllers: [EmpleadosController],
  providers: [EmpleadosService, ExcelEmpleadosService, ClasificarObservacionService, RevisarDescuentosService],
  exports: [EmpleadosService, ExcelEmpleadosService, RevisarDescuentosService],
})
export class EmpleadosModule {}
