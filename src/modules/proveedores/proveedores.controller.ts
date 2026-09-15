import { Body, Controller, Get, Post } from '@nestjs/common';
import { Roles } from '../../common/decorators/roles.decorator';
import { RolNombre } from '../../common/enums/rol.enum';
import { CreateProveedorDto } from './dto/create-proveedor.dto';
import { ProveedoresService } from './proveedores.service';

@Controller({ path: 'proveedores', version: '1' })
export class ProveedoresController {
  constructor(private readonly proveedoresService: ProveedoresService) {}

  @Get()
  findAll() {
    return this.proveedoresService.findAll();
  }

  @Roles(RolNombre.ADMIN_ACTIVOS_TI)
  @Post()
  create(@Body() dto: CreateProveedorDto) {
    return this.proveedoresService.create(dto);
  }
}
