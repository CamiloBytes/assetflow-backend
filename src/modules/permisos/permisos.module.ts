import { InventarioAccesoService } from './inventario-acceso.service';
import { Global, Module } from '@nestjs/common';
import { PermisosController } from './permisos.controller';
import { PermisosService } from './permisos.service';
import { SedesAccesoService } from './sedes-acceso.service';

// Global: RolesGuard (APP_GUARD) inyecta PermisosService.
@Global()
@Module({
  controllers: [PermisosController],
  providers: [PermisosService, SedesAccesoService, InventarioAccesoService],
  exports: [PermisosService, SedesAccesoService, InventarioAccesoService],
})
export class PermisosModule {}
