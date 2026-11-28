import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { OnGatewayConnection, OnGatewayDisconnect, WebSocketGateway, WebSocketServer } from '@nestjs/websockets';
import type { Server, Socket } from 'socket.io';
import { listarOrigenesCors } from '../../common/utils/origenes-cors.util';
import { RolNombre } from '../../common/enums/rol.enum';
import { PrismaService } from '../../prisma/prisma.service';
import { ACCESS_TOKEN_COOKIE } from '../auth/cookies.util';
import type { JwtPayload } from '../auth/strategies/jwt.strategy';

/** Todos los sockets autenticados: avisos de "algo cambió" que no llevan datos. */
const ROOM_TODOS = 'autenticados';

/** Ventana para juntar ráfagas (cargas masivas, varias operaciones seguidas) en un solo aviso. */
const VENTANA_AGRUPAR_MS = 300;

function roomUsuario(idUsuario: number): string {
  return `usuario:${idUsuario}`;
}

function roomRol(rol: string): string {
  return `rol:${rol}`;
}

/** Busca "aqi_access_token=..." dentro del header Cookie crudo del handshake (mismo mecanismo
 * que JwtStrategy usa para requests HTTP normales — ver extraerDeCookie en jwt.strategy.ts). */
function extraerTokenDeCookies(cookieHeader: string | undefined): string | null {
  if (!cookieHeader) return null;
  for (const parte of cookieHeader.split(';')) {
    const igual = parte.indexOf('=');
    if (igual === -1) continue;
    const clave = parte.slice(0, igual).trim();
    if (clave === ACCESS_TOKEN_COOKIE) return decodeURIComponent(parte.slice(igual + 1).trim());
  }
  return null;
}

/**
 * Gateway de notificaciones en tiempo real. NO expone mensajes entrantes (@SubscribeMessage):
 * es un canal exclusivamente servidor -> cliente. Por eso la autenticación se hace a mano en
 * handleConnection() en vez de depender de los guards globales (JwtAuthGuard/RolesGuard) — Nest
 * no pasa las conexiones WS por el pipeline de guards de HTTP.
 *
 * Cada socket se une a dos rooms:
 *  - "usuario:<id>": avisos dirigidos a esa persona (ej. "tu solicitud fue aprobada").
 *  - "rol:<RolNombre>": avisos al pool de un rol completo (ej. cualquier TECNICO_II conectado
 *    ve al instante una nueva solicitud pendiente de nivel 1).
 *
 * CORS del handshake: solo los orígenes de `CORS_ORIGIN` (los mismos que la API HTTP). La cookie de
 * sesión viaja en el handshake, así que reflejar cualquier Origin (`origin: true`) permitiría que una página
 * de un subdominio hermano abriera el socket con la sesión de la víctima y leyera sus notificaciones. Sin
 * Origin (clientes que no son navegador) se acepta: el límite real sigue siendo el JWT de handleConnection().
 * Se lee `process.env` en cada conexión porque el decorador se evalúa al importar, antes de cargar el .env.
 */
@Injectable()
@WebSocketGateway({
  namespace: '/notificaciones',
  cors: {
    origin: (origen: string | undefined, responder: (error: Error | null, permitido?: boolean) => void) =>
      responder(null, !origen || listarOrigenesCors(process.env.CORS_ORIGIN).includes(origen.replace(/\/+$/, ''))),
    credentials: true,
  },
})
export class NotificacionesGateway implements OnGatewayConnection, OnGatewayDisconnect {
  private readonly logger = new Logger(NotificacionesGateway.name);

  @WebSocketServer()
  private server!: Server;

  private readonly cambiosPendientes = new Map<string, { recursos: Set<string>; metodo: string; idUsuario?: number; timer: NodeJS.Timeout }>();

  constructor(
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
  ) {}

  async handleConnection(client: Socket): Promise<void> {
    try {
      const token = this.extraerToken(client);
      if (!token) throw new Error('Sin token de acceso');

      const payload = await this.jwt.verifyAsync<JwtPayload>(token, {
        secret: this.config.get<string>('JWT_ACCESS_SECRET'),
      });

      const usuario = await this.prisma.usuarioSistema.findUnique({
        where: { id: payload.sub },
        include: { rol: true },
      });
      if (!usuario || !usuario.estado) throw new Error('Usuario inactivo o inexistente');

      client.data.idUsuario = usuario.id;
      client.data.rol = usuario.rol.nombre;
      client.join(roomUsuario(usuario.id));
      client.join(roomRol(usuario.rol.nombre));
      client.join(ROOM_TODOS);
    } catch (err) {
      this.logger.warn(`Conexión WebSocket rechazada: ${(err as Error).message}`);
      client.disconnect(true);
    }
  }

  handleDisconnect(): void {
    // Nada que limpiar a mano: socket.io saca al socket de sus rooms automáticamente.
  }

  /** Solo la cookie de sesión del handshake, igual que la API HTTP (no `auth.token` ni `Authorization`). */
  private extraerToken(client: Socket): string | null {
    return extraerTokenDeCookies(client.handshake.headers.cookie);
  }

  /** Notificación dirigida a una persona puntual (ej. el resultado final de su solicitud). */
  emitirAUsuario(idUsuario: number, payload: unknown): void {
    this.server.to(roomUsuario(idUsuario)).emit('notificacion', payload);
  }

  /** Aviso a todo el pool de un rol (ej. "hay una nueva solicitud pendiente" a los TECNICO_II
   * conectados). Quien no esté conectado la ve igual al abrir la app: se persiste aparte en
   * NotificacionesService antes de llamar aquí. */
  emitirARol(rol: string, payload: unknown): void {
    this.server.to(roomRol(rol)).emit('notificacion', payload);
  }

  /**
   * Cambio de disponibilidad de una unidad (bloqueo, liberación, asignación o devolución) para que
   * las pantallas actualicen la lista sin recargar. Solo se envía a usuarios con acceso vigente
   * de lectura a la sede del activo; nunca al room global de técnicos.
   */
  async emitirDisponibilidad(payload: EventoDisponibilidad): Promise<void> {
    const activo = await this.prisma.activo.findUnique({ where: { id: payload.idActivo }, select: { idSede: true } });
    if (!activo) return;
    const usuarios = await this.prisma.usuarioSistema.findMany({
      where: { estado: true, OR: [
        { rol: { nombre: { in: [RolNombre.ADMIN_ACTIVOS_TI, RolNombre.ADMIN_SISTEMA, RolNombre.INVITADO] } } },
        ...(activo.idSede === null ? [] : [
          { rol: { nombre: { in: [RolNombre.TECNICO, RolNombre.TECNICO_II] } }, idSede: activo.idSede },
          { rol: { nombre: RolNombre.TECNICO_II }, sedesCobertura: { some: { idSede: activo.idSede, OR: [{ fechaFin: null }, { fechaFin: { gt: new Date() } }] } } },
        ]),
      ] }, select: { id: true },
    });
    if (usuarios.length) this.server.to(usuarios.map(u => roomUsuario(u.id))).emit('dispositivo:disponibilidad', payload);
  }

  /**
   * "Algo cambió": un POST/PUT/PATCH/DELETE terminó bien. Se agrupan los avisos del mismo recurso en
   * una ventana corta y se envía uno solo, sin datos; el cliente vuelve a pedir lo que muestra.
   */
  emitirCambio(recurso: string, relacionados: string[], metodo: string, idUsuario?: number): void {
    const pendiente = this.cambiosPendientes.get(recurso);
    if (pendiente) {
      relacionados.forEach((r) => pendiente.recursos.add(r));
      return;
    }
    const recursos = new Set([recurso, ...relacionados]);
    const timer = setTimeout(() => {
      this.cambiosPendientes.delete(recurso);
      this.server?.to(ROOM_TODOS).emit('datos:actualizado', { recurso, recursos: [...recursos], metodo, idUsuario, fecha: new Date().toISOString() });
    }, VENTANA_AGRUPAR_MS);
    timer.unref();
    this.cambiosPendientes.set(recurso, { recursos, metodo, idUsuario, timer });
  }
}

export interface EventoDisponibilidad {
  idActivo: number;
  /** RESERVADA = otro la bloqueó; LIBERADA = vuelve a estar seleccionable; ASIGNADA = ya no está disponible. */
  accion: 'RESERVADA' | 'LIBERADA' | 'ASIGNADA';
  idUsuario?: number;
  reservadoPor?: string;
  expiraEn?: Date;
}
