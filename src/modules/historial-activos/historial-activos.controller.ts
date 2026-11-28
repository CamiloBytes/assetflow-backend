import { InventarioAccesoService } from '../permisos/inventario-acceso.service';
import { CurrentUser, AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { Controller, Get, Param, ParseIntPipe, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { HistorialActivosService } from './historial-activos.service';
import { HistorialMovimientosQueryDto } from './dto/historial-movimientos.query.dto';

@ApiTags('Historial de activos')
@Controller({ path: 'historial-activos', version: '1' })
export class HistorialActivosController {
  constructor(private readonly historialService: HistorialActivosService, private readonly acceso: InventarioAccesoService) {}

  @Get('activo/:idActivo')
  @ApiOperation({
    summary: 'Bitácora de movimientos de un activo',
    description:
      'Sin query devuelve el historial completo (array plano, como siempre). Acepta filtros por ' +
      'tipoMovimiento, codigoOperacion, accion y rango de fechas; con `limite` la respuesta pasa ' +
      'a { eventos, total, pagina, limite }.',
  })
  async findByActivo(@Param('idActivo', ParseIntPipe) idActivo: number, @Query() query: HistorialMovimientosQueryDto, @CurrentUser() user: AuthenticatedUser) {
    await this.acceso.exigir(user, idActivo);
    return this.historialService.findByActivo(idActivo, query, await this.acceso.filtro(user));
  }

  @Get('operacion/:codigoOperacion')
  @ApiOperation({
    summary: 'Reconstruye una operación completa por su código (ej. las dos caras de un CAMBIO)',
    description:
      'Devuelve todos los eventos que comparten codigoOperacion — aunque toquen activos distintos — ' +
      'junto con las asignaciones y actas involucradas.',
  })
  async findByOperacion(@Param('codigoOperacion') codigoOperacion: string, @CurrentUser() user: AuthenticatedUser) {
    return this.historialService.findByOperacion(codigoOperacion, await this.acceso.filtro(user));
  }
}
