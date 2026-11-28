import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { EstadoActivo, EstadoTraslado, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { RolNombre } from '../../common/enums/rol.enum';
import { SedesAccesoService, exigirSedeEditable } from '../permisos/sedes-acceso.service';
import { ConsecutivoOperacionService } from '../common/services/consecutivo-operacion.service';
import { NotificacionesService } from '../notificaciones/notificaciones.service';
import { AutorizarSalidaDto, CrearTrasladoDto, ListarTrasladosDto } from './dto/traslados.dto';
import { snapshotEntrada, snapshotSalida } from './actas/acta-traslado.snapshot';
import type { ActaTrasladoSnapshot } from './actas/acta-traslado.types';
import { paginarConsulta } from '../../common/pagination/paginacion.util';

const detalle = { items: { orderBy: { id: 'asc' } }, sedeOrigen: true, sedeDestino: true } satisfies Prisma.TrasladoActivoInclude;

/** Las instantáneas del FA-F-22 (elementos, vigilantes) no viajan en las respuestas del traslado: solo si hay acta descargable. */
export function presentarTraslado<T extends { actaSalida?: unknown; actaEntrada?: unknown; datosSalida?: unknown }>(t: T) {
  const { actaSalida, actaEntrada, datosSalida, ...resto } = t;
  const previsto = (datosSalida as { nombreVigilanteEntrada?: string } | null | undefined)?.nombreVigilanteEntrada ?? null;
  // Ambas se descargan desde la salida (la entrada sale en blanco hasta recibir); sin datos de salida no hay acta.
  return { ...resto, vigilanteEntradaPrevisto: previsto, actas: { salida: actaSalida != null, entrada: actaSalida != null || actaEntrada != null } };
}
@Injectable()
export class TrasladosService {
  private readonly logger = new Logger(TrasladosService.name);
  constructor(private readonly prisma: PrismaService, private readonly sedes: SedesAccesoService,
    private readonly consecutivo: ConsecutivoOperacionService, private readonly avisos: NotificacionesService) {}

  private async lectura(user: AuthenticatedUser): Promise<Prisma.TrasladoActivoWhereInput> {
    if (['ADMIN_ACTIVOS_TI', 'ADMIN_SISTEMA', 'INVITADO'].includes(user.rol)) return {};
    const a = await this.sedes.accesoDe(user.id, user.rol);
    const ids = [...a.editar, ...a.ver];
    return { OR: [{ idSedeOrigen: { in: ids } }, { idSedeDestino: { in: ids } }] };
  }
  listar(query: ListarTrasladosDto, user: AuthenticatedUser) {
    return this.listarInterno(query, user);
  }
  private async listarInterno(query: ListarTrasladosDto, user: AuthenticatedUser) {
    const where: Prisma.TrasladoActivoWhereInput = { AND: [await this.lectura(user)], estado: query.estado, idSedeOrigen: query.idSedeOrigen, idSedeDestino: query.idSedeDestino };
    const pagina = await paginarConsulta(query, () => this.prisma.trasladoActivo.count({ where }), rango => this.prisma.trasladoActivo.findMany({ where, include: detalle, ...rango, orderBy: [{ fechaSolicitud: 'desc' }, { id: 'desc' }] }));
    return { ...pagina, items: pagina.items.map(presentarTraslado) };
  }
  async obtener(id: number, user: AuthenticatedUser) {
    return presentarTraslado(await this.obtenerCompleto(id, user));
  }
  /** Con las instantáneas documentales; solo para uso interno (descarga del acta). Misma regla de lectura que `obtener`. */
  async obtenerCompleto(id: number, user: AuthenticatedUser) {
    const traslado = await this.prisma.trasladoActivo.findFirst({ where: { id, AND: [await this.lectura(user)] }, include: detalle });
    if (!traslado) throw new NotFoundException('Traslado no encontrado');
    return traslado;
  }
  private async editable(user: AuthenticatedUser, idSede: number, verificar = false) {
    const permitidos = verificar ? ['TECNICO_II', 'ADMIN_ACTIVOS_TI'] : ['TECNICO', 'TECNICO_II'];
    if (!permitidos.includes(user.rol)) throw new ForbiddenException('Tu rol no puede realizar esta operación de traslado.');
    exigirSedeEditable(await this.sedes.accesoDe(user.id, user.rol), idSede);
  }
  private async ejecutar<T>(fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    try { return await this.prisma.$transaction(fn, { timeout: 20000 }); }
    catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && ['P2002', 'P2034'].includes(e.code)) throw new ConflictException('Otro proceso modificó o reservó los equipos. Actualiza e intenta de nuevo.');
      throw e;
    }
  }
  private async bloquearActivos(tx: Prisma.TransactionClient, ids: number[]) {
    await tx.$queryRaw`SELECT id FROM activos WHERE id IN (${Prisma.join([...ids].sort((a,b) => a-b))}) ORDER BY id FOR UPDATE`;
  }
  async crear(dto: CrearTrasladoDto, user: AuthenticatedUser) {
    if (!dto.idsActivos.length || new Set(dto.idsActivos).size !== dto.idsActivos.length) throw new BadRequestException('Selecciona equipos sin repetir.');
    const traslado = await this.ejecutar(async tx => {
      await this.bloquearActivos(tx, dto.idsActivos);
      const activos = await tx.activo.findMany({ where: { id: { in: dto.idsActivos } }, include: { estado: true } });
      if (activos.length !== dto.idsActivos.length) throw new BadRequestException('Algún activo no existe o está repetido.');
      const origen = activos[0].idSede;
      if (!origen || activos.some(a => a.idSede !== origen)) throw new BadRequestException('Todos los equipos deben pertenecer a una misma sede origen.');
      await this.editable(user, origen);
      if (origen === dto.idSedeDestino) throw new BadRequestException('Origen y destino deben ser distintos.');
      if (await tx.sede.count({ where: { id: { in: [origen, dto.idSedeDestino] }, estado: true } }) !== 2) throw new BadRequestException('Origen y destino deben ser sedes activas.');
      if (activos.some(a => a.estado.nombreEstado !== EstadoActivo.DISPONIBLE)) throw new ConflictException('Todos los equipos deben estar disponibles.');
      const ids = dto.idsActivos;
      const [asignaciones, reservas, pendientes] = await Promise.all([
        tx.asignacion.count({ where: { idActivo: { in: ids }, fechaDevolucion: null } }),
        tx.reservaActivo.count({ where: { idActivo: { in: ids }, expiraEn: { gt: new Date() } } }),
        tx.solicitud.count({ where: { idActivo: { in: ids }, estadoSolicitud: { in: ['PENDIENTE', 'APROBADA_NIVEL_1'] } } }),
      ]);
      if (asignaciones || reservas || pendientes) throw new ConflictException('Hay equipos asignados, reservados o con trámites pendientes.');
      const reservado = await tx.estado.findUniqueOrThrow({ where: { nombreEstado: EstadoActivo.RESERVADO_TRASLADO } });
      const codigoOperacion = await this.consecutivo.generarParaTx(tx);
      const creado = await tx.trasladoActivo.create({ data: { codigoOperacion, idSedeOrigen: origen, idSedeDestino: dto.idSedeDestino, motivo: dto.motivo, idSolicitante: user.id,
        items: { create: activos.map(a => ({ idActivo: a.id, numeroActivo: a.numeroActivo, serial: a.serial })) } }, include: detalle });
      const resultado = await tx.activo.updateMany({ where: { id: { in: ids }, idSede: origen, estado: { nombreEstado: EstadoActivo.DISPONIBLE } }, data: { idEstado: reservado.id } });
      if (resultado.count !== ids.length) throw new ConflictException('Los equipos cambiaron de estado.');
      await tx.reservaActivo.deleteMany({ where: { idActivo: { in: ids } } });
      for (const a of activos) await tx.historialActivo.create({ data: { idActivo: a.id, idUsuario: user.id, accion: 'TRASLADO_SOLICITADO', codigoOperacion, detalles: { idTraslado: creado.id, idSedeOrigen: origen, idSedeDestino: dto.idSedeDestino, motivo: dto.motivo } } });
      return creado;
    });
    await this.notificar(traslado, 'TRASLADO_SOLICITADO', traslado.idSedeOrigen);
    return presentarTraslado(traslado);
  }

  /**
   * Transiciones. La SALIDA tiene dos niveles: `nivel1` (TECNICO_II de la sede origen, otra persona que el
   * solicitante; captura los datos del FA-F-22) y `salida` (aprobación final, solo ADMIN_ACTIVOS_TI). La
   * recepción es de un solo paso (TECNICO_II de la sede destino).
   */
  async resolver(id: number, accion: 'nivel1' | 'salida' | 'recepcion' | 'rechazar' | 'cancelar', user: AuthenticatedUser, motivo?: string, datos?: AutorizarSalidaDto) {
    const E = EstadoTraslado;
    const traslado = await this.ejecutar(async tx => {
      await tx.$queryRaw`SELECT id FROM traslados_activos WHERE id = ${id} FOR UPDATE`;
      const actual = await tx.trasladoActivo.findUnique({ where: { id }, include: detalle });
      if (!actual) throw new NotFoundException('Traslado no encontrado');
      const recepcion = accion === 'recepcion', nivel1 = accion === 'nivel1', salida = accion === 'salida';
      const admitidos: Record<typeof accion, EstadoTraslado[]> = { nivel1: [E.PENDIENTE_SALIDA], salida: [E.APROBADO_NIVEL_1], recepcion: [E.EN_TRANSITO], rechazar: [E.PENDIENTE_SALIDA, E.APROBADO_NIVEL_1], cancelar: [E.PENDIENTE_SALIDA, E.APROBADO_NIVEL_1] };
      if (!admitidos[accion].includes(actual.estado)) throw new ConflictException('El traslado no admite esta transición o ya fue resuelto.');
      const pendienteAdmin = actual.estado === E.APROBADO_NIVEL_1;
      if (accion === 'cancelar') {
        if (user.rol !== 'ADMIN_ACTIVOS_TI') {
          if (actual.idSolicitante !== user.id) throw new ForbiddenException('Solo el solicitante puede cancelar su traslado.');
          await this.editable(user, actual.idSedeOrigen);
        }
      } else if (salida || (accion === 'rechazar' && pendienteAdmin)) {
        if (user.rol !== 'ADMIN_ACTIVOS_TI') throw new ForbiddenException('La aprobación final de la salida corresponde al administrador de activos TI.');
        await this.editable(user, actual.idSedeOrigen, true);
      } else if (nivel1) {
        if (user.rol !== 'TECNICO_II') throw new ForbiddenException('La primera aprobación de la salida la da un técnico nivel 2 de la sede origen.');
        await this.editable(user, actual.idSedeOrigen, true);
        if (actual.idSolicitante === user.id) throw new ForbiddenException('Otra persona debe aprobar la salida.');
      } else await this.editable(user, recepcion ? actual.idSedeDestino : actual.idSedeOrigen, true);
      if (nivel1 && !datos?.nombreVigilante?.trim()) throw new BadRequestException('Indica el nombre del vigilante en turno.');
      if (nivel1 && !(datos as AutorizarSalidaDto).nombreVigilanteEntrada?.trim()) throw new BadRequestException('Indica el nombre del vigilante de la sede destino.');
      if (nivel1 && !(datos as AutorizarSalidaDto).propiedadElementos) throw new BadRequestException('Indica la propiedad de los elementos (ATLANTIC o TERCERO).');
      // Datos del FA-F-22 que dejó el nivel 1; sin ellos la aprobación final no puede congelar el acta.
      const guardados = actual.datosSalida as unknown as AutorizarSalidaDto | null;
      if (salida && !guardados?.nombreVigilante) throw new ConflictException('Faltan los datos del acta de salida (vigilante y propiedad). Reinicia la aprobación.');
      const ids = actual.items.map(i => i.idActivo);
      await this.bloquearActivos(tx, ids);
      const esperados = recepcion ? EstadoActivo.EN_TRANSITO : EstadoActivo.RESERVADO_TRASLADO;
      const activos = await tx.activo.findMany({ where: { id: { in: ids }, idSede: actual.idSedeOrigen, estado: { nombreEstado: esperados } } });
      if (activos.length !== ids.length) throw new ConflictException('Alguna unidad cambió de sede o estado. No se modificó el traslado.');
      if ((nivel1 || salida || recepcion) && await tx.sede.count({ where: { id: { in: [actual.idSedeOrigen, actual.idSedeDestino] }, estado: true } }) !== 2) throw new BadRequestException('Las dos sedes deben estar activas.');
      const siguiente = nivel1 ? E.APROBADO_NIVEL_1 : salida ? E.EN_TRANSITO : recepcion ? E.RECIBIDO : accion === 'rechazar' ? E.RECHAZADO : E.CANCELADO;
      const ahora = new Date();
      // Instantánea documental del FA-F-22: se congela en la misma transacción del paso que deja el documento listo.
      let actaSalida: ActaTrasladoSnapshot | undefined, actaEntrada: ActaTrasladoSnapshot | undefined;
      if (salida) {
        const d = guardados!;
        const items = await tx.trasladoItem.findMany({ where: { idTraslado: id }, orderBy: { id: 'asc' }, include: { activo: { include: { tipoActivo: true, categoria: true } } } });
        actaSalida = snapshotSalida({ sedeOrigen: actual.sedeOrigen, sedeDestino: actual.sedeDestino, fecha: ahora, nombreVigilante: d.nombreVigilante, nombreVigilanteEntrada: d.nombreVigilanteEntrada, observaciones: d.observaciones, propiedadElementos: d.propiedadElementos, nombreTercero: d.nombreTercero, items });
      } else if (recepcion) {
        // La sede destino no llena nada: vigilante y observaciones los declaró la sede origen en el nivel 1.
        const salidaCongelada = actual.actaSalida as unknown as ActaTrasladoSnapshot | null;
        actaEntrada = snapshotEntrada({ sedeOrigen: actual.sedeOrigen, sedeDestino: actual.sedeDestino, fecha: ahora, nombreVigilante: salidaCongelada?.vigilanteEntradaPrevisto ?? '', observaciones: salidaCongelada?.observaciones, salida: salidaCongelada });
      }
      // El nivel 1 no mueve equipos: siguen reservados hasta la aprobación final.
      if (!nivel1) {
        const estadoActivo = await tx.estado.findUniqueOrThrow({ where: { nombreEstado: salida ? EstadoActivo.EN_TRANSITO : EstadoActivo.DISPONIBLE } });
        await tx.activo.updateMany({ where: { id: { in: ids } }, data: { idEstado: estadoActivo.id, ...(recepcion ? { idSede: actual.idSedeDestino } : {}) } });
        if (!salida) await tx.trasladoItem.updateMany({ where: { idTraslado: id }, data: { vigente: false } });
      }
      const d1 = nivel1 ? datos as AutorizarSalidaDto : null;
      const actualizado = await tx.trasladoActivo.update({ where: { id }, data: { estado: siguiente,
        ...(nivel1 ? { idAprobadorNivel1: user.id, fechaNivel1: ahora, datosSalida: { nombreVigilante: d1!.nombreVigilante.trim(), nombreVigilanteEntrada: d1!.nombreVigilanteEntrada.trim(), propiedadElementos: d1!.propiedadElementos, nombreTercero: d1!.propiedadElementos === 'TERCERO' ? d1!.nombreTercero?.trim() ?? null : null, observaciones: d1!.observaciones?.trim() || null } }
          : salida ? { idAutoriza: user.id, fechaSalida: ahora, actaSalida: actaSalida as unknown as Prisma.InputJsonValue }
          : recepcion ? { idRecibe: user.id, fechaRecepcion: ahora, actaEntrada: actaEntrada as unknown as Prisma.InputJsonValue }
          : { idCierra: user.id, fechaCierre: ahora, motivoCierre: motivo }) }, include: detalle });
      const vigilante = nivel1 ? { nombreVigilante: d1!.nombreVigilante.trim(), propiedadElementos: d1!.propiedadElementos } : salida ? { nombreVigilante: guardados!.nombreVigilante, propiedadElementos: guardados!.propiedadElementos } : {};
      for (const idActivo of ids) await tx.historialActivo.create({ data: { idActivo, idUsuario: user.id, accion: `TRASLADO_${siguiente}`, codigoOperacion: actual.codigoOperacion, detalles: { idTraslado: id, idSedeOrigen: actual.idSedeOrigen, idSedeDestino: actual.idSedeDestino, motivo: motivo ?? actual.motivo, ...vigilante } } });
      return actualizado;
    });
    await this.notificar(traslado, `TRASLADO_${traslado.estado}`, traslado.estado === EstadoTraslado.EN_TRANSITO ? traslado.idSedeDestino : undefined, traslado.estado === EstadoTraslado.APROBADO_NIVEL_1);
    return presentarTraslado(traslado);
  }
  private async notificar(traslado: { id: number; idSolicitante: number; codigoOperacion: string }, tipo: string, idSede?: number, soloAdmin = false) {
    const aviso = { tipo, titulo: 'Actualización de traslado', mensaje: `${traslado.codigoOperacion}: ${tipo}`, datos: { idTraslado: traslado.id } };
    try {
      await this.avisos.notificarUsuario(traslado.idSolicitante, aviso);
      if (soloAdmin) await this.avisos.notificarRol(RolNombre.ADMIN_ACTIVOS_TI, aviso, { excluirUsuarioId: traslado.idSolicitante });
      if (idSede) {
        await this.avisos.notificarRol(RolNombre.TECNICO_II, aviso, { idSede, excluirUsuarioId: traslado.idSolicitante });
        await this.avisos.notificarRol(RolNombre.ADMIN_ACTIVOS_TI, aviso, { excluirUsuarioId: traslado.idSolicitante });
      }
    } catch { this.logger.error(`No se pudo notificar el traslado ${traslado.id}; la operación ya está confirmada.`); }
  }
}
