import { Module } from '@nestjs/common';
import { DiademasController } from './diademas.controller';
import { DiademasService } from './diademas.service';

@Module({
  controllers: [DiademasController],
  providers: [DiademasService],
})
export class DiademasModule {}
