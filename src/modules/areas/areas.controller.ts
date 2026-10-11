import { Body, Controller, Get, Post } from '@nestjs/common';
import { Roles } from '../../common/decorators/roles.decorator';
import { Permiso } from '../../common/decorators/permiso.decorator';
import { RolNombre } from '../../common/enums/rol.enum';
import { AreasService } from './areas.service';
import { CreateAreaDto } from './dto/create-area.dto';

@Controller({ path: 'areas', version: '1' })
export class AreasController {
  constructor(private readonly areasService: AreasService) {}

  @Get()
  findAll() {
    return this.areasService.findAll();
  }

  @Roles(RolNombre.ADMIN_SISTEMA)
  @Permiso('AREAS_CREAR')
  @Post()
  create(@Body() dto: CreateAreaDto) {
    return this.areasService.create(dto);
  }
}
