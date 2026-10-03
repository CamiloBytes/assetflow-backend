import { Controller, Get } from '@nestjs/common';
import { ApiExcludeEndpoint } from '@nestjs/swagger';
import { Public } from '../../common/decorators/public.decorator';

/**
 * Sonda de vida para el orquestador (Docker healthcheck, balanceador, monitor).
 *
 * Queda en `/api/v1/health` por el prefijo global `api` y el versionado por URL, no en
 * `/api/health`.
 *
 * Es `@Public()` a propósito: si exigiera cookie o token, el healthcheck tendría que autenticarse
 * y fallaría por un problema de credenciales en lugar de reportar que el proceso está vivo. No
 * expone ningún dato de negocio: solo si el proceso responde.
 */
@Controller('health')
export class HealthController {
  @Public()
  @Get()
  @ApiExcludeEndpoint()
  consultar(): { status: 'ok'; timestamp: string } {
    return { status: 'ok', timestamp: new Date().toISOString() };
  }
}