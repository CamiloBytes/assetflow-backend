import { Global, Module } from '@nestjs/common';
import { ConsecutivoOperacionService } from './services/consecutivo-operacion.service';

/**
 * Servicios transversales de dominio que varios módulos necesitan y que no pertenecen a ninguno
 * en particular. Se declara @Global para no arrastrar el módulo a cada consumidor
 * (asignaciones, diademas, actas-generador, checklist-sedes).
 */
@Global()
@Module({
  providers: [ConsecutivoOperacionService],
  exports: [ConsecutivoOperacionService],
})
export class CommonDomainModule {}