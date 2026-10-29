import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { ReporteBajasSemanalService } from './reporte-bajas-semanal.service';

@Injectable()
export class ReporteBajasSemanalTask {
  private readonly logger = new Logger(ReporteBajasSemanalTask.name);
  private ejecutando = false;

  constructor(private readonly reporte: ReporteBajasSemanalService) {}

  /** Viernes 5:00 pm hora de Bogotá: cubre la semana laboral (lunes a viernes). */
  @Cron('0 17 * * 5', { timeZone: 'America/Bogota' })
  async enviarCadaViernes(): Promise<void> {
    if (this.ejecutando) return;
    this.ejecutando = true;
    try {
      await this.reporte.enviarReporteSemanal();
    } catch (error) {
      const mensaje = error instanceof Error ? error.stack ?? error.message : String(error);
      this.logger.error(`Falló el reporte semanal de bajas: ${mensaje}`);
    } finally {
      this.ejecutando = false;
    }
  }
}
