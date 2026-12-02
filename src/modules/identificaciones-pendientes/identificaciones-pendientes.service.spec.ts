import { BadRequestException, NotFoundException } from '@nestjs/common';
import { IdentificacionesPendientesService, PLAZO_IDENTIFICACION_DIAS } from './identificaciones-pendientes.service';

/** Fake Prisma en memoria con lo que usan abrirTx/confirmar/descartar/obtener/avisarVencidas. */
class FakePrisma {
  identificaciones = new Map<number, any>();
  activos = new Map<number, any>();
  asignaciones = new Map<number, any>();
  historial: any[] = [];
  private nextId = 1;

  identificacionPendiente = {
    create: async ({ data }: any) => {
      const i = { id: this.nextId++, estado: 'PENDIENTE', fechaRecepcion: new Date(), ...data };
      this.identificaciones.set(i.id, i);
      return i;
    },
    findUnique: async ({ where, include }: any) => {
      const i = this.identificaciones.get(where.id);
      if (!i) return null;
      const salida: any = { ...i };
      if (include?.asignacionOrigen) salida.asignacionOrigen = this.asignaciones.get(i.idAsignacionOrigen);
      if (include?.activoEsperado) salida.activoEsperado = this.conRelaciones(this.activos.get(i.idActivoEsperado));
      if (include?.empleadoEntrega) salida.empleadoEntrega = { id: i.idEmpleadoEntrega, nombre: 'Empleado 1', identificacion: '1001' };
      if (include?.usuarioRecibe) salida.usuarioRecibe = { id: i.idUsuarioRecibe, nombre: 'Técnico' };
      if (include?.usuarioResuelve) salida.usuarioResuelve = i.idUsuarioResuelve ? { id: i.idUsuarioResuelve, nombre: 'Admin' } : null;
      return salida;
    },
    update: async ({ where, data }: any) => Object.assign(this.identificaciones.get(where.id), data),
    findMany: async ({ where }: any) =>
      [...this.identificaciones.values()]
        .filter((i) => i.estado === where.estado && i.fechaLimite < where.fechaLimite.lt)
        .map((i) => ({ activoEsperado: { idSede: this.activos.get(i.idActivoEsperado)?.idSede ?? null } })),
  };

  activo = {
    findUnique: async ({ where }: any) => {
      const a = this.activos.get(where.id);
      return a ? { idSede: a.idSede ?? null } : null;
    },
    findMany: async ({ where }: any) => {
      let lista = [...this.activos.values()];
      if (where.serial) lista = lista.filter((a) => a.serial && a.serial.toLowerCase() === where.serial.equals.toLowerCase());
      if (where.idTipoActivo !== undefined) lista = lista.filter((a) => a.idTipoActivo === where.idTipoActivo && ['EN_REVISION', 'DISPONIBLE'].includes(a.estadoNombre));
      return lista.filter((a) => a.id !== where.id.not).map((a) => this.conRelaciones(a));
    },
  };

  historialActivo = {
    create: async ({ data }: any) => {
      this.historial.push(data);
      return data;
    },
  };

  async $transaction(cb: (tx: this) => Promise<any>) {
    return cb(this);
  }

  private conRelaciones(a: any) {
    return { ...a, tipoActivo: { marca: 'Jabra', modelo: 'Evolve' }, estado: { nombreEstado: a.estadoNombre } };
  }

  seedActivo(id: number, numeroActivo: string, over: Partial<any> = {}) {
    this.activos.set(id, { id, numeroActivo, serial: null, idTipoActivo: 1, estadoNombre: 'EN_REVISION', ...over });
  }

  seedAsignacion(id: number, funcional: boolean, danioFisico = false) {
    this.asignaciones.set(id, { id, checklistDevolucion: { version: 2, respuestas: { funcionalEfectivo: funcional, danioFisico }, decision: {} } });
  }
}

function crear(prisma: FakePrisma) {
  const notificaciones = { notificarRol: jest.fn() };
  const solicitudes = {
    crearReplaqueteoPendienteTx: jest.fn(async () => ({ id: 900 })),
    crearParaTx: jest.fn(async (_tx: any, data: any) => ({ id: 800, ...data })),
  };
  const service = new IdentificacionesPendientesService(prisma as any, notificaciones as any, solicitudes as any, { accesoDe: jest.fn().mockResolvedValue({ todas: true, editar: [], ver: [] }) } as any);
  return { service, notificaciones, solicitudes };
}

const abrir = (service: IdentificacionesPendientesService, prisma: FakePrisma, over: Partial<any> = {}) =>
  service.abrirTx(prisma as any, {
    idAsignacionOrigen: 10,
    activoEsperado: { id: 1, numeroActivo: 'DIA-001', serial: null },
    idEmpleadoEntrega: 100,
    descripcion: 'Diadema negra sin placa',
    serialObservado: null,
    observacionTecnico: null,
    evidencia: 'NO_CONCLUYENTE' as any,
    usuarioId: 7,
    codigoOperacion: 'MOV-2026-000001',
    ...over,
  });

const dto = { observaciones: 'Se comparó con el inventario del área' };

describe('IdentificacionesPendientesService.abrirTx', () => {
  it('guarda lo observado de la unidad que llegó, con su plazo, y avisa a los validadores', async () => {
    const prisma = new FakePrisma();
    const { service, notificaciones } = crear(prisma);
    const antes = Date.now();

    const i = await abrir(service, prisma, { serialObservado: 'SN-777' });

    expect(i).toMatchObject({ estado: 'PENDIENTE', descripcion: 'Diadema negra sin placa', serialObservado: 'SN-777', idUsuarioRecibe: 7 });
    const dias = (i.fechaLimite.getTime() - antes) / 86_400_000;
    expect(dias).toBeGreaterThan(PLAZO_IDENTIFICACION_DIAS - 0.01);
    expect(dias).toBeLessThan(PLAZO_IDENTIFICACION_DIAS + 0.01);
    expect(prisma.historial[0]).toMatchObject({ idActivo: 1, accion: 'DEVOLUCION_SIN_IDENTIFICAR' });
    expect(notificaciones.notificarRol).toHaveBeenCalledWith('ADMIN_ACTIVOS_TI', expect.objectContaining({ tipo: 'IDENTIFICACION_PENDIENTE' }));
    expect(notificaciones.notificarRol).toHaveBeenCalledWith('TECNICO_II', expect.objectContaining({ tipo: 'IDENTIFICACION_PENDIENTE' }), { idSede: null });
  });

  it('con serial que no coincide y sin descripción, arma una descripción que dice por qué', async () => {
    const prisma = new FakePrisma();
    const { service } = crear(prisma);

    const i = await abrir(service, prisma, {
      descripcion: null,
      serialObservado: 'SN-ZZZ',
      activoEsperado: { id: 1, numeroActivo: 'DIA-001', serial: 'SN-AAA' },
      evidencia: 'SERIAL_NO_COINCIDE',
    });

    expect(i.descripcion).toContain('SN-ZZZ');
    expect(i.descripcion).toContain('SN-AAA');
    expect(i.evidencia).toBe('SERIAL_NO_COINCIDE');
  });
});

describe('IdentificacionesPendientesService.confirmar / descartar', () => {
  async function conIdentificacion(funcional: boolean, danioFisico = false) {
    const prisma = new FakePrisma();
    prisma.seedActivo(1, 'DIA-001');
    prisma.seedAsignacion(10, funcional, danioFisico);
    const ctx = crear(prisma);
    const ident = await abrir(ctx.service, prisma);
    jest.spyOn(ctx.service, 'obtener').mockResolvedValue({} as any);
    return { prisma, ...ctx, ident };
  }

  it('confirmar una unidad que FUNCIONA -> queda pendiente su placa (solicitud REPLAQUETEO), sin baja ni descuento', async () => {
    const { prisma, service, solicitudes, ident } = await conIdentificacion(true);

    await service.confirmar(ident.id, dto, 9);

    expect(prisma.identificaciones.get(ident.id)).toMatchObject({ estado: 'CONFIRMADA', idUsuarioResuelve: 9 });
    expect(solicitudes.crearReplaqueteoPendienteTx).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ idActivo: 1, placaAnterior: 'DIA-001', idAsignacionOrigen: 10 }),
    );
    expect(solicitudes.crearParaTx).not.toHaveBeenCalled();
    expect(prisma.historial.at(-1)).toMatchObject({ idActivo: 1, accion: 'IDENTIFICACION_CONFIRMADA' });
  });

  it.each([
    [false, ['BAJA']],
    [true, ['BAJA', 'DESCUENTO']],
  ])('confirmar una unidad no funcional con daño físico %s genera %j', async (danioFisico, tipos) => {
    const { service, solicitudes, ident } = await conIdentificacion(false, danioFisico);

    await service.confirmar(ident.id, dto, 9);

    expect(solicitudes.crearReplaqueteoPendienteTx).not.toHaveBeenCalled();
    expect(solicitudes.crearParaTx.mock.calls.map((c: any[]) => c[1].tipoSolicitud)).toEqual(tipos);
    // Con el rol TECNICO_II quedan en "primer nivel automático", no aprobadas.
    expect(solicitudes.crearParaTx.mock.calls.every((c: any[]) => c[2] === 'TECNICO_II')).toBe(true);
    expect(solicitudes.crearParaTx.mock.calls[0][1]).toMatchObject({ idActivo: 1, idAsignacionOrigen: 10 });
  });

  it('descartar genera solo baja aunque se haya observado daño en la unidad sin identificar', async () => {
    const { prisma, service, solicitudes, ident } = await conIdentificacion(false, true);

    await service.descartar(ident.id, dto, 9);

    expect(prisma.identificaciones.get(ident.id)).toMatchObject({ estado: 'DESCARTADA', idUsuarioResuelve: 9 });
    expect(solicitudes.crearParaTx.mock.calls.map((c: any[]) => c[1].tipoSolicitud)).toEqual(['BAJA']);
    expect(solicitudes.crearReplaqueteoPendienteTx).not.toHaveBeenCalled();
    expect(prisma.historial.at(-1)).toMatchObject({ accion: 'IDENTIFICACION_DESCARTADA' });
  });

  it('una identificación ya resuelta, o inexistente, se rechaza', async () => {
    const { service, ident } = await conIdentificacion(true);
    await service.confirmar(ident.id, dto, 9);

    await expect(service.confirmar(ident.id, dto, 9)).rejects.toThrow(BadRequestException);
    await expect(service.descartar(ident.id, dto, 9)).rejects.toThrow(BadRequestException);
    await expect(service.confirmar(999, dto, 9)).rejects.toThrow(NotFoundException);
  });

  it('sin el registro de inspección de la devolución no se resuelve (no se sabe si funciona)', async () => {
    const { prisma, service, ident } = await conIdentificacion(true);
    prisma.asignaciones.get(10).checklistDevolucion = null;

    await expect(service.confirmar(ident.id, dto, 9)).rejects.toThrow(/registro de inspección/);
    expect(prisma.identificaciones.get(ident.id).estado).toBe('PENDIENTE');
  });
});

describe('IdentificacionesPendientesService.obtener — candidatos', () => {
  it('distingue lo que se sabe (serial exacto) de lo que solo se parece (mismo modelo), y advierte', async () => {
    const prisma = new FakePrisma();
    prisma.seedActivo(1, 'DIA-001', { serial: 'SN-AAA' });
    prisma.seedActivo(2, 'DIA-002', { serial: 'SN-777', estadoNombre: 'ASIGNADO', idTipoActivo: 9 }); // serial exacto, otro modelo
    prisma.seedActivo(3, 'DIA-003', { estadoNombre: 'DISPONIBLE' }); // mismo modelo
    prisma.seedActivo(4, 'DIA-004', { estadoNombre: 'ASIGNADO' }); // mismo modelo pero asignada: no es candidata
    const { service } = crear(prisma);
    const ident = await abrir(service, prisma, { serialObservado: 'sn-777', activoEsperado: { id: 1, numeroActivo: 'DIA-001', serial: 'SN-AAA' } });

    const r = await service.obtener(ident.id);

    expect(r.candidatos.map((c) => [c.tipoCoincidencia, c.unidad.placa])).toEqual([
      ['ASIGNACION_ESPERADA', 'DIA-001'],
      ['SERIAL_EXACTO', 'DIA-002'],
      ['SOLO_MODELO', 'DIA-003'],
    ]);
    expect(r.candidatos[0].coincideSerial).toBe(false); // el serial leído NO es el de la esperada
    expect(r.advertencia).toContain('NO confirma');
    expect(r.vencida).toBe(false);
    expect(r.descripcionDeLaUnidadRecibida).toBe('Diadema negra sin placa');
  });

  it('marca la identificación como vencida pasado el plazo', async () => {
    const prisma = new FakePrisma();
    prisma.seedActivo(1, 'DIA-001');
    const { service } = crear(prisma);
    const ident = await abrir(service, prisma);
    prisma.identificaciones.get(ident.id).fechaLimite = new Date(Date.now() - 1000);

    expect((await service.obtener(ident.id)).vencida).toBe(true);
  });

  it('404 si no existe', async () => {
    const { service } = crear(new FakePrisma());
    await expect(service.obtener(999)).rejects.toThrow(NotFoundException);
  });
});

describe('IdentificacionesPendientesService.avisarVencidas', () => {
  it('avisa a los validadores solo si hay pendientes con el plazo vencido', async () => {
    const prisma = new FakePrisma();
    const { service, notificaciones } = crear(prisma);
    const vigente = await abrir(service, prisma, { idAsignacionOrigen: 10 });
    notificaciones.notificarRol.mockClear();

    expect(await service.avisarVencidas()).toBe(0);
    expect(notificaciones.notificarRol).not.toHaveBeenCalled();

    prisma.identificaciones.get(vigente.id).fechaLimite = new Date(Date.now() - 1000);
    expect(await service.avisarVencidas()).toBe(1);
    expect(notificaciones.notificarRol).toHaveBeenCalledWith('ADMIN_ACTIVOS_TI', expect.objectContaining({ tipo: 'IDENTIFICACION_VENCIDA' }));
  });
});

describe('avisos por sede (nivel 2)', () => {
  it('abrir: el aviso al nivel 2 lleva la sede de la unidad esperada; administración sin filtro', async () => {
    const prisma = new FakePrisma();
    const { service, notificaciones } = crear(prisma);
    prisma.seedActivo(1, 'DIA-001', { idSede: 3 });
    await service.abrirTx(prisma as any, {
      idAsignacionOrigen: 10, idEmpleadoEntrega: 5, usuarioId: 7, codigoOperacion: 'OP-1',
      activoEsperado: prisma.activos.get(1), evidencia: {}, descripcion: 'x', serialObservado: null,
    } as any);
    expect(notificaciones.notificarRol).toHaveBeenCalledWith('ADMIN_ACTIVOS_TI', expect.anything());
    expect(notificaciones.notificarRol).toHaveBeenCalledWith('TECNICO_II', expect.anything(), { idSede: 3 });
  });

  it('vencidas: cada sede recibe solo el conteo de lo suyo y administración el total', async () => {
    const prisma = new FakePrisma();
    const { service, notificaciones } = crear(prisma);
    prisma.seedActivo(1, 'A', { idSede: 1 });
    prisma.seedActivo(2, 'B', { idSede: 1 });
    prisma.seedActivo(3, 'C', { idSede: 2 });
    prisma.identificaciones.set(1, { id: 1, estado: 'PENDIENTE', idActivoEsperado: 1, fechaLimite: new Date(0) });
    prisma.identificaciones.set(2, { id: 2, estado: 'PENDIENTE', idActivoEsperado: 2, fechaLimite: new Date(0) });
    prisma.identificaciones.set(3, { id: 3, estado: 'PENDIENTE', idActivoEsperado: 3, fechaLimite: new Date(0) });
    expect(await service.avisarVencidas()).toBe(3);
    expect(notificaciones.notificarRol).toHaveBeenCalledWith('ADMIN_ACTIVOS_TI', expect.objectContaining({ datos: { vencidas: 3 } }));
    expect(notificaciones.notificarRol).toHaveBeenCalledWith('TECNICO_II', expect.objectContaining({ datos: { vencidas: 2 } }), { idSede: 1 });
    expect(notificaciones.notificarRol).toHaveBeenCalledWith('TECNICO_II', expect.objectContaining({ datos: { vencidas: 1 } }), { idSede: 2 });
  });
});

