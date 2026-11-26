import { Global, Module } from '@nestjs/common';
import { PermisosController } from './permisos.controller';
import { PermisosService } from './permisos.service';
import { SedesAccesoService } from './sedes-acceso.service';

// Global: RolesGuard (APP_GUARD) inyecta PermisosService.
@Global()
@Module({
  controllers: [PermisosController],
  providers: [PermisosService, SedesAccesoService],
  exports: [PermisosService, SedesAccesoService],
})
export class PermisosModule {}
