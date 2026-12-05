/** Prueba HTTP real en puerto efímero; usar solo tras exportar .env.local. */
import 'reflect-metadata';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { Prisma } from '@prisma/client';
import { randomBytes } from 'node:crypto';
import { Module, ValidationPipe, VersioningType } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD, NestFactory } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import cookieParser from 'cookie-parser';
import { PrismaModule } from '../src/prisma/prisma.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { CommonDomainModule } from '../src/modules/common/common-domain.module';
import { PermisosModule } from '../src/modules/permisos/permisos.module';
import { TrasladosModule } from '../src/modules/traslados/traslados.module';
import { ActivosModule } from '../src/modules/activos/activos.module';
import { DiademasModule } from '../src/modules/diademas/diademas.module';
import { EstadisticasModule } from '../src/modules/estadisticas/estadisticas.module';
import { HistorialActivosModule } from '../src/modules/historial-activos/historial-activos.module';
import { AsignacionesModule } from '../src/modules/asignaciones/asignaciones.module';
import { ReservasActivoModule } from '../src/modules/reservas-activo/reservas-activo.module';
import { MailModule } from '../src/shared/mail/mail.module';
import { JwtStrategy } from '../src/modules/auth/strategies/jwt.strategy';
import { JwtAuthGuard } from '../src/common/guards/jwt-auth.guard';
import { RolesGuard } from '../src/common/guards/roles.guard';
import { AllExceptionsFilter } from '../src/common/filters/all-exceptions.filter';

process.env.NODE_ENV = 'test';
process.env.ACTAS_STORAGE_PATH = `/tmp/assesflow-traslados-storage-${process.pid}`;
process.env.JWT_ACCESS_SECRET = randomBytes(32).toString('hex');
function findPdf(dir: string): string[] { return existsSync(dir) ? readdirSync(dir).flatMap(n => { const f = `${dir}/${n}`; return statSync(f).isDirectory() ? findPdf(f) : n.toLowerCase().endsWith('.pdf') ? [f] : []; }) : []; }
@Module({ imports: [ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }), PrismaModule, CommonDomainModule, PermisosModule, MailModule, TrasladosModule, ActivosModule, DiademasModule, EstadisticasModule, HistorialActivosModule, ReservasActivoModule, AsignacionesModule], providers: [JwtStrategy, { provide: APP_GUARD, useClass: JwtAuthGuard }, { provide: APP_GUARD, useClass: RolesGuard }] })
class VerificacionTrasladosModule {}
async function main() {
 const url = new URL(process.env.DATABASE_URL!);
 assert(url.hostname === '127.0.0.1' && url.port === '5433' && url.pathname === '/asses_flow_local', 'Solo BD local');
 const app = await NestFactory.create(VerificacionTrasladosModule, { logger: false, abortOnError: false });
 app.use(cookieParser()); app.enableVersioning({ type: VersioningType.URI }); app.setGlobalPrefix('api');
 app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }));
 app.useGlobalFilters(new AllExceptionsFilter());
 await app.listen(0, '127.0.0.1');
 const base = await app.getUrl(), db = app.get(PrismaService), tag = `TEST-TR-${Date.now()}`;
 const jwt = new JwtService({ secret: process.env.JWT_ACCESS_SECRET });
 const usuarios: number[] = [], sedes: number[] = [], activos: number[] = [], tipos: number[] = [], traslados: number[] = [];
 const SAL = { nombreVigilante: 'Vigilante Salida', nombreVigilanteEntrada: 'Vigilante Entrada', propiedadElementos: 'ATLANTIC', observaciones: 'Equipos en buen estado' }, ENT = {};
 let categoria = 0;
 let empleado = 0;
 async function request(ruta: string, usuario: number, metodo = 'GET', body?: unknown, esperado = 200) {
  const r = await fetch(`${base}/api/v1${ruta}`, { method: metodo, headers: { Cookie: `aqi_access_token=${jwt.sign({ sub: usuario })}`, 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const data = await r.json(); assert.equal(r.status, esperado, `${metodo} ${ruta}: ${JSON.stringify(data)}`); return data;
 }
async function descargar(ruta: string, usuario: number, esperado = 200) {
  const r = await fetch(`${base}/api/v1${ruta}`, { headers: { Cookie: `aqi_access_token=${jwt.sign({ sub: usuario })}` } });
  const buf = Buffer.from(await r.arrayBuffer()); assert.equal(r.status, esperado, `GET ${ruta}: ${buf.subarray(0, 300).toString()}`); return { r, buf };
 }
 async function usuario(rol: 'TECNICO'|'TECNICO_II'|'ADMIN_ACTIVOS_TI'|'ADMIN_SISTEMA'|'INVITADO', idSede: number | null) {
  const r = await db.rol.findUniqueOrThrow({ where: { nombre: rol } });
  const u = await db.usuarioSistema.create({ data: { email: `${tag}-${usuarios.length}@local.test`, idRol: r.id, idSede } }); usuarios.push(u.id); return u.id;
 }
 try {
  for (let i = 0; i < 3; i++) sedes.push((await db.sede.create({ data: { codigo: `${tag}-${i}`, nombre: `${tag}-${i}` } })).id);
  const [origen, destino, ajena] = sedes;
  const t1 = await usuario('TECNICO', origen), tDestino = await usuario('TECNICO', destino), t2 = await usuario('TECNICO_II', origen), t2Destino = await usuario('TECNICO_II', destino);
  const aa = await usuario('ADMIN_ACTIVOS_TI', null), as = await usuario('ADMIN_SISTEMA', null), invitado = await usuario('INVITADO', null), sinSede = await usuario('TECNICO', null);
  await db.usuarioSedeCobertura.create({ data: { idUsuario: t2, idSede: destino, nivel: 'VER', fechaFin: new Date(Date.now()+3600000) } });
  // El endpoint propio no necesita rol administrador ni acepta consultar otro usuario.
  const propias = await request('/permisos/mias/sedes', t2);
  assert.equal(propias.idUsuario, t2);
  assert.equal(propias.sedePrincipal.id, origen);
  assert.equal(propias.coberturas[0].nivel, 'VER');
  assert.equal(propias.coberturas[0].vigente, true);
  assert.equal((await request(`/permisos/mias/sedes?idUsuario=${aa}`, t2)).idUsuario, t2);
  await request(`/permisos/usuarios/${aa}/sedes`, t2, 'GET', undefined, 403);
  const anonima = await fetch(`${base}/api/v1/permisos/mias/sedes`);
  assert.equal(anonima.status, 401);
  console.log('OK: sedes propias por cookie, sin acceso a otros usuarios ni acceso anónimo.');
  const dia = await db.categoriaActivo.findUniqueOrThrow({ where: { nombreCategoria: 'Diademas' } });
  const yub = await db.categoriaActivo.findUniqueOrThrow({ where: { nombreCategoria: 'YubiKey' } });
  categoria = (await db.categoriaActivo.create({ data: { nombreCategoria: tag } })).id;
  const disponible = await db.estado.findUniqueOrThrow({ where: { nombreEstado: 'DISPONIBLE' } });
  async function equipo(cat: number, idSede: number | null) {
   const tipo = await db.tipoActivo.create({ data: { idCategoriaActivo: cat, identificadorPadre: `${tag}-${tipos.length}`, marca: tag } }); tipos.push(tipo.id);
   const a = await db.activo.create({ data: { numeroActivo: `${tag}-${activos.length}`, idCategoriaActivo: cat, idTipoActivo: tipo.id, idEstado: disponible.id, idSede, fechaIngreso: new Date() } }); activos.push(a.id); return a;
  }
  const dOrigen = await equipo(dia.id, origen), yOrigen = await equipo(yub.id, origen);
  await equipo(dia.id, destino); await equipo(yub.id, destino);
  const gOrigen = await equipo(categoria, origen), gDestino = await equipo(categoria, destino);
  await equipo(categoria, ajena); await equipo(categoria, null);
  assert.equal((await request(`/dispositivos?q=${tag}`, t1)).pagination.total, 1);
  assert.equal((await request(`/dispositivos?q=${tag}&tipoDispositivo=YUBIKEY`, t1)).pagination.total, 1);
  assert.equal((await request(`/dispositivos?q=${tag}&idSede=${destino}`, t1)).pagination.total, 0);
  assert.equal((await request(`/dispositivos?q=${tag}`, t2)).pagination.total, 2);
  assert.equal((await request(`/dispositivos?q=${tag}`, sinSede)).pagination.total, 0);
  assert.equal((await request(`/dispositivos?q=${tag}`, invitado)).pagination.total, 2);
  assert.equal((await request('/dispositivos/estadisticas', t1)).total, 1);
  assert.equal((await request(`/activos?q=${tag}`, t1)).pagination.total, 1);
  assert.equal((await request(`/activos?q=${tag}&sinSede=true`, t1)).pagination.total, 0);
  assert.equal((await request(`/activos?q=${tag}`, aa)).pagination.total, 4);
  const disponibles = await request(`/activos/disponibles?q=${tag}&page=2&limit=1`, t2);
  assert.deepEqual(disponibles.pagination, { page: 2, limit: 1, total: 2, totalPages: 2 });
  assert.equal(disponibles.items.length, 1);
  assert.equal((await request(`/estadisticas/inventario?idCategoriaActivo=${categoria}`, t1)).total, 1);
  assert.equal((await request(`/estadisticas/inventario?idCategoriaActivo=${categoria}`, t2)).total, 2);
  assert.equal((await request(`/estadisticas/dashboard?idCategoriaActivo=${categoria}`, t1)).inventario.total, 1);
  await request(`/dispositivos/${dOrigen.id}`, tDestino, 'GET', undefined, 404);
  await request(`/activos/${gDestino.id}`, t1, 'GET', undefined, 404);
  await request(`/historial-activos/activo/${gDestino.id}`, t1, 'GET', undefined, 404);
  await request(`/reservas-activo/${gDestino.id}`, t1, 'POST', {}, 403);
  const crear = (u: number, ids = [dOrigen.id, yOrigen.id], dest = destino, esperado = 201) => request('/traslados', u, 'POST', { idsActivos: ids, idSedeDestino: dest, motivo: 'Traslado de prueba', ...([t2, t2Destino].includes(u) ? { datosSalida: SAL } : {}) }, esperado);
  await crear(as, undefined, undefined, 403);
  await crear(t2, [gDestino.id], origen, 403); // cobertura VER no permite operar
  let tr = await crear(t1); traslados.push(tr.id);
  const rutaFecha = `/traslados/${tr.id}/actas/fecha`;
  const correccionFecha = { fechaActa: '2026-12-04', nombreVigilante: 'Nuevo vigilante salida', nombreVigilanteEntrada: 'Nuevo vigilante entrada' };
  await request(rutaFecha, aa, 'PATCH', correccionFecha, 409);
  assert.equal((await db.activo.findUniqueOrThrow({ where: { id: dOrigen.id }, include: { estado: true } })).estado.nombreEstado, 'RESERVADO_TRASLADO');
  assert.equal((await request(`/dispositivos/disponibles?q=${tag}`, t1)).pagination.total, 0);
  assert.equal((await request('/dispositivos/estadisticas', t1)).reservadosTraslado, 1);
  await request(`/reservas-activo/${dOrigen.id}`, t1, 'POST', {}, 409);
  await crear(t1, undefined, undefined, 409);
  // FA-F-22: sin salida autorizada no hay acta; el cuerpo de la salida es obligatorio.
  assert.match((await request(`/traslados/${tr.id}/actas/salida/archivo`, t1, 'GET', undefined, 409)).message, /Las actas estarán disponibles cuando se autorice la salida/);
  await request(`/traslados/${tr.id}/aprobar-nivel-1`, t2, 'PATCH', {}, 400);
  await request(`/traslados/${tr.id}/aprobar-nivel-1`, t2, 'PATCH', { nombreVigilante: 'V', nombreVigilanteEntrada: 'W', propiedadElementos: 'TERCERO' }, 400);
  await request(`/traslados/${tr.id}/aprobar-nivel-1`, t2, 'PATCH', { nombreVigilante: 'V', nombreVigilanteEntrada: 'W', propiedadElementos: 'OTRO' }, 400);
  await request(`/traslados/${tr.id}/aprobar-nivel-1`, as, 'PATCH', SAL, 403);
  await request(`/traslados/${tr.id}/aprobar-nivel-1`, t1, 'PATCH', SAL, 403);
  // Salida en dos niveles: TECNICO_II (nivel 1) y luego ADMIN_ACTIVOS_TI (aprobación final).
  await request(`/traslados/${tr.id}/autorizar-salida`, aa, 'PATCH', undefined, 409); // no se salta el nivel 1
  await request(`/traslados/${tr.id}/aprobar-nivel-1`, aa, 'PATCH', SAL, 403); // el admin no da el nivel 1
  assert.equal((await request(`/traslados/${tr.id}/aprobar-nivel-1`, t2, 'PATCH', SAL)).estado, 'APROBADO_NIVEL_1');
  await request(`/traslados/${tr.id}/aprobar-nivel-1`, t2, 'PATCH', SAL, 409); // no se repite
  assert.equal((await db.activo.findUniqueOrThrow({ where: { id: dOrigen.id }, include: { estado: true } })).estado.nombreEstado, 'RESERVADO_TRASLADO', 'el nivel 1 no mueve equipos');
  await request(`/traslados/${tr.id}/actas/salida/archivo`, t1, 'GET', undefined, 409); // aún sin aprobación final
  await request(`/traslados/${tr.id}/autorizar-salida`, t2, 'PATCH', undefined, 403); // el técnico no da la final
  const autorizado = await request(`/traslados/${tr.id}/autorizar-salida`, aa, 'PATCH');
  assert.equal(autorizado.estado, 'EN_TRANSITO');
  assert.equal(autorizado.fechaActa, new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Bogota', dateStyle: 'short' }).format(new Date(autorizado.fechaSalida)));
  await request(rutaFecha, t2, 'PATCH', correccionFecha, 403);
  await request(rutaFecha, as, 'PATCH', correccionFecha, 403);
  await request(rutaFecha, aa, 'PATCH', { ...correccionFecha, fechaActa: '2026-02-30' }, 400);
  await request(rutaFecha, aa, 'PATCH', { ...correccionFecha, nombreVigilante: undefined }, 400);
  await request(rutaFecha, aa, 'PATCH', { ...correccionFecha, nombreVigilanteEntrada: '   ' }, 400);
  assert.deepEqual(await request(rutaFecha, aa, 'PATCH', correccionFecha), { fechaActa: correccionFecha.fechaActa });
  await request(rutaFecha, aa, 'PATCH', correccionFecha);
  const historialFechas = () => db.historialActivo.findMany({ where: { idActivo: dOrigen.id, accion: 'TRASLADO_FECHA_ACTA_MODIFICADA', codigoOperacion: autorizado.codigoOperacion } });
  const registrosFecha = await historialFechas();
  assert.equal(registrosFecha.length, 1);
  assert.equal(registrosFecha[0].idUsuario, aa);
  assert.deepEqual(registrosFecha[0].detalles, {
    idTraslado: tr.id, fechaAnterior: autorizado.fechaActa, ...correccionFecha,
    nombreVigilanteAnterior: SAL.nombreVigilante, nombreVigilanteEntradaAnterior: SAL.nombreVigilanteEntrada,
  });
  const conFechaCorregida = await request(`/traslados/${tr.id}`, t2);
  assert.equal(conFechaCorregida.fechaActa, correccionFecha.fechaActa);
  assert.equal(conFechaCorregida.fechaSalida, autorizado.fechaSalida);
  const dirFirmas = `${process.env.ACTAS_STORAGE_PATH}/firmas/traslados/fijas`;
  assert(existsSync(dirFirmas), 'la carpeta privada de firmas fijas se crea sola');
  assert.match((await request(`/traslados/${tr.id}/actas/salida/archivo`, t1, 'GET', undefined, 409)).message, /firmas fijas/);
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
  writeFileSync(`${dirFirmas}/autorizador.png`, png); writeFileSync(`${dirFirmas}/autorizado.png`, 'no es png');
  assert.match((await request(`/traslados/${tr.id}/actas/salida/archivo`, t1, 'GET', undefined, 409)).message, /autorizado\.png/);
  writeFileSync(`${dirFirmas}/autorizado.png`, png);
  // Nivel 2 puede descargar los dos ejemplares tras la aprobación final.
  const pdfSalida = await descargar(`/traslados/${tr.id}/actas/salida/archivo`, t2);
  assert.equal((pdfSalida.buf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) ?? []).length, 1);
  assert.equal(pdfSalida.r.headers.get('content-type'), 'application/pdf');
  assert.match(pdfSalida.r.headers.get('content-disposition')!, new RegExp(`^attachment; filename="FA-F-22-SALIDA-${tag}-0-MOV-\\d{4}-\\d+\\.pdf"$`));
  assert.equal(pdfSalida.buf.subarray(0, 5).toString(), '%PDF-');
  await descargar(`/traslados/${tr.id}/actas/salida/archivo`, tDestino); // desde la sede destino también
  // La sede origen imprime LAS DOS actas al autorizar la salida, sin esperar la recepción.
  const entradaPrevia = await descargar(`/traslados/${tr.id}/actas/entrada/archivo`, t2);
  assert.equal(entradaPrevia.buf.subarray(0, 5).toString(), '%PDF-');
  assert.match(entradaPrevia.r.headers.get('content-disposition')!, new RegExp(`filename="FA-F-22-ENTRADA-${tag}-1-MOV-`));
  assert.equal((await db.trasladoActivo.findUniqueOrThrow({ where: { id: tr.id } })).actaEntrada, null, 'la entrada provisional no se guarda');
  assert.equal((await request(`/traslados/${tr.id}`, t1)).vigilanteEntradaPrevisto, correccionFecha.nombreVigilanteEntrada);
  await request(`/traslados/${tr.id}/aprobar-nivel-1`, t2, 'PATCH', { nombreVigilante: 'V', nombreVigilanteEntrada: 'W', propiedadElementos: 'ATLANTIC', observaciones: 'x' }, 409);
  assert.deepEqual((await request(`/traslados/${tr.id}`, t1)).actas, { salida: true, entrada: true });
  await descargar(`/traslados/${tr.id}/actas/salida/archivo`, as); // ADMIN_SISTEMA: lectura global + ACTAS_GENERAR
  await descargar(`/traslados/${tr.id}/actas/salida/archivo`, invitado, 403); // INVITADO no tiene ACTAS_GENERAR
  await descargar(`/traslados/${tr.id}/actas/salida/archivo`, sinSede, 404); // sin acceso de lectura al traslado
  assert.equal((await db.activo.findUniqueOrThrow({ where: { id: dOrigen.id } })).idSede, origen);
  await request(`/traslados/${tr.id}/confirmar-recepcion`, t2, 'PATCH', ENT, 403);
  // Recepción simultánea: solo una transición puede confirmar el grupo.
  const respuesta = await Promise.all([0,1].map(() => fetch(`${base}/api/v1/traslados/${tr.id}/confirmar-recepcion`, { method: 'PATCH', headers: { Cookie: `aqi_access_token=${jwt.sign({ sub: t2Destino })}`, 'Content-Type': 'application/json' }, body: JSON.stringify(ENT) })));
  assert.deepEqual(respuesta.map(r=>r.status).sort(), [200,409]);
  assert.equal((await db.activo.findUniqueOrThrow({ where: { id: dOrigen.id } })).idSede, destino);
  assert.equal((await request(`/dispositivos?q=${tag}`, t1)).pagination.total, 0);
  await request(`/dispositivos/${dOrigen.id}`, t1, 'GET', undefined, 404);
  await request(`/historial-activos/activo/${dOrigen.id}`, t1, 'GET', undefined, 404);
  assert.equal((await request(`/traslados/${tr.id}`, t1)).estado, 'RECIBIDO');
  // FA-F-22 de entrada: vigilante propio, elementos congelados de la salida, nada persistido como PDF.
  const guardado = await db.trasladoActivo.findUniqueOrThrow({ where: { id: tr.id } }) as any;
  assert.equal(guardado.actaSalida.nombreVigilante, correccionFecha.nombreVigilante);
  assert.equal(guardado.actaEntrada.nombreVigilante, correccionFecha.nombreVigilanteEntrada);
  assert.equal(guardado.actaSalida.propiedadElementos, 'ATLANTIC'); assert.equal(guardado.actaEntrada.propiedadElementos, 'ATLANTIC');
  assert.deepEqual(guardado.actaEntrada.elementos, guardado.actaSalida.elementos); assert.equal(guardado.actaEntrada.observaciones, 'Equipos en buen estado');
  assert(guardado.actaSalida.elementos.length >= 1);
  const detalleTraslado = await request(`/traslados/${tr.id}`, t1);
  assert.equal(detalleTraslado.fechaActa, correccionFecha.fechaActa);
  await request(rutaFecha, aa, 'PATCH', { fechaActa: '2026-12-05', nombreVigilante: 'Vigilante salida 5', nombreVigilanteEntrada: 'Vigilante entrada 5' });
  const trasCorregirRecepcion = await request(`/traslados/${tr.id}`, t2);
  assert.equal(trasCorregirRecepcion.fechaActa, '2026-12-05');
  assert.equal(trasCorregirRecepcion.vigilanteEntradaPrevisto, 'Vigilante entrada 5');
  assert.equal(trasCorregirRecepcion.fechaRecepcion, detalleTraslado.fechaRecepcion);
  assert.deepEqual(detalleTraslado.actas, { salida: true, entrada: true }); assert(!('actaSalida' in detalleTraslado) && !('actaEntrada' in detalleTraslado));
  const marcaAntes = JSON.stringify(guardado.actaSalida.elementos);
  await db.tipoActivo.updateMany({ where: { id: { in: tipos } }, data: { marca: 'MARCA-CAMBIADA' } }); await db.activo.updateMany({ where: { id: dOrigen.id }, data: { serial: `${tag}-NUEVO` } });
  const entrada = await descargar(`/traslados/${tr.id}/actas/entrada/archivo`, tDestino);
  assert.match(entrada.r.headers.get('content-disposition')!, new RegExp(`filename="FA-F-22-ENTRADA-${tag}-1-MOV-`)); assert.equal(entrada.buf.subarray(0, 5).toString(), '%PDF-');
  assert.equal(JSON.stringify((await db.trasladoActivo.findUniqueOrThrow({ where: { id: tr.id } }) as any).actaSalida.elementos), marcaAntes, 'catálogo cambiado después: el acta histórica no cambia');
  // Un traslado anterior al formato (sin datos) no se completa retroactivamente.
  const respaldo = guardado.actaSalida;
  await db.trasladoActivo.update({ where: { id: tr.id }, data: { actaSalida: Prisma.DbNull } });
  assert.match((await request(`/traslados/${tr.id}/actas/salida/archivo`, t1, 'GET', undefined, 409)).message, /antes del formato FA-F-22/);
  await db.trasladoActivo.update({ where: { id: tr.id }, data: { actaSalida: respaldo } });
  assert.deepEqual(findPdf(process.env.ACTAS_STORAGE_PATH!), [], 'las actas de traslado no se guardan en disco');
  assert.equal(await db.acta.count({ where: { codigoOperacion: guardado.codigoOperacion } }), 0, 'no se registran en el módulo de actas');
  // Rechazo y cancelación liberan unidades sin cambiar de sede.
  tr = await crear(tDestino, [dOrigen.id], origen); traslados.push(tr.id);
  await request(`/traslados/${tr.id}/rechazar`, t2Destino, 'PATCH', { motivo: 'Rechazo de prueba' });
  tr = await crear(tDestino, [dOrigen.id], origen); traslados.push(tr.id);
  await request(`/traslados/${tr.id}/cancelar`, t1, 'PATCH', { motivo: 'No es su solicitud' }, 403);
  await request(`/traslados/${tr.id}/cancelar`, tDestino, 'PATCH', { motivo: 'Cancelación de prueba' });
  // La solicitud creada por nivel 2 queda lista para el administrador, con los datos del acta.
  await request('/traslados', t2, 'POST', { idsActivos: [gOrigen.id], idSedeDestino: destino, motivo: 'Sin datos del acta' }, 400);
  tr = await crear(t2, [gOrigen.id], destino); traslados.push(tr.id);
  assert.equal(tr.estado, 'APROBADO_NIVEL_1');
  assert.equal(tr.idAprobadorNivel1, t2);
  assert(tr.fechaNivel1);
  assert.equal(tr.fechaSalida, null);
  assert.equal((await db.activo.findUniqueOrThrow({ where: { id: gOrigen.id }, include: { estado: true } })).estado.nombreEstado, 'RESERVADO_TRASLADO');
  assert((await request('/traslados?estado=APROBADO_NIVEL_1', aa)).items.some((item: { id: number }) => item.id === tr.id));
  assert.equal(await db.historialActivo.count({ where: { idActivo: gOrigen.id, codigoOperacion: tr.codigoOperacion, accion: 'TRASLADO_APROBADO_NIVEL_1' } }), 1);
  assert(await db.notificacion.findFirst({ where: { tipo: 'TRASLADO_APROBADO_NIVEL_1', idUsuario: aa, datos: { path: ['idTraslado'], equals: tr.id } } }));
  await request(`/traslados/${tr.id}/autorizar-salida`, t2, 'PATCH', undefined, 403);
  assert.equal((await request(`/traslados/${tr.id}/autorizar-salida`, aa, 'PATCH')).estado, 'EN_TRANSITO');
  const salidaNivel2 = await db.trasladoActivo.findUniqueOrThrow({ where: { id: tr.id } });
  assert.equal((salidaNivel2.actaSalida as { nombreVigilante: string }).nombreVigilante, SAL.nombreVigilante);
  // Dos solicitudes concurrentes sobre la misma unidad: solo una gana.
  const carreras = await Promise.all([0,1].map(() => fetch(`${base}/api/v1/traslados`, { method: 'POST', headers: { Cookie: `aqi_access_token=${jwt.sign({ sub: tDestino })}`, 'Content-Type':'application/json' }, body: JSON.stringify({ idsActivos:[dOrigen.id], idSedeDestino:origen, motivo:'Carrera de prueba' }) })));
  assert.deepEqual(carreras.map(r=>r.status).sort(), [201,409]);
  for (const r of carreras) if(r.status===201) { const v=await r.json(); traslados.push(v.id); await request(`/traslados/${v.id}/cancelar`, aa, 'PATCH', { motivo:'Cerrar prueba' }); }
  // Carrera real entre asignación a persona y reserva de traslado.
  empleado = (await db.empleado.create({ data: { identificacion: tag, nombre: tag } })).id;
  await request('/asignaciones', t1, 'POST', { idActivo: dOrigen.id, idEmpleado: empleado }, 403);
  const raceHeaders = { Cookie: `aqi_access_token=${jwt.sign({ sub: tDestino })}`, 'Content-Type': 'application/json' };
  const competencia = await Promise.all([
    fetch(`${base}/api/v1/asignaciones`, { method: 'POST', headers: raceHeaders, body: JSON.stringify({ idActivo: dOrigen.id, idEmpleado: empleado }) }),
    fetch(`${base}/api/v1/traslados`, { method: 'POST', headers: raceHeaders, body: JSON.stringify({ idsActivos: [dOrigen.id], idSedeDestino: origen, motivo: 'Carrera contra asignación' }) }),
  ]);
  assert.equal(competencia.filter(r=>r.status===201).length, 1);
  assert(competencia.filter(r=>r.status!==201).every(r=>[400,409].includes(r.status)));
  if (competencia[1].status===201) { const v=await competencia[1].json(); traslados.push(v.id); await request(`/traslados/${v.id}/cancelar`, aa, 'PATCH', { motivo:'Cerrar prueba' }); }
  // El acceso de cobertura se recalcula sin renovar el JWT.
  await db.usuarioSedeCobertura.updateMany({ where:{ idUsuario:t2 }, data:{ fechaFin:new Date(Date.now()-1000) } });
  // La consulta propia refleja vencimientos sin renovar la sesión.
  assert.equal((await request('/permisos/mias/sedes', t2)).coberturas[0].vigente, false);
  assert.equal((await request(`/activos?q=${tag}`,t2)).pagination.total,1);
  console.log('OK HTTP local: inventario por sede/coberturas, métricas, reservas, salida, recepción completa, rechazo, cancelación y carreras concurrentes.');
 } finally {
  const propios = await db.trasladoActivo.findMany({ where: { codigoOperacion: { startsWith: 'MOV-' }, idSolicitante: { in: usuarios } }, select:{id:true} });
  const ids = propios.map(t=>t.id);
  if(ids.length) await db.notificacion.deleteMany({ where: { OR: ids.map(id=>({ datos:{path:['idTraslado'], equals:id} })) } });
  await db.notificacion.deleteMany({where:{idUsuario:{in:usuarios}}});
  await db.historialActivo.deleteMany({where:{idActivo:{in:activos}}});
  await db.trasladoItem.deleteMany({where:{idTraslado:{in:ids}}});
  await db.trasladoActivo.deleteMany({where:{id:{in:ids}}});
  const asignacionesPrueba = await db.asignacion.findMany({ where: { idActivo: { in: activos } }, select: { id: true } });
  await db.acta.deleteMany({ where: { idAsignacion: { in: asignacionesPrueba.map(a=>a.id) } } });
  await db.asignacion.deleteMany({ where: { idActivo: { in: activos } } });
  if(empleado) await db.empleado.delete({where:{id:empleado}});
  await db.reservaActivo.deleteMany({where:{idActivo:{in:activos}}});
  await db.activo.deleteMany({where:{id:{in:activos}}});
  await db.tipoActivo.deleteMany({where:{id:{in:tipos}}});
  if(categoria) await db.categoriaActivo.delete({where:{id:categoria}});
  await db.usuarioSedeCobertura.deleteMany({where:{idUsuario:{in:usuarios}}});
  await db.usuarioSistema.deleteMany({where:{id:{in:usuarios}}});
  await db.sede.deleteMany({where:{id:{in:sedes}}});
  await app.close();
 }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
