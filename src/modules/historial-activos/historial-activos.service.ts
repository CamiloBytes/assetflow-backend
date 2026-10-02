import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { construirDescripcion, traducirAccion } from './historial-activo-presentacion.util';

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

  async findByActivo(idActivo: number) {
    const historial = await this.prisma.historialActivo.findMany({
      where: { idActivo },
      include: { usuario: { select: { id: true, nombre: true, email: true } } },
      orderBy: { fechaAccion: 'desc' },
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
          where: { idRegistro: { in: [...idsAsignacionParaActaDocumento] }, tipoActivo: 'DIADEMA' },
          select: { id: true, idRegistro: true, tipoOperacion: true, consecutivo: true, nombreArchivo: true, estado: true },
        })
      : [];
    const actaDocumentoPorClave = new Map(actasDocumento.map((a) => [`${a.idRegistro}:${a.tipoOperacion}`, a]));

    return historial.map((item) => {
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
      // del prefijo de la acción (ASIGNACION_HISTORICA/DEVOLUCION_HISTORICA). Nunca se muestra el
      // acta de la operación contraria (ej. el acta de entrega en un evento de devolución) solo
      // porque comparten la misma asignación.
      const tipoOperacionParaActa: 'ASIGNACION' | 'DEVOLUCION' | undefined =
        actaLegado?.tipoMovimiento ?? (item.accion.startsWith('ASIGNACION') ? 'ASIGNACION' : item.accion.startsWith('DEVOLUCION') ? 'DEVOLUCION' : undefined);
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
          detalles: item.detalles,
        },
      };
    });
  }
}
