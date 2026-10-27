import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { RevisarDescuentosService } from './revisar-descuentos.service';
import { SqlServerEmpleadosService } from './sql-server-empleados.service';

@Injectable()
export class EmpleadosSincronizacionTask {
  private readonly logger = new Logger(EmpleadosSincronizacionTask.name);
  private ejecutando = false;

  constructor(
    private readonly empleados: SqlServerEmpleadosService,
    private readonly revisarDescuentos: RevisarDescuentosService,
  ) {}

  @Cron('59 23 * * *', { timeZone: 'America/Bogota' })
  async sincronizarCadaNoche(): Promise<void> {
    if (this.ejecutando) {
      this.logger.warn('La sincronización nocturna anterior todavía está en ejecución; se omite esta ejecución.');
      return;
    }

    this.ejecutando = true;
    try {
      const resumen = await this.empleados.sincronizarDesdeSqlServer();
      await this.revisarDescuentos.analizarCasosDescuento();
      this.logger.log(
        `Sincronización nocturna completada: ${resumen.nuevos} nuevos, ${resumen.actualizados} actualizados, ${resumen.retirados} retiros.`,
      );
    } catch (error) {
      const mensaje = error instanceof Error ? error.stack ?? error.message : String(error);
      this.logger.error(`Falló la sincronización nocturna de empleados: ${mensaje}`);
    } finally {
      this.ejecutando = false;
    }
  }
}
