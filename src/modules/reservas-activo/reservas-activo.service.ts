import { InventarioAccesoService } from '../permisos/inventario-acceso.service';
import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { EstadoActivo } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { NotificacionesGateway, EventoDisponibilidad } from '../notificaciones/notificaciones.gateway';

/** Tiempo que se retiene un activo desde que alguien lo selecciona para asignarlo. */
export const RESERVA_TTL_MS = 5 * 60 * 1000;

type Cliente = PrismaService | Prisma.TransactionClient;

/**
 * Bloqueo temporal de activos ("asiento de cine"). Es solo una cortesía de la interfaz: la garantía
 * real de que un activo no se asigne dos veces está en la transición atómica de estado de
 * AsignacionesService (reclamarActivoDisponible); esto evita que dos técnicos trabajen sobre la misma
 * unidad y descubran el choque al final.
 */
@Injectable()
export class ReservasActivoService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly gateway: NotificacionesGateway,
    private readonly acceso?: InventarioAccesoService,
  ) {}

  /**
   * Reserva (o renueva, si ya es del mismo usuario) el activo. En HTTP se bloquea el activo y
   * se verifica la sede dentro de la transacción, compartiendo exclusión con traslados:
   * 1) updateMany sobre una reserva vencida o propia; 2) si no había fila, create — el índice único de
   * idActivo hace que, ante dos solicitudes simultáneas, solo una gane y la otra reciba P2002.
   */
  async reservar(idActivo: number, idUsuario: number) {
    const operacion = async (tx: Cliente) => {
      if (this.acceso) {
        await tx.$queryRaw`SELECT id FROM activos WHERE id = ${idActivo} FOR UPDATE`;
        await this.acceso.exigir(await this.acceso.usuario(idUsuario, tx), idActivo, true, tx);
      }
      const activo = await tx.activo.findUnique({
        where: { id: idActivo },
        include: { estado: true },
      });
      if (!activo) throw new NotFoundException('Activo no encontrado');
      if (activo.estado.nombreEstado !== EstadoActivo.DISPONIBLE) {
        throw new ConflictException('El activo ya no está disponible para asignación');
      }

      const ahora = new Date();
      const expiraEn = new Date(ahora.getTime() + RESERVA_TTL_MS);

      const actualizadas = await tx.reservaActivo.updateMany({
        where: { idActivo, OR: [{ idUsuario }, { expiraEn: { lt: ahora } }] },
        data: { idUsuario, expiraEn },
      });
      if (actualizadas.count === 0) {
        try {
          await tx.reservaActivo.create({ data: { idActivo, idUsuario, expiraEn } });
        } catch (error) {
          if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
            await this.lanzarOcupado(idActivo);
          }
          throw error;
        }
      }

      return expiraEn;
    };
    const expiraEn = this.acceso ? await this.prisma.$transaction(tx => operacion(tx)) : await operacion(this.prisma);
    const usuario = await this.prisma.usuarioSistema.findUnique({ where: { id: idUsuario }, select: { nombre: true, email: true } });
    this.emitir({ idActivo, accion: 'RESERVADA', idUsuario, reservadoPor: usuario?.nombre ?? usuario?.email, expiraEn });

    return { idActivo, expiraEn, segundosRestantes: Math.round(RESERVA_TTL_MS / 1000) };
  }

  /** Libera la reserva solo si es del usuario (no pisa la de otro). Idempotente. */
  async liberar(idActivo: number, idUsuario: number) {
    if (this.acceso) await this.acceso.exigir(await this.acceso.usuario(idUsuario), idActivo, true);
    const { count } = await this.prisma.reservaActivo.deleteMany({ where: { idActivo, idUsuario } });
    if (count > 0) this.emitir({ idActivo, accion: 'LIBERADA' });
    return { idActivo, liberado: true };
  }

  /** Falla si otro usuario tiene el activo reservado y la reserva sigue vigente. */
  async exigirLibrePara(idActivo: number, idUsuario: number, cliente: Cliente = this.prisma) {
    const reserva = await cliente.reservaActivo.findUnique({
      where: { idActivo },
      include: { usuario: { select: { nombre: true, email: true } } },
    });
    if (reserva && reserva.idUsuario !== idUsuario && reserva.expiraEn > new Date()) {
      throw this.ocupado(reserva.usuario.nombre ?? reserva.usuario.email, reserva.expiraEn);
    }
  }

  /** Avisa por WebSocket que estas unidades ya no están disponibles (llamar DESPUÉS del commit). */
  notificarAsignadas(idsActivo: number[]) {
    idsActivo.forEach((idActivo) => this.emitir({ idActivo, accion: 'ASIGNADA' }));
  }

  /** Tiempo real es un extra: si el socket falla, la operación (ya hecha) no debe fallar. */
  private emitir(evento: EventoDisponibilidad) {
    try {
      void Promise.resolve(this.gateway.emitirDisponibilidad(evento)).catch(() => { /* polling conserva consistencia */ });
    } catch {
      /* el frontend igual refresca por polling */
    }
  }

  private async lanzarOcupado(idActivo: number): Promise<never> {
    const reserva = await this.prisma.reservaActivo.findUnique({
      where: { idActivo },
      include: { usuario: { select: { nombre: true, email: true } } },
    });
    // Si desapareció entre el choque y la lectura, el cliente simplemente reintenta.
    if (!reserva) throw new ConflictException('El activo se está reservando en este momento, intenta de nuevo');
    throw this.ocupado(reserva.usuario.nombre ?? reserva.usuario.email, reserva.expiraEn);
  }

  private ocupado(reservadoPor: string, expiraEn: Date) {
    return new ConflictException({
      statusCode: 409,
      error: 'Conflict',
      code: 'ACTIVO_RESERVADO',
      message: `El activo está siendo asignado por ${reservadoPor}. Se libera automáticamente si no lo termina.`,
      reservadoPor,
      expiraEn,
    });
  }
}
