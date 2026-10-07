import { Module } from '@nestjs/common';
import { PrismaModule } from '../../prisma/prisma.module';
import { SedesController } from './sedes.controller';
import { SedesService } from './sedes.service';

/**
 * Catálogo de sedes + verificación de inventario físico por sede.
 *
 * Es un módulo NUEVO y no una extensión de Activos/Asignaciones: el checklist de sede es un
 * recorrido físico del inventario de una sede, no un movimiento de un activo. Solo comparte el
 * código de operación (MOV-AAAA-NNNNNN) para poder enlazar una verificación con la operación que
 * la originó — igual que las actas.
 */
@Module({
  imports: [PrismaModule],
  controllers: [SedesController],
  providers: [SedesService],
  exports: [SedesService],
})
export class SedesModule {}