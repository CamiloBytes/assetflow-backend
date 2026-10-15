import { Body, Controller, Get, Param, ParseIntPipe, Patch, Post, Query } from '@nestjs/common';
import { PaginacionQueryDto } from '../../common/pagination/paginacion.dto';
import { paginarOpcional } from '../../common/pagination/paginacion.util';
import { Roles } from '../../common/decorators/roles.decorator';
import { Permiso } from '../../common/decorators/permiso.decorator';
import { RolNombre } from '../../common/enums/rol.enum';
import { CreateProveedorDto } from './dto/create-proveedor.dto';
import { UpdateProveedorDto } from './dto/update-proveedor.dto';
import { ProveedoresService } from './proveedores.service';

// No hay DELETE: un proveedor solo se desactiva.
@Controller({ path: 'proveedores', version: '1' })
export class ProveedoresController {
  constructor(private readonly proveedoresService: ProveedoresService) {}

  @Get()
  async findAll(@Query() q: PaginacionQueryDto) {
    return paginarOpcional(await this.proveedoresService.findAll(), q);
  }

  // Estática: debe ir antes de ':id'.
  @Roles(RolNombre.ADMIN_ACTIVOS_TI)
  @Permiso('PROVEEDORES_GESTIONAR')
  @Get('admin/todos')
  async findAllAdmin(@Query() q: PaginacionQueryDto) {
    return paginarOpcional(await this.proveedoresService.findAllAdmin(), q);
  }

  @Roles(RolNombre.ADMIN_ACTIVOS_TI)
  @Permiso('PROVEEDORES_GESTIONAR')
  @Get(':id')
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.proveedoresService.findOne(id);
  }

  @Roles(RolNombre.ADMIN_ACTIVOS_TI)
  @Permiso('PROVEEDORES_CREAR')
  @Post()
  create(@Body() dto: CreateProveedorDto) {
    return this.proveedoresService.create(dto);
  }

  @Roles(RolNombre.ADMIN_ACTIVOS_TI)
  @Permiso('PROVEEDORES_GESTIONAR')
  @Patch(':id')
  update(@Param('id', ParseIntPipe) id: number, @Body() dto: UpdateProveedorDto) {
    return this.proveedoresService.update(id, dto);
  }

  @Roles(RolNombre.ADMIN_ACTIVOS_TI)
  @Permiso('PROVEEDORES_GESTIONAR')
  @Patch(':id/desactivar')
  desactivar(@Param('id', ParseIntPipe) id: number) {
    return this.proveedoresService.cambiarEstado(id, false);
  }

  @Roles(RolNombre.ADMIN_ACTIVOS_TI)
  @Permiso('PROVEEDORES_GESTIONAR')
  @Patch(':id/activar')
  activar(@Param('id', ParseIntPipe) id: number) {
    return this.proveedoresService.cambiarEstado(id, true);
  }
}
