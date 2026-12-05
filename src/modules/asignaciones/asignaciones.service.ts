import { InventarioAccesoService } from '../permisos/inventario-acceso.service';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PaginacionQuery, paginarConsulta } from '../../common/pagination/paginacion.util';
import * as fs from 'fs/promises';
import * as path from 'path';
import {
  Activo,
  ClasificacionMovimiento,
  EstadoActivo,
  EstadoAsignacion,
  EstadoLaboral,
  EvidenciaIdentificacion,
  LoteCompra,
  Prisma,
  TipoAsignacion,
  TipoMovimiento,
  TipoSolicitud,
} from '@prisma/client';
import { ReservasActivoService } from '../reservas-activo/reservas-activo.service';
import { PrismaService } from '../../prisma/prisma.service';
import { RolNombre } from '../../common/enums/rol.enum';
import { ConsecutivoOperacionService } from '../common/services/consecutivo-operacion.service';
import { EmpleadosService } from '../empleados/empleados.service';
import { ActasGeneradorService } from '../actas-generador/services/actas-generador.service';
import { aplicarReplaqueteoEnFila } from '../solicitudes/replaqueteo.util';
import { CasosUnidadAjenaService } from '../casos-unidad-ajena/casos-unidad-ajena.service';
import { IdentificacionesPendientesService } from '../identificaciones-pendientes/identificaciones-pendientes.service';
import { SolicitudesService } from '../solicitudes/solicitudes.service';
import { CreateAsignacionDto } from './dto/create-asignacion.dto';
import { CambioDiademaDto } from './dto/cambio-diadema.dto';
import { DevolucionDto } from './dto/devolucion.dto';
import { AccionPendiente, MetodoConfirmacionIdentidad, ROLES_PLACA, permisosRequeridos } from './devolucion/devolucion.enums';
import {
  AsignacionParaInforme,
  ChecklistDevolucionPersistido,
  DecisionDevolucion,
  InformeDevolucion,
  construirInforme,
  generarObservaciones,
  informeDesdeAsignacion,
} from './devolucion/informe-devolucion';
import { PREGUNTAS_DEVOLUCION } from './devolucion/preguntas-devolucion';
import { cerrarPendienteDeReplaqueteo } from './devolucion/replaqueteo-devolucion';
import { RespuestasDevolucion, normalizarRespuestasDevolucion, paraPersistir } from './devolucion/respuestas-devolucion';

/** Largo mínimo de la observación del técnico cuando entregan una unidad distinta a la asignada. */
const OBSERVACION_MINIMA_UNIDAD_AJENA = 10;

/** Resultado de identificar qué unidad fue físicamente entregada en una devolución. */
interface IdentidadRecibida {
  activoRecibido: Activo | null;
  placaCoincide: boolean;
  // Solo tiene sentido cuando se devolvió sin placa: true = se confirmó que es la misma unidad,
  // false = no se pudo confirmar, null = no aplica (se entregó con placa).
  diademaIdentificada: boolean | null;
  /**
   * Solo cuando se confirmó por SERIAL: qué resultó de compararlo con el registrado. Es la diferencia
   * entre una identidad VERIFICADA y una simplemente DECLARADA por el técnico.
   *  - COINCIDE: el serial es el de la unidad asignada (identidad verificada).
   *  - NO_VERIFICABLE: la unidad asignada no tiene serial cargado; se acepta lo declarado, y queda
   *    anotado que no hubo con qué contrastarlo.
   *  - OTRA_UNIDAD: el serial es el de otro activo registrado (la unidad recibida es esa).
   *  - NO_COINCIDE: el registrado es otro y este serial no pertenece a nadie: no es la asignada.
   */
  verificacionSerial?: 'COINCIDE' | 'NO_VERIFICABLE' | 'OTRA_UNIDAD' | 'NO_COINCIDE';
}

/** Activo con las relaciones que asignar() necesita para validar y delegar. */
type ActivoParaAsignar = Activo & {
  estado: { nombreEstado: EstadoActivo };
  categoria: { nombreCategoria: string };
};

/** Contexto que un CAMBIO comparte entre la salida y la entrada de la unidad. */
interface ContextoOperacion {
  codigoOperacion: string;
  /** Id del empleado de la asignación devuelta (el mismo que recibe la nueva unidad). */
  idEmpleado: number;
}

/** Lo que procesarDevolucion() decidió y ejecutó. */
interface ResultadoProcesamiento {
  clasificacion: ClasificacionMovimiento;
  solicitudesGeneradas: { id: number; tipoSolicitud: TipoSolicitud; idActivo: number }[];
  estadoFinal: EstadoActivo;
  accionesPendientes: AccionPendiente[];
  /** Presente solo si la devolución replaqueteó la unidad en el acto (ADMIN_ACTIVOS_TI). */
  placaCambiada: { anterior: string; nueva: string } | null;
}

@Injectable()
export class AsignacionesService {
  private readonly logger = new Logger(AsignacionesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly empleadosService: EmpleadosService,
    private readonly actasGeneradorService: ActasGeneradorService,
    private readonly solicitudesService: SolicitudesService,
    private readonly consecutivoOperacion: ConsecutivoOperacionService,
    private readonly casosUnidadAjena: CasosUnidadAjenaService,
    private readonly identificaciones: IdentificacionesPendientesService,
    private readonly reservas: ReservasActivoService,
    private readonly acceso?: InventarioAccesoService,
  ) {}

  // =========================================================================
  // ENTREGAS (tipoMovimiento = ASIGNACION)
  // =========================================================================

  async asignar(dto: CreateAsignacionDto, usuarioId: number) {
    if (this.acceso) await this.acceso.exigir(await this.acceso.usuario(usuarioId), dto.idActivo, true);
    const tipoAsignacion = dto.tipoAsignacion ?? TipoAsignacion.PERMANENTE;

    // Validar que el activo exista y esté disponible
    const activo = (await this.prisma.activo.findUnique({
      where: { id: dto.idActivo },
      include: { estado: true, categoria: true },
    })) as ActivoParaAsignar | null;
    if (!activo) throw new NotFoundException('Activo no encontrado');
    if (activo.estado.nombreEstado !== EstadoActivo.DISPONIBLE) {
      throw new BadRequestException('El activo no está disponible para asignación');
    }
    // Bloqueo temporal: si otro técnico lo está asignando ahora, 409 antes de tocar nada.
    await this.reservas.exigirLibrePara(dto.idActivo, usuarioId);

    const estadoAsignado = await this.prisma.estado.findUniqueOrThrow({
      where: { nombreEstado: EstadoActivo.ASIGNADO },
    });

    const resultado =
      tipoAsignacion === TipoAsignacion.PERMANENTE
        ? await this.asignarPermanente(dto, usuarioId, activo, estadoAsignado)
        : await this.asignarTemporal(dto, usuarioId, activo, estadoAsignado);
    this.reservas.notificarAsignadas([dto.idActivo]);
    return resultado;
  }

  private async asignarPermanente(
    dto: CreateAsignacionDto,
    usuarioId: number,
    activo: ActivoParaAsignar,
    estadoAsignado: { id: number },
  ) {
    if (!dto.idEmpleado) {
      throw new BadRequestException('Para asignaciones permanentes se requiere idEmpleado');
    }

    const empleado = await this.prisma.empleado.findUnique({ where: { id: dto.idEmpleado } });
    if (!empleado) throw new NotFoundException('Empleado no encontrado');

    if (empleado.estadoLaboral === EstadoLaboral.INACTIVO) {
      throw new BadRequestException('No se puede asignar un activo permanentemente a un empleado inactivo');
    }

    return this.prisma.$transaction(async (tx) => {
      await this.validarExclusividadPorCategoria(tx, dto.idEmpleado!, activo);

      // Primero el claim atómico: si otro técnico ganó, se aborta sin gastar consecutivo.
      await this.reclamarActivoDisponible(tx, dto.idActivo, activo.idEstado, estadoAsignado.id, usuarioId);

      const codigoOperacion = await this.consecutivoOperacion.generarParaTx(tx);

      const asignacion = await tx.asignacion.create({
        data: {
          idActivo: dto.idActivo,
          idEmpleado: dto.idEmpleado!,
          fechaAsignacion: new Date(),
          observacionesEntrega: dto.observacionesEntrega,
          tipoAsignacion: TipoAsignacion.PERMANENTE,
          estadoAsignacion: EstadoAsignacion.ASIGNADO,
          codigoOperacion,
        },
      });


      const acta = await tx.acta.create({
        data: {
          idAsignacion: asignacion.id,
          tipoMovimiento: TipoMovimiento.ASIGNACION,
          generadoPorUsuario: usuarioId,
          codigoOperacion,
        },
      });

      await tx.historialActivo.create({
        data: {
          idActivo: dto.idActivo,
          idUsuario: usuarioId,
          accion: 'ASIGNACION',
          tipoMovimiento: TipoMovimiento.ASIGNACION,
          codigoOperacion,
          detalles: { idEmpleado: dto.idEmpleado, idActa: acta.id, codigoOperacion },
        },
      });

      return {
        success: true,
        message: 'Activo asignado permanentemente',
        tipoMovimiento: TipoMovimiento.ASIGNACION,
        codigoOperacion,
        assignment: {
          id: asignacion.id,
          idActivo: asignacion.idActivo,
          idEmpleado: asignacion.idEmpleado,
          fechaAsignacion: asignacion.fechaAsignacion,
          tipoAsignacion: asignacion.tipoAsignacion,
          estadoAsignacion: asignacion.estadoAsignacion,
        },
      };
    });
  }

  private async asignarTemporal(
    dto: CreateAsignacionDto,
    usuarioId: number,
    activo: ActivoParaAsignar,
    estadoAsignado: { id: number },
  ) {
    if (!dto.idFormador && !dto.idEmpleadoResponsable) {
      throw new BadRequestException('Para asignaciones temporales se requiere un responsable (idFormador o idEmpleadoResponsable)');
    }

    // Responsable: solo se registra en el historial (no en el acta).
    let responsable: { nombre: string; identificacion: string | null };
    if (dto.idFormador) {
      const formador = await this.prisma.usuarioSistema.findUnique({ where: { id: dto.idFormador } });
      if (!formador) throw new NotFoundException('Formador no encontrado');
      responsable = { nombre: formador.nombre ?? formador.email, identificacion: formador.documento ?? null };
    } else {
      const empResp = await this.prisma.empleado.findUnique({ where: { id: dto.idEmpleadoResponsable! } });
      if (!empResp) throw new NotFoundException('Responsable no encontrado');
      responsable = { nombre: empResp.nombre, identificacion: empResp.identificacion };
    }

    let empleadoId: number;
    let nombreTemporal: string | undefined;
    let identificacionTemporal: string | undefined;

    if (dto.idEmpleado) {
      // El empleado ya existe en BD
      const empleado = await this.prisma.empleado.findUnique({ where: { id: dto.idEmpleado } });
      if (!empleado) throw new NotFoundException('Empleado no encontrado');
      empleadoId = dto.idEmpleado;
      nombreTemporal = dto.nombrePersonaTemporal ?? empleado.nombre;
      identificacionTemporal = dto.identificacionPersonaTemporal ?? empleado.identificacion;
    } else {
      // Crear empleado temporal
      if (!dto.nombrePersonaTemporal || !dto.identificacionPersonaTemporal) {
        throw new BadRequestException(
          'Para crear una asignación temporal sin idEmpleado se requiere nombrePersonaTemporal e identificacionPersonaTemporal',
        );
      }

      const empleadoTemporal = await this.empleadosService.crearEmpleadoTemporal(
        dto.identificacionPersonaTemporal,
        dto.nombrePersonaTemporal,
      );
      empleadoId = empleadoTemporal.id;
      nombreTemporal = dto.nombrePersonaTemporal;
      identificacionTemporal = dto.identificacionPersonaTemporal;
    }

    return this.prisma.$transaction(async (tx) => {
      // Reemplaza la validación anterior (solo contra otras TEMPORAL): la exclusividad es por
      // categoría de activo, sin importar si la asignación existente es TEMPORAL o PERMANENTE.
      await this.validarExclusividadPorCategoria(tx, empleadoId, activo);

      // Primero el claim atómico: si otro técnico ganó, se aborta sin gastar consecutivo.
      await this.reclamarActivoDisponible(tx, dto.idActivo, activo.idEstado, estadoAsignado.id, usuarioId);

      const codigoOperacion = await this.consecutivoOperacion.generarParaTx(tx);

      const asignacion = await tx.asignacion.create({
        data: {
          idActivo: dto.idActivo,
          idEmpleado: empleadoId,
          fechaAsignacion: new Date(),
          observacionesEntrega: dto.observacionesEntrega,
          tipoAsignacion: TipoAsignacion.TEMPORAL,
          estadoAsignacion: EstadoAsignacion.ASIGNADO,
          idFormador: dto.idFormador,
          nombrePersonaTemporal: nombreTemporal,
          identificacionPersonaTemporal: identificacionTemporal,
          codigoOperacion,
        },
      });


      const acta = await tx.acta.create({
        data: {
          idAsignacion: asignacion.id,
          tipoMovimiento: TipoMovimiento.ASIGNACION,
          generadoPorUsuario: usuarioId,
          codigoOperacion,
        },
      });

      await tx.historialActivo.create({
        data: {
          idActivo: dto.idActivo,
          idUsuario: usuarioId,
          accion: 'ASIGNACION_TEMPORAL',
          tipoMovimiento: TipoMovimiento.ASIGNACION,
          codigoOperacion,
          detalles: {
            idEmpleado: empleadoId,
            idFormador: dto.idFormador,
            idEmpleadoResponsable: dto.idEmpleadoResponsable,
            nombreFormador: responsable.nombre,
            identificacionFormador: responsable.identificacion,
            nombrePersonaTemporal: nombreTemporal,
            identificacionPersonaTemporal: identificacionTemporal,
            idActa: acta.id,
            codigoOperacion,
          },
        },
      });

      return {
        success: true,
        message: 'Activo asignado temporalmente',
        tipoMovimiento: TipoMovimiento.ASIGNACION,
        codigoOperacion,
        assignment: {
          id: asignacion.id,
          idActivo: asignacion.idActivo,
          idEmpleado: asignacion.idEmpleado,
          fechaAsignacion: asignacion.fechaAsignacion,
          tipoAsignacion: asignacion.tipoAsignacion,
          estadoAsignacion: asignacion.estadoAsignacion,
          idFormador: asignacion.idFormador,
          nombrePersonaTemporal: asignacion.nombrePersonaTemporal,
          identificacionPersonaTemporal: asignacion.identificacionPersonaTemporal,
        },
      };
    });
  }

  /**
   * Pasa el activo de DISPONIBLE a ASIGNADO solo si SIGUE disponible (UPDATE condicional): si dos
   * técnicos intentan asignar la misma unidad a la vez, a uno le afecta 0 filas y recibe 409 en vez
   * de dejar dos asignaciones abiertas. Además consume la reserva temporal del activo.
   */
  private async reclamarActivoDisponible(
    tx: Prisma.TransactionClient,
    idActivo: number,
    idEstadoDisponible: number,
    idEstadoAsignado: number,
    usuarioId?: number,
  ) {
    let scope: Prisma.ActivoWhereInput | undefined;
    if (this.acceso && usuarioId) {
      await tx.$queryRaw`SELECT id FROM activos WHERE id = ${idActivo} FOR UPDATE`;
      const user = await this.acceso.usuario(usuarioId, tx);
      await this.acceso.exigir(user, idActivo, true, tx);
      scope = await this.acceso.filtro(user, true);
    }
    const reclamado = await tx.activo.updateMany({
      where: { id: idActivo, idEstado: idEstadoDisponible, ...(scope ? { AND: [scope] } : {}) },
      data: { idEstado: idEstadoAsignado },
    });
    if (reclamado.count === 0) {
      throw new ConflictException('El activo ya fue asignado por otro usuario');
    }
    // Relectura bajo el bloqueo del activo: otro técnico pudo reservarlo después de la comprobación
    // temprana. Si la reserva ajena sigue vigente, el 409 revierte también el reclamo de estado.
    if (usuarioId) await this.reservas.exigirLibrePara(idActivo, usuarioId, tx);
    await tx.reservaActivo.deleteMany({
      where: {
        idActivo,
        ...(usuarioId ? { OR: [{ idUsuario: usuarioId }, { expiraEn: { lt: new Date() } }] } : {}),
      },
    });
  }

  /**
   * Un empleado no puede tener más de un activo ACTIVO (sin devolver) de la misma categoría
   * (diadema, cámara, YubiKey, etc.) al mismo tiempo — sin importar si la asignación existente
   * es PERMANENTE o TEMPORAL. Sí puede tener activos de categorías distintas simultáneamente.
   * Corre dentro de la misma transacción que crea la Asignacion para minimizar la ventana de
   * carrera entre la validación y el insert.
   */
  private async validarExclusividadPorCategoria(
    tx: Prisma.TransactionClient,
    idEmpleado: number,
    activo: ActivoParaAsignar,
  ) {
    const existente = await tx.asignacion.findFirst({
      where: {
        idEmpleado,
        fechaDevolucion: null,
        activo: { idCategoriaActivo: activo.idCategoriaActivo },
      },
      include: { activo: true },
    });

    if (existente) {
      throw new BadRequestException(
        `Este empleado ya tiene un activo de la categoría "${activo.categoria.nombreCategoria}" asignado ` +
          `(placa ${existente.activo.numeroActivo}, asignación #${existente.id}). Debe devolverlo antes de recibir otro de la misma categoría.`,
      );
    }
  }

  // =========================================================================
  // CAMBIO (tipoMovimiento = CAMBIO): devuelve una unidad y recibe otra, un solo movimiento
  // =========================================================================

  /**
   * Cambio de diadema: el empleado devuelve la unidad A y recibe la unidad B.
   *
   * Es UNA operación, no dos: ambas filas de historial y ambas actas comparten codigoOperacion, que
   * es lo que permite reconstruir "qué salió y qué entró" aunque se consulten por separado. Por
   * eso NO se delega en `devolver()` + `asignar()` como dos llamadas: quedarían como dos hechos
   * sueltos (y la ventana entre ambos dejaría al empleado sin unidad).
   *
   * La devolución de la unidad saliente se procesa con `procesarDevolucion()`, es decir hereda
   * TODAS las reglas ya existentes (DANO_FISICO, DIADEMA_DIFERENTE, sin placa, garantía). Un cambio
   * con la unidad vieja no funcional genera baja, y descuento si tiene daño físico registrado.
   */
  async cambiar(asignacionId: number, dto: CambioDiademaDto, usuarioId: number, rolUsuario: RolNombre) {
    // Primero el cuestionario: un 403 (placa sin permiso) o un 400 (inspección incompleta) no debe
    // depender de que la asignación exista ni tocar la base.
    const respuestas = normalizarRespuestasDevolucion(dto.devolucion, rolUsuario);

    const asignacion = await this.prisma.asignacion.findUnique({
      where: { id: asignacionId },
      include: { activo: { include: { estado: true, categoria: true, loteCompra: true } }, empleado: true },
    });
    if (!asignacion) throw new NotFoundException('Asignación no encontrada');
    if (this.acceso) {
      const user = await this.acceso.usuario(usuarioId);
      await this.acceso.exigir(user, asignacion.idActivo, true);
      await this.acceso.exigir(user, dto.idActivoNuevo, true);
    }
    if (asignacion.fechaDevolucion) {
      throw new BadRequestException('Esta asignación ya fue devuelta');
    }
    if (asignacion.idActivo === dto.idActivoNuevo) {
      throw new BadRequestException('El activo retirado y el entregado deben ser distintos');
    }

    const activoNuevo = await this.prisma.activo.findUnique({
      where: { id: dto.idActivoNuevo },
      include: { estado: true, categoria: true },
    });
    if (!activoNuevo) throw new NotFoundException('El activo a entregar no fue encontrado');
    if (activoNuevo.estado.nombreEstado !== EstadoActivo.DISPONIBLE) {
      // DADO_DE_BAJA, EN_REVISION, ASIGNADO o EN_GARANTIA: todos impiden entregarlo ahora mismo.
      throw new BadRequestException(
        `El activo a entregar no está disponible (estado actual: ${activoNuevo.estado.nombreEstado}).`,
      );
    }
    await this.reservas.exigirLibrePara(dto.idActivoNuevo, usuarioId);
    // El cambio solo tiene sentido dentro de una categoría: entregar un PC a cambio de una diadema
    // no es un cambio de diadema y rompería la exclusividad por categoría que valida asignar().
    if (activoNuevo.idCategoriaActivo !== asignacion.activo.idCategoriaActivo) {
      throw new BadRequestException(
        'El activo a entregar debe ser de la misma categoría que el que se retira.',
      );
    }

    const identidad = await this.identificarUnidadRecibida(asignacion.activo, respuestas);

    const estadoAsignado = await this.prisma.estado.findUniqueOrThrow({
      where: { nombreEstado: EstadoActivo.ASIGNADO },
    });

    const resultado = await this.prisma.$transaction(async (tx) => {
      // Un solo código para toda la operación: es lo que hace que salida y entrada sean el mismo
      // hecho y no dos movimientos independientes.
      const codigoOperacion = await this.consecutivoOperacion.generarParaTx(tx);

      // --- 1) Salida de la unidad antigua ---
      const procesamiento = await this.procesarDevolucion(
        tx,
        asignacion,
        asignacion.activo,
        identidad,
        respuestas,
        usuarioId,
        rolUsuario,
        { codigoOperacion, idEmpleado: asignacion.idEmpleado },
        TipoMovimiento.CAMBIO,
      );
      const { clasificacion, solicitudesGeneradas } = procesamiento;
      const { decision, datos } = this.armarCierreDevolucion(asignacion.activo, identidad, respuestas, procesamiento, codigoOperacion, usuarioId);

      await tx.asignacion.update({ where: { id: asignacionId }, data: datos });

      const actaDevolucion = await tx.acta.create({
        data: {
          idAsignacion: asignacionId,
          tipoMovimiento: TipoMovimiento.CAMBIO,
          generadoPorUsuario: usuarioId,
          codigoOperacion,
        },
      });

      await tx.historialActivo.create({
        data: {
          idActivo: asignacion.idActivo,
          idUsuario: usuarioId,
          accion: 'CAMBIO',
          tipoMovimiento: TipoMovimiento.CAMBIO,
          codigoOperacion,
          detalles: {
            idActa: actaDevolucion.id,
            codigoOperacion,
            rolEnElCambio: 'ACTIVO_RETIRADO',
            clasificacion,
            estadoFinal: decision.estadoFinal,
            placaCoincide: identidad.placaCoincide,
            verificacionSerial: identidad.verificacionSerial ?? null,
            idActivoRecibido: identidad.activoRecibido?.id ?? null,
            numeroActivoRecibido: identidad.activoRecibido?.numeroActivo ?? respuestas.numeroPlaca,
            funcional: respuestas.funcionalEfectivo,
            respuestas: paraPersistir(respuestas),
            idsSolicitudesGeneradas: solicitudesGeneradas.map((s) => s.id),
          } as unknown as Prisma.InputJsonValue,
        },
      });

      // --- 2) Exclusividad: se valida DESPUÉS de cerrar la salida. Al revés, el empleado "tiene"
      // dos unidades de la misma categoría a la vez y el propio sistema rechazaría el cambio. ---
      await this.validarExclusividadPorCategoria(tx, asignacion.idEmpleado, activoNuevo);

      // --- 3) Entrada de la unidad nueva ---
      const asignacionNueva = await tx.asignacion.create({
        data: {
          idActivo: dto.idActivoNuevo,
          idEmpleado: asignacion.idEmpleado,
          fechaAsignacion: new Date(),
          observacionesEntrega: dto.observacionesEntrega,
          tipoAsignacion: asignacion.tipoAsignacion,
          estadoAsignacion: EstadoAsignacion.ASIGNADO,
          codigoOperacion,
        },
      });

      await this.reclamarActivoDisponible(tx, dto.idActivoNuevo, activoNuevo.idEstado, estadoAsignado.id, usuarioId);

      const actaEntrega = await tx.acta.create({
        data: {
          idAsignacion: asignacionNueva.id,
          tipoMovimiento: TipoMovimiento.CAMBIO,
          generadoPorUsuario: usuarioId,
          codigoOperacion,
        },
      });

      await tx.historialActivo.create({
        data: {
          idActivo: dto.idActivoNuevo,
          idUsuario: usuarioId,
          accion: 'CAMBIO',
          tipoMovimiento: TipoMovimiento.CAMBIO,
          codigoOperacion,
          detalles: {
            idActa: actaEntrega.id,
            codigoOperacion,
            rolEnElCambio: 'ACTIVO_ENTREGADO',
            idAsignacionOrigen: asignacionId,
            idActivoRetirado: asignacion.idActivo,
            numeroActivoRetirado: asignacion.activo.numeroActivo,
          },
        },
      });

      return {
        success: true,
        message: 'Cambio registrado: se retiró una unidad y se entregó otra en el mismo movimiento',
        tipoMovimiento: TipoMovimiento.CAMBIO,
        codigoOperacion,
        clasificacionDevolucion: clasificacion,
        // Resultado de la inspección de la unidad retirada, calculado por el backend.
        devolucion: this.resumenDecision(decision, procesamiento),
        // Cada unidad se documenta con su acta estándar (el cambio no tiene formato propio):
        // DEVOLUCION con activoRetirado.idAsignacion y luego ASIGNACION con activoEntregado.idAsignacion.
        activoRetirado: {
          id: asignacion.idActivo,
          idAsignacion: asignacionId,
          numeroActivo: asignacion.activo.numeroActivo,
          placaCoincide: identidad.placaCoincide,
        },
        activoEntregado: {
          id: dto.idActivoNuevo,
          numeroActivo: activoNuevo.numeroActivo,
          idAsignacion: asignacionNueva.id,
        },
        empleado: { id: asignacion.idEmpleado },
        solicitudesGeneradas: solicitudesGeneradas.map((s) => ({
          id: s.id,
          tipoSolicitud: s.tipoSolicitud,
          idActivo: s.idActivo,
        })),
      };
    });
    this.reservas.notificarAsignadas([dto.idActivoNuevo]);
    return resultado;
  }

  // =========================================================================
  // DEVOLUCIONES (tipoMovimiento = DEVOLUCION)
  // =========================================================================

  /**
   * Cuestionario de inspección que el frontend debe pintar. Publicarlo desde el backend evita que
   * la UI duplique las reglas de "qué se pregunta y cuándo": son las mismas que valida devolver().
   */
  obtenerPreguntasDevolucion() {
    return { version: 1, preguntas: PREGUNTAS_DEVOLUCION };
  }

  /**
   * Devolución de una diadema asignada, guiada por el cuestionario de inspección.
   *
   * El técnico solo RESPONDE preguntas; el backend deriva de ellas el resultado, el estado final
   * del activo y las observaciones. No existe ninguna vía para enviar un resultado ya decidido.
   *
   * No es un simple ASIGNADO -> DISPONIBLE: evalúa si la unidad físicamente entregada es la misma
   * que se asignó, si coincide su placa, si está funcional, y decide en consecuencia si corresponde
   * disponibilidad inmediata, replaquetado pendiente, garantía, o abrir una revisión (Solicitud
   * BAJA/DESCUENTO/REVISION) sin tocar el estado del activo hasta que se apruebe. La diadema
   * originalmente asignada (idActivo) NUNCA se sustituye por la físicamente recibida
   * (idActivoRecibido) en la trazabilidad.
   */
  async devolver(asignacionId: number, dto: DevolucionDto, usuarioId: number, rolUsuario: RolNombre) {
    // Primero el cuestionario: 403 (placa sin permiso) y 400 (incompleto/inconsistente) no dependen
    // de la base ni la tocan.
    const respuestas = normalizarRespuestasDevolucion(dto, rolUsuario);

    const asignacion = await this.prisma.asignacion.findUnique({
      where: { id: asignacionId },
      include: { activo: { include: { estado: true, categoria: true, loteCompra: true } } },
    });
    if (!asignacion) throw new NotFoundException('Asignación no encontrada');
    if (this.acceso) await this.acceso.exigir(await this.acceso.usuario(usuarioId), asignacion.idActivo, true);
    if (asignacion.fechaDevolucion) {
      throw new BadRequestException('Esta asignación ya fue devuelta');
    }

    const identidad = await this.identificarUnidadRecibida(asignacion.activo, respuestas);

    return this.prisma.$transaction(async (tx) => {
      const codigoOperacion = await this.consecutivoOperacion.generarParaTx(tx);

      const procesamiento = await this.procesarDevolucion(
        tx,
        asignacion,
        asignacion.activo,
        identidad,
        respuestas,
        usuarioId,
        rolUsuario,
        { codigoOperacion, idEmpleado: asignacion.idEmpleado },
        TipoMovimiento.DEVOLUCION,
      );
      const { clasificacion, solicitudesGeneradas } = procesamiento;
      const { decision, datos } = this.armarCierreDevolucion(asignacion.activo, identidad, respuestas, procesamiento, codigoOperacion, usuarioId);

      const asignacionActualizada = await tx.asignacion.update({ where: { id: asignacionId }, data: datos });

      const acta = await tx.acta.create({
        data: {
          idAsignacion: asignacionId,
          tipoMovimiento: TipoMovimiento.DEVOLUCION,
          generadoPorUsuario: usuarioId,
          codigoOperacion,
        },
      });

      await tx.historialActivo.create({
        data: {
          idActivo: asignacion.idActivo,
          idUsuario: usuarioId,
          accion: 'DEVOLUCION',
          tipoMovimiento: TipoMovimiento.DEVOLUCION,
          codigoOperacion,
          detalles: {
            idActa: acta.id,
            codigoOperacion,
            clasificacion,
            estadoFinal: decision.estadoFinal,
            placaCoincide: identidad.placaCoincide,
            verificacionSerial: identidad.verificacionSerial ?? null,
            idActivoRecibido: identidad.activoRecibido?.id ?? null,
            numeroActivoRecibido: identidad.activoRecibido?.numeroActivo ?? respuestas.numeroPlaca,
            funcional: respuestas.funcionalEfectivo,
            // Las respuestas que llevaron a la decisión: es lo que permite auditar el "por qué".
            respuestas: paraPersistir(respuestas),
            idsSolicitudesGeneradas: solicitudesGeneradas.map((s) => s.id),
          } as unknown as Prisma.InputJsonValue,
        },
      });

      const informe = construirInforme({
        idAsignacion: asignacionId,
        tipoMovimiento: TipoMovimiento.DEVOLUCION,
        codigoOperacion,
        fechaDevolucion: asignacionActualizada.fechaDevolucion,
        realizadaPor: { id: usuarioId, nombre: null },
        activo: { id: asignacion.idActivo, placaEsperada: asignacion.activo.numeroActivo },
        idEmpleado: asignacion.idEmpleado,
        respuestas: paraPersistir(respuestas),
        decision,
        placaRecibida: identidad.activoRecibido?.numeroActivo ?? respuestas.numeroPlaca,
        placaCoincide: identidad.placaCoincide,
        placaAnterior: procesamiento.placaCambiada?.anterior ?? null,
        placaNueva: procesamiento.placaCambiada?.nueva ?? null,
        placaCambiadaPor: procesamiento.placaCambiada ? { id: usuarioId, nombre: null } : null,
        fechaCambioPlaca: procesamiento.placaCambiada ? new Date() : null,
        idActa: acta.id,
        origen: 'CUESTIONARIO',
      });

      return {
        tipoMovimiento: TipoMovimiento.DEVOLUCION,
        codigoOperacion,
        ...this.resumenDecision(decision, procesamiento),
        asignacion: asignacionActualizada,
        acta,
        placaCoincide: identidad.placaCoincide,
        activo: {
          id: asignacion.idActivo,
          numeroActivo: asignacion.activo.numeroActivo,
        },
        activoRecibido: identidad.activoRecibido
          ? { id: identidad.activoRecibido.id, numeroActivo: identidad.activoRecibido.numeroActivo }
          : null,
        empleado: { id: asignacion.idEmpleado },
        respuestas: paraPersistir(respuestas),
        informe,
        solicitudesGeneradas: solicitudesGeneradas.map((s) => ({ id: s.id, tipoSolicitud: s.tipoSolicitud, idActivo: s.idActivo })),
      };
    });
  }

  /** Lo que el frontend necesita saber de la decisión, en un solo objeto. */
  private resumenDecision(decision: DecisionDevolucion, procesamiento: ResultadoProcesamiento) {
    return {
      resultado: decision.resultado,
      // Alias del contrato anterior: mismo valor que `resultado`.
      clasificacion: decision.resultado,
      estadoFinal: decision.estadoFinal,
      observacionesGeneradas: decision.observacionesGeneradas,
      accionesPendientes: decision.accionesPendientes,
      permisosRequeridos: permisosRequeridos(procesamiento.accionesPendientes),
    };
  }

  /**
   * Arma la decisión final (con la observación redactada desde las respuestas) y los datos que
   * cierran la asignación. Compartido por devolver() y cambiar(): una sola forma de persistir la
   * evidencia, sin que cada flujo la arme a su manera.
   */
  private armarCierreDevolucion(
    activoOriginal: Activo,
    identidad: IdentidadRecibida,
    respuestas: RespuestasDevolucion,
    procesamiento: ResultadoProcesamiento,
    codigoOperacion: string,
    usuarioId: number,
  ): { decision: DecisionDevolucion; datos: Prisma.AsignacionUncheckedUpdateInput } {
    const persistidas = paraPersistir(respuestas);
    const decisionBase = {
      resultado: procesamiento.clasificacion,
      estadoFinal: procesamiento.estadoFinal,
      accionesPendientes: procesamiento.accionesPendientes,
    };
    const decision: DecisionDevolucion = {
      ...decisionBase,
      observacionesGeneradas: generarObservaciones(persistidas, {
        placaEsperada: activoOriginal.numeroActivo,
        placaRecibida: identidad.activoRecibido?.numeroActivo ?? respuestas.numeroPlaca,
        placaCoincide: identidad.placaCoincide,
        placaNueva: procesamiento.placaCambiada?.nueva ?? null,
        decision: decisionBase,
      }),
    };

    const checklist: ChecklistDevolucionPersistido = { version: 2, respuestas: persistidas, decision };

    return {
      decision,
      datos: {
        fechaDevolucion: new Date(),
        observacionesDevolucion: decision.observacionesGeneradas,
        estadoAsignacion: EstadoAsignacion.DEVUELTA,
        // "Novedad" = hubo alguna irregularidad en la devolución (no solo si la unidad recibida es
        // funcional): DIADEMA_DIFERENTE con unidad funcional sigue siendo novedad.
        estadoDevolucion: procesamiento.clasificacion === ClasificacionMovimiento.DEVOLUCION_OK ? 'SIN_NOVEDAD' : 'CON_NOVEDAD',
        clasificacionObservacion: procesamiento.clasificacion,
        idActivoRecibido: identidad.activoRecibido?.id,
        placaCoincide: identidad.placaCoincide,
        diademaFuncional: respuestas.funcionalEfectivo,
        diademaIdentificada: identidad.diademaIdentificada ?? undefined,
        // La asignación que cierra la devolución (o el cambio) lleva el código de la operación: si
        // nació sin código (asignaciones previas), se le pone el de ahora.
        codigoOperacion,
        // El doble paso por `unknown` es el que Prisma exige para un objeto con forma propia hacia
        // su tipo JSON: los campos ya son escalares, listas o null.
        checklistDevolucion: checklist as unknown as Prisma.InputJsonValue,
        // Columnas propias para lo que se consulta o gobierna reglas; el detalle vive en el JSON.
        tipoAfectacion: respuestas.tiposDanio[0] ?? null,
        defectoFabricante: respuestas.defectoFabricante,
        placaLegible: respuestas.placaVisible,
        ...(procesamiento.placaCambiada
          ? {
              placaAnterior: procesamiento.placaCambiada.anterior,
              placaNueva: procesamiento.placaCambiada.nueva,
              idUsuarioPlaca: usuarioId,
              fechaCambioPlaca: new Date(),
            }
          : {}),
      },
    };
  }

  /**
   * Determina qué unidad fue físicamente entregada y si coincide con la asignada. No muta
   * nada: solo lee. La coincidencia la decide SIEMPRE el backend comparando el identificador
   * recibido contra el activo asignado; ninguna respuesta del cliente puede alterarla.
   */
  /**
   * Reglas que valen siempre que la unidad recibida es de OTRO activo (se haya sabido por la placa o
   * por el serial): la misma categoría, y la observación del técnico como constancia.
   */
  private validarUnidadAjena(activoRecibido: Activo, activoOriginal: Activo, respuestas: RespuestasDevolucion) {
    if (activoRecibido.id === activoOriginal.id) return;
    // Una unidad de otra categoría (p. ej. un monitor) no es una "diadema diferente": es un dato
    // equivocado, y tratarlo como devolución irregular generaría descuento y baja injustos.
    if (activoRecibido.idCategoriaActivo !== activoOriginal.idCategoriaActivo) {
      throw new BadRequestException(
        `La unidad recibida (${activoRecibido.numeroActivo}) pertenece a un activo de otra categoría; no puede entregarse en lugar de "${activoOriginal.numeroActivo}". Verifica los datos.`,
      );
    }
    // La entrega de una unidad ajena genera descuento y baja: debe quedar escrito por qué.
    if ((respuestas.observacionesDevolucion?.length ?? 0) < OBSERVACION_MINIMA_UNIDAD_AJENA) {
      throw new BadRequestException(
        `La unidad recibida (${activoRecibido.numeroActivo}) no es la asignada (${activoOriginal.numeroActivo}): ` +
          `"observacionesDevolucion" es obligatoria (mínimo ${OBSERVACION_MINIMA_UNIDAD_AJENA} caracteres) para dejar constancia.`,
      );
    }
  }

  /** Compara el serial leído con el inventario (sin distinguir mayúsculas ni espacios de los bordes). */
  private async verificarPorSerial(activoOriginal: Activo, respuestas: RespuestasDevolucion): Promise<IdentidadRecibida> {
    const serial = (respuestas.serialRecibido ?? '').trim();
    const dueno = serial
      ? await this.prisma.activo.findFirst({ where: { serial: { equals: serial, mode: 'insensitive' } } })
      : null;

    if (dueno && dueno.id === activoOriginal.id) {
      return { activoRecibido: activoOriginal, placaCoincide: false, diademaIdentificada: true, verificacionSerial: 'COINCIDE' };
    }
    if (dueno) {
      // El serial es de otro activo registrado: la unidad que llegó es esa, no la asignada.
      this.validarUnidadAjena(dueno, activoOriginal, respuestas);
      return { activoRecibido: dueno, placaCoincide: false, diademaIdentificada: null, verificacionSerial: 'OTRA_UNIDAD' };
    }
    if (activoOriginal.serial) {
      // La asignada tiene otro serial y este no es de nadie: contradice lo que el técnico confirmó.
      return { activoRecibido: null, placaCoincide: false, diademaIdentificada: false, verificacionSerial: 'NO_COINCIDE' };
    }
    return { activoRecibido: activoOriginal, placaCoincide: false, diademaIdentificada: true, verificacionSerial: 'NO_VERIFICABLE' };
  }

  private async identificarUnidadRecibida(
    activoOriginal: Activo,
    respuestas: RespuestasDevolucion,
  ): Promise<IdentidadRecibida> {
    if (!respuestas.placaVisible) {
      // Sin placa visible: solo se considera "la misma unidad" si el técnico lo confirma
      // explícitamente por un método declarado (serial, inspección u otro autorizado) — la
      // marca/modelo por sí solos NUNCA son suficientes.
      if (respuestas.identidadConfirmada) {
        // Confirmar "por serial" no es una afirmación: se contrasta con el inventario.
        if (respuestas.metodoConfirmacion === MetodoConfirmacionIdentidad.SERIAL) {
          return this.verificarPorSerial(activoOriginal, respuestas);
        }
        return { activoRecibido: activoOriginal, placaCoincide: false, diademaIdentificada: true };
      }
      return { activoRecibido: null, placaCoincide: false, diademaIdentificada: false };
    }

    // Con placa visible: el número es obligatorio (lo exige el cuestionario).
    if (!respuestas.numeroPlaca) {
      throw new BadRequestException('La devolución trae placa visible pero no su número: se requiere "numeroPlaca".');
    }

    const activoRecibido = await this.prisma.activo.findUnique({
      where: { numeroActivo: respuestas.numeroPlaca },
    });
    if (!activoRecibido) {
      throw new BadRequestException(`No existe ningún activo registrado con la placa "${respuestas.numeroPlaca}".`);
    }

    this.validarUnidadAjena(activoRecibido, activoOriginal, respuestas);

    return {
      activoRecibido,
      placaCoincide: activoRecibido.id === activoOriginal.id,
      diademaIdentificada: null,
    };
  }

  /**
   * Decide el resultado y ejecuta las consecuencias (estado del/de los activo(s) involucrados
   * + Solicitudes BAJA/DESCUENTO/REVISION cuando corresponde) dentro de la transacción del
   * llamador. Devuelve el resultado, las Solicitudes creadas, el estado en que quedó el activo
   * original y las acciones que quedan abiertas, para que la API los exponga sin releer la BD.
   */
  private async procesarDevolucion(
    tx: Prisma.TransactionClient,
    asignacion: { id: number; idEmpleado: number },
    activoOriginal: Activo,
    identidad: IdentidadRecibida,
    respuestas: RespuestasDevolucion,
    usuarioId: number,
    rolUsuario: RolNombre,
    operacion: ContextoOperacion,
    tipoMovimiento: TipoMovimiento,
  ): Promise<ResultadoProcesamiento> {
    const { activoRecibido, placaCoincide, diademaIdentificada } = identidad;
    const esLaMismaUnidad = placaCoincide || diademaIdentificada === true;

    // --- Caso normal: misma unidad, identificada (con o sin placa), funcional ---
    if (esLaMismaUnidad && respuestas.funcionalEfectivo) {
      if (!placaCoincide) {
        // Sin placa visible, identidad confirmada y funcional: la unidad necesita placa nueva. La
        // unidad NUNCA fue dada de baja, así que se renombra la MISMA fila (no aplica la regla de
        // "fila nueva", que es solo para revertir una baja ya consumada).
        if (respuestas.nuevaPlaca) {
          // Ya lo exige normalizarRespuestasDevolucion(); se repite aquí porque este es el punto que
          // muta la placa y no debe depender de que el llamador haya validado antes.
          if (!ROLES_PLACA.includes(rolUsuario)) {
            throw new ForbiddenException('Solo ADMIN_ACTIVOS_TI puede registrar o modificar una placa.');
          }
          await this.aplicarReplaqueteoEnLaMismaFila(tx, activoOriginal, EstadoActivo.ASIGNADO, respuestas.nuevaPlaca, usuarioId, {
            idAsignacion: asignacion.id,
            tipoMovimiento,
            codigoOperacion: operacion.codigoOperacion,
          });
          return {
            clasificacion: ClasificacionMovimiento.DEVOLUCION_OK,
            solicitudesGeneradas: [],
            estadoFinal: EstadoActivo.DISPONIBLE,
            accionesPendientes: [],
            placaCambiada: { anterior: activoOriginal.numeroActivo, nueva: respuestas.nuevaPlaca },
          };
        }

        // Sin nueva placa (técnico, o admin que aún no la tiene): NUNCA queda DISPONIBLE mientras
        // requiera replaquetado. Queda EN_REVISION hasta que ADMIN_ACTIVOS_TI la registre
        // (PATCH /asignaciones/:id/replaquetear). No genera Solicitudes: no hay baja ni descuento.
        const estadoEnRevision = await tx.estado.findUniqueOrThrow({ where: { nombreEstado: EstadoActivo.EN_REVISION } });
        await tx.activo.update({ where: { id: activoOriginal.id }, data: { idEstado: estadoEnRevision.id } });
        // La espera de la placa del área queda como una solicitud REPLAQUETEO, igual que la baja:
        // ADMIN_ACTIVOS_TI la aprueba con la placa (nueva o la misma) cuando el área la entregue.
        const solicitudReplaqueteo = await this.solicitudesService.crearReplaqueteoPendienteTx(tx, {
          idActivo: activoOriginal.id,
          idUsuario: usuarioId,
          placaAnterior: activoOriginal.numeroActivo,
          motivo: `Devuelta sin placa, identidad confirmada (${respuestas.metodoConfirmacion}) y funcional: queda pendiente la placa del área encargada.`,
          idAsignacionOrigen: asignacion.id,
        });
        await tx.historialActivo.create({
          data: {
            idActivo: activoOriginal.id,
            idUsuario: usuarioId,
            accion: 'DEVOLUCION_PENDIENTE_REPLAQUETADO',
            tipoMovimiento,
            codigoOperacion: operacion.codigoOperacion,
            detalles: {
              codigoOperacion: operacion.codigoOperacion,
              motivo: 'Sin placa visible, identidad confirmada y unidad funcional: queda pendiente que ADMIN_ACTIVOS_TI registre la nueva placa.',
              metodoConfirmacion: respuestas.metodoConfirmacion,
              accionesPendientes: [AccionPendiente.REGISTRAR_NUEVA_PLACA],
              idSolicitudReplaqueteo: solicitudReplaqueteo.id,
            },
          },
        });
        return {
          clasificacion: ClasificacionMovimiento.SIN_PLACA_CONFIRMADA,
          solicitudesGeneradas: [solicitudReplaqueteo],
          estadoFinal: EstadoActivo.EN_REVISION,
          accionesPendientes: [AccionPendiente.REGISTRAR_NUEVA_PLACA],
          placaCambiada: null,
        };
      }

      const estadoDisponible = await tx.estado.findUniqueOrThrow({ where: { nombreEstado: EstadoActivo.DISPONIBLE } });
      await tx.activo.update({ where: { id: activoOriginal.id }, data: { idEstado: estadoDisponible.id } });
      return {
        clasificacion: ClasificacionMovimiento.DEVOLUCION_OK,
        solicitudesGeneradas: [],
        estadoFinal: EstadoActivo.DISPONIBLE,
        accionesPendientes: [],
        placaCambiada: null,
      };
    }

    // --- A partir de aquí: alguna irregularidad. El activo original NUNCA pasa a DISPONIBLE
    // directamente; queda EN_REVISION (o EN_GARANTIA, ver más abajo) hasta que se resuelva la
    // Solicitud correspondiente.

    // --- Ruta de garantía (única excepción a la regla de "todo irregular va a EN_REVISION").
    // Solo aplica a la MISMA unidad: una diadema diferente entregada en lugar de la asignada es una
    // anomalía de trazabilidad, no un reclamo de garantía, y sigue su curso normal.
    if (esLaMismaUnidad && respuestas.defectoFabricante === true && !respuestas.funcionalEfectivo) {
      const cubierto = await this.hayCoberturaDeGarantia(activoOriginal);
      if (cubierto) {
        const estadoGarantia = await tx.estado.findUniqueOrThrow({ where: { nombreEstado: EstadoActivo.EN_GARANTIA } });
        await tx.activo.update({ where: { id: activoOriginal.id }, data: { idEstado: estadoGarantia.id } });

        await tx.historialActivo.create({
          data: {
            idActivo: activoOriginal.id,
            idUsuario: usuarioId,
            accion: 'DEVOLUCION_EN_GARANTIA',
            tipoMovimiento: tipoMovimiento,
            codigoOperacion: operacion.codigoOperacion,
            detalles: {
              codigoOperacion: operacion.codigoOperacion,
              motivo: 'Defecto de fabricante declarado en la inspección con cobertura de garantía vigente: la unidad pasa a garantía sin generar baja ni descuento.',
              tiposDanio: respuestas.tiposDanio,
              fallasPrincipales: respuestas.fallasPrincipales,
              loteCompraId: activoOriginal.idLoteCompra,
            },
          },
        });

        // Sin Solicitudes a propósito: no hay pérdida que registrar (el equipo no se da de baja) ni
        // incumplimiento del empleado (el defecto es de fábrica, no de uso). La resolución la
        // decide un humano con PATCH /dispositivos/:id/estado.
        return {
          clasificacion: ClasificacionMovimiento.DANO_FISICO,
          solicitudesGeneradas: [],
          estadoFinal: EstadoActivo.EN_GARANTIA,
          accionesPendientes: [],
          placaCambiada: null,
        };
      }
    }

    const estadoEnRevision = await tx.estado.findUniqueOrThrow({ where: { nombreEstado: EstadoActivo.EN_REVISION } });
    await tx.activo.update({ where: { id: activoOriginal.id }, data: { idEstado: estadoEnRevision.id } });

    let clasificacion: ClasificacionMovimiento;
    if (esLaMismaUnidad) {
      // Misma unidad, pero no funcional (con o sin placa, el resultado es igual).
      clasificacion = ClasificacionMovimiento.DANO_FISICO;
    } else if (diademaIdentificada === false) {
      // Sin placa y no se pudo confirmar que sea la misma unidad.
      clasificacion = ClasificacionMovimiento.SIN_PLACA_NO_IDENTIFICADA;
    } else {
      // Con placa, mismo modelo o no, pero de OTRA unidad: EL caso más importante.
      clasificacion = ClasificacionMovimiento.DIADEMA_DIFERENTE;
    }

    // Llegó sin placa y no se pudo confirmar cuál es: no hay evidencia de pérdida ni de culpa, solo de
    // que no se sabe. Se deja la identificación pendiente (con lo observado, para compararla después)
    // y la unidad asignada en revisión. La validación posterior decide qué solicitudes aplicar.
    if (clasificacion === ClasificacionMovimiento.SIN_PLACA_NO_IDENTIFICADA) {
      const identificacion = await this.identificaciones.abrirTx(tx, {
        idAsignacionOrigen: asignacion.id,
        activoEsperado: activoOriginal,
        idEmpleadoEntrega: asignacion.idEmpleado,
        descripcion: respuestas.descripcionUnidadRecibida ?? null,
        serialObservado: respuestas.serialRecibido ?? null,
        observacionTecnico: respuestas.observacionesDevolucion,
        evidencia:
          identidad.verificacionSerial === 'NO_COINCIDE' ? EvidenciaIdentificacion.SERIAL_NO_COINCIDE : EvidenciaIdentificacion.NO_CONCLUYENTE,
        usuarioId,
        codigoOperacion: operacion.codigoOperacion,
      });
      await tx.historialActivo.create({
        data: {
          idActivo: activoOriginal.id,
          idUsuario: usuarioId,
          accion: 'DEVOLUCION_IRREGULAR_EN_REVISION',
          tipoMovimiento,
          codigoOperacion: operacion.codigoOperacion,
          detalles: {
            codigoOperacion: operacion.codigoOperacion,
            clasificacion,
            idIdentificacion: identificacion.id,
            verificacionSerial: identidad.verificacionSerial ?? null,
          },
        },
      });
      return {
        clasificacion,
        solicitudesGeneradas: [],
        estadoFinal: EstadoActivo.EN_REVISION,
        accionesPendientes: [AccionPendiente.VALIDAR_IDENTIDAD],
        placaCambiada: null,
      };
    }

    // El motivo de las Solicitudes es la misma observación que verá el acta: sale de las respuestas.
    const motivoBase = generarObservaciones(paraPersistir(respuestas), {
      placaEsperada: activoOriginal.numeroActivo,
      placaRecibida: activoRecibido?.numeroActivo ?? respuestas.numeroPlaca,
      placaCoincide,
      placaNueva: null,
      decision: { resultado: clasificacion, estadoFinal: EstadoActivo.EN_REVISION, accionesPendientes: [] },
    });

    // La baja de la unidad asignada espera a que se resuelva el caso de unidad ajena.
    const esUnidadAjena = Boolean(activoRecibido && !placaCoincide && diademaIdentificada !== true);

    const solicitudBaja = await this.solicitudesService.crearParaTx(
      tx,
      {
        idActivo: activoOriginal.id,
        idUsuarioSolicita: usuarioId,
        tipoSolicitud: TipoSolicitud.BAJA,
        motivo: `${motivoBase} Se genera baja de la unidad originalmente asignada (${activoOriginal.numeroActivo}).`,
        idAsignacionOrigen: asignacion.id,
      },
      rolUsuario,
      { esperarCaso: esUnidadAjena },
    );
    const solicitudesGeneradas = [solicitudBaja];
    const solicitudDescuento = esLaMismaUnidad && respuestas.danioFisico
      ? await this.solicitudesService.crearParaTx(
          tx,
          {
            idActivo: activoOriginal.id,
            idUsuarioSolicita: usuarioId,
            tipoSolicitud: TipoSolicitud.DESCUENTO,
            motivo: `${motivoBase} Se genera descuento por daño físico en la unidad asignada.`,
            idAsignacionOrigen: asignacion.id,
          },
          rolUsuario,
        )
      : undefined;
    if (solicitudDescuento) solicitudesGeneradas.push(solicitudDescuento);

    await tx.historialActivo.create({
      data: {
        idActivo: activoOriginal.id,
        idUsuario: usuarioId,
        accion: 'DEVOLUCION_IRREGULAR_EN_REVISION',
        tipoMovimiento: tipoMovimiento,
        codigoOperacion: operacion.codigoOperacion,
        detalles: {
          codigoOperacion: operacion.codigoOperacion,
          clasificacion,
          tiposDanio: respuestas.tiposDanio,
          fallasPrincipales: respuestas.fallasPrincipales,
          defectoFabricante: respuestas.defectoFabricante,
          idSolicitudBaja: solicitudBaja.id,
          ...(solicitudDescuento ? { idSolicitudDescuento: solicitudDescuento.id } : {}),
        },
      },
    });

    // Diadema diferente entregada: queda registrada y EN_REVISION por su cuenta (nunca sustituye
    // a la original en la trazabilidad), salvo que ya esté dada de baja (irreversible: no se toca)
    // o que tenga otra asignación abierta (anomalía que exige revisión manual).
    if (activoRecibido && !placaCoincide && diademaIdentificada !== true) {
      // Primero el caso: guarda el estado y el titular de la unidad recibida tal como llegó, antes
      // de que registrarActivoRecibidoDiferente() la pase a revisión.
      await this.casosUnidadAjena.abrirTx(tx, {
        idAsignacionOrigen: asignacion.id,
        idEmpleadoEntrega: asignacion.idEmpleado,
        activoAsignado: activoOriginal,
        activoRecibido,
        usuarioId,
        observacion: respuestas.observacionesDevolucion ?? '',
        codigoOperacion: operacion.codigoOperacion,
      });
      await this.registrarActivoRecibidoDiferente(
        tx,
        activoRecibido,
        asignacion.id,
        usuarioId,
        rolUsuario,
        solicitudesGeneradas,
        operacion.codigoOperacion,
        tipoMovimiento,
      );
    }

    return { clasificacion, solicitudesGeneradas, estadoFinal: EstadoActivo.EN_REVISION, accionesPendientes: [], placaCambiada: null };
  }

  // =========================================================================
  // REPLAQUETADO PENDIENTE Y AUDITORÍA DE LA DEVOLUCIÓN
  // =========================================================================

  /**
   * Completa una devolución que quedó pendiente de replaquetado (SIN_PLACA_CONFIRMADA): registra la
   * placa nueva, deja la unidad DISPONIBLE y anota quién y cuándo. Solo ADMIN_ACTIVOS_TI.
   */
  async registrarNuevaPlaca(asignacionId: number, nuevaPlaca: string, usuarioId: number, rolUsuario: RolNombre): Promise<InformeDevolucion> {
    // El @Roles del endpoint ya lo filtra; se vuelve a exigir aquí porque es el servicio quien muta
    // la placa y puede llamarse desde otro lugar.
    if (!ROLES_PLACA.includes(rolUsuario)) {
      throw new ForbiddenException('Solo ADMIN_ACTIVOS_TI puede registrar o modificar una placa.');
    }
    const placa = nuevaPlaca?.trim();
    if (!placa) throw new BadRequestException('Falta "nuevaPlaca".');

    const asignacion = await this.prisma.asignacion.findUnique({
      where: { id: asignacionId },
      include: { activo: { include: { estado: true } } },
    });
    if (!asignacion) throw new NotFoundException('Asignación no encontrada');
    if (!asignacion.fechaDevolucion) throw new BadRequestException('Esta asignación todavía no ha sido devuelta');
    if (asignacion.clasificacionObservacion !== ClasificacionMovimiento.SIN_PLACA_CONFIRMADA) {
      throw new BadRequestException('Esta devolución no está pendiente de replaquetado.');
    }
    if (asignacion.placaNueva) {
      throw new BadRequestException(`Esta devolución ya fue replaquetada (placa nueva "${asignacion.placaNueva}").`);
    }
    if (asignacion.activo.estado.nombreEstado !== EstadoActivo.EN_REVISION) {
      throw new BadRequestException(
        `La unidad no está en revisión (estado actual: ${asignacion.activo.estado.nombreEstado}); no se puede replaquetar desde esta devolución.`,
      );
    }
    const checklist = asignacion.checklistDevolucion as unknown as ChecklistDevolucionPersistido | null;
    if (!checklist || checklist.version !== 2) {
      throw new BadRequestException('La devolución no tiene el registro de inspección esperado; no se puede completar el replaquetado.');
    }

    // Si la devolución ya abrió su solicitud REPLAQUETEO (lo normal), el atajo del administrador la
    // aprueba: así no queda una solicitud pendiente de una unidad que ya tiene placa.
    const pendiente = await this.solicitudesService.buscarReplaqueteoPendienteDeAsignacion(asignacionId);
    if (pendiente) {
      await this.solicitudesService.aprobar(pendiente.id, usuarioId, {
        placa,
        observacionesRespuesta: 'Placa registrada desde la devolución.',
      });
      return this.obtenerInformeDevolucion(asignacionId);
    }

    // Devoluciones anteriores a la solicitud automática: no hay solicitud abierta, se registra y se
    // aplica directo (el atajo deja igualmente una solicitud ya aprobada).
    await this.prisma.$transaction(async (tx) => {
      await this.aplicarReplaqueteoEnLaMismaFila(tx, asignacion.activo, asignacion.activo.estado.nombreEstado, placa, usuarioId, {
        idAsignacion: asignacionId,
        tipoMovimiento: TipoMovimiento.DEVOLUCION,
        codigoOperacion: asignacion.codigoOperacion,
      });
      const cerrada = await cerrarPendienteDeReplaqueteo(tx, {
        asignacionId,
        placaAnterior: asignacion.activo.numeroActivo,
        placa,
        usuarioId,
      });
      if (!cerrada) throw new BadRequestException('Esta devolución ya fue replaquetada.');
    });

    return this.obtenerInformeDevolucion(asignacionId);
  }

  /**
   * Informe consolidado de una devolución ya procesada: respuestas, resultado, estado final, placa
   * anterior/nueva y quién la cambió. Responde "¿por qué esta diadema quedó así?".
   */
  async obtenerInformeDevolucion(asignacionId: number): Promise<InformeDevolucion> {
    const asignacion = await this.prisma.asignacion.findUnique({
      where: { id: asignacionId },
      include: {
        activo: { include: { estado: true } },
        activoRecibido: true,
        usuarioPlaca: { select: { id: true, nombre: true } },
        actas: { include: { usuario: { select: { id: true, nombre: true } } }, orderBy: { id: 'asc' } },
      },
    });
    if (!asignacion) throw new NotFoundException('Asignación no encontrada');
    if (!asignacion.fechaDevolucion) throw new BadRequestException('Esta asignación todavía no ha sido devuelta');
    return informeDesdeAsignacion(asignacion as AsignacionParaInforme);
  }

  /**
   * ¿La unidad sigue dentro de la ventana de garantía de su lote de compra?
   *
   * La cobertura sale de datos que YA existen (LoteCompra.fechaInicioGarantia/fechaFinGarantia),
   * no de lógica nueva: hasta ahora esas fechas solo se usaban para estadísticas. Un activo sin
   * lote de compra (cargado por el Excel histórico) nunca tiene cobertura, y eso es correcto: no
   * hay fecha con la cual compararle.
   */
  private async hayCoberturaDeGarantia(activo: Activo & { loteCompra?: LoteCompra | null }): Promise<boolean> {
    if (!activo.loteCompra?.fechaFinGarantia) return false;

    const ahora = new Date();
    const fin = activo.loteCompra.fechaFinGarantia;
    if (fin.getTime() < ahora.getTime()) return false;

    // Si el lote tiene inicio de garantía, el activo no puede estar en garantía antes de ese día.
    if (activo.loteCompra.fechaInicioGarantia) {
      const inicio = activo.loteCompra.fechaInicioGarantia;
      if (activo.fechaIngreso.getTime() < inicio.getTime()) return false;
    }

    return true;
  }

  private async registrarActivoRecibidoDiferente(
    tx: Prisma.TransactionClient,
    activoRecibido: Activo,
    idAsignacionOrigen: number,
    usuarioId: number,
    rolUsuario: RolNombre,
    solicitudesGeneradas: { id: number; tipoSolicitud: TipoSolicitud; idActivo: number }[],
    codigoOperacion: string,
    tipoMovimiento: TipoMovimiento,
  ) {
    const estadoActual = await tx.estado.findUnique({ where: { id: activoRecibido.idEstado } });
    if (estadoActual?.nombreEstado === EstadoActivo.DADO_DE_BAJA) {
      // Irreversible: se deja tal cual, solo se audita que apareció en esta devolución.
      await tx.historialActivo.create({
        data: {
          idActivo: activoRecibido.id,
          idUsuario: usuarioId,
          accion: 'RECIBIDA_EN_DEVOLUCION_AJENA',
          tipoMovimiento,
          codigoOperacion,
          detalles: { idAsignacionOrigen, codigoOperacion, nota: 'Ya estaba DADO_DE_BAJA; no se modifica (irreversible).' },
        },
      });
      return;
    }

    const asignacionAbiertaAjena = await tx.asignacion.findFirst({
      where: { idActivo: activoRecibido.id, fechaDevolucion: null },
      include: { empleado: true },
    });
    if (asignacionAbiertaAjena) {
      // La unidad sigue asignada a otro empleado: su asignación y su estado NO se tocan (el titular
      // se conserva hasta que una persona autorizada decida). Antes esto lanzaba un 400 y revertía
      // la devolución completa, dejando sin evidencia la entrega equivocada.
      await tx.historialActivo.create({
        data: {
          idActivo: activoRecibido.id,
          idUsuario: usuarioId,
          accion: 'RECIBIDA_EN_DEVOLUCION_AJENA',
          tipoMovimiento,
          codigoOperacion,
          detalles: {
            idAsignacionOrigen,
            codigoOperacion,
            sigueAsignada: true,
            idAsignacionTitular: asignacionAbiertaAjena.id,
            idEmpleadoTitular: asignacionAbiertaAjena.idEmpleado,
            nombreEmpleadoTitular: asignacionAbiertaAjena.empleado?.nombre ?? null,
            nota: 'Unidad entregada por otro empleado mientras sigue asignada a su titular; requiere revisión.',
          },
        },
      });
      return;
    }

    const estadoEnRevision = await tx.estado.findUniqueOrThrow({ where: { nombreEstado: EstadoActivo.EN_REVISION } });
    await tx.activo.update({ where: { id: activoRecibido.id }, data: { idEstado: estadoEnRevision.id } });

    const solicitudRevision = await this.solicitudesService.crearParaTx(
      tx,
      {
        idActivo: activoRecibido.id,
        idUsuarioSolicita: usuarioId,
        tipoSolicitud: TipoSolicitud.REVISION,
        motivo:
          `Unidad recibida como devolución de la asignación #${idAsignacionOrigen}, pero no es la que estaba ` +
          `asignada. Requiere inventario/inspección antes de decidir su disposición final.`,
        idAsignacionOrigen,
      },
      rolUsuario,
    );
    solicitudesGeneradas.push(solicitudRevision);

    await tx.historialActivo.create({
      data: {
        idActivo: activoRecibido.id,
        idUsuario: usuarioId,
        accion: 'RECIBIDA_EN_DEVOLUCION_AJENA',
        tipoMovimiento,
        codigoOperacion,
        detalles: { idAsignacionOrigen, codigoOperacion, idSolicitudRevision: solicitudRevision.id },
      },
    });
  }

  /**
   * Replaqueteo de una unidad que NUNCA fue dada de baja (ej. devuelta sin placa, confirmada,
   * funcional): se aplica sobre la MISMA fila y pasa a DISPONIBLE. Usa la misma lógica que la
   * aprobación de una Solicitud REPLAQUETEO (`aplicarReplaqueteoEnFila`) y deja el mismo registro
   * de solicitud, ya aprobada: aquí quien lo hace es el propio ADMIN_ACTIVOS_TI, que ya tiene la
   * placa. La placa puede ser nueva o la misma.
   */
  private async aplicarReplaqueteoEnLaMismaFila(
    tx: Prisma.TransactionClient,
    activo: Activo,
    estadoActual: EstadoActivo,
    nuevaPlaca: string,
    usuarioId: number,
    contexto: { idAsignacion: number; tipoMovimiento: TipoMovimiento; codigoOperacion: string | null },
  ) {
    const motivo = 'Devuelta sin placa, confirmada y funcional';
    const solicitud = await this.solicitudesService.registrarReplaqueteoAprobadoTx(tx, {
      idActivo: activo.id,
      idUsuario: usuarioId,
      placaAnterior: activo.numeroActivo,
      placaNueva: nuevaPlaca,
      motivo,
      idAsignacionOrigen: contexto.idAsignacion,
    });
    await aplicarReplaqueteoEnFila(tx, {
      idActivo: activo.id,
      placaActual: activo.numeroActivo,
      estadoActual,
      placa: nuevaPlaca,
      usuarioId,
      idSolicitud: solicitud.id,
      motivo,
      desdeDevolucion: { tipoMovimiento: contexto.tipoMovimiento, codigoOperacion: contexto.codigoOperacion },
    });
  }

  async findActivasPorEmpleado(idEmpleado: number) {
    const asignaciones = await this.prisma.asignacion.findMany({
      where: { idEmpleado, fechaDevolucion: null },
      include: { activo: { include: { tipoActivo: true } } },
    });

    return asignaciones.map((a) => ({
      ...a,
      activo: {
        ...a.activo,
        marca: a.activo.tipoActivo.marca,
        modelo: a.activo.tipoActivo.modelo,
        identificadorPadre: a.activo.tipoActivo.identificadorPadre,
      },
    }));
  }

  // --- Aprobaciones de asignaciones temporales ---

  findPendientesAprobacion(q?: PaginacionQuery) {
    const where = { estadoAsignacion: EstadoAsignacion.PENDIENTE_APROBACION };
    return paginarConsulta(
      q,
      () => this.prisma.asignacion.count({ where }),
      (rango) =>
        this.prisma.asignacion.findMany({
          where,
          include: {
            empleado: { include: { area: true } },
            activo: { include: { estado: true, tipoActivo: true } },
            formador: true,
          },
          orderBy: { fechaDeteccionContratacion: 'asc' },
          ...rango,
        }),
    );
  }

  async aprobar(asignacionId: number, usuarioId: number, observaciones?: string, regenerarActa = false) {
    const asignacion = await this.prisma.asignacion.findUnique({
      where: { id: asignacionId },
      include: { empleado: true, activo: { include: { tipoActivo: true, loteCarga: true } } },
    });

    if (!asignacion) throw new NotFoundException('Asignación no encontrada');
    if (asignacion.estadoAsignacion !== EstadoAsignacion.PENDIENTE_APROBACION) {
      throw new BadRequestException('Esta asignación no está pendiente de aprobación');
    }

    const empleadoReal = await this.prisma.empleado.findUnique({ where: { id: asignacion.idEmpleado } });
    if (!empleadoReal || empleadoReal.estadoLaboral !== EstadoLaboral.ACTIVO) {
      throw new BadRequestException('El empleado asociado no está activo');
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.asignacion.update({
        where: { id: asignacionId },
        data: {
          estadoAsignacion: EstadoAsignacion.DEFINITIVA,
          tipoAsignacion: TipoAsignacion.PERMANENTE,
          idUsuarioAprueba: usuarioId,
          fechaAprobacion: new Date(),
          observacionesAprobacion: observaciones,
        },
      });

      if (empleadoReal.esTemporal) {
        await tx.empleado.update({
          where: { id: empleadoReal.id },
          data: { esTemporal: false },
        });
      }

      await tx.historialActivo.create({
        data: {
          idActivo: asignacion.idActivo,
          idUsuario: usuarioId,
          accion: 'ASIGNACION_APROBADA',
          detalles: {
            idAsignacion: asignacionId,
            idEmpleado: asignacion.idEmpleado,
            tipoAnterior: 'TEMPORAL',
            tipoNuevo: 'PERMANENTE',
            observaciones,
          },
        },
      });
    });

    this.logger.log(
      `Asignación #${asignacionId} aprobada por usuario #${usuarioId} → convertida a DEFINITIVA`,
    );

    // Regenerar acta: cambiar checkbox de TEMPORAL a PERMANENTE
    if (regenerarActa) {
      try {
        const actaExistente = await this.prisma.actaDocumento.findFirst({
          where: {
            tipoActivo: { in: ['DIADEMA', 'YUBIKEY'] },
            tipoOperacion: 'ASIGNACION',
            idRegistro: asignacionId,
          },
          orderBy: { version: 'desc' },
        });

        if (actaExistente) {
          const firmaEntrega = actaExistente.rutaFirmaQuienEntrega
            ? await this.leerFirmaBase64(actaExistente.rutaFirmaQuienEntrega)
            : undefined;
          const firmaRecibe = actaExistente.rutaFirmaQuienRecibe
            ? await this.leerFirmaBase64(actaExistente.rutaFirmaQuienRecibe)
            : undefined;

          await this.actasGeneradorService.generarActa(
            {
              tipoActivo: actaExistente.tipoActivo,
              tipoOperacion: 'ASIGNACION',
              sede: asignacion.empleado.sede || 'SIN_SEDE',
              idRegistro: asignacionId,
              fecha: new Date(asignacion.fechaAsignacion).toISOString().split('T')[0],
              regenerar: true,
              asignacion: { tipo: 'PERMANENTE' },
              activo: {
                marca: asignacion.activo.tipoActivo.marca,
                serial: asignacion.activo.serial || undefined,
                placaActivo: asignacion.activo.numeroActivo,
                valor: Number(asignacion.activo.valorActivo) || undefined,
              },
              // ActasGeneradorService.generarActa() SIEMPRE reemplaza empleadoEntrega por la
              // identidad real del usuario autenticado en una ASIGNACIÓN (nombre/documento/cargo
              // desde BD, nunca confía en esto) — lo de aquí es un relleno que nunca llega a
              // imprimirse, solo para satisfacer el tipo del DTO.
              empleadoEntrega: { nombre: 'N/A', documento: 'N/A' },
              empleadoRecibe: {
                nombre: empleadoReal.nombre,
                documento: empleadoReal.identificacion,
                cargo: empleadoReal.cargo || undefined,
              },
              firmaQuienEntrega: firmaEntrega,
              firmaQuienRecibe: firmaRecibe,
            },
            usuarioId,
          );
          this.logger.log(`Acta regenerada como PERMANENTE para asignación #${asignacionId}`);
        }
      } catch (err) {
        this.logger.error(`Error regenerando acta para asignación #${asignacionId}: ${(err as Error).message}`);
      }
    }

    return {
      success: true,
      message: 'Asignación aprobada y convertida a permanente',
      assignment: { id: asignacionId, estadoAsignacion: EstadoAsignacion.DEFINITIVA },
    };
  }

  async rechazar(asignacionId: number, usuarioId: number, observaciones: string) {
    const asignacion = await this.prisma.asignacion.findUnique({
      where: { id: asignacionId },
    });

    if (!asignacion) throw new NotFoundException('Asignación no encontrada');
    if (asignacion.estadoAsignacion !== EstadoAsignacion.PENDIENTE_APROBACION) {
      throw new BadRequestException('Esta asignación no está pendiente de aprobación');
    }
    if (!observaciones?.trim()) {
      throw new BadRequestException('Las observaciones de rechazo son obligatorias');
    }

    return this.prisma.$transaction(async (tx) => {
      await tx.asignacion.update({
        where: { id: asignacionId },
        data: {
          estadoAsignacion: EstadoAsignacion.ASIGNADO,
        },
      });

      await tx.historialActivo.create({
        data: {
          idActivo: asignacion.idActivo,
          idUsuario: usuarioId,
          accion: 'ASIGNACION_RECHAZADA',
          detalles: {
            idAsignacion: asignacionId,
            observaciones,
          },
        },
      });

      this.logger.log(
        `Asignación #${asignacionId} rechazada por usuario #${usuarioId}`,
      );

      return {
        success: true,
        message: 'Asignación rechazada, vuelve a estado ASIGNADO',
        assignment: { id: asignacionId, estadoAsignacion: EstadoAsignacion.ASIGNADO },
      };
    });
  }

  private async leerFirmaBase64(rutaRelativa: string): Promise<string | undefined> {
    try {
      const raiz = path.resolve(process.env.ACTAS_STORAGE_PATH || './storage');
      const rutaAbsoluta = path.resolve(raiz, rutaRelativa);
      // La ruta sale de la BD, pero se confina igual que en StorageService.resolverRutaAbsoluta.
      if (!rutaAbsoluta.startsWith(raiz + path.sep)) return undefined;
      const buffer = await fs.readFile(rutaAbsoluta);
      const ext = rutaRelativa.endsWith('.png') ? 'png' : 'jpeg';
      return `data:image/${ext};base64,${buffer.toString('base64')}`;
    } catch {
      return undefined;
    }
  }
}