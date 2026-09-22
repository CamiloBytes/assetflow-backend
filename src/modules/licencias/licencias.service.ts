import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { EstadoLicencia, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateLicenciaDto } from './dto/create-licencia.dto';
import { UpdateLicenciaDto } from './dto/update-licencia.dto';
import { ListarLicenciasQueryDto } from './dto/listar-licencias-query.dto';
import { CambiarEstadoLicenciaDto } from './dto/cambiar-estado-licencia.dto';
import { RenovarLicenciaDto } from './dto/renovar-licencia.dto';

/**
 * CRUD de licencias y catálogos derivados (campañas/áreas con licencias asociadas).
 * El control de consumos vive en ConsumoLicenciasService y las agregaciones de costos/
 * vencimientos en LicenciasCostosService — ver licencias.module.ts.
 */
@Injectable()
export class LicenciasService {
  private readonly logger = new Logger(LicenciasService.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Resuelve el id de campaña a persistir: si viene `idCampanaResponsable` explícito, se usa
   * tal cual (debe existir; una FK inválida falla con P2003, igual que idAreaResponsable/
   * idProveedor). Si no, y viene el string legado `campanaResponsable`, se hace find-or-create
   * por nombre — el mismo patrón que ya usa el sync de RRHH para materializar áreas
   * (`excel-empleados.service.ts: obtenerOCrearArea`). Sin esto, el catálogo `Campana` solo
   * podría poblarse con el backfill de la migración inicial y ninguna licencia nueva podría
   * quedar asociada a una campaña que no existiera de antes.
   */
  private async resolverIdCampana(dto: {
    idCampanaResponsable?: number;
    campanaResponsable?: string;
  }): Promise<number | undefined> {
    if (dto.idCampanaResponsable !== undefined) return dto.idCampanaResponsable;
    const nombre = dto.campanaResponsable?.trim();
    if (!nombre) return undefined;

    const campana = await this.prisma.campana.upsert({
      where: { nombre },
      update: {},
      create: { nombre },
    });
    return campana.id;
  }

  async create(dto: CreateLicenciaDto, usuarioId: number) {
    const idCampanaResponsable = await this.resolverIdCampana(dto);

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
        idCampanaResponsable,
        campanaResponsable: dto.campanaResponsable,
        idProveedor: dto.idProveedor,
        renovable: dto.renovable ?? true,
        observaciones: dto.observaciones,
      },
      include: { areaResponsable: true, campanaResponsableRel: true, proveedor: true },
    });

    this.logger.log(`Licencia #${licencia.id} creada por usuario #${usuarioId}: ${licencia.producto}`);
    return licencia;
  }

  async findAll(filtros: ListarLicenciasQueryDto) {
    const page = filtros.page ?? 1;
    const limit = Math.min(filtros.limit ?? 20, 100);
    const skip = (page - 1) * limit;

    const where: Prisma.LicenciaWhereInput = {
      ...(filtros.estado ? { estado: filtros.estado } : {}),
      ...(filtros.q
        ? {
            OR: [
              { producto: { contains: filtros.q, mode: 'insensitive' } },
              { fabricante: { contains: filtros.q, mode: 'insensitive' } },
              { campanaResponsable: { contains: filtros.q, mode: 'insensitive' } },
              { campanaResponsableRel: { nombre: { contains: filtros.q, mode: 'insensitive' } } },
              { proveedor: { nombre: { contains: filtros.q, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };

    const [items, total] = await Promise.all([
      this.prisma.licencia.findMany({
        where,
        include: { areaResponsable: true, campanaResponsableRel: true, proveedor: true },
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
        campanaResponsable: l.campanaResponsableRel?.nombre ?? l.campanaResponsable,
        proveedor: l.proveedor?.nombre ?? null,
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
        campanaResponsableRel: true,
        proveedor: true,
        consumos: {
          where: { activo: true },
          include: { empleado: true },
        },
        renovaciones: { orderBy: { fechaRenovacion: 'desc' } },
      },
    });
    if (!licencia) throw new NotFoundException('Licencia no encontrada');

    const { consumos, ...resto } = licencia;

    return {
      ...resto,
      cantidadDisponible: licencia.cantidadAdquirida - licencia.cantidadUtilizada,
      consumosActivos: consumos.map((c) => ({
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

    // Solo se resuelve/crea la campaña si el request efectivamente la está tocando; si no,
    // se deja el idCampanaResponsable que ya tenía la licencia.
    const idCampanaResponsable =
      dto.idCampanaResponsable !== undefined || dto.campanaResponsable !== undefined
        ? await this.resolverIdCampana(dto)
        : undefined;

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
        ...(idCampanaResponsable !== undefined ? { idCampanaResponsable } : {}),
        ...(dto.campanaResponsable !== undefined ? { campanaResponsable: dto.campanaResponsable } : {}),
        ...(dto.idProveedor !== undefined ? { idProveedor: dto.idProveedor } : {}),
        ...(dto.renovable !== undefined ? { renovable: dto.renovable } : {}),
        ...(dto.observaciones !== undefined ? { observaciones: dto.observaciones } : {}),
      },
      include: { areaResponsable: true, campanaResponsableRel: true, proveedor: true },
    });

    this.logger.log(`Licencia #${id} actualizada por usuario #${usuarioId}`);
    return licencia;
  }

  /**
   * Única vía para transicionar manualmente a SUSPENDIDA/CANCELADA/ACTIVA.
   * VENCIDA queda reservado al cron de vencimientos (ver LicenciasVencimientosTask):
   * escribirlo aquí produciría el mismo problema que hoy (un estado que nadie mantiene
   * sincronizado con fechaVencimiento).
   */
  async cambiarEstado(id: number, dto: CambiarEstadoLicenciaDto, usuarioId: number) {
    const existente = await this.prisma.licencia.findUnique({ where: { id } });
    if (!existente) throw new NotFoundException('Licencia no encontrada');

    const licencia = await this.prisma.licencia.update({
      where: { id },
      data: {
        estado: dto.estado as EstadoLicencia,
        ...(dto.observaciones !== undefined ? { observaciones: dto.observaciones } : {}),
      },
      include: { areaResponsable: true, campanaResponsableRel: true, proveedor: true },
    });

    this.logger.log(`Licencia #${id} -> estado ${dto.estado} por usuario #${usuarioId}`);
    return licencia;
  }

  /**
   * Registra una renovación y actualiza la licencia. La renovación anterior (`renovar()` sin
   * validaciones) permitía renovar licencias `renovable: false` o `CANCELADA`, aceptaba fechas
   * pasadas, y nunca sumaba `costoRenovacion` al `costo` total (por eso los reportes de costos
   * nunca reflejaban el dinero de las renovaciones). Las tres validaciones y el `increment` de
   * abajo corrigen eso.
   */
  async renovar(id: number, dto: RenovarLicenciaDto, usuarioId: number) {
    const licencia = await this.prisma.licencia.findUnique({ where: { id } });
    if (!licencia) throw new NotFoundException('Licencia no encontrada');
    if (!licencia.renovable) {
      throw new BadRequestException('Esta licencia no es renovable');
    }
    if (licencia.estado === EstadoLicencia.CANCELADA) {
      throw new BadRequestException('No se puede renovar una licencia cancelada');
    }

    const fechaVencimientoNueva = new Date(dto.fechaVencimientoNueva);
    const ahora = new Date();
    const fechaMinima =
      licencia.fechaVencimiento && licencia.fechaVencimiento > ahora ? licencia.fechaVencimiento : ahora;
    if (fechaVencimientoNueva <= fechaMinima) {
      throw new BadRequestException(
        'La nueva fecha de vencimiento debe ser posterior a la fecha de vencimiento actual (o a hoy, si ya venció)',
      );
    }

    const { renovacion, licenciaActualizada } = await this.prisma.$transaction(async (tx) => {
      const renovacion = await tx.renovacionLicencia.create({
        data: {
          idLicencia: id,
          costoRenovacion: dto.costoRenovacion,
          fechaVencimientoNueva,
          idUsuarioRegistrador: usuarioId,
          observaciones: dto.observaciones,
        },
      });

      const licenciaActualizada = await tx.licencia.update({
        where: { id },
        data: {
          fechaVencimiento: fechaVencimientoNueva,
          costoRenovacion: dto.costoRenovacion,
          costo: { increment: dto.costoRenovacion },
          estado: EstadoLicencia.ACTIVA,
        },
        include: { areaResponsable: true, campanaResponsableRel: true, proveedor: true },
      });

      return { renovacion, licenciaActualizada };
    });

    this.logger.log(`Licencia #${id} renovada por usuario #${usuarioId}`);
    return { renovacion, licencia: licenciaActualizada };
  }

  /** Catálogo de campañas que tienen al menos una licencia asociada, con su costo total. */
  async findCampanas() {
    const [campanas, costos] = await Promise.all([
      this.prisma.campana.findMany({
        where: { licencias: { some: {} } },
        orderBy: { nombre: 'asc' },
        include: { _count: { select: { licencias: true } } },
      }),
      this.prisma.licencia.groupBy({
        by: ['idCampanaResponsable'],
        where: { idCampanaResponsable: { not: null }, estado: { not: EstadoLicencia.CANCELADA } },
        _sum: { costo: true },
      }),
    ]);

    const costoPorId = new Map(costos.map((c) => [c.idCampanaResponsable, Number(c._sum.costo ?? 0)]));

    return campanas.map((c) => ({
      id: c.id,
      nombre: c.nombre,
      totalLicencias: c._count.licencias,
      costoTotal: costoPorId.get(c.id) ?? 0,
    }));
  }

  /** Áreas que tienen al menos una licencia asociada. Para el catálogo completo: GET /areas. */
  async findAreas() {
    const [areas, costos] = await Promise.all([
      this.prisma.area.findMany({
        where: { licenciasResponsables: { some: {} } },
        orderBy: { nombre: 'asc' },
        include: { _count: { select: { licenciasResponsables: true } } },
      }),
      this.prisma.licencia.groupBy({
        by: ['idAreaResponsable'],
        where: { idAreaResponsable: { not: null }, estado: { not: EstadoLicencia.CANCELADA } },
        _sum: { costo: true },
      }),
    ]);

    const costoPorId = new Map(costos.map((c) => [c.idAreaResponsable, Number(c._sum.costo ?? 0)]));

    return areas.map((a) => ({
      id: a.id,
      nombre: a.nombre,
      totalLicencias: a._count.licenciasResponsables,
      costoTotal: costoPorId.get(a.id) ?? 0,
    }));
  }
}
