import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { EstadoActivo, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateActivoDto } from './dto/create-activo.dto';
import { CreateLoteActivosDto } from './dto/create-lote-activos.dto';

@Injectable()
export class ActivosService {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(filtros?: { estado?: EstadoActivo; idCategoriaActivo?: number }) {
    return this.prisma.activo.findMany({
      where: {
        estado: filtros?.estado ? { nombreEstado: filtros.estado } : undefined,
        idCategoriaActivo: filtros?.idCategoriaActivo,
      },
      include: { estado: true, categoria: true, loteCompra: true },
      orderBy: { createdAt: 'desc' },
    });
  }

  async findOne(id: number) {
    const activo = await this.prisma.activo.findUnique({
      where: { id },
      include: {
        estado: true,
        categoria: true,
        loteCompra: { include: { proveedor: true } },
        asignaciones: {
          include: { empleado: true },
          orderBy: { fechaAsignacion: 'desc' },
        },
        historial: { orderBy: { fechaAccion: 'desc' } },
      },
    });
    if (!activo) throw new NotFoundException('Activo no encontrado');
    return activo;
  }

  async create(dto: CreateActivoDto, usuarioId: number) {
    const estadoDisponible = await this.getEstadoDisponibleId();

    return this.prisma.$transaction(async (tx) => {
      const activo = await tx.activo.create({
        data: {
          numeroActivo: dto.numeroActivo,
          idCategoriaActivo: dto.idCategoriaActivo,
          idLoteCompra: dto.idLoteCompra,
          marca: dto.marca,
          modelo: dto.modelo,
          serial: dto.serial,
          fechaIngreso: new Date(dto.fechaIngreso),
          valorActivo: dto.valorActivo,
          valorDescuento: dto.valorDescuento,
          idEstado: estadoDisponible,
          especificacionesTecnicas: dto.especificacionesTecnicas as Prisma.InputJsonValue | undefined,
        },
      });

      await tx.historialActivo.create({
        data: {
          idActivo: activo.id,
          idUsuario: usuarioId,
          accion: 'INGRESO',
          detalles: { origen: 'individual' },
        },
      });

      return activo;
    });
  }

  /**
   * Ingreso por lote: crea el lote_compra y cada unidad como activo independiente.
   * Es atómico -> si una unidad falla (ej: número de activo duplicado), no se crea nada del lote.
   * Cada unidad queda con trazabilidad propia desde el historial_activos.
   */
  async createLote(dto: CreateLoteActivosDto, usuarioId: number) {
    const estadoDisponible = await this.getEstadoDisponibleId();

    return this.prisma.$transaction(async (tx) => {
      const lote = await tx.loteCompra.create({
        data: {
          idProveedor: dto.idProveedor,
          ordenCompra: dto.ordenCompra,
          numeroFactura: dto.numeroFactura,
          fechaIngreso: new Date(dto.fechaIngreso),
          fechaInicioGarantia: dto.fechaInicioGarantia ? new Date(dto.fechaInicioGarantia) : undefined,
          fechaFinGarantia: dto.fechaFinGarantia ? new Date(dto.fechaFinGarantia) : undefined,
          valorTotal: dto.valorTotal,
        },
      });

      const valorUnitario = dto.valorTotal / dto.unidades.length;

      const activosCreados = [];
      for (const unidad of dto.unidades) {
        const activo = await tx.activo.create({
          data: {
            numeroActivo: unidad.numeroActivo,
            serial: unidad.serial,
            idCategoriaActivo: dto.idCategoriaActivo,
            idLoteCompra: lote.id,
            marca: dto.marca,
            modelo: dto.modelo,
            fechaIngreso: new Date(dto.fechaIngreso),
            valorActivo: valorUnitario,
            idEstado: estadoDisponible,
          },
        });

        await tx.historialActivo.create({
          data: {
            idActivo: activo.id,
            idUsuario: usuarioId,
            accion: 'INGRESO',
            detalles: { origen: 'lote', idLoteCompra: lote.id },
          },
        });

        activosCreados.push(activo);
      }

      return { lote, activos: activosCreados };
    });
  }

  /**
   * Regla de negocio crítica: "Dado de baja" es definitivo e irreversible.
   * El activo nunca se borra ni cambia de estado una vez dado de baja.
   */
  async cambiarEstado(activoId: number, nuevoEstado: EstadoActivo, usuarioId: number, motivo?: string) {
    const activo = await this.prisma.activo.findUnique({
      where: { id: activoId },
      include: { estado: true },
    });
    if (!activo) throw new NotFoundException('Activo no encontrado');

    if (activo.estado.nombreEstado === EstadoActivo.DADO_DE_BAJA) {
      throw new BadRequestException(
        'El activo está dado de baja de forma definitiva y no puede cambiar de estado',
      );
    }

    const estadoDestino = await this.prisma.estado.findUniqueOrThrow({
      where: { nombreEstado: nuevoEstado },
    });

    return this.prisma.$transaction(async (tx) => {
      const actualizado = await tx.activo.update({
        where: { id: activoId },
        data: { idEstado: estadoDestino.id },
      });

      await tx.historialActivo.create({
        data: {
          idActivo: activoId,
          idUsuario: usuarioId,
          accion: `CAMBIO_ESTADO_${nuevoEstado}`,
          detalles: { motivo, estadoAnterior: activo.estado.nombreEstado },
        },
      });

      return actualizado;
    });
  }

  private async getEstadoDisponibleId(): Promise<number> {
    const estado = await this.prisma.estado.findUniqueOrThrow({
      where: { nombreEstado: EstadoActivo.DISPONIBLE },
    });
    return estado.id;
  }
}