import { BadRequestException, ForbiddenException } from '@nestjs/common';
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

  activo = {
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
          activo: this.activos.get(solicitud.idActivo),
          usuarioSolicita: { id: solicitud.idUsuarioSolicita, email: 'tecnico@test.com' },
        };
      }
      return solicitud;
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
