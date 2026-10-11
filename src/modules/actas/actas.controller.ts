import { Controller, Get, Query } from '@nestjs/common';
import { ActasService } from './actas.service';
import { ListarActasPeriodoQueryDto } from './dto/listar-actas-periodo.query.dto';

@Controller({ path: 'actas', version: '1' })
export class ActasController {
  constructor(private readonly actasService: ActasService) {}

  @Get()
  findAll(@Query() q: ListarActasPeriodoQueryDto) {
    return this.actasService.findAll(q.desde ? new Date(q.desde) : undefined, q.hasta ? new Date(q.hasta) : undefined, q);
  }
}
