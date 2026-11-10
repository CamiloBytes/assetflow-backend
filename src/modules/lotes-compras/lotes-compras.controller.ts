import { Controller, Get, Query } from '@nestjs/common';
import { ListarLotesQueryDto } from './dto/listar-lotes-query.dto';
import { LotesComprasService } from './lotes-compras.service';

@Controller({ path: 'lotes-compras', version: '1' })
export class LotesComprasController {
  constructor(private readonly lotesComprasService: LotesComprasService) {}

  @Get()
  findAll(@Query() q: ListarLotesQueryDto) {
    return this.lotesComprasService.findAll(q);
  }
}
