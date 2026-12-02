import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { PaginacionQuery, paginarConsulta } from '../../../common/pagination/paginacion.util';
import * as path from 'path';
import * as fs from 'fs/promises';
import { randomUUID } from 'crypto';
import { saneaMensajeErrorInterno } from '../../../common/utils/sanea-mensaje-error.util';
import { ActaDocumento, EstadoActaDocumento, Prisma, TipoOperacionActa } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { CARGO_POR_ROL, RolNombre } from '../../../common/enums/rol.enum';
import { GenerarActaDto } from '../dto/generar-acta.dto';
import { ACTA_GENERATORS, ContextoActa, FirmasParaActa } from '../interfaces/acta-generator.interface';
import { AsignacionParaInforme, informeDesdeAsignacion } from '../../asignaciones/devolucion/informe-devolucion';
import type { ActaGenerator } from '../interfaces/acta-generator.interface';
import { ConsecutivoService } from './consecutivo.service';
import { PdfBuilderService } from '../pdf/pdf-builder.service';
import { StorageService } from './storage.service';
import { FirmaService } from './firma.service';
import type { FirmaDecodificada } from './firma.service';
import { construirNombreActa, construirNombreFirma } from './nombre-archivo.util';

export interface ListarActasFiltros extends PaginacionQuery {
  q?: string;
  documento?: string;
  tipoOperacion?: TipoOperacionActa;
  estado?: EstadoActaDocumento;
  conDescuento?: 'true';
  desde?: Date;
  hasta?: Date;
}

export interface ResultadoGeneracionActa {
  id: number;
  success: true;
  estado: EstadoActaDocumento;
  yaExistia: boolean;
  tipoActivo: string;
  tipoOperacion: string;
  consecutivo: string;
  version: number;
  /** null mientras estado="PROCESANDO" o "ERROR" (todavía no hay archivo). */
  archivo: string | null;
  /** Ruta RELATIVA a ACTAS_STORAGE_PATH. No se expone la ruta absoluta del servidor. */
  ruta: string | null;
  firmaQuienEntrega: string | null;
  firmaQuienRecibe: string | null;
  /** Endpoint autenticado para descargar el PDF. Solo presente cuando estado="LISTA". */
  urlDescarga: string | null;
  /** Endpoint para hacer polling del estado mientras se genera. */
  urlEstado: string;
  /** Detalle del fallo cuando estado="ERROR". */
  mensajeError: string | null;
}

/**
 * Orquestador (ActaService del requerimiento): determina tipo de activo + operación, calcula
 * el consecutivo, elige el generador correspondiente, rellena la plantilla, genera el PDF, lo
 * guarda en la carpeta compartida y registra el documento. No conoce el detalle de ningún tipo
 * de activo en particular (eso vive en cada Generator).
 */
@Injectable()
export class ActasGeneradorService {
  private readonly logger = new Logger(ActasGeneradorService.name);
  private readonly generadoresPorClave = new Map<string, ActaGenerator>();

  constructor(
    @Inject(ACTA_GENERATORS) generadores: ActaGenerator[],
    private readonly prisma: PrismaService,
    private readonly consecutivoService: ConsecutivoService,
    private readonly pdfBuilderService: PdfBuilderService,
    private readonly storageService: StorageService,
    private readonly firmaService: FirmaService,
  ) {
    for (const g of generadores) {
      this.generadoresPorClave.set(`${g.tipoActivo}:${g.tipoOperacion}`, g);
    }
  }

  async generarActa(dto: GenerarActaDto, usuarioId?: number): Promise<ResultadoGeneracionActa> {
    const generador = this.generadoresPorClave.get(`${dto.tipoActivo}:${dto.tipoOperacion}`);
    if (!generador) {
      throw new BadRequestException(
        `No hay un generador de actas registrado para tipoActivo="${dto.tipoActivo}" + tipoOperacion="${dto.tipoOperacion}". ` +
          `Tipos disponibles: ${[...this.generadoresPorClave.keys()].join(', ')}`,
      );
    }
    generador.validar(dto);

    const fecha = new Date(dto.fecha);
    if (Number.isNaN(fecha.getTime())) {
      throw new BadRequestException(`"fecha" inválida: ${dto.fecha}`);
    }
    let consecutivo = this.consecutivoService.generar(dto.sede, fecha, dto.idRegistro);

    let existente = await this.prisma.actaDocumento.findFirst({
      where: { tipoActivo: dto.tipoActivo, tipoOperacion: dto.tipoOperacion, consecutivo },
      orderBy: { version: 'desc' },
    });

    // Mismo día + misma placa (+ misma sede y tipo de acta) pero otro registro: es el mismo
    // documento rehecho, así que REEMPLAZA al anterior conservando su consecutivo (nueva versión).
    let reemplazaActaPrevia = false;
    if (!existente) {
      const previa = await this.buscarActaMismoDiaYPlaca(dto, consecutivo);
      if (previa) {
        existente = previa;
        consecutivo = previa.consecutivo;
        reemplazaActaPrevia = true;
      }
    }
    const regenerar = Boolean(dto.regenerar) || reemplazaActaPrevia;

    // Ya está lista, o ya se está generando (evita disparar una segunda conversión si el
    // frontend reintenta/doble-clic mientras la primera sigue en curso): se devuelve el mismo
    // registro tal cual está, sin volver a hacer nada.
    if (existente && !regenerar && existente.estado !== EstadoActaDocumento.ERROR) {
      return this.mapearResultado(existente, consecutivo, true);
    }

    // Identidad de quien entrega (ASIGNACIÓN) o quien recibe la devolución y certifica el
    // concepto técnico (DEVOLUCIÓN): el backend NO confía en nombre/documento/cargo que mande el
    // frontend — los reemplaza por los del usuario autenticado (JWT), que es a quien también
    // queda asociada la firma y el registro (generadoPorUsuario). El cargo nunca es texto libre:
    // sale del rol real del usuario (ver CARGO_POR_ROL) — esto fue lo que antes dejaba el acta
    // con el correo repetido como "documento" y "No identificado" como cargo.
    if (dto.tipoOperacion === TipoOperacionActa.ASIGNACION) {
      if (!usuarioId) {
        throw new BadRequestException('No se pudo identificar al usuario autenticado que realiza la entrega.');
      }
      dto.empleadoEntrega = { ...dto.empleadoEntrega, ...(await this.resolverIdentidadUsuario(usuarioId)) };

      // El valor del activo tampoco se confía al frontend: siempre se toma el valorActivo real
      // guardado en BD para esta asignación (mismo criterio que ya usa AsignacionesService.aprobar()
      // al regenerar el acta de TEMPORAL a PERMANENTE). Evita que el acta quede con "$0"/en blanco
      // por un payload desactualizado o incompleto del cliente.
      const asignacion = await this.prisma.asignacion.findUnique({
        where: { id: dto.idRegistro },
        include: { activo: true },
      });
      if (!asignacion) {
        throw new BadRequestException(`No existe la asignación #${dto.idRegistro} referenciada en "idRegistro".`);
      }
      dto.activo = {
        ...dto.activo,
        valor: asignacion.activo.valorActivo != null ? Number(asignacion.activo.valorActivo) : undefined,
      };
      dto.codigoOperacion = asignacion.codigoOperacion ?? undefined;
    }

    const contexto: ContextoActa = {};
    if (dto.tipoOperacion === TipoOperacionActa.DEVOLUCION) {
      if (!usuarioId) {
        throw new BadRequestException('No se pudo identificar al usuario autenticado que recibe la devolución.');
      }
      dto.empleadoRecibe = { ...dto.empleadoRecibe, ...(await this.resolverIdentidadUsuario(usuarioId)) };

      // El código de operación sale de la asignación, no del cliente: es lo que une esta
      // devolución con la entrega de la unidad nueva cuando ambas nacen de un CAMBIO.
      const asignacion = await this.prisma.asignacion.findUnique({
        where: { id: dto.idRegistro },
        include: {
          activo: { include: { estado: true } },
          activoRecibido: true,
          usuarioPlaca: { select: { id: true, nombre: true } },
          actas: { include: { usuario: { select: { id: true, nombre: true } } }, orderBy: { id: 'asc' } },
        },
      });
      if (!asignacion) {
        throw new BadRequestException(`No existe la asignación #${dto.idRegistro} referenciada en "idRegistro".`);
      }
      dto.codigoOperacion = asignacion.codigoOperacion ?? undefined;

      // Si la devolución se hizo con el cuestionario de inspección, el acta se alimenta del informe
      // consolidado del backend: las observaciones y el estado de la unidad ya NO salen de lo que
      // mande el frontend. Una devolución anterior al cuestionario (LEGADO) conserva el
      // comportamiento de siempre, porque no tiene respuestas que mostrar.
      const informe = informeDesdeAsignacion(asignacion as AsignacionParaInforme);
      if (informe.origen === 'CUESTIONARIO') {
        contexto.informeDevolucion = informe;
        dto.observaciones = informe.observacionesGeneradas;
        dto.activo = { ...dto.activo, estadoDiadema: informe.estadoUnidad === 'FUNCIONAL' ? 'FUNCIONAL' : 'NO FUNCIONAL' };
      }
    }

    // Colaborador dueño del acta: sale de la BD, nunca del cliente.
    const colaborador = await this.resolverColaborador(dto);

    // Firmas: se decodifican/validan (tamaño, magic bytes) antes de responder o tocar la
    // plantilla/el disco, para seguir devolviendo 400 de inmediato si vienen mal formadas.
    // Cada Generator ya validó en generador.validar() si son obligatorias para este tipo.
    //
    // La firma del técnico NO la manda el frontend: sale del perfil del usuario autenticado
    // (ver UsuariosService.guardarFirma), igual que su nombre/documento/cargo. En una ASIGNACION el
    // técnico es quien entrega; en una DEVOLUCIÓN es quien recibe. Si no la ha cargado, no se
    // genera el acta (un acta sin la firma del técnico no es válida).
    const firmaTecnico = usuarioId ? await this.cargarFirmaDelPerfil(usuarioId) : undefined;
    const firmas: FirmasParaActa = {
      quienEntrega:
        dto.tipoOperacion === TipoOperacionActa.ASIGNACION
          ? firmaTecnico
          : dto.firmaQuienEntrega
            ? this.firmaService.decodificar(dto.firmaQuienEntrega, 'firmaQuienEntrega')
            : undefined,
      quienRecibe:
        dto.tipoOperacion === TipoOperacionActa.DEVOLUCION
          ? firmaTecnico
          : dto.firmaQuienRecibe
            ? this.firmaService.decodificar(dto.firmaQuienRecibe, 'firmaQuienRecibe')
            : undefined,
    };

    // A partir de aquí ya no hay más validación síncrona: se reserva el registro en PROCESANDO
    // y se responde de inmediato. La parte lenta (plantilla -> LibreOffice -> storage, ~20s)
    // corre en segundo plano; el cliente hace polling a GET /actas-generador/:id/estado.
    let registro: ActaDocumento;
    if (existente && existente.estado === EstadoActaDocumento.ERROR && !regenerar) {
      // Reintento sobre el mismo intento fallido: esa versión nunca llegó a tener archivo.
      registro = await this.prisma.actaDocumento.update({
        where: { id: existente.id },
        data: {
          estado: EstadoActaDocumento.PROCESANDO,
          mensajeError: null,
          sede: dto.sede,
          idRegistro: dto.idRegistro,
          fecha,
          // Se (re)escribe también en el reintento: el código de operación se acaba de resolver
          // desde BD, y un acta sin él no se puede cruzar con el movimiento que documenta.
          codigoOperacion: dto.codigoOperacion ?? null,
          generadoPorUsuario: usuarioId,
          documentoColaborador: colaborador.documento,
          nombreColaborador: colaborador.nombre,
        },
      });
    } else {
      const version = existente ? existente.version + 1 : 1;
      registro = await this.prisma.actaDocumento.create({
        data: {
          tipoActivo: dto.tipoActivo,
          tipoOperacion: dto.tipoOperacion,
          sede: dto.sede,
          idRegistro: dto.idRegistro,
          fecha,
          consecutivo,
          version,
          estado: EstadoActaDocumento.PROCESANDO,
          codigoOperacion: dto.codigoOperacion ?? null,
          generadoPorUsuario: usuarioId,
          documentoColaborador: colaborador.documento,
          nombreColaborador: colaborador.nombre,
        },
      });
    }

    this.procesarEnSegundoPlano(registro.id, dto, generador, consecutivo, fecha, registro.version, firmas, contexto, colaborador.documento).catch((err) => {
      this.logger.error(`Fallo no controlado generando el acta id=${registro.id}: ${(err as Error).message}`);
    });

    return this.mapearResultado(registro, consecutivo, Boolean(existente));
  }

  /**
   * Acta ya emitida el MISMO día (mismo prefijo `SEDE-DDMMAA-` del consecutivo) para la MISMA placa
   * (activo), del mismo tipo de activo y operación, pero de otro registro. Devuelve su última
   * versión para reutilizar el consecutivo. Ignora las que quedaron en ERROR (nunca tuvieron
   * archivo). Solo aplica a actas cuyo `idRegistro` es una asignación (entrega/devolución).
   */
  private async buscarActaMismoDiaYPlaca(dto: GenerarActaDto, consecutivoNuevo: string): Promise<ActaDocumento | null> {
    const prefijo = consecutivoNuevo.slice(0, consecutivoNuevo.lastIndexOf('-') + 1);
    const actual = await this.prisma.asignacion.findUnique({ where: { id: dto.idRegistro }, select: { idActivo: true } });
    if (!actual) return null;

    const candidatas = await this.prisma.actaDocumento.findMany({
      where: {
        tipoActivo: dto.tipoActivo,
        tipoOperacion: dto.tipoOperacion,
        consecutivo: { startsWith: prefijo },
        idRegistro: { not: dto.idRegistro },
        estado: { not: EstadoActaDocumento.ERROR },
      },
      orderBy: [{ version: 'desc' }, { id: 'desc' }],
    });
    if (candidatas.length === 0) return null;

    const asignaciones = await this.prisma.asignacion.findMany({
      where: { id: { in: [...new Set(candidatas.map((c) => c.idRegistro))] }, idActivo: actual.idActivo },
      select: { id: true },
    });
    const mismaPlaca = new Set(asignaciones.map((a) => a.id));
    return candidatas.find((c) => mismaPlaca.has(c.idRegistro)) ?? null;
  }

  /**
   * Antes esto era "plantilla Excel -> PDF vía LibreOffice -> storage" (~20s, porque arrancar
   * LibreOffice desde cero en cada acta domina el tiempo); ahora el PDF se dibuja directamente
   * en código (ver generador.construirDocumento() y pdf/), así que esto corre en milisegundos.
   * Sigue en segundo plano (no bloquea la respuesta HTTP de generarActa()) para no acoplar el
   * tiempo de respuesta de la API al de armar el PDF, y porque el registro PROCESANDO/LISTA/ERROR
   * ya es el contrato que usa el frontend (polling a GET /:id/estado) — cambiarlo no aporta nada
   * ahora que es rápido, y si el acta llegara a crecer (ej. imágenes adicionales) seguiría siendo
   * la forma correcta de no bloquear.
   */
  private async procesarEnSegundoPlano(
    id: number,
    dto: GenerarActaDto,
    generador: ActaGenerator,
    consecutivo: string,
    fecha: Date,
    version: number,
    firmas: FirmasParaActa,
    contexto: ContextoActa,
    documentoColaborador: string,
  ): Promise<void> {
    const directorioTemporal = path.join(this.storageService.raizTemporal(), randomUUID());
    await fs.mkdir(directorioTemporal, { recursive: true });

    // Se lleva registro de lo que ya se escribió en disco para poder deshacerlo si falla un paso
    // posterior: nunca debe quedar un archivo huérfano sin su registro en BD, ni al revés.
    const archivosEscritos: string[] = [];

    try {
      const docDefinition = generador.construirDocumento(dto, consecutivo, firmas, contexto);
      const bufferPdf = await this.pdfBuilderService.renderizarABuffer(docDefinition);

      const rutaPdfTemporal = path.join(directorioTemporal, 'acta.pdf');
      await fs.writeFile(rutaPdfTemporal, bufferPdf);

      const nombreArchivo = construirNombreActa({ documento: documentoColaborador, consecutivo, version });
      // El registro de este id/versión todavía no tiene archivo propio (o falló antes de
      // tenerlo), así que siempre se permite escribir en su ruta destino.
      const { rutaRelativa, tamanoBytes } = await this.storageService.guardarActa(rutaPdfTemporal, fecha, nombreArchivo, true, dto.tipoOperacion);
      archivosEscritos.push(rutaRelativa);

      let rutaFirmaQuienEntrega: string | null = null;
      let rutaFirmaQuienRecibe: string | null = null;
      if (firmas.quienEntrega) {
        rutaFirmaQuienEntrega = await this.storageService.guardarFirma(
          firmas.quienEntrega.buffer,
          'ENTREGA',
          fecha,
          construirNombreFirma({ quien: 'ENTREGA', consecutivo, fecha, version, extension: firmas.quienEntrega.extension }),
        );
        archivosEscritos.push(rutaFirmaQuienEntrega);
      }
      if (firmas.quienRecibe) {
        rutaFirmaQuienRecibe = await this.storageService.guardarFirma(
          firmas.quienRecibe.buffer,
          'RECIBE',
          fecha,
          construirNombreFirma({ quien: 'RECIBE', consecutivo, fecha, version, extension: firmas.quienRecibe.extension }),
        );
        archivosEscritos.push(rutaFirmaQuienRecibe);
      }

      try {
        await this.prisma.actaDocumento.update({
          where: { id },
          data: {
            estado: EstadoActaDocumento.LISTA,
            mensajeError: null,
            nombreArchivo,
            rutaArchivo: rutaRelativa,
            archivoMimeType: 'application/pdf',
            archivoTamanoBytes: tamanoBytes,
            rutaFirmaQuienEntrega,
            rutaFirmaQuienRecibe,
          },
        });
      } catch (err) {
        // El archivo se guardó pero la BD falló: se revierte el almacenamiento para no dejar
        // documentos sin registro (el acta NO queda "generada correctamente").
        for (const ruta of archivosEscritos) await this.storageService.eliminar(ruta);
        this.logger.error(`Se revirtieron ${archivosEscritos.length} archivo(s) tras fallar el registro en BD: ${(err as Error).message}`);
        throw new InternalServerErrorException('No se pudo registrar el acta generada; no se guardó ningún documento.');
      }
    } catch (err) {
      for (const ruta of archivosEscritos) await this.storageService.eliminar(ruta);
      // El detalle crudo va al log; a `mensajeError` solo se persiste una versión saneada, porque
      // ese campo se devuelve al cliente desde GET /actas-generador/:id/archivo y desde el detalle
      // de la carga masiva. Un `err.message` de fs o de Prisma traería rutas absolutas y SQL.
      const detalle = err instanceof Error ? err.message : 'Error desconocido generando el acta.';
      this.logger.error(`Error generando acta id=${id}: ${detalle}`);
      const mensajePublico = saneaMensajeErrorInterno(detalle);
      await this.prisma.actaDocumento
        .update({ where: { id }, data: { estado: EstadoActaDocumento.ERROR, mensajeError: mensajePublico } })
        .catch((e) => this.logger.error(`No se pudo marcar el acta id=${id} como ERROR: ${(e as Error).message}`));
    } finally {
      await fs.rm(directorioTemporal, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  /**
   * Identidad real (nombre, documento, cargo) del usuario autenticado que firma un acta como
   * técnico — nunca se arma a partir de lo que mande el frontend. El cargo sale del rol real
   * (ver CARGO_POR_ROL). La cédula es OBLIGATORIA: sin ella responde 400 (no se inventa un número);
   * el técnico la registra una vez en Mi perfil.
   */
  private async resolverIdentidadUsuario(usuarioId: number): Promise<{ nombre: string; documento: string; cargo: string }> {
    const usuario = await this.prisma.usuarioSistema.findUnique({
      where: { id: usuarioId },
      include: { rol: true },
    });
    if (!usuario) {
      throw new BadRequestException('El usuario autenticado no existe; no se puede atribuir su identidad en el acta.');
    }
    if (!usuario.documento) {
      throw new BadRequestException('Falta tu cédula: regístrala en Mi perfil antes de generar actas.');
    }
    return {
      nombre: usuario.nombre || usuario.email,
      documento: usuario.documento,
      cargo: CARGO_POR_ROL[usuario.rol.nombre as RolNombre] ?? usuario.rol.nombre,
    };
  }

  private async resolverColaborador(dto: GenerarActaDto): Promise<{ documento: string; nombre: string }> {
    if (dto.tipoOperacion === TipoOperacionActa.ASIGNACION || dto.tipoOperacion === TipoOperacionActa.DEVOLUCION) {
      const asignacion = await this.prisma.asignacion.findUnique({
        where: { id: dto.idRegistro },
        select: { empleado: { select: { identificacion: true, nombre: true } } },
      });
      if (!asignacion) {
        throw new BadRequestException(`No existe la asignación #${dto.idRegistro} referenciada en "idRegistro".`);
      }
      return { documento: asignacion.empleado.identificacion, nombre: asignacion.empleado.nombre };
    }
    const c = dto.tipoOperacion === TipoOperacionActa.CAMBIO ? dto.empleadoRecibe : dto.empleadoEntrega;
    return { documento: c.documento, nombre: c.nombre };
  }

  /** Firma que el técnico/administrador cargó en su perfil, lista para estampar en el acta. */
  private async cargarFirmaDelPerfil(usuarioId: number): Promise<FirmaDecodificada> {
    const usuario = await this.prisma.usuarioSistema.findUnique({
      where: { id: usuarioId },
      select: { rutaFirma: true },
    });
    if (!usuario?.rutaFirma || !(await this.storageService.existe(usuario.rutaFirma))) {
      throw new BadRequestException(
        'No tienes una firma cargada en tu perfil. Cárgala en "Mi perfil" (PUT /profile/firma) antes de generar actas.',
      );
    }
    return {
      buffer: await this.storageService.leer(usuario.rutaFirma),
      extension: usuario.rutaFirma.endsWith('.png') ? 'png' : 'jpg',
    };
  }

  private mapearResultado(doc: ActaDocumento, consecutivo: string, yaExistia: boolean): ResultadoGeneracionActa {
    return {
      id: doc.id,
      success: true,
      estado: doc.estado,
      yaExistia,
      tipoActivo: doc.tipoActivo,
      tipoOperacion: doc.tipoOperacion,
      consecutivo,
      version: doc.version,
      archivo: doc.nombreArchivo,
      ruta: doc.rutaArchivo,
      firmaQuienEntrega: doc.rutaFirmaQuienEntrega,
      firmaQuienRecibe: doc.rutaFirmaQuienRecibe,
      urlDescarga: doc.estado === EstadoActaDocumento.LISTA ? `/api/v1/actas-generador/${doc.id}/archivo` : null,
      urlEstado: `/api/v1/actas-generador/${doc.id}/estado`,
      mensajeError: doc.mensajeError,
    };
  }

  /** Para que el frontend haga polling mientras estado="PROCESANDO". */
  async obtenerEstado(id: number): Promise<ResultadoGeneracionActa> {
    const documento = await this.prisma.actaDocumento.findUnique({ where: { id } });
    if (!documento) {
      throw new NotFoundException(`No existe un acta con id=${id}.`);
    }
    return this.mapearResultado(documento, documento.consecutivo, true);
  }

  /**
   * Lectura del PDF ya generado (no vuelve a generarlo). Solo resuelve la ruta guardada en
   * ActaDocumento y confirma que el archivo todavía exista en la carpeta compartida.
   */
  async obtenerArchivo(
    id: number,
  ): Promise<{ ruta: string; nombreArchivo: string; mimeType: string; tamanoBytes: number | null }> {
    const documento = await this.prisma.actaDocumento.findUnique({ where: { id } });
    if (!documento) {
      throw new NotFoundException(`No existe un acta generada con id=${id}.`);
    }
    if (documento.estado === EstadoActaDocumento.PROCESANDO) {
      throw new ConflictException(`El acta id=${id} todavía se está generando. Consulta GET /actas-generador/${id}/estado.`);
    }
    if (documento.estado === EstadoActaDocumento.ERROR || !documento.rutaArchivo || !documento.nombreArchivo) {
      throw new ConflictException(`La generación del acta id=${id} falló: ${documento.mensajeError ?? 'error desconocido'}.`);
    }

    // La ruta NUNCA viene del cliente: se toma de la BD y se resuelve contra la raíz de
    // almacenamiento, que además valida que no se escape de ella (path traversal).
    const rutaAbsoluta = this.storageService.resolverRutaAbsoluta(documento.rutaArchivo);
    if (!(await this.storageService.existe(documento.rutaArchivo))) {
      throw new NotFoundException(`El archivo del acta id=${id} ya no existe en el almacenamiento.`);
    }

    return {
      ruta: rutaAbsoluta,
      nombreArchivo: documento.nombreArchivo,
      mimeType: documento.archivoMimeType,
      tamanoBytes: documento.archivoTamanoBytes ?? (await this.storageService.tamanoBytes(documento.rutaArchivo)),
    };
  }

  /** Listado de todas las actas. `documento` es exacto; `q` busca en documento, nombre, consecutivo y archivo. */
  async listar(filtros: ListarActasFiltros) {
    const where: Prisma.ActaDocumentoWhereInput = {};
    if (filtros.conDescuento) {
      const origenes = await this.prisma.solicitud.findMany({
        where: { tipoSolicitud: 'DESCUENTO', idAsignacionOrigen: { not: null } },
        select: { idAsignacionOrigen: true },
      });
      where.tipoOperacion = TipoOperacionActa.DEVOLUCION;
      where.idRegistro = { in: origenes.map((o) => o.idAsignacionOrigen!) };
    }
    if (filtros.documento) where.documentoColaborador = filtros.documento;
    if (filtros.tipoOperacion && !filtros.conDescuento) where.tipoOperacion = filtros.tipoOperacion;
    if (filtros.estado) where.estado = filtros.estado;
    if (filtros.desde || filtros.hasta) {
      where.fecha = { ...(filtros.desde ? { gte: filtros.desde } : {}), ...(filtros.hasta ? { lte: filtros.hasta } : {}) };
    }
    if (filtros.q) {
      where.OR = ['documentoColaborador', 'nombreColaborador', 'consecutivo', 'nombreArchivo'].map((campo) => ({
        [campo]: { contains: filtros.q, mode: 'insensitive' },
      }));
    }
    return paginarConsulta(
      filtros,
      () => this.prisma.actaDocumento.count({ where }),
      async (rango) =>
        (
          await this.prisma.actaDocumento.findMany({
            where,
            orderBy: [{ fecha: 'desc' }, { id: 'desc' }],
            include: { usuario: { select: { id: true, nombre: true, email: true } } },
            ...rango,
          })
        ).map((d) => ({
          id: d.id,
          nombreArchivo: d.nombreArchivo,
          estado: d.estado,
          tipoActivo: d.tipoActivo,
          tipoOperacion: d.tipoOperacion,
          consecutivo: d.consecutivo,
          version: d.version,
          sede: d.sede,
          fecha: d.fecha,
          codigoOperacion: d.codigoOperacion,
          documentoColaborador: d.documentoColaborador,
          nombreColaborador: d.nombreColaborador,
          generadoPor: d.usuario,
          urlDescarga: d.estado === EstadoActaDocumento.LISTA ? `/api/v1/actas-generador/${d.id}/archivo` : null,
        })),
    );
  }

  /** Actas listas de un colaborador. */
  async nombresPorDocumento(documento: string, q?: PaginacionQuery) {
    const where: Prisma.ActaDocumentoWhereInput = { documentoColaborador: documento, estado: EstadoActaDocumento.LISTA };
    const pagina = await paginarConsulta(
      q,
      () => this.prisma.actaDocumento.count({ where }),
      (rango) =>
        this.prisma.actaDocumento.findMany({
          where,
          orderBy: [{ fecha: 'desc' }, { id: 'desc' }],
          select: { id: true, nombreArchivo: true, tipoOperacion: true, fecha: true },
          ...rango,
        }),
    );
    return {
      documento,
      ...pagina,
      items: pagina.items.map((f) => ({ ...f, urlDescarga: `/api/v1/actas-generador/${f.id}/archivo` })),
    };
  }
}
