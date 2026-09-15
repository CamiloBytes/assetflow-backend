import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PrismaService.name);

  constructor() {
    super({
      log: [
        { emit: 'event', level: 'warn' },
        { emit: 'event', level: 'error' },
      ],
    });
  }

  async onModuleInit() {
    await this.$connect();
    this.logger.log('Conexión a base de datos establecida');
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }

  /**
   * Helper para transacciones que afectan trazabilidad (ej: asignación + acta + historial)
   * úsalo en los services cuando una operación deba escribir en varias tablas de forma atómica.
   */
  async executeTransaction<T>(fn: (tx: Parameters<PrismaClient['$transaction']>[0]) => Promise<T>) {
    return this.$transaction(fn as any);
  }
}
