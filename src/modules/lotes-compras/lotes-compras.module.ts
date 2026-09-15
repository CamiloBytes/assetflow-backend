import { Module } from '@nestjs/common';
import { LotesComprasController } from './lotes-compras.controller';
import { LotesComprasService } from './lotes-compras.service';

@Module({
  controllers: [LotesComprasController],
  providers: [LotesComprasService],
})
export class LotesComprasModule {}
