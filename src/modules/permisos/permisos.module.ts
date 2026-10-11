import { Global, Module } from '@nestjs/common';
import { PermisosController } from './permisos.controller';
import { PermisosService } from './permisos.service';

// @Global para que RolesGuard (APP_GUARD) pueda inyectar PermisosService.
@Global()
@Module({
  controllers: [PermisosController],
  providers: [PermisosService],
  exports: [PermisosService],
})
export class PermisosModule {}
