import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { EstadoLicencia } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';

/**
 * Sincroniza el campo `estado` con `fechaVencimiento`. Las consultas de LicenciasCostosService
 * (estadisticas/proximas-vencer) ya derivan la vigencia directamente de la fecha y no dependen
 * de este cron para ser correctas; esto solo mantiene `estado` consultable/filtrable
 * (ej. `GET /licencias?estado=VENCIDA`) sin que quede desincronizado indefinidamente.
 */
@Injectable()
export class LicenciasVencimientosTask {
  private readonly logger = new Logger(LicenciasVencimientosTask.name);

  constructor(private readonly prisma: PrismaService) {}

  @Cron(CronExpression.EVERY_DAY_AT_1AM)
  async marcarVencidas() {
    const { count } = await this.prisma.licencia.updateMany({
      where: {
        estado: { in: [EstadoLicencia.ACTIVA, EstadoLicencia.SUSPENDIDA] },
        fechaVencimiento: { lt: new Date() },
      },
      data: { estado: EstadoLicencia.VENCIDA },
    });

    if (count > 0) {
      this.logger.log(`${count} licencia(s) marcada(s) como VENCIDA por vencimiento de fecha`);
    }
  }
}
