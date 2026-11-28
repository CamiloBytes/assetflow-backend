import { metaPaginaEnIngles, paginarConsulta } from '../../common/pagination/paginacion.util';
import { InventarioAccesoService } from '../permisos/inventario-acceso.service';
import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { createHash } from 'crypto';
import { EstadoActivo, EstadoAsignacion, EstadoLaboral, Prisma, TipoActivoActa, TipoAsignacion, TipoMovimiento, TipoOperacionActa } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { CATEGORIA_DIADEMA_ID } from '../../common/constants/categorias-activo.constant';
import { ActasGeneradorService } from '../actas-generador/services/actas-generador.service';
import { ReservasActivoService } from '../reservas-activo/reservas-activo.service';
import { FirmaService } from '../actas-generador/services/firma.service';
import { ConfirmarCargaMasivaDto, DatosGeneralesCargaDto, ListarCargasDto } from './dto/carga-masiva.dto';
import { FilaExcel, leerFilasCargaMasiva, normalizarDocumento } from './carga-masiva-excel.util';
import { saneaMensajeErrorInterno } from '../../common/utils/sanea-mensaje-error.util';

export interface FilaEvaluada extends FilaExcel {
  idActivo?: number;
  estado: 'VALIDO' | 'ERROR';
  errores: string[];
}

type FilaEntrada = Pick<FilaExcel, 'fila' | 'documento' | 'nombre' | 'placa' | 'firma'>;

const FORMATO_FIRMA = /^data:image\/(png|jpe?g);base64,[A-Za-z0-9+/]+=*$/;

@Injectable()
export class CargaMasivaTemporalesService {
  private readonly logger = new Logger(CargaMasivaTemporalesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly actasGeneradorService: ActasGeneradorService,
    private readonly firmaService: FirmaService,
    private readonly reservas: ReservasActivoService,
    private readonly acceso?: InventarioAccesoService,
  ) {}

  // ---------------------------------------------------------------------------------------------
  // Paso 3 — Validación (no escribe nada)
  // ---------------------------------------------------------------------------------------------

  async validar(buffer: Buffer, datos: DatosGeneralesCargaDto, nombreArchivo?: string, usuarioId?: number) {
    const area = await this.obtenerCampana(this.prisma, datos.idArea);
    const filasExcel = leerFilasCargaMasiva(buffer);
    const scope = this.acceso && usuarioId ? await this.acceso.filtro(await this.acceso.usuario(usuarioId), true) : undefined;
    const filas = await this.evaluarFilas(this.prisma, filasExcel, scope);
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
  async evaluarFilas(db: Prisma.TransactionClient, entrada: FilaEntrada[], scope?: Prisma.ActivoWhereInput): Promise<FilaEvaluada[]> {
    const filas: FilaEvaluada[] = entrada.map((f) => ({
      fila: f.fila,
      documento: normalizarDocumento(f.documento),
      nombre: f.nombre.trim(),
      placa: f.placa.trim(),
      ...(f.firma ? { firma: f.firma } : {}),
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
            where: { numeroActivo: { in: placas }, ...(scope ? { AND: [scope] } : {}) },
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
      if (f.firma && !FORMATO_FIRMA.test(f.firma)) f.errores.push('Firma del asesor inválida (debe ser imagen PNG/JPEG en base64)');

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
  // Pasos 5-7 — Confirmación: UNA transacción y UNA carga; luego un acta IT-F-44 por asesor
  // ---------------------------------------------------------------------------------------------

  async confirmar(dto: ConfirmarCargaMasivaDto, usuarioId: number) {
    const area = await this.obtenerCampana(this.prisma, dto.idArea);
    // Todas las firmas se validan (formato real, tamaño) ANTES de tocar la BD.
    this.firmaService.decodificar(dto.firmaEntrega, 'firmaEntrega');
    dto.filas.forEach((f, i) => this.firmaService.decodificar(f.firma, `firma del asesor (fila ${i + 1})`));

    const entrada: FilaEntrada[] = dto.filas.map((f, i) => ({ fila: i + 1, documento: f.documento, nombre: f.nombre, placa: f.placa }));
    const hashArchivo = this.calcularHash(dto.idArea, dto.cedulaFormador, entrada);

    // Doble clic / reintento: el mismo contenido para la misma campaña no se registra dos veces.
    const previa = await this.prisma.cargaTemporal.findUnique({ where: { hashArchivo_idArea: { hashArchivo, idArea: dto.idArea } } });
    if (previa) throw this.errorCargaDuplicada(previa.codigo);

    const estadoAsignado = await this.prisma.estado.findFirstOrThrow({ where: { nombreEstado: EstadoActivo.ASIGNADO } });
    const estadoDisponible = await this.prisma.estado.findFirstOrThrow({ where: { nombreEstado: EstadoActivo.DISPONIBLE } });

    const fecha = new Date();

    try {
      const { carga: resultado, asignaciones: asignacionesCreadas } = await this.prisma.$transaction(
        async (tx) => {
          // 1) Serializa la generación del consecutivo TMP-AAAA-NNNN (otra carga simultánea espera).
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('cargas_temporales'))`;

          // 2) Bloquea las filas de las diademas involucradas hasta el commit: nadie más puede
          //    asignarlas mientras se revalida y se escribe. ORDER BY id evita deadlocks entre cargas.
          const placas = [...new Set(entrada.map((e) => e.placa.trim()))];
          await tx.$queryRaw`SELECT id FROM activos WHERE numero_activo = ANY(${placas}::text[]) ORDER BY id FOR UPDATE`;

          // 3) Revalida con los datos reales y ya bloqueados; todo o nada.
          const scope = this.acceso ? await this.acceso.filtro(await this.acceso.usuario(usuarioId, tx), true) : undefined;
          const filas = await this.evaluarFilas(tx, entrada, scope);
          const invalidas = filas.filter((f) => f.estado === 'ERROR');
          if (invalidas.length) {
            throw new BadRequestException({
              statusCode: 400,
              message: `La carga ya no es válida: ${invalidas.length} registro(s) con errores. Vuelve a validar el archivo.`,
              errores: invalidas.map((f) => ({ fila: f.fila, documento: f.documento, placa: f.placa, errores: f.errores })),
            });
          }

          // 3b) Bloqueos temporales (asignación individual en curso): si otro técnico tiene reservada
          //     alguna de estas diademas, la carga se aborta completa; las propias se consumen más abajo.
          const idsActivo = filas.map((f) => f.idActivo!);
          const ajenas = await tx.reservaActivo.findMany({
            where: { idActivo: { in: idsActivo }, idUsuario: { not: usuarioId }, expiraEn: { gt: new Date() } },
            include: { activo: { select: { numeroActivo: true } }, usuario: { select: { nombre: true, email: true } } },
          });
          if (ajenas.length) {
            throw new ConflictException({
              statusCode: 409,
              error: 'Conflict',
              code: 'ACTIVO_RESERVADO',
              message: `Hay diademas bloqueadas por otro técnico que las está asignando: ${ajenas
                .map((r) => `${r.activo.numeroActivo} (${r.usuario.nombre ?? r.usuario.email})`)
                .join(', ')}. Espera a que terminen (máx. 5 min) y reintenta.`,
              placas: ajenas.map((r) => r.activo.numeroActivo),
            });
          }

          // 4) Consecutivo TMP-AAAA-NNNN
          const anio = fecha.getFullYear();
          const maximo = await tx.cargaTemporal.aggregate({ where: { anio }, _max: { secuencia: true } });
          const secuencia = (maximo._max.secuencia ?? 0) + 1;
          const codigo = `TMP-${anio}-${String(secuencia).padStart(4, '0')}`;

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
            },
          });

          // 5) Personas: las que no existen se crean como empleados temporales (misma regla que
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

          // 6) Asignaciones (una sola inserción) + estado de las diademas (un solo UPDATE).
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
            where: { id: { in: filas.map((f) => f.idActivo!) }, idEstado: estadoDisponible.id, ...(scope ? { AND: [scope] } : {}) },
            data: { idEstado: estadoAsignado.id },
          });
          if (actualizados.count !== filas.length) {
            throw new ConflictException('Alguna diadema dejó de estar disponible durante la carga; se revirtió todo.');
          }

          await tx.reservaActivo.deleteMany({ where: { idActivo: { in: idsActivo } } });

          // 7) Trazabilidad: Acta interna (igual que la asignación individual) e historial por activo.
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

          return { carga, asignaciones };
        },
        { timeout: 60_000, maxWait: 10_000 },
      );

      this.reservas.notificarAsignadas(asignacionesCreadas.map((a) => a.idActivo));

      // Fuera de la transacción: un fallo al generar un PDF no deshace la carga; ese acta queda en
      // ERROR y se reintenta con POST /actas-generador/generar (regenerar: true).
      const actas = await this.generarActasIndividuales(dto, asignacionesCreadas, usuarioId, fecha);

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
        },
        actas,
      };
    } catch (err) {
      // La transacción hizo rollback completo.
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

  /**
   * Una acta IT-F-44 (entrega, TEMPORAL) por asesor, con el MISMO generador de la asignación
   * individual (ActasGeneradorService.generarActa): quien entrega es el usuario autenticado y
   * firma con `firmaEntrega`; quien recibe es el asesor, con su firma. Cada llamada solo reserva
   * el registro (PROCESANDO) y el PDF se arma en segundo plano, así que 200 actas no bloquean.
   */
  private async generarActasIndividuales(
    dto: ConfirmarCargaMasivaDto,
    asignaciones: Array<{ id: number; idActivo: number; identificacionPersonaTemporal: string | null }>,
    usuarioId: number,
    fecha: Date,
  ) {
    const activos = await this.prisma.activo.findMany({
      where: { id: { in: asignaciones.map((a) => a.idActivo) } },
      select: { id: true, numeroActivo: true, serial: true, tipoActivo: { select: { marca: true } } },
    });
    const activoPorId = new Map(activos.map((a) => [a.id, a]));
    const area = await this.prisma.area.findUniqueOrThrow({ where: { id: dto.idArea } });
    const filaPorDocumento = new Map(dto.filas.map((f) => [normalizarDocumento(f.documento), f]));

    const resultado = { total: asignaciones.length, generandose: 0, conError: [] as Array<{ idAsignacion: number; mensaje: string }> };
    const TAMANO_LOTE = 10;
    for (let i = 0; i < asignaciones.length; i += TAMANO_LOTE) {
      await Promise.all(
        asignaciones.slice(i, i + TAMANO_LOTE).map(async (a) => {
          const fila = filaPorDocumento.get(a.identificacionPersonaTemporal ?? '')!;
          const activo = activoPorId.get(a.idActivo)!;
          try {
            await this.actasGeneradorService.generarActa(
              {
                tipoActivo: TipoActivoActa.DIADEMA,
                tipoOperacion: TipoOperacionActa.ASIGNACION,
                sede: dto.sede,
                idRegistro: a.id,
                fecha: fecha.toISOString(),
                activo: { marca: activo.tipoActivo.marca, serial: activo.serial ?? undefined, placaActivo: activo.numeroActivo },
                asignacion: { tipo: 'TEMPORAL' },
                // nombre/documento/cargo de quien entrega los reemplaza el backend con el usuario autenticado.
                empleadoEntrega: { nombre: '', documento: '' },
                empleadoRecibe: { nombre: fila.nombre.trim(), documento: normalizarDocumento(fila.documento), companiaProceso: area.nombre },
                firmaQuienEntrega: dto.firmaEntrega,
                firmaQuienRecibe: fila.firma,
              },
              usuarioId,
            );
            resultado.generandose++;
          } catch (err) {
            this.logger.error(`No se pudo iniciar el acta de la asignación ${a.id}: ${(err as Error).message}`);
            resultado.conError.push({ idAsignacion: a.id, mensaje: saneaMensajeErrorInterno((err as Error).message) });
          }
        }),
      );
    }
    return resultado;
  }

  // ---------------------------------------------------------------------------------------------
  // Consulta agrupada por campaña / formador
  // ---------------------------------------------------------------------------------------------

  async listar(dto: ListarCargasDto) {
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
    const pagina = await paginarConsulta(
      { pagina: dto.page, limite: dto.limit },
      () => this.prisma.cargaTemporal.count({ where }),
      (rango) => this.prisma.cargaTemporal.findMany({
        where,
        orderBy: { id: 'desc' },
        ...rango,
        include: { area: true, usuario: { select: { id: true, nombre: true, email: true } } },
      }),
    );
    const cargas = pagina.items;
    return { items: cargas.map((c) => this.mapearCarga(c)), pagination: metaPaginaEnIngles(pagina) };
  }

  async obtener(id: number) {
    const carga = await this.prisma.cargaTemporal.findUnique({
      where: { id },
      include: {
        area: true,
        usuario: { select: { id: true, nombre: true, email: true } },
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

    // Última versión del acta IT-F-44 de cada asignación (idRegistro = Asignacion.id).
    const actas = await this.prisma.actaDocumento.findMany({
      where: { tipoActivo: TipoActivoActa.DIADEMA, tipoOperacion: TipoOperacionActa.ASIGNACION, idRegistro: { in: carga.asignaciones.map((a) => a.id) } },
      orderBy: { version: 'asc' },
      select: { id: true, idRegistro: true, estado: true, consecutivo: true, mensajeError: true },
    });
    const actaPorAsignacion = new Map(actas.map((a) => [a.idRegistro, a])); // la versión más alta pisa a las anteriores
    const resumenActas = { total: carga.asignaciones.length, listas: 0, procesando: 0, conError: 0, sinActa: 0 };
    for (const a of carga.asignaciones) {
      const acta = actaPorAsignacion.get(a.id);
      if (!acta) resumenActas.sinActa++;
      else if (acta.estado === 'LISTA') resumenActas.listas++;
      else if (acta.estado === 'PROCESANDO') resumenActas.procesando++;
      else resumenActas.conError++;
    }

    return {
      ...this.mapearCarga(carga),
      actas: resumenActas,
      asignaciones: carga.asignaciones.map((a) => ({
        acta: (() => {
          const acta = actaPorAsignacion.get(a.id);
          return acta
            ? {
                id: acta.id,
                consecutivo: acta.consecutivo,
                estado: acta.estado,
                mensajeError: acta.mensajeError,
                urlDescarga: acta.estado === 'LISTA' ? `/api/v1/actas-generador/${acta.id}/archivo` : null,
              }
            : null;
        })(),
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
    c: Prisma.CargaTemporalGetPayload<{ include: { area: true; usuario: { select: { id: true; nombre: true; email: true } } } }>,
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
