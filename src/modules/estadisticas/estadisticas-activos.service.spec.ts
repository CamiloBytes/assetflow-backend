import { NotFoundException } from '@nestjs/common';
import { CategoriaEstadisticaService, slugCategoria } from './categoria-estadistica.service';
import { EstadisticasActivosService } from './estadisticas-activos.service';
import { calcularCompra, mesesCompletosPrevios } from './utils/proyeccion.util';

const DIADEMAS = { id: 1, clave: 'diademas', nombre: 'Diademas' };
const PC = { id: 7, clave: 'pc', nombre: 'PC' };

describe('calcularCompra', () => {
  it('cubre demanda con margen descontando stock y reutilizables', () => {
    // necesidad 100×1.1=110; oferta 20 + 30 = 50 → 60
    const r = calcularCompra({ demandaMensual: 100, reutilizablesMensual: 30, disponibles: 20, margenPct: 10, meses: 1 });
    expect(r.unidadesRecomendadas).toBe(60);
  });

  it('el semestre escala demanda y reutilizables por 6', () => {
    // necesidad 600×1.1=660; oferta 20 + 180 = 200 → 460
    const r = calcularCompra({ demandaMensual: 100, reutilizablesMensual: 30, disponibles: 20, margenPct: 10, meses: 6 });
    expect(r.unidadesRecomendadas).toBe(460);
  });

  it('nunca recomienda negativo si el stock alcanza', () => {
    const r = calcularCompra({ demandaMensual: 10, reutilizablesMensual: 5, disponibles: 500, margenPct: 10, meses: 6 });
    expect(r.unidadesRecomendadas).toBe(0);
  });

  it('redondea hacia arriba', () => {
    const r = calcularCompra({ demandaMensual: 10, reutilizablesMensual: 0, disponibles: 0, margenPct: 0, meses: 1 });
    expect(r.unidadesRecomendadas).toBe(10);
    expect(calcularCompra({ demandaMensual: 10.2, reutilizablesMensual: 0, disponibles: 0, margenPct: 0, meses: 1 }).unidadesRecomendadas).toBe(11);
  });
});

describe('mesesCompletosPrevios', () => {
  it('devuelve los n meses anteriores cruzando el año, sin el mes actual', () => {
    expect(mesesCompletosPrevios(new Date(2026, 1, 15), 3)).toEqual(['2025-11', '2025-12', '2026-01']);
  });
});

describe('EstadisticasActivosService', () => {
  const sedeFiltro = { empleado: jest.fn(async () => undefined) } as any;

  it('mes pico y promedio sobre meses completos, sin contar el parcial', async () => {
    jest.useFakeTimers().setSystemTime(new Date(2026, 9, 15)); // 15-oct-2026
    const f = (y: number, m: number, d = 5) => ({ fechaAsignacion: new Date(y, m, d) });
    const prisma: any = {
      sede: { findUnique: jest.fn(async () => null) },
      asignacion: {
        findMany: jest
          .fn()
          .mockResolvedValueOnce([f(2026, 6), f(2026, 7), f(2026, 7), f(2026, 7), f(2026, 8), f(2026, 9), f(2026, 9), f(2026, 9), f(2026, 9), f(2026, 9)])
          .mockResolvedValueOnce([]),
      },
    };
    const svc = new EstadisticasActivosService(prisma, sedeFiltro);
    const r = await svc.asignacionesPorMes(DIADEMAS, { mesesHistorico: 3 });
    jest.useRealTimers();

    expect(r.porMes.map((m: { mes: string }) => m.mes)).toEqual(['2026-07', '2026-08', '2026-09', '2026-10']);
    expect(r.mesPico).toMatchObject({ mes: '2026-08', asignadas: 3 }); // octubre (5) es parcial y no compite
    expect(r.promedioMensualAsignaciones).toBe(1.7); // (1+3+1)/3
  });

  it('ranking de campañas: ordena por retirados y agrupa los sin área', async () => {
    const emp = (area: string | null, pendientes: number, devueltas = 0) => ({
      area: area ? { id: area.length, nombre: area } : null,
      asignaciones: [...Array(pendientes).fill({ fechaDevolucion: null }), ...Array(devueltas).fill({ fechaDevolucion: new Date() })],
    });
    const prisma: any = {
      sede: { findUnique: jest.fn(async () => null) },
      empleado: { findMany: jest.fn(async () => [emp('Claro', 1), emp('Claro', 0, 1), emp('Claro', 2), emp('Movistar', 1), emp(null, 0, 1)]) },
    };
    const svc = new EstadisticasActivosService(prisma, sedeFiltro);
    const r = await svc.retiradosPorCampana(DIADEMAS, {});

    expect(r.totalRetirados).toBe(5);
    expect(r.campanas[0]).toMatchObject({ campana: 'Claro', retirados: 3, retiradosConActivoPendiente: 2, activosPendientesDevolucion: 3, porcentaje: 60 });
    expect(r.campanas.map((c: { campana: string }) => c.campana)).toEqual(['Claro', 'Movistar', 'SIN CAMPAÑA']);
    // los temporales no son retiros
    expect(prisma.empleado.findMany.mock.calls[0][0].where.esTemporal).toBe(false);
  });

  it('con filtro por sede no descuenta el stock y lo avisa', async () => {
    const prisma: any = {
      sede: { findUnique: jest.fn(async () => ({ id: 2, codigo: '77-1', nombre: 'Calle 77' })) },
      asignacion: { findMany: jest.fn().mockResolvedValue([]) },
      activo: {
        count: jest.fn(async () => 40),
        aggregate: jest.fn(async () => ({ _avg: { valorActivo: 200000 } })),
      },
    };
    const svc = new EstadisticasActivosService(prisma, sedeFiltro);
    const r = await svc.comprasRecomendadas(DIADEMAS, { idSede: 2 });
    expect(r.supuestos.stockDescontado).toBe(false);
    expect(r.supuestos.disponiblesActuales).toBe(40);
    expect(r.supuestos.costoUnitario).toBe(200000);
  });
});

describe('EstadisticasActivosService — otra categoría (PC)', () => {
  const sedeFiltro = { empleado: jest.fn(async () => undefined) } as any;

  it('todas las consultas se acotan a la categoría recibida, no a diademas', async () => {
    const prisma: any = {
      sede: { findUnique: jest.fn(async () => null) },
      asignacion: { findMany: jest.fn().mockResolvedValue([]) },
      empleado: { findMany: jest.fn().mockResolvedValue([]) },
      activo: { count: jest.fn(async () => 3), aggregate: jest.fn(async () => ({ _avg: { valorActivo: null } })) },
    };
    const svc = new EstadisticasActivosService(prisma, sedeFiltro);

    const compras = await svc.comprasRecomendadas(PC, {});
    await svc.asignacionesPorMes(PC, {});
    const retirados = await svc.retiradosPorCampana(PC, {});

    expect(compras.categoria).toEqual(PC);
    expect(retirados.categoria).toEqual(PC);
    for (const c of prisma.asignacion.findMany.mock.calls) expect(c[0].where.activo.idCategoriaActivo).toBe(7);
    expect(prisma.empleado.findMany.mock.calls[0][0].where.asignaciones.some.activo.idCategoriaActivo).toBe(7);
    expect(prisma.activo.count.mock.calls[0][0].where.idCategoriaActivo).toBe(7);
    expect(compras.supuestos.costoUnitario).toBeNull(); // sin valores: no inventa un monto
    expect(compras.proximoMes.montoRecomendado).toBeNull();
  });
});

describe('CategoriaEstadisticaService', () => {
  const cats = [
    { id: 1, nombreCategoria: 'Diademas' },
    { id: 7, nombreCategoria: 'Pantallas LED' },
  ];
  const prisma: any = {
    categoriaActivo: {
      findUnique: jest.fn(async ({ where }: any) => cats.find((c) => c.id === where.id) ?? null),
      findMany: jest.fn(async () => cats),
    },
  };
  const svc = new CategoriaEstadisticaService(prisma);

  it('resuelve por id y por slug sin importar acentos ni mayúsculas', async () => {
    expect(await svc.resolver('1')).toEqual({ id: 1, clave: 'diademas', nombre: 'Diademas' });
    expect(await svc.resolver('Pantallas-LED')).toMatchObject({ id: 7, clave: 'pantallas-led' });
    expect(await svc.resolver('DIADEMAS')).toMatchObject({ id: 1 });
  });

  it('404 si la categoría no existe', async () => {
    await expect(svc.resolver('99')).rejects.toBeInstanceOf(NotFoundException);
    await expect(svc.resolver('licencias')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('slugCategoria normaliza', () => {
    expect(slugCategoria('Cómputo / Portátiles')).toBe('computo-portatiles');
  });
});
