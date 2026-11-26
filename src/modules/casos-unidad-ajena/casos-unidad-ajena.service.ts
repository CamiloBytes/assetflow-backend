import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import {
  Activo,
  EstadoActivo,
  EstadoCasoUnidadAjena,
  EstadoSolicitud,
  Prisma,
  ResolucionCasoUnidadAjena,
  TipoSolicitud,
} from '@prisma/client';
import { RolNombre } from '../../common/enums/rol.enum';
import { PaginacionQuery, paginarConsulta } from '../../common/pagination/paginacion.util';
import { PrismaService } from '../../prisma/prisma.service';
import { SedesAccesoService, filtroSedesActivo } from '../permisos/sedes-acceso.service';
import { NotificacionesService } from '../notificaciones/notificaciones.service';
import { ListarCasosUnidadAjenaQueryDto, ResolverCasoUnidadAjenaDto } from './dto/casos-unidad-ajena.dto';

/**
 * Resoluciones que dan la razón al empleado: la baja y el descuento de la unidad asignada dejan de
 * proceder. Con DEVOLUCION_INCORRECTA_CONFIRMADA siguen su curso, y con DATO_INCONSISTENTE solo se
 * libera el caso (decide la cola normal de solicitudes).
 */
const RESOLUCIONES_QUE_EXONERAN: ResolucionCasoUnidadAjena[] = [
  ResolucionCasoUnidadAjena.INTERCAMBIO_ENTRE_EMPLEADOS,
  ResolucionCasoUnidadAjena.PRESTAMO_AUTORIZADO,
  ResolucionCasoUnidadAjena.ERROR_DE_CAPTURA,
];

const NOTA_CANCELACION = 'Cancelada automáticamente: el caso de revisión se resolvió a favor del empleado.';

export interface AbrirCasoUnidadAjenaParams {
  idAsignacionOrigen: number;
  idEmpleadoEntrega: number;
  activoAsignado: Pick<Activo, 'id' | 'numeroActivo'>;
  activoRecibido: Pick<Activo, 'id' | 'numeroActivo' | 'idEstado'>;
  usuarioId: number;
  observacion: string;
  codigoOperacion: string | null;
}

@Injectable()
export class CasosUnidadAjenaService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notificaciones: NotificacionesService,
    private readonly sedesAcceso: SedesAccesoService,
  ) {}

  /**
   * Abre el caso dentro de la transacción de la devolución. Debe llamarse ANTES de tocar la unidad
   * recibida: guarda su estado y su titular tal como llegó. No modifica la asignación de la unidad
   * ajena. Si otro empleado ya entregó justo la unidad que este tenía (y este entregó la suya),
   * enlaza ambos casos como un posible intercambio.
   */
  async abrirTx(tx: Prisma.TransactionClient, p: AbrirCasoUnidadAjenaParams) {
    const estado = await tx.estado.findUnique({ where: { id: p.activoRecibido.idEstado } });
    const asignacionTitular = await tx.asignacion.findFirst({
      where: { idActivo: p.activoRecibido.id, fechaDevolucion: null },
    });
    const espejo = await tx.casoUnidadAjena.findFirst({
      where: {
        estado: EstadoCasoUnidadAjena.ABIERTO,
        idActivoAsignado: p.activoRecibido.id,
        idActivoRecibido: p.activoAsignado.id,
      },
    });

    const caso = await tx.casoUnidadAjena.create({
      data: {
        idAsignacionOrigen: p.idAsignacionOrigen,
        idActivoAsignado: p.activoAsignado.id,
        idActivoRecibido: p.activoRecibido.id,
        idEmpleadoEntrega: p.idEmpleadoEntrega,
        idEmpleadoTitular: asignacionTitular?.idEmpleado ?? null,
        idAsignacionTitular: asignacionTitular?.id ?? null,
        estadoActivoRecibido: estado?.nombreEstado ?? 'DESCONOCIDO',
        observacionTecnico: p.observacion,
        idUsuarioRecibe: p.usuarioId,
        codigoOperacion: p.codigoOperacion,
        idCasoRelacionado: espejo?.id ?? null,
      },
    });

    const detalles = {
      idCaso: caso.id,
      codigoOperacion: p.codigoOperacion,
      posibleIntercambioConCaso: espejo?.id ?? null,
    };
    for (const idActivo of [p.activoAsignado.id, p.activoRecibido.id]) {
      await tx.historialActivo.create({
        data: { idActivo, idUsuario: p.usuarioId, accion: 'CASO_UNIDAD_AJENA_ABIERTO', detalles },
      });
    }

    const aviso = {
      tipo: 'CASO_UNIDAD_AJENA',
      titulo: espejo ? 'Posible intercambio de unidades entre empleados' : 'Entregaron una unidad distinta a la asignada',
      mensaje: `Se esperaba ${p.activoAsignado.numeroActivo} y llegó ${p.activoRecibido.numeroActivo}. ${p.observacion}`,
      datos: { idCaso: caso.id, idActivoRecibido: p.activoRecibido.id, idActivoAsignado: p.activoAsignado.id },
    };
    await this.notificaciones.notificarRol(RolNombre.ADMIN_ACTIVOS_TI, aviso);
    // Nivel 2: las sedes de las dos unidades implicadas (una sola vez si coinciden).
    const sedes = await tx.activo.findMany({
      where: { id: { in: [p.activoAsignado.id, p.activoRecibido.id] } },
      select: { idSede: true },
    });
    for (const idSede of new Set(sedes.map((a) => a.idSede).filter((id): id is number => id != null))) {
      await this.notificaciones.notificarRol(RolNombre.TECNICO_II, aviso, { idSede });
    }

    return caso;
  }

  async listar(filtros: ListarCasosUnidadAjenaQueryDto, user?: { id: number; rol: string }) {
    const { estado, q } = filtros;
    // El nivel 2 ve los casos cuyas unidades (asignada o recibida) estén en sus sedes.
    const filtroSede = user ? filtroSedesActivo(await this.sedesAcceso.accesoDe(user.id, user.rol)) : undefined;
    const where: Prisma.CasoUnidadAjenaWhereInput = {
      ...(filtroSede ? { AND: [{ OR: [{ activoAsignado: filtroSede }, { activoRecibido: filtroSede }] }] } : {}),
      ...(estado ? { estado } : {}),
      ...(q
        ? {
            OR: [
              { activoAsignado: { numeroActivo: { contains: q, mode: 'insensitive' } } },
              { activoRecibido: { numeroActivo: { contains: q, mode: 'insensitive' } } },
              { empleadoEntrega: { nombre: { contains: q, mode: 'insensitive' } } },
              { empleadoEntrega: { identificacion: { contains: q } } },
              { empleadoTitular: { nombre: { contains: q, mode: 'insensitive' } } },
              { empleadoTitular: { identificacion: { contains: q } } },
            ],
          }
        : {}),
    };
    return paginarConsulta(
      filtros as PaginacionQuery,
      () => this.prisma.casoUnidadAjena.count({ where }),
      (rango) =>
        this.prisma.casoUnidadAjena.findMany({
          where,
          include: {
            activoAsignado: { select: { id: true, numeroActivo: true } },
            activoRecibido: { select: { id: true, numeroActivo: true, estado: true } },
            empleadoEntrega: { select: { id: true, nombre: true, identificacion: true } },
            empleadoTitular: { select: { id: true, nombre: true, identificacion: true } },
          },
          orderBy: { fechaRecepcion: 'desc' },
          ...rango,
        }),
    );
  }

  /** Todo lo que necesita quien valida el caso, en una sola respuesta. */
  async obtener(id: number, user?: { id: number; rol: string }) {
    const caso = await this.prisma.casoUnidadAjena.findUnique({
      where: { id },
      include: {
        activoAsignado: { include: { tipoActivo: true, estado: true } },
        activoRecibido: { include: { tipoActivo: true, estado: true } },
        empleadoEntrega: { select: { id: true, nombre: true, identificacion: true } },
        empleadoTitular: { select: { id: true, nombre: true, identificacion: true } },
        usuarioRecibe: { select: { id: true, nombre: true } },
        usuarioResuelve: { select: { id: true, nombre: true } },
      },
    });
    if (!caso) throw new NotFoundException('Caso no encontrado');
    if (user) {
      const acceso = await this.sedesAcceso.accesoDe(user.id, user.rol);
      const visibles = [...acceso.editar, ...acceso.ver];
      const sedes = [caso.activoAsignado.idSede, caso.activoRecibido.idSede];
      if (!acceso.todas && !sedes.some((x) => x !== null && visibles.includes(x))) {
        throw new NotFoundException('Caso no encontrado');
      }
    }

    const [espejo, historialUnidadRecibida, solicitudes] = await Promise.all([
      this.buscarEspejo(this.prisma, caso),
      this.prisma.historialActivo.findMany({
        where: { idActivo: caso.idActivoRecibido },
        orderBy: { fechaAccion: 'desc' },
        take: 50,
      }),
      this.prisma.solicitud.findMany({
        where: { idAsignacionOrigen: caso.idAsignacionOrigen },
        select: { id: true, tipoSolicitud: true, estadoSolicitud: true, idActivo: true },
      }),
    ]);

    const resumirUnidad = (a: typeof caso.activoAsignado) => ({
      id: a.id,
      placa: a.numeroActivo,
      marca: a.tipoActivo.marca,
      modelo: a.tipoActivo.modelo,
      serial: a.serial,
      estadoActual: a.estado.nombreEstado,
    });

    return {
      id: caso.id,
      estado: caso.estado,
      fechaRecepcion: caso.fechaRecepcion,
      codigoOperacion: caso.codigoOperacion,
      unidadAsignada: resumirUnidad(caso.activoAsignado),
      unidadRecibida: { ...resumirUnidad(caso.activoRecibido), estadoAlRecibirla: caso.estadoActivoRecibido },
      entregadaPor: caso.empleadoEntrega,
      titularDeLaUnidadRecibida: caso.empleadoTitular,
      sigueAsignadaAlTitular: Boolean(caso.idAsignacionTitular && caso.estadoActivoRecibido === EstadoActivo.ASIGNADO),
      recibidaPor: caso.usuarioRecibe,
      observacionDelTecnico: caso.observacionTecnico,
      casoEspejo: espejo ? { id: espejo.id, estado: espejo.estado } : null,
      solicitudesAsociadas: solicitudes,
      resolucion: caso.resolucion
        ? {
            resolucion: caso.resolucion,
            observaciones: caso.observacionesResolucion,
            resueltoPor: caso.usuarioResuelve,
            fecha: caso.fechaResolucion,
          }
        : null,
      historialUnidadRecibida,
    };
  }

  async resolver(id: number, dto: ResolverCasoUnidadAjenaDto, usuarioId: number) {
    const caso = await this.prisma.casoUnidadAjena.findUnique({ where: { id } });
    if (!caso) throw new NotFoundException('Caso no encontrado');
    if (caso.estado !== EstadoCasoUnidadAjena.ABIERTO) throw new BadRequestException('Este caso ya fue resuelto.');

    const esIntercambio = dto.resolucion === ResolucionCasoUnidadAjena.INTERCAMBIO_ENTRE_EMPLEADOS;
    const espejo = await this.buscarEspejo(this.prisma, caso);
    if (esIntercambio) {
      if (!espejo) {
        throw new BadRequestException(
          'No hay un caso espejo: un intercambio se confirma cuando el otro empleado ya entregó la unidad de este. ' +
            'Resuélvelo como otra causa, o espera a que se registre la otra devolución.',
        );
      }
      if (espejo.estado !== EstadoCasoUnidadAjena.ABIERTO) {
        throw new BadRequestException('El caso espejo ya fue resuelto; no se puede confirmar el intercambio.');
      }
    }
    // Un intercambio se cierra por parejas: es un solo hecho visto desde los dos empleados.
    const casos = esIntercambio ? [caso, espejo!] : [caso];

    await this.prisma.$transaction(async (tx) => {
      const ahora = new Date();
      for (const c of casos) {
        await tx.casoUnidadAjena.update({
          where: { id: c.id },
          data: {
            estado: EstadoCasoUnidadAjena.RESUELTO,
            resolucion: dto.resolucion,
            observacionesResolucion: dto.observaciones.trim(),
            idUsuarioResuelve: usuarioId,
            fechaResolucion: ahora,
          },
        });
        for (const idActivo of [c.idActivoAsignado, c.idActivoRecibido]) {
          await tx.historialActivo.create({
            data: {
              idActivo,
              idUsuario: usuarioId,
              accion: 'CASO_UNIDAD_AJENA_RESUELTO',
              detalles: { idCaso: c.id, resolucion: dto.resolucion, observaciones: dto.observaciones.trim() },
            },
          });
        }
        if (RESOLUCIONES_QUE_EXONERAN.includes(dto.resolucion)) {
          await this.exonerarEmpleado(tx, c, usuarioId, dto.resolucion);
        }
      }
    });

    for (const c of casos) {
      await this.notificaciones.notificarUsuario(c.idUsuarioRecibe, {
        tipo: 'CASO_UNIDAD_AJENA_RESUELTO',
        titulo: 'Se resolvió el caso de la unidad distinta a la asignada',
        mensaje: `Resolución: ${dto.resolucion}. ${dto.observaciones.trim()}`,
        datos: { idCaso: c.id, resolucion: dto.resolucion },
      });
    }

    return this.obtener(id);
  }

  /**
   * Da la razón al empleado: rechaza la baja y el descuento que la devolución dejó sin decidir y
   * abre una REVISION de la unidad que debía devolver, para que alguien defina dónde está y en qué
   * estado queda (sin ella quedaría EN_REVISION para siempre, porque ya no tiene baja que la mueva).
   */
  private async exonerarEmpleado(
    tx: Prisma.TransactionClient,
    caso: { id: number; idAsignacionOrigen: number; idActivoAsignado: number },
    usuarioId: number,
    resolucion: ResolucionCasoUnidadAjena,
  ) {
    const pendientes = await tx.solicitud.findMany({
      where: {
        idAsignacionOrigen: caso.idAsignacionOrigen,
        tipoSolicitud: { in: [TipoSolicitud.BAJA, TipoSolicitud.DESCUENTO] },
        estadoSolicitud: { in: [EstadoSolicitud.PENDIENTE, EstadoSolicitud.APROBADA_NIVEL_1] },
      },
    });
    const ahora = new Date();
    for (const s of pendientes) {
      await tx.solicitud.update({
        where: { id: s.id },
        data: {
          estadoSolicitud: EstadoSolicitud.RECHAZADA,
          idUsuarioAprueba: usuarioId,
          fechaRespuesta: ahora,
          observacionesRespuesta: NOTA_CANCELACION,
        },
      });
      await tx.historialActivo.create({
        data: {
          idActivo: s.idActivo,
          idUsuario: usuarioId,
          accion: 'SOLICITUD_RECHAZADA',
          detalles: { idSolicitud: s.id, observaciones: NOTA_CANCELACION, idCaso: caso.id },
        },
      });
    }

    const asignada = await tx.activo.findUnique({ where: { id: caso.idActivoAsignado }, include: { estado: true } });
    if (asignada?.estado.nombreEstado !== EstadoActivo.EN_REVISION) return;
    const yaHayRevision = await tx.solicitud.findFirst({
      where: { idActivo: asignada.id, tipoSolicitud: TipoSolicitud.REVISION, estadoSolicitud: EstadoSolicitud.PENDIENTE },
    });
    if (yaHayRevision) return;
    await tx.solicitud.create({
      data: {
        idActivo: asignada.id,
        idUsuarioSolicita: usuarioId,
        tipoSolicitud: TipoSolicitud.REVISION,
        motivo: `El caso de revisión #${caso.id} se resolvió como ${resolucion}: hay que definir dónde está la unidad ${asignada.numeroActivo} y en qué estado queda.`,
      },
    });
  }

  /** El otro caso del par: el que este apunta, o el que apunta a este. */
  private async buscarEspejo(
    cliente: Pick<PrismaService, 'casoUnidadAjena'> | Prisma.TransactionClient,
    caso: { id: number; idCasoRelacionado: number | null },
  ) {
    if (caso.idCasoRelacionado) return cliente.casoUnidadAjena.findUnique({ where: { id: caso.idCasoRelacionado } });
    return cliente.casoUnidadAjena.findFirst({ where: { idCasoRelacionado: caso.id } });
  }
}
