import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { createHash } from 'crypto';
import { EstadoActivo, EstadoAsignacion, EstadoLaboral, Prisma, TipoAsignacion, TipoMovimiento } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { CATEGORIA_DIADEMA_ID } from '../../common/constants/categorias-activo.constant';
import { ActaCargaTemporalService } from '../actas-generador/services/acta-carga-temporal.service';
import { FirmaService } from '../actas-generador/services/firma.service';
import { StorageService } from '../actas-generador/services/storage.service';
import { construirNombreFirma } from '../actas-generador/services/nombre-archivo.util';
import { ConfirmarCargaMasivaDto, DatosGeneralesCargaDto, ListarCargasDto } from './dto/carga-masiva.dto';
import { FilaExcel, leerFilasCargaMasiva, normalizarDocumento } from './carga-masiva-excel.util';

export interface FilaEvaluada extends FilaExcel {
  idActivo?: number;
  estado: 'VALIDO' | 'ERROR';
  errores: string[];
}

type FilaEntrada = Pick<FilaExcel, 'fila' | 'documento' | 'nombre' | 'placa'>;

@Injectable()
export class CargaMasivaTemporalesService {
  private readonly logger = new Logger(CargaMasivaTemporalesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly actaCargaTemporalService: ActaCargaTemporalService,
    private readonly firmaService: FirmaService,
    private readonly storageService: StorageService,
  ) {}

  // ---------------------------------------------------------------------------------------------
  // Paso 3 — Validación (no escribe nada)
  // ---------------------------------------------------------------------------------------------

  async validar(buffer: Buffer, datos: DatosGeneralesCargaDto, nombreArchivo?: string) {
    const area = await this.obtenerCampana(this.prisma, datos.idArea);
    const filasExcel = leerFilasCargaMasiva(buffer);
    const filas = await this.evaluarFilas(this.prisma, filasExcel);
    const conErrores = filas.filter((f) => f.estado === 'ERROR').length;

    return {
      campana: { id: area.id, nombre: area.nombre },
      formador: { cedula: datos.cedulaFormador, nombre: datos.nombreFormador },
      nombreArchivo: nombreArchivo ?? null,
      resumen: { totalRegistros: filas.length, registrosValidos: filas.length - conErrores, registrosConErrores: conErrores },
      puedeConfirmar: conErrores === 0,
      filas,
    };
  }

  /**
   * Evalúa TODAS las filas con un número fijo de consultas (una por activos, una por empleados),
   * sin importar cuántas filas haya. Se usa tanto en la previsualización como, dentro de la
   * transacción, para revalidar antes de escribir (no se confía en lo que mandó el cliente).
   */
  async evaluarFilas(db: Prisma.TransactionClient, entrada: FilaEntrada[]): Promise<FilaEvaluada[]> {
    const filas: FilaEvaluada[] = entrada.map((f) => ({
      fila: f.fila,
      documento: normalizarDocumento(f.documento),
      nombre: f.nombre.trim(),
      placa: f.placa.trim(),
      estado: 'VALIDO',
      errores: [],
    }));

    const filasPorPlaca = agrupar(filas, (f) => f.placa);
    const filasPorDocumento = agrupar(filas, (f) => f.documento);

    const placas = [...filasPorPlaca.keys()].filter(Boolean);
    const documentos = [...filasPorDocumento.keys()].filter(Boolean);

    const [activos, empleados] = await Promise.all([
      placas.length
        ? db.activo.findMany({
            where: { numeroActivo: { in: placas } },
            select: {
              id: true,
              numeroActivo: true,
              idCategoriaActivo: true,
              estado: { select: { nombreEstado: true } },
              asignaciones: { where: { fechaDevolucion: null }, select: { id: true }, take: 1 },
            },
          })
        : [],
      documentos.length
        ? db.empleado.findMany({
            where: { identificacion: { in: documentos } },
            select: {
              identificacion: true,
              estadoLaboral: true,
              esTemporal: true,
              asignaciones: { where: { fechaDevolucion: null, activo: { idCategoriaActivo: CATEGORIA_DIADEMA_ID } }, select: { id: true }, take: 1 },
            },
          })
        : [],
    ]);
    const activoPorPlaca = new Map(activos.map((a) => [a.numeroActivo, a]));
    const empleadoPorDocumento = new Map(empleados.map((e) => [e.identificacion, e]));

    for (const f of filas) {
      // Persona
      if (!f.documento) f.errores.push('Documento vacío');
      if (!f.nombre) f.errores.push('Nombre vacío');
      if (f.documento) {
        const repetidas = filasPorDocumento.get(f.documento)!;
        if (repetidas.length > 1) {
          f.errores.push(`Documento repetido en el archivo (filas ${repetidas.map((r) => r.fila).join(', ')}): una persona solo puede recibir una diadema`);
        }
        const empleado = empleadoPorDocumento.get(f.documento);
        if (empleado) {
          if (empleado.estadoLaboral === EstadoLaboral.INACTIVO && !empleado.esTemporal) {
            f.errores.push('La persona está inactiva (retirada) en el sistema');
          }
          if (empleado.asignaciones.length > 0) f.errores.push('La persona ya tiene una diadema asignada');
        }
      }

      // Activo
      if (!f.placa) {
        f.errores.push('Placa vacía');
      } else {
        const repetidas = filasPorPlaca.get(f.placa)!;
        if (repetidas.length > 1) f.errores.push(`Placa repetida en el archivo (filas ${repetidas.map((r) => r.fila).join(', ')})`);

        const activo = activoPorPlaca.get(f.placa);
        if (!activo) {
          f.errores.push('Placa no existe');
        } else if (activo.idCategoriaActivo !== CATEGORIA_DIADEMA_ID) {
          f.errores.push('La placa no corresponde a una diadema');
        } else if (activo.asignaciones.length > 0 || activo.estado.nombreEstado === EstadoActivo.ASIGNADO) {
          f.errores.push('Placa ya está asignada');
        } else if (activo.estado.nombreEstado !== EstadoActivo.DISPONIBLE) {
          f.errores.push(`Placa no disponible (estado: ${activo.estado.nombreEstado})`);
        } else {
          f.idActivo = activo.id;
        }
      }

      f.estado = f.errores.length ? 'ERROR' : 'VALIDO';
    }
    return filas;
  }

  // ---------------------------------------------------------------------------------------------
  // Pasos 5-7 — Confirmación: UNA transacción, UNA carga, UNA firma, UN acta agrupada
  // ---------------------------------------------------------------------------------------------

  async confirmar(dto: ConfirmarCargaMasivaDto, usuarioId: number) {
    const area = await this.obtenerCampana(this.prisma, dto.idArea);
    const firma = this.firmaService.decodificar(dto.firmaFormador, 'firmaFormador');

    const entrada: FilaEntrada[] = dto.filas.map((f, i) => ({ fila: i + 1, documento: f.documento, nombre: f.nombre, placa: f.placa }));
    const hashArchivo = this.calcularHash(dto.idArea, dto.cedulaFormador, entrada);

    // Doble clic / reintento: el mismo contenido para la misma campaña no se registra dos veces.
    const previa = await this.prisma.cargaTemporal.findUnique({ where: { hashArchivo_idArea: { hashArchivo, idArea: dto.idArea } } });
    if (previa) throw this.errorCargaDuplicada(previa.codigo);

    const estadoAsignado = await this.prisma.estado.findFirstOrThrow({ where: { nombreEstado: EstadoActivo.ASIGNADO } });
    const estadoDisponible = await this.prisma.estado.findFirstOrThrow({ where: { nombreEstado: EstadoActivo.DISPONIBLE } });

    const fecha = new Date();
    let rutaFirma: string | null = null;

    try {
      const resultado = await this.prisma.$transaction(
        async (tx) => {
          // 1) Serializa la generación del consecutivo TMP-AAAA-NNNN (otra carga simultánea espera).
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('cargas_temporales'))`;

          // 2) Bloquea las filas de las diademas involucradas hasta el commit: nadie más puede
          //    asignarlas mientras se revalida y se escribe. ORDER BY id evita deadlocks entre cargas.
          const placas = [...new Set(entrada.map((e) => e.placa.trim()))];
          await tx.$queryRaw`SELECT id FROM activos WHERE numero_activo = ANY(${placas}::text[]) ORDER BY id FOR UPDATE`;

          // 3) Revalida con los datos reales y ya bloqueados; todo o nada.
          const filas = await this.evaluarFilas(tx, entrada);
          const invalidas = filas.filter((f) => f.estado === 'ERROR');
          if (invalidas.length) {
            throw new BadRequestException({
              statusCode: 400,
              message: `La carga ya no es válida: ${invalidas.length} registro(s) con errores. Vuelve a validar el archivo.`,
              errores: invalidas.map((f) => ({ fila: f.fila, documento: f.documento, placa: f.placa, errores: f.errores })),
            });
          }

          // 4) Consecutivo TMP-AAAA-NNNN
          const anio = fecha.getFullYear();
          const maximo = await tx.cargaTemporal.aggregate({ where: { anio }, _max: { secuencia: true } });
          const secuencia = (maximo._max.secuencia ?? 0) + 1;
          const codigo = `TMP-${anio}-${String(secuencia).padStart(4, '0')}`;

          // 5) Firma única del formador: archivo en disco (BD guarda solo la ruta relativa).
          rutaFirma = await this.storageService.guardarFirma(
            firma.buffer,
            'RECIBE',
            fecha,
            construirNombreFirma({ quien: 'RECIBE', consecutivo: codigo, fecha, version: 1, extension: firma.extension }),
          );

          const carga = await tx.cargaTemporal.create({
            data: {
              codigo,
              anio,
              secuencia,
              idArea: area.id,
              cedulaFormador: dto.cedulaFormador,
              nombreFormador: dto.nombreFormador,
              idUsuario: usuarioId,
              totalRegistros: filas.length,
              totalAsignaciones: filas.length,
              totalRechazados: 0,
              hashArchivo,
              nombreArchivo: dto.nombreArchivo,
              rutaFirmaFormador: rutaFirma,
            },
          });

          // 6) Personas: las que no existen se crean como empleados temporales (misma regla que
          //    EmpleadosService.crearEmpleadoTemporal), en bloque y dentro de la transacción.
          const documentos = filas.map((f) => f.documento);
          const existentes = await tx.empleado.findMany({ where: { identificacion: { in: documentos } }, select: { identificacion: true } });
          const yaExisten = new Set(existentes.map((e) => e.identificacion));
          const nuevos = filas.filter((f) => !yaExisten.has(f.documento));
          if (nuevos.length) {
            await tx.empleado.createMany({
              data: nuevos.map((f) => ({
                identificacion: f.documento,
                nombre: f.nombre,
                estadoLaboral: EstadoLaboral.INACTIVO,
                esTemporal: true,
                idArea: area.id,
              })),
              skipDuplicates: true,
            });
          }
          const empleados = await tx.empleado.findMany({ where: { identificacion: { in: documentos } }, select: { id: true, identificacion: true } });
          const idEmpleadoPorDocumento = new Map(empleados.map((e) => [e.identificacion, e.id]));

          // 7) Asignaciones (una sola inserción) + estado de las diademas (un solo UPDATE).
          await tx.asignacion.createMany({
            data: filas.map((f) => ({
              idActivo: f.idActivo!,
              idEmpleado: idEmpleadoPorDocumento.get(f.documento)!,
              fechaAsignacion: fecha,
              observacionesEntrega: `Carga masiva ${codigo}`,
              tipoAsignacion: TipoAsignacion.TEMPORAL,
              estadoAsignacion: EstadoAsignacion.ASIGNADO,
              nombrePersonaTemporal: f.nombre,
              identificacionPersonaTemporal: f.documento,
              idCargaTemporal: carga.id,
            })),
          });
          const asignaciones = await tx.asignacion.findMany({
            where: { idCargaTemporal: carga.id },
            select: { id: true, idActivo: true, idEmpleado: true, nombrePersonaTemporal: true, identificacionPersonaTemporal: true },
          });
          if (asignaciones.length !== filas.length) {
            throw new ConflictException('No se crearon todas las asignaciones; se revirtió la carga.');
          }

          const actualizados = await tx.activo.updateMany({
            where: { id: { in: filas.map((f) => f.idActivo!) }, idEstado: estadoDisponible.id },
            data: { idEstado: estadoAsignado.id },
          });
          if (actualizados.count !== filas.length) {
            throw new ConflictException('Alguna diadema dejó de estar disponible durante la carga; se revirtió todo.');
          }

          // 8) Trazabilidad: Acta interna (igual que la asignación individual) e historial por activo.
          await tx.acta.createMany({
            data: asignaciones.map((a) => ({ idAsignacion: a.id, tipoMovimiento: TipoMovimiento.ASIGNACION, generadoPorUsuario: usuarioId })),
          });
          await tx.historialActivo.createMany({
            data: asignaciones.map((a) => ({
              idActivo: a.idActivo,
              idUsuario: usuarioId,
              accion: 'ASIGNACION_TEMPORAL',
              detalles: {
                origen: 'CARGA_MASIVA',
                idAsignacion: a.id,
                idEmpleado: a.idEmpleado,
                idCargaTemporal: carga.id,
                codigoCarga: codigo,
                idCampana: area.id,
                campana: area.nombre,
                cedulaFormador: dto.cedulaFormador,
                nombreFormador: dto.nombreFormador,
                nombrePersonaTemporal: a.nombrePersonaTemporal,
                identificacionPersonaTemporal: a.identificacionPersonaTemporal,
              },
            })),
          });

          return carga;
        },
        { timeout: 60_000, maxWait: 10_000 },
      );

      // Fuera de la transacción: el PDF puede fallar y regenerarse sin deshacer la carga.
      const acta = await this.actaCargaTemporalService.iniciarGeneracion(resultado.id, usuarioId);

      return {
        success: true,
        message: 'Carga completada correctamente',
        carga: {
          id: resultado.id,
          codigo: resultado.codigo,
          fecha: resultado.createdAt,
          campana: { id: area.id, nombre: area.nombre },
          formador: { cedula: resultado.cedulaFormador, nombre: resultado.nombreFormador },
          totalRegistros: resultado.totalRegistros,
          asignacionesCreadas: resultado.totalAsignaciones,
          diademasProcesadas: resultado.totalAsignaciones,
          registrosRechazados: resultado.totalRechazados,
          firmaRegistrada: true,
        },
        acta: {
          id: acta.id,
          estado: acta.estado,
          urlEstado: `/api/v1/actas-generador/${acta.id}/estado`,
          urlDescarga: null as string | null, // disponible cuando el estado sea LISTA
        },
      };
    } catch (err) {
      // Rollback completo: tampoco debe quedar la firma huérfana en disco.
      if (rutaFirma) await this.storageService.eliminar(rutaFirma);
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        const existente = await this.prisma.cargaTemporal.findUnique({ where: { hashArchivo_idArea: { hashArchivo, idArea: dto.idArea } } });
        if (existente) throw this.errorCargaDuplicada(existente.codigo);
        throw new ConflictException('Otra carga se registró al mismo tiempo; vuelve a validar e intenta de nuevo.');
      }
      if (!(err instanceof BadRequestException) && !(err instanceof ConflictException)) {
        this.logger.error(`Carga masiva revertida: ${(err as Error).message}`, (err as Error).stack);
      }
      throw err;
    }
  }

  async regenerarActa(idCarga: number, usuarioId: number) {
    const acta = await this.actaCargaTemporalService.iniciarGeneracion(idCarga, usuarioId);
    return { success: true, acta: { id: acta.id, estado: acta.estado, urlEstado: `/api/v1/actas-generador/${acta.id}/estado` } };
  }

  // ---------------------------------------------------------------------------------------------
  // Consulta agrupada por campaña / formador
  // ---------------------------------------------------------------------------------------------

  async listar(dto: ListarCargasDto) {
    const page = dto.page ?? 1;
    const limit = Math.min(dto.limit ?? 20, 100);
    const where: Prisma.CargaTemporalWhereInput = {
      ...(dto.idArea ? { idArea: dto.idArea } : {}),
      ...(dto.q
        ? {
            OR: [
              { codigo: { contains: dto.q, mode: 'insensitive' } },
              { nombreFormador: { contains: dto.q, mode: 'insensitive' } },
              { cedulaFormador: { contains: dto.q } },
            ],
          }
        : {}),
    };
    const [total, cargas] = await Promise.all([
      this.prisma.cargaTemporal.count({ where }),
      this.prisma.cargaTemporal.findMany({
        where,
        orderBy: { id: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
        include: { area: true, usuario: { select: { id: true, nombre: true, email: true } }, actaDocumento: true },
      }),
    ]);
    return { items: cargas.map((c) => this.mapearCarga(c)), pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } };
  }

  async obtener(id: number) {
    const carga = await this.prisma.cargaTemporal.findUnique({
      where: { id },
      include: {
        area: true,
        usuario: { select: { id: true, nombre: true, email: true } },
        actaDocumento: true,
        asignaciones: {
          orderBy: { id: 'asc' },
          select: {
            id: true,
            nombrePersonaTemporal: true,
            identificacionPersonaTemporal: true,
            tipoAsignacion: true,
            estadoAsignacion: true,
            fechaAsignacion: true,
            fechaDevolucion: true,
            activo: { select: { id: true, numeroActivo: true } },
          },
        },
      },
    });
    if (!carga) throw new NotFoundException(`No existe la carga temporal id=${id}.`);
    return {
      ...this.mapearCarga(carga),
      asignaciones: carga.asignaciones.map((a) => ({
        id: a.id,
        persona: a.nombrePersonaTemporal,
        documento: a.identificacionPersonaTemporal,
        idActivo: a.activo.id,
        diadema: a.activo.numeroActivo,
        tipoAsignacion: a.tipoAsignacion,
        estadoAsignacion: a.estadoAsignacion,
        fechaAsignacion: a.fechaAsignacion,
        fechaDevolucion: a.fechaDevolucion,
      })),
    };
  }

  // ---------------------------------------------------------------------------------------------

  private mapearCarga(
    c: Prisma.CargaTemporalGetPayload<{ include: { area: true; usuario: { select: { id: true; nombre: true; email: true } }; actaDocumento: true } }>,
  ) {
    return {
      id: c.id,
      codigo: c.codigo,
      fecha: c.createdAt,
      campana: { id: c.area.id, nombre: c.area.nombre },
      formador: { cedula: c.cedulaFormador, nombre: c.nombreFormador },
      usuario: { id: c.usuario.id, nombre: c.usuario.nombre ?? c.usuario.email },
      totalRegistros: c.totalRegistros,
      totalAsignaciones: c.totalAsignaciones,
      totalRechazados: c.totalRechazados,
      nombreArchivo: c.nombreArchivo,
      firmaRegistrada: Boolean(c.rutaFirmaFormador),
      acta: c.actaDocumento
        ? {
            id: c.actaDocumento.id,
            estado: c.actaDocumento.estado,
            version: c.actaDocumento.version,
            mensajeError: c.actaDocumento.mensajeError,
            urlDescarga: c.actaDocumento.estado === 'LISTA' ? `/api/v1/actas-generador/${c.actaDocumento.id}/archivo` : null,
          }
        : null,
    };
  }

  private async obtenerCampana(db: Prisma.TransactionClient, idArea: number) {
    const area = await db.area.findUnique({ where: { id: idArea } });
    if (!area) throw new BadRequestException('Campaña no encontrada');
    return area;
  }

  private calcularHash(idArea: number, cedula: string, filas: FilaEntrada[]): string {
    const contenido = filas
      .map((f) => `${normalizarDocumento(f.documento)}:${f.placa.trim()}`)
      .sort()
      .join('|');
    return createHash('sha256').update(`${idArea}#${cedula}#${contenido}`).digest('hex');
  }

  private errorCargaDuplicada(codigo: string) {
    return new ConflictException(`Esta carga ya fue registrada como ${codigo}; no se creó nada nuevo.`);
  }
}

function agrupar<T>(items: T[], clave: (i: T) => string): Map<string, T[]> {
  const mapa = new Map<string, T[]>();
  for (const i of items) {
    const k = clave(i);
    const lista = mapa.get(k);
    if (lista) lista.push(i);
    else mapa.set(k, [i]);
  }
  return mapa;
}
