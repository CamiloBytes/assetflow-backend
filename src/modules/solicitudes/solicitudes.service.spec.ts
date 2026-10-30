import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { asignacionDevueltaConCuestionario } from '../asignaciones/devolucion/informe-devolucion.test-util';
import { SolicitudesService } from './solicitudes.service';

/** Fake Prisma en memoria: solo el subconjunto que usan aprobar/rechazar (los dos niveles). */
class FakePrisma {
  activos = new Map<number, any>();
  solicitudes = new Map<number, any>();
  historial: any[] = [];
  private nextHistorialId = 1;

  private readonly estadosPorNombre = new Map(
    ['DISPONIBLE', 'ASIGNADO', 'EN_GARANTIA', 'DADO_DE_BAJA', 'EN_REVISION'].map((nombre, i) => [
      nombre,
      { id: i + 1, nombreEstado: nombre },
    ]),
  );

  private nextSolicitudId = 100;
  asignaciones = new Map<number, any>();

  asignacion = {
    findUnique: async ({ where }: any) => this.asignaciones.get(where.id) ?? null,
    updateMany: async ({ where, data }: any) => {
      const a = this.asignaciones.get(where.id);
      if (!a || (where.placaNueva === null && a.placaNueva)) return { count: 0 };
      Object.assign(a, data);
      return { count: 1 };
    },
    update: async ({ where, data }: any) => {
      Object.assign(this.asignaciones.get(where.id), data);
      return this.asignaciones.get(where.id);
    },
  };

  private conEstado(activo: any) {
    if (!activo) return null;
    return { ...activo, estado: [...this.estadosPorNombre.values()].find((e) => e.id === activo.idEstado) };
  }

  activo = {
    findUnique: async ({ where }: any) =>
      this.conEstado(
        where.id !== undefined
          ? this.activos.get(where.id)
          : [...this.activos.values()].find((a) => a.numeroActivo === where.numeroActivo),
      ),
    update: async ({ where, data }: any) => {
      const activo = this.activos.get(where.id);
      Object.assign(activo, data);
      return activo;
    },
  };

  estado = {
    findUniqueOrThrow: async ({ where }: any) => {
      const estado = this.estadosPorNombre.get(where.nombreEstado);
      if (!estado) throw new Error(`Estado no seedeado: ${where.nombreEstado}`);
      return estado;
    },
  };

  solicitud = {
    findUnique: async ({ where, include }: any) => {
      const solicitud = this.solicitudes.get(where.id);
      if (!solicitud) return null;
      if (include?.activo || include?.usuarioSolicita) {
        return {
          ...solicitud,
          activo: this.conEstado(this.activos.get(solicitud.idActivo)),
          usuarioSolicita: { id: solicitud.idUsuarioSolicita, email: 'tecnico@test.com' },
        };
      }
      return solicitud;
    },
    findFirst: async ({ where }: any) =>
      [...this.solicitudes.values()].find(
        (x) =>
          x.idActivo === where.idActivo &&
          x.estadoSolicitud === where.estadoSolicitud &&
          (where.tipoSolicitud?.not ? x.tipoSolicitud !== where.tipoSolicitud.not : x.tipoSolicitud === where.tipoSolicitud),
      ) ?? null,
    create: async ({ data }: any) => {
      const nueva = { id: this.nextSolicitudId++, estadoSolicitud: 'PENDIENTE', idAsignacionOrigen: null, ...data };
      this.solicitudes.set(nueva.id, nueva);
      return nueva;
    },
    update: async ({ where, data }: any) => {
      const solicitud = this.solicitudes.get(where.id);
      Object.assign(solicitud, data);
      return solicitud;
    },
  };

  historialActivo = {
    create: async ({ data }: any) => {
      const h = { id: this.nextHistorialId++, ...data };
      this.historial.push(h);
      return h;
    },
  };

  async $transaction(cb: (tx: this) => Promise<any>) {
    return cb(this);
  }

  seedActivo(overrides: Partial<any> & { id: number }) {
    const activo = { numeroActivo: `ACT-${overrides.id}`, idEstado: 5 /* EN_REVISION */, ...overrides };
    this.activos.set(activo.id, activo);
    return activo;
  }

  seedSolicitud(overrides: Partial<any> & { id: number; idActivo: number; tipoSolicitud: string }) {
    const solicitud = {
      idUsuarioSolicita: 1,
      motivo: 'motivo de prueba',
      estadoSolicitud: 'PENDIENTE',
      idAsignacionOrigen: null,
      ...overrides,
    };
    this.solicitudes.set(solicitud.id, solicitud);
    return solicitud;
  }

  estadoDe(idActivo: number): string {
    const activo = this.activos.get(idActivo);
    return [...this.estadosPorNombre.values()].find((e) => e.id === activo.idEstado)!.nombreEstado;
  }
}

function crearService(prisma: FakePrisma) {
  const notificacionesMock = { notificarUsuario: jest.fn(), notificarRol: jest.fn() };
  return new SolicitudesService(prisma as any, { enviar: jest.fn() } as any, notificacionesMock as any);
}

describe('SolicitudesService — aprobación en dos niveles (Solicitudes generadas por devolución)', () => {
  it('rechaza aprobar()/rechazar() directo (nivel 2) cuando la Solicitud viene de una devolución y sigue PENDIENTE', async () => {
    const prisma = new FakePrisma();
    prisma.seedActivo({ id: 1 });
    prisma.seedSolicitud({ id: 1, idActivo: 1, tipoSolicitud: 'BAJA', idAsignacionOrigen: 10 });
    const service = crearService(prisma);

    await expect(service.aprobar(1, 2, {})).rejects.toThrow(ForbiddenException);
    await expect(service.rechazar(1, 2, {})).rejects.toThrow(ForbiddenException);
  });

  it('flujo completo: nivel 1 (TECNICO_II) aprueba -> nivel 2 (admin) aprueba BAJA -> activo DADO_DE_BAJA', async () => {
    const prisma = new FakePrisma();
    prisma.seedActivo({ id: 1 });
    prisma.seedSolicitud({ id: 1, idActivo: 1, tipoSolicitud: 'BAJA', idAsignacionOrigen: 10 });
    const service = crearService(prisma);

    const nivel1 = await service.aprobarNivel1(1, 50, { observacionesRespuesta: 'ok' });
    expect(nivel1.estadoSolicitud).toBe('APROBADA_NIVEL_1');
    expect(nivel1.idUsuarioApruebaNivel1).toBe(50);

    const final = await service.aprobar(1, 2, { observacionesRespuesta: 'confirmado' });
    expect(final.estadoSolicitud).toBe('APROBADA');
    expect(prisma.estadoDe(1)).toBe('DADO_DE_BAJA');
  });

  it('aprobar REVISION en nivel 2 -> el activo pasa a DISPONIBLE', async () => {
    const prisma = new FakePrisma();
    prisma.seedActivo({ id: 2 });
    prisma.seedSolicitud({ id: 3, idActivo: 2, tipoSolicitud: 'REVISION', idAsignacionOrigen: 10 });
    const service = crearService(prisma);

    await service.aprobarNivel1(3, 50, {});
    await service.aprobar(3, 2, {});

    expect(prisma.estadoDe(2)).toBe('DISPONIBLE');
  });

  it('rechazar REVISION en nivel 2 -> el activo NO cambia (sigue EN_REVISION)', async () => {
    const prisma = new FakePrisma();
    prisma.seedActivo({ id: 2 });
    prisma.seedSolicitud({ id: 3, idActivo: 2, tipoSolicitud: 'REVISION', idAsignacionOrigen: 10 });
    const service = crearService(prisma);

    await service.aprobarNivel1(3, 50, {});
    await service.rechazar(3, 2, {});

    expect(prisma.estadoDe(2)).toBe('EN_REVISION');
  });

  it('rechazar en nivel 1 termina el proceso ahí mismo: no queda pendiente de nivel 2', async () => {
    const prisma = new FakePrisma();
    prisma.seedActivo({ id: 1 });
    prisma.seedSolicitud({ id: 1, idActivo: 1, tipoSolicitud: 'BAJA', idAsignacionOrigen: 10 });
    const service = crearService(prisma);

    const resultado = await service.rechazarNivel1(1, 50, { observacionesRespuesta: 'no procede' });
    expect(resultado.estadoSolicitud).toBe('RECHAZADA');

    // Ya resuelta: ni aprobar-nivel1 ni aprobar/rechazar (nivel 2) deben poder tocarla de nuevo.
    await expect(service.aprobarNivel1(1, 50, {})).rejects.toThrow(BadRequestException);
    await expect(service.aprobar(1, 2, {})).rejects.toThrow(BadRequestException);
  });

  it('una Solicitud manual (idAsignacionOrigen null) sigue con el flujo de un solo nivel, sin cambios', async () => {
    const prisma = new FakePrisma();
    prisma.seedActivo({ id: 1 });
    prisma.seedSolicitud({ id: 1, idActivo: 1, tipoSolicitud: 'BAJA', idAsignacionOrigen: null });
    const service = crearService(prisma);

    // No requiere nivel1: aprobar() directo debe funcionar igual que antes.
    const resultado = await service.aprobar(1, 2, { observacionesRespuesta: 'ok' });
    expect(resultado.estadoSolicitud).toBe('APROBADA');
    expect(prisma.estadoDe(1)).toBe('DADO_DE_BAJA');
  });

  it('no permite aprobar-nivel1 una Solicitud manual (no lo requiere)', async () => {
    const prisma = new FakePrisma();
    prisma.seedActivo({ id: 1 });
    prisma.seedSolicitud({ id: 1, idActivo: 1, tipoSolicitud: 'BAJA', idAsignacionOrigen: null });
    const service = crearService(prisma);

    await expect(service.aprobarNivel1(1, 50, {})).rejects.toThrow(BadRequestException);
  });
});


describe('SolicitudesService — REPLAQUETEO (la unidad espera una placa del área)', () => {
  const pedir = (service: SolicitudesService, idActivo: number) =>
    service.create({ idActivo, tipoSolicitud: 'REPLAQUETEO' as any, motivo: 'Sin placa, el área debe entregar una' }, 7);

  it('al pedirlo, una unidad DISPONIBLE pasa a EN_REVISION y se guarda la placa actual', async () => {
    const prisma = new FakePrisma();
    prisma.seedActivo({ id: 1, numeroActivo: 'DIA-001', idEstado: 1 });
    const service = crearService(prisma);

    const s = await pedir(service, 1);

    expect(s).toMatchObject({ tipoSolicitud: 'REPLAQUETEO', estadoSolicitud: 'PENDIENTE', placaAnterior: 'DIA-001' });
    expect(prisma.estadoDe(1)).toBe('EN_REVISION');
  });

  it('se puede pedir sobre una unidad DADO_DE_BAJA (reaparición), que sigue dada de baja mientras espera', async () => {
    const prisma = new FakePrisma();
    prisma.seedActivo({ id: 1, numeroActivo: 'DIA-001', idEstado: 4 });
    const service = crearService(prisma);

    await pedir(service, 1);

    expect(prisma.estadoDe(1)).toBe('DADO_DE_BAJA');
  });

  it('no se pide sobre una unidad ASIGNADA ni se duplica con otro replaqueteo pendiente', async () => {
    const prisma = new FakePrisma();
    prisma.seedActivo({ id: 1, numeroActivo: 'DIA-001', idEstado: 2 });
    prisma.seedActivo({ id: 2, numeroActivo: 'DIA-002', idEstado: 5 });
    const service = crearService(prisma);

    await expect(pedir(service, 1)).rejects.toThrow(/asignado/);
    await pedir(service, 2);
    await expect(pedir(service, 2)).rejects.toThrow(/replaqueteo pendiente/);
  });

  it('convive con una BAJA pendiente de la misma unidad', async () => {
    const prisma = new FakePrisma();
    prisma.seedActivo({ id: 1, numeroActivo: 'DIA-001', idEstado: 5 });
    prisma.seedSolicitud({ id: 1, idActivo: 1, tipoSolicitud: 'BAJA' });
    const service = crearService(prisma);

    await expect(pedir(service, 1)).resolves.toMatchObject({ tipoSolicitud: 'REPLAQUETEO' });
  });

  it('aprobar exige la placa', async () => {
    const prisma = new FakePrisma();
    prisma.seedActivo({ id: 1, numeroActivo: 'DIA-001' });
    prisma.seedSolicitud({ id: 1, idActivo: 1, tipoSolicitud: 'REPLAQUETEO' });
    const service = crearService(prisma);

    await expect(service.aprobar(1, 9, {})).rejects.toThrow(/placa/);
    await expect(service.aprobar(1, 9, { placa: '   ' })).rejects.toThrow(BadRequestException);
    expect(prisma.estadoDe(1)).toBe('EN_REVISION');
  });

  it('aprobar con una placa NUEVA renombra la misma fila y la deja DISPONIBLE', async () => {
    const prisma = new FakePrisma();
    prisma.seedActivo({ id: 1, numeroActivo: 'DIA-001' });
    prisma.seedSolicitud({ id: 1, idActivo: 1, tipoSolicitud: 'REPLAQUETEO', placaAnterior: 'DIA-001' });
    const service = crearService(prisma);

    const r = await service.aprobar(1, 9, { placa: ' DIA-900 ' });

    expect(r).toMatchObject({ estadoSolicitud: 'APROBADA', placaNueva: 'DIA-900' });
    expect(prisma.activos.get(1).numeroActivo).toBe('DIA-900');
    expect(prisma.estadoDe(1)).toBe('DISPONIBLE');
    expect(prisma.historial.find((h) => h.accion === 'REPLAQUETEO').detalles).toMatchObject({
      placaAnterior: 'DIA-001',
      placaNueva: 'DIA-900',
      conservaPlaca: false,
      reactivadaDeBaja: false,
    });
  });

  it('aprobar con la MISMA placa no la cambia y deja la unidad DISPONIBLE', async () => {
    const prisma = new FakePrisma();
    prisma.seedActivo({ id: 1, numeroActivo: 'DIA-001' });
    prisma.seedSolicitud({ id: 1, idActivo: 1, tipoSolicitud: 'REPLAQUETEO', placaAnterior: 'DIA-001' });
    const service = crearService(prisma);

    await service.aprobar(1, 9, { placa: 'DIA-001' });

    expect(prisma.activos.get(1).numeroActivo).toBe('DIA-001');
    expect(prisma.estadoDe(1)).toBe('DISPONIBLE');
    expect(prisma.historial.find((h) => h.accion === 'REPLAQUETEO').detalles.conservaPlaca).toBe(true);
  });

  it('aprobar sobre una unidad DADO_DE_BAJA la reactiva (misma fila, con su historial)', async () => {
    const prisma = new FakePrisma();
    prisma.seedActivo({ id: 1, numeroActivo: 'DIA-001', idEstado: 4 });
    prisma.seedSolicitud({ id: 1, idActivo: 1, tipoSolicitud: 'REPLAQUETEO', placaAnterior: 'DIA-001' });
    const service = crearService(prisma);

    await service.aprobar(1, 9, { placa: 'DIA-001' });

    expect(prisma.estadoDe(1)).toBe('DISPONIBLE');
    expect(prisma.historial.find((h) => h.accion === 'REPLAQUETEO').detalles.reactivadaDeBaja).toBe(true);
  });

  it('una placa que ya usa otro activo se rechaza y no cambia nada', async () => {
    const prisma = new FakePrisma();
    prisma.seedActivo({ id: 1, numeroActivo: 'DIA-001' });
    prisma.seedActivo({ id: 2, numeroActivo: 'DIA-050', idEstado: 1 });
    prisma.seedSolicitud({ id: 1, idActivo: 1, tipoSolicitud: 'REPLAQUETEO', placaAnterior: 'DIA-001' });
    const service = crearService(prisma);

    await expect(service.aprobar(1, 9, { placa: 'DIA-050' })).rejects.toThrow(/ya está en uso/);
    expect(prisma.activos.get(1).numeroActivo).toBe('DIA-001');
  });

  it('rechazar el replaqueteo deja la unidad EN_REVISION, con la observación', async () => {
    const prisma = new FakePrisma();
    prisma.seedActivo({ id: 1, numeroActivo: 'DIA-001' });
    prisma.seedSolicitud({ id: 1, idActivo: 1, tipoSolicitud: 'REPLAQUETEO', placaAnterior: 'DIA-001' });
    const service = crearService(prisma);

    const r = await service.rechazar(1, 9, { observacionesRespuesta: 'el área aún no tiene placas' });

    expect(r.estadoSolicitud).toBe('RECHAZADA');
    expect(prisma.estadoDe(1)).toBe('EN_REVISION');
    expect(prisma.activos.get(1).numeroActivo).toBe('DIA-001');
  });
});


describe('SolicitudesService — REPLAQUETEO que nace de una devolución sin placa', () => {
  const devolucionPendiente = (prisma: FakePrisma) =>
    prisma.asignaciones.set(
      10,
      asignacionDevueltaConCuestionario(
        { funcional: true, danioFisico: false, placaVisible: false, identidadConfirmada: true, metodoConfirmacion: 'SERIAL' as any },
        { resultado: 'SIN_PLACA_CONFIRMADA' as any, estadoFinal: 'EN_REVISION' as any },
      ),
    );

  it('se crea PENDIENTE, atada a la devolución y avisando al administrador', async () => {
    const prisma = new FakePrisma();
    prisma.seedActivo({ id: 1, numeroActivo: 'DIA-001' });
    const notificaciones = { notificarUsuario: jest.fn(), notificarRol: jest.fn() };
    const service = new SolicitudesService(prisma as any, { enviar: jest.fn() } as any, notificaciones as any);

    const s = await service.crearReplaqueteoPendienteTx(prisma as any, {
      idActivo: 1,
      idUsuario: 7,
      placaAnterior: 'DIA-001',
      motivo: 'Sin placa, falta la del área',
      idAsignacionOrigen: 10,
    });

    expect(s).toMatchObject({ tipoSolicitud: 'REPLAQUETEO', estadoSolicitud: 'PENDIENTE', idAsignacionOrigen: 10, placaAnterior: 'DIA-001' });
    expect(notificaciones.notificarRol).toHaveBeenCalledWith('ADMIN_ACTIVOS_TI', expect.objectContaining({ tipo: 'SOLICITUD_PENDIENTE_FINAL' }));
  });

  it('NO pasa por nivel 1: el administrador la aprueba directo, y TECNICO_II no la ve ni la aprueba', async () => {
    const prisma = new FakePrisma();
    prisma.seedActivo({ id: 1, numeroActivo: 'DIA-001' });
    devolucionPendiente(prisma);
    prisma.seedSolicitud({ id: 1, idActivo: 1, tipoSolicitud: 'REPLAQUETEO', idAsignacionOrigen: 10, placaAnterior: 'DIA-001' });
    const service = crearService(prisma);

    await expect(service.aprobarNivel1(1, 50, {})).rejects.toThrow(/no requiere aprobación de primer nivel/);
    await expect(service.rechazarNivel1(1, 50, {})).rejects.toThrow(BadRequestException);

    await expect(service.aprobar(1, 9, { placa: 'DIA-200' })).resolves.toMatchObject({ estadoSolicitud: 'APROBADA' });
  });

  it('al aprobarla, cierra el pendiente de la devolución: el informe deja de decir "pendiente"', async () => {
    const prisma = new FakePrisma();
    prisma.seedActivo({ id: 1, numeroActivo: 'DIA-001' });
    devolucionPendiente(prisma);
    prisma.seedSolicitud({ id: 1, idActivo: 1, tipoSolicitud: 'REPLAQUETEO', idAsignacionOrigen: 10, placaAnterior: 'DIA-001' });
    const service = crearService(prisma);

    await service.aprobar(1, 9, { placa: 'DIA-200' });

    const asignacion = prisma.asignaciones.get(10);
    expect(prisma.activos.get(1).numeroActivo).toBe('DIA-200');
    expect(prisma.estadoDe(1)).toBe('DISPONIBLE');
    expect(asignacion).toMatchObject({ placaAnterior: 'DIA-001', placaNueva: 'DIA-200', idUsuarioPlaca: 9 });
    expect(asignacion.checklistDevolucion.decision).toMatchObject({ estadoFinal: 'DISPONIBLE', accionesPendientes: [] });
    expect(asignacion.observacionesDevolucion).toContain('nueva placa DIA-200');
  });

  it('conservar la misma placa también cierra el pendiente', async () => {
    const prisma = new FakePrisma();
    prisma.seedActivo({ id: 1, numeroActivo: 'DIA-001' });
    devolucionPendiente(prisma);
    prisma.seedSolicitud({ id: 1, idActivo: 1, tipoSolicitud: 'REPLAQUETEO', idAsignacionOrigen: 10, placaAnterior: 'DIA-001' });
    const service = crearService(prisma);

    await service.aprobar(1, 9, { placa: 'DIA-001' });

    expect(prisma.activos.get(1).numeroActivo).toBe('DIA-001');
    expect(prisma.asignaciones.get(10).placaNueva).toBe('DIA-001');
    expect(prisma.estadoDe(1)).toBe('DISPONIBLE');
  });

  it('rechazarla deja la unidad EN_REVISION y la devolución pendiente', async () => {
    const prisma = new FakePrisma();
    prisma.seedActivo({ id: 1, numeroActivo: 'DIA-001' });
    devolucionPendiente(prisma);
    prisma.seedSolicitud({ id: 1, idActivo: 1, tipoSolicitud: 'REPLAQUETEO', idAsignacionOrigen: 10, placaAnterior: 'DIA-001' });
    const service = crearService(prisma);

    await service.rechazar(1, 9, { observacionesRespuesta: 'el área aún no tiene placas' });

    expect(prisma.estadoDe(1)).toBe('EN_REVISION');
    expect(prisma.asignaciones.get(10).placaNueva).toBeNull();
  });
});
