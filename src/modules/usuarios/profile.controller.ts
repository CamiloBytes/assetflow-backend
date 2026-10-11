import { Body, Controller, Delete, Get, Patch, Put, Res, StreamableFile } from '@nestjs/common';
import type { Response } from 'express';
import { AuthenticatedUser, CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { Permiso } from '../../common/decorators/permiso.decorator';
import { RolNombre } from '../../common/enums/rol.enum';
import { GuardarFirmaDto } from './dto/guardar-firma.dto';
import { UpdateProfileDto } from './dto/update-profile.dto';
import { UsuariosService } from './usuarios.service';

/** Perfil del usuario autenticado. Siempre opera sobre el usuario del JWT, nunca sobre un id enviado. */
@Controller({ path: 'profile', version: '1' })
export class ProfileController {
  constructor(private readonly usuariosService: UsuariosService) {}

  @Get()
  obtener(@CurrentUser() user: AuthenticatedUser) {
    return this.usuariosService.obtenerPerfil(user.id);
  }

  @Patch()
  actualizar(@CurrentUser() user: AuthenticatedUser, @Body() dto: UpdateProfileDto) {
    return this.usuariosService.actualizarPerfil(user.id, dto);
  }

  // La firma solo aplica a quienes pueden generar actas: se estampa sola en las que ellos generen.
  @Roles(RolNombre.ADMIN_SISTEMA, RolNombre.ADMIN_ACTIVOS_TI, RolNombre.TECNICO, RolNombre.TECNICO_II)
  @Permiso('PERFIL_FIRMA')
  @Put('firma')
  guardarFirma(@CurrentUser() user: AuthenticatedUser, @Body() dto: GuardarFirmaDto) {
    return this.usuariosService.guardarFirma(user.id, dto.firma);
  }

  @Roles(RolNombre.ADMIN_SISTEMA, RolNombre.ADMIN_ACTIVOS_TI, RolNombre.TECNICO, RolNombre.TECNICO_II)
  @Permiso('PERFIL_FIRMA')
  @Get('firma')
  async obtenerFirma(@CurrentUser() user: AuthenticatedUser, @Res({ passthrough: true }) res: Response) {
    const { buffer, mimeType } = await this.usuariosService.obtenerFirma(user.id);
    res.set({ 'Content-Type': mimeType, 'Cache-Control': 'private, no-store' });
    return new StreamableFile(buffer);
  }

  @Roles(RolNombre.ADMIN_SISTEMA, RolNombre.ADMIN_ACTIVOS_TI, RolNombre.TECNICO, RolNombre.TECNICO_II)
  @Permiso('PERFIL_FIRMA')
  @Delete('firma')
  eliminarFirma(@CurrentUser() user: AuthenticatedUser) {
    return this.usuariosService.eliminarFirma(user.id);
  }
}
