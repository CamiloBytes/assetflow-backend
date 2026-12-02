import { Injectable, Logger } from '@nestjs/common';
import { EstadoActivo, EstadoLaboral, EstadoSolicitud, Prisma, TipoSolicitud } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { FiltrosEstadisticasDto } from './dto/filtros-estadisticas.dto';
import { SedeFiltroService } from './sede-filtro.service';
import {
  DIA_MS,
  acumularPorMes,
  contarPor,
  diasEntre,
  fechaISO,
  mesesOrdenados,
  porcentaje,
  promedio,
  redondear,
  resolverPeriodo,
} from './utils/calculos.util';

@Injectable()
export class EstadisticasService {
  private readonly logger = new Logger(EstadisticasService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly sedeFiltro: SedeFiltroService,
  ) {}

  // ─── DASHBOARD ───────────────────────────────────────────────

  async dashboard(filtros: FiltrosEstadisticasDto) {
    const { desde, hasta } = resolverPeriodo(filtros);

    try {
      const [inventario, solicitudes, asignaciones, empleadosInactivos, garantias, actas] = await Promise.all([
        this.inventario(filtros),
        this.solicitudes(filtros),
        this.asignaciones(filtros),
        this.empleadosInactivos(filtros),
        this.garantias(filtros),
        this.actas(filtros),
      ]);
      const enEstado = (estado: EstadoActivo) => inventario.porEstado.find((e) => e.estado === estado)?.cantidad ?? 0;
      const aprobadas = solicitudes.porEstado.APROBADA ?? 0;
      const rechazadas = solicitudes.porEstado.RECHAZADA ?? 0;

      return {
        periodo: { desde: fechaISO(desde), hasta: fechaISO(hasta) },
        inventario: {
          total: inventario.total,
          reservadosTraslado: enEstado(EstadoActivo.RESERVADO_TRASLADO),
          enTransito: enEstado(EstadoActivo.EN_TRANSITO),
          disponibles: enEstado(EstadoActivo.DISPONIBLE),
          asignados: enEstado(EstadoActivo.ASIGNADO),
          enGarantia: enEstado(EstadoActivo.EN_GARANTIA),
          dadosDeBaja: enEstado(EstadoActivo.DADO_DE_BAJA),
          valorTotal: inventario.valorTotalInventario,
        },
        solicitudes: {
          descuentos: {
            // Concretados: aprobación final (APROBADA, que en los de dos niveles ya pasó por el nivel 1)
            // con la decisión tomada dentro del periodo.
            generados: solicitudes.descuentos.concretados,
            enProceso: solicitudes.descuentos.enProceso,
            rechazadas: solicitudes.descuentos.rechazados,
          },
          pendientes: {
            bajas: solicitudes.porTipo.BAJA?.pendientes ?? 0,
            descuentos: solicitudes.porTipo.DESCUENTO?.pendientes ?? 0,
          },
          resueltasPeriodo: { aprobadas, rechazadas },
          tasaAprobacion: porcentaje(aprobadas, aprobadas + rechazadas),
          tiempoPromedioResolucionDias: solicitudes.tiempoPromedioResolucionDias,
        },
        asignaciones: {
          abiertas: asignaciones.abiertas,
          realizadasPeriodo: asignaciones.realizadasPeriodo,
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
        actas: { generadasPeriodo: actas.totalGeneradas, tasaExito: actas.tasaExito, porTipoOperacion: actas.porTipoOperacion, conDescuento: actas.conDescuento },
      };
    } catch (error) {
      this.logger.error('Dashboard failed', error);
      throw error;
    }
  }

  // ─── INVENTARIO ──────────────────────────────────────────────

  async inventario(filtros: FiltrosEstadisticasDto) {
    const where: Prisma.ActivoWhereInput = filtros.scopeActivo ? { AND: [filtros.scopeActivo] } : {};
    if (filtros.idCategoriaActivo) where.idCategoriaActivo = filtros.idCategoriaActivo;
    if (filtros.idTipoActivo) where.idTipoActivo = filtros.idTipoActivo;
    if (filtros.idSede) where.idSede = filtros.idSede;

    const [total, gruposEstado, gruposTipo, gruposCategoria, valorTotal, estados] = await Promise.all([
      this.prisma.activo.count({ where }),
      this.prisma.activo.groupBy({ by: ['idEstado'], where, _count: true }),
      this.prisma.activo.groupBy({ by: ['idTipoActivo'], where, _count: true, _sum: { valorActivo: true } }),
      this.prisma.activo.groupBy({ by: ['idCategoriaActivo'], where, _count: true, _sum: { valorActivo: true } }),
      this.prisma.activo.aggregate({ where, _sum: { valorActivo: true } }).then((r) => r._sum.valorActivo),
      this.prisma.estado.findMany(),
    ]);
    const [tipos, categorias] = await Promise.all([
      this.prisma.tipoActivo.findMany({ where: { id: { in: gruposTipo.map((g) => g.idTipoActivo) } }, include: { categoria: true } }),
      this.prisma.categoriaActivo.findMany({ where: { id: { in: gruposCategoria.map((g) => g.idCategoriaActivo) } } }),
    ]);
    const nombreEstado = new Map(estados.map((e) => [e.id, e.nombreEstado]));
    const tipoPorId = new Map(tipos.map((t) => [t.id, t]));
    const categoriaPorId = new Map(categorias.map((c) => [c.id, c]));

    return {
      total,
      porEstado: gruposEstado.map((g) => ({
        estado: nombreEstado.get(g.idEstado) ?? `ESTADO_${g.idEstado}`,
        cantidad: g._count,
        porcentaje: porcentaje(g._count, total),
      })),
      porTipoActivo: gruposTipo.map((g) => {
        const tipo = tipoPorId.get(g.idTipoActivo);
        return {
          idTipoActivo: g.idTipoActivo,
          identificadorPadre: tipo?.identificadorPadre ?? null,
          marca: tipo?.marca ?? null,
          modelo: tipo?.modelo ?? null,
          categoria: tipo?.categoria?.nombreCategoria ?? null,
          cantidad: g._count,
          valorTotal: g._sum.valorActivo,
        };
      }),
      porCategoria: gruposCategoria.map((g) => ({
        categoria: categoriaPorId.get(g.idCategoriaActivo)?.nombreCategoria ?? null,
        cantidad: g._count,
        valorTotal: g._sum.valorActivo,
      })),
      valorTotalInventario: valorTotal,
    };
  }

  // ─── SOLICITUDES ─────────────────────────────────────────────

  async solicitudes(filtros: FiltrosEstadisticasDto) {
    const { desde, hasta } = resolverPeriodo(filtros);
    const whereBase: Prisma.SolicitudWhereInput = { ...(filtros.scopeActivo ? { activo: filtros.scopeActivo } : {}), fechaSolicitud: { gte: desde, lte: hasta } };

    const [todas, pendientes, descuentosAprobados, descuentosConcretados] = await Promise.all([
      this.prisma.solicitud.findMany({
        where: whereBase,
        select: { tipoSolicitud: true, estadoSolicitud: true, fechaSolicitud: true, fechaRespuesta: true },
      }),
      this.prisma.solicitud.findMany({
        where: { ...whereBase, estadoSolicitud: EstadoSolicitud.PENDIENTE },
        include: { activo: { include: { tipoActivo: true } }, usuarioSolicita: { select: { email: true } } },
        orderBy: { fechaSolicitud: 'asc' },
      }),
      this.prisma.solicitud
        .findMany({
          where: { ...whereBase, tipoSolicitud: TipoSolicitud.DESCUENTO, estadoSolicitud: EstadoSolicitud.APROBADA },
          select: { activo: { select: { valorDescuento: true } } },
        })
        .catch(() => {
          this.logger.warn('No se pudo calcular valorTotalDescuentosAprobados');
          return [];
        }),
      this.prisma.solicitud.count({
        where: {
          ...(filtros.scopeActivo ? { activo: filtros.scopeActivo } : {}),
          tipoSolicitud: TipoSolicitud.DESCUENTO,
          estadoSolicitud: EstadoSolicitud.APROBADA,
          fechaRespuesta: { gte: desde, lte: hasta },
        },
      }),
    ]);
    const descuentosDelPeriodo = todas.filter((s) => s.tipoSolicitud === TipoSolicitud.DESCUENTO);

    const porTipo: Record<string, { total: number; pendientes: number; aprobadas: number; rechazadas: number }> = {};
    for (const s of todas) {
      const t = (porTipo[s.tipoSolicitud] ??= { total: 0, pendientes: 0, aprobadas: 0, rechazadas: 0 });
      t.total++;
      if (s.estadoSolicitud === EstadoSolicitud.PENDIENTE) t.pendientes++;
      if (s.estadoSolicitud === EstadoSolicitud.APROBADA) t.aprobadas++;
      if (s.estadoSolicitud === EstadoSolicitud.RECHAZADA) t.rechazadas++;
    }

    const diasResolucion = todas
      .filter((s) => s.fechaRespuesta && (s.estadoSolicitud === EstadoSolicitud.APROBADA || s.estadoSolicitud === EstadoSolicitud.RECHAZADA))
      .map((s) => diasEntre(s.fechaSolicitud, s.fechaRespuesta!));

    const valoresDescuento = descuentosAprobados.map((s) => s.activo.valorDescuento).filter((v) => v !== null);
    const tendencia = acumularPorMes(
      new Map<string, { bajas: number; descuentos: number; aprobadas: number; rechazadas: number }>(),
      todas,
      (s) => s.fechaSolicitud,
      () => ({ bajas: 0, descuentos: 0, aprobadas: 0, rechazadas: 0 }),
      (m, s) => {
        if (s.tipoSolicitud === TipoSolicitud.BAJA) m.bajas++;
        if (s.tipoSolicitud === TipoSolicitud.DESCUENTO) m.descuentos++;
        if (s.estadoSolicitud === EstadoSolicitud.APROBADA) m.aprobadas++;
        if (s.estadoSolicitud === EstadoSolicitud.RECHAZADA) m.rechazadas++;
      },
    );

    const ahora = new Date();
    return {
      descuentos: {
        concretados: descuentosConcretados,
        enProceso: descuentosDelPeriodo.filter((s) => s.estadoSolicitud === EstadoSolicitud.PENDIENTE || s.estadoSolicitud === EstadoSolicitud.APROBADA_NIVEL_1).length,
        rechazados: descuentosDelPeriodo.filter((s) => s.estadoSolicitud === EstadoSolicitud.RECHAZADA).length,
      },
      porEstado: contarPor(todas, (s) => s.estadoSolicitud),
      porTipo,
      tendenciaMensual: mesesOrdenados(tendencia),
      tiempoPromedioResolucionDias: redondear(promedio(diasResolucion)),
      valorTotalDescuentosAprobados: valoresDescuento.length ? valoresDescuento.reduce((sum, v) => sum + Number(v), 0) : null,
      detallePendientes: pendientes.map((s) => ({
        id: s.id,
        tipoSolicitud: s.tipoSolicitud,
        activo: { numeroActivo: s.activo.numeroActivo, marca: s.activo.tipoActivo.marca, modelo: s.activo.tipoActivo.modelo },
        solicitante: s.usuarioSolicita.email,
        fechaSolicitud: s.fechaSolicitud.toISOString(),
        diasPendiente: Math.floor(diasEntre(s.fechaSolicitud, ahora)),
        motivo: s.motivo,
      })),
    };
  }

  /**
   * Filtro sobre el ACTIVO asignado (sede, categoría, tipo). La sede sale de `Activo.idSede` (FK), no del
   * texto `Empleado.sede`, que puede venir vacío; así asignaciones coincide con inventario.
   */
  private async filtroActivo(filtros: FiltrosEstadisticasDto): Promise<Prisma.ActivoWhereInput | undefined> {
    if (filtros.idSede) await this.sedeFiltro.textos(filtros.idSede); // 404 si la sede no existe
    const where: Prisma.ActivoWhereInput = filtros.scopeActivo ? { AND: [filtros.scopeActivo] } : {};
    if (filtros.idSede) where.idSede = filtros.idSede;
    if (filtros.idCategoriaActivo) where.idCategoriaActivo = filtros.idCategoriaActivo;
    if (filtros.idTipoActivo) where.idTipoActivo = filtros.idTipoActivo;
    return Object.keys(where).length ? where : undefined;
  }

  // ─── ASIGNACIONES ────────────────────────────────────────────

  async asignaciones(filtros: FiltrosEstadisticasDto) {
    const { desde, hasta } = resolverPeriodo(filtros);
    const activo = await this.filtroActivo(filtros);
    const empleado = await this.sedeFiltro.empleado({ idArea: filtros.idArea });
    const conEmpleado = { ...(empleado ? { empleado } : {}), ...(activo ? { activo } : {}) };
    const whereCerradas: Prisma.AsignacionWhereInput = { fechaDevolucion: { not: null, gte: desde, lte: hasta }, ...conEmpleado };

    const [abiertas, todasCerradas, cerradasPeriodo, creadasPeriodo, porArea] = await Promise.all([
      this.prisma.asignacion.count({ where: { fechaDevolucion: null, ...conEmpleado } }),
      this.prisma.asignacion.findMany({
        where: { fechaDevolucion: { not: null }, ...conEmpleado },
        select: { fechaAsignacion: true, fechaDevolucion: true },
      }),
      this.prisma.asignacion.findMany({ where: whereCerradas, select: { fechaDevolucion: true, estadoDevolucion: true } }),
      this.prisma.asignacion.findMany({
        where: { fechaAsignacion: { gte: desde, lte: hasta }, ...conEmpleado },
        select: { fechaAsignacion: true, tipoAsignacion: true },
      }),
      filtros.idArea ? Promise.resolve([]) : this.asignacionesActivasPorArea(activo),
    ]);

    const tipos = contarPor(creadasPeriodo, (a) => a.tipoAsignacion);
    const tendencia = new Map<string, { asignaciones: number; devoluciones: number }>();
    const crear = () => ({ asignaciones: 0, devoluciones: 0 });
    acumularPorMes(tendencia, creadasPeriodo, (a) => a.fechaAsignacion, crear, (m) => m.asignaciones++);
    acumularPorMes(tendencia, cerradasPeriodo, (d) => d.fechaDevolucion!, crear, (m) => m.devoluciones++);

    return {
      abiertas,
      realizadasPeriodo: creadasPeriodo.length,
      cerradasPeriodo: cerradasPeriodo.length,
      duracionPromedioDias: redondear(promedio(todasCerradas.map((a) => diasEntre(a.fechaAsignacion, a.fechaDevolucion!)))),
      porTipoAsignacion: { PERMANENTE: tipos.PERMANENTE ?? 0, TEMPORAL: tipos.TEMPORAL ?? 0 },
      devoluciones: {
        sinNovedad: cerradasPeriodo.filter((d) => d.estadoDevolucion === 'SIN_NOVEDAD').length,
        conNovedad: cerradasPeriodo.filter((d) => d.estadoDevolucion === 'CON_NOVEDAD').length,
      },
      porArea,
      tendenciaMensual: mesesOrdenados(tendencia),
    };
  }

  private async asignacionesActivasPorArea(activo?: Prisma.ActivoWhereInput) {
    try {
      const areas = await this.prisma.area.findMany({
        include: {
          empleados: { where: { asignaciones: { some: { fechaDevolucion: null, ...(activo ? { activo } : {}) } } }, select: { id: true } },
        },
      });
      return areas
        .map((a) => ({ area: a.nombre, asignacionesActivas: a.empleados.length }))
        .filter((a) => a.asignacionesActivas > 0)
        .sort((a, b) => b.asignacionesActivas - a.asignacionesActivas);
    } catch {
      this.logger.warn('No se pudo calcular porArea');
      return [];
    }
  }

  // ─── EMPLEADOS INACTIVOS ─────────────────────────────────────

  async empleadosInactivos(filtros: FiltrosEstadisticasDto = {}) {
    const activo = await this.filtroActivo(filtros);
    const filtroEmpleado = await this.sedeFiltro.empleado({ idArea: filtros.idArea });
    const abierta: Prisma.AsignacionWhereInput = { fechaDevolucion: null, ...(activo ? { activo } : {}) };
    const empleados = await this.prisma.empleado.findMany({
      where: { ...(filtroEmpleado ?? {}), estadoLaboral: EstadoLaboral.INACTIVO, asignaciones: { some: abierta } },
      include: {
        area: true,
        asignaciones: { where: abierta, include: { activo: { include: { estado: true, tipoActivo: true } } } },
      },
    });

    const ahora = new Date();
    const porArea = new Map<string, { empleados: number; activosPendientes: number }>();
    const casosCriticos: Array<{
      empleado: { nombre: string | null; identificacion: string };
      area: string | null;
      diasDesdeDesactivacion: number;
      activosPendientes: number;
      valorPendiente: number | null;
    }> = [];
    let totalActivosPendientes = 0;
    const valores: number[] = [];
    const diasDesactivado = (e: (typeof empleados)[number]) => (e.fechaDesactivacion ? diasEntre(e.fechaDesactivacion, ahora) : 0);

    for (const emp of empleados) {
      const area = emp.area?.nombre ?? null;
      const pendientes = emp.asignaciones.length;
      totalActivosPendientes += pendientes;

      if (area) {
        const fila = porArea.get(area) ?? { empleados: 0, activosPendientes: 0 };
        fila.empleados++;
        fila.activosPendientes += pendientes;
        porArea.set(area, fila);
      }
      for (const a of emp.asignaciones) if (a.activo.valorActivo) valores.push(Number(a.activo.valorActivo));

      const dias = Math.floor(diasDesactivado(emp));
      if (pendientes >= 2 || dias > 90) {
        casosCriticos.push({
          empleado: { nombre: emp.nombre, identificacion: emp.identificacion },
          area,
          diasDesdeDesactivacion: dias,
          activosPendientes: pendientes,
          valorPendiente: null,
        });
      }
    }

    return {
      totalEmpleadosInactivosConActivos: empleados.length,
      totalActivosPendientes,
      valorTotalPendiente: valores.length ? valores.reduce((s, v) => s + v, 0) : null,
      porArea: [...porArea.entries()].map(([area, data]) => ({ area, ...data })).sort((a, b) => b.activosPendientes - a.activosPendientes),
      diasPromedioDesdeDesactivacion: redondear(promedio(empleados.map(diasDesactivado))),
      casosCriticos: casosCriticos.sort((a, b) => b.diasDesdeDesactivacion - a.diasDesdeDesactivacion),
    };
  }

  // ─── GARANTÍAS ───────────────────────────────────────────────

  async garantias(filtros: FiltrosEstadisticasDto) {
    const ahora = new Date();
    const enDias = (dias: number) => new Date(ahora.getTime() + dias * DIA_MS);
    const whereBase: Prisma.ActivoWhereInput = filtros.scopeActivo ? { AND: [filtros.scopeActivo] } : {};
    if (filtros.idCategoriaActivo) whereBase.idCategoriaActivo = filtros.idCategoriaActivo;
    if (filtros.idTipoActivo) whereBase.idTipoActivo = filtros.idTipoActivo;
    if (filtros.idSede) whereBase.idSede = filtros.idSede;
    const conGarantiaHasta = (limite?: Date): Prisma.ActivoWhereInput => ({
      ...whereBase,
      loteCompra: { fechaFinGarantia: { gte: ahora, ...(limite ? { lte: limite } : {}) } },
    });

    const [activas, vencenEn30, vencenEn60, vencenEn90, proximas, gruposTipo] = await Promise.all([
      this.prisma.activo.count({ where: conGarantiaHasta() }),
      this.prisma.activo.count({ where: conGarantiaHasta(enDias(30)) }),
      this.prisma.activo.count({ where: conGarantiaHasta(enDias(60)) }),
      this.prisma.activo.count({ where: conGarantiaHasta(enDias(90)) }),
      this.prisma.activo.findMany({
        where: conGarantiaHasta(enDias(90)),
        include: { tipoActivo: { select: { marca: true } }, loteCompra: { include: { proveedor: { select: { nombre: true } } } } },
      }),
      this.prisma.activo.groupBy({ by: ['idTipoActivo'], where: conGarantiaHasta(), _count: true }),
    ]);
    const tipos = await this.prisma.tipoActivo.findMany({ where: { id: { in: gruposTipo.map((g) => g.idTipoActivo) } } });
    const identificadorPorTipo = new Map(tipos.map((t) => [t.id, t.identificadorPadre]));

    return {
      activas,
      vencenEn30Dias: vencenEn30,
      vencenEn60Dias: vencenEn60,
      vencenEn90Dias: vencenEn90,
      porTipoActivo: gruposTipo.map((g) => ({
        idTipoActivo: g.idTipoActivo,
        identificadorPadre: identificadorPorTipo.get(g.idTipoActivo) ?? null,
        activas: g._count,
        vencenEn30Dias: 0,
      })),
      proximasAVencer: proximas.map((a) => {
        const fin = a.loteCompra?.fechaFinGarantia;
        return {
          numeroActivo: a.numeroActivo,
          marca: a.tipoActivo.marca,
          fechaFinGarantia: fin?.toISOString() ?? null,
          diasRestantes: fin ? Math.floor(diasEntre(ahora, fin)) : null,
          loteCompra: a.loteCompra
            ? { proveedor: a.loteCompra.proveedor?.nombre ?? null, numeroFactura: a.loteCompra.numeroFactura }
            : null,
        };
      }),
    };
  }

  // ─── ACTAS ───────────────────────────────────────────────────

  async actas(filtros: FiltrosEstadisticasDto) {
    const { desde, hasta } = resolverPeriodo(filtros);
    const textosSede = filtros.idSede ? await this.sedeFiltro.textos(filtros.idSede) : undefined;
    const actas = await this.prisma.actaDocumento.findMany({
      where: {
        fecha: { gte: desde, lte: hasta },
        ...(textosSede ? { OR: textosSede.map((t) => ({ sede: { equals: t, mode: 'insensitive' as const } })) } : {}),
      },
      select: { fecha: true, estado: true, tipoOperacion: true, tipoActivo: true, sede: true, idRegistro: true },
    });
    const devoluciones = actas.filter((a) => a.tipoOperacion === 'DEVOLUCION');
    const origenes = devoluciones.length
      ? await this.prisma.solicitud.findMany({
          where: { tipoSolicitud: TipoSolicitud.DESCUENTO, idAsignacionOrigen: { in: devoluciones.map((a) => a.idRegistro) } },
          select: { idAsignacionOrigen: true },
        })
      : [];
    const idsConDescuento = new Set(origenes.map((o) => o.idAsignacionOrigen));
    const conDescuento = devoluciones.filter((a) => idsConDescuento.has(a.idRegistro)).length;

    const total = actas.length;
    const porEstado = contarPor(actas, (a) => a.estado);
    const errores = porEstado['ERROR'] ?? 0;
    const tendencia = acumularPorMes(
      new Map<string, { generadas: number; errores: number }>(),
      actas,
      (a) => a.fecha,
      () => ({ generadas: 0, errores: 0 }),
      (m, a) => {
        m.generadas++;
        if (a.estado === 'ERROR') m.errores++;
      },
    );

    return {
      totalGeneradas: total,
      conDescuento,
      porEstado,
      tasaExito: total > 0 ? redondear(((total - errores) / total) * 100) : 100,
      porTipoOperacion: contarPor(actas, (a) => a.tipoOperacion),
      porTipoActivo: contarPor(actas, (a) => a.tipoActivo),
      porSede: Object.entries(contarPor(actas, (a) => a.sede))
        .map(([sede, cantidad]) => ({ sede, cantidad }))
        .sort((a, b) => b.cantidad - a.cantidad),
      tendenciaMensual: mesesOrdenados(tendencia),
    };
  }
}
