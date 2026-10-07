import { Injectable, Logger } from '@nestjs/common';
import { ClasificacionMovimiento, EstadoLaboral, EstadoSolicitud, TipoSolicitud } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { ClasificarObservacionService } from './clasificar-observacion.service';

export interface CasoParaRevision {
  empleado: { id: number; identificacion: string; nombre: string };
  activo: { id: number; numeroActivo: string };
  clasificacion: ClasificacionMovimiento;
  fechaAsignacion: Date;
  fechaDevolucion: Date | null;
  observacionesDevolucion: string | null;
}

export interface ResumenAnalisisDescuentos {
  empleadosRetiradosConDiademas: number;
  asignacionesAnalizadas: number;
  clasificaciones: Record<string, number>;
  casosParaRevision: CasoParaRevision[];
}

// Clasificaciones que ameritan que un humano decida si se registra un descuento formal
// (Solicitud tipo DESCUENTO). Este servicio NUNCA crea la Solicitud automáticamente: solo
// deja la Asignacion clasificada y arma la lista para que el Administrador de Activos TI
// decida, respetando el flujo de aprobación ya existente.
const CLASIFICACIONES_A_REVISAR = new Set<ClasificacionMovimiento>([
  ClasificacionMovimiento.SIN_DEVOLUCION,
  ClasificacionMovimiento.DANO_FISICO,
  ClasificacionMovimiento.PERDIDA,
  ClasificacionMovimiento.DIADEMA_DIFERENTE,
  ClasificacionMovimiento.SIN_PLACA_NO_IDENTIFICADA,
  ClasificacionMovimiento.DEFECTO,
]);

@Injectable()
export class RevisarDescuentosService {
  private readonly logger = new Logger(RevisarDescuentosService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly clasificarObservacion: ClasificarObservacionService,
  ) {}

  /**
   * Cruza empleados retirados con sus diademas: clasifica cada asignación relevante
   * (abierta, o devuelta con novedad/ambigua) y arma la lista de casos que un admin debería
   * revisar antes de registrar un descuento. Antes de proponer un caso, verifica si ya existe
   * una Solicitud de tipo DESCUENTO para ese activo (aprobada = ya realizado; pendiente = ya en
   * cola) para no duplicar trabajo ni generar un "falso descuento".
   */
  async analizarCasosDescuento(): Promise<ResumenAnalisisDescuentos> {
    const empleados = await this.prisma.empleado.findMany({
      where: { estadoLaboral: EstadoLaboral.INACTIVO, asignaciones: { some: {} } },
      select: { id: true, identificacion: true, nombre: true },
    });

    const clasificaciones: Record<string, number> = {};
    const casosParaRevision: CasoParaRevision[] = [];
    let asignacionesAnalizadas = 0;

    for (const empleado of empleados) {
      const asignaciones = await this.prisma.asignacion.findMany({
        where: {
          idEmpleado: empleado.id,
          OR: [{ fechaDevolucion: null }, { estadoDevolucion: { not: 'SIN_NOVEDAD' } }],
        },
        include: { activo: { select: { id: true, numeroActivo: true } } },
        orderBy: { fechaAsignacion: 'desc' },
      });

      for (const asign of asignaciones) {
        asignacionesAnalizadas++;

        const solicitudExistente = await this.prisma.solicitud.findFirst({
          where: { idActivo: asign.idActivo, tipoSolicitud: TipoSolicitud.DESCUENTO },
          orderBy: { fechaSolicitud: 'desc' },
        });

        let clasificacion: ClasificacionMovimiento;
        if (solicitudExistente?.estadoSolicitud === EstadoSolicitud.APROBADA) {
          clasificacion = ClasificacionMovimiento.DESCUENTO_YA_REALIZADO;
        } else if (!asign.fechaDevolucion) {
          clasificacion = ClasificacionMovimiento.SIN_DEVOLUCION;
        } else {
          // Protección: nunca sobrescribir una clasificación explícita fijada por el ciclo de vida
          // (DIADEMA_DIFERENTE, SIN_PLACA_NO_IDENTIFICADA, DEVOLUCION_OK, EN_GARANTIA, etc.). Esas
          // clasificaciones vienen de AsignacionesService.devolver() y ya tienen el efecto de
          // negocio correcto: no se derivan de texto libre.
          if (asign.clasificacionObservacion) {
            clasificacion = asign.clasificacionObservacion;
          } else {
            const huboNovedad = asign.estadoDevolucion === null ? null : asign.estadoDevolucion === 'CON_NOVEDAD';
            clasificacion = this.clasificarObservacion.clasificarTexto(asign.observacionesDevolucion, huboNovedad);
          }
        }

        if (asign.clasificacionObservacion !== clasificacion) {
          await this.prisma.asignacion.update({ where: { id: asign.id }, data: { clasificacionObservacion: clasificacion } });
        }

        clasificaciones[clasificacion] = (clasificaciones[clasificacion] ?? 0) + 1;

        if (CLASIFICACIONES_A_REVISAR.has(clasificacion) && !solicitudExistente) {
          casosParaRevision.push({
            empleado: { id: empleado.id, identificacion: empleado.identificacion, nombre: empleado.nombre },
            activo: { id: asign.activo.id, numeroActivo: asign.activo.numeroActivo },
            clasificacion,
            fechaAsignacion: asign.fechaAsignacion,
            fechaDevolucion: asign.fechaDevolucion,
            observacionesDevolucion: asign.observacionesDevolucion,
          });
        }
      }
    }

    this.logger.log(
      `Análisis de descuentos: ${empleados.length} empleados retirados con diademas, ${asignacionesAnalizadas} asignaciones analizadas, ${casosParaRevision.length} casos para revisión.`,
    );

    return {
      empleadosRetiradosConDiademas: empleados.length,
      asignacionesAnalizadas,
      clasificaciones,
      casosParaRevision,
    };
  }
}
