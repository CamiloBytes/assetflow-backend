import { Module } from '@nestjs/common';
import { EmpleadosController } from './empleados.controller';
import { EmpleadosService } from './empleados.service';
import { ExcelEmpleadosService } from './integrations/excel-empleados.service';

@Module({
  controllers: [EmpleadosController],
  providers: [EmpleadosService, ExcelEmpleadosService],
  exports: [ExcelEmpleadosService],
})
export class EmpleadosModule {}
