import { Module } from '@nestjs/common';
import { ActasGeneradorModule } from '../actas-generador/actas-generador.module';
import { NotificacionesModule } from '../notificaciones/notificaciones.module';
import { TrasladosService } from './traslados.service';
import { TrasladosController } from './traslados.controller';
import { ActaTrasladoService } from './actas/acta-traslado.service';
import { FirmasFijasService } from './actas/firmas-fijas.service';
@Module({ imports: [NotificacionesModule, ActasGeneradorModule], controllers: [TrasladosController], providers: [TrasladosService, ActaTrasladoService, FirmasFijasService] })
export class TrasladosModule {}
