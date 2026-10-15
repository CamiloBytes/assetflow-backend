import { Body, Controller, Get, Param, ParseIntPipe, Patch, Post, Query } from '@nestjs/common';
import { paginarOpcional } from '../../common/pagination/paginacion.util';
import { PaginacionQueryDto } from '../../common/pagination/paginacion.dto';
import { Roles } from '../../common/decorators/roles.decorator';
import { RolNombre } from '../../common/enums/rol.enum';
import { CreateUsuarioDto } from './dto/create-usuario.dto';
import { UpdateUsuarioDto } from './dto/update-usuario.dto';
import { UsuariosService } from './usuarios.service';

@Controller({ path: 'usuarios', version: '1' })
@Roles(RolNombre.ADMIN_SISTEMA)
export class UsuariosController {
  constructor(private readonly usuariosService: UsuariosService) {}

  @Get()
  findAll(@Query() q: PaginacionQueryDto) {
    return this.usuariosService.findAll(q);
  }

  @Get('formadores')
  @Roles(RolNombre.ADMIN_SISTEMA, RolNombre.ADMIN_ACTIVOS_TI, RolNombre.TECNICO, RolNombre.TECNICO_II)
  async findFormadores(@Query() q: PaginacionQueryDto) {
    return paginarOpcional(await this.usuariosService.findFormadores(), q);
  }

  @Post()
  create(@Body() dto: CreateUsuarioDto) {
    return this.usuariosService.create(dto);
  }

  @Patch(':id/desactivar')
  desactivar(@Param('id', ParseIntPipe) id: number) {
    return this.usuariosService.desactivar(id);
  }

  @Patch(':id/activar')
  activar(@Param('id', ParseIntPipe) id: number) {
    return this.usuariosService.activar(id);
  }

  @Patch(':id')
  actualizar(@Param('id', ParseIntPipe) id: number, @Body() dto: UpdateUsuarioDto) {
    return this.usuariosService.actualizar(id, dto);
  }
}
