import { Body, Controller, Get, Param, ParseEnumPipe, ParseIntPipe, Put } from '@nestjs/common';
import { Type } from 'class-transformer';
import { ArrayUnique, IsArray, IsDateString, IsEnum, IsInt, IsOptional, IsString, ValidateNested } from 'class-validator';
import { NivelAccesoSede } from '@prisma/client';
import { AuthenticatedUser, CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { RolNombre } from '../../common/enums/rol.enum';
import { PermisosService } from './permisos.service';
import { SedesAccesoService } from './sedes-acceso.service';

class ActualizarPermisosDto {
  @IsArray()
  @ArrayUnique()
  @IsString({ each: true })
  permisos!: string[];
}

class CoberturaSedeDto {
  @Type(() => Number)
  @IsInt()
  idSede!: number;

  @IsEnum(NivelAccesoSede)
  nivel!: NivelAccesoSede;

  @IsOptional()
  @IsDateString()
  fechaFin?: string | null;
}

class ActualizarSedesDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  idSedePrincipal!: number | null;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CoberturaSedeDto)
  coberturas!: CoberturaSedeDto[];
}

@Controller({ path: 'permisos', version: '1' })
export class PermisosController {
  constructor(
    private readonly permisosService: PermisosService,
    private readonly sedesAcceso: SedesAccesoService,
  ) {}

  /** Capacidades del rol de la sesión: el frontend las usa para mostrar u ocultar acciones. */
  @Get('mias')
  mias(@CurrentUser() user: AuthenticatedUser) {
    return { permisos: this.permisosService.delUsuario(user.rol, user.id) };
  }

  /** Solo consulta la identidad autenticada; no acepta IDs enviados por el cliente. */
  @Get('mias/sedes')
  misSedes(@CurrentUser() user: AuthenticatedUser) {
    return this.sedesAcceso.obtener(user.id);
  }

  @Roles(RolNombre.ADMIN_SISTEMA)
  @Get()
  configuracion() {
    return this.permisosService.obtenerConfiguracion();
  }

  @Roles(RolNombre.ADMIN_SISTEMA)
  @Put('roles/:nombre')
  actualizar(
    @Param('nombre', new ParseEnumPipe(RolNombre)) nombre: RolNombre,
    @Body() dto: ActualizarPermisosDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.permisosService.actualizarRol(nombre, dto.permisos, user.id);
  }

  /** Opciones del rol del usuario, marcadas según lo que ese usuario tiene hoy. */
  @Roles(RolNombre.ADMIN_SISTEMA)
  @Get('usuarios/:id')
  deUsuario(@Param('id', ParseIntPipe) id: number) {
    return this.permisosService.obtenerDeUsuario(id);
  }

  @Roles(RolNombre.ADMIN_SISTEMA)
  @Put('usuarios/:id')
  actualizarUsuario(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ActualizarPermisosDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.permisosService.actualizarUsuario(id, dto.permisos, user.id);
  }

  /** Sede principal y sedes de cobertura (Ver/Editar) de un técnico. */
  @Roles(RolNombre.ADMIN_SISTEMA)
  @Get('usuarios/:id/sedes')
  sedesDeUsuario(@Param('id', ParseIntPipe) id: number) {
    return this.sedesAcceso.obtener(id);
  }

  @Roles(RolNombre.ADMIN_SISTEMA)
  @Put('usuarios/:id/sedes')
  actualizarSedes(@Param('id', ParseIntPipe) id: number, @Body() dto: ActualizarSedesDto) {
    return this.sedesAcceso.guardar(id, { idSedePrincipal: dto.idSedePrincipal ?? null, coberturas: dto.coberturas });
  }
}
