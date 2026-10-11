import { Controller, Get, Query } from '@nestjs/common';
import { PaginacionQueryDto } from '../../common/pagination/paginacion.dto';
import { paginarOpcional } from '../../common/pagination/paginacion.util';
import { ApiTags, ApiOperation } from '@nestjs/swagger';
import { EstadosService } from './estados.service';

@ApiTags('Estados')
@Controller({ path: 'estados', version: '1' })
export class EstadosController {
  constructor(private readonly estadosService: EstadosService) {}

  @Get()
  @ApiOperation({ summary: 'Listar catálogo de estados de activo' })
  async findAll(@Query() q: PaginacionQueryDto) {
    return paginarOpcional(await this.estadosService.findAll(), q);
  }
}
