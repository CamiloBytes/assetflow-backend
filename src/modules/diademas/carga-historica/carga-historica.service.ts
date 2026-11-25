import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { CargaHistorica, EstadoCargaHistorica } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { saneaMensajeErrorInterno } from '../../../common/utils/sanea-mensaje-error.util';
import { CargaHistoricaDiademasService } from './carga-historica-diademas.service';

export interface EstadoCargaHistoricaDto {
  id: number;
  numeroLote: number;
  nombreArchivo: string | null;
  estado: EstadoCargaHistorica;
  mensajeError: string | null;
  resumen: unknown;
  rutasReporte: unknown;
  fechaInicio: Date;
  fechaFin: Date | null;
}

/**
 * Orquesta la carga histórica como operación ASÍNCRONA con estado persistido, igual que
 * ActasGeneradorService: el endpoint responde de inmediato con el registro en EN_ESPERA y el
 * trabajo pesado corre en segundo plano; el frontend hace polling a GET /dispositivos/carga-historica/:id
 * hasta que el estado pasa a CARGADO o ERROR (barra de progreso de 4 fases: subida, EN_ESPERA,
 * EN_PROCESO, CARGADO|ERROR).
 *
 * El estado se persiste en BD (no en memoria) para que sobreviva a un reinicio del proceso y para
 * que quede la auditoría de quién cargó qué archivo y con qué resultado.
 */
@Injectable()
export class CargaHistoricaService {
  private readonly logger = new Logger(CargaHistoricaService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly cargaService: CargaHistoricaDiademasService,
  ) {}

  /**
   * Crea el registro EN_ESPERA y dispara el procesamiento en segundo plano. Devuelve de inmediato
   * el estado inicial para que el frontend empiece a hacer polling.
   */
  async iniciar(archivo: { nombre: string; buffer: Buffer }, numeroLote: number, usuarioId: number): Promise<EstadoCargaHistoricaDto> {
    const registro = await this.prisma.cargaHistorica.create({
      data: {
        numeroLote,
        nombreArchivo: archivo.nombre,
        estado: EstadoCargaHistorica.EN_ESPERA,
        idUsuario: usuarioId,
        fechaInicio: new Date(),
      },
    });

    this.procesarEnSegundoPlano(registro.id, archivo, numeroLote, usuarioId).catch((err) => {
      this.logger.error(`Fallo no controlado en la carga histórica id=${registro.id}: ${(err as Error).message}`);
    });

    return this.mapear(registro);
  }

  async obtenerEstado(id: number): Promise<EstadoCargaHistoricaDto> {
    const registro = await this.prisma.cargaHistorica.findUnique({ where: { id } });
    if (!registro) throw new NotFoundException('Carga histórica no encontrada');
    return this.mapear(registro);
  }

  private async procesarEnSegundoPlano(
    id: number,
    archivo: { nombre: string; buffer: Buffer },
    numeroLote: number,
    usuarioId: number,
  ): Promise<void> {
    await this.prisma.cargaHistorica.update({
      where: { id },
      data: { estado: EstadoCargaHistorica.EN_PROCESO },
    });

    try {
      const { resumen, rutasReporte } = await this.cargaService.importarDesdeBuffers([archivo], numeroLote, usuarioId);
      await this.prisma.cargaHistorica.update({
        where: { id },
        data: {
          estado: EstadoCargaHistorica.CARGADO,
          resumen: resumen as unknown as object,
          rutasReporte: rutasReporte as unknown as object,
          fechaFin: new Date(),
        },
      });
    } catch (err) {
      this.logger.error(`Carga histórica id=${id} falló: ${(err as Error).message}`);
      await this.prisma.cargaHistorica.update({
        where: { id },
        data: {
          estado: EstadoCargaHistorica.ERROR,
          mensajeError: saneaMensajeErrorInterno((err as Error).message),
          fechaFin: new Date(),
        },
      });
    }
  }

  private mapear(registro: CargaHistorica): EstadoCargaHistoricaDto {
    return {
      id: registro.id,
      numeroLote: registro.numeroLote,
      nombreArchivo: registro.nombreArchivo,
      estado: registro.estado,
      mensajeError: registro.mensajeError,
      resumen: registro.resumen,
      rutasReporte: registro.rutasReporte,
      fechaInicio: registro.fechaInicio,
      fechaFin: registro.fechaFin,
    };
  }
}
