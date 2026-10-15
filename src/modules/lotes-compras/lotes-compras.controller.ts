import { Controller, Get, Query } from '@nestjs/common';
import { PaginacionQueryDto } from '../../common/pagination/paginacion.dto';
import { LotesComprasService } from './lotes-compras.service';

@Controller({ path: 'lotes-compras', version: '1' })
export class LotesComprasController {
  constructor(private readonly lotesComprasService: LotesComprasService) {}

  @Get()
  findAll(@Query() q: PaginacionQueryDto) {
    return this.lotesComprasService.findAll(q);
  }
}
