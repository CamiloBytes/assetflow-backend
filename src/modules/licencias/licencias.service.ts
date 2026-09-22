import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { EstadoLicencia, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateLicenciaDto } from './dto/create-licencia.dto';
import { UpdateLicenciaDto } from './dto/update-licencia.dto';
import { CreateConsumoLicenciaDto } from './dto/create-consumo-licencia.dto';
import { RenovarLicenciaDto } from './dto/renovar-licencia.dto';

@Injectable()
export class LicenciasService {
  private readonly logger = new Logger(LicenciasService.name);

  constructor(private readonly prisma: PrismaService) {}

  async create(dto: CreateLicenciaDto, usuarioId: number) {
    const licencia = await this.prisma.licencia.create({
      data: {
        producto: dto.producto,
        fabricante: dto.fabricante,
        tipoLicencia: dto.tipoLicencia ?? 'VOLUMEN',
        cantidadAdquirida: dto.cantidadAdquirida,
        fechaAdquisicion: new Date(dto.fechaAdquisicion),
        fechaVencimiento: dto.fechaVencimiento ? new Date(dto.fechaVencimiento) : null,
        costo: dto.costo,
        costoRenovacion: dto.costoRenovacion,
        idAreaResponsable: dto.idAreaResponsable,
        campanaResponsable: dto.campanaResponsable,
        renovable: dto.renovable ?? true,
        observaciones: dto.observaciones,
      },
      include: { areaResponsable: true },
    });

    this.logger.log(`Licencia #${licencia.id} creada por usuario #${usuarioId}: ${licencia.producto}`);
    return licencia;
  }

  async findAll(filtros?: {
    estado?: EstadoLicencia;
    q?: string;
    page?: number;
    limit?: number;
  }) {
    const page = filtros?.page ?? 1;
    const limit = Math.min(filtros?.limit ?? 20, 100);
    const skip = (page - 1) * limit;

    const where: Prisma.LicenciaWhereInput = {
      ...(filtros?.estado ? { estado: filtros.estado } : {}),
      ...(filtros?.q
        ? {
            OR: [
              { producto: { contains: filtros.q, mode: 'insensitive' } },
              { fabricante: { contains: filtros.q, mode: 'insensitive' } },
              { campanaResponsable: { contains: filtros.q, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [items, total] = await Promise.all([
      this.prisma.licencia.findMany({
        where,
        include: { areaResponsable: true },
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.licencia.count({ where }),
    ]);

    return {
      items: items.map((l) => ({
        id: l.id,
        producto: l.producto,
        fabricante: l.fabricante,
        tipoLicencia: l.tipoLicencia,
        cantidadAdquirida: l.cantidadAdquirida,
        cantidadUtilizada: l.cantidadUtilizada,
        cantidadDisponible: l.cantidadAdquirida - l.cantidadUtilizada,
        estado: l.estado,
        fechaAdquisicion: l.fechaAdquisicion,
        fechaVencimiento: l.fechaVencimiento,
        costo: l.costo,
        costoRenovacion: l.costoRenovacion,
        areaResponsable: l.areaResponsable?.nombre ?? null,
        campanaResponsable: l.campanaResponsable,
        renovable: l.renovable,
      })),
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  }

  async findOne(id: number) {
    const licencia = await this.prisma.licencia.findUnique({
      where: { id },
      include: {
        areaResponsable: true,
        consumos: {
          where: { activo: true },
          include: { empleado: true },
        },
        renovaciones: { orderBy: { fechaRenovacion: 'desc' } },
      },
    });
    if (!licencia) throw new NotFoundException('Licencia no encontrada');

    return {
      ...licencia,
      cantidadDisponible: licencia.cantidadAdquirida - licencia.cantidadUtilizada,
      consumosActivos: licencia.consumos.map((c) => ({
        id: c.id,
        empleado: { id: c.empleado.id, nombre: c.empleado.nombre, identificacion: c.empleado.identificacion },
        fechaAsignacion: c.fechaAsignacion,
        observaciones: c.observaciones,
      })),
    };
  }

  async update(id: number, dto: UpdateLicenciaDto, usuarioId: number) {
    const existente = await this.prisma.licencia.findUnique({ where: { id } });
    if (!existente) throw new NotFoundException('Licencia no encontrada');

    const licencia = await this.prisma.licencia.update({
      where: { id },
      data: {
        ...(dto.producto !== undefined ? { producto: dto.producto } : {}),
        ...(dto.fabricante !== undefined ? { fabricante: dto.fabricante } : {}),
        ...(dto.tipoLicencia !== undefined ? { tipoLicencia: dto.tipoLicencia } : {}),
        ...(dto.fechaVencimiento !== undefined ? { fechaVencimiento: new Date(dto.fechaVencimiento) } : {}),
        ...(dto.costo !== undefined ? { costo: dto.costo } : {}),
        ...(dto.costoRenovacion !== undefined ? { costoRenovacion: dto.costoRenovacion } : {}),
        ...(dto.idAreaResponsable !== undefined ? { idAreaResponsable: dto.idAreaResponsable } : {}),
        ...(dto.campanaResponsable !== undefined ? { campanaResponsable: dto.campanaResponsable } : {}),
        ...(dto.renovable !== undefined ? { renovable: dto.renovable } : {}),
        ...(dto.observaciones !== undefined ? { observaciones: dto.observaciones } : {}),
      },
      include: { areaResponsable: true },
    });

    this.logger.log(`Licencia #${id} actualizada por usuario #${usuarioId}`);
    return licencia;
  }

  async estadisticas() {
    const [total, activas, vencidas, suspendidas, canceladas, proximasAVencer, costoTotal] = await Promise.all([
      this.prisma.licencia.count(),
      this.prisma.licencia.count({ where: { estado: EstadoLicencia.ACTIVA } }),
      this.prisma.licencia.count({ where: { estado: EstadoLicencia.VENCIDA } }),
      this.prisma.licencia.count({ where: { estado: EstadoLicencia.SUSPENDIDA } }),
      this.prisma.licencia.count({ where: { estado: EstadoLicencia.CANCELADA } }),
      this.prisma.licencia.count({
        where: {
          estado: EstadoLicencia.ACTIVA,
          fechaVencimiento: { not: null, lte: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000) },
        },
      }),
      this.prisma.licencia.aggregate({ _sum: { costo: true }, where: { estado: { not: EstadoLicencia.CANCELADA } } }),
    ]);

    return {
      total,
      activas,
      vencidas,
      suspendidas,
      canceladas,
      proximasAVencer,
      costoTotal: Number(costoTotal._sum.costo ?? 0),
    };
  }

  async findProximasAVencer(dias = 30) {
    const fechaLimite = new Date(Date.now() + dias * 24 * 60 * 60 * 1000);
    return this.prisma.licencia.findMany({
      where: {
        estado: EstadoLicencia.ACTIVA,
        fechaVencimiento: { not: null, lte: fechaLimite },
      },
      include: { areaResponsable: true },
      orderBy: { fechaVencimiento: 'asc' },
    });
  }

  async findCostos() {
    const licencias = await this.prisma.licencia.findMany({
      where: { estado: { not: EstadoLicencia.CANCELADA } },
      include: { areaResponsable: true },
    });

    const porCampana = new Map<string, number>();
    const porArea = new Map<string, number>();
    const porProveedor = new Map<string, number>();

    for (const l of licencias) {
      const costo = Number(l.costo ?? 0);

      const campana = l.campanaResponsable || 'Sin campaña';
      porCampana.set(campana, (porCampana.get(campana) ?? 0) + costo);

      const area = l.areaResponsable?.nombre || 'Sin área';
      porArea.set(area, (porArea.get(area) ?? 0) + costo);

      const proveedor = l.fabricante;
      porProveedor.set(proveedor, (porProveedor.get(proveedor) ?? 0) + costo);
    }

    return {
      totalGeneral: licencias.reduce((s, l) => s + Number(l.costo ?? 0), 0),
      porCampana: Object.fromEntries(porCampana),
      porArea: Object.fromEntries(porArea),
      porProveedor: Object.fromEntries(porProveedor),
    };
  }

  // --- Consumo ---

  async registrarConsumo(licenciaId: number, dto: CreateConsumoLicenciaDto, usuarioId: number) {
    const licencia = await this.prisma.licencia.findUnique({ where: { id: licenciaId } });
    if (!licencia) throw new NotFoundException('Licencia no encontrada');
    if (licencia.estado !== EstadoLicencia.ACTIVA) {
      throw new BadRequestException('La licencia no está activa');
    }
    if (licencia.cantidadUtilizada >= licencia.cantidadAdquirida) {
      throw new BadRequestException('No hay licencias disponibles (todas las licencias están en uso)');
    }

    const empleado = await this.prisma.empleado.findUnique({ where: { id: dto.idEmpleado } });
    if (!empleado) throw new NotFoundException('Empleado no encontrado');

    const existente = await this.prisma.consumoLicencia.findFirst({
      where: { idLicencia: licenciaId, idEmpleado: dto.idEmpleado, activo: true },
    });
    if (existente) {
      throw new BadRequestException('Este empleado ya tiene una licencia activa de este producto');
    }

    const consumo = await this.prisma.$transaction(async (tx) => {
      const c = await tx.consumoLicencia.create({
        data: {
          idLicencia: licenciaId,
          idEmpleado: dto.idEmpleado,
          observaciones: dto.observaciones,
        },
        include: { empleado: true },
      });

      await tx.licencia.update({
        where: { id: licenciaId },
        data: { cantidadUtilizada: { increment: 1 } },
      });

      return c;
    });

    this.logger.log(`Consumo registrado: licencia #${licenciaId} -> empleado #${dto.idEmpleado} por usuario #${usuarioId}`);
    return consumo;
  }

  async liberarConsumo(licenciaId: number, consumoId: number, usuarioId: number) {
    const consumo = await this.prisma.consumoLicencia.findFirst({
      where: { id: consumoId, idLicencia: licenciaId, activo: true },
    });
    if (!consumo) throw new NotFoundException('Consumo no encontrado o ya liberado');

    await this.prisma.$transaction(async (tx) => {
      await tx.consumoLicencia.update({
        where: { id: consumoId },
        data: { activo: false, fechaLiberacion: new Date() },
      });

      await tx.licencia.update({
        where: { id: licenciaId },
        data: { cantidadUtilizada: { decrement: 1 } },
      });
    });

    this.logger.log(`Consumo #${consumoId} liberado de licencia #${licenciaId} por usuario #${usuarioId}`);
    return { success: true, message: 'Consumo liberado correctamente' };
  }

  // --- Renovación ---

  async renovar(licenciaId: number, dto: RenovarLicenciaDto, usuarioId: number) {
    const licencia = await this.prisma.licencia.findUnique({ where: { id: licenciaId } });
    if (!licencia) throw new NotFoundException('Licencia no encontrada');

    const renovacion = await this.prisma.$transaction(async (tx) => {
      const r = await tx.renovacionLicencia.create({
        data: {
          idLicencia: licenciaId,
          costoRenovacion: dto.costoRenovacion,
          fechaVencimientoNueva: new Date(dto.fechaVencimientoNueva),
          idUsuarioRegistrador: usuarioId,
          observaciones: dto.observaciones,
        },
      });

      await tx.licencia.update({
        where: { id: licenciaId },
        data: {
          fechaVencimiento: new Date(dto.fechaVencimientoNueva),
          costoRenovacion: dto.costoRenovacion,
          estado: EstadoLicencia.ACTIVA,
        },
      });

      return r;
    });

    this.logger.log(`Licencia #${licenciaId} renovada por usuario #${usuarioId}`);
    return renovacion;
  }
}
