import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PaginacionQuery, paginarConsulta } from '../../common/pagination/paginacion.util';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { RolNombre } from '../../common/enums/rol.enum';
import { NotificacionesGateway } from './notificaciones.gateway';

export interface NuevaNotificacion {
  tipo: string;
  titulo: string;
  mensaje: string;
  /** Datos libres para que el frontend arme el link/acción (ej. { idSolicitud, idActivo }). */
  datos?: Prisma.InputJsonValue;
}

/**
 * Notificaciones dirigidas (a un usuario) o a todo el pool de un rol (ej. "cualquier TECNICO_II
 * disponible"), siempre persistidas (para badge/historial, sobreviven a que el destinatario esté
 * desconectado) y empujadas en tiempo real por WebSocket a quien sí esté conectado en ese momento.
 */
@Injectable()
export class NotificacionesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly gateway: NotificacionesGateway,
  ) {}

  /** Notificación a UNA persona puntual (ej. "tu solicitud fue aprobada"). */
  async notificarUsuario(idUsuario: number, notificacion: NuevaNotificacion): Promise<void> {
    const fila = await this.prisma.notificacion.create({
      data: { idUsuario, ...notificacion },
    });
    this.gateway.emitirAUsuario(idUsuario, fila);
  }

  /**
   * Notificación a TODOS los usuarios activos de un rol (ej. cualquier TECNICO_II debe enterarse
   * de una nueva solicitud pendiente de nivel 1). Se crea una fila por destinatario — cada quien
   * tiene su propio estado de leída/no leída — y se emite en tiempo real al room del rol completo
   * (quien no esté conectado la ve igual al abrir la app, ya quedó persistida).
   */
  async notificarRol(
    rol: RolNombre,
    notificacion: NuevaNotificacion,
    opts?: { excluirUsuarioId?: number; idSede?: number | null },
  ): Promise<void> {
    const porSede = opts !== undefined && 'idSede' in opts;
    // Activo sin sede: nadie del rol (falla cerrado). Los administradores se notifican aparte, sin filtro.
    if (porSede && opts!.idSede == null) return;

    const usuarios = await this.prisma.usuarioSistema.findMany({
      where: {
        estado: true,
        rol: { nombre: rol },
        ...(opts?.excluirUsuarioId ? { id: { not: opts.excluirUsuarioId } } : {}),
        // Sede principal, o una cobertura EDITAR todavía vigente (VER no recibe avisos).
        ...(porSede
          ? {
              OR: [
                { idSede: opts!.idSede! },
                {
                  sedesCobertura: {
                    some: {
                      idSede: opts!.idSede!,
                      nivel: 'EDITAR',
                      OR: [{ fechaFin: null }, { fechaFin: { gt: new Date() } }],
                    },
                  },
                },
              ],
            }
          : {}),
      },
      select: { id: true },
    });
    if (usuarios.length === 0) return;

    if (!porSede) {
      await this.prisma.notificacion.createMany({
        data: usuarios.map((u) => ({ idUsuario: u.id, ...notificacion })),
      });
      // Un solo emit al room del rol basta para todos los conectados; quien no lo esté ya tiene su
      // fila persistida arriba.
      this.gateway.emitirARol(rol, { ...notificacion, fechaCreacion: new Date().toISOString() });
      return;
    }

    // Con filtro de sede NO se emite al room del rol (llegaría a técnicos de otras sedes):
    // se emite a cada destinatario por su room personal.
    const ahora = new Date().toISOString();
    await this.prisma.notificacion.createMany({
      data: usuarios.map((u) => ({ idUsuario: u.id, ...notificacion })),
    });
    for (const u of usuarios) {
      this.gateway.emitirAUsuario(u.id, { ...notificacion, fechaCreacion: ahora });
    }
  }

  listarMias(idUsuario: number, soloNoLeidas: boolean, q?: PaginacionQuery) {
    const where = { idUsuario, ...(soloNoLeidas ? { leida: false } : {}) };
    return paginarConsulta(
      q,
      () => this.prisma.notificacion.count({ where }),
      (rango) => this.prisma.notificacion.findMany({ where, orderBy: { fechaCreacion: 'desc' }, ...rango }),
    );
  }

  async contarNoLeidas(idUsuario: number): Promise<number> {
    return this.prisma.notificacion.count({ where: { idUsuario, leida: false } });
  }

  async marcarLeida(id: number, idUsuario: number) {
    const notificacion = await this.prisma.notificacion.findUnique({ where: { id } });
    if (!notificacion) throw new NotFoundException('Notificación no encontrada');
    if (notificacion.idUsuario !== idUsuario) {
      throw new ForbiddenException('Esta notificación no pertenece al usuario autenticado');
    }
    return this.prisma.notificacion.update({ where: { id }, data: { leida: true } });
  }

  async marcarTodasLeidas(idUsuario: number): Promise<void> {
    await this.prisma.notificacion.updateMany({ where: { idUsuario, leida: false }, data: { leida: true } });
  }
}
