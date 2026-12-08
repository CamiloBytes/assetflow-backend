import { exigirSinTraslado } from '../permisos/inventario-acceso.service';
import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PaginacionQuery, paginarConsulta } from '../../common/pagination/paginacion.util';
import { EstadoActivo, EstadoCasoUnidadAjena, EstadoSolicitud, Prisma, TipoSolicitud } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { MailService } from '../../shared/mail/mail.service';
import { RolNombre } from '../../common/enums/rol.enum';
import { SedesAccesoService, esSoloLectura, exigirSedeEditable, filtroSedesActivo } from '../permisos/sedes-acceso.service';
import { NotificacionesService } from '../notificaciones/notificaciones.service';
import { CreateSolicitudDto } from './dto/create-solicitud.dto';
import { ListarDescuentosQueryDto } from './dto/listar-descuentos.query.dto';
import { ListarHistorialSolicitudesQueryDto } from './dto/listar-historial-solicitudes.query.dto';
import { ResolverSolicitudDto } from './dto/resolver-solicitud.dto';
import { cerrarPendienteDeReplaqueteo } from '../asignaciones/devolucion/replaqueteo-devolucion';
import { aplicarReplaqueteoEnFila } from './replaqueteo.util';

// En Etapa 1 el aprobador es siempre el Administrador de Activos de TI.
// Se resuelve dinámicamente en vez de hardcodear un id de usuario.
const CORREO_ADMIN_ACTIVOS_TI = 'admin.activos.ti@tuempresa.com'; // TODO: mover a configuración/BD

// "Administrador de Activos" para efectos de aprobación final: ambos roles pueden resolver de
// forma definitiva (ver @Roles(...) en solicitudes.controller.ts).
const ROLES_ADMIN_ACTIVO = [RolNombre.ADMIN_ACTIVOS_TI, RolNombre.ADMIN_SISTEMA] as const;
const ESTADOS_RESUELTOS = [EstadoSolicitud.APROBADA, EstadoSolicitud.RECHAZADA];
const EMPLEADO_DESCUENTO = { select: { nombre: true, identificacion: true } } as const;
const DESCUENTO_LISTADO = {
  id: true,
  motivo: true,
  estadoSolicitud: true,
  fechaSolicitud: true,
  fechaRespuesta: true,
  activo: { select: { numeroActivo: true, sede: { select: { nombre: true } } } },
  asignacionOrigen: { select: { empleado: EMPLEADO_DESCUENTO } },
} satisfies Prisma.SolicitudSelect;

/** Solo TECNICO (nivel 1) exige el visto bueno de TECNICO_II antes de llegar al Administrador de
 * Activos. Cualquier otro rol autorizado a registrar una devolución (TECNICO_II, ADMIN_ACTIVOS_TI)
 * ya tiene autoridad suficiente para saltarse ese paso — no tiene sentido pedirle a alguien que
 * se apruebe la solicitud a sí mismo. */
function requiereAprobacionNivel1(rol: RolNombre): boolean {
  return rol === RolNombre.TECNICO;
}

/**
 * ¿Esta solicitud pasa por el visto bueno de TECNICO_II antes de llegar al administrador? Las que
 * genera una devolución irregular sí; el REPLAQUETEO no: es esperar la placa del área y solo
 * ADMIN_ACTIVOS_TI la entrega al aprobar, aunque nazca de una devolución.
 */
function requiereNivel1(s: { idAsignacionOrigen: number | null; tipoSolicitud: TipoSolicitud }): boolean {
  return s.idAsignacionOrigen !== null && s.tipoSolicitud !== TipoSolicitud.REPLAQUETEO;
}

function esAdminActivo(rol: RolNombre): boolean {
  return (ROLES_ADMIN_ACTIVO as readonly RolNombre[]).includes(rol);
}

@Injectable()
export class SolicitudesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
    private readonly notificaciones: NotificacionesService,
    private readonly sedesAcceso: SedesAccesoService,
  ) {}

  /**
   * Crea una Solicitud dentro de la transacción del llamador (usada por
   * AsignacionesService.devolver() para BAJA/DESCUENTO/REVISION automáticas). A diferencia de
   * create(), no valida "solicitud pendiente duplicada" (la asignación de origen ya solo puede
   * procesar su devolución una vez, ver fechaDevolucion).
   *
   * El nivel de aprobación con el que nace depende de quién registró la devolución
   * (`rolSolicitante`): un TECNICO (nivel 1) exige el visto bueno de TECNICO_II; un TECNICO_II
   * que registra su propia devolución salta directo a la cola del Administrador de Activos; y un
   * Administrador de Activos que la registra queda resuelta (y aplicada) de inmediato.
   */
  async crearParaTx(
    tx: Prisma.TransactionClient,
    data: {
      idActivo: number;
      idUsuarioSolicita: number;
      tipoSolicitud: TipoSolicitud;
      motivo: string;
      idAsignacionOrigen: number;
    },
    rolSolicitante: RolNombre,
    opciones: { esperarCaso?: boolean } = {},
  ) {
    await tx.$queryRaw`SELECT id FROM activos WHERE id = ${data.idActivo} FOR UPDATE`;
    const paraSolicitud = await tx.activo.findUnique({ where: { id: data.idActivo }, include: { estado: true } });
    if (paraSolicitud) exigirSinTraslado(paraSolicitud.estado.nombreEstado);
    const ahora = new Date();
    const datosCreacion: Prisma.SolicitudUncheckedCreateInput = { ...data };
    // Con un caso de revisión abierto, nadie deja la solicitud aprobada de entrada: un administrador
    // entra directo a su cola final (nivel 1 implícito), pero la decisión espera al caso.
    const autoAprobarFinal = esAdminActivo(rolSolicitante) && !opciones.esperarCaso;

    if (autoAprobarFinal) {
      datosCreacion.estadoSolicitud = EstadoSolicitud.APROBADA;
      datosCreacion.idUsuarioApruebaNivel1 = data.idUsuarioSolicita;
      datosCreacion.fechaAprobacionNivel1 = ahora;
      datosCreacion.observacionesNivel1 = 'Aprobación automática: la devolución la registró el propio Administrador de Activos.';
      datosCreacion.idUsuarioAprueba = data.idUsuarioSolicita;
      datosCreacion.fechaRespuesta = ahora;
      datosCreacion.observacionesRespuesta = 'Aprobación automática: la devolución la registró el propio Administrador de Activos.';
    } else if (!requiereAprobacionNivel1(rolSolicitante)) {
      datosCreacion.estadoSolicitud = EstadoSolicitud.APROBADA_NIVEL_1;
      datosCreacion.idUsuarioApruebaNivel1 = data.idUsuarioSolicita;
      datosCreacion.fechaAprobacionNivel1 = ahora;
      datosCreacion.observacionesNivel1 = esAdminActivo(rolSolicitante)
        ? 'Primer nivel automático: la devolución la registró el Administrador de Activos; la decisión final espera el caso de revisión.'
        : 'Aprobación de primer nivel automática: la devolución la registró un técnico nivel 2.';
    }
    // Si requiere nivel 1 (TECNICO), no se toca nada: nace PENDIENTE (default del schema).

    const solicitud = await tx.solicitud.create({ data: datosCreacion });

    if (autoAprobarFinal) {
      await this.aplicarEfectoAprobacion(tx, solicitud.tipoSolicitud, data.idActivo);
    }

    if (requiereAprobacionNivel1(rolSolicitante)) {
      // Solo los TECNICO_II de la sede del activo (principal o cobertura Editar), no todo el rol.
      const activoSede = await tx.activo.findUnique({ where: { id: data.idActivo }, select: { idSede: true } });
      await this.notificaciones.notificarRol(
        RolNombre.TECNICO_II,
        {
          tipo: 'SOLICITUD_PENDIENTE_NIVEL1',
          titulo: `Nueva solicitud de ${data.tipoSolicitud.toLowerCase()} pendiente de aprobación`,
          mensaje: data.motivo,
          datos: { idSolicitud: solicitud.id, idActivo: data.idActivo, tipoSolicitud: data.tipoSolicitud },
        },
        { idSede: activoSede?.idSede ?? null },
      );
    } else if (!autoAprobarFinal) {
      for (const rolAdmin of ROLES_ADMIN_ACTIVO) {
        await this.notificaciones.notificarRol(rolAdmin, {
          tipo: 'SOLICITUD_PENDIENTE_FINAL',
          titulo: `Solicitud de ${data.tipoSolicitud.toLowerCase()} lista para tu decisión final`,
          mensaje: `Ya cuenta con la aprobación de primer nivel. ${data.motivo}`,
          datos: { idSolicitud: solicitud.id, idActivo: data.idActivo, tipoSolicitud: data.tipoSolicitud },
        });
      }
    }

    return solicitud;
  }

  /** Efecto físico de una BAJA/REVISION aprobada sobre el activo — compartido entre la
   * resolución manual (resolver(), más abajo) y la auto-aprobación de crearParaTx() de arriba. */
  private async aplicarEfectoAprobacion(tx: Prisma.TransactionClient, tipo: TipoSolicitud, idActivo: number): Promise<void> {
    await tx.$queryRaw`SELECT id FROM activos WHERE id = ${idActivo} FOR UPDATE`;
    const actual = await tx.activo.findUnique({ where: { id: idActivo }, include: { estado: true } });
    if (actual) exigirSinTraslado(actual.estado.nombreEstado);

    if (tipo === TipoSolicitud.BAJA) {
      const estadoBaja = await tx.estado.findUniqueOrThrow({ where: { nombreEstado: EstadoActivo.DADO_DE_BAJA } });
      await tx.activo.update({ where: { id: idActivo }, data: { idEstado: estadoBaja.id } });
    }
    if (tipo === TipoSolicitud.REVISION) {
      const estadoDisponible = await tx.estado.findUniqueOrThrow({ where: { nombreEstado: EstadoActivo.DISPONIBLE } });
      await tx.activo.update({ where: { id: idActivo }, data: { idEstado: estadoDisponible.id } });
    }
  }

  /**
   * Registra un REPLAQUETEO ya APROBADO y aplicado, dentro de la transacción del llamador. Es para
   * quien ya tiene la placa en la mano (ADMIN_ACTIVOS_TI en una devolución o una reaparición): deja
   * el mismo registro que dejaría pedirlo y aprobarlo, para que todos los replaqueteos se
   * consulten y se reporten en un solo lugar. `aplicarReplaqueteoEnFila` hace el efecto.
   */
  async registrarReplaqueteoAprobadoTx(
    tx: Prisma.TransactionClient,
    data: { idActivo: number; idUsuario: number; placaAnterior: string; placaNueva: string; motivo: string; idAsignacionOrigen?: number },
  ) {
    const ahora = new Date();
    return tx.solicitud.create({
      data: {
        idActivo: data.idActivo,
        idUsuarioSolicita: data.idUsuario,
        tipoSolicitud: TipoSolicitud.REPLAQUETEO,
        motivo: data.motivo,
        estadoSolicitud: EstadoSolicitud.APROBADA,
        idUsuarioAprueba: data.idUsuario,
        fechaRespuesta: ahora,
        observacionesRespuesta: 'Aprobación automática: la placa la registró directamente el Administrador de Activos.',
        placaAnterior: data.placaAnterior,
        placaNueva: data.placaNueva,
        idAsignacionOrigen: data.idAsignacionOrigen,
      },
    });
  }

  /**
   * La baja y el descuento de una devolución en la que entregaron la unidad de otro esperan al caso
   * de revisión: aprobarlos antes sería decidir sin saber si fue un préstamo, un intercambio o un
   * error de captura. Rechazar sí se permite (es negarse a aplicarlos).
   */
  private async exigirCasoResuelto(solicitud: { id: number; tipoSolicitud: TipoSolicitud; idAsignacionOrigen: number | null }) {
    const aplica = solicitud.tipoSolicitud === TipoSolicitud.BAJA || solicitud.tipoSolicitud === TipoSolicitud.DESCUENTO;
    if (!aplica || solicitud.idAsignacionOrigen === null) return;
    const caso = await this.prisma.casoUnidadAjena.findFirst({
      where: { idAsignacionOrigen: solicitud.idAsignacionOrigen, estado: EstadoCasoUnidadAjena.ABIERTO },
    });
    if (caso) {
      throw new BadRequestException(
        `Esta solicitud espera la resolución del caso de revisión #${caso.id} (el empleado entregó una unidad distinta a la asignada). Resuélvelo primero.`,
      );
    }
  }

  /**
   * Abre, dentro de la transacción del llamador, el REPLAQUETEO que nace de una devolución sin placa
   * (identidad confirmada y funcional). Siempre nace PENDIENTE y sin nivel 1, sea cual sea el rol de
   * quien registró la devolución: la placa es del área encargada y solo la entrega al aprobar
   * ADMIN_ACTIVOS_TI. Queda atada a la asignación para poder cerrar el pendiente de la devolución.
   */
  async crearReplaqueteoPendienteTx(
    tx: Prisma.TransactionClient,
    data: { idActivo: number; idUsuario: number; placaAnterior: string; motivo: string; idAsignacionOrigen: number },
  ) {
    const solicitud = await tx.solicitud.create({
      data: {
        idActivo: data.idActivo,
        idUsuarioSolicita: data.idUsuario,
        tipoSolicitud: TipoSolicitud.REPLAQUETEO,
        motivo: data.motivo,
        placaAnterior: data.placaAnterior,
        idAsignacionOrigen: data.idAsignacionOrigen,
      },
    });
    await this.notificaciones.notificarRol(RolNombre.ADMIN_ACTIVOS_TI, {
      tipo: 'SOLICITUD_PENDIENTE_FINAL',
      titulo: 'Replaqueteo pendiente: falta registrar una placa',
      mensaje: data.motivo,
      datos: { idSolicitud: solicitud.id, idActivo: data.idActivo, tipoSolicitud: TipoSolicitud.REPLAQUETEO },
    });
    return solicitud;
  }

  /** El REPLAQUETEO pendiente que abrió una devolución, si lo hay (devoluciones viejas no lo tienen). */
  buscarReplaqueteoPendienteDeAsignacion(idAsignacion: number) {
    return this.prisma.solicitud.findFirst({
      where: { idAsignacionOrigen: idAsignacion, tipoSolicitud: TipoSolicitud.REPLAQUETEO, estadoSolicitud: EstadoSolicitud.PENDIENTE },
    });
  }

  /**
   * Una unidad reapareció: sus BAJAS todavía sin decisión final ya no tienen sentido. Se rechazan
   * con la constancia de por qué y se devuelve la cuenta. El DESCUENTO no se toca (puede seguir
   * procediendo aunque la unidad aparezca tarde): se informan sus ids para que lo revise quien
   * decide.
   */
  async cancelarBajasPorReaparicion(tx: Prisma.TransactionClient, idActivo: number, usuarioId: number) {
    const pendientes = await tx.solicitud.findMany({
      where: {
        idActivo,
        estadoSolicitud: { in: [EstadoSolicitud.PENDIENTE, EstadoSolicitud.APROBADA_NIVEL_1] },
        tipoSolicitud: { in: [TipoSolicitud.BAJA, TipoSolicitud.DESCUENTO] },
      },
    });
    const bajas = pendientes.filter((p) => p.tipoSolicitud === TipoSolicitud.BAJA);
    const ahora = new Date();
    for (const baja of bajas) {
      await tx.solicitud.update({
        where: { id: baja.id },
        data: {
          estadoSolicitud: EstadoSolicitud.RECHAZADA,
          idUsuarioAprueba: usuarioId,
          fechaRespuesta: ahora,
          observacionesRespuesta: 'Cancelada automáticamente: la unidad reapareció físicamente.',
        },
      });
      await tx.historialActivo.create({
        data: {
          idActivo,
          idUsuario: usuarioId,
          accion: 'SOLICITUD_RECHAZADA',
          detalles: { idSolicitud: baja.id, observaciones: 'Cancelada automáticamente: la unidad reapareció físicamente.' },
        },
      });
    }
    return {
      bajasCanceladas: bajas.map((b) => b.id),
      descuentosPendientes: pendientes.filter((p) => p.tipoSolicitud === TipoSolicitud.DESCUENTO).map((d) => d.id),
    };
  }

  async create(dto: CreateSolicitudDto, usuarioId: number) {
    const activo = await this.prisma.activo.findUnique({
      where: { id: dto.idActivo },
      include: { estado: true },
    });
    if (!activo) throw new NotFoundException('Activo no encontrado');

    const esReplaqueteo = dto.tipoSolicitud === TipoSolicitud.REPLAQUETEO;
    // Una unidad dada de baja que reaparece es justamente el caso del replaqueteo: es la única
    // solicitud que admite sobre ella.
    if (activo.estado.nombreEstado === EstadoActivo.DADO_DE_BAJA && !esReplaqueteo) {
      throw new BadRequestException('El activo ya está dado de baja, no admite nuevas solicitudes');
    }
    if (esReplaqueteo && activo.estado.nombreEstado === EstadoActivo.ASIGNADO) {
      throw new BadRequestException('El activo está asignado a un empleado: devuélvelo antes de pedir su replaqueteo.');
    }

    // El replaqueteo convive con otras solicitudes (p. ej. la baja de la misma unidad): solo se
    // impide duplicarlo con otro replaqueteo pendiente.
    const solicitudExistente = await this.prisma.solicitud.findFirst({
      where: {
        idActivo: dto.idActivo,
        estadoSolicitud: EstadoSolicitud.PENDIENTE,
        tipoSolicitud: esReplaqueteo ? TipoSolicitud.REPLAQUETEO : { not: TipoSolicitud.REPLAQUETEO },
      },
    });
    if (solicitudExistente) {
      throw new BadRequestException(
        esReplaqueteo ? 'Ya existe una solicitud de replaqueteo pendiente para este activo' : 'Ya existe una solicitud pendiente para este activo',
      );
    }

    const solicitud = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM activos WHERE id = ${dto.idActivo} FOR UPDATE`;
      const actual = await tx.activo.findUnique({ where: { id: dto.idActivo }, include: { estado: true } });
      if (actual) exigirSinTraslado(actual.estado.nombreEstado);
      const nueva = await tx.solicitud.create({
        data: {
          idActivo: dto.idActivo,
          idUsuarioSolicita: usuarioId,
          tipoSolicitud: dto.tipoSolicitud,
          motivo: dto.motivo,
          placaAnterior: esReplaqueteo ? activo.numeroActivo : undefined,
        },
      });

      // Mientras espera la placa la unidad no puede asignarse: queda en revisión. Una dada de baja
      // se deja como está hasta que se apruebe.
      if (esReplaqueteo && activo.estado.nombreEstado === EstadoActivo.DISPONIBLE) {
        const estadoRevision = await tx.estado.findUniqueOrThrow({ where: { nombreEstado: EstadoActivo.EN_REVISION } });
        await tx.activo.update({ where: { id: dto.idActivo }, data: { idEstado: estadoRevision.id } });
      }

      await tx.historialActivo.create({
        data: {
          idActivo: dto.idActivo,
          idUsuario: usuarioId,
          accion: `SOLICITUD_${dto.tipoSolicitud}`,
          detalles: { idSolicitud: nueva.id, motivo: dto.motivo, ...(esReplaqueteo ? { placaActual: activo.numeroActivo } : {}) },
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

    for (const rolAdmin of ROLES_ADMIN_ACTIVO) {
      await this.notificaciones.notificarRol(rolAdmin, {
        tipo: 'SOLICITUD_PENDIENTE_FINAL',
        titulo: `Nueva solicitud de ${dto.tipoSolicitud.toLowerCase()}`,
        mensaje: `Activo ${activo.numeroActivo} — ${dto.motivo}`,
        datos: { idSolicitud: solicitud.id, idActivo: dto.idActivo, tipoSolicitud: dto.tipoSolicitud },
      });
    }

    return solicitud;
  }

  async aprobar(solicitudId: number, usuarioAprobadorId: number, dto: ResolverSolicitudDto) {
    return this.resolver(solicitudId, usuarioAprobadorId, EstadoSolicitud.APROBADA, dto);
  }

  async rechazar(solicitudId: number, usuarioAprobadorId: number, dto: ResolverSolicitudDto) {
    return this.resolver(solicitudId, usuarioAprobadorId, EstadoSolicitud.RECHAZADA, dto);
  }

  private async actualizarDecision(
    tx: Prisma.TransactionClient,
    id: number,
    estadoEsperado: EstadoSolicitud,
    data: Prisma.SolicitudUncheckedUpdateInput,
  ) {
    try {
      return await tx.solicitud.update({ where: { id, estadoSolicitud: estadoEsperado }, data });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
        throw new BadRequestException('Esta solicitud ya cambió de estado. Actualiza antes de resolverla.');
      }
      throw error;
    }
  }

  /**
   * Aprobación de primer nivel (TECNICO_II), solo para Solicitudes generadas automáticamente
   * por una devolución irregular (idAsignacionOrigen != null). No cambia el estado del activo
   * todavía: solo habilita que ADMIN_ACTIVOS_TI/ADMIN_SISTEMA la resuelva de forma final
   * (aprobar()/rechazar() de arriba). Rechazar en este nivel SÍ termina el proceso (no llega al
   * administrador) — usa resolver() con RECHAZADA para eso, no este método.
   */
  async aprobarNivel1(solicitudId: number, usuarioId: number, dto: ResolverSolicitudDto, rol?: string) {
    const solicitud = await this.prisma.solicitud.findUnique({ where: { id: solicitudId }, include: { activo: { select: { idSede: true } } } });
    if (!solicitud) throw new NotFoundException('Solicitud no encontrada');
    await this.exigirSedeDelTecnico(usuarioId, rol, solicitud.activo.idSede);
    if (!requiereNivel1(solicitud)) {
      throw new BadRequestException('Esta solicitud no requiere aprobación de primer nivel (fue creada manualmente)');
    }
    if (solicitud.estadoSolicitud !== EstadoSolicitud.PENDIENTE) {
      throw new BadRequestException('Esta solicitud ya no está pendiente de aprobación de primer nivel');
    }
    await this.exigirCasoResuelto(solicitud);

    const actualizada = await this.actualizarDecision(this.prisma, solicitudId, EstadoSolicitud.PENDIENTE, {
      estadoSolicitud: EstadoSolicitud.APROBADA_NIVEL_1,
      idUsuarioApruebaNivel1: usuarioId,
      fechaAprobacionNivel1: new Date(),
      observacionesNivel1: dto.observacionesRespuesta,
    });

    // Gap detectado: hasta ahora nadie se enteraba de que una solicitud quedó lista para la
    // decisión final — el Administrador de Activos solo la encontraba haciendo polling manual.
    for (const rolAdmin of ROLES_ADMIN_ACTIVO) {
      await this.notificaciones.notificarRol(rolAdmin, {
        tipo: 'SOLICITUD_PENDIENTE_FINAL',
        titulo: `Solicitud de ${actualizada.tipoSolicitud.toLowerCase()} lista para tu decisión final`,
        mensaje: `Aprobada en primer nivel. ${actualizada.motivo}`,
        datos: { idSolicitud: actualizada.id, idActivo: actualizada.idActivo, tipoSolicitud: actualizada.tipoSolicitud },
      });
    }

    return actualizada;
  }

  /** 403 si el técnico no tiene la sede del activo con acceso Editar (id directo, cobertura Ver o sede ajena). */
  private async exigirSedeDelTecnico(usuarioId: number, rol: string | undefined, idSede: number | null) {
    if (!rol) return;
    exigirSedeEditable(await this.sedesAcceso.accesoDe(usuarioId, rol), idSede);
  }

  private async liberarActivoPorRechazoDeDescuento(
    tx: Prisma.TransactionClient,
    solicitud: { tipoSolicitud: TipoSolicitud; idActivo: number; idAsignacionOrigen: number | null },
  ) {
    if (solicitud.tipoSolicitud !== TipoSolicitud.DESCUENTO) return;
    if (solicitud.idAsignacionOrigen !== null && await tx.casoUnidadAjena.findFirst({
      where: { idAsignacionOrigen: solicitud.idAsignacionOrigen, estado: EstadoCasoUnidadAjena.ABIERTO },
    })) return;

    const disponible = await tx.estado.findUniqueOrThrow({ where: { nombreEstado: EstadoActivo.DISPONIBLE } });
    const { count } = await tx.activo.updateMany({
      where: {
        id: solicitud.idActivo,
        estado: { nombreEstado: EstadoActivo.EN_REVISION },
        asignaciones: { none: { fechaDevolucion: null } },
      },
      data: { idEstado: disponible.id },
    });
    if (count) return { estadoAnterior: EstadoActivo.EN_REVISION, estadoNuevo: EstadoActivo.DISPONIBLE };
  }

  /** Rechazo de primer nivel: termina el proceso aquí mismo, no llega al Administrador de Activos. */
  async rechazarNivel1(solicitudId: number, usuarioId: number, dto: ResolverSolicitudDto, rol?: string) {
    const solicitud = await this.prisma.solicitud.findUnique({
      where: { id: solicitudId },
      include: { activo: true, usuarioSolicita: true },
    });
    if (!solicitud) throw new NotFoundException('Solicitud no encontrada');
    await this.exigirSedeDelTecnico(usuarioId, rol, solicitud.activo.idSede);
    if (!requiereNivel1(solicitud)) {
      throw new BadRequestException('Esta solicitud no requiere aprobación de primer nivel (fue creada manualmente)');
    }
    if (solicitud.estadoSolicitud !== EstadoSolicitud.PENDIENTE) {
      throw new BadRequestException('Esta solicitud ya no está pendiente de aprobación de primer nivel');
    }

    const actualizada = await this.prisma.$transaction(async (tx) => {
      const solicitudActualizada = await this.actualizarDecision(tx, solicitudId, EstadoSolicitud.PENDIENTE, {
        estadoSolicitud: EstadoSolicitud.RECHAZADA,
        idUsuarioApruebaNivel1: usuarioId,
        fechaAprobacionNivel1: new Date(),
        observacionesNivel1: dto.observacionesRespuesta,
        // Se dejan también los campos de decisión final para que quede claro, consultando
        // solo esos campos, que el proceso terminó (sin necesidad de mirar el nivel 1 aparte).
        idUsuarioAprueba: usuarioId,
        fechaRespuesta: new Date(),
        observacionesRespuesta: dto.observacionesRespuesta,
      });

      const cambioEstado = await this.liberarActivoPorRechazoDeDescuento(tx, solicitud);
      await tx.historialActivo.create({
        data: {
          idActivo: solicitud.idActivo,
          idUsuario: usuarioId,
          accion: 'SOLICITUD_RECHAZADA_NIVEL_1',
          detalles: { idSolicitud: solicitudId, observaciones: dto.observacionesRespuesta, ...cambioEstado },
        },
      });

      return solicitudActualizada;
    });

    await this.mail.enviar(
      solicitud.usuarioSolicita.email,
      `Tu solicitud de ${solicitud.tipoSolicitud.toLowerCase()} fue rechazada`,
      `<p>La solicitud para el activo <b>${solicitud.activo.numeroActivo}</b> fue rechazada en la revisión de primer nivel.</p>
       <p>Observaciones: ${dto.observacionesRespuesta ?? '-'}</p>`,
    );

    await this.notificaciones.notificarUsuario(solicitud.idUsuarioSolicita, {
      tipo: 'SOLICITUD_RECHAZADA',
      titulo: `Tu solicitud de ${solicitud.tipoSolicitud.toLowerCase()} fue rechazada`,
      mensaje: `Activo ${solicitud.activo.numeroActivo} — rechazada en la revisión de primer nivel. ${dto.observacionesRespuesta ?? ''}`.trim(),
      datos: { idSolicitud: solicitudId, idActivo: solicitud.idActivo, tipoSolicitud: solicitud.tipoSolicitud },
    });

    return actualizada;
  }

  private async resolver(
    solicitudId: number,
    usuarioAprobadorId: number,
    decision: EstadoSolicitud,
    dto: ResolverSolicitudDto,
  ) {
    const solicitud = await this.prisma.solicitud.findUnique({
      where: { id: solicitudId },
      include: { activo: { include: { estado: true } }, usuarioSolicita: true },
    });
    if (!solicitud) throw new NotFoundException('Solicitud no encontrada');

    // Aprobar un replaqueteo es entregar la placa: sin ella no hay nada que aplicar.
    const placa = dto.placa?.trim();
    const aprobandoReplaqueteo = solicitud.tipoSolicitud === TipoSolicitud.REPLAQUETEO && decision === EstadoSolicitud.APROBADA;
    if (aprobandoReplaqueteo && !placa) {
      throw new BadRequestException('Para aprobar un replaqueteo envía "placa": la nueva, o la misma si el área confirma que la conserva.');
    }

    // Las solicitudes generadas por una devolución (idAsignacionOrigen != null) exigen que
    // TECNICO_II ya haya dado el visto bueno de primer nivel antes de que el Administrador de
    // Activos pueda resolverlas de forma final.
    if (requiereNivel1(solicitud) && solicitud.estadoSolicitud === EstadoSolicitud.PENDIENTE) {
      throw new ForbiddenException(
        'Esta solicitud requiere primero la aprobación de primer nivel (TECNICO_II) — ver PATCH /solicitudes/:id/aprobar-nivel1',
      );
    }
    const estadoResoluble = requiereNivel1(solicitud) ? EstadoSolicitud.APROBADA_NIVEL_1 : EstadoSolicitud.PENDIENTE;
    if (solicitud.estadoSolicitud !== estadoResoluble) {
      throw new BadRequestException('Esta solicitud ya fue resuelta anteriormente');
    }
    if (decision === EstadoSolicitud.APROBADA) await this.exigirCasoResuelto(solicitud);

    const resultado = await this.prisma.$transaction(async (tx) => {
      const solicitudActualizada = await this.actualizarDecision(tx, solicitudId, estadoResoluble, {
        estadoSolicitud: decision,
        idUsuarioAprueba: usuarioAprobadorId,
        fechaRespuesta: new Date(),
        observacionesRespuesta: dto.observacionesRespuesta,
        ...(aprobandoReplaqueteo ? { placaNueva: placa } : {}),
      });

      // Si se aprueba BAJA -> DADO_DE_BAJA; si se aprueba REVISION -> vuelve a DISPONIBLE
      // (ver aplicarEfectoAprobacion, compartido con la auto-aprobación de crearParaTx()).
      // Un REPLAQUETEO rechazado no toca la unidad: sigue donde estaba (EN_REVISION) con la observación.
      if (aprobandoReplaqueteo) {
        await aplicarReplaqueteoEnFila(tx, {
          idActivo: solicitud.idActivo,
          placaActual: solicitud.activo.numeroActivo,
          estadoActual: solicitud.activo.estado.nombreEstado as EstadoActivo,
          placa: placa!,
          usuarioId: usuarioAprobadorId,
          idSolicitud: solicitud.id,
        });
        // Si nació de una devolución sin placa, el informe de esa devolución deja de decir "pendiente".
        if (solicitud.idAsignacionOrigen) {
          await cerrarPendienteDeReplaqueteo(tx, {
            asignacionId: solicitud.idAsignacionOrigen,
            placaAnterior: solicitud.activo.numeroActivo,
            placa: placa!,
            usuarioId: usuarioAprobadorId,
          });
        }
      } else if (decision === EstadoSolicitud.APROBADA) {
        await this.aplicarEfectoAprobacion(tx, solicitud.tipoSolicitud, solicitud.idActivo);
      }

      const cambioEstado = decision === EstadoSolicitud.RECHAZADA
        ? await this.liberarActivoPorRechazoDeDescuento(tx, solicitud)
        : undefined;
      await tx.historialActivo.create({
        data: {
          idActivo: solicitud.idActivo,
          idUsuario: usuarioAprobadorId,
          accion: `SOLICITUD_${decision}`,
          detalles: { idSolicitud: solicitudId, observaciones: dto.observacionesRespuesta, ...cambioEstado },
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

    await this.notificaciones.notificarUsuario(solicitud.idUsuarioSolicita, {
      tipo: 'SOLICITUD_RESUELTA',
      titulo: `Tu solicitud de ${solicitud.tipoSolicitud.toLowerCase()} fue ${decision.toLowerCase()}`,
      mensaje: `Activo ${solicitud.activo.numeroActivo}. ${dto.observacionesRespuesta ?? ''}`.trim(),
      datos: { idSolicitud: solicitudId, idActivo: solicitud.idActivo, tipoSolicitud: solicitud.tipoSolicitud, decision },
    });

    return resultado;
  }

  /**
   * Cola accionable por ADMIN_ACTIVOS_TI: solicitudes manuales pendientes (idAsignacionOrigen
   * null, un solo nivel) + solicitudes de devolución que ya pasaron el nivel 1 y esperan la
   * aprobación final. Las que todavía esperan nivel 1 NO aparecen aquí — ver findPendientesNivel1().
   */
  async findPendientes(q?: PaginacionQuery, user?: { id: number; rol: string }) {
    const acceso = user ? await this.sedesAcceso.accesoDe(user.id, user.rol) : undefined;
    const filtroSede = acceso ? filtroSedesActivo(acceso) : undefined;
    const where: Prisma.SolicitudWhereInput = {
      ...(filtroSede ? { activo: filtroSede } : {}),
      OR: [
        { estadoSolicitud: EstadoSolicitud.PENDIENTE, idAsignacionOrigen: null },
        { estadoSolicitud: EstadoSolicitud.PENDIENTE, tipoSolicitud: TipoSolicitud.REPLAQUETEO },
        { estadoSolicitud: EstadoSolicitud.APROBADA_NIVEL_1 },
      ],
    };
    const pagina = await paginarConsulta(
      q,
      () => this.prisma.solicitud.count({ where }),
      (rango) =>
        this.prisma.solicitud.findMany({
          where,
          include: { activo: true, usuarioSolicita: { select: { id: true, email: true } } },
          orderBy: { fechaSolicitud: 'asc' },
          ...rango,
        }),
    );
    // Cobertura solo-Ver: se muestra la fila, pero el front no ofrece acciones (y el back las rechaza).
    return acceso ? { ...pagina, items: pagina.items.map((i) => ({ ...i, soloLectura: esSoloLectura(acceso, i.activo.idSede) })) } : pagina;
  }

  /** Cola accionable por TECNICO_II: solicitudes generadas por una devolución, sin resolver aún. */
  async findPendientesNivel1(q?: PaginacionQuery, user?: { id: number; rol: string }) {
    const acceso = user ? await this.sedesAcceso.accesoDe(user.id, user.rol) : undefined;
    const filtroSede = acceso ? filtroSedesActivo(acceso) : undefined;
    const where: Prisma.SolicitudWhereInput = {
      ...(filtroSede ? { activo: filtroSede } : {}),
      estadoSolicitud: EstadoSolicitud.PENDIENTE,
      idAsignacionOrigen: { not: null },
      tipoSolicitud: { not: TipoSolicitud.REPLAQUETEO },
    };
    const pagina = await paginarConsulta(
      q,
      () => this.prisma.solicitud.count({ where }),
      (rango) =>
        this.prisma.solicitud.findMany({
          where,
          include: {
            activo: true,
            usuarioSolicita: { select: { id: true, email: true } },
            asignacionOrigen: { include: { empleado: true } },
          },
          orderBy: { fechaSolicitud: 'asc' },
          ...rango,
        }),
    );
    return acceso ? { ...pagina, items: pagina.items.map((i) => ({ ...i, soloLectura: esSoloLectura(acceso, i.activo.idSede) })) } : pagina;
  }

  private async filtroDescuentosResueltos(user: { id: number; rol: string }): Promise<Prisma.SolicitudWhereInput> {
    const acceso = await this.sedesAcceso.accesoDe(user.id, user.rol);
    const activo = filtroSedesActivo(acceso);
    return {
      tipoSolicitud: TipoSolicitud.DESCUENTO,
      estadoSolicitud: { in: ESTADOS_RESUELTOS },
      ...(activo ? { activo } : {}),
    };
  }

  async listarDescuentos(filtros: ListarDescuentosQueryDto, user: { id: number; rol: string }) {
    const where: Prisma.SolicitudWhereInput = {
      ...await this.filtroDescuentosResueltos(user),
      ...(filtros.cedula ? { asignacionOrigen: { empleado: { identificacion: filtros.cedula } } } : {}),
    };
    return paginarConsulta(
      filtros,
      () => this.prisma.solicitud.count({ where }),
      (rango) => this.prisma.solicitud.findMany({
        where,
        select: DESCUENTO_LISTADO,
        orderBy: [{ fechaRespuesta: { sort: 'desc', nulls: 'last' } }, { id: 'desc' }],
        ...rango,
      }),
    );
  }

  async detalleDescuento(id: number, user: { id: number; rol: string }) {
    const descuento = await this.prisma.solicitud.findFirst({
      where: { ...await this.filtroDescuentosResueltos(user), id },
      select: {
        ...DESCUENTO_LISTADO,
        usuarioSolicita: { select: { nombre: true } },
        usuarioApruebaNivel1: { select: { nombre: true } },
        usuarioAprueba: { select: { nombre: true } },
        fechaAprobacionNivel1: true,
        observacionesNivel1: true,
        observacionesRespuesta: true,
        asignacionOrigen: {
          select: {
            empleado: EMPLEADO_DESCUENTO,
            fechaDevolucion: true,
            estadoDevolucion: true,
            clasificacionObservacion: true,
            observacionesDevolucion: true,
          },
        },
      },
    });
    if (!descuento) throw new NotFoundException('Descuento no encontrado');
    return descuento;
  }

  /** Solicitudes ya resueltas (aprobadas o rechazadas, en cualquier nivel), la más reciente primero. */
  findHistorial(filtros: ListarHistorialSolicitudesQueryDto) {
    const { estado, tipo, desde, hasta, q } = filtros;
    const fin = hasta ? new Date(hasta.getTime() + 24 * 60 * 60 * 1000 - 1) : undefined;
    const where: Prisma.SolicitudWhereInput = {
      estadoSolicitud: estado ?? { in: ESTADOS_RESUELTOS },
      ...(tipo ? { tipoSolicitud: tipo } : {}),
      ...(desde || fin ? { fechaRespuesta: { ...(desde ? { gte: desde } : {}), ...(fin ? { lte: fin } : {}) } } : {}),
      ...(q
        ? {
            OR: [
              { activo: { numeroActivo: { contains: q, mode: 'insensitive' } } },
              { asignacionOrigen: { empleado: { nombre: { contains: q, mode: 'insensitive' } } } },
              { asignacionOrigen: { empleado: { identificacion: { contains: q } } } },
            ],
          }
        : {}),
    };
    return paginarConsulta(
      filtros,
      () => this.prisma.solicitud.count({ where }),
      (rango) =>
        this.prisma.solicitud.findMany({
          where,
          include: {
            activo: { select: { id: true, numeroActivo: true } },
            usuarioSolicita: { select: { id: true, nombre: true, email: true } },
            usuarioApruebaNivel1: { select: { id: true, nombre: true } },
            usuarioAprueba: { select: { id: true, nombre: true } },
            asignacionOrigen: { select: { empleado: { select: { id: true, nombre: true, identificacion: true } } } },
          },
          orderBy: [{ fechaRespuesta: 'desc' }, { id: 'desc' }],
          ...rango,
        }),
    );
  }
}
