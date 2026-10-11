import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import { PaginacionQueryDto } from '../../common/pagination/paginacion.dto';
import { paginarOpcional } from '../../common/pagination/paginacion.util';
import { Roles } from '../../common/decorators/roles.decorator';
import { Permiso } from '../../common/decorators/permiso.decorator';
import { RolNombre } from '../../common/enums/rol.enum';
import { AreasService } from './areas.service';
import { CreateAreaDto } from './dto/create-area.dto';

@Controller({ path: 'areas', version: '1' })
export class AreasController {
  constructor(private readonly areasService: AreasService) {}

  @Get()
  async findAll(@Query() q: PaginacionQueryDto) {
    return paginarOpcional(await this.areasService.findAll(), q);
  }

  @Roles(RolNombre.ADMIN_SISTEMA)
  @Permiso('AREAS_CREAR')
  @Post()
  create(@Body() dto: CreateAreaDto) {
    return this.areasService.create(dto);
  }
}
