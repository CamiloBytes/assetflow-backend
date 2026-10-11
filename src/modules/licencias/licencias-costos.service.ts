import { Injectable } from '@nestjs/common';
import { paginarConsulta } from '../../common/pagination/paginacion.util';
import { EstadoLicencia, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { ProximasVencerQueryDto } from './dto/proximas-vencer-query.dto';
import { AGRUPACIONES_COSTOS, CostosQueryDto } from './dto/costos-query.dto';

/**
 * Estadísticas, vencimientos y costos. Todo se resuelve con agregaciones en PostgreSQL
 * (`count`/`aggregate`/`groupBy`/`$queryRaw`), nunca trayendo filas a memoria para sumarlas
 * en JS — la versión anterior de `findCostos` hacía exactamente eso.
 *
 * Vigencia derivada: "vencidas" y "próximas a vencer" se calculan a partir de
 * `fechaVencimiento`, no del campo `estado`. `estado` lo mantiene sincronizado
 * `LicenciasVencimientosTask` (cron diario), pero estas consultas son correctas incluso
 * si el cron no ha corrido todavía.
 */
@Injectable()
export class LicenciasCostosService {
  constructor(private readonly prisma: PrismaService) {}

  async estadisticas() {
    const ahora = new Date();
    const en30Dias = new Date(ahora.getTime() + 30 * 24 * 60 * 60 * 1000);

    const [total, porEstado, cantidades, costoTotalAgg, vencidas, proximasAVencer, costoPorCampana, costoPorArea] =
      await Promise.all([
        this.prisma.licencia.count(),
        this.prisma.licencia.groupBy({ by: ['estado'], _count: { _all: true } }),
        this.prisma.licencia.aggregate({ _sum: { cantidadAdquirida: true, cantidadUtilizada: true } }),
        this.prisma.licencia.aggregate({ _sum: { costo: true }, where: { estado: { not: EstadoLicencia.CANCELADA } } }),
        this.prisma.licencia.count({
          where: { fechaVencimiento: { lt: ahora }, estado: { not: EstadoLicencia.CANCELADA } },
        }),
        this.prisma.licencia.count({
          where: { fechaVencimiento: { gte: ahora, lte: en30Dias }, estado: { not: EstadoLicencia.CANCELADA } },
        }),
        this.costosPorCampana({ estado: { not: EstadoLicencia.CANCELADA } }),
        this.costosPorArea({ estado: { not: EstadoLicencia.CANCELADA } }),
      ]);

    const contarEstado = (estado: EstadoLicencia) =>
      porEstado.find((g) => g.estado === estado)?._count._all ?? 0;
    const totalAdquiridas = cantidades._sum.cantidadAdquirida ?? 0;
    const totalUtilizadas = cantidades._sum.cantidadUtilizada ?? 0;

    return {
      total,
      activas: contarEstado(EstadoLicencia.ACTIVA),
      vencidas,
      suspendidas: contarEstado(EstadoLicencia.SUSPENDIDA),
      canceladas: contarEstado(EstadoLicencia.CANCELADA),
      proximasAVencer,
      totalAdquiridas,
      totalUtilizadas,
      totalDisponibles: totalAdquiridas - totalUtilizadas,
      costoTotal: Number(costoTotalAgg._sum.costo ?? 0),
      costoPorCampana,
      costoPorArea,
    };
  }

  findProximasAVencer(query: ProximasVencerQueryDto) {
    const dias = query.dias ?? 30;
    const ahora = new Date();
    const fechaLimite = new Date(ahora.getTime() + dias * 24 * 60 * 60 * 1000);

    const where: Prisma.LicenciaWhereInput = {
        estado: { not: EstadoLicencia.CANCELADA },
        // Ventana cerrada: [ahora, ahora + dias]. La versión anterior solo tenía `lte`, así
        // que también devolvía licencias ya vencidas mientras su `estado` siguiera en ACTIVA.
        fechaVencimiento: { not: null, gte: ahora, lte: fechaLimite },
    };
    return paginarConsulta(
      query,
      () => this.prisma.licencia.count({ where }),
      (rango) =>
        this.prisma.licencia.findMany({
          where,
          include: { areaResponsable: true, campanaResponsableRel: true, proveedor: true },
          orderBy: { fechaVencimiento: 'asc' },
          ...rango,
        }),
    );
  }

  async findCostos(query: CostosQueryDto) {
    const desde = query.desde ? new Date(query.desde) : undefined;
    const hasta = query.hasta ? new Date(query.hasta) : undefined;
    const where: Prisma.LicenciaWhereInput = {
      estado: { not: EstadoLicencia.CANCELADA },
      ...(desde || hasta ? { fechaAdquisicion: { ...(desde ? { gte: desde } : {}), ...(hasta ? { lte: hasta } : {}) } } : {}),
    };

    const dimensiones = query.agrupacion ? [query.agrupacion] : AGRUPACIONES_COSTOS;
    const resultado: Record<string, unknown> = {};

    const [totalGeneralAgg] = await Promise.all([
      this.prisma.licencia.aggregate({ _sum: { costo: true }, where }),
      ...dimensiones.map(async (dimension) => {
        switch (dimension) {
          case 'campana':
            resultado.porCampana = await this.costosPorCampana(where);
            break;
          case 'area':
            resultado.porArea = await this.costosPorArea(where);
            break;
          case 'producto':
            resultado.porProducto = await this.costosPorProducto(where);
            break;
          case 'proveedor':
            resultado.porProveedor = await this.costosPorProveedor(where);
            break;
          case 'periodo':
            resultado.porPeriodo = await this.costosPorPeriodo(desde, hasta);
            break;
        }
      }),
    ]);

    return { totalGeneral: Number(totalGeneralAgg._sum.costo ?? 0), ...resultado };
  }

  private async costosPorCampana(where: Prisma.LicenciaWhereInput) {
    const grupos = await this.prisma.licencia.groupBy({
      by: ['idCampanaResponsable'],
      where,
      _sum: { costo: true },
    });
    const ids = grupos.map((g) => g.idCampanaResponsable).filter((id): id is number => id !== null);
    const campanas = ids.length ? await this.prisma.campana.findMany({ where: { id: { in: ids } } }) : [];
    const nombrePorId = new Map(campanas.map((c) => [c.id, c.nombre]));

    const out: Record<string, number> = {};
    for (const g of grupos) {
      const nombre = g.idCampanaResponsable ? nombrePorId.get(g.idCampanaResponsable) ?? 'Sin campaña' : 'Sin campaña';
      out[nombre] = (out[nombre] ?? 0) + Number(g._sum.costo ?? 0);
    }
    return out;
  }

  private async costosPorArea(where: Prisma.LicenciaWhereInput) {
    const grupos = await this.prisma.licencia.groupBy({
      by: ['idAreaResponsable'],
      where,
      _sum: { costo: true },
    });
    const ids = grupos.map((g) => g.idAreaResponsable).filter((id): id is number => id !== null);
    const areas = ids.length ? await this.prisma.area.findMany({ where: { id: { in: ids } } }) : [];
    const nombrePorId = new Map(areas.map((a) => [a.id, a.nombre]));

    const out: Record<string, number> = {};
    for (const g of grupos) {
      const nombre = g.idAreaResponsable ? nombrePorId.get(g.idAreaResponsable) ?? 'Sin área' : 'Sin área';
      out[nombre] = (out[nombre] ?? 0) + Number(g._sum.costo ?? 0);
    }
    return out;
  }

  private async costosPorProducto(where: Prisma.LicenciaWhereInput) {
    const grupos = await this.prisma.licencia.groupBy({ by: ['producto'], where, _sum: { costo: true } });
    return Object.fromEntries(grupos.map((g) => [g.producto, Number(g._sum.costo ?? 0)]));
  }

  /**
   * "Proveedor" real (FK) cuando existe; si no, cae a `fabricante` (texto) — así una
   * licencia sin proveedor formal (p. ej. Microsoft directo) sigue apareciendo agrupada,
   * en vez de perderse o caer en un cubo "sin proveedor" que no dice nada.
   */
  private async costosPorProveedor(where: Prisma.LicenciaWhereInput) {
    const [conProveedor, sinProveedor] = await Promise.all([
      this.prisma.licencia.groupBy({
        by: ['idProveedor'],
        where: { ...where, idProveedor: { not: null } },
        _sum: { costo: true },
      }),
      this.prisma.licencia.groupBy({
        by: ['fabricante'],
        where: { ...where, idProveedor: null },
        _sum: { costo: true },
      }),
    ]);

    const ids = conProveedor.map((g) => g.idProveedor).filter((id): id is number => id !== null);
    const proveedores = ids.length ? await this.prisma.proveedor.findMany({ where: { id: { in: ids } } }) : [];
    const nombrePorId = new Map(proveedores.map((p) => [p.id, p.nombre]));

    const out: Record<string, number> = {};
    for (const g of conProveedor) {
      const nombre = nombrePorId.get(g.idProveedor as number) ?? 'Proveedor desconocido';
      out[nombre] = (out[nombre] ?? 0) + Number(g._sum.costo ?? 0);
    }
    for (const g of sinProveedor) {
      out[g.fabricante] = (out[g.fabricante] ?? 0) + Number(g._sum.costo ?? 0);
    }
    return out;
  }

  /** Sin equivalente en Prisma.groupBy (no soporta date_trunc), por eso va en SQL crudo. */
  private async costosPorPeriodo(desde?: Date, hasta?: Date) {
    const condiciones = [Prisma.sql`estado != 'CANCELADA'`];
    if (desde) condiciones.push(Prisma.sql`fecha_adquisicion >= ${desde}`);
    if (hasta) condiciones.push(Prisma.sql`fecha_adquisicion <= ${hasta}`);

    const filas = await this.prisma.$queryRaw<{ periodo: string; total: Prisma.Decimal | null }[]>(
      Prisma.sql`
        SELECT to_char(date_trunc('month', fecha_adquisicion), 'YYYY-MM') AS periodo,
               SUM(costo) AS total
        FROM licencias
        WHERE ${Prisma.join(condiciones, ' AND ')}
        GROUP BY periodo
        ORDER BY periodo
      `,
    );

    return Object.fromEntries(filas.map((f) => [f.periodo, Number(f.total ?? 0)]));
  }
}
