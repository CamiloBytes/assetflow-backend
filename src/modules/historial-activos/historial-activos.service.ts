import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, TipoMovimiento, TipoOperacionActa } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { construirDescripcion, traducirAccion } from './historial-activo-presentacion.util';
import { HistorialMovimientosQueryDto } from './dto/historial-movimientos.query.dto';

interface DetallesHistorial {
  idEmpleado?: number;
  idActa?: number;
  idAsignacion?: number;
  idActivoRecibido?: number | null;
  numeroActivoRecibido?: string | null;
  [clave: string]: unknown;
}

export interface PersonaResumen {
  id: number;
  nombre: string;
  identificacion: string;
}

/**
 * Arma la trazabilidad legible del ciclo de vida de un activo (activo → asignación → colaborador
 * → acta → devolución → resultado) a partir de HistorialActivo, cuya columna "detalles" es un
 * JSON libre y distinto por cada punto de escritura (ver historial-activo-presentacion.util.ts).
 * Los IDs/JSON crudos se conservan bajo "auditoria" para trazabilidad técnica, pero ya no son lo
 * que ve primero el usuario.
 */
@Injectable()
export class HistorialActivosService {
  constructor(private readonly prisma: PrismaService) {}

  /** Traduce los filtros de la API al where de Prisma. `desde`/`hasta` son inclusivos: se compara
   * contra el día completo del extremo, no contra el instante 00:00, para que filtrar "hasta
   * 2026-10-05" no esconda los movimientos de ese mismo día. */
  private construirWhere(idActivo: number, filtros: HistorialMovimientosQueryDto): Prisma.HistorialActivoWhereInput {
    const where: Prisma.HistorialActivoWhereInput = { idActivo };

    if (filtros.tipoMovimiento) where.tipoMovimiento = filtros.tipoMovimiento;
    if (filtros.codigoOperacion) where.codigoOperacion = filtros.codigoOperacion;
    if (filtros.accion) where.accion = filtros.accion;

    if (filtros.desde || filtros.hasta) {
      where.fechaAccion = {
        ...(filtros.desde ? { gte: new Date(`${filtros.desde}T00:00:00.000Z`) } : {}),
        ...(filtros.hasta ? { lte: new Date(`${filtros.hasta}T23:59:59.999Z`) } : {}),
      };
    }

    return where;
  }

  /**
   * Reconstruye UNA operación completa a partir de su codigoOperacion, aunque toque varios activos
   * (un CAMBIO toca dos). Devuelve los eventos, las asignaciones involucradas y las actas, de modo
   * que "qué salió y qué entró" se puede mostrar junto en lugar de inferido por fechas contiguas.
   */
  async findByOperacion(codigoOperacion: string, scope?: Prisma.ActivoWhereInput) {
    const eventos = await this.prisma.historialActivo.findMany({
      where: { codigoOperacion, ...(scope ? { activo: scope } : {}) },
      include: { usuario: { select: { id: true, nombre: true } } },
      orderBy: { fechaAccion: 'asc' },
    });

    if (eventos.length === 0) {
      throw new NotFoundException(`No existe ninguna operación con el código "${codigoOperacion}"`);
    }

    const idsActivo = [...new Set(eventos.map((e) => e.idActivo))];
    const idsAsignacion = [
      ...new Set(
        eventos
          .map((e) => {
            const d = (e.detalles ?? {}) as DetallesHistorial;
            return typeof d.idAsignacion === 'number' ? d.idAsignacion : undefined;
          })
          .filter((id): id is number => id !== undefined),
      ),
    ];

    // Los eventos antiguos no siempre guardan idAsignacion. Resolver el vínculo por código
    // evita ocultar documentos legítimos y no incluye actas de unidades de otra sede.
    const idsRegistrosVisibles = scope && Object.keys(scope).length
      ? (await this.prisma.asignacion.findMany({ where: { codigoOperacion, activo: scope }, select: { id: true } })).map(a => a.id)
      : undefined;
    const [activos, asignaciones, actasDocumento] = await Promise.all([
      this.prisma.activo.findMany({
        where: { id: { in: idsActivo }, ...(scope ? { AND: [scope] } : {}) },
        select: { id: true, numeroActivo: true, serial: true, idEstado: true, estado: { select: { nombreEstado: true } } },
      }),
      idsAsignacion.length
        ? this.prisma.asignacion.findMany({
            where: { id: { in: idsAsignacion }, ...(scope ? { activo: scope } : {}) },
            select: {
              id: true,
              idActivo: true,
              idEmpleado: true,
              fechaAsignacion: true,
              fechaDevolucion: true,
              tipoAsignacion: true,
              estadoAsignacion: true,
              empleado: { select: { id: true, nombre: true, identificacion: true } },
            },
          })
        : Promise.resolve([]),
      this.prisma.actaDocumento.findMany({
        where: { codigoOperacion, ...(idsRegistrosVisibles ? { idRegistro: { in: idsRegistrosVisibles } } : {}) },
        select: { id: true, tipoOperacion: true, consecutivo: true, nombreArchivo: true, estado: true, idRegistro: true },
      }),
    ]);

    return {
      codigoOperacion,
      // El tipo de movimiento se toma de los propios eventos; si discrepan entre sí (no debería
      // pasar: los escribe una sola transacción) se reporta en vez de elegir uno en silencio.
      tipoMovimiento: [...new Set(eventos.map((e) => e.tipoMovimiento).filter((t): t is TipoMovimiento => !!t))],
      eventos: eventos.map((e) => ({
        id: e.id,
        fecha: e.fechaAccion.toISOString(),
        idActivo: e.idActivo,
        accion: e.accion,
        tipoMovimiento: e.tipoMovimiento,
        rolEnElCambio: (e.detalles as DetallesHistorial | null)?.rolEnElCambio ?? null,
        realizadoPor: e.usuario,
        detalles: e.detalles,
      })),
      activos,
      asignaciones,
      actas: actasDocumento,
    };
  }

  async findByActivo(idActivo: number, filtros: HistorialMovimientosQueryDto = {}, scope?: Prisma.ActivoWhereInput) {
    const where = { ...this.construirWhere(idActivo, filtros), ...(scope ? { activo: scope } : {}) };

    const total = await this.prisma.historialActivo.count({ where });

    // Sin `limite` no se pagina: el contrato anterior devolvía la bitácora completa y el frontend
    // la usa tal cual para pintar la línea de tiempo.
    const paginacion: { take?: number; skip?: number } =
      filtros.limite !== undefined
        ? { take: filtros.limite, skip: ((filtros.pagina ?? 1) - 1) * filtros.limite }
        : {};

    const historial = await this.prisma.historialActivo.findMany({
      where,
      include: { usuario: { select: { id: true, nombre: true, email: true } } },
      orderBy: { fechaAccion: 'desc' },
      ...paginacion,
    });

    const idsEmpleado = new Set<number>();
    const idsActa = new Set<number>();
    const idsAsignacion = new Set<number>();
    const idsActivoRecibido = new Set<number>();

    for (const item of historial) {
      const d = (item.detalles ?? {}) as DetallesHistorial;
      if (typeof d.idEmpleado === 'number') idsEmpleado.add(d.idEmpleado);
      if (typeof d.idActa === 'number') idsActa.add(d.idActa);
      if (typeof d.idAsignacion === 'number') idsAsignacion.add(d.idAsignacion);
      if (typeof d.idActivoRecibido === 'number') idsActivoRecibido.add(d.idActivoRecibido);
    }

    const empleadoSelect = { id: true, nombre: true, identificacion: true } as const;

    const [empleados, actas, asignaciones, activosRecibidos] = await Promise.all([
      idsEmpleado.size
        ? this.prisma.empleado.findMany({ where: { id: { in: [...idsEmpleado] } }, select: empleadoSelect })
        : Promise.resolve([] as PersonaResumen[]),
      idsActa.size
        ? this.prisma.acta.findMany({
            where: { id: { in: [...idsActa] } },
            select: {
              id: true,
              idAsignacion: true,
              tipoMovimiento: true,
              contenidoActa: true,
              asignacion: { select: { empleado: { select: empleadoSelect } } },
            },
          })
        : Promise.resolve([]),
      idsAsignacion.size
        ? this.prisma.asignacion.findMany({
            where: { id: { in: [...idsAsignacion] } },
            select: { id: true, empleado: { select: empleadoSelect } },
          })
        : Promise.resolve([]),
      idsActivoRecibido.size
        ? this.prisma.activo.findMany({ where: { id: { in: [...idsActivoRecibido] } }, select: { id: true, numeroActivo: true } })
        : Promise.resolve([]),
    ]);

    const empleadoPorId = new Map(empleados.map((e) => [e.id, e]));
    const actaPorId = new Map(actas.map((a) => [a.id, a]));
    const asignacionPorId = new Map(asignaciones.map((a) => [a.id, a]));
    const activoPorId = new Map(activosRecibidos.map((a) => [a.id, a]));

    // El acta "legada" (modelo Acta, referenciada por detalles.idActa) solo trae idAsignacion y
    // una ruta libre en "contenidoActa"; el consecutivo/archivo real de hoy vive en
    // ActaDocumento (módulo actas-generador), indexado por idRegistro = Asignacion.id. Se cruzan
    // ambas para mostrar el documento real cuando exista.
    const idsAsignacionParaActaDocumento = new Set<number>();
    for (const acta of actas) idsAsignacionParaActaDocumento.add(acta.idAsignacion);
    for (const id of idsAsignacion) idsAsignacionParaActaDocumento.add(id);

    const actasDocumento = idsAsignacionParaActaDocumento.size
      ? await this.prisma.actaDocumento.findMany({
          where: { idRegistro: { in: [...idsAsignacionParaActaDocumento] }, tipoActivo: { in: ['DIADEMA', 'YUBIKEY'] } },
          select: { id: true, idRegistro: true, tipoOperacion: true, consecutivo: true, nombreArchivo: true, estado: true },
        })
      : [];
    const actaDocumentoPorClave = new Map(actasDocumento.map((a) => [`${a.idRegistro}:${a.tipoOperacion}`, a]));

    const eventos = historial.map((item) => {
      const detalles = (item.detalles ?? {}) as DetallesHistorial;

      const actaLegado = typeof detalles.idActa === 'number' ? (actaPorId.get(detalles.idActa) ?? null) : null;
      const asignacionDirecta = typeof detalles.idAsignacion === 'number' ? (asignacionPorId.get(detalles.idAsignacion) ?? null) : null;

      const colaborador: PersonaResumen | null =
        (typeof detalles.idEmpleado === 'number' ? (empleadoPorId.get(detalles.idEmpleado) ?? null) : null) ??
        actaLegado?.asignacion?.empleado ??
        asignacionDirecta?.empleado ??
        null;

      const idAsignacionResuelto = actaLegado?.idAsignacion ?? asignacionDirecta?.id ?? (typeof detalles.idAsignacion === 'number' ? detalles.idAsignacion : undefined);
      // El tipo de operación del ActaDocumento a buscar viene del propio Acta legado
      // (tipoMovimiento) cuando existe — es el dato real, no una suposición — y si no, se infiere
      // del prefijo de la acción (ASIGNACION_HISTORICA/DEVOLUCION_HISTORICA/CAMBIO). Nunca se
      // muestra el acta de la operación contraria (ej. el acta de entrega en un evento de
      // devolución) solo porque comparten la misma asignación. Los tres valores son los mismos
      // que admite TipoOperacionActa (incluido CAMBIO), por eso se tipa con el enum y no con una
      // unión literal: un cambio genera ACTA de CAMBIO, y esta búsqueda debe encontrarla.
      const tipoOperacionParaActa: TipoOperacionActa | undefined =
        actaLegado?.tipoMovimiento ??
        (item.accion.startsWith('ASIGNACION')
          ? 'ASIGNACION'
          : item.accion.startsWith('DEVOLUCION')
            ? 'DEVOLUCION'
            : item.accion.startsWith('CAMBIO')
              ? 'CAMBIO'
              : undefined);
      const actaDocumento =
        idAsignacionResuelto !== undefined && tipoOperacionParaActa
          ? (actaDocumentoPorClave.get(`${idAsignacionResuelto}:${tipoOperacionParaActa}`) ?? null)
          : null;

      const activoRecibido = typeof detalles.idActivoRecibido === 'number' ? (activoPorId.get(detalles.idActivoRecibido) ?? null) : null;
      const numeroActivoRecibido =
        typeof detalles.numeroActivoRecibido === 'string' ? detalles.numeroActivoRecibido : (activoRecibido?.numeroActivo ?? null);

      const { etiqueta, estadoAnterior, estadoPosterior } = traducirAccion(item.accion, detalles);

      return {
        // Se mantiene a nivel raíz (además de en "auditoria") porque el frontend ya lo usa como
        // key de lista (ver HistorialTimeline) — quitarlo rompe el render, no solo la auditoría.
        id: item.id,
        fecha: item.fechaAccion.toISOString(),
        tipoOperacion: etiqueta,
        descripcion: construirDescripcion(item.accion, detalles, { colaborador, numeroActivoRecibido }),
        colaborador,
        realizadoPor: item.usuario ? { id: item.usuario.id, nombre: item.usuario.nombre, email: item.usuario.email } : null,
        // El tipo de movimiento es la columna consultable del evento (no se infiere del prefijo
        // de la acción), y el código es lo que permite reconstruir una operación completa — en un
        // CAMBIO, las dos filas de historial de las dos unidades comparten el mismo código.
        tipoMovimiento: item.tipoMovimiento,
        codigoOperacion: item.codigoOperacion,
        estadoAnterior: estadoAnterior ?? null,
        estadoPosterior: estadoPosterior ?? null,
        actaRelacionada: actaDocumento
          ? { id: actaDocumento.id, consecutivo: actaDocumento.consecutivo, archivo: actaDocumento.nombreArchivo, estado: actaDocumento.estado }
          : actaLegado
            ? { id: actaLegado.id, consecutivo: null, archivo: actaLegado.contenidoActa, estado: null }
            : null,
        // Auditoría técnica: se conserva tal cual para quien necesite investigar el dato crudo,
        // pero deja de ser el contenido principal mostrado al usuario.
        auditoria: {
          id: item.id,
          idActivo: item.idActivo,
          idUsuario: item.idUsuario,
          accion: item.accion,
          tipoMovimiento: item.tipoMovimiento,
          codigoOperacion: item.codigoOperacion,
          detalles: item.detalles,
        },
      };
    });

    // Sin filtros ni paginación la respuesta sigue siendo el array plano de siempre (el frontend
    // ya lo consume así y cambiarlo rompería el render). Los metadatos solo se agregan cuando el
    // cliente pidió paginación, que es cuando necesita saber si hay más.
    if (filtros.limite === undefined && filtros.pagina === undefined) return eventos;

    return { eventos, total, pagina: filtros.pagina ?? 1, limite: filtros.limite };
  }
}
