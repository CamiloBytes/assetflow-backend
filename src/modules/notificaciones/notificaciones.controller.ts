import { Controller, Get, Param, Patch, ParseIntPipe, Query } from '@nestjs/common';
import { ListarNotificacionesQueryDto } from './dto/listar-notificaciones.query.dto';
import { ApiTags, ApiOperation } from '@nestjs/swagger';
import { CurrentUser, AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { NotificacionesService } from './notificaciones.service';

@ApiTags('Notificaciones')
@Controller({ path: 'notificaciones', version: '1' })
export class NotificacionesController {
  constructor(private readonly notificacionesService: NotificacionesService) {}

  @Get()
  @ApiOperation({ summary: 'Listar mis notificaciones (más recientes primero, máx. 50)' })
  listarMias(@CurrentUser() user: AuthenticatedUser, @Query() q: ListarNotificacionesQueryDto) {
    return this.notificacionesService.listarMias(user.id, q.soloNoLeidas === 'true', q);
  }

  @Get('no-leidas/conteo')
  @ApiOperation({ summary: 'Contar mis notificaciones no leídas (para el badge)' })
  async contarNoLeidas(@CurrentUser() user: AuthenticatedUser) {
    return { total: await this.notificacionesService.contarNoLeidas(user.id) };
  }

  @Patch(':id/leida')
  @ApiOperation({ summary: 'Marcar una notificación mía como leída' })
  marcarLeida(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthenticatedUser) {
    return this.notificacionesService.marcarLeida(id, user.id);
  }

  @Patch('leidas')
  @ApiOperation({ summary: 'Marcar todas mis notificaciones como leídas' })
  async marcarTodasLeidas(@CurrentUser() user: AuthenticatedUser) {
    await this.notificacionesService.marcarTodasLeidas(user.id);
    return { success: true };
  }
}
