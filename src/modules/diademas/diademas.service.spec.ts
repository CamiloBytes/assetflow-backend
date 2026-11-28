import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { RolNombre } from '../../common/enums/rol.enum';
import { SolicitudesService } from '../solicitudes/solicitudes.service';
import { DiademasService } from './diademas.service';

/**
 * Fake Prisma en memoria con el subconjunto que usan DiademasService.reaparicion() y el
 * SolicitudesService REAL que este llama (se prueba el flujo completo, no un mock de él).
 */
class FakePrisma {
  $queryRaw = async () => [];
  activos = new Map<number, any>();
  solicitudes = new Map<number, any>();
  historial: any[] = [];
  private nextSolicitudId = 1;
  private nextHistorialId = 1;

  private readonly estadosPorNombre = new Map(
    ['DISPONIBLE', 'ASIGNADO', 'EN_GARANTIA', 'DADO_DE_BAJA', 'EN_REVISION'].map((nombre, i) => [
      nombre,
      { id: i + 1, nombreEstado: nombre },
    ]),
  );

  activo = {
    findFirst: async ({ where }: any) => {
      const activo = this.activos.get(where.id);
      if (!activo || activo.idCategoriaActivo !== (where.idCategoriaActivo ?? 1)) return null;
      return { ...activo, estado: this.estadoPorId(activo.idEstado) };
    },
    findUnique: async ({ where }: any) => {
      const activo =
        where.numeroActivo !== undefined
          ? [...this.activos.values()].find((a) => a.numeroActivo === where.numeroActivo)
          : this.activos.get(where.id);
      return activo ? { ...activo, estado: this.estadoPorId(activo.idEstado) } : null;
    },
    findUniqueOrThrow: async ({ where }: any) => {
      const activo = this.activos.get(where.id);
      return { ...activo, estado: this.estadoPorId(activo.idEstado) };
    },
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
    findFirst: async ({ where }: any) =>
      [...this.solicitudes.values()].find(
        (s) =>
          s.idActivo === where.idActivo &&
          (where.tipoSolicitud?.not ? s.tipoSolicitud !== where.tipoSolicitud.not : s.tipoSolicitud === where.tipoSolicitud) &&
          (where.estadoSolicitud?.in ? where.estadoSolicitud.in.includes(s.estadoSolicitud) : s.estadoSolicitud === where.estadoSolicitud),
      ) ?? null,
    findMany: async ({ where }: any) =>
      [...this.solicitudes.values()].filter(
        (s) =>
          s.idActivo === where.idActivo &&
          where.estadoSolicitud.in.includes(s.estadoSolicitud) &&
          where.tipoSolicitud.in.includes(s.tipoSolicitud),
      ),
    create: async ({ data }: any) => {
      const nueva = { id: this.nextSolicitudId++, estadoSolicitud: 'PENDIENTE', ...data };
      this.solicitudes.set(nueva.id, nueva);
      return nueva;
    },
    update: async ({ where, data }: any) => {
      const s = this.solicitudes.get(where.id);
      Object.assign(s, data);
      return s;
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

  private estadoPorId(id: number) {
    return [...this.estadosPorNombre.values()].find((e) => e.id === id)!;
  }

  seedActivo(overrides: Partial<any> & { id: number; numeroActivo: string }) {
    const activo = { idCategoriaActivo: 1, idTipoActivo: 1, idEstado: 4 /* DADO_DE_BAJA */, ...overrides };
    this.activos.set(activo.id, activo);
    return activo;
  }

  seedSolicitud(overrides: Partial<any> & { idActivo: number; tipoSolicitud: string }) {
    const s = { id: this.nextSolicitudId++, estadoSolicitud: 'PENDIENTE', idAsignacionOrigen: 10, ...overrides };
    this.solicitudes.set(s.id, s);
    return s;
  }

  estadoDe(idActivo: number): string {
    return this.estadoPorId(this.activos.get(idActivo).idEstado).nombreEstado;
  }
}

function crearService(prisma: FakePrisma) {
  const solicitudes = new SolicitudesService(
    prisma as any,
    { enviar: jest.fn() } as any,
    { notificarUsuario: jest.fn(), notificarRol: jest.fn() } as any,
    { accesoDe: jest.fn().mockResolvedValue({ todas: true, editar: [], ver: [] }) } as any,
  );
  return new DiademasService(prisma as any, {} as any, {} as any, solicitudes);
}

const ADMIN = RolNombre.ADMIN_ACTIVOS_TI;
const TECNICO_II = RolNombre.TECNICO_II;

describe('DiademasService.reaparicion — una unidad que se daba por perdida reaparece', () => {
  describe('sin placa a la mano (lo normal): se crea la solicitud REPLAQUETEO', () => {
    it('unidad DADO_DE_BAJA funcional -> solicitud pendiente; la unidad sigue dada de baja hasta que se apruebe', async () => {
      const prisma = new FakePrisma();
      prisma.seedActivo({ id: 1, numeroActivo: 'DIA-001' });
      const service = crearService(prisma);

      const r = await service.reaparicion(1, { funcional: true, motivo: 'apareció en bodega' }, 9, TECNICO_II);

      expect(r.solicitud).toMatchObject({ tipoSolicitud: 'REPLAQUETEO', estadoSolicitud: 'PENDIENTE', placaAnterior: 'DIA-001' });
      expect(prisma.estadoDe(1)).toBe('DADO_DE_BAJA');
      expect(prisma.activos.get(1).numeroActivo).toBe('DIA-001');
      expect(prisma.historial.some((h) => h.accion === 'REAPARICION')).toBe(true);
    });

    it('la baja pendiente de una unidad EN_REVISION se cancela, y los descuentos se informan sin tocarlos', async () => {
      const prisma = new FakePrisma();
      prisma.seedActivo({ id: 1, numeroActivo: 'DIA-001', idEstado: 5 }); // EN_REVISION
      const baja = prisma.seedSolicitud({ idActivo: 1, tipoSolicitud: 'BAJA', estadoSolicitud: 'APROBADA_NIVEL_1' });
      const descuento = prisma.seedSolicitud({ idActivo: 1, tipoSolicitud: 'DESCUENTO' });
      const service = crearService(prisma);

      const r = await service.reaparicion(1, { funcional: true }, 9, TECNICO_II);

      expect(r.bajasCanceladas).toEqual([baja.id]);
      expect(r.descuentosPendientes).toEqual([descuento.id]);
      expect(prisma.solicitudes.get(baja.id)).toMatchObject({ estadoSolicitud: 'RECHAZADA' });
      expect(prisma.solicitudes.get(descuento.id)).toMatchObject({ estadoSolicitud: 'PENDIENTE' });
      expect(prisma.estadoDe(1)).toBe('EN_REVISION');
    });

    it('ya hay un replaqueteo pendiente -> 400 y NO se cancela la baja', async () => {
      const prisma = new FakePrisma();
      prisma.seedActivo({ id: 1, numeroActivo: 'DIA-001', idEstado: 5 });
      const baja = prisma.seedSolicitud({ idActivo: 1, tipoSolicitud: 'BAJA' });
      prisma.seedSolicitud({ idActivo: 1, tipoSolicitud: 'REPLAQUETEO', idAsignacionOrigen: null });
      const service = crearService(prisma);

      await expect(service.reaparicion(1, { funcional: true }, 9, TECNICO_II)).rejects.toThrow(BadRequestException);
      expect(prisma.solicitudes.get(baja.id).estadoSolicitud).toBe('PENDIENTE');
    });
  });

  describe('ADMIN_ACTIVOS_TI con la placa a la mano: se aprueba en el acto', () => {
    it('placa NUEVA -> la misma fila (no se crea otra) queda DISPONIBLE con esa placa y se reactiva de la baja', async () => {
      const prisma = new FakePrisma();
      prisma.seedActivo({ id: 1, numeroActivo: 'DIA-001' });
      const service = crearService(prisma);

      const r = await service.reaparicion(1, { funcional: true, nuevaPlaca: 'DIA-100' }, 9, ADMIN);

      expect(prisma.activos.size).toBe(1);
      expect(prisma.activos.get(1).numeroActivo).toBe('DIA-100');
      expect(prisma.estadoDe(1)).toBe('DISPONIBLE');
      expect(r.solicitud).toMatchObject({ estadoSolicitud: 'APROBADA', placaAnterior: 'DIA-001', placaNueva: 'DIA-100' });
      expect(prisma.historial.find((h) => h.accion === 'REPLAQUETEO').detalles).toMatchObject({ reactivadaDeBaja: true, conservaPlaca: false });
    });

    it('la MISMA placa -> se reactiva conservando la placa', async () => {
      const prisma = new FakePrisma();
      prisma.seedActivo({ id: 1, numeroActivo: 'DIA-001' });
      const service = crearService(prisma);

      await service.reaparicion(1, { funcional: true, nuevaPlaca: 'DIA-001' }, 9, ADMIN);

      expect(prisma.activos.get(1).numeroActivo).toBe('DIA-001');
      expect(prisma.estadoDe(1)).toBe('DISPONIBLE');
      expect(prisma.historial.find((h) => h.accion === 'REPLAQUETEO').detalles.conservaPlaca).toBe(true);
    });

    it('una placa que ya usa otro activo se rechaza', async () => {
      const prisma = new FakePrisma();
      prisma.seedActivo({ id: 1, numeroActivo: 'DIA-001' });
      prisma.seedActivo({ id: 2, numeroActivo: 'DIA-002', idEstado: 1 });
      const service = crearService(prisma);

      await expect(service.reaparicion(1, { funcional: true, nuevaPlaca: 'DIA-002' }, 9, ADMIN)).rejects.toThrow(/ya está en uso/);
      expect(prisma.activos.get(1).numeroActivo).toBe('DIA-001');
    });

    it('un rol que no es ADMIN_ACTIVOS_TI no puede registrar placa (403)', async () => {
      const prisma = new FakePrisma();
      prisma.seedActivo({ id: 1, numeroActivo: 'DIA-001' });
      const service = crearService(prisma);

      await expect(service.reaparicion(1, { funcional: true, nuevaPlaca: 'DIA-100' }, 9, TECNICO_II)).rejects.toThrow(ForbiddenException);
      expect(prisma.solicitudes.size).toBe(0);
    });
  });

  it('no funcional -> confirma la baja, sin solicitud ni cambio de estado', async () => {
    const prisma = new FakePrisma();
    prisma.seedActivo({ id: 1, numeroActivo: 'DIA-001' });
    const service = crearService(prisma);

    const r = await service.reaparicion(1, { funcional: false }, 9, TECNICO_II);

    expect(r.solicitud).toBeNull();
    expect(prisma.estadoDe(1)).toBe('DADO_DE_BAJA');
    expect(prisma.solicitudes.size).toBe(0);
    expect(prisma.historial.some((h) => h.accion === 'REAPARICION_BAJA_CONFIRMADA')).toBe(true);
  });

  it('rechaza una unidad que no se daba por perdida (DISPONIBLE, o EN_REVISION sin baja pendiente)', async () => {
    const prisma = new FakePrisma();
    prisma.seedActivo({ id: 1, numeroActivo: 'DIA-001', idEstado: 1 });
    prisma.seedActivo({ id: 2, numeroActivo: 'DIA-002', idEstado: 5 });
    const service = crearService(prisma);

    await expect(service.reaparicion(1, { funcional: true }, 9, ADMIN)).rejects.toThrow(BadRequestException);
    await expect(service.reaparicion(2, { funcional: true }, 9, ADMIN)).rejects.toThrow(BadRequestException);
  });

  it('404 si la diadema no existe', async () => {
    const service = crearService(new FakePrisma());
    await expect(service.reaparicion(999, { funcional: true }, 9, ADMIN)).rejects.toThrow(NotFoundException);
  });
});
