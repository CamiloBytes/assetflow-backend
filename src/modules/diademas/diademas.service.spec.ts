import { BadRequestException, NotFoundException } from '@nestjs/common';
import { DiademasService } from './diademas.service';

/** Fake Prisma en memoria: solo el subconjunto que usa DiademasService.reaparicion(). */
class FakePrisma {
  activos = new Map<number, any>();
  replaqueteos: any[] = [];
  historial: any[] = [];
  private nextActivoId: number;
  private nextReplaqueteoId = 1;
  private nextHistorialId = 1;

  private readonly estadosPorNombre = new Map(
    ['DISPONIBLE', 'ASIGNADO', 'EN_GARANTIA', 'DADO_DE_BAJA', 'EN_REVISION'].map((nombre, i) => [
      nombre,
      { id: i + 1, nombreEstado: nombre },
    ]),
  );

  constructor(primerIdLibre = 100) {
    this.nextActivoId = primerIdLibre;
  }

  activo = {
    findFirst: async ({ where }: any) => {
      const activo = this.activos.get(where.id);
      if (!activo || activo.idCategoriaActivo !== where.idCategoriaActivo) return null;
      return { ...activo, estado: this.estadoPorId(activo.idEstado) };
    },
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

  estado = {
    findUniqueOrThrow: async ({ where }: any) => {
      const estado = this.estadosPorNombre.get(where.nombreEstado);
      if (!estado) throw new Error(`Estado no seedeado: ${where.nombreEstado}`);
      return estado;
    },
  };

  replaqueteoActivo = {
    create: async ({ data }: any) => {
      const r = { id: this.nextReplaqueteoId++, ...data };
      this.replaqueteos.push(r);
      return r;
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

  estadoDe(idActivo: number): string {
    return this.estadoPorId(this.activos.get(idActivo).idEstado).nombreEstado;
  }
}

function crearService(prisma: FakePrisma) {
  return new DiademasService(prisma as any, {} as any, {} as any, {} as any);
}

describe('DiademasService.reaparicion — unidad ya dada de baja reaparece', () => {
  // 7/8. Aparición posterior + replaqueteo de la ORIGINAL
  it('funcional -> crea una fila NUEVA con la placa nueva, NO reactiva la fila original (irreversible)', async () => {
    const prisma = new FakePrisma();
    prisma.seedActivo({ id: 1, numeroActivo: 'DIA-001' });
    const service = crearService(prisma);

    const resultado = await service.reaparicion(1, { funcional: true, nuevaPlaca: 'DIA-100', motivo: 'apareció' }, 9);

    // La fila original nunca cambia de id ni de estado: sigue DADO_DE_BAJA para siempre.
    expect(prisma.estadoDe(1)).toBe('DADO_DE_BAJA');
    expect(prisma.activos.get(1).numeroActivo).toBe('DIA-001');

    // La nueva fila es una unidad distinta (id distinto), DISPONIBLE, con la placa nueva.
    expect(resultado.activo.id).not.toBe(1);
    expect(resultado.activo.numeroActivo).toBe('DIA-100');
    expect(prisma.estadoDe(resultado.activo.id)).toBe('DISPONIBLE');

    // El enlace de linaje queda registrado.
    expect(resultado.replaqueteo).not.toBeNull();
    expect(resultado.replaqueteo?.idActivoAnterior).toBe(1);
    expect(resultado.replaqueteo?.idActivoNuevo).toBe(resultado.activo.id);
    expect(resultado.replaqueteo?.idUsuario).toBe(9);
  });

  it('no funcional -> confirma la baja, no crea fila nueva ni cambia el estado', async () => {
    const prisma = new FakePrisma();
    prisma.seedActivo({ id: 1, numeroActivo: 'DIA-001' });
    const service = crearService(prisma);

    const resultado = await service.reaparicion(1, { funcional: false }, 9);

    expect(resultado.replaqueteo).toBeNull();
    expect(prisma.estadoDe(1)).toBe('DADO_DE_BAJA');
    expect(prisma.replaqueteos).toHaveLength(0);
    expect(prisma.historial.some((h) => h.accion === 'REAPARICION_BAJA_CONFIRMADA')).toBe(true);
  });

  // 9/20. No reutilizar una placa ya dada de baja para la fila nueva
  it('rechaza replaquetear con una placa que ya está en uso (dada de baja o no)', async () => {
    const prisma = new FakePrisma();
    prisma.seedActivo({ id: 1, numeroActivo: 'DIA-001' });
    prisma.seedActivo({ id: 2, numeroActivo: 'DIA-002', idEstado: 1 }); // ya existe, DISPONIBLE
    const service = crearService(prisma);

    await expect(service.reaparicion(1, { funcional: true, nuevaPlaca: 'DIA-002' }, 9)).rejects.toThrow(
      BadRequestException,
    );
    // Sin efectos secundarios: la fila original sigue igual, no se creó nada nuevo.
    expect(prisma.estadoDe(1)).toBe('DADO_DE_BAJA');
    expect(prisma.replaqueteos).toHaveLength(0);
  });

  it('rechaza reaparición sobre una unidad que NO está DADO_DE_BAJA', async () => {
    const prisma = new FakePrisma();
    prisma.seedActivo({ id: 1, numeroActivo: 'DIA-001', idEstado: 1 }); // DISPONIBLE
    const service = crearService(prisma);

    await expect(service.reaparicion(1, { funcional: true, nuevaPlaca: 'DIA-100' }, 9)).rejects.toThrow(
      BadRequestException,
    );
  });

  it('404 si la diadema no existe', async () => {
    const prisma = new FakePrisma();
    const service = crearService(prisma);
    await expect(service.reaparicion(999, { funcional: true, nuevaPlaca: 'X' }, 9)).rejects.toThrow(NotFoundException);
  });

  // 17. Un descuento/baja histórico no se borra porque la unidad reapareció (no hay Solicitud
  // involucrada en reaparicion() en absoluto: la baja/descuento ya quedaron aprobados aparte).
  it('reaparecer y replaquetear no toca Solicitudes existentes (el histórico de descuento/baja permanece intacto)', async () => {
    const prisma = new FakePrisma();
    prisma.seedActivo({ id: 1, numeroActivo: 'DIA-001' });
    const service = crearService(prisma);

    await service.reaparicion(1, { funcional: true, nuevaPlaca: 'DIA-100' }, 9);

    // reaparicion() no expone ni modifica solicitudes; solo Activo/ReplaqueteoActivo/Historial.
    expect(Object.keys(prisma)).not.toContain('solicitud');
  });
});
