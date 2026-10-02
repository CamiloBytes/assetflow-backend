import { EmpleadosService } from './empleados.service';
import { EmployeeSearchDto } from './dto/employee-search.dto';

/**
 * Fake Prisma en memoria: solo el subconjunto de EmpleadosService.buscar() (estadoLaboral, `q`
 * y el filtro `NOT { asignaciones: { some: { fechaDevolucion: null, activo: { idCategoriaActivo } } } }`
 * usado para excluir empleados con un activo activo de cierta categoría — sección "asignación").
 */
class FakePrisma {
  empleados: any[] = [];
  asignaciones: any[] = [];
  activos = new Map<number, any>();

  empleado = {
    findMany: async ({ where, skip = 0, take }: any) => {
      const filtrados = this.empleados.filter((e) => this.coincide(e, where)).sort((a, b) => a.nombre.localeCompare(b.nombre));
      return filtrados.slice(skip, skip + take).map((e) => ({ ...e, area: null }));
    },
    count: async ({ where }: any) => this.empleados.filter((e) => this.coincide(e, where)).length,
  };

  private coincide(empleado: any, where: any): boolean {
    if (where.estadoLaboral && empleado.estadoLaboral !== where.estadoLaboral) return false;

    if (where.OR) {
      const q = where.OR[0]?.nombre?.contains?.toLowerCase();
      if (q && !empleado.nombre.toLowerCase().includes(q) && !empleado.identificacion.includes(q)) return false;
    }

    if (where.NOT?.asignaciones?.some) {
      const cond = where.NOT.asignaciones.some;
      const tieneAsignacionQueExcluye = this.asignaciones.some((a) => {
        if (a.idEmpleado !== empleado.id) return false;
        if ('fechaDevolucion' in cond && a.fechaDevolucion !== cond.fechaDevolucion) return false;
        if (cond.activo?.idCategoriaActivo !== undefined) {
          const activo = this.activos.get(a.idActivo);
          if (activo?.idCategoriaActivo !== cond.activo.idCategoriaActivo) return false;
        }
        return true;
      });
      if (tieneAsignacionQueExcluye) return false;
    }

    return true;
  }

  seedEmpleado(overrides: Partial<any> & { id: number; nombre: string }) {
    const empleado = { estadoLaboral: 'ACTIVO', identificacion: String(overrides.id), ...overrides };
    this.empleados.push(empleado);
    return empleado;
  }

  seedActivo(overrides: Partial<any> & { id: number; idCategoriaActivo: number }) {
    this.activos.set(overrides.id, overrides);
    return overrides;
  }

  seedAsignacion(overrides: Partial<any> & { idEmpleado: number; idActivo: number }) {
    const asignacion = { fechaDevolucion: null, ...overrides };
    this.asignaciones.push(asignacion);
    return asignacion;
  }
}

function crearService(prisma: FakePrisma) {
  return new EmpleadosService(prisma as any);
}

function dto(overrides: Partial<EmployeeSearchDto> = {}): EmployeeSearchDto {
  return { ...overrides } as EmployeeSearchDto;
}

describe('EmpleadosService.buscar — separación asignación/devolución', () => {
  it('idCategoriaActivoDisponible excluye empleados con un activo activo de esa categoría (uso: asignación)', async () => {
    const prisma = new FakePrisma();
    prisma.seedEmpleado({ id: 1, nombre: 'Juan Perez' }); // ya tiene diadema
    prisma.seedEmpleado({ id: 2, nombre: 'Ana Gomez' }); // sin diadema
    prisma.seedActivo({ id: 10, idCategoriaActivo: 1 });
    prisma.seedAsignacion({ idEmpleado: 1, idActivo: 10 });
    const service = crearService(prisma);

    const resultado = await service.buscar(dto({ idCategoriaActivoDisponible: 1 }));

    expect(resultado.items.map((e) => e.id)).toEqual([2]);
  });

  it('no excluye a un empleado cuya asignación de esa categoría ya fue devuelta', async () => {
    const prisma = new FakePrisma();
    prisma.seedEmpleado({ id: 1, nombre: 'Juan Perez' });
    prisma.seedActivo({ id: 10, idCategoriaActivo: 1 });
    prisma.seedAsignacion({ idEmpleado: 1, idActivo: 10, fechaDevolucion: new Date() });
    const service = crearService(prisma);

    const resultado = await service.buscar(dto({ idCategoriaActivoDisponible: 1 }));

    expect(resultado.items.map((e) => e.id)).toEqual([1]);
  });

  it('no excluye por tener un activo de OTRA categoría (ej. cámara) cuando se filtra por diademas', async () => {
    const prisma = new FakePrisma();
    prisma.seedEmpleado({ id: 1, nombre: 'Juan Perez' });
    prisma.seedActivo({ id: 20, idCategoriaActivo: 2 }); // cámara
    prisma.seedAsignacion({ idEmpleado: 1, idActivo: 20 });
    const service = crearService(prisma);

    const resultado = await service.buscar(dto({ idCategoriaActivoDisponible: 1 }));

    expect(resultado.items.map((e) => e.id)).toEqual([1]);
  });

  it('sin idCategoriaActivoDisponible, no filtra por activos (uso: devolución, incluye activos e inactivos)', async () => {
    const prisma = new FakePrisma();
    prisma.seedEmpleado({ id: 1, nombre: 'Juan Perez', estadoLaboral: 'ACTIVO' });
    prisma.seedEmpleado({ id: 2, nombre: 'Ana Gomez', estadoLaboral: 'INACTIVO' });
    prisma.seedActivo({ id: 10, idCategoriaActivo: 1 });
    prisma.seedAsignacion({ idEmpleado: 1, idActivo: 10 });
    const service = crearService(prisma);

    const resultado = await service.buscar(dto());

    expect(resultado.items.map((e) => e.id).sort()).toEqual([1, 2]);
  });

  it('combina estadoLaboral=ACTIVO + idCategoriaActivoDisponible (uso real de la búsqueda para asignación)', async () => {
    const prisma = new FakePrisma();
    prisma.seedEmpleado({ id: 1, nombre: 'Juan Perez', estadoLaboral: 'ACTIVO' }); // ya tiene diadema
    prisma.seedEmpleado({ id: 2, nombre: 'Ana Gomez', estadoLaboral: 'ACTIVO' }); // libre
    prisma.seedEmpleado({ id: 3, nombre: 'Retirado', estadoLaboral: 'INACTIVO' }); // inactivo, no debe salir
    prisma.seedActivo({ id: 10, idCategoriaActivo: 1 });
    prisma.seedAsignacion({ idEmpleado: 1, idActivo: 10 });
    const service = crearService(prisma);

    const resultado = await service.buscar(dto({ estadoLaboral: 'ACTIVO' as any, idCategoriaActivoDisponible: 1 }));

    expect(resultado.items.map((e) => e.id)).toEqual([2]);
  });
});
