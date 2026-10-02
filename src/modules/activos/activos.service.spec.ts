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
      { numeroActivo: 'PC-001', idCategoriaActivo: 2, idTipoActivo: 1, fechaIngreso: '2026-01-01' } as any,
      1,
    );

    expect(activo.numeroActivo).toBe('PC-001');
  });
});
