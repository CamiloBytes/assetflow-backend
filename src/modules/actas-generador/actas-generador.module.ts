import { Module } from '@nestjs/common';
import { ActasGeneradorController } from './actas-generador.controller';
import { ActasGeneradorService } from './services/actas-generador.service';
import { ConsecutivoService } from './services/consecutivo.service';
import { TemplateService } from './services/template.service';
import { PdfService } from './services/pdf.service';
import { StorageService } from './services/storage.service';
import { FirmaService } from './services/firma.service';
import { ACTA_GENERATORS } from './interfaces/acta-generator.interface';
import { EntregaDiademaGenerator } from './generators/diadema/entrega-diadema.generator';
import { RetornoDiademaGenerator } from './generators/diadema/retorno-diadema.generator';

@Module({
  controllers: [ActasGeneradorController],
  providers: [
    ActasGeneradorService,
    ConsecutivoService,
    TemplateService,
    PdfService,
    StorageService,
    FirmaService,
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
  exports: [ActasGeneradorService],
})
export class ActasGeneradorModule {}
