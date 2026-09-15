import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { EstadoActivo, EstadoSolicitud, TipoSolicitud } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { MailService } from '../../shared/mail/mail.service';
import { CreateSolicitudDto } from './dto/create-solicitud.dto';
import { ResolverSolicitudDto } from './dto/resolver-solicitud.dto';

// En Etapa 1 el aprobador es siempre el Administrador de Activos de TI.
// Se resuelve dinámicamente en vez de hardcodear un id de usuario.
const CORREO_ADMIN_ACTIVOS_TI = 'admin.activos.ti@tuempresa.com'; // TODO: mover a configuración/BD

@Injectable()
export class SolicitudesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
  ) {}

  async create(dto: CreateSolicitudDto, usuarioId: number) {
    const activo = await this.prisma.activo.findUnique({
      where: { id: dto.idActivo },
      include: { estado: true },
    });
    if (!activo) throw new NotFoundException('Activo no encontrado');

    if (activo.estado.nombreEstado === EstadoActivo.DADO_DE_BAJA) {
      throw new BadRequestException('El activo ya está dado de baja, no admite nuevas solicitudes');
    }

    const solicitudExistente = await this.prisma.solicitud.findFirst({
      where: { idActivo: dto.idActivo, estadoSolicitud: EstadoSolicitud.PENDIENTE },
    });
    if (solicitudExistente) {
      throw new BadRequestException('Ya existe una solicitud pendiente para este activo');
    }

    const solicitud = await this.prisma.$transaction(async (tx) => {
      const nueva = await tx.solicitud.create({
        data: {
          idActivo: dto.idActivo,
          idUsuarioSolicita: usuarioId,
          tipoSolicitud: dto.tipoSolicitud,
          motivo: dto.motivo,
        },
      });

      await tx.historialActivo.create({
        data: {
          idActivo: dto.idActivo,
          idUsuario: usuarioId,
          accion: `SOLICITUD_${dto.tipoSolicitud}`,
          detalles: { idSolicitud: nueva.id, motivo: dto.motivo },
        },
      });

      return nueva;
    });

    await this.mail.enviar(
      CORREO_ADMIN_ACTIVOS_TI,
      `Nueva solicitud de ${dto.tipoSolicitud.toLowerCase()} - Activo ${activo.numeroActivo}`,
      `<p>Se generó una solicitud de <b>${dto.tipoSolicitud}</b> para el activo <b>${activo.numeroActivo}</b>.</p>
       <p>Motivo: ${dto.motivo}</p>`,
    );

    return solicitud;
  }

  async aprobar(solicitudId: number, usuarioAprobadorId: number, dto: ResolverSolicitudDto) {
    return this.resolver(solicitudId, usuarioAprobadorId, EstadoSolicitud.APROBADA, dto);
  }

  async rechazar(solicitudId: number, usuarioAprobadorId: number, dto: ResolverSolicitudDto) {
    return this.resolver(solicitudId, usuarioAprobadorId, EstadoSolicitud.RECHAZADA, dto);
  }

  private async resolver(
    solicitudId: number,
    usuarioAprobadorId: number,
    decision: EstadoSolicitud,
    dto: ResolverSolicitudDto,
  ) {
    const solicitud = await this.prisma.solicitud.findUnique({
      where: { id: solicitudId },
      include: { activo: true, usuarioSolicita: true },
    });
    if (!solicitud) throw new NotFoundException('Solicitud no encontrada');
    if (solicitud.estadoSolicitud !== EstadoSolicitud.PENDIENTE) {
      throw new BadRequestException('Esta solicitud ya fue resuelta anteriormente');
    }

    const resultado = await this.prisma.$transaction(async (tx) => {
      const solicitudActualizada = await tx.solicitud.update({
        where: { id: solicitudId },
        data: {
          estadoSolicitud: decision,
          idUsuarioAprueba: usuarioAprobadorId,
          fechaRespuesta: new Date(),
          observacionesRespuesta: dto.observacionesRespuesta,
        },
      });

      // Si se aprueba una BAJA -> el activo pasa a DADO_DE_BAJA (irreversible desde aquí en adelante)
      if (decision === EstadoSolicitud.APROBADA && solicitud.tipoSolicitud === TipoSolicitud.BAJA) {
        const estadoBaja = await tx.estado.findUniqueOrThrow({
          where: { nombreEstado: EstadoActivo.DADO_DE_BAJA },
        });
        await tx.activo.update({
          where: { id: solicitud.idActivo },
          data: { idEstado: estadoBaja.id },
        });
      }

      await tx.historialActivo.create({
        data: {
          idActivo: solicitud.idActivo,
          idUsuario: usuarioAprobadorId,
          accion: `SOLICITUD_${decision}`,
          detalles: { idSolicitud: solicitudId, observaciones: dto.observacionesRespuesta },
        },
      });

      return solicitudActualizada;
    });

    await this.mail.enviar(
      solicitud.usuarioSolicita.email,
      `Tu solicitud de ${solicitud.tipoSolicitud.toLowerCase()} fue ${decision.toLowerCase()}`,
      `<p>La solicitud para el activo <b>${solicitud.activo.numeroActivo}</b> fue <b>${decision}</b>.</p>
       <p>Observaciones: ${dto.observacionesRespuesta ?? '-'}</p>`,
    );

    return resultado;
  }

  async findPendientes() {
    return this.prisma.solicitud.findMany({
      where: { estadoSolicitud: EstadoSolicitud.PENDIENTE },
      include: { activo: true, usuarioSolicita: { select: { id: true, email: true } } },
      orderBy: { fechaSolicitud: 'asc' },
    });
  }
}