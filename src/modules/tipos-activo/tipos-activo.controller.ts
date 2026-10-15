import { Body, Controller, Get, Param, ParseIntPipe, Post, Query } from '@nestjs/common';
import { Roles } from '../../common/decorators/roles.decorator';
import { Permiso } from '../../common/decorators/permiso.decorator';
import { RolNombre } from '../../common/enums/rol.enum';
import { TiposActivoService } from './tipos-activo.service';
import { CreateTipoActivoDto } from './dto/create-tipo-activo.dto';
import { ListarTiposActivoQueryDto } from './dto/listar-tipos-activo.query.dto';
import { paginarOpcional } from '../../common/pagination/paginacion.util';

// "Identificador padre" (tipo/referencia) que agrupa activos físicos por marca/modelo.
@Controller({ path: 'tipos-activo', version: '1' })
export class TiposActivoController {
  constructor(private readonly tiposActivoService: TiposActivoService) {}

  @Get()
  async findAll(@Query() { idCategoriaActivo, marca, q, pagina, limite }: ListarTiposActivoQueryDto) {
    return paginarOpcional(await this.tiposActivoService.findAll({ idCategoriaActivo, marca, q }), { pagina, limite });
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
