import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { CATEGORIA_DIADEMA_ID } from '../../common/constants/categorias-activo.constant';
import { ActivosService } from './activos.service';

const OTRA_CATEGORIA = 2;

class FakePrisma {
  activos = new Map<number, any>();
  historial: any[] = [];
  falloP2002 = false;

  sede = {
    findUnique: async ({ where }: any) => ({ 1: { id: 1, codigo: '77-1', estado: true }, 2: { id: 2, codigo: '77-2', estado: true } } as Record<number, any>)[where.id] ?? null,
  };

  activo = {
    findUnique: async ({ where }: any) =>
      where.numeroActivo !== undefined
        ? ([...this.activos.values()].find((a) => a.numeroActivo === where.numeroActivo) ?? null)
        : (this.activos.get(where.id) ?? null),
    findUniqueOrThrow: async ({ where }: any) => {
      const a = this.activos.get(where.id);
      if (!a) throw new Error('no existe');
      return a;
    },
    findFirst: async ({ where }: any) =>
      [...this.activos.values()].find(
        (a) => a.id !== where.id.not && a.serial && a.serial.toLowerCase() === where.serial.equals.toLowerCase(),
      ) ?? null,
    update: async ({ where, data }: any) => {
      if (this.falloP2002) {
        throw new Prisma.PrismaClientKnownRequestError('dup', { code: 'P2002', clientVersion: 'x' });
      }
      const { sede, ...resto } = data;
      const actualizado = { ...this.activos.get(where.id), ...resto, ...(sede?.connect ? { idSede: sede.connect.id } : {}) };
      this.activos.set(where.id, actualizado);
      return actualizado;
    },
  };

  historialActivo = {
    create: async ({ data }: any) => {
      this.historial.push(data);
      return data;
    },
  };

  async $queryRaw(_strings: TemplateStringsArray, id: number) {
    return this.activos.has(id) ? [{ id }] : [];
  }

  async $transaction(cb: (tx: this) => Promise<any>) {
    return cb(this);
  }

  seed(a: Partial<any> & { id: number; numeroActivo: string }) {
    this.activos.set(a.id, {
      idCategoriaActivo: CATEGORIA_DIADEMA_ID,
      serial: null,
      valorActivo: null,
      estado: { nombreEstado: 'DISPONIBLE' },
      ...a,
    });
  }
}

describe('ActivosService.corregir', () => {
  let prisma: FakePrisma;
  let service: ActivosService;
  const soloDiademas = { soloCategoria: CATEGORIA_DIADEMA_ID };

  beforeEach(() => {
    prisma = new FakePrisma();
    service = new ActivosService(prisma as any);
    prisma.seed({ id: 1, numeroActivo: 'D-001', serial: 'SN-1', valorActivo: new Prisma.Decimal('100000') });
    prisma.seed({ id: 2, numeroActivo: 'D-002', serial: 'SN-2' });
  });

  it('corrige placa, serial y valor, y deja en el historial el valor anterior y el nuevo', async () => {
    const r = await service.corregir(1, { numeroActivo: 'D-100', serial: 'SN-100', valorActivo: 150000 }, 9, soloDiademas);

    expect(r).toMatchObject({ numeroActivo: 'D-100', serial: 'SN-100', valorActivo: 150000 });
    expect(prisma.historial).toEqual([
      {
        idActivo: 1,
        idUsuario: 9,
        accion: 'CORRECCION_DATOS',
        detalles: {
          cambios: {
            numeroActivo: { antes: 'D-001', despues: 'D-100' },
            serial: { antes: 'SN-1', despues: 'SN-100' },
            valorActivo: { antes: 100000, despues: 150000 },
          },
        },
      },
    ]);
  });

  it('solo toca lo enviado: no cambia el resto de campos', async () => {
    await service.corregir(1, { valorActivo: 5 }, 9, soloDiademas);
    expect(prisma.activos.get(1)).toMatchObject({ numeroActivo: 'D-001', serial: 'SN-1', valorActivo: 5 });
    expect(Object.keys(prisma.historial[0].detalles.cambios)).toEqual(['valorActivo']);
  });

  it('rechaza una placa que ya usa otro activo', async () => {
    await expect(service.corregir(1, { numeroActivo: 'D-002' }, 9, soloDiademas)).rejects.toThrow(/ya está en uso/);
    expect(prisma.historial).toHaveLength(0);
  });

  it('rechaza un serial de otro activo sin distinguir mayúsculas, pero deja re-guardar el propio', async () => {
    await expect(service.corregir(1, { serial: 'sn-2' }, 9, soloDiademas)).rejects.toThrow(/ya está registrado/);
    await expect(service.corregir(1, { serial: 'sn-1' }, 9, soloDiademas)).resolves.toBeDefined();
  });

  it('rechaza una petición sin campos o sin cambios reales', async () => {
    await expect(service.corregir(1, {}, 9, soloDiademas)).rejects.toThrow(/al menos un campo/);
    await expect(service.corregir(1, { numeroActivo: 'D-001', serial: 'SN-1' }, 9, soloDiademas)).rejects.toThrow(/nada que corregir/);
    expect(prisma.historial).toHaveLength(0);
  });

  it('no edita un activo DADO_DE_BAJA', async () => {
    prisma.seed({ id: 3, numeroActivo: 'D-003', estado: { nombreEstado: 'DADO_DE_BAJA' } });
    await expect(service.corregir(3, { valorActivo: 1 }, 9, soloDiademas)).rejects.toThrow(/dado de baja/);
    expect(prisma.activos.get(3).valorActivo).toBeNull();
  });

  it('responde 404 si no existe', async () => {
    await expect(service.corregir(99, { valorActivo: 1 }, 9, soloDiademas)).rejects.toThrow(NotFoundException);
  });

  it('respeta el reparto: /dispositivos no toca otras categorías y /activos no toca diademas', async () => {
    prisma.seed({ id: 4, numeroActivo: 'PC-1', idCategoriaActivo: OTRA_CATEGORIA });
    await expect(service.corregir(4, { valorActivo: 1 }, 9, soloDiademas)).rejects.toThrow(NotFoundException);
    await expect(service.corregir(1, { valorActivo: 1 }, 9, { excluirCategoria: CATEGORIA_DIADEMA_ID })).rejects.toThrow(NotFoundException);
    await expect(service.corregir(4, { valorActivo: 1 }, 9, { excluirCategoria: CATEGORIA_DIADEMA_ID })).resolves.toBeDefined();
  });

  it('traduce un P2002 por carrera a 400 en vez de 500', async () => {
    prisma.falloP2002 = true;
    await expect(service.corregir(1, { numeroActivo: 'D-NUEVA' }, 9, soloDiademas)).rejects.toThrow(BadRequestException);
  });

  it('completa la sede de un activo que no tiene (anterior a que fuera obligatoria)', async () => {
    prisma.seed({ id: 5, numeroActivo: 'D-005', idSede: null });
    const r = await service.corregir(5, { idSede: 2 }, 9, soloDiademas);
    expect(r.idSede).toBe(2);
    expect(prisma.historial[0].detalles.cambios.idSede).toEqual({ antes: null, despues: 2 });
  });

  it('NO cambia la sede de un activo que ya tiene una: eso es un traslado', async () => {
    prisma.seed({ id: 6, numeroActivo: 'D-006', idSede: 1 });
    await expect(service.corregir(6, { idSede: 2 }, 9, soloDiademas)).rejects.toThrow(/traslado/);
    expect(prisma.historial).toHaveLength(0);
  });

  it('al completar la sede rechaza una sede que no existe', async () => {
    prisma.seed({ id: 7, numeroActivo: 'D-007', idSede: null });
    await expect(service.corregir(7, { idSede: 99 }, 9, soloDiademas)).rejects.toThrow(/no existe/);
  });
});
