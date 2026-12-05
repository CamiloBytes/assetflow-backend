import { Body, Controller, Get, Param, ParseIntPipe, Patch, Post, Query, Res, StreamableFile } from '@nestjs/common';
import type { Response } from 'express';
import { CurrentUser, AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { Permiso } from '../../common/decorators/permiso.decorator';
import { RolNombre } from '../../common/enums/rol.enum';
import { TrasladosService } from './traslados.service';
import { AutorizarSalidaDto, CambiarFechaActaTrasladoDto, CrearTrasladoDto, ListarTrasladosDto, MotivoTrasladoDto } from './dto/traslados.dto';
import { ActaTrasladoService, EtapaActa } from './actas/acta-traslado.service';
@Controller({ path: 'traslados', version: '1' })
export class TrasladosController {
  constructor(private readonly service: TrasladosService, private readonly actas: ActaTrasladoService) {}
  @Get() listar(@Query() query: ListarTrasladosDto, @CurrentUser() user: AuthenticatedUser) { return this.service.listar(query, user); }
  @Get(':id') obtener(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthenticatedUser) { return this.service.obtener(id, user); }
  @Post() @Roles(RolNombre.TECNICO, RolNombre.TECNICO_II) @Permiso('TRASLADOS_CREAR')
  crear(@Body() dto: CrearTrasladoDto, @CurrentUser() user: AuthenticatedUser) { return this.service.crear(dto, user); }
  // Salida en dos niveles. Nivel 1: TECNICO_II de la sede origen (captura vigilante/propiedad del FA-F-22).
  @Patch(':id/aprobar-nivel-1') @Roles(RolNombre.TECNICO_II) @Permiso('TRASLADOS_VERIFICAR')
  nivel1(@Param('id', ParseIntPipe) id: number, @Body() dto: AutorizarSalidaDto, @CurrentUser() user: AuthenticatedUser) { return this.service.resolver(id, 'nivel1', user, undefined, dto); }
  // Aprobación final de la salida: solo ADMIN_ACTIVOS_TI, sin body (usa los datos del nivel 1).
  @Patch(':id/autorizar-salida') @Roles(RolNombre.ADMIN_ACTIVOS_TI) @Permiso('TRASLADOS_VERIFICAR')
  salida(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthenticatedUser) { return this.service.resolver(id, 'salida', user); }
  @Patch(':id/confirmar-recepcion') @Roles(RolNombre.TECNICO_II, RolNombre.ADMIN_ACTIVOS_TI) @Permiso('TRASLADOS_VERIFICAR')
  recepcion(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthenticatedUser) { return this.service.resolver(id, 'recepcion', user); }
  @Patch(':id/rechazar') @Roles(RolNombre.TECNICO_II, RolNombre.ADMIN_ACTIVOS_TI) @Permiso('TRASLADOS_VERIFICAR')
  rechazar(@Param('id', ParseIntPipe) id: number, @Body() dto: MotivoTrasladoDto, @CurrentUser() user: AuthenticatedUser) { return this.service.resolver(id, 'rechazar', user, dto.motivo); }
  @Patch(':id/cancelar') @Roles(RolNombre.TECNICO, RolNombre.TECNICO_II, RolNombre.ADMIN_ACTIVOS_TI) @Permiso('TRASLADOS_CANCELAR')
  cancelar(@Param('id', ParseIntPipe) id: number, @Body() dto: MotivoTrasladoDto, @CurrentUser() user: AuthenticatedUser) { return this.service.resolver(id, 'cancelar', user, dto.motivo); }

  // Formato FA-F-22: PDF generado al descargar (no se guarda en disco). Lectura del traslado + ACTAS_GENERAR.
  @Patch(':id/actas/fecha') @Roles(RolNombre.ADMIN_ACTIVOS_TI) @Permiso('TRASLADOS_VERIFICAR')
  cambiarFechaActa(@Param('id', ParseIntPipe) id: number, @Body() dto: CambiarFechaActaTrasladoDto, @CurrentUser() user: AuthenticatedUser) {
    return this.service.cambiarFechaActa(id, dto, user);
  }
  @Get(':id/actas/salida/archivo') @Permiso('ACTAS_GENERAR')
  actaSalida(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthenticatedUser, @Res({ passthrough: true }) res: Response) { return this.descargar(id, 'SALIDA', user, res); }
  @Get(':id/actas/entrada/archivo') @Permiso('ACTAS_GENERAR')
  actaEntrada(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthenticatedUser, @Res({ passthrough: true }) res: Response) { return this.descargar(id, 'ENTRADA', user, res); }
  private async descargar(id: number, etapa: EtapaActa, user: AuthenticatedUser, res: Response) {
    const { buffer, nombreArchivo } = await this.actas.generar(id, etapa, user);
    res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="${nombreArchivo}"`, 'Content-Length': String(buffer.length), 'Cache-Control': 'no-store' });
    return new StreamableFile(buffer);
  }
}
