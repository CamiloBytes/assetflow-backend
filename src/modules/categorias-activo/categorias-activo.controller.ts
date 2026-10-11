import { Body, Controller, Get, Post } from '@nestjs/common';
import { Roles } from '../../common/decorators/roles.decorator';
import { Permiso } from '../../common/decorators/permiso.decorator';
import { RolNombre } from '../../common/enums/rol.enum';
import { CategoriasActivoService } from './categorias-activo.service';
import { CreateCategoriaDto } from './dto/create-categoria.dto';

@Controller({ path: 'categorias-activo', version: '1' })
export class CategoriasActivoController {
  constructor(private readonly service: CategoriasActivoService) {}

  @Get()
  findAll() {
    return this.service.findAll();
  }

  @Roles(RolNombre.ADMIN_SISTEMA, RolNombre.ADMIN_ACTIVOS_TI)
  @Permiso('CATEGORIAS_ACTIVO_CREAR')
  @Post()
  create(@Body() dto: CreateCategoriaDto) {
    return this.service.create(dto);
  }
}
