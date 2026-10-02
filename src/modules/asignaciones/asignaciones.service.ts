import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import * as fs from 'fs/promises';
import * as path from 'path';
import {
  Activo,
  ClasificacionMovimiento,
  EstadoActivo,
  EstadoAsignacion,
  EstadoLaboral,
  Prisma,
  TipoAsignacion,
  TipoMovimiento,
  TipoSolicitud,
} from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { RolNombre } from '../../common/enums/rol.enum';
import { EmpleadosService } from '../empleados/empleados.service';
import { ActasGeneradorService } from '../actas-generador/services/actas-generador.service';
import { SolicitudesService } from '../solicitudes/solicitudes.service';
import { CreateAsignacionDto } from './dto/create-asignacion.dto';
import { DevolucionDto } from './dto/devolucion.dto';

/** Resultado de identificar qué unidad fue físicamente entregada en una devolución. */
interface IdentidadRecibida {
  activoRecibido: Activo | null;
  placaCoincide: boolean;
  // Solo tiene sentido cuando se devolvió sin placa: true = se confirmó que es la misma unidad,
  // false = no se pudo confirmar, null = no aplica (se entregó con placa).
  diademaIdentificada: boolean | null;
}

/** Activo con las relaciones que asignar() necesita para validar y delegar. */
type ActivoParaAsignar = Activo & {
  estado: { nombreEstado: EstadoActivo };
  categoria: { nombreCategoria: string };
};

@Injectable()
export class AsignacionesService {
  private readonly logger = new Logger(AsignacionesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly empleadosService: EmpleadosService,
    private readonly actasGeneradorService: ActasGeneradorService,
    private readonly solicitudesService: SolicitudesService,
  ) {}

  async asignar(dto: CreateAsignacionDto, usuarioId: number) {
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

    const estadoAsignado = await this.prisma.estado.findUniqueOrThrow({
      where: { nombreEstado: EstadoActivo.ASIGNADO },
    });

    if (tipoAsignacion === TipoAsignacion.PERMANENTE) {
      return this.asignarPermanente(dto, usuarioId, activo, estadoAsignado);
    }

    return this.asignarTemporal(dto, usuarioId, activo, estadoAsignado);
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

      const asignacion = await tx.asignacion.create({
        data: {
          idActivo: dto.idActivo,
          idEmpleado: dto.idEmpleado!,
          fechaAsignacion: new Date(),
          observacionesEntrega: dto.observacionesEntrega,
          tipoAsignacion: TipoAsignacion.PERMANENTE,
          estadoAsignacion: EstadoAsignacion.ASIGNADO,
        },
      });

      await tx.activo.update({
        where: { id: dto.idActivo },
        data: { idEstado: estadoAsignado.id },
      });

      const acta = await tx.acta.create({
        data: {
          idAsignacion: asignacion.id,
          tipoMovimiento: TipoMovimiento.ASIGNACION,
          generadoPorUsuario: usuarioId,
        },
      });

      await tx.historialActivo.create({
        data: {
          idActivo: dto.idActivo,
          idUsuario: usuarioId,
          accion: 'ASIGNACION',
          detalles: { idEmpleado: dto.idEmpleado, idActa: acta.id },
        },
      });

      return {
        success: true,
        message: 'Activo asignado permanentemente',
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
    if (!dto.idFormador) {
      throw new BadRequestException('Para asignaciones temporales se requiere idFormador');
    }

    const formador = await this.prisma.usuarioSistema.findUnique({ where: { id: dto.idFormador } });
    if (!formador) throw new NotFoundException('Formador no encontrado');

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
        },
      });

      await tx.activo.update({
        where: { id: dto.idActivo },
        data: { idEstado: estadoAsignado.id },
      });

      const acta = await tx.acta.create({
        data: {
          idAsignacion: asignacion.id,
          tipoMovimiento: TipoMovimiento.ASIGNACION,
          generadoPorUsuario: usuarioId,
        },
      });

      await tx.historialActivo.create({
        data: {
          idActivo: dto.idActivo,
          idUsuario: usuarioId,
          accion: 'ASIGNACION_TEMPORAL',
          detalles: {
            idEmpleado: empleadoId,
            idFormador: dto.idFormador,
            nombrePersonaTemporal: nombreTemporal,
            identificacionPersonaTemporal: identificacionTemporal,
            idActa: acta.id,
          },
        },
      });

      return {
        success: true,
        message: 'Activo asignado temporalmente',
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

  /**
   * Devolución de una diadema asignada. NO es un simple ASIGNADO -> DISPONIBLE: evalúa si la
   * unidad físicamente entregada es la misma que se asignó, si coincide su placa, si está
   * funcional, y decide en consecuencia si corresponde disponibilidad inmediata, replaqueteo,
   * o abrir una revisión (Solicitud BAJA/DESCUENTO/REVISION) sin tocar el estado del activo
   * hasta que se apruebe. La diadema originalmente asignada (idActivo) NUNCA se sustituye por
   * la físicamente recibida (idActivoRecibido) en la trazabilidad — ver comentario en el schema.
   */
  async devolver(asignacionId: number, dto: DevolucionDto, usuarioId: number, rolUsuario: RolNombre) {
    const asignacion = await this.prisma.asignacion.findUnique({
      where: { id: asignacionId },
      include: { activo: true },
    });
    if (!asignacion) throw new NotFoundException('Asignación no encontrada');
    if (asignacion.fechaDevolucion) {
      throw new BadRequestException('Esta asignación ya fue devuelta');
    }

    const activoOriginal = asignacion.activo;
    const identidad = await this.identificarUnidadRecibida(activoOriginal, dto);

    return this.prisma.$transaction(async (tx) => {
      const { clasificacion, solicitudesGeneradas } = await this.procesarDevolucion(
        tx,
        asignacion,
        activoOriginal,
        identidad,
        dto,
        usuarioId,
        rolUsuario,
      );

      const asignacionActualizada = await tx.asignacion.update({
        where: { id: asignacionId },
        data: {
          fechaDevolucion: new Date(),
          observacionesDevolucion: dto.observacionesDevolucion,
          estadoAsignacion: EstadoAsignacion.DEVUELTA,
          // "Novedad" = hubo alguna irregularidad en la devolución (no solo si la unidad
          // recibida es funcional): DIADEMA_DIFERENTE con unidad funcional sigue siendo novedad.
          estadoDevolucion: clasificacion === ClasificacionMovimiento.DEVOLUCION_OK ? 'SIN_NOVEDAD' : 'CON_NOVEDAD',
          clasificacionObservacion: clasificacion,
          idActivoRecibido: identidad.activoRecibido?.id,
          placaCoincide: identidad.placaCoincide,
          diademaFuncional: dto.funcional,
          diademaIdentificada: identidad.diademaIdentificada ?? undefined,
        },
      });

      const acta = await tx.acta.create({
        data: {
          idAsignacion: asignacionId,
          tipoMovimiento: TipoMovimiento.DEVOLUCION,
          generadoPorUsuario: usuarioId,
        },
      });

      await tx.historialActivo.create({
        data: {
          idActivo: asignacion.idActivo,
          idUsuario: usuarioId,
          accion: 'DEVOLUCION',
          detalles: {
            idActa: acta.id,
            clasificacion,
            placaCoincide: identidad.placaCoincide,
            idActivoRecibido: identidad.activoRecibido?.id ?? null,
            numeroActivoRecibido: identidad.activoRecibido?.numeroActivo ?? dto.numeroActivoRecibido ?? null,
            funcional: dto.funcional,
            idsSolicitudesGeneradas: solicitudesGeneradas.map((s) => s.id),
          },
        },
      });

      return {
        asignacion: asignacionActualizada,
        acta,
        clasificacion,
        solicitudesGeneradas: solicitudesGeneradas.map((s) => ({ id: s.id, tipoSolicitud: s.tipoSolicitud, idActivo: s.idActivo })),
      };
    });
  }

  /**
   * Determina qué unidad fue físicamente entregada y si coincide con la asignada. No muta
   * nada: solo lee. Ver DevolucionDto para el significado de cada campo de entrada.
   */
  private async identificarUnidadRecibida(activoOriginal: Activo, dto: DevolucionDto): Promise<IdentidadRecibida> {
    if (dto.sinPlaca === true) {
      // Sin placa: solo se considera "la misma unidad" si el técnico lo confirma explícitamente
      // (serial, inspección u otro medio) — la marca/modelo por sí solos NUNCA son suficientes.
      if (dto.mismaUnidadConfirmada === true) {
        return { activoRecibido: activoOriginal, placaCoincide: false, diademaIdentificada: true };
      }
      return { activoRecibido: null, placaCoincide: false, diademaIdentificada: false };
    }

    // Con placa: numeroActivoRecibido es obligatorio (lo exige el DTO vía @ValidateIf).
    const numeroPlaca = dto.numeroActivoRecibido!.trim();
    const activoRecibido = await this.prisma.activo.findUnique({ where: { numeroActivo: numeroPlaca } });
    if (!activoRecibido) {
      throw new BadRequestException(`No existe ningún activo registrado con la placa "${numeroPlaca}".`);
    }

    return { activoRecibido, placaCoincide: activoRecibido.id === activoOriginal.id, diademaIdentificada: null };
  }

  /**
   * Clasifica el resultado y ejecuta las consecuencias (estado del/de los activo(s) involucrados
   * + Solicitudes BAJA/DESCUENTO/REVISION cuando corresponde) dentro de la transacción del
   * llamador. Devuelve la clasificación y las Solicitudes creadas para dejarlas en la auditoría.
   */
  private async procesarDevolucion(
    tx: Prisma.TransactionClient,
    asignacion: { id: number; idEmpleado: number },
    activoOriginal: Activo,
    identidad: IdentidadRecibida,
    dto: DevolucionDto,
    usuarioId: number,
    rolUsuario: RolNombre,
  ) {
    const { activoRecibido, placaCoincide, diademaIdentificada } = identidad;
    const esLaMismaUnidad = placaCoincide || diademaIdentificada === true;

    // --- Caso normal: misma unidad, identificada (con o sin placa), funcional (punto 3) ---
    if (esLaMismaUnidad && dto.funcional) {
      if (!placaCoincide) {
        // Sin placa pero confirmada + funcional (punto 10): requiere replaqueteo inmediato.
        // La unidad NUNCA fue dada de baja, así que se renombra la misma fila (no aplica la
        // regla de "fila nueva", que es solo para revertir una baja ya consumada).
        if (!dto.nuevaPlaca?.trim()) {
          throw new BadRequestException(
            'Esta devolución requiere replaqueteo inmediato (misma unidad confirmada sin placa, funcional): falta "nuevaPlaca".',
          );
        }
        await this.aplicarReplaqueteoEnLaMismaFila(tx, activoOriginal, dto.nuevaPlaca.trim(), usuarioId);
      } else {
        const estadoDisponible = await tx.estado.findUniqueOrThrow({ where: { nombreEstado: EstadoActivo.DISPONIBLE } });
        await tx.activo.update({ where: { id: activoOriginal.id }, data: { idEstado: estadoDisponible.id } });
      }
      return { clasificacion: ClasificacionMovimiento.DEVOLUCION_OK, solicitudesGeneradas: [] };
    }

    // --- A partir de aquí: alguna irregularidad. El activo original NUNCA pasa a DISPONIBLE
    // directamente; queda EN_REVISION hasta que la(s) Solicitud(es) se aprueben (ver punto 20:
    // la lógica crítica vive en backend, y punto 21: todo en una sola transacción). ---
    const estadoEnRevision = await tx.estado.findUniqueOrThrow({ where: { nombreEstado: EstadoActivo.EN_REVISION } });
    await tx.activo.update({ where: { id: activoOriginal.id }, data: { idEstado: estadoEnRevision.id } });

    let clasificacion: ClasificacionMovimiento;
    if (esLaMismaUnidad) {
      // Misma unidad, pero dañada (puntos 4 y 11: con o sin placa, el resultado es igual).
      clasificacion = ClasificacionMovimiento.DANO_FISICO;
    } else if (diademaIdentificada === false) {
      // Sin placa y no se pudo confirmar que sea la misma unidad (puntos 11-13).
      clasificacion = ClasificacionMovimiento.SIN_PLACA_NO_IDENTIFICADA;
    } else {
      // Con placa, mismo modelo o no, pero de OTRA unidad (punto 5: EL caso más importante).
      clasificacion = ClasificacionMovimiento.DIADEMA_DIFERENTE;
    }

    const motivoBase = this.describirMotivo(clasificacion, activoOriginal, activoRecibido, dto);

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
    );
    const solicitudDescuento = await this.solicitudesService.crearParaTx(
      tx,
      {
        idActivo: activoOriginal.id,
        idUsuarioSolicita: usuarioId,
        tipoSolicitud: TipoSolicitud.DESCUENTO,
        motivo: `${motivoBase} Se genera descuento por incumplimiento en la devolución correcta.`,
        idAsignacionOrigen: asignacion.id,
      },
      rolUsuario,
    );
    const solicitudesGeneradas = [solicitudBaja, solicitudDescuento];

    await tx.historialActivo.create({
      data: {
        idActivo: activoOriginal.id,
        idUsuario: usuarioId,
        accion: 'DEVOLUCION_IRREGULAR_EN_REVISION',
        detalles: { clasificacion, idSolicitudBaja: solicitudBaja.id, idSolicitudDescuento: solicitudDescuento.id },
      },
    });

    // Diadema diferente entregada: queda registrada y EN_REVISION por su cuenta (nunca sustituye
    // a la original en la trazabilidad, punto 6), salvo que ya esté dada de baja (irreversible:
    // no se toca) o que tenga otra asignación abierta (anomalía que exige revisión manual, no
    // se sobreescribe silenciosamente).
    if (activoRecibido && !placaCoincide && diademaIdentificada !== true) {
      await this.registrarActivoRecibidoDiferente(tx, activoRecibido, asignacion.id, usuarioId, rolUsuario, solicitudesGeneradas);
    }

    return { clasificacion, solicitudesGeneradas };
  }

  private async registrarActivoRecibidoDiferente(
    tx: Prisma.TransactionClient,
    activoRecibido: Activo,
    idAsignacionOrigen: number,
    usuarioId: number,
    rolUsuario: RolNombre,
    solicitudesGeneradas: { id: number; tipoSolicitud: TipoSolicitud; idActivo: number }[],
  ) {
    const estadoActual = await tx.estado.findUnique({ where: { id: activoRecibido.idEstado } });
    if (estadoActual?.nombreEstado === EstadoActivo.DADO_DE_BAJA) {
      // Irreversible: se deja tal cual, solo se audita que apareció en esta devolución.
      await tx.historialActivo.create({
        data: {
          idActivo: activoRecibido.id,
          idUsuario: usuarioId,
          accion: 'RECIBIDA_EN_DEVOLUCION_AJENA',
          detalles: { idAsignacionOrigen, nota: 'Ya estaba DADO_DE_BAJA; no se modifica (irreversible).' },
        },
      });
      return;
    }

    const asignacionAbiertaAjena = await tx.asignacion.findFirst({
      where: { idActivo: activoRecibido.id, fechaDevolucion: null },
    });
    if (asignacionAbiertaAjena) {
      throw new BadRequestException(
        `La placa "${activoRecibido.numeroActivo}" entregada corresponde a un activo con una asignación abierta ` +
          `(asignación #${asignacionAbiertaAjena.id}). Esto es una anomalía que requiere revisión manual antes de continuar.`,
      );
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
        detalles: { idAsignacionOrigen, idSolicitudRevision: solicitudRevision.id },
      },
    });
  }

  /**
   * Replaqueteo de una unidad que NUNCA fue dada de baja (ej. devuelta sin placa, confirmada,
   * funcional): se renombra numeroActivo en la MISMA fila y pasa a DISPONIBLE. Distinto del
   * replaqueteo por reaparición (ver DiademasService.reaparicion()), que sí requiere fila nueva
   * porque parte de una unidad ya DADO_DE_BAJA (irreversible).
   */
  private async aplicarReplaqueteoEnLaMismaFila(
    tx: Prisma.TransactionClient,
    activo: Activo,
    nuevaPlaca: string,
    usuarioId: number,
  ) {
    const yaExiste = await tx.activo.findUnique({ where: { numeroActivo: nuevaPlaca } });
    if (yaExiste) {
      throw new BadRequestException(`La placa "${nuevaPlaca}" ya está en uso por otro activo.`);
    }

    const estadoDisponible = await tx.estado.findUniqueOrThrow({ where: { nombreEstado: EstadoActivo.DISPONIBLE } });
    const placaAnterior = activo.numeroActivo;
    await tx.activo.update({
      where: { id: activo.id },
      data: { numeroActivo: nuevaPlaca, idEstado: estadoDisponible.id },
    });

    await tx.historialActivo.create({
      data: {
        idActivo: activo.id,
        idUsuario: usuarioId,
        accion: 'REPLAQUETEO',
        detalles: { placaAnterior, placaNueva: nuevaPlaca, motivo: 'Devuelta sin placa, confirmada y funcional' },
      },
    });
  }

  private describirMotivo(
    clasificacion: ClasificacionMovimiento,
    activoOriginal: Activo,
    activoRecibido: Activo | null,
    dto: DevolucionDto,
  ): string {
    switch (clasificacion) {
      case ClasificacionMovimiento.DIADEMA_DIFERENTE:
        return (
          `El empleado devolvió la unidad "${activoRecibido?.numeroActivo}" en vez de la asignada ` +
          `"${activoOriginal.numeroActivo}".`
        );
      case ClasificacionMovimiento.SIN_PLACA_NO_IDENTIFICADA:
        return `Se devolvió sin placa y no fue posible confirmar que sea la unidad "${activoOriginal.numeroActivo}" originalmente asignada.`;
      case ClasificacionMovimiento.DANO_FISICO:
      default:
        return `La unidad "${activoOriginal.numeroActivo}" fue devuelta en mal estado (no funcional).${
          dto.observacionesDevolucion ? ` Observación: ${dto.observacionesDevolucion}` : ''
        }`;
    }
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

  async findPendientesAprobacion() {
    return this.prisma.asignacion.findMany({
      where: {
        estadoAsignacion: EstadoAsignacion.PENDIENTE_APROBACION,
      },
      include: {
        empleado: { include: { area: true } },
        activo: { include: { estado: true, tipoActivo: true } },
        formador: true,
      },
      orderBy: { fechaDeteccionContratacion: 'asc' },
    });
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
            tipoActivo: 'DIADEMA',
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
              tipoActivo: 'DIADEMA',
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
      const storagePath = process.env.ACTAS_STORAGE_PATH || './storage';
      const rutaAbsoluta = path.resolve(storagePath, rutaRelativa);
      const buffer = await fs.readFile(rutaAbsoluta);
      const ext = rutaRelativa.endsWith('.png') ? 'png' : 'jpeg';
      return `data:image/${ext};base64,${buffer.toString('base64')}`;
    } catch {
      return undefined;
    }
  }
}
