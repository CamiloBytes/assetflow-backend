import { Module } from '@nestjs/common';
import { EmpleadosController } from './empleados.controller';
import { EmpleadosService } from './empleados.service';
import { ClasificarObservacionService } from './integrations/clasificar-observacion.service';
import { SqlServerEmpleadosService } from './integrations/sql-server-empleados.service';
import { EmpleadosSincronizacionTask } from './integrations/empleados-sincronizacion.task';
import { RevisarDescuentosService } from './integrations/revisar-descuentos.service';

@Module({
  controllers: [EmpleadosController],
  providers: [
    EmpleadosService,
    SqlServerEmpleadosService,
    EmpleadosSincronizacionTask,
    ClasificarObservacionService,
    RevisarDescuentosService,
  ],
  exports: [EmpleadosService, SqlServerEmpleadosService, RevisarDescuentosService],
})
export class EmpleadosModule {}
