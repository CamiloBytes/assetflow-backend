import { BadRequestException } from '@nestjs/common';
import { ActivosService } from './activos.service';

/** Fake Prisma en memoria: solo lo que usa create() (incluida validarPlacaDisponible). */
class FakePrisma {
  activos = new Map<number, any>();
  tiposActivo = new Map<number, any>();
  historial: any[] = [];
  private nextActivoId = 1;
  private nextHistorialId = 1;

  activo = {
    findFirst: async ({ where }: any) =>
      [...this.activos.values()].find((a) => a.serial && a.serial.toLowerCase() === where.serial.equals.toLowerCase()) ?? null,
    findUnique: async ({ where }: any) => {
      if (where.numeroActivo !== undefined) {
        return [...this.activos.values()].find((a) => a.numeroActivo === where.numeroActivo) ?? null;
      }
      return this.activos.get(where.id) ?? null;
    },
    create: async ({ data }: any) => {
      const activo = { id: this.nextActivoId++, ...data };
      this.activos.set(activo.id, activo);
      return activo;
    },
  };

  tipoActivo = {
    findUnique: async ({ where }: any) => this.tiposActivo.get(where.id) ?? null,
  };

  // Sedes del catálogo: la 1 está activa, la 2 desactivada.
  sede = {
    findUnique: async ({ where }: any) =>
      ({ 1: { id: 1, codigo: '77-1', estado: true }, 2: { id: 2, codigo: 'TOBERIN', estado: false } } as Record<number, any>)[where.id] ?? null,
  };

  estado = {
    findUniqueOrThrow: async () => ({ id: 1, nombreEstado: 'DISPONIBLE' }),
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

  seedTipoActivo(overrides: Partial<any> & { id: number; idCategoriaActivo: number }) {
    this.tiposActivo.set(overrides.id, { identificadorPadre: 'TIPO', ...overrides });
  }

  // Simula una fila ya existente (p. ej. una diadema DADO_DE_BAJA cuya placa nunca se libera).
  seedActivo(overrides: Partial<any> & { id: number; numeroActivo: string }) {
    const activo = { idCategoriaActivo: 1, idTipoActivo: 1, idEstado: 4, ...overrides };
    this.activos.set(activo.id, activo);
    return activo;
  }
}

describe('ActivosService.create — no reutilizar placas (puntos 9 y 20 del ciclo de vida de devoluciones)', () => {
  it('rechaza con 400 legible una placa ya usada por CUALQUIER activo, incluido uno DADO_DE_BAJA', async () => {
    const prisma = new FakePrisma();
    prisma.seedTipoActivo({ id: 1, idCategoriaActivo: 2 });
    prisma.seedActivo({ id: 99, numeroActivo: 'DIA-001', idEstado: 4 /* DADO_DE_BAJA, fila nunca se borra */ });
    const service = new ActivosService(prisma as any);

    await expect(
      service.create(
        {
          numeroActivo: 'DIA-001',
          idCategoriaActivo: 2,
          idTipoActivo: 1,
          fechaIngreso: '2026-01-01',
        } as any,
        1,
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('permite crear con una placa nunca usada', async () => {
    const prisma = new FakePrisma();
    prisma.seedTipoActivo({ id: 1, idCategoriaActivo: 2 });
    const service = new ActivosService(prisma as any);

    const activo = await service.create(
      { numeroActivo: 'PC-001', idCategoriaActivo: 2, idTipoActivo: 1, idSede: 1, fechaIngreso: '2026-01-01' } as any,
      1,
    );

    expect(activo.numeroActivo).toBe('PC-001');
  });
});

describe('ActivosService — serial único (con él se identifica una unidad sin placa)', () => {
  const dtoCon = (numeroActivo: string, serial?: string) =>
    ({ numeroActivo, serial, idCategoriaActivo: 2, idTipoActivo: 1, idSede: 1, fechaIngreso: '2026-01-01' }) as any;

  it('rechaza con 400 legible un serial ya usado (sin distinguir mayúsculas), y dice en qué activo', async () => {
    const prisma = new FakePrisma();
    prisma.seedTipoActivo({ id: 1, idCategoriaActivo: 2 });
    prisma.seedActivo({ id: 99, numeroActivo: 'DIA-001', serial: 'SN-AAA' });
    const service = new ActivosService(prisma as any);

    await expect(service.create(dtoCon('DIA-002', 'sn-aaa'), 1)).rejects.toThrow(/DIA-001/);
    expect(prisma.activos.size).toBe(1);
  });

  it('un activo sin serial no choca con nadie, y un serial nuevo se acepta', async () => {
    const prisma = new FakePrisma();
    prisma.seedTipoActivo({ id: 1, idCategoriaActivo: 2 });
    prisma.seedActivo({ id: 99, numeroActivo: 'DIA-001', serial: 'SN-AAA' });
    const service = new ActivosService(prisma as any);

    await expect(service.create(dtoCon('DIA-002'), 1)).resolves.toMatchObject({ numeroActivo: 'DIA-002' });
    await expect(service.create(dtoCon('DIA-003', 'SN-NUEVO'), 1)).resolves.toMatchObject({ serial: 'SN-NUEVO' });
  });
});

describe('ActivosService.create — todo activo queda atado a una sede', () => {
  const dto = (idSede: number) =>
    ({ numeroActivo: 'PC-001', idCategoriaActivo: 2, idTipoActivo: 1, idSede, fechaIngreso: '2026-01-01' }) as any;

  it('guarda la sede en el activo y en el historial de ingreso', async () => {
    const prisma = new FakePrisma();
    prisma.seedTipoActivo({ id: 1, idCategoriaActivo: 2 });
    const service = new ActivosService(prisma as any);

    const activo = await service.create(dto(1), 1);

    expect(activo.idSede).toBe(1);
    expect(prisma.historial[0].detalles).toMatchObject({ idSede: 1 });
  });

  it('rechaza una sede que no existe, sin crear nada', async () => {
    const prisma = new FakePrisma();
    prisma.seedTipoActivo({ id: 1, idCategoriaActivo: 2 });
    const service = new ActivosService(prisma as any);

    await expect(service.create(dto(99), 1)).rejects.toThrow(/sede #99 no existe/);
    expect(prisma.activos.size).toBe(0);
  });

  it('rechaza una sede desactivada', async () => {
    const prisma = new FakePrisma();
    prisma.seedTipoActivo({ id: 1, idCategoriaActivo: 2 });
    const service = new ActivosService(prisma as any);

    await expect(service.create(dto(2), 1)).rejects.toThrow(/desactivada/);
    expect(prisma.activos.size).toBe(0);
  });
});
