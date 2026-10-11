import { Controller, Get, Query } from '@nestjs/common';
import { PaginacionQueryDto } from '../../common/pagination/paginacion.dto';
import { paginarOpcional } from '../../common/pagination/paginacion.util';
import { Roles } from '../../common/decorators/roles.decorator';
import { RolNombre } from '../../common/enums/rol.enum';
import { RolesService } from './roles.service';

@Controller({ path: 'roles', version: '1' })
export class RolesController {
  constructor(private readonly rolesService: RolesService) {}

  @Roles(RolNombre.ADMIN_SISTEMA)
  @Get()
  async findAll(@Query() q: PaginacionQueryDto) {
    return paginarOpcional(await this.rolesService.findAll(), q);
  }
}
