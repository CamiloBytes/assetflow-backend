import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { EstadoActivo, EstadoTraslado, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { RolNombre } from '../../common/enums/rol.enum';
import { SedesAccesoService, exigirSedeEditable } from '../permisos/sedes-acceso.service';
import { ConsecutivoOperacionService } from '../common/services/consecutivo-operacion.service';
import { NotificacionesService } from '../notificaciones/notificaciones.service';
import { AutorizarSalidaDto, CambiarFechaActaTrasladoDto, CrearTrasladoDto, ListarTrasladosDto } from './dto/traslados.dto';
import { esFechaActa, leerActaTraslado, leerDatosSalida } from './actas/acta-traslado.validacion';
import { fechaDocumental } from './actas/acta-traslado.layout';
import { snapshotEntrada, snapshotSalida } from './actas/acta-traslado.snapshot';
import type { ActaTrasladoSnapshot } from './actas/acta-traslado.types';
import { paginarConsulta } from '../../common/pagination/paginacion.util';

const detalle = { items: { orderBy: { id: 'asc' } }, sedeOrigen: true, sedeDestino: true } satisfies Prisma.TrasladoActivoInclude;

/** Expone los metadatos del FA-F-22 sin enviar las instantáneas. */
export function presentarTraslado<T extends { actaSalida?: unknown; actaEntrada?: unknown; datosSalida?: unknown }>(t: T) {
  const { actaSalida, actaEntrada, datosSalida, ...resto } = t;
  const salida = leerActaTraslado(actaSalida, 'SALIDA');
  const previsto = salida?.vigilanteEntradaPrevisto ?? leerDatosSalida(datosSalida)?.nombreVigilanteEntrada ?? null;
  // Ambas se descargan desde la salida (la entrada sale en blanco hasta recibir); sin datos de salida no hay acta.
  return { ...resto, vigilanteEntradaPrevisto: previsto, fechaActa: salida ? fechaDocumental(salida) : null,
    actas: { salida: actaSalida != null, entrada: actaSalida != null || actaEntrada != null } };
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
  private async obtenerParaActualizar(tx: Prisma.TransactionClient, id: number) {
    await tx.$queryRaw`SELECT id FROM traslados_activos WHERE id = ${id} FOR UPDATE`;
    const traslado = await tx.trasladoActivo.findUnique({ where: { id }, include: detalle });
    if (!traslado) throw new NotFoundException('Traslado no encontrado');
    return traslado;
  }

  async cambiarFechaActa(id: number, datos: CambiarFechaActaTrasladoDto, user: AuthenticatedUser) {
    if (user.rol !== RolNombre.ADMIN_ACTIVOS_TI) throw new ForbiddenException('Solo el administrador de activos TI puede modificar la fecha del acta.');
    const dto = plainToInstance(CambiarFechaActaTrasladoDto, datos ?? {});
    const { fechaActa, nombreVigilante, nombreVigilanteEntrada } = dto;
    if (!esFechaActa(fechaActa)) throw new BadRequestException('Ingresa una fecha válida en formato AAAA-MM-DD.');
    if (validateSync(dto).length) throw new BadRequestException('Ingresa el nombre del vigilante de salida y el de entrada.');
    return this.ejecutar(async tx => {
      const traslado = await this.obtenerParaActualizar(tx, id);
      await this.editable(user, traslado.idSedeOrigen, true);
      const acta = leerActaTraslado(traslado.actaSalida, 'SALIDA');
      if (!acta || !traslado.fechaSalida || (traslado.estado !== EstadoTraslado.EN_TRANSITO && traslado.estado !== EstadoTraslado.RECIBIDO)) {
        throw new ConflictException('El traslado debe tener un acta de salida generada para modificar su fecha.');
      }
      const fechaAnterior = fechaDocumental(acta);
      if (fechaActa === fechaAnterior) return { fechaActa };

      await tx.trasladoActivo.update({
        where: { id },
        data: { actaSalida: { ...acta, fechaActa, nombreVigilante, vigilanteEntradaPrevisto: nombreVigilanteEntrada } },
      });
      await tx.historialActivo.createMany({ data: traslado.items.map(({ idActivo }) => ({
        idActivo, idUsuario: user.id, accion: 'TRASLADO_FECHA_ACTA_MODIFICADA', codigoOperacion: traslado.codigoOperacion,
        detalles: {
          idTraslado: id, fechaAnterior, fechaActa, nombreVigilante, nombreVigilanteEntrada,
          nombreVigilanteAnterior: acta.nombreVigilante,
          nombreVigilanteEntradaAnterior: acta.vigilanteEntradaPrevisto ?? null,
        },
      })) });
      return { fechaActa };
    });
  }
  private validarDatosSalida(datos?: AutorizarSalidaDto) {
    const dto = plainToInstance(AutorizarSalidaDto, datos ?? {});
    const declarados = validateSync(dto).length ? null : leerDatosSalida(dto);
    if (!declarados) {
      throw new BadRequestException('Completa los datos del acta de salida, incluidos los nombres de los vigilantes.');
    }
    return declarados;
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
      const datosSalida = user.rol === RolNombre.TECNICO_II ? this.validarDatosSalida(dto.datosSalida) : null;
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
      const creado = await tx.trasladoActivo.create({
        data: {
          codigoOperacion, idSedeOrigen: origen, idSedeDestino: dto.idSedeDestino, motivo: dto.motivo, idSolicitante: user.id,
          ...(datosSalida ? {
            estado: EstadoTraslado.APROBADO_NIVEL_1, idAprobadorNivel1: user.id, fechaNivel1: new Date(), datosSalida: { ...datosSalida },
          } : {}),
          items: { create: activos.map(a => ({ idActivo: a.id, numeroActivo: a.numeroActivo, serial: a.serial })) },
        },
        include: detalle,
      });
      const resultado = await tx.activo.updateMany({ where: { id: { in: ids }, idSede: origen, estado: { nombreEstado: EstadoActivo.DISPONIBLE } }, data: { idEstado: reservado.id } });
      if (resultado.count !== ids.length) throw new ConflictException('Los equipos cambiaron de estado.');
      await tx.reservaActivo.deleteMany({ where: { idActivo: { in: ids } } });
      const historial = activos.map(activo => ({
        idActivo: activo.id, idUsuario: user.id, codigoOperacion,
        detalles: { idTraslado: creado.id, idSedeOrigen: origen, idSedeDestino: dto.idSedeDestino, motivo: dto.motivo },
      }));
      await tx.historialActivo.createMany({
        data: historial.flatMap(registro => {
          const solicitado = { ...registro, accion: 'TRASLADO_SOLICITADO' };
          if (!datosSalida) return [solicitado];
          return [solicitado, {
            ...registro,
            accion: 'TRASLADO_APROBADO_NIVEL_1',
            detalles: { ...registro.detalles, automatico: true, nombreVigilante: datosSalida.nombreVigilante, propiedadElementos: datosSalida.propiedadElementos },
          }];
        }),
      });
      return creado;
    });
    if (traslado.estado === EstadoTraslado.APROBADO_NIVEL_1) {
      await this.notificar(traslado, 'TRASLADO_APROBADO_NIVEL_1', undefined, true);
    } else {
      await this.notificar(traslado, 'TRASLADO_SOLICITADO', traslado.idSedeOrigen);
    }
    return presentarTraslado(traslado);
  }

  /**
   * Transiciones. La SALIDA tiene dos niveles: `nivel1` (TECNICO_II de la sede origen, otra persona que el
   * solicitante de nivel 1; captura los datos del FA-F-22) y `salida` (aprobación final, solo ADMIN_ACTIVOS_TI). La
   * recepción es de un solo paso (TECNICO_II de la sede destino).
   */
  async resolver(id: number, accion: 'nivel1' | 'salida' | 'recepcion' | 'rechazar' | 'cancelar', user: AuthenticatedUser, motivo?: string, datos?: AutorizarSalidaDto) {
    const E = EstadoTraslado;
    const traslado = await this.ejecutar(async tx => {
      const actual = await this.obtenerParaActualizar(tx, id);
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
      const declarados = nivel1 ? this.validarDatosSalida(datos) : null;
      const guardados = leerDatosSalida(actual.datosSalida);
      if (salida && !guardados) {
        throw new ConflictException('Faltan los datos del acta de salida (vigilante y propiedad). Reinicia la aprobación.');
      }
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
        const salidaCongelada = leerActaTraslado(actual.actaSalida, 'SALIDA');
        actaEntrada = snapshotEntrada({ sedeOrigen: actual.sedeOrigen, sedeDestino: actual.sedeDestino, fecha: ahora, nombreVigilante: salidaCongelada?.vigilanteEntradaPrevisto ?? '', observaciones: salidaCongelada?.observaciones, salida: salidaCongelada });
      }
      // El nivel 1 no mueve equipos: siguen reservados hasta la aprobación final.
      if (!nivel1) {
        const estadoActivo = await tx.estado.findUniqueOrThrow({ where: { nombreEstado: salida ? EstadoActivo.EN_TRANSITO : EstadoActivo.DISPONIBLE } });
        await tx.activo.updateMany({ where: { id: { in: ids } }, data: { idEstado: estadoActivo.id, ...(recepcion ? { idSede: actual.idSedeDestino } : {}) } });
        if (!salida) await tx.trasladoItem.updateMany({ where: { idTraslado: id }, data: { vigente: false } });
      }
      const actualizado = await tx.trasladoActivo.update({ where: { id }, data: { estado: siguiente,
        ...(declarados ? { idAprobadorNivel1: user.id, fechaNivel1: ahora, datosSalida: { ...declarados } }
          : salida ? { idAutoriza: user.id, fechaSalida: ahora, actaSalida: actaSalida }
          : recepcion ? { idRecibe: user.id, fechaRecepcion: ahora, actaEntrada: actaEntrada }
          : { idCierra: user.id, fechaCierre: ahora, motivoCierre: motivo }) }, include: detalle });
      const datosHistorial = declarados ?? (salida ? guardados : null);
      const vigilante = datosHistorial
        ? { nombreVigilante: datosHistorial.nombreVigilante, propiedadElementos: datosHistorial.propiedadElementos }
        : {};
      await tx.historialActivo.createMany({
        data: ids.map(idActivo => ({
          idActivo, idUsuario: user.id, accion: `TRASLADO_${siguiente}`, codigoOperacion: actual.codigoOperacion,
          detalles: {
            idTraslado: id, idSedeOrigen: actual.idSedeOrigen, idSedeDestino: actual.idSedeDestino,
            motivo: motivo ?? actual.motivo, ...vigilante,
          },
        })),
      });
      return actualizado;
    });
    await this.notificar(traslado, `TRASLADO_${traslado.estado}`, traslado.estado === EstadoTraslado.EN_TRANSITO ? traslado.idSedeDestino : undefined, traslado.estado === EstadoTraslado.APROBADO_NIVEL_1);
    return presentarTraslado(traslado);
  }
  private async notificar(traslado: { id: number; idSolicitante: number; codigoOperacion: string }, tipo: string, idSede?: number, soloAdmin = false) {
    const aviso = { tipo, titulo: 'Actualización de traslado', mensaje: `${traslado.codigoOperacion}: ${tipo}`, datos: { idTraslado: traslado.id } };
    const opciones = { excluirUsuarioId: traslado.idSolicitante };
    const envios = [
      { destino: `usuario ${traslado.idSolicitante}`, enviar: () => this.avisos.notificarUsuario(traslado.idSolicitante, aviso) },
    ];
    if (idSede) {
      envios.push({
        destino: `TECNICO_II sede ${idSede}`,
        enviar: () => this.avisos.notificarRol(RolNombre.TECNICO_II, aviso, { ...opciones, idSede }),
      });
    }
    if (soloAdmin || idSede) {
      envios.push({
        destino: 'ADMIN_ACTIVOS_TI',
        enviar: () => this.avisos.notificarRol(RolNombre.ADMIN_ACTIVOS_TI, aviso, opciones),
      });
    }
    const resultados = await Promise.allSettled(envios.map(async envio => envio.enviar()));
    resultados.forEach((resultado, i) => {
      if (resultado.status === 'rejected') {
        this.logger.error(`No se pudo notificar el traslado ${traslado.id} a ${envios[i].destino}; la operación ya está confirmada.`);
      }
    });
  }
}
