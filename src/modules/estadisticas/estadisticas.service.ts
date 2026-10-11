import { Injectable, Logger } from '@nestjs/common';
import { EstadoActivo, EstadoLaboral, EstadoSolicitud, Prisma, TipoSolicitud } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { FiltrosEstadisticasDto } from './dto/filtros-estadisticas.dto';
import { SedeFiltroService } from './sede-filtro.service';

@Injectable()
export class EstadisticasService {
  private readonly logger = new Logger(EstadisticasService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly sedeFiltro: SedeFiltroService,
  ) {}

  private resolverPeriodo(filtros: FiltrosEstadisticasDto) {
    const hasta = filtros.hasta ? new Date(filtros.hasta) : new Date();
    const desde = filtros.desde
      ? new Date(filtros.desde)
      : new Date(hasta.getTime() - 30 * 86_400_000);
    return { desde, hasta };
  }

  private mesKey(fecha: Date): string {
    return `${fecha.getFullYear()}-${String(fecha.getMonth() + 1).padStart(2, '0')}`;
  }

  // ─── DASHBOARD ───────────────────────────────────────────────

  async dashboard(filtros: FiltrosEstadisticasDto) {
    const { desde, hasta } = this.resolverPeriodo(filtros);

    try {
      const [inventario, solicitudes, asignaciones, empleadosInactivos, garantias, actas] =
        await Promise.all([
          this.inventario(filtros),
          this.solicitudes(filtros),
          this.asignaciones(filtros),
          this.empleadosInactivos(filtros),
          this.garantias(filtros),
          this.actas(filtros),
        ]);

      return {
        periodo: {
          desde: desde.toISOString().split('T')[0],
          hasta: hasta.toISOString().split('T')[0],
        },
        inventario: {
          total: inventario.total,
          disponibles: inventario.porEstado.find((e) => e.estado === EstadoActivo.DISPONIBLE)?.cantidad ?? 0,
          asignados: inventario.porEstado.find((e) => e.estado === EstadoActivo.ASIGNADO)?.cantidad ?? 0,
          enGarantia: inventario.porEstado.find((e) => e.estado === EstadoActivo.EN_GARANTIA)?.cantidad ?? 0,
          dadosDeBaja: inventario.porEstado.find((e) => e.estado === EstadoActivo.DADO_DE_BAJA)?.cantidad ?? 0,
          valorTotal: inventario.valorTotalInventario,
        },
        solicitudes: {
          pendientes: {
            bajas: solicitudes.porTipo.BAJA?.pendientes ?? 0,
            descuentos: solicitudes.porTipo.DESCUENTO?.pendientes ?? 0,
          },
          resueltasPeriodo: {
            aprobadas: solicitudes.porEstado.APROBADA ?? 0,
            rechazadas: solicitudes.porEstado.RECHAZADA ?? 0,
          },
          tasaAprobacion: (() => {
            const a = solicitudes.porEstado.APROBADA ?? 0;
            const r = solicitudes.porEstado.RECHAZADA ?? 0;
            return a + r > 0 ? Math.round((a / (a + r)) * 1000) / 10 : 0;
          })(),
          tiempoPromedioResolucionDias: solicitudes.tiempoPromedioResolucionDias,
        },
        asignaciones: {
          abiertas: asignaciones.abiertas,
          cerradasPeriodo: asignaciones.cerradasPeriodo,
          duracionPromedioDias: asignaciones.duracionPromedioDias,
        },
        empleadosInactivos: {
          conActivosPendientes: empleadosInactivos.totalEmpleadosInactivosConActivos,
          totalActivosPendientes: empleadosInactivos.totalActivosPendientes,
          valorPendiente: empleadosInactivos.valorTotalPendiente,
        },
        garantias: {
          activas: garantias.activas,
          vencenEn30Dias: garantias.vencenEn30Dias,
          vencenEn60Dias: garantias.vencenEn60Dias,
        },
        actas: {
          generadasPeriodo: actas.totalGeneradas,
          tasaExito: actas.tasaExito,
        },
      };
    } catch (error) {
      this.logger.error('Dashboard failed', error);
      throw error;
    }
  }

  // ─── INVENTARIO ──────────────────────────────────────────────

  async inventario(filtros: FiltrosEstadisticasDto) {
    const where: Record<string, unknown> = {};
    if (filtros.idCategoriaActivo) where.idCategoriaActivo = filtros.idCategoriaActivo;
    if (filtros.idTipoActivo) where.idTipoActivo = filtros.idTipoActivo;

    const [total, gruposEstado, gruposTipo, gruposCategoria, valorTotal] = await Promise.all([
      this.prisma.activo.count({ where }),
      this.prisma.activo.groupBy({ by: ['idEstado'], where, _count: true }),
      this.prisma.activo.groupBy({ by: ['idTipoActivo'], where, _count: true, _sum: { valorActivo: true } }),
      this.prisma.activo.groupBy({ by: ['idCategoriaActivo'], where, _count: true, _sum: { valorActivo: true } }),
      this.prisma.activo.aggregate({ where, _sum: { valorActivo: true } }).then((r) => r._sum.valorActivo),
    ]);

    const estados = await this.prisma.estado.findMany();
    const nombrePorId = new Map(estados.map((e) => [e.id, e.nombreEstado]));

    const tiposIds = gruposTipo.map((g) => g.idTipoActivo);
    const tipos = await this.prisma.tipoActivo.findMany({ where: { id: { in: tiposIds } } });
    const tiposPorId = new Map(tipos.map((t) => [t.id, t]));

    const categoriasIds = gruposCategoria.map((g) => g.idCategoriaActivo);
    const categorias = await this.prisma.categoriaActivo.findMany({ where: { id: { in: categoriasIds } } });
    const catPorId = new Map(categorias.map((c) => [c.id, c]));

    const porEstado = gruposEstado.map((g) => ({
      estado: nombrePorId.get(g.idEstado) ?? `ESTADO_${g.idEstado}`,
      cantidad: g._count,
      porcentaje: total > 0 ? Math.round((g._count / total) * 1000) / 10 : 0,
    }));

    const porTipoActivo = gruposTipo.map((g) => {
      const tipo = tiposPorId.get(g.idTipoActivo);
      return {
        idTipoActivo: g.idTipoActivo,
        identificadorPadre: tipo?.identificadorPadre ?? null,
        marca: tipo?.marca ?? null,
        modelo: tipo?.modelo ?? null,
        cantidad: g._count,
        valorTotal: g._sum.valorActivo,
      };
    });

    const porCategoria = gruposCategoria.map((g) => {
      const cat = catPorId.get(g.idCategoriaActivo);
      return {
        categoria: cat?.nombreCategoria ?? null,
        cantidad: g._count,
        valorTotal: g._sum.valorActivo,
      };
    });

    return {
      total,
      porEstado,
      porTipoActivo,
      porCategoria,
      valorTotalInventario: valorTotal,
    };
  }

  // ─── SOLICITUDES ─────────────────────────────────────────────

  async solicitudes(filtros: FiltrosEstadisticasDto) {
    const { desde, hasta } = this.resolverPeriodo(filtros);
    const whereBase: Record<string, unknown> = {
      fechaSolicitud: { gte: desde, lte: hasta },
    };

    const [porEstadoGrupos, porTipoGrupos, todasResueltas, pendientes, todas] = await Promise.all([
      this.prisma.solicitud.groupBy({
        by: ['estadoSolicitud'],
        where: whereBase,
        _count: true,
      }),
      this.prisma.solicitud.groupBy({
        by: ['tipoSolicitud', 'estadoSolicitud'],
        where: whereBase,
        _count: true,
      }),
      this.prisma.solicitud.findMany({
        where: {
          ...whereBase,
          estadoSolicitud: { in: [EstadoSolicitud.APROBADA, EstadoSolicitud.RECHAZADA] },
        },
        select: { fechaSolicitud: true, fechaRespuesta: true, estadoSolicitud: true, tipoSolicitud: true },
      }),
      this.prisma.solicitud.findMany({
        where: { ...whereBase, estadoSolicitud: EstadoSolicitud.PENDIENTE },
        include: {
          activo: { include: { tipoActivo: true } },
          usuarioSolicita: { select: { email: true } },
        },
        orderBy: { fechaSolicitud: 'asc' },
      }),
      this.prisma.solicitud.findMany({
        where: whereBase,
        select: { id: true, tipoSolicitud: true, estadoSolicitud: true, fechaSolicitud: true },
      }),
    ]);

    const porEstado: Record<string, number> = {};
    for (const g of porEstadoGrupos) {
      porEstado[g.estadoSolicitud] = g._count;
    }

    const porTipo: Record<string, { total: number; pendientes: number; aprobadas: number; rechazadas: number }> = {};
    for (const g of porTipoGrupos) {
      if (!porTipo[g.tipoSolicitud]) {
        porTipo[g.tipoSolicitud] = { total: 0, pendientes: 0, aprobadas: 0, rechazadas: 0 };
      }
      porTipo[g.tipoSolicitud].total += g._count;
      if (g.estadoSolicitud === 'PENDIENTE') porTipo[g.tipoSolicitud].pendientes = g._count;
      if (g.estadoSolicitud === 'APROBADA') porTipo[g.tipoSolicitud].aprobadas = g._count;
      if (g.estadoSolicitud === 'RECHAZADA') porTipo[g.tipoSolicitud].rechazadas = g._count;
    }

    let tiempoPromedioResolucionDias = 0;
    const conResolucion = todasResueltas.filter((s) => s.fechaRespuesta);
    if (conResolucion.length > 0) {
      const totalDias = conResolucion.reduce((sum, s) => {
        const diff = s.fechaRespuesta!.getTime() - s.fechaSolicitud.getTime();
        return sum + diff / 86_400_000;
      }, 0);
      tiempoPromedioResolucionDias = Math.round((totalDias / conResolucion.length) * 10) / 10;
    }

    let valorTotalDescuentosAprobados: number | null = null;
    try {
      const descuentosAprobados = await this.prisma.solicitud.findMany({
        where: {
          ...whereBase,
          tipoSolicitud: TipoSolicitud.DESCUENTO,
          estadoSolicitud: EstadoSolicitud.APROBADA,
        },
        select: { activo: { select: { valorDescuento: true } } },
      });
      const valores = descuentosAprobados
        .map((s) => s.activo.valorDescuento)
        .filter((v): v is NonNullable<typeof v> => v !== null);
      if (valores.length > 0) {
        valorTotalDescuentosAprobados = valores.reduce((sum, v) => sum + Number(v), 0);
      }
    } catch {
      this.logger.warn('No se pudo calcular valorTotalDescuentosAprobados');
    }

    const tendenciaMap = new Map<string, { bajas: number; descuentos: number; aprobadas: number; rechazadas: number }>();
    for (const s of todas) {
      const key = this.mesKey(s.fechaSolicitud);
      if (!tendenciaMap.has(key)) {
        tendenciaMap.set(key, { bajas: 0, descuentos: 0, aprobadas: 0, rechazadas: 0 });
      }
      const entry = tendenciaMap.get(key)!;
      if (s.tipoSolicitud === TipoSolicitud.BAJA) entry.bajas++;
      if (s.tipoSolicitud === TipoSolicitud.DESCUENTO) entry.descuentos++;
      if (s.estadoSolicitud === EstadoSolicitud.APROBADA) entry.aprobadas++;
      if (s.estadoSolicitud === EstadoSolicitud.RECHAZADA) entry.rechazadas++;
    }
    const tendenciaMensual = Array.from(tendenciaMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([mes, data]) => ({ mes, ...data }));

    const ahora = new Date();
    const detallePendientes = pendientes.map((s) => ({
      id: s.id,
      tipoSolicitud: s.tipoSolicitud,
      activo: {
        numeroActivo: s.activo.numeroActivo,
        marca: s.activo.tipoActivo.marca,
        modelo: s.activo.tipoActivo.modelo,
      },
      solicitante: s.usuarioSolicita.email,
      fechaSolicitud: s.fechaSolicitud.toISOString(),
      diasPendiente: Math.floor((ahora.getTime() - s.fechaSolicitud.getTime()) / 86_400_000),
      motivo: s.motivo,
    }));

    return {
      porEstado,
      porTipo,
      tendenciaMensual,
      tiempoPromedioResolucionDias,
      valorTotalDescuentosAprobados,
      detallePendientes,
    };
  }

  // ─── ASIGNACIONES ────────────────────────────────────────────

  async asignaciones(filtros: FiltrosEstadisticasDto) {
    const { desde, hasta } = this.resolverPeriodo(filtros);

    // Campaña (área) y sede del colaborador; aplica a todas las métricas de este bloque.
    const empleado = await this.sedeFiltro.empleado(filtros);
    const conEmpleado = empleado ? { empleado } : {};

    const whereAbiertas: Prisma.AsignacionWhereInput = { fechaDevolucion: null, ...conEmpleado };
    const whereCerradas: Prisma.AsignacionWhereInput = {
      fechaDevolucion: { not: null, gte: desde, lte: hasta },
      ...conEmpleado,
    };
    const whereCreadasEnPeriodo: Prisma.AsignacionWhereInput = {
      fechaAsignacion: { gte: desde, lte: hasta },
      ...conEmpleado,
    };

    const [abiertas, cerradasEnPeriodo, todasCerradas, porTipoGrupos, todasLasAsignaciones] =
      await Promise.all([
        this.prisma.asignacion.count({ where: whereAbiertas }),
        this.prisma.asignacion.count({ where: whereCerradas }),
        this.prisma.asignacion.findMany({
          where: { fechaDevolucion: { not: null }, ...conEmpleado },
          select: { fechaAsignacion: true, fechaDevolucion: true },
        }),
        this.prisma.asignacion.groupBy({
          by: ['tipoAsignacion'],
          where: whereCreadasEnPeriodo,
          _count: true,
        }),
        this.prisma.asignacion.findMany({
          where: whereCreadasEnPeriodo,
          select: { id: true, fechaAsignacion: true },
        }),
      ]);

    let duracionPromedioDias = 0;
    if (todasCerradas.length > 0) {
      const totalDias = todasCerradas.reduce((sum, a) => {
        const diff = a.fechaDevolucion!.getTime() - a.fechaAsignacion.getTime();
        return sum + diff / 86_400_000;
      }, 0);
      duracionPromedioDias = Math.round((totalDias / todasCerradas.length) * 10) / 10;
    }

    const porTipoAsignacion: Record<string, number> = { PERMANENTE: 0, TEMPORAL: 0 };
    for (const g of porTipoGrupos) {
      porTipoAsignacion[g.tipoAsignacion] = g._count;
    }

    const devolucionesPeriodo = await this.prisma.asignacion.findMany({
      where: whereCerradas,
      select: { estadoDevolucion: true },
    });
    const devoluciones = {
      sinNovedad: devolucionesPeriodo.filter((d) => d.estadoDevolucion === 'SIN_NOVEDAD').length,
      conNovedad: devolucionesPeriodo.filter((d) => d.estadoDevolucion === 'CON_NOVEDAD').length,
    };

    let porArea: { area: string; asignacionesActivas: number }[] = [];
    if (!filtros.idArea) {
      try {
        const sedeEmp = await this.sedeFiltro.empleado({ idSede: filtros.idSede });
        const areas = await this.prisma.area.findMany({
          include: {
            empleados: {
              where: { asignaciones: { some: { fechaDevolucion: null } }, ...(sedeEmp ?? {}) },
              select: { id: true },
            },
          },
        });
        porArea = areas
          .map((a) => ({ area: a.nombre, asignacionesActivas: a.empleados.length }))
          .filter((a) => a.asignacionesActivas > 0)
          .sort((a, b) => b.asignacionesActivas - a.asignacionesActivas);
      } catch {
        this.logger.warn('No se pudo calcular porArea');
      }
    }

    const tendenciaMap = new Map<string, { asignaciones: number; devoluciones: number }>();
    for (const a of todasLasAsignaciones) {
      const key = this.mesKey(a.fechaAsignacion);
      if (!tendenciaMap.has(key)) tendenciaMap.set(key, { asignaciones: 0, devoluciones: 0 });
      tendenciaMap.get(key)!.asignaciones++;
    }
    const devolucionesEnPeriodo = await this.prisma.asignacion.findMany({
      where: whereCerradas,
      select: { fechaDevolucion: true },
    });
    for (const d of devolucionesEnPeriodo) {
      const key = this.mesKey(d.fechaDevolucion!);
      if (!tendenciaMap.has(key)) tendenciaMap.set(key, { asignaciones: 0, devoluciones: 0 });
      tendenciaMap.get(key)!.devoluciones++;
    }
    const tendenciaMensual = Array.from(tendenciaMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([mes, data]) => ({ mes, ...data }));

    return {
      abiertas,
      cerradasPeriodo: cerradasEnPeriodo,
      duracionPromedioDias,
      porTipoAsignacion,
      devoluciones,
      porArea,
      tendenciaMensual,
    };
  }

  // ─── EMPLEADOS INACTIVOS ─────────────────────────────────────

  async empleadosInactivos(filtros: FiltrosEstadisticasDto = {}) {
    const filtroEmpleado = await this.sedeFiltro.empleado(filtros);
    const empleados = await this.prisma.empleado.findMany({
      where: {
        ...(filtroEmpleado ?? {}),
        estadoLaboral: EstadoLaboral.INACTIVO,
        asignaciones: { some: { fechaDevolucion: null } },
      },
      include: {
        area: true,
        asignaciones: {
          where: { fechaDevolucion: null },
          include: {
            activo: {
              include: { estado: true, tipoActivo: true },
            },
          },
        },
      },
    });

    let totalActivosPendientes = 0;
    let valorTotalPendiente: number | null = null;
    const acumuladorValor: number[] = [];
    const porAreaMap = new Map<string, { empleados: number; activosPendientes: number }>();
    const casosCriticos: Array<{
      empleado: { nombre: string | null; identificacion: string };
      area: string | null;
      diasDesdeDesactivacion: number;
      activosPendientes: number;
      valorPendiente: number | null;
    }> = [];

    const ahora = new Date();

    for (const emp of empleados) {
      const areaNombre = emp.area?.nombre ?? null;
      const activosCount = emp.asignaciones.length;
      totalActivosPendientes += activosCount;

      if (areaNombre) {
        if (!porAreaMap.has(areaNombre)) porAreaMap.set(areaNombre, { empleados: 0, activosPendientes: 0 });
        const entry = porAreaMap.get(areaNombre)!;
        entry.empleados++;
        entry.activosPendientes += activosCount;
      }

      for (const a of emp.asignaciones) {
        if (a.activo.valorActivo) acumuladorValor.push(Number(a.activo.valorActivo));
      }

      const diasDesdeDesactivacion = emp.fechaDesactivacion
        ? Math.floor((ahora.getTime() - emp.fechaDesactivacion.getTime()) / 86_400_000)
        : 0;

      if (activosCount >= 2 || diasDesdeDesactivacion > 90) {
        casosCriticos.push({
          empleado: { nombre: emp.nombre, identificacion: emp.identificacion },
          area: areaNombre,
          diasDesdeDesactivacion,
          activosPendientes: activosCount,
          valorPendiente: null,
        });
      }
    }

    if (acumuladorValor.length > 0) {
      valorTotalPendiente = acumuladorValor.reduce((s, v) => s + v, 0);
    }

    const diasPromedioDesdeDesactivacion =
      empleados.length > 0
        ? Math.round(
            (empleados.reduce((sum, e) => {
              if (!e.fechaDesactivacion) return sum;
              return sum + (ahora.getTime() - e.fechaDesactivacion.getTime()) / 86_400_000;
            }, 0) /
              empleados.length) *
              10,
          ) / 10
        : 0;

    return {
      totalEmpleadosInactivosConActivos: empleados.length,
      totalActivosPendientes,
      valorTotalPendiente,
      porArea: Array.from(porAreaMap.entries())
        .map(([area, data]) => ({ area, ...data }))
        .sort((a, b) => b.activosPendientes - a.activosPendientes),
      diasPromedioDesdeDesactivacion,
      casosCriticos: casosCriticos
        .sort((a, b) => b.diasDesdeDesactivacion - a.diasDesdeDesactivacion)
        .slice(0, 10),
    };
  }

  // ─── GARANTÍAS ───────────────────────────────────────────────

  async garantias(filtros: FiltrosEstadisticasDto) {
    const ahora = new Date();
    const en30Dias = new Date(ahora.getTime() + 30 * 86_400_000);
    const en60Dias = new Date(ahora.getTime() + 60 * 86_400_000);
    const en90Dias = new Date(ahora.getTime() + 90 * 86_400_000);

    const whereBase: Record<string, unknown> = {};
    if (filtros.idCategoriaActivo) whereBase.idCategoriaActivo = filtros.idCategoriaActivo;
    if (filtros.idTipoActivo) whereBase.idTipoActivo = filtros.idTipoActivo;

    const [activas, vencenEn30, vencenEn60, vencenEn90] = await Promise.all([
      this.prisma.activo.count({
        where: {
          ...whereBase,
          loteCompra: { fechaFinGarantia: { gte: ahora } },
        },
      }),
      this.prisma.activo.count({
        where: {
          ...whereBase,
          loteCompra: { fechaFinGarantia: { gte: ahora, lte: en30Dias } },
        },
      }),
      this.prisma.activo.count({
        where: {
          ...whereBase,
          loteCompra: { fechaFinGarantia: { gte: ahora, lte: en60Dias } },
        },
      }),
      this.prisma.activo.count({
        where: {
          ...whereBase,
          loteCompra: { fechaFinGarantia: { gte: ahora, lte: en90Dias } },
        },
      }),
    ]);

    const proximas = await this.prisma.activo.findMany({
      where: {
        ...whereBase,
        loteCompra: { fechaFinGarantia: { gte: ahora, lte: en90Dias } },
      },
      include: {
        tipoActivo: { select: { marca: true } },
        loteCompra: {
          include: { proveedor: { select: { nombre: true } } },
        },
      },
      take: 10,
    });

    const proximasAVencer = proximas.map((a) => ({
      numeroActivo: a.numeroActivo,
      marca: a.tipoActivo.marca,
      fechaFinGarantia: a.loteCompra?.fechaFinGarantia?.toISOString() ?? null,
      diasRestantes: a.loteCompra?.fechaFinGarantia
        ? Math.floor((a.loteCompra.fechaFinGarantia.getTime() - ahora.getTime()) / 86_400_000)
        : null,
      loteCompra: a.loteCompra
        ? {
            proveedor: a.loteCompra.proveedor?.nombre ?? null,
            numeroFactura: a.loteCompra.numeroFactura,
          }
        : null,
    }));

    const activosGarantia = await this.prisma.activo.findMany({
      where: {
        ...whereBase,
        loteCompra: { fechaFinGarantia: { gte: ahora } },
      },
      select: { idTipoActivo: true },
    });
    const tiposIds = [...new Set(activosGarantia.map((a) => a.idTipoActivo))];
    const tipos = await this.prisma.tipoActivo.findMany({ where: { id: { in: tiposIds } } });
    const tiposPorId = new Map(tipos.map((t) => [t.id, t]));
    const conteoPorTipo = new Map<number, number>();
    for (const a of activosGarantia) {
      conteoPorTipo.set(a.idTipoActivo, (conteoPorTipo.get(a.idTipoActivo) ?? 0) + 1);
    }
    const porTipoActivo = Array.from(conteoPorTipo.entries()).map(([id, cantidad]) => ({
      idTipoActivo: id,
      identificadorPadre: tiposPorId.get(id)?.identificadorPadre ?? null,
      activas: cantidad,
      vencenEn30Dias: 0,
    }));

    return {
      activas,
      vencenEn30Dias: vencenEn30,
      vencenEn60Dias: vencenEn60,
      vencenEn90Dias: vencenEn90,
      porTipoActivo,
      proximasAVencer,
    };
  }

  // ─── ACTAS ───────────────────────────────────────────────────

  async actas(filtros: FiltrosEstadisticasDto) {
    const { desde, hasta } = this.resolverPeriodo(filtros);
    const textosSede = filtros.idSede ? await this.sedeFiltro.textos(filtros.idSede) : undefined;
    const whereBase: Prisma.ActaDocumentoWhereInput = {
      fecha: { gte: desde, lte: hasta },
      ...(textosSede ? { OR: textosSede.map((t) => ({ sede: { equals: t, mode: 'insensitive' as const } })) } : {}),
    };

    const [total, porEstadoGrupos, porOperacionGrupos, porTipoActivoGrupos, porSedeGrupos, todas] =
      await Promise.all([
        this.prisma.actaDocumento.count({ where: whereBase }),
        this.prisma.actaDocumento.groupBy({
          by: ['estado'],
          where: whereBase,
          _count: true,
        }),
        this.prisma.actaDocumento.groupBy({
          by: ['tipoOperacion'],
          where: whereBase,
          _count: true,
        }),
        this.prisma.actaDocumento.groupBy({
          by: ['tipoActivo'],
          where: whereBase,
          _count: true,
        }),
        this.prisma.actaDocumento.groupBy({
          by: ['sede'],
          where: whereBase,
          _count: true,
        }),
        this.prisma.actaDocumento.findMany({
          where: whereBase,
          select: { fecha: true, estado: true },
        }),
      ]);

    const porEstado: Record<string, number> = {};
    for (const g of porEstadoGrupos) {
      porEstado[g.estado] = g._count;
    }

    const porTipoOperacion: Record<string, number> = {};
    for (const g of porOperacionGrupos) {
      porTipoOperacion[g.tipoOperacion] = g._count;
    }

    const porTipoActivo: Record<string, number> = {};
    for (const g of porTipoActivoGrupos) {
      porTipoActivo[g.tipoActivo] = g._count;
    }

    const porSede = porSedeGrupos
      .map((g) => ({ sede: g.sede, cantidad: g._count }))
      .sort((a, b) => b.cantidad - a.cantidad);

    const errores = porEstado['ERROR'] ?? 0;
    const tasaExito = total > 0 ? Math.round(((total - errores) / total) * 1000) / 10 : 100;

    const tendenciaMap = new Map<string, { generadas: number; errores: number }>();
    for (const a of todas) {
      const key = this.mesKey(a.fecha);
      if (!tendenciaMap.has(key)) tendenciaMap.set(key, { generadas: 0, errores: 0 });
      const entry = tendenciaMap.get(key)!;
      entry.generadas++;
      if (a.estado === 'ERROR') entry.errores++;
    }
    const tendenciaMensual = Array.from(tendenciaMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([mes, data]) => ({ mes, ...data }));

    return {
      totalGeneradas: total,
      porEstado,
      tasaExito,
      porTipoOperacion,
      porTipoActivo,
      porSede,
      tendenciaMensual,
    };
  }
}
