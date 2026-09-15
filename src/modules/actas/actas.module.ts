import { Module } from '@nestjs/common';
import { ActasController } from './actas.controller';
import { ActasService } from './actas.service';

@Module({
  controllers: [ActasController],
  providers: [ActasService],
})
export class ActasModule {}
