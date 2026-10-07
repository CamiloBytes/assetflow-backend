/**
 * Datos de prueba para "Control de Retirados" (sección 5 del pedido de validación del proyecto):
 * ~10 empleados INACTIVOS cubriendo los distintos casos que esa pantalla necesita poder mostrar:
 *
 *   1. Retirado reciente con diadema pendiente de devolver.
 *   2. Retirado hace mucho tiempo con diadema pendiente (caso crítico).
 *   3. Retirado que YA devolvió su diadema sin novedad (activo vuelve a DISPONIBLE).
 *   4. Retirado que devolvió con daño (activo EN_REVISION + Solicitud BAJA/DESCUENTO generadas).
 *   5. Retirado que NUNCA tuvo una diadema asignada (no debe aparecer como "pendiente").
 *   6. Retirado que devolvió una diadema DISTINTA a la asignada (caso DIADEMA_DIFERENTE completo).
 *   7. Retirado con historial de DOS diademas: una ya devuelta hace tiempo + una actual pendiente.
 *   8. Retirado recién desactivado (ayer) con diadema pendiente.
 *   9. Retirado hace muchísimo tiempo (300+ días) con diadema pendiente (caso extremo).
 *  10. Retirado que era un empleado TEMPORAL (asignación temporal nunca formalizada), pendiente.
 *
 * Reutiliza catálogos reales ya existentes (Area, TipoActivo, CategoriaActivo=Diademas) — NO los
 * duplica. Lo único nuevo que crea son: un Area "QA-TEST - Retirados" (para que estos empleados
 * sean fáciles de filtrar) y los Empleado/Activo/Asignacion/Solicitud/HistorialActivo propios de
 * cada escenario, todos con el prefijo QA-TEST-RET-* (mismo prefijo QA-TEST-* ya mencionado como
 * convención de datos de prueba en scripts/reset-diademas-historicas.ts).
 *
 * Idempotente: correrlo varias veces no duplica nada (upsert por identificación/placa, y salta la
 * creación de asignación+historial+solicitudes de un escenario si ya existe una asignación para
 * ese par empleado+activo).
 *
 * Uso: pnpm exec ts-node scripts/seed-empleados-retirados-prueba.ts
 * Para borrar todo lo que crea este script, ver scripts/limpiar-empleados-retirados-prueba.ts
 */
import { EstadoActivo, EstadoLaboral, PrismaClient, TipoAsignacion } from '@prisma/client';

const prisma = new PrismaClient();
const CATEGORIA_DIADEMA_ID = 1;
const PREFIJO = 'QA-TEST-RET';

function haceDias(dias: number): Date {
  return new Date(Date.now() - dias * 86_400_000);
}

async function obtenerUsuarioSistema(): Promise<number> {
  const usuario = await prisma.usuarioSistema.findFirst({ orderBy: { id: 'asc' } });
  if (!usuario) {
    throw new Error(
      'No hay ningún UsuarioSistema en la base de datos. Corre "pnpm run prisma:seed" primero (crea el admin inicial).',
    );
  }
  return usuario.id;
}

async function obtenerTipoActivoDiadema(): Promise<number> {
  const tipo = await prisma.tipoActivo.findFirst({ where: { idCategoriaActivo: CATEGORIA_DIADEMA_ID } });
  if (!tipo) {
    throw new Error('No hay ningún TipoActivo para la categoría Diademas. Crea al menos uno antes de correr este script.');
  }
  return tipo.id;
}

async function obtenerEstados() {
  const [disponible, asignado, enRevision] = await Promise.all([
    prisma.estado.findUniqueOrThrow({ where: { nombreEstado: EstadoActivo.DISPONIBLE } }),
    prisma.estado.findUniqueOrThrow({ where: { nombreEstado: EstadoActivo.ASIGNADO } }),
    prisma.estado.findUniqueOrThrow({ where: { nombreEstado: EstadoActivo.EN_REVISION } }),
  ]);
  return { disponible: disponible.id, asignado: asignado.id, enRevision: enRevision.id };
}

async function upsertEmpleado(datos: {
  identificacion: string;
  nombre: string;
  idArea: number;
  cargo: string;
  fechaDesactivacion: Date;
  esTemporal?: boolean;
}) {
  return prisma.empleado.upsert({
    where: { identificacion: datos.identificacion },
    update: {
      estadoLaboral: EstadoLaboral.INACTIVO,
      fechaDesactivacion: datos.fechaDesactivacion,
    },
    create: {
      identificacion: datos.identificacion,
      nombre: datos.nombre,
      idArea: datos.idArea,
      cargo: datos.cargo,
      estadoLaboral: EstadoLaboral.INACTIVO,
      fechaDesactivacion: datos.fechaDesactivacion,
      esTemporal: datos.esTemporal ?? false,
      sede: '772',
      ciudad: 'Barranquilla',
    },
  });
}

async function upsertActivo(numeroActivo: string, idTipoActivo: number, idEstado: number) {
  return prisma.activo.upsert({
    where: { numeroActivo },
    update: { idEstado },
    create: {
      numeroActivo,
      idCategoriaActivo: CATEGORIA_DIADEMA_ID,
      idTipoActivo,
      fechaIngreso: haceDias(400),
      valorActivo: 120000,
      idEstado,
    },
  });
}

async function yaExisteAsignacion(idEmpleado: number, idActivo: number): Promise<boolean> {
  const existente = await prisma.asignacion.findFirst({ where: { idEmpleado, idActivo } });
  return !!existente;
}

async function historial(idActivo: number, accion: string, detalles: Record<string, unknown>) {
  await prisma.historialActivo.create({ data: { idActivo, accion, detalles: { origen: 'seed_retirados_prueba', ...detalles } } });
}

async function main() {
  const idUsuarioSistema = await obtenerUsuarioSistema();
  const idTipoActivo = await obtenerTipoActivoDiadema();
  const estados = await obtenerEstados();

  // Area no tiene @unique en "nombre" (schema.prisma), así que no se puede usar upsert() aquí:
  // hay que buscar primero y crear solo si no existe, o cada corrida duplicaría el área.
  const areaExistente = await prisma.area.findFirst({ where: { nombre: 'QA-TEST - Retirados' } });
  const areaFinal = areaExistente ?? (await prisma.area.create({ data: { nombre: 'QA-TEST - Retirados' } }));

  const resumen: Record<string, unknown>[] = [];

  // --- 1. Retirado reciente, diadema pendiente ---
  {
    const emp = await upsertEmpleado({
      identificacion: `${PREFIJO}-001`,
      nombre: 'QA Retirado Uno (pendiente reciente)',
      idArea: areaFinal.id,
      cargo: 'Analista de Operaciones',
      fechaDesactivacion: haceDias(3),
    });
    const activo = await upsertActivo(`${PREFIJO}-DIA-001`, idTipoActivo, estados.asignado);
    if (!(await yaExisteAsignacion(emp.id, activo.id))) {
      await prisma.asignacion.create({
        data: { idActivo: activo.id, idEmpleado: emp.id, fechaAsignacion: haceDias(200) },
      });
      await historial(activo.id, 'ASIGNACION', { idEmpleado: emp.id, escenario: 1 });
    }
    resumen.push({ id: emp.id, identificacion: emp.identificacion, escenario: '1. Retirado reciente, pendiente', diademaPendiente: activo.numeroActivo });
  }

  // --- 2. Retirado hace mucho, diadema pendiente (crítico) ---
  {
    const emp = await upsertEmpleado({
      identificacion: `${PREFIJO}-002`,
      nombre: 'QA Retirado Dos (pendiente crítico, 150 días)',
      idArea: areaFinal.id,
      cargo: 'Asesor de Servicio',
      fechaDesactivacion: haceDias(150),
    });
    const activo = await upsertActivo(`${PREFIJO}-DIA-002`, idTipoActivo, estados.asignado);
    if (!(await yaExisteAsignacion(emp.id, activo.id))) {
      await prisma.asignacion.create({
        data: { idActivo: activo.id, idEmpleado: emp.id, fechaAsignacion: haceDias(400) },
      });
      await historial(activo.id, 'ASIGNACION', { idEmpleado: emp.id, escenario: 2 });
    }
    resumen.push({ id: emp.id, identificacion: emp.identificacion, escenario: '2. Retirado hace 150 días, pendiente (crítico)', diademaPendiente: activo.numeroActivo });
  }

  // --- 3. Retirado que YA devolvió sin novedad ---
  {
    const emp = await upsertEmpleado({
      identificacion: `${PREFIJO}-003`,
      nombre: 'QA Retirado Tres (devolución OK)',
      idArea: areaFinal.id,
      cargo: 'Asesor de Ventas',
      fechaDesactivacion: haceDias(30),
    });
    const activo = await upsertActivo(`${PREFIJO}-DIA-003`, idTipoActivo, estados.disponible);
    if (!(await yaExisteAsignacion(emp.id, activo.id))) {
      await prisma.asignacion.create({
        data: {
          idActivo: activo.id,
          idEmpleado: emp.id,
          fechaAsignacion: haceDias(300),
          fechaDevolucion: haceDias(35),
          estadoAsignacion: 'DEVUELTA',
          estadoDevolucion: 'SIN_NOVEDAD',
          clasificacionObservacion: 'DEVOLUCION_OK',
          idActivoRecibido: activo.id,
          placaCoincide: true,
          diademaFuncional: true,
          observacionesDevolucion: 'Entregada en buen estado al momento del retiro.',
        },
      });
      await historial(activo.id, 'DEVOLUCION', { idEmpleado: emp.id, escenario: 3, clasificacion: 'DEVOLUCION_OK' });
    }
    resumen.push({ id: emp.id, identificacion: emp.identificacion, escenario: '3. Ya devolvió sin novedad (disponible de nuevo)', diademaPendiente: null });
  }

  // --- 4. Retirado que devolvió con daño ---
  {
    const emp = await upsertEmpleado({
      identificacion: `${PREFIJO}-004`,
      nombre: 'QA Retirado Cuatro (devolución con daño)',
      idArea: areaFinal.id,
      cargo: 'Analista de Soporte',
      fechaDesactivacion: haceDias(20),
    });
    const activo = await upsertActivo(`${PREFIJO}-DIA-004`, idTipoActivo, estados.enRevision);
    if (!(await yaExisteAsignacion(emp.id, activo.id))) {
      const asignacion = await prisma.asignacion.create({
        data: {
          idActivo: activo.id,
          idEmpleado: emp.id,
          fechaAsignacion: haceDias(250),
          fechaDevolucion: haceDias(22),
          estadoAsignacion: 'DEVUELTA',
          estadoDevolucion: 'CON_NOVEDAD',
          clasificacionObservacion: 'DANO_FISICO',
          idActivoRecibido: activo.id,
          placaCoincide: true,
          diademaFuncional: false,
          observacionesDevolucion: 'Diadema con micrófono roto al momento del retiro.',
        },
      });
      const solicitudBaja = await prisma.solicitud.create({
        data: {
          idActivo: activo.id,
          idUsuarioSolicita: idUsuarioSistema,
          tipoSolicitud: 'BAJA',
          motivo: 'QA-TEST: devolución con daño físico (micrófono roto) de un empleado retirado.',
          idAsignacionOrigen: asignacion.id,
        },
      });
      const solicitudDescuento = await prisma.solicitud.create({
        data: {
          idActivo: activo.id,
          idUsuarioSolicita: idUsuarioSistema,
          tipoSolicitud: 'DESCUENTO',
          motivo: 'QA-TEST: descuento por daño físico atribuible al empleado retirado.',
          idAsignacionOrigen: asignacion.id,
        },
      });
      await historial(activo.id, 'DEVOLUCION_IRREGULAR_EN_REVISION', {
        escenario: 4,
        clasificacion: 'DANO_FISICO',
        idSolicitudBaja: solicitudBaja.id,
        idSolicitudDescuento: solicitudDescuento.id,
      });
    }
    resumen.push({ id: emp.id, identificacion: emp.identificacion, escenario: '4. Devolvió con daño (EN_REVISION + Solicitud BAJA/DESCUENTO)', diademaPendiente: null });
  }

  // --- 5. Retirado sin ninguna diadema asignada nunca ---
  {
    const emp = await upsertEmpleado({
      identificacion: `${PREFIJO}-005`,
      nombre: 'QA Retirado Cinco (nunca tuvo diadema)',
      idArea: areaFinal.id,
      cargo: 'Auxiliar Administrativo',
      fechaDesactivacion: haceDias(10),
    });
    resumen.push({ id: emp.id, identificacion: emp.identificacion, escenario: '5. Nunca tuvo diadema asignada', diademaPendiente: null });
  }

  // --- 6. Retirado que devolvió una diadema DISTINTA a la asignada ---
  {
    const emp = await upsertEmpleado({
      identificacion: `${PREFIJO}-006`,
      nombre: 'QA Retirado Seis (diadema diferente)',
      idArea: areaFinal.id,
      cargo: 'Asesor Bilingüe',
      fechaDesactivacion: haceDias(15),
    });
    const activoOriginal = await upsertActivo(`${PREFIJO}-DIA-005`, idTipoActivo, estados.enRevision);
    const activoRecibido = await upsertActivo(`${PREFIJO}-DIA-006`, idTipoActivo, estados.enRevision);
    if (!(await yaExisteAsignacion(emp.id, activoOriginal.id))) {
      const asignacion = await prisma.asignacion.create({
        data: {
          idActivo: activoOriginal.id,
          idEmpleado: emp.id,
          fechaAsignacion: haceDias(180),
          fechaDevolucion: haceDias(16),
          estadoAsignacion: 'DEVUELTA',
          estadoDevolucion: 'CON_NOVEDAD',
          clasificacionObservacion: 'DIADEMA_DIFERENTE',
          idActivoRecibido: activoRecibido.id,
          placaCoincide: false,
          diademaFuncional: true,
          observacionesDevolucion: `Entregó la unidad ${activoRecibido.numeroActivo} en vez de la asignada.`,
        },
      });
      const solicitudBaja = await prisma.solicitud.create({
        data: {
          idActivo: activoOriginal.id,
          idUsuarioSolicita: idUsuarioSistema,
          tipoSolicitud: 'BAJA',
          motivo: `QA-TEST: el empleado retirado devolvió "${activoRecibido.numeroActivo}" en vez de la asignada "${activoOriginal.numeroActivo}". Se da de baja la original.`,
          idAsignacionOrigen: asignacion.id,
        },
      });
      const solicitudDescuento = await prisma.solicitud.create({
        data: {
          idActivo: activoOriginal.id,
          idUsuarioSolicita: idUsuarioSistema,
          tipoSolicitud: 'DESCUENTO',
          motivo: 'QA-TEST: descuento por no devolver la unidad originalmente asignada.',
          idAsignacionOrigen: asignacion.id,
        },
      });
      const solicitudRevision = await prisma.solicitud.create({
        data: {
          idActivo: activoRecibido.id,
          idUsuarioSolicita: idUsuarioSistema,
          tipoSolicitud: 'REVISION',
          motivo: `QA-TEST: unidad recibida (${activoRecibido.numeroActivo}) en la devolución del retirado, no era la asignada. Requiere inspección.`,
          idAsignacionOrigen: asignacion.id,
        },
      });
      await historial(activoOriginal.id, 'DEVOLUCION_IRREGULAR_EN_REVISION', {
        escenario: 6,
        clasificacion: 'DIADEMA_DIFERENTE',
        idSolicitudBaja: solicitudBaja.id,
        idSolicitudDescuento: solicitudDescuento.id,
      });
      await historial(activoRecibido.id, 'RECIBIDA_EN_DEVOLUCION_AJENA', { escenario: 6, idSolicitudRevision: solicitudRevision.id });
    }
    resumen.push({
      id: emp.id,
      identificacion: emp.identificacion,
      escenario: '6. Devolvió diadema diferente (original + recibida, ambas EN_REVISION)',
      diademaPendiente: null,
    });
  }

  // --- 7. Retirado con DOS diademas: una ya devuelta hace tiempo + una actual pendiente ---
  {
    const emp = await upsertEmpleado({
      identificacion: `${PREFIJO}-007`,
      nombre: 'QA Retirado Siete (historial de dos diademas)',
      idArea: areaFinal.id,
      cargo: 'Coordinador de Campaña',
      fechaDesactivacion: haceDias(60),
    });
    const activoHistorico = await upsertActivo(`${PREFIJO}-DIA-007`, idTipoActivo, estados.disponible);
    const activoPendiente = await upsertActivo(`${PREFIJO}-DIA-008`, idTipoActivo, estados.asignado);
    if (!(await yaExisteAsignacion(emp.id, activoHistorico.id))) {
      await prisma.asignacion.create({
        data: {
          idActivo: activoHistorico.id,
          idEmpleado: emp.id,
          fechaAsignacion: haceDias(500),
          fechaDevolucion: haceDias(250),
          estadoAsignacion: 'DEVUELTA',
          estadoDevolucion: 'SIN_NOVEDAD',
          clasificacionObservacion: 'DEVOLUCION_OK',
          idActivoRecibido: activoHistorico.id,
          placaCoincide: true,
          diademaFuncional: true,
        },
      });
      await historial(activoHistorico.id, 'DEVOLUCION', { idEmpleado: emp.id, escenario: 7, clasificacion: 'DEVOLUCION_OK' });
    }
    if (!(await yaExisteAsignacion(emp.id, activoPendiente.id))) {
      await prisma.asignacion.create({
        data: { idActivo: activoPendiente.id, idEmpleado: emp.id, fechaAsignacion: haceDias(200) },
      });
      await historial(activoPendiente.id, 'ASIGNACION', { idEmpleado: emp.id, escenario: 7 });
    }
    resumen.push({
      id: emp.id,
      identificacion: emp.identificacion,
      escenario: '7. Historial de 2 diademas (una devuelta hace tiempo, una pendiente hoy)',
      diademaPendiente: activoPendiente.numeroActivo,
    });
  }

  // --- 8. Retirado recién desactivado (ayer), pendiente ---
  {
    const emp = await upsertEmpleado({
      identificacion: `${PREFIJO}-008`,
      nombre: 'QA Retirado Ocho (recién retirado, ayer)',
      idArea: areaFinal.id,
      cargo: 'Asesor de Cobranza',
      fechaDesactivacion: haceDias(1),
    });
    const activo = await upsertActivo(`${PREFIJO}-DIA-009`, idTipoActivo, estados.asignado);
    if (!(await yaExisteAsignacion(emp.id, activo.id))) {
      await prisma.asignacion.create({
        data: { idActivo: activo.id, idEmpleado: emp.id, fechaAsignacion: haceDias(90) },
      });
      await historial(activo.id, 'ASIGNACION', { idEmpleado: emp.id, escenario: 8 });
    }
    resumen.push({ id: emp.id, identificacion: emp.identificacion, escenario: '8. Retirado ayer, pendiente', diademaPendiente: activo.numeroActivo });
  }

  // --- 9. Retirado hace muchísimo tiempo (caso extremo) ---
  {
    const emp = await upsertEmpleado({
      identificacion: `${PREFIJO}-009`,
      nombre: 'QA Retirado Nueve (pendiente extremo, 300+ días)',
      idArea: areaFinal.id,
      cargo: 'Asesor de Retención',
      fechaDesactivacion: haceDias(320),
    });
    const activo = await upsertActivo(`${PREFIJO}-DIA-010`, idTipoActivo, estados.asignado);
    if (!(await yaExisteAsignacion(emp.id, activo.id))) {
      await prisma.asignacion.create({
        data: { idActivo: activo.id, idEmpleado: emp.id, fechaAsignacion: haceDias(600) },
      });
      await historial(activo.id, 'ASIGNACION', { idEmpleado: emp.id, escenario: 9 });
    }
    resumen.push({ id: emp.id, identificacion: emp.identificacion, escenario: '9. Retirado hace 320 días, pendiente (caso extremo)', diademaPendiente: activo.numeroActivo });
  }

  // --- 10. Retirado que era empleado TEMPORAL, asignación temporal nunca formalizada ---
  {
    const emp = await upsertEmpleado({
      identificacion: `${PREFIJO}-010`,
      nombre: 'QA Retirado Diez (temporal nunca formalizado)',
      idArea: areaFinal.id,
      cargo: 'Asesor Temporal',
      fechaDesactivacion: haceDias(45),
      esTemporal: true,
    });
    const activo = await upsertActivo(`${PREFIJO}-DIA-011`, idTipoActivo, estados.asignado);
    if (!(await yaExisteAsignacion(emp.id, activo.id))) {
      await prisma.asignacion.create({
        data: {
          idActivo: activo.id,
          idEmpleado: emp.id,
          fechaAsignacion: haceDias(100),
          tipoAsignacion: TipoAsignacion.TEMPORAL,
          idFormador: idUsuarioSistema,
          nombrePersonaTemporal: emp.nombre,
          identificacionPersonaTemporal: emp.identificacion,
        },
      });
      await historial(activo.id, 'ASIGNACION_TEMPORAL', { idEmpleado: emp.id, escenario: 10 });
    }
    resumen.push({
      id: emp.id,
      identificacion: emp.identificacion,
      escenario: '10. Era temporal, nunca se formalizó, pendiente',
      diademaPendiente: activo.numeroActivo,
    });
  }

  console.log(`\nÁrea de prueba: "${areaFinal.nombre}" (id ${areaFinal.id})`);
  console.log(`Usuario del sistema usado para Solicitudes/formador: id ${idUsuarioSistema}\n`);
  console.log('Resumen de los 10 empleados retirados de prueba:\n');
  console.table(resumen);
  console.log(
    '\nPara borrar todo lo que crea este script, corre: pnpm exec ts-node scripts/limpiar-empleados-retirados-prueba.ts',
  );
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
