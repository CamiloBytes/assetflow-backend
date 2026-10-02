import { Module } from '@nestjs/common';
import { ActasGeneradorController } from './actas-generador.controller';
import { ActasGeneradorService } from './services/actas-generador.service';
import { ConsecutivoService } from './services/consecutivo.service';
import { PdfBuilderService } from './pdf/pdf-builder.service';
import { StorageService } from './services/storage.service';
import { FirmaService } from './services/firma.service';
import { ActaCargaTemporalService } from './services/acta-carga-temporal.service';
import { ACTA_GENERATORS } from './interfaces/acta-generator.interface';
import { EntregaDiademaGenerator } from './generators/diadema/entrega-diadema.generator';
import { RetornoDiademaGenerator } from './generators/diadema/retorno-diadema.generator';

@Module({
  controllers: [ActasGeneradorController],
  providers: [
    ActasGeneradorService,
    ConsecutivoService,
    PdfBuilderService,
    StorageService,
    FirmaService,
    ActaCargaTemporalService,
    EntregaDiademaGenerator,
    RetornoDiademaGenerator,
    {
      // Registro de generadores disponibles. Para agregar PC/Pantalla más adelante: crear sus
      // generadores, agregarlos como provider arriba y sumarlos a este arreglo — nada más.
      provide: ACTA_GENERATORS,
      useFactory: (entregaDiadema: EntregaDiademaGenerator, retornoDiadema: RetornoDiademaGenerator) => [
        entregaDiadema,
        retornoDiadema,
      ],
      inject: [EntregaDiademaGenerator, RetornoDiademaGenerator],
    },
  ],
  exports: [ActasGeneradorService, ActaCargaTemporalService, FirmaService, StorageService],
})
export class ActasGeneradorModule {}
