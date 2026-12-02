import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { asignacionDevueltaConCuestionario } from '../asignaciones/devolucion/informe-devolucion.test-util';
import { SolicitudesService } from './solicitudes.service';

/** Fake Prisma en memoria: solo el subconjunto que usan aprobar/rechazar (los dos niveles). */
class FakePrisma {
  $queryRaw = async () => [];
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
  casos: any[] = [];

  casoUnidadAjena = {
    findFirst: async ({ where }: any) =>
      this.casos.find((c) => c.idAsignacionOrigen === where.idAsignacionOrigen && c.estado === where.estado) ?? null,
  };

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
    updateMany: async ({ where, data }: any) => {
      const activo = this.activos.get(where.id);
      const asignado = [...this.asignaciones.values()].some(a => a.idActivo === where.id && a.fechaDevolucion === null);
      if (!activo || this.estadoDe(activo.id) !== where.estado.nombreEstado || asignado) return { count: 0 };
      Object.assign(activo, data);
      return { count: 1 };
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
  return new SolicitudesService(prisma as any, { enviar: jest.fn() } as any, notificacionesMock as any, { accesoDe: jest.fn().mockResolvedValue({ todas: true, editar: [], ver: [] }) } as any);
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

  it.each(['primer nivel', 'final', 'manual'])('rechazar DESCUENTO (%s) libera el equipo y registra el cambio', async nivel => {
    const prisma = new FakePrisma();
    prisma.seedActivo({ id: 1 });
    prisma.seedSolicitud({
      id: 1, idActivo: 1, tipoSolicitud: 'DESCUENTO',
      idAsignacionOrigen: nivel === 'manual' ? null : 10,
      estadoSolicitud: nivel === 'final' ? 'APROBADA_NIVEL_1' : 'PENDIENTE',
    });
    const service = crearService(prisma);

    const resultado = nivel === 'primer nivel'
      ? await service.rechazarNivel1(1, 50, {})
      : await service.rechazar(1, 9, {});

    expect(resultado.estadoSolicitud).toBe('RECHAZADA');
    expect(prisma.estadoDe(1)).toBe('DISPONIBLE');
    expect(prisma.historial[0].detalles).toMatchObject({ estadoAnterior: 'EN_REVISION', estadoNuevo: 'DISPONIBLE' });
  });

  it('rechazar DESCUENTO conserva el estado de un equipo con asignación abierta o dado de baja', async () => {
    const prisma = new FakePrisma();
    prisma.seedActivo({ id: 1 });
    prisma.asignaciones.set(10, { idActivo: 1, fechaDevolucion: null });
    prisma.seedActivo({ id: 2, idEstado: 4 });
    prisma.seedSolicitud({ id: 1, idActivo: 1, tipoSolicitud: 'DESCUENTO' });
    prisma.seedSolicitud({ id: 2, idActivo: 2, tipoSolicitud: 'DESCUENTO' });
    const service = crearService(prisma);

    await service.rechazar(1, 9, {});
    await service.rechazar(2, 9, {});

    expect(prisma.estadoDe(1)).toBe('EN_REVISION');
    expect(prisma.estadoDe(2)).toBe('DADO_DE_BAJA');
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
        { funcional: true, danioFisico: false, placaVisible: false, identidadConfirmada: true, metodoConfirmacion: 'SERIAL' as any, serialRecibido: 'SN-001' },
        { resultado: 'SIN_PLACA_CONFIRMADA' as any, estadoFinal: 'EN_REVISION' as any },
      ),
    );

  it('se crea PENDIENTE, atada a la devolución y avisando al administrador', async () => {
    const prisma = new FakePrisma();
    prisma.seedActivo({ id: 1, numeroActivo: 'DIA-001' });
    const notificaciones = { notificarUsuario: jest.fn(), notificarRol: jest.fn() };
    const service = new SolicitudesService(prisma as any, { enviar: jest.fn() } as any, notificaciones as any, { accesoDe: jest.fn().mockResolvedValue({ todas: true, editar: [], ver: [] }) } as any);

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


describe('SolicitudesService — la baja y el descuento esperan al caso de unidad ajena', () => {
  const conCaso = (estado: 'ABIERTO' | 'RESUELTO') => {
    const prisma = new FakePrisma();
    prisma.seedActivo({ id: 1, numeroActivo: 'DIA-001' });
    prisma.casos.push({ id: 5, idAsignacionOrigen: 10, estado });
    return { prisma, service: crearService(prisma) };
  };

  it.each(['BAJA', 'DESCUENTO'])('%s: con el caso ABIERTO no se aprueba ni en nivel 1 ni en la decisión final', async (tipo) => {
    const { prisma, service } = conCaso('ABIERTO');
    prisma.seedSolicitud({ id: 1, idActivo: 1, tipoSolicitud: tipo, idAsignacionOrigen: 10 });

    await expect(service.aprobarNivel1(1, 50, {})).rejects.toThrow(/caso de revisión #5/);

    prisma.solicitudes.get(1).estadoSolicitud = 'APROBADA_NIVEL_1';
    await expect(service.aprobar(1, 9, {})).rejects.toThrow(/caso de revisión #5/);
    expect(prisma.estadoDe(1)).toBe('EN_REVISION'); // la baja no se aplicó
  });

  it('rechazar SÍ se permite con el caso abierto (es negarse a aplicarlos)', async () => {
    const { prisma, service } = conCaso('ABIERTO');
    prisma.seedSolicitud({ id: 1, idActivo: 1, tipoSolicitud: 'BAJA', idAsignacionOrigen: 10, estadoSolicitud: 'APROBADA_NIVEL_1' });

    await expect(service.rechazar(1, 9, {})).resolves.toMatchObject({ estadoSolicitud: 'RECHAZADA' });
  });

  it('rechazar el descuento con caso ABIERTO conserva el equipo en revisión', async () => {
    const { prisma, service } = conCaso('ABIERTO');
    prisma.seedSolicitud({ id: 1, idActivo: 1, tipoSolicitud: 'DESCUENTO', idAsignacionOrigen: 10 });

    await expect(service.rechazarNivel1(1, 50, {})).resolves.toMatchObject({ estadoSolicitud: 'RECHAZADA' });
    expect(prisma.estadoDe(1)).toBe('EN_REVISION');
  });

  it('con el caso RESUELTO se aprueban con normalidad', async () => {
    const { prisma, service } = conCaso('RESUELTO');
    prisma.seedSolicitud({ id: 1, idActivo: 1, tipoSolicitud: 'BAJA', idAsignacionOrigen: 10, estadoSolicitud: 'APROBADA_NIVEL_1' });

    await service.aprobar(1, 9, {});

    expect(prisma.estadoDe(1)).toBe('DADO_DE_BAJA');
  });

  it('el bloqueo no alcanza a una solicitud de otra devolución', async () => {
    const { prisma, service } = conCaso('ABIERTO');
    prisma.seedSolicitud({ id: 1, idActivo: 1, tipoSolicitud: 'BAJA', idAsignacionOrigen: 99, estadoSolicitud: 'APROBADA_NIVEL_1' });

    await expect(service.aprobar(1, 9, {})).resolves.toMatchObject({ estadoSolicitud: 'APROBADA' });
  });

  it('un ADMIN_ACTIVOS_TI que registra la devolución NO deja la baja aprobada de entrada si hay caso', async () => {
    const prisma = new FakePrisma();
    prisma.seedActivo({ id: 1, numeroActivo: 'DIA-001', idEstado: 5 });
    const service = crearService(prisma);

    const conCaso = await service.crearParaTx(
      prisma as any,
      { idActivo: 1, idUsuarioSolicita: 5, tipoSolicitud: 'BAJA' as any, motivo: 'm', idAsignacionOrigen: 10 },
      'ADMIN_ACTIVOS_TI' as any,
      { esperarCaso: true },
    );
    expect(conCaso.estadoSolicitud).toBe('APROBADA_NIVEL_1');
    expect(prisma.estadoDe(1)).toBe('EN_REVISION');

    const sinCaso = await service.crearParaTx(
      prisma as any,
      { idActivo: 1, idUsuarioSolicita: 5, tipoSolicitud: 'BAJA' as any, motivo: 'm', idAsignacionOrigen: 10 },
      'ADMIN_ACTIVOS_TI' as any,
    );
    expect(sinCaso.estadoSolicitud).toBe('APROBADA'); // sin caso, el comportamiento de siempre
    expect(prisma.estadoDe(1)).toBe('DADO_DE_BAJA');
  });
});

describe('SolicitudesService — colas y acciones por sede (nivel 2)', () => {
  function crearConSedes(acceso: any, solicitudes: any[] = []) {
    const prisma: any = {
      solicitud: {
        count: jest.fn(async () => solicitudes.length),
        findMany: jest.fn(async () => solicitudes),
        findUnique: jest.fn(async () => solicitudes[0] ?? null),
        update: jest.fn(),
      },
    };
    const sedesAcceso = { accesoDe: jest.fn(async () => acceso) };
    const service = new SolicitudesService(prisma, { enviar: jest.fn() } as any, { notificarRol: jest.fn() } as any, sedesAcceso as any);
    return { service, prisma };
  }
  const USER = { id: 5, rol: 'TECNICO_II' };

  it('la cola de nivel 1 filtra por las sedes del técnico y marca la cobertura Ver como solo lectura', async () => {
    const { service, prisma } = crearConSedes({ todas: false, editar: [1], ver: [2] }, [
      { id: 1, activo: { idSede: 1 } },
      { id: 2, activo: { idSede: 2 } },
    ]);
    const r = await service.findPendientesNivel1({}, USER);
    expect(prisma.solicitud.findMany.mock.calls[0][0].where.activo).toEqual({ idSede: { in: [1, 2] } });
    expect(r.items.map((i: any) => [i.id, i.soloLectura])).toEqual([[1, false], [2, true]]);
  });

  it('un técnico sin sedes no ve nada (el filtro queda vacío)', async () => {
    const { service, prisma } = crearConSedes({ todas: false, editar: [], ver: [] });
    await service.findPendientesNivel1({}, USER);
    expect(prisma.solicitud.findMany.mock.calls[0][0].where.activo).toEqual({ idSede: { in: [] } });
  });

  it('administración no se filtra y nunca queda en solo lectura', async () => {
    const { service, prisma } = crearConSedes({ todas: true, editar: [], ver: [] }, [{ id: 1, activo: { idSede: 9 } }]);
    const r = await service.findPendientes({}, { id: 1, rol: 'ADMIN_ACTIVOS_TI' });
    expect(prisma.solicitud.findMany.mock.calls[0][0].where).not.toHaveProperty('activo');
    expect((r.items[0] as any).soloLectura).toBe(false);
  });

  it.each([
    ['cobertura solo-Ver', { todas: false, editar: [1], ver: [2] }, 2],
    ['sede ajena', { todas: false, editar: [1], ver: [] }, 7],
    ['activo sin sede', { todas: false, editar: [1], ver: [] }, null],
  ])('aprobar/rechazar nivel 1 responde 403 con %s', async (_n, acceso, idSede) => {
    const sol = { id: 1, idActivo: 1, idAsignacionOrigen: 3, tipoSolicitud: 'BAJA', estadoSolicitud: 'PENDIENTE', activo: { idSede } };
    const { service, prisma } = crearConSedes(acceso, [sol]);
    await expect(service.aprobarNivel1(1, 5, { observacionesRespuesta: 'ok' } as any, 'TECNICO_II')).rejects.toThrow(/permiso/);
    await expect(service.rechazarNivel1(1, 5, { observacionesRespuesta: 'no' } as any, 'TECNICO_II')).rejects.toThrow(/permiso/);
    expect(prisma.solicitud.update).not.toHaveBeenCalled();
  });
});
