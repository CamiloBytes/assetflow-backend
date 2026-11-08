import { ConflictException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { RESERVA_TTL_MS, ReservasActivoService } from './reservas-activo.service';

/** Fake en memoria con la misma semántica que el índice único de idActivo. */
class FakePrisma {
  activos = new Map<number, any>();
  reservas = new Map<number, any>();

  activo = { findUnique: async ({ where }: any) => this.activos.get(where.id) ?? null };
  usuarioSistema = { findUnique: async ({ where }: any) => ({ nombre: `Usuario ${where.id}`, email: 'x@x' }) };

  reservaActivo = {
    updateMany: async ({ where, data }: any) => {
      const r = this.reservas.get(where.idActivo);
      if (!r) return { count: 0 };
      const propia = r.idUsuario === where.OR[0].idUsuario;
      const vencida = r.expiraEn < where.OR[1].expiraEn.lt;
      if (!propia && !vencida) return { count: 0 };
      Object.assign(r, data);
      return { count: 1 };
    },
    create: async ({ data }: any) => {
      if (this.reservas.has(data.idActivo)) {
        throw new Prisma.PrismaClientKnownRequestError('dup', { code: 'P2002', clientVersion: 'x' });
      }
      this.reservas.set(data.idActivo, { ...data });
      return data;
    },
    findUnique: async ({ where }: any) => {
      const r = this.reservas.get(where.idActivo);
      return r ? { ...r, usuario: { nombre: `Usuario ${r.idUsuario}`, email: 'x@x' } } : null;
    },
    deleteMany: async ({ where }: any) => {
      const r = this.reservas.get(where.idActivo);
      if (r && r.idUsuario === where.idUsuario) {
        this.reservas.delete(where.idActivo);
        return { count: 1 };
      }
      return { count: 0 };
    },
  };
}

function crear() {
  const prisma = new FakePrisma();
  prisma.activos.set(1, { id: 1, estado: { nombreEstado: 'DISPONIBLE' } });
  prisma.activos.set(2, { id: 2, estado: { nombreEstado: 'ASIGNADO' } });
  const gateway = { emitirDisponibilidad: jest.fn() };
  return { prisma, gateway, service: new ReservasActivoService(prisma as any, gateway as any) };
}

describe('ReservasActivoService', () => {
  it('reserva por 5 minutos un activo disponible', async () => {
    const { service, prisma } = crear();
    const r = await service.reservar(1, 10);
    expect(r.segundosRestantes).toBe(RESERVA_TTL_MS / 1000);
    expect(prisma.reservas.get(1).idUsuario).toBe(10);
  });

  it('un segundo usuario recibe 409 con quién la tiene mientras la reserva está vigente', async () => {
    const { service } = crear();
    await service.reservar(1, 10);
    await expect(service.reservar(1, 20)).rejects.toMatchObject({
      response: { code: 'ACTIVO_RESERVADO', reservadoPor: 'Usuario 10' },
    });
  });

  it('el mismo usuario renueva el tiempo', async () => {
    const { service, prisma } = crear();
    await service.reservar(1, 10);
    prisma.reservas.get(1).expiraEn = new Date(Date.now() + 1000);
    await service.reservar(1, 10);
    expect(prisma.reservas.get(1).expiraEn.getTime()).toBeGreaterThan(Date.now() + RESERVA_TTL_MS - 5000);
  });

  it('una reserva vencida la puede tomar otro usuario', async () => {
    const { service, prisma } = crear();
    await service.reservar(1, 10);
    prisma.reservas.get(1).expiraEn = new Date(Date.now() - 1000);
    await service.reservar(1, 20);
    expect(prisma.reservas.get(1).idUsuario).toBe(20);
  });

  it('dos solicitudes simultáneas: solo una gana', async () => {
    const { service } = crear();
    const resultados = await Promise.allSettled([service.reservar(1, 10), service.reservar(1, 20)]);
    expect(resultados.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const perdedor = resultados.find((r) => r.status === 'rejected') as PromiseRejectedResult;
    expect(perdedor.reason).toBeInstanceOf(ConflictException);
  });

  it('no reserva activos que no están disponibles ni inexistentes', async () => {
    const { service } = crear();
    await expect(service.reservar(2, 10)).rejects.toBeInstanceOf(ConflictException);
    await expect(service.reservar(99, 10)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('liberar solo borra la reserva propia', async () => {
    const { service, prisma } = crear();
    await service.reservar(1, 10);
    await service.liberar(1, 20);
    expect(prisma.reservas.has(1)).toBe(true);
    await service.liberar(1, 10);
    expect(prisma.reservas.has(1)).toBe(false);
  });

  it('exigirLibrePara bloquea a otro usuario solo si la reserva está vigente', async () => {
    const { service, prisma } = crear();
    await service.reservar(1, 10);
    await expect(service.exigirLibrePara(1, 20, prisma as any)).rejects.toBeInstanceOf(ConflictException);
    await expect(service.exigirLibrePara(1, 10, prisma as any)).resolves.toBeUndefined();
    prisma.reservas.get(1).expiraEn = new Date(Date.now() - 1);
    await expect(service.exigirLibrePara(1, 20, prisma as any)).resolves.toBeUndefined();
  });

  it('emite por WebSocket al reservar, al liberar y al asignar; un fallo del socket no rompe la operación', async () => {
    const { service, gateway } = crear();
    await service.reservar(1, 10);
    expect(gateway.emitirDisponibilidad).toHaveBeenLastCalledWith(
      expect.objectContaining({ idActivo: 1, accion: 'RESERVADA', idUsuario: 10, reservadoPor: 'Usuario 10' }),
    );
    await service.liberar(1, 20); // ajena: no emite
    expect(gateway.emitirDisponibilidad).toHaveBeenCalledTimes(1);
    await service.liberar(1, 10);
    expect(gateway.emitirDisponibilidad).toHaveBeenLastCalledWith({ idActivo: 1, accion: 'LIBERADA' });
    service.notificarAsignadas([1, 2]);
    expect(gateway.emitirDisponibilidad).toHaveBeenCalledWith({ idActivo: 2, accion: 'ASIGNADA' });
    gateway.emitirDisponibilidad.mockImplementation(() => {
      throw new Error('socket caído');
    });
    await expect(service.reservar(1, 10)).resolves.toBeDefined();
  });
});
