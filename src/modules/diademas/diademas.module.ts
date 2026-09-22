import { Module } from '@nestjs/common';
import { DiademasController } from './diademas.controller';
import { DiademasService } from './diademas.service';
import { ActivosModule } from '../activos/activos.module';

@Module({
  // Reutiliza ActivosService/ExcelHistoricoActivosService para las rutas de creación
  // (ver diademas.service.ts) en vez de duplicar la lógica transaccional de alta.
  imports: [ActivosModule],
  controllers: [DiademasController],
  providers: [DiademasService],
})
export class DiademasModule {}
