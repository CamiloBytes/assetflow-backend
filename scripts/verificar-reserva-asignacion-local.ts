/**
 * Carrera real reserva vs asignación en PostgreSQL local; usar solo tras exportar .env.local.
 * El técnico A pasa la comprobación temprana y otro técnico B reserva el activo antes de que A lo
 * reclame. Esperado: A recibe 409 ACTIVO_RESERVADO, el activo sigue DISPONIBLE (reversión real de la
 * transacción) y la reserva de B queda intacta. Se repite para el cambio de activo.
 */
import 'reflect-metadata';
import assert from 'node:assert/strict';
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { PrismaModule } from '../src/prisma/prisma.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { CommonDomainModule } from '../src/modules/common/common-domain.module';
import { PermisosModule } from '../src/modules/permisos/permisos.module';
import { ActivosModule } from '../src/modules/activos/activos.module';
import { AsignacionesModule } from '../src/modules/asignaciones/asignaciones.module';
import { AsignacionesService } from '../src/modules/asignaciones/asignaciones.service';
import { ReservasActivoModule } from '../src/modules/reservas-activo/reservas-activo.module';
import { ReservasActivoService } from '../src/modules/reservas-activo/reservas-activo.service';
import { MailModule } from '../src/shared/mail/mail.module';

process.env.NODE_ENV = 'test';

@Module({ imports: [ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }), PrismaModule, CommonDomainModule, PermisosModule, MailModule, ActivosModule, ReservasActivoModule, AsignacionesModule] })
class VerificacionReservaModule {}

async function main() {
  const url = new URL(process.env.DATABASE_URL!);
  assert(url.hostname === '127.0.0.1' && url.port === '5433' && url.pathname === '/asses_flow_local', 'Solo BD local');
  const app = await NestFactory.createApplicationContext(VerificacionReservaModule, { logger: false, abortOnError: false });
  const db = app.get(PrismaService), asignaciones = app.get(AsignacionesService), reservas = app.get(ReservasActivoService);
  const tag = `TEST-RES-${Date.now()}`;
  const usuarios: number[] = [], activos: number[] = [], tipos: number[] = [];
  let sede = 0, categoria = 0, empleado = 0;
  try {
    const rol = await db.rol.findUniqueOrThrow({ where: { nombre: 'ADMIN_ACTIVOS_TI' } });
    const crearUsuario = async (n: string) => { const u = await db.usuarioSistema.create({ data: { email: `${tag}-${n}@local.test`, idRol: rol.id } }); usuarios.push(u.id); return u.id; };
    const [a, b] = [await crearUsuario('a'), await crearUsuario('b')];
    sede = (await db.sede.create({ data: { codigo: tag, nombre: tag } })).id;
    categoria = (await db.categoriaActivo.create({ data: { nombreCategoria: tag } })).id;
    empleado = (await db.empleado.create({ data: { identificacion: tag, nombre: tag } })).id;
    const disponible = await db.estado.findUniqueOrThrow({ where: { nombreEstado: 'DISPONIBLE' } });
    const asignado = await db.estado.findUniqueOrThrow({ where: { nombreEstado: 'ASIGNADO' } });
    const equipo = async () => {
      const tipo = await db.tipoActivo.create({ data: { idCategoriaActivo: categoria, identificadorPadre: `${tag}-${tipos.length}`, marca: tag } }); tipos.push(tipo.id);
      const act = await db.activo.create({ data: { numeroActivo: `${tag}-${activos.length}`, idCategoriaActivo: categoria, idTipoActivo: tipo.id, idEstado: disponible.id, idSede: sede, fechaIngreso: new Date() } });
      activos.push(act.id); return act;
    };

    // B reserva el activo justo después de la comprobación temprana de A (la que corre sin transacción).
    const original = reservas.exigirLibrePara.bind(reservas);
    let idObjetivo = 0, inyectado = false;
    reservas.exigirLibrePara = (async (idActivo: number, idUsuario: number, cliente?: any) => {
      await original(idActivo, idUsuario, cliente);
      if (!cliente && idActivo === idObjetivo && !inyectado) {
        inyectado = true;
        await reservas.reservar(idActivo, b);
      }
    }) as typeof reservas.exigirLibrePara;

    async function verificarConflicto(etiqueta: string, id: number, ejecutar: () => Promise<unknown>) {
      idObjetivo = id; inyectado = false;
      await assert.rejects(ejecutar, (e: any) => e?.getStatus?.() === 409 && e.getResponse?.().code === 'ACTIVO_RESERVADO', `${etiqueta}: debía responder 409 ACTIVO_RESERVADO`);
      assert(inyectado, `${etiqueta}: la carrera no se inyectó`);
      const act = await db.activo.findUniqueOrThrow({ where: { id } });
      assert.equal(act.idEstado, disponible.id, `${etiqueta}: el estado debía revertirse a DISPONIBLE`);
      assert.equal(await db.asignacion.count({ where: { idActivo: id } }), 0, `${etiqueta}: no debía crearse asignación`);
      const reserva = await db.reservaActivo.findUnique({ where: { idActivo: id } });
      assert.equal(reserva?.idUsuario, b, `${etiqueta}: la reserva de B debía seguir vigente`);
      console.log(`OK ${etiqueta}: 409, reversión del estado y reserva ajena intacta.`);
    }

    // Asignar
    const uno = await equipo();
    await verificarConflicto('asignar', uno.id, () => asignaciones.asignar({ idActivo: uno.id, idEmpleado: empleado } as any, a));

    // Cambio: el activo nuevo recibe la reserva ajena después de la comprobación temprana.
    const viejo = await equipo(), nuevo = await equipo();
    idObjetivo = 0; // sin inyección mientras se prepara la asignación a cambiar
    await asignaciones.asignar({ idActivo: viejo.id, idEmpleado: empleado } as any, a);
    const asignacion = await db.asignacion.findFirstOrThrow({ where: { idActivo: viejo.id, fechaDevolucion: null } });
    assert.equal((await db.activo.findUniqueOrThrow({ where: { id: viejo.id } })).idEstado, asignado.id);
    await verificarConflicto('cambio', nuevo.id, () => asignaciones.cambiar(asignacion.id, { idActivoNuevo: nuevo.id, devolucion: { funcional: true, danioFisico: false, placaVisible: true, numeroPlaca: viejo.numeroActivo } } as any, a, 'ADMIN_ACTIVOS_TI' as any));
    // El retiro del activo viejo no debe haber quedado a medias.
    assert.equal(await db.asignacion.count({ where: { id: asignacion.id, fechaDevolucion: null } }), 1, 'cambio: la asignación original debía seguir abierta');

    reservas.exigirLibrePara = original;
    console.log('OK local: la relectura bajo bloqueo protege la reserva ajena en asignar y cambiar.');
  } finally {
    await db.reservaActivo.deleteMany({ where: { idActivo: { in: activos } } });
    await db.historialActivo.deleteMany({ where: { idActivo: { in: activos } } });
    const as = await db.asignacion.findMany({ where: { idActivo: { in: activos } }, select: { id: true } });
    await db.acta.deleteMany({ where: { idAsignacion: { in: as.map(x => x.id) } } });
    await db.asignacion.deleteMany({ where: { idActivo: { in: activos } } });
    await db.activo.deleteMany({ where: { id: { in: activos } } });
    await db.tipoActivo.deleteMany({ where: { id: { in: tipos } } });
    if (empleado) await db.empleado.delete({ where: { id: empleado } });
    if (categoria) await db.categoriaActivo.delete({ where: { id: categoria } });
    await db.notificacion.deleteMany({ where: { idUsuario: { in: usuarios } } });
    await db.usuarioSistema.deleteMany({ where: { id: { in: usuarios } } });
    if (sede) await db.sede.delete({ where: { id: sede } });
    await app.close();
  }
}
main().catch(e => { console.error(e); process.exitCode = 1; });
