import { Controller, Get } from '@nestjs/common';
import { LotesComprasService } from './lotes-compras.service';

@Controller({ path: 'lotes-compras', version: '1' })
export class LotesComprasController {
  constructor(private readonly lotesComprasService: LotesComprasService) {}

  @Get()
  findAll() {
    return this.lotesComprasService.findAll();
  }
}
