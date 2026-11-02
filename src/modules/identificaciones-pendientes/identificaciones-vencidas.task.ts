import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { IdentificacionesPendientesService } from './identificaciones-pendientes.service';

@Injectable()
export class IdentificacionesVencidasTask {
  private readonly logger = new Logger(IdentificacionesVencidasTask.name);
  private ejecutando = false;

  constructor(private readonly identificaciones: IdentificacionesPendientesService) {}

  /** Todos los días a las 8:00 am hora de Bogotá. */
  @Cron('0 8 * * *', { timeZone: 'America/Bogota' })
  async avisar(): Promise<void> {
    if (this.ejecutando) return;
    this.ejecutando = true;
    try {
      await this.identificaciones.avisarVencidas();
    } catch (error) {
      const mensaje = error instanceof Error ? error.stack ?? error.message : String(error);
      this.logger.error(`Falló el aviso de identificaciones vencidas: ${mensaje}`);
    } finally {
      this.ejecutando = false;
    }
  }
}
