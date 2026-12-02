import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import {
  Activo,
  EstadoActivo,
  EstadoIdentificacion,
  EvidenciaIdentificacion,
  Prisma,
  TipoSolicitud,
} from '@prisma/client';
import { RolNombre } from '../../common/enums/rol.enum';
import { PaginacionQuery, paginarConsulta } from '../../common/pagination/paginacion.util';
import { PrismaService } from '../../prisma/prisma.service';
import { ChecklistDevolucionPersistido } from '../asignaciones/devolucion/informe-devolucion';
import { SedesAccesoService, exigirSedeEditable, filtroSedesActivo } from '../permisos/sedes-acceso.service';
import { NotificacionesService } from '../notificaciones/notificaciones.service';
import { SolicitudesService } from '../solicitudes/solicitudes.service';
import { ListarIdentificacionesQueryDto, ResolverIdentificacionDto } from './dto/identificaciones-pendientes.dto';

/** Días que se espera la validación antes de avisar al administrador (no genera baja ni descuento solo). */
export const PLAZO_IDENTIFICACION_DIAS = 15;
const DIA_MS = 24 * 60 * 60 * 1000;

export interface AbrirIdentificacionParams {
  idAsignacionOrigen: number;
  activoEsperado: Pick<Activo, 'id' | 'numeroActivo' | 'serial'>;
  idEmpleadoEntrega: number;
  descripcion: string | null;
  serialObservado: string | null;
  observacionTecnico: string | null;
  evidencia: EvidenciaIdentificacion;
  usuarioId: number;
  codigoOperacion: string | null;
}

@Injectable()
export class IdentificacionesPendientesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notificaciones: NotificacionesService,
    private readonly solicitudes: SolicitudesService,
    private readonly sedesAcceso: SedesAccesoService,
  ) {}

  /**
   * Abre la identificación dentro de la transacción de la devolución. Es lo que deja constancia de la
   * unidad física que llegó sin identificar: sin esto, solo quedaban las respuestas sueltas en la
   * asignación y no había con qué compararla después.
   */
  async abrirTx(tx: Prisma.TransactionClient, p: AbrirIdentificacionParams) {
    const descripcion =
      p.descripcion ??
      `Unidad con serial "${p.serialObservado}", que no coincide con el registrado de la unidad asignada (${p.activoEsperado.serial}).`;
    const identificacion = await tx.identificacionPendiente.create({
      data: {
        idAsignacionOrigen: p.idAsignacionOrigen,
        idActivoEsperado: p.activoEsperado.id,
        idEmpleadoEntrega: p.idEmpleadoEntrega,
        descripcion,
        serialObservado: p.serialObservado,
        observacionTecnico: p.observacionTecnico,
        evidencia: p.evidencia,
        idUsuarioRecibe: p.usuarioId,
        codigoOperacion: p.codigoOperacion,
        fechaLimite: new Date(Date.now() + PLAZO_IDENTIFICACION_DIAS * DIA_MS),
      },
    });

    await tx.historialActivo.create({
      data: {
        idActivo: p.activoEsperado.id,
        idUsuario: p.usuarioId,
        accion: 'DEVOLUCION_SIN_IDENTIFICAR',
        detalles: { idIdentificacion: identificacion.id, evidencia: p.evidencia, codigoOperacion: p.codigoOperacion },
      },
    });

    const aviso = {
      tipo: 'IDENTIFICACION_PENDIENTE',
      titulo: 'Llegó una unidad sin placa que no se pudo identificar',
      mensaje: `Se esperaba ${p.activoEsperado.numeroActivo}. ${descripcion}`,
      datos: { idIdentificacion: identificacion.id, idActivoEsperado: p.activoEsperado.id },
    };
    // Administración ve todo; el nivel 2 solo recibe lo de la sede de la unidad esperada.
    const sede = await tx.activo.findUnique({ where: { id: p.activoEsperado.id }, select: { idSede: true } });
    await this.notificaciones.notificarRol(RolNombre.ADMIN_ACTIVOS_TI, aviso);
    await this.notificaciones.notificarRol(RolNombre.TECNICO_II, aviso, { idSede: sede?.idSede ?? null });
    return identificacion;
  }

  async listar(filtros: ListarIdentificacionesQueryDto, user?: { id: number; rol: string }) {
    const { estado, vencidas, q } = filtros;
    // El nivel 2 solo ve las unidades de sus sedes (principal y cobertura); administración, todas.
    const filtroSede = user ? filtroSedesActivo(await this.sedesAcceso.accesoDe(user.id, user.rol)) : undefined;
    const where: Prisma.IdentificacionPendienteWhereInput = {
      ...(filtroSede ? { AND: [{ activoEsperado: filtroSede }] } : {}),
      ...(estado ? { estado } : {}),
      ...(vencidas ? { estado: EstadoIdentificacion.PENDIENTE, fechaLimite: { lt: new Date() } } : {}),
      ...(q
        ? {
            OR: [
              { activoEsperado: { numeroActivo: { contains: q, mode: 'insensitive' } } },
              { empleadoEntrega: { nombre: { contains: q, mode: 'insensitive' } } },
              { empleadoEntrega: { identificacion: { contains: q } } },
            ],
          }
        : {}),
    };
    return paginarConsulta(
      filtros as PaginacionQuery,
      () => this.prisma.identificacionPendiente.count({ where }),
      (rango) =>
        this.prisma.identificacionPendiente.findMany({
          where,
          include: {
            activoEsperado: { select: { id: true, numeroActivo: true } },
            empleadoEntrega: { select: { id: true, nombre: true, identificacion: true } },
          },
          orderBy: { fechaLimite: 'asc' },
          ...rango,
        }),
    );
  }

  /**
   * Lo que necesita quien valida. Los `candidatos` son SUGERENCIAS para comparar, nunca una
   * asociación: `tipoCoincidencia` distingue lo que se sabe (serial exacto) de lo que solo se parece
   * (mismo modelo). Coincidir por modelo no confirma que sea la misma unidad.
   */
  async obtener(id: number, user?: { id: number; rol: string }) {
    const ident = await this.prisma.identificacionPendiente.findUnique({
      where: { id },
      include: {
        activoEsperado: { include: { tipoActivo: true, estado: true } },
        empleadoEntrega: { select: { id: true, nombre: true, identificacion: true } },
        usuarioRecibe: { select: { id: true, nombre: true } },
        usuarioResuelve: { select: { id: true, nombre: true } },
      },
    });
    if (!ident) throw new NotFoundException('Identificación no encontrada');
    if (user) {
      const acceso = await this.sedesAcceso.accesoDe(user.id, user.rol);
      const sede = ident.activoEsperado.idSede;
      if (!acceso.todas && (sede === null || ![...acceso.editar, ...acceso.ver].includes(sede))) {
        throw new NotFoundException('Identificación no encontrada');
      }
    }

    const esperado = ident.activoEsperado;
    const resumir = (a: typeof esperado) => ({
      id: a.id,
      placa: a.numeroActivo,
      marca: a.tipoActivo.marca,
      modelo: a.tipoActivo.modelo,
      serial: a.serial,
      estadoActual: a.estado.nombreEstado,
    });

    const candidatos: { tipoCoincidencia: 'SERIAL_EXACTO' | 'ASIGNACION_ESPERADA' | 'SOLO_MODELO'; coincideSerial: boolean | null; unidad: ReturnType<typeof resumir> }[] = [
      {
        tipoCoincidencia: 'ASIGNACION_ESPERADA',
        coincideSerial: ident.serialObservado && esperado.serial ? ident.serialObservado.toLowerCase() === esperado.serial.toLowerCase() : null,
        unidad: resumir(esperado),
      },
    ];
    if (ident.serialObservado) {
      const porSerial = await this.prisma.activo.findMany({
        where: { serial: { equals: ident.serialObservado, mode: 'insensitive' }, id: { not: esperado.id } },
        include: { tipoActivo: true, estado: true },
      });
      for (const a of porSerial) candidatos.push({ tipoCoincidencia: 'SERIAL_EXACTO', coincideSerial: true, unidad: resumir(a) });
    }
    const delMismoModelo = await this.prisma.activo.findMany({
      where: {
        idTipoActivo: esperado.idTipoActivo,
        id: { not: esperado.id },
        estado: { nombreEstado: { in: [EstadoActivo.EN_REVISION, EstadoActivo.DISPONIBLE] } },
      },
      include: { tipoActivo: true, estado: true },
      take: 20,
    });
    for (const a of delMismoModelo) candidatos.push({ tipoCoincidencia: 'SOLO_MODELO', coincideSerial: null, unidad: resumir(a) });

    return {
      id: ident.id,
      estado: ident.estado,
      evidencia: ident.evidencia,
      fechaRecepcion: ident.fechaRecepcion,
      fechaLimite: ident.fechaLimite,
      vencida: ident.estado === EstadoIdentificacion.PENDIENTE && ident.fechaLimite < new Date(),
      codigoOperacion: ident.codigoOperacion,
      unidadEsperada: resumir(esperado),
      entregadaPor: ident.empleadoEntrega,
      recibidaPor: ident.usuarioRecibe,
      descripcionDeLaUnidadRecibida: ident.descripcion,
      serialObservado: ident.serialObservado,
      observacionDelTecnico: ident.observacionTecnico,
      candidatos,
      advertencia: 'Coincidir por modelo NO confirma que sea la misma unidad: solo el serial exacto o una inspección documentada lo hacen.',
      resolucion:
        ident.estado === EstadoIdentificacion.PENDIENTE
          ? null
          : { estado: ident.estado, observaciones: ident.observacionesResolucion, resueltoPor: ident.usuarioResuelve, fecha: ident.fechaResolucion },
    };
  }

  /**
   * Se confirmó que la unidad que llegó ES la que tenía asignada. Qué sigue depende de la inspección
   * que ya hizo el técnico: si funciona, necesita su placa (solicitud REPLAQUETEO); si no, es una
   * unidad que requiere baja y solo se genera un descuento si el checklist confirmó daño físico.
   */
  async confirmar(id: number, dto: ResolverIdentificacionDto, usuarioId: number, rol?: string) {
    const ident = await this.cargarPendiente(id);
    if (rol) exigirSedeEditable(await this.sedesAcceso.accesoDe(usuarioId, rol), ident.activoEsperado.idSede);
    const respuestas = this.leerRespuestas(ident.asignacionOrigen.checklistDevolucion);
    const placa = ident.activoEsperado.numeroActivo;

    await this.prisma.$transaction(async (tx) => {
      await this.cerrar(tx, ident.id, EstadoIdentificacion.CONFIRMADA, dto, usuarioId);
      if (respuestas.funcionalEfectivo) {
        await this.solicitudes.crearReplaqueteoPendienteTx(tx, {
          idActivo: ident.idActivoEsperado,
          idUsuario: usuarioId,
          placaAnterior: placa,
          motivo: `Se confirmó que la unidad recibida sin placa es ${placa} y funciona: queda pendiente la placa del área encargada.`,
          idAsignacionOrigen: ident.idAsignacionOrigen,
        });
      } else {
        await this.generarSolicitudesPorIdentificacion(
          tx, ident, usuarioId, 'Se confirmó que la unidad recibida sin placa es la asignada y no funciona.',
          respuestas.danioFisico === true,
        );
      }
      await this.registrarHistorial(tx, ident.idActivoEsperado, usuarioId, 'IDENTIFICACION_CONFIRMADA', ident.id, dto);
    });
    return this.obtener(id);
  }

  /** Se descartó que sea la unidad asignada: esa sigue sin aparecer y corresponde tramitar su baja. */
  async descartar(id: number, dto: ResolverIdentificacionDto, usuarioId: number, rol?: string) {
    const ident = await this.cargarPendiente(id);
    if (rol) exigirSedeEditable(await this.sedesAcceso.accesoDe(usuarioId, rol), ident.activoEsperado.idSede);

    await this.prisma.$transaction(async (tx) => {
      await this.cerrar(tx, ident.id, EstadoIdentificacion.DESCARTADA, dto, usuarioId);
      await this.generarSolicitudesPorIdentificacion(
        tx,
        ident,
        usuarioId,
        'Se descartó que la unidad recibida sin placa sea la asignada: la unidad asignada no fue devuelta.',
      );
      await this.registrarHistorial(tx, ident.idActivoEsperado, usuarioId, 'IDENTIFICACION_DESCARTADA', ident.id, dto);
    });
    return this.obtener(id);
  }

  /**
   * Aviso diario: las pendientes cuyo plazo venció. No genera baja ni descuento por sí solo (eso lo
   * decide una persona al confirmar o descartar); solo evita que una unidad quede en revisión olvidada.
   */
  async avisarVencidas(): Promise<number> {
    const filas = await this.prisma.identificacionPendiente.findMany({
      where: { estado: EstadoIdentificacion.PENDIENTE, fechaLimite: { lt: new Date() } },
      select: { activoEsperado: { select: { idSede: true } } },
    });
    const vencidas = filas.length;
    if (vencidas === 0) return 0;
    const aviso = (n: number) => ({
      tipo: 'IDENTIFICACION_VENCIDA',
      titulo: `${n} unidad(es) sin identificar superaron el plazo de ${PLAZO_IDENTIFICACION_DIAS} días`,
      mensaje: 'Confirma o descarta cada una para que la unidad asignada no quede en revisión indefinidamente.',
      datos: { vencidas: n },
    });
    await this.notificaciones.notificarRol(RolNombre.ADMIN_ACTIVOS_TI, aviso(vencidas));
    // Cada sede avisa solo con el conteo de lo suyo (las unidades sin sede solo las ve administración).
    const porSede = new Map<number, number>();
    for (const f of filas) {
      const id = f.activoEsperado.idSede;
      if (id != null) porSede.set(id, (porSede.get(id) ?? 0) + 1);
    }
    for (const [idSede, n] of porSede) {
      await this.notificaciones.notificarRol(RolNombre.TECNICO_II, aviso(n), { idSede });
    }
    return vencidas;
  }

  private async cargarPendiente(id: number) {
    const ident = await this.prisma.identificacionPendiente.findUnique({
      where: { id },
      include: { asignacionOrigen: true, activoEsperado: true },
    });
    if (!ident) throw new NotFoundException('Identificación no encontrada');
    if (ident.estado !== EstadoIdentificacion.PENDIENTE) throw new BadRequestException('Esta identificación ya fue resuelta.');
    return ident;
  }

  private leerRespuestas(checklist: unknown) {
    const c = checklist as ChecklistDevolucionPersistido | null;
    if (!c || c.version !== 2 || typeof c.respuestas?.funcionalEfectivo !== 'boolean') {
      throw new BadRequestException('La devolución no tiene el registro de inspección esperado; no se puede resolver.');
    }
    return c.respuestas;
  }

  private cerrar(tx: Prisma.TransactionClient, id: number, estado: EstadoIdentificacion, dto: ResolverIdentificacionDto, usuarioId: number) {
    return tx.identificacionPendiente.update({
      where: { id },
      data: {
        estado,
        observacionesResolucion: dto.observaciones.trim(),
        idUsuarioResuelve: usuarioId,
        fechaResolucion: new Date(),
      },
    });
  }

  private registrarHistorial(
    tx: Prisma.TransactionClient,
    idActivo: number,
    usuarioId: number,
    accion: string,
    idIdentificacion: number,
    dto: ResolverIdentificacionDto,
  ) {
    return tx.historialActivo.create({
      data: { idActivo, idUsuario: usuarioId, accion, detalles: { idIdentificacion, observaciones: dto.observaciones.trim() } },
    });
  }

  /**
   * Solicitudes de la unidad asignada, en la cola del administrador. Se registran como
   * "primer nivel automático" (TECNICO_II) para que NO queden aprobadas de entrada: la decisión
   * final sobre un hecho que acaba de validarse sigue siendo del Administrador de Activos.
   */
  private async generarSolicitudesPorIdentificacion(
    tx: Prisma.TransactionClient,
    ident: { idActivoEsperado: number; idAsignacionOrigen: number; activoEsperado: { numeroActivo: string } },
    usuarioId: number,
    razon: string,
    danioFisico = false,
  ) {
    const tipos: TipoSolicitud[] = [TipoSolicitud.BAJA];
    if (danioFisico) tipos.push(TipoSolicitud.DESCUENTO);
    for (const tipo of tipos) {
      const detalle = tipo === TipoSolicitud.DESCUENTO
        ? 'Se genera descuento por daño físico en la unidad asignada'
        : 'Se genera baja de la unidad asignada';
      await this.solicitudes.crearParaTx(
        tx,
        {
          idActivo: ident.idActivoEsperado,
          idUsuarioSolicita: usuarioId,
          tipoSolicitud: tipo,
          motivo: `${razon} ${detalle} (${ident.activoEsperado.numeroActivo}).`,
          idAsignacionOrigen: ident.idAsignacionOrigen,
        },
        RolNombre.TECNICO_II,
      );
    }
  }
}
