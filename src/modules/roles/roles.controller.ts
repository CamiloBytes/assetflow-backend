import { Controller, Get } from '@nestjs/common';
import { Roles } from '../../common/decorators/roles.decorator';
import { RolNombre } from '../../common/enums/rol.enum';
import { RolesService } from './roles.service';

@Controller({ path: 'roles', version: '1' })
export class RolesController {
  constructor(private readonly rolesService: RolesService) {}

  @Roles(RolNombre.ADMIN_SISTEMA)
  @Get()
  findAll() {
    return this.rolesService.findAll();
  }
}
