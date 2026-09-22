import { Controller, Get } from '@nestjs/common';
import { ApiTags, ApiOperation } from '@nestjs/swagger';
import { EstadosService } from './estados.service';

@ApiTags('Estados')
@Controller({ path: 'estados', version: '1' })
export class EstadosController {
  constructor(private readonly estadosService: EstadosService) {}

  @Get()
  @ApiOperation({ summary: 'Listar catálogo de estados de activo' })
  findAll() {
    return this.estadosService.findAll();
  }
}
