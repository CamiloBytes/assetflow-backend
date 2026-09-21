import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import * as fs from 'fs/promises';
import * as path from 'path';
import { EstadoActivo, EstadoAsignacion, EstadoLaboral, TipoAsignacion, TipoMovimiento } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { EmpleadosService } from '../empleados/empleados.service';
import { ActasGeneradorService } from '../actas-generador/services/actas-generador.service';
import { CreateAsignacionDto } from './dto/create-asignacion.dto';
import { DevolucionDto } from './dto/devolucion.dto';

@Injectable()
export class AsignacionesService {
  private readonly logger = new Logger(AsignacionesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly empleadosService: EmpleadosService,
    private readonly actasGeneradorService: ActasGeneradorService,
  ) {}

  async asignar(dto: CreateAsignacionDto, usuarioId: number) {
    const tipoAsignacion = dto.tipoAsignacion ?? TipoAsignacion.PERMANENTE;

    // Validar que el activo exista y esté disponible
    const activo = await this.prisma.activo.findUnique({
      where: { id: dto.idActivo },
      include: { estado: true },
    });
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
    activo: { id: number; estado: { nombreEstado: EstadoActivo } },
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
    activo: { id: number; estado: { nombreEstado: EstadoActivo } },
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

    // Verificar que no exista ya una asignación activa para esta persona temporal
    const existente = await this.prisma.asignacion.findFirst({
      where: {
        idEmpleado: empleadoId,
        fechaDevolucion: null,
        tipoAsignacion: TipoAsignacion.TEMPORAL,
      },
    });
    if (existente) {
      throw new BadRequestException('Esta persona ya tiene una asignación temporal activa');
    }

    return this.prisma.$transaction(async (tx) => {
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

  async devolver(asignacionId: number, dto: DevolucionDto, usuarioId: number) {
    const asignacion = await this.prisma.asignacion.findUnique({
      where: { id: asignacionId },
      include: { activo: true },
    });
    if (!asignacion) throw new NotFoundException('Asignación no encontrada');
    if (asignacion.fechaDevolucion) {
      throw new BadRequestException('Esta asignación ya fue devuelta');
    }

    const estadoDisponible = await this.prisma.estado.findUniqueOrThrow({
      where: { nombreEstado: EstadoActivo.DISPONIBLE },
    });

    return this.prisma.$transaction(async (tx) => {
      const asignacionActualizada = await tx.asignacion.update({
        where: { id: asignacionId },
        data: {
          fechaDevolucion: new Date(),
          observacionesDevolucion: dto.observacionesDevolucion,
          estadoAsignacion: EstadoAsignacion.DEVUELTA,
        },
      });

      await tx.activo.update({
        where: { id: asignacion.idActivo },
        data: { idEstado: estadoDisponible.id },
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
          detalles: { idActa: acta.id },
        },
      });

      return { asignacion: asignacionActualizada, acta };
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
              empleadoEntrega: {
                nombre: (await this.prisma.usuarioSistema.findUnique({ where: { id: usuarioId } }))?.nombre || 'Sistema',
                documento: 'Sistema',
              },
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
