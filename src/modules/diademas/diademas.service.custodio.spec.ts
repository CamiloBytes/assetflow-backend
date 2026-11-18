import { DiademasService } from './diademas.service';

/**
 * Fake Prisma en memoria: solo el subconjunto de DiademasService.findAll()/findOne() relevante
 * para el custodio actual (asignación abierta) — filtro `custodio` y el campo `custodio` en la
 * respuesta. Independiente del fake de diademas.service.spec.ts (ese cubre reaparicion()).
 */
class FakePrisma {
  activos: any[] = [];
  asignaciones: any[] = [];
  empleados = new Map<number, any>();

  private estadoDe(nombreEstado: string) {
    const mapa: Record<string, number> = { DISPONIBLE: 1, ASIGNADO: 2, EN_GARANTIA: 3, DADO_DE_BAJA: 4, EN_REVISION: 5 };
    return { id: mapa[nombreEstado], nombreEstado };
  }

  activo = {
    findMany: async ({ where, skip = 0, take }: any) => {
      const filtrados = this.activos.filter((a) => this.coincide(a, where));
      return filtrados.slice(skip, skip + take).map((a) => this.conRelaciones(a));
    },
    count: async ({ where }: any) => this.activos.filter((a) => this.coincide(a, where)).length,
    findFirst: async ({ where }: any) => {
      const activo = this.activos.find((a) => a.id === where.id && a.idCategoriaActivo === (where.idCategoriaActivo ?? 1));
      return activo ? this.conRelaciones(activo) : null;
    },
  };

  private coincide(activo: any, where: any): boolean {
    if (where.idCategoriaActivo !== undefined && activo.idCategoriaActivo !== where.idCategoriaActivo) return false;
    if (where.asignaciones?.some) {
      const cond = where.asignaciones.some;
      const match = this.asignaciones.some((asig) => {
        if (asig.idActivo !== activo.id) return false;
        if ('fechaDevolucion' in cond && asig.fechaDevolucion !== cond.fechaDevolucion) return false;
        if (cond.empleado?.idArea !== undefined) {
          const empleado = this.empleados.get(asig.idEmpleado);
          if (empleado?.area?.id !== cond.empleado.idArea) return false;
        }
        if (cond.empleado?.OR) {
          const empleado = this.empleados.get(asig.idEmpleado);
          if (!empleado) return false;
          const texto = (cond.empleado.OR[0]?.nombre?.contains ?? '').toLowerCase();
          return empleado.nombre.toLowerCase().includes(texto) || empleado.identificacion.includes(texto);
        }
        return true;
      });
      if (!match) return false;
    }
    return true;
  }

  private conRelaciones(activo: any) {
    const asignacionAbierta = this.asignaciones.find((a) => a.idActivo === activo.id && a.fechaDevolucion === null);
    return {
      ...activo,
      estado: this.estadoDe(activo.estadoNombre),
      tipoActivo: { marca: activo.marca, modelo: activo.modelo ?? null, identificadorPadre: activo.marca },
      asignaciones: asignacionAbierta ? [{ ...asignacionAbierta, empleado: this.empleados.get(asignacionAbierta.idEmpleado) }] : [],
    };
  }

  seedActivo(overrides: Partial<any> & { id: number; numeroActivo: string }) {
    const activo = { idCategoriaActivo: 1, estadoNombre: 'DISPONIBLE', marca: 'LOGITECH', ...overrides };
    this.activos.push(activo);
    return activo;
  }

  seedEmpleado(overrides: Partial<any> & { id: number; nombre: string }) {
    const empleado = { identificacion: String(overrides.id), ...overrides };
    this.empleados.set(empleado.id, empleado);
    return empleado;
  }

  seedAsignacionAbierta(idActivo: number, idEmpleado: number) {
    this.asignaciones.push({ id: this.asignaciones.length + 1, idActivo, idEmpleado, fechaDevolucion: null });
  }

  seedAsignacionDevuelta(idActivo: number, idEmpleado: number) {
    this.asignaciones.push({ id: this.asignaciones.length + 1, idActivo, idEmpleado, fechaDevolucion: new Date() });
  }
}

function crearService(prisma: FakePrisma) {
  return new DiademasService(prisma as any, {} as any, {} as any, {} as any);
}

describe('DiademasService — custodio actual (asignación abierta)', () => {
  it('findAll() incluye el custodio actual cuando el activo está asignado', async () => {
    const prisma = new FakePrisma();
    prisma.seedActivo({ id: 1, numeroActivo: 'DIA-001', estadoNombre: 'ASIGNADO' });
    prisma.seedEmpleado({ id: 100, nombre: 'Juan Perez' });
    prisma.seedAsignacionAbierta(1, 100);
    const service = crearService(prisma);

    const resultado = await service.findAll();

    // Sin área cargada en el empleado, la campaña llega como null.
    expect(resultado.items[0].custodio).toEqual({ id: 100, nombre: 'Juan Perez', area: null });
  });

  it('findAll() trae la campaña del custodio y filtra por idArea (solo asignación abierta)', async () => {
    const prisma = new FakePrisma();
    prisma.seedActivo({ id: 1, numeroActivo: 'DIA-001', estadoNombre: 'ASIGNADO' });
    prisma.seedActivo({ id: 2, numeroActivo: 'DIA-002', estadoNombre: 'ASIGNADO' });
    prisma.seedEmpleado({ id: 100, nombre: 'Juan Perez', area: { id: 27, nombre: 'CLARO COLOMBIA' } });
    prisma.seedEmpleado({ id: 101, nombre: 'Ana Gomez', area: { id: 30, nombre: 'SANITAS' } });
    prisma.seedAsignacionAbierta(1, 100);
    prisma.seedAsignacionAbierta(2, 101);
    const service = crearService(prisma);

    const resultado = await service.findAll({ idArea: 27 });

    expect(resultado.items).toHaveLength(1);
    expect(resultado.items[0].custodio).toEqual({ id: 100, nombre: 'Juan Perez', area: { id: 27, nombre: 'CLARO COLOMBIA' } });
  });

  it('findAll() deja custodio en null cuando el activo está disponible (sin asignación abierta)', async () => {
    const prisma = new FakePrisma();
    prisma.seedActivo({ id: 1, numeroActivo: 'DIA-001', estadoNombre: 'DISPONIBLE' });
    const service = crearService(prisma);

    const resultado = await service.findAll();

    expect(resultado.items[0].custodio).toBeNull();
  });

  it('findAll() NO usa el custodio histórico: una diadema ya devuelta no muestra al empleado anterior', async () => {
    const prisma = new FakePrisma();
    prisma.seedActivo({ id: 1, numeroActivo: 'DIA-001', estadoNombre: 'DISPONIBLE' });
    prisma.seedEmpleado({ id: 100, nombre: 'Juan Perez' });
    prisma.seedAsignacionDevuelta(1, 100);
    const service = crearService(prisma);

    const resultado = await service.findAll();

    expect(resultado.items[0].custodio).toBeNull();
  });

  it('filtro custodio: encuentra la diadema por nombre del custodio actual', async () => {
    const prisma = new FakePrisma();
    prisma.seedActivo({ id: 1, numeroActivo: 'DIA-001', estadoNombre: 'ASIGNADO' });
    prisma.seedActivo({ id: 2, numeroActivo: 'DIA-002', estadoNombre: 'DISPONIBLE' });
    prisma.seedEmpleado({ id: 100, nombre: 'Juan Perez' });
    prisma.seedAsignacionAbierta(1, 100);
    const service = crearService(prisma);

    const resultado = await service.findAll({ custodio: 'Juan' });

    expect(resultado.items.map((i) => i.numeroActivo)).toEqual(['DIA-001']);
  });

  it('filtro custodio: NO devuelve una diadema disponible solo porque no tiene custodio', async () => {
    const prisma = new FakePrisma();
    prisma.seedActivo({ id: 1, numeroActivo: 'DIA-001', estadoNombre: 'DISPONIBLE' });
    const service = crearService(prisma);

    const resultado = await service.findAll({ custodio: 'Juan' });

    expect(resultado.items).toHaveLength(0);
  });

  it('filtro custodio: NO encuentra una diadema por un custodio histórico (ya devuelta)', async () => {
    const prisma = new FakePrisma();
    prisma.seedActivo({ id: 1, numeroActivo: 'DIA-001', estadoNombre: 'DISPONIBLE' });
    prisma.seedEmpleado({ id: 100, nombre: 'Juan Perez' });
    prisma.seedAsignacionDevuelta(1, 100);
    const service = crearService(prisma);

    const resultado = await service.findAll({ custodio: 'Juan' });

    expect(resultado.items).toHaveLength(0);
  });

  it('findOne() incluye el custodio actual junto con asignacionActual', async () => {
    const prisma = new FakePrisma();
    prisma.seedActivo({ id: 1, numeroActivo: 'DIA-001', estadoNombre: 'ASIGNADO' });
    prisma.seedEmpleado({ id: 100, nombre: 'Juan Perez' });
    prisma.seedAsignacionAbierta(1, 100);
    const service = crearService(prisma);

    const resultado = await service.findOne(1);

    expect(resultado.custodio).toEqual({ id: 100, nombre: 'Juan Perez' });
    expect(resultado.asignacionActual).not.toBeNull();
  });
});
