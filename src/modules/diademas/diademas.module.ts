import { Module } from '@nestjs/common';
import { DiademasController } from './diademas.controller';
import { DiademasService } from './diademas.service';
import { CargaHistoricaDiademasService } from './carga-historica/carga-historica-diademas.service';
import { CargaHistoricaService } from './carga-historica/carga-historica.service';
import { ActivosModule } from '../activos/activos.module';
import { SolicitudesModule } from '../solicitudes/solicitudes.module';

@Module({
  // Reutiliza ActivosService/ExcelLoteActivosService para las rutas de creación
  // (ver diademas.service.ts) en vez de duplicar la lógica transaccional de alta.
  imports: [ActivosModule, SolicitudesModule],
  controllers: [DiademasController],
  providers: [DiademasService, CargaHistoricaDiademasService, CargaHistoricaService],
})
export class DiademasModule {}
