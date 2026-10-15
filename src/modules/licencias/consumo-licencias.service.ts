import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { EstadoLicencia } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateConsumoLicenciaDto } from './dto/create-consumo-licencia.dto';
import { UpdateConsumoLicenciaDto } from './dto/update-consumo-licencia.dto';
import { ListarConsumosQueryDto } from './dto/listar-consumos-query.dto';

/**
 * Consumo/uso de licencias (asignación digital a un empleado). Deliberadamente NO usa
 * el módulo de actas ni el flujo de asignaciones de activos físicos: el spec de negocio
 * pide que el consumo de licencias no se trate como una entrega física.
 */
@Injectable()
export class ConsumoLicenciasService {
  private readonly logger = new Logger(ConsumoLicenciasService.name);

  constructor(private readonly prisma: PrismaService) {}

  async listar(licenciaId: number, query: ListarConsumosQueryDto) {
    const licencia = await this.prisma.licencia.findUnique({ where: { id: licenciaId } });
    if (!licencia) throw new NotFoundException('Licencia no encontrada');

    const page = query.page ?? 1;
    const limit = Math.min(query.limit ?? 10, 100);

    const where = {
      idLicencia: licenciaId,
      ...(query.activo !== undefined ? { activo: query.activo } : {}),
    };

    const [items, total] = await Promise.all([
      this.prisma.consumoLicencia.findMany({
        where,
        include: { empleado: true },
        orderBy: { fechaAsignacion: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.consumoLicencia.count({ where }),
    ]);

    return {
      items: items.map((c) => ({
        id: c.id,
        empleado: { id: c.empleado.id, nombre: c.empleado.nombre, identificacion: c.empleado.identificacion },
        activo: c.activo,
        fechaAsignacion: c.fechaAsignacion,
        fechaLiberacion: c.fechaLiberacion,
        observaciones: c.observaciones,
      })),
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  }

  /**
   * Registra el consumo dentro de una única transacción: la validación de disponibilidad
   * (lectura + escritura condicional) ocurre en la misma unidad atómica que el incremento
   * del contador, cerrando la race condition que existía cuando ambos pasos estaban separados.
   * El `updateMany` condicional (`cantidadUtilizada: { lt: cantidadAdquirida }`) es el equivalente
   * de un `SELECT ... FOR UPDATE`: si dos requests concurrentes compiten por el último cupo,
   * solo uno de los `updateMany` afecta una fila: el otro ve `count: 0` y falla con 400.
   * El CHECK `licencias_cantidad_valida` (migración 20260922173751) es la última línea de defensa
   * si algún otro camino llegara a saltarse esta validación.
   */
  async registrarConsumo(licenciaId: number, dto: CreateConsumoLicenciaDto, usuarioId: number) {
    const empleado = await this.prisma.empleado.findUnique({ where: { id: dto.idEmpleado } });
    if (!empleado) throw new NotFoundException('Empleado no encontrado');

    const consumo = await this.prisma.$transaction(async (tx) => {
      const licencia = await tx.licencia.findUnique({ where: { id: licenciaId } });
      if (!licencia) throw new NotFoundException('Licencia no encontrada');
      if (licencia.estado !== EstadoLicencia.ACTIVA) {
        throw new BadRequestException('La licencia no está activa');
      }

      const existente = await tx.consumoLicencia.findFirst({
        where: { idLicencia: licenciaId, idEmpleado: dto.idEmpleado },
      });
      if (existente?.activo) {
        throw new BadRequestException('Este empleado ya tiene una licencia activa de este producto');
      }

      // Cierre atómico real: solo incrementa si sigue habiendo cupo en el momento del write,
      // no en el momento de la lectura de arriba (que puede haber quedado obsoleta).
      const actualizadas = await tx.licencia.updateMany({
        where: { id: licenciaId, cantidadUtilizada: { lt: licencia.cantidadAdquirida } },
        data: { cantidadUtilizada: { increment: 1 } },
      });
      if (actualizadas.count === 0) {
        throw new BadRequestException('No hay licencias disponibles (todas las licencias están en uso)');
      }

      if (existente) {
        // El empleado ya tuvo esta licencia y la liberó: se reactiva la fila en vez de
        // crear una nueva, porque el índice único parcial (id_licencia, id_empleado)
        // WHERE activo = true solo permite UNA fila activa por par, no una por historial.
        return tx.consumoLicencia.update({
          where: { id: existente.id },
          data: {
            activo: true,
            fechaAsignacion: new Date(),
            fechaLiberacion: null,
            observaciones: dto.observaciones,
          },
          include: { empleado: true },
        });
      }

      return tx.consumoLicencia.create({
        data: {
          idLicencia: licenciaId,
          idEmpleado: dto.idEmpleado,
          observaciones: dto.observaciones,
        },
        include: { empleado: true },
      });
    });

    this.logger.log(`Consumo registrado: licencia #${licenciaId} -> empleado #${dto.idEmpleado} por usuario #${usuarioId}`);
    return consumo;
  }

  async actualizarConsumo(licenciaId: number, consumoId: number, dto: UpdateConsumoLicenciaDto, usuarioId: number) {
    const consumo = await this.prisma.consumoLicencia.findFirst({
      where: { id: consumoId, idLicencia: licenciaId },
    });
    if (!consumo) throw new NotFoundException('Consumo no encontrado');

    const actualizado = await this.prisma.consumoLicencia.update({
      where: { id: consumoId },
      data: { observaciones: dto.observaciones },
      include: { empleado: true },
    });

    this.logger.log(`Consumo #${consumoId} de licencia #${licenciaId} actualizado por usuario #${usuarioId}`);
    return actualizado;
  }

  async liberarConsumo(licenciaId: number, consumoId: number, usuarioId: number) {
    await this.prisma.$transaction(async (tx) => {
      const consumo = await tx.consumoLicencia.findFirst({
        where: { id: consumoId, idLicencia: licenciaId, activo: true },
      });
      if (!consumo) throw new NotFoundException('Consumo no encontrado o ya liberado');

      await tx.consumoLicencia.update({
        where: { id: consumoId },
        data: { activo: false, fechaLiberacion: new Date() },
      });

      // Nunca por debajo de cero, aunque el contador ya esté desincronizado por algún motivo.
      await tx.licencia.updateMany({
        where: { id: licenciaId, cantidadUtilizada: { gt: 0 } },
        data: { cantidadUtilizada: { decrement: 1 } },
      });
    });

    this.logger.log(`Consumo #${consumoId} liberado de licencia #${licenciaId} por usuario #${usuarioId}`);
    return { success: true, message: 'Consumo liberado correctamente' };
  }
}
