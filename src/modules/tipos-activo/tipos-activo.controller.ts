import { Body, Controller, Get, Param, ParseIntPipe, Post, Query } from '@nestjs/common';
import { Roles } from '../../common/decorators/roles.decorator';
import { Permiso } from '../../common/decorators/permiso.decorator';
import { RolNombre } from '../../common/enums/rol.enum';
import { TiposActivoService } from './tipos-activo.service';
import { CreateTipoActivoDto } from './dto/create-tipo-activo.dto';

// "Identificador padre" (tipo/referencia) que agrupa activos físicos por marca/modelo.
@Controller({ path: 'tipos-activo', version: '1' })
export class TiposActivoController {
  constructor(private readonly tiposActivoService: TiposActivoService) {}

  @Get()
  findAll(
    @Query('idCategoriaActivo') idCategoriaActivo?: string,
    @Query('marca') marca?: string,
    @Query('q') q?: string,
  ) {
    return this.tiposActivoService.findAll({
      idCategoriaActivo: idCategoriaActivo ? Number(idCategoriaActivo) : undefined,
      marca,
      q,
    });
  }

  @Get(':id')
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.tiposActivoService.findOne(id);
  }

  // Crear un nuevo identificador padre es una operación separada y explícita (nunca automática
  // al crear una diadema individual).
  @Roles(RolNombre.ADMIN_ACTIVOS_TI)
  @Permiso('TIPOS_ACTIVO_CREAR')
  @Post()
  create(@Body() dto: CreateTipoActivoDto) {
    return this.tiposActivoService.create(dto);
  }
}
