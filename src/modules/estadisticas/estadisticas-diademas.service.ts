import { Injectable } from '@nestjs/common';
import { EstadoActivo, EstadoDevolucion, EstadoLaboral, Prisma } from '@prisma/client';
import { CATEGORIA_DIADEMA_ID } from '../../common/constants/categorias-activo.constant';
import { PrismaService } from '../../prisma/prisma.service';
import { FiltrosDiademasDto } from './dto/filtros-diademas.dto';
import { SedeFiltroService } from './sede-filtro.service';

const MESES_HISTORICO_DEFAULT = 6;
const MARGEN_PCT_DEFAULT = 10;
const DIAS_RETIRADOS_DEFAULT = 180;
const SIN_CAMPANA = 'SIN CAMPAÑA';

const redondear = (n: number, decimales = 1) => {
  const f = 10 ** decimales;
  return Math.round(n * f) / f;
};

export function mesKey(fecha: Date): string {
  return `${fecha.getFullYear()}-${String(fecha.getMonth() + 1).padStart(2, '0')}`;
}

/** Claves 'YYYY-MM' de los `n` meses completos anteriores al mes de `ahora` (más antiguo primero). */
export function mesesCompletosPrevios(ahora: Date, n: number): string[] {
  const claves: string[] = [];
  for (let i = n; i >= 1; i--) claves.push(mesKey(new Date(ahora.getFullYear(), ahora.getMonth() - i, 1)));
  return claves;
}

export interface EntradaCompra {
  /** Asignaciones nuevas por mes (promedio de los meses completos analizados). */
  demandaMensual: number;
  /** Diademas que vuelven al stock reutilizables por mes (devoluciones SIN_NOVEDAD, promedio). */
  reutilizablesMensual: number;
  /** Diademas disponibles hoy. Si no aplica (filtro por sede, el stock no tiene sede) va en 0. */
  disponibles: number;
  margenPct: number;
  /** Horizonte en meses: 1 = próximo mes, 6 = próximo semestre. */
  meses: number;
}

/**
 * Unidades a comprar para cubrir `meses`:
 *   necesidad = demanda × meses × (1 + margen)
 *   oferta    = disponibles + reutilizables × meses     (lo que ya tenemos o va a volver al stock)
 *   comprar   = max(0, ceil(necesidad − oferta))
 */
export function calcularCompra(e: EntradaCompra) {
  const demandaProyectada = e.demandaMensual * e.meses;
  const necesidad = demandaProyectada * (1 + e.margenPct / 100);
  const oferta = e.disponibles + e.reutilizablesMensual * e.meses;
  return {
    demandaProyectada: redondear(demandaProyectada),
    necesidadConMargen: redondear(necesidad),
    ofertaEstimada: redondear(oferta),
    unidadesRecomendadas: Math.max(0, Math.ceil(necesidad - oferta - 1e-9)),
  };
}

@Injectable()
export class EstadisticasDiademasService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sedeFiltro: SedeFiltroService,
  ) {}

  private async sedeInfo(idSede?: number) {
    if (!idSede) return null;
    const sede = await this.prisma.sede.findUnique({ where: { id: idSede }, select: { id: true, codigo: true, nombre: true } });
    return sede;
  }

  /**
   * Serie mensual de diademas: asignaciones nuevas y devoluciones (reutilizables / con novedad).
   * Excluye la carga histórica inicial (origenHistorico) porque concentraría miles de asignaciones
   * en un solo mes y distorsionaría el promedio y el mes pico. El mes en curso se informa aparte
   * (parcial) y no entra en promedios.
   */
  private async serieMensual(filtros: FiltrosDiademasDto, ahora = new Date()) {
    const n = filtros.mesesHistorico ?? MESES_HISTORICO_DEFAULT;
    const claves = mesesCompletosPrevios(ahora, n);
    const inicio = new Date(ahora.getFullYear(), ahora.getMonth() - n, 1);
    const empleado = await this.sedeFiltro.empleado(filtros);
    const base: Prisma.AsignacionWhereInput = {
      activo: { idCategoriaActivo: CATEGORIA_DIADEMA_ID },
      origenHistorico: false,
      ...(empleado ? { empleado } : {}),
    };

    const [asignadas, devueltas] = await Promise.all([
      this.prisma.asignacion.findMany({
        where: { ...base, fechaAsignacion: { gte: inicio, lte: ahora } },
        select: { fechaAsignacion: true },
      }),
      this.prisma.asignacion.findMany({
        where: { ...base, fechaDevolucion: { not: null, gte: inicio, lte: ahora } },
        select: { fechaDevolucion: true, estadoDevolucion: true },
      }),
    ]);

    const mapa = new Map<string, { asignadas: number; devueltasReutilizables: number; devueltasConNovedad: number }>();
    for (const k of [...claves, mesKey(ahora)]) mapa.set(k, { asignadas: 0, devueltasReutilizables: 0, devueltasConNovedad: 0 });
    for (const a of asignadas) mapa.get(mesKey(a.fechaAsignacion))!.asignadas++;
    for (const d of devueltas) {
      const m = mapa.get(mesKey(d.fechaDevolucion!));
      if (!m) continue;
      if (d.estadoDevolucion === EstadoDevolucion.CON_NOVEDAD) m.devueltasConNovedad++;
      else m.devueltasReutilizables++;
    }

    const mesActual = mesKey(ahora);
    const meses = [...mapa.entries()].map(([mes, v]) => ({ mes, ...v, parcial: mes === mesActual }));
    const completos = meses.filter((m) => !m.parcial);
    const promedio = (campo: 'asignadas' | 'devueltasReutilizables' | 'devueltasConNovedad') =>
      completos.length ? completos.reduce((s, m) => s + m[campo], 0) / completos.length : 0;
    return { meses, completos, n, promedio };
  }

  // ─── Asignaciones: mes pico y promedio ──────────────────────

  async asignacionesPorMes(filtros: FiltrosDiademasDto) {
    const { meses, completos, n, promedio } = await this.serieMensual(filtros);
    const pico = completos.reduce<(typeof completos)[number] | null>((mejor, m) => (!mejor || m.asignadas > mejor.asignadas ? m : mejor), null);
    const diasDelMes = (clave: string) => new Date(Number(clave.slice(0, 4)), Number(clave.slice(5, 7)), 0).getDate();

    return {
      sede: await this.sedeInfo(filtros.idSede),
      mesesAnalizados: n,
      promedioMensualAsignaciones: redondear(promedio('asignadas')),
      mesPico:
        pico && pico.asignadas > 0
          ? { mes: pico.mes, asignadas: pico.asignadas, promedioDiario: redondear(pico.asignadas / diasDelMes(pico.mes)) }
          : null,
      porMes: meses,
      nota: 'Excluye la carga histórica inicial. El mes en curso va marcado como parcial y no entra en el promedio ni en el mes pico.',
    };
  }

  // ─── Compras: monto recomendado próximo mes y semestre ──────

  async comprasRecomendadas(filtros: FiltrosDiademasDto) {
    const margenPct = filtros.margenPct ?? MARGEN_PCT_DEFAULT;
    const ahora = new Date();
    const { n, promedio } = await this.serieMensual(filtros, ahora);
    const demandaMensual = promedio('asignadas');
    const reutilizablesMensual = promedio('devueltasReutilizables');

    // El stock de diademas no tiene sede: con filtro por sede no se puede atribuir, así que no se
    // descuenta (la recomendación es entonces la demanda de esa sede, sin restar el stock global).
    const stockDescontado = !filtros.idSede;
    const disponiblesGlobal = await this.prisma.activo.count({
      where: { idCategoriaActivo: CATEGORIA_DIADEMA_ID, estado: { nombreEstado: EstadoActivo.DISPONIBLE } },
    });
    const disponibles = stockDescontado ? disponiblesGlobal : 0;

    const hace12m = new Date(ahora.getFullYear() - 1, ahora.getMonth(), ahora.getDate());
    const costoReciente = await this.prisma.activo.aggregate({
      where: { idCategoriaActivo: CATEGORIA_DIADEMA_ID, valorActivo: { not: null }, fechaIngreso: { gte: hace12m } },
      _avg: { valorActivo: true },
    });
    const costoHistorico = costoReciente._avg.valorActivo
      ? null
      : await this.prisma.activo.aggregate({
          where: { idCategoriaActivo: CATEGORIA_DIADEMA_ID, valorActivo: { not: null } },
          _avg: { valorActivo: true },
        });
    const costoRaw = costoReciente._avg.valorActivo ?? costoHistorico?._avg.valorActivo ?? null;
    const costoUnitario = costoRaw !== null ? redondear(Number(costoRaw), 2) : null;

    const proyectar = (meses: number, etiqueta: string) => {
      const c = calcularCompra({ demandaMensual, reutilizablesMensual, disponibles, margenPct, meses });
      return {
        periodo: etiqueta,
        ...c,
        montoRecomendado: costoUnitario !== null ? redondear(c.unidadesRecomendadas * costoUnitario, 2) : null,
      };
    };

    const siguiente = new Date(ahora.getFullYear(), ahora.getMonth() + 1, 1);
    const finSemestre = new Date(ahora.getFullYear(), ahora.getMonth() + 6, 1);
    return {
      sede: await this.sedeInfo(filtros.idSede),
      supuestos: {
        mesesAnalizados: n,
        margenSeguridadPct: margenPct,
        demandaMensualPromedio: redondear(demandaMensual),
        reutilizablesMensualPromedio: redondear(reutilizablesMensual),
        disponiblesActuales: disponiblesGlobal,
        stockDescontado,
        costoUnitario,
        origenCosto: costoUnitario === null ? 'SIN_DATOS' : costoReciente._avg.valorActivo ? 'PROMEDIO_ULTIMOS_12_MESES' : 'PROMEDIO_HISTORICO',
      },
      proximoMes: proyectar(1, mesKey(siguiente)),
      proximoSemestre: proyectar(6, `${mesKey(siguiente)} a ${mesKey(new Date(finSemestre.getFullYear(), finSemestre.getMonth() - 1, 1))}`),
      formula:
        'comprar = máx(0, ceil(demanda × meses × (1 + margen) − (disponibles + reutilizables × meses))). ' +
        'demanda = promedio mensual de asignaciones nuevas; reutilizables = devoluciones sin novedad que vuelven al stock.',
      nota: stockDescontado
        ? 'Es una estimación a partir del histórico; no considera compras ya en tránsito ni cambios de plan de contratación.'
        : 'Con filtro por sede NO se descuenta el stock disponible (no tiene sede): la cifra es la demanda de esa sede y puede sobrestimar la compra.',
    };
  }

  // ─── Retirados con diademas por campaña ─────────────────────

  async retiradosPorCampana(filtros: FiltrosDiademasDto) {
    const hasta = filtros.hasta ? new Date(filtros.hasta) : new Date();
    const desde = filtros.desde ? new Date(filtros.desde) : new Date(hasta.getTime() - DIAS_RETIRADOS_DEFAULT * 86_400_000);
    const sedeEmp = await this.sedeFiltro.empleado({ idSede: filtros.idSede, idArea: filtros.idArea });

    const empleados = await this.prisma.empleado.findMany({
      where: {
        ...(sedeEmp ?? {}),
        estadoLaboral: EstadoLaboral.INACTIVO,
        // Los temporales se crean INACTIVOS por diseño: no son retiros.
        esTemporal: false,
        fechaDesactivacion: { gte: desde, lte: hasta },
        asignaciones: { some: { activo: { idCategoriaActivo: CATEGORIA_DIADEMA_ID } } },
      },
      select: {
        area: { select: { id: true, nombre: true } },
        asignaciones: {
          where: { activo: { idCategoriaActivo: CATEGORIA_DIADEMA_ID } },
          select: { fechaDevolucion: true },
        },
      },
    });

    const mapa = new Map<string, { idArea: number | null; campana: string; retirados: number; retiradosConDiademaPendiente: number; diademasPendientesDevolucion: number }>();
    for (const e of empleados) {
      const campana = e.area?.nombre ?? SIN_CAMPANA;
      const fila = mapa.get(campana) ?? { idArea: e.area?.id ?? null, campana, retirados: 0, retiradosConDiademaPendiente: 0, diademasPendientesDevolucion: 0 };
      const pendientes = e.asignaciones.filter((a) => a.fechaDevolucion === null).length;
      fila.retirados++;
      if (pendientes > 0) fila.retiradosConDiademaPendiente++;
      fila.diademasPendientesDevolucion += pendientes;
      mapa.set(campana, fila);
    }

    const total = empleados.length;
    const campanas = [...mapa.values()]
      .sort((a, b) => b.retirados - a.retirados || b.diademasPendientesDevolucion - a.diademasPendientesDevolucion)
      .map((c, i) => ({ posicion: i + 1, ...c, porcentaje: total > 0 ? redondear((c.retirados / total) * 100) : 0 }));

    return {
      sede: await this.sedeInfo(filtros.idSede),
      periodo: { desde: desde.toISOString().split('T')[0], hasta: hasta.toISOString().split('T')[0] },
      totalRetirados: total,
      campanas,
      nota: 'Retirado = colaborador INACTIVO (no temporal) con fecha de desactivación en el periodo que tuvo al menos una diadema asignada.',
    };
  }
}
