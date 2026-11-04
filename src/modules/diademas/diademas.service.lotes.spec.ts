import { DiademasService } from './diademas.service';

const fechaIngreso = new Date('2026-09-17T00:00:00.000Z');

const activo = (over: Partial<any> = {}) => ({
  id: 1,
  numeroActivo: 'DIA-001',
  serial: 'SN-1',
  idCategoriaActivo: 1,
  valorActivo: null,
  fechaIngreso,
  estado: { nombreEstado: 'DISPONIBLE' },
  tipoActivo: { marca: 'LOGITECH', modelo: 'H390', identificadorPadre: 'LOGITECH' },
  sede: { id: 1, codigo: '77-1', nombre: 'Calle 77 - 1', ciudad: 'BARRANQUILLA', estado: true },
  loteCompra: {
    id: 7,
    nombre: 'LOTE-DIADEMAS-2026-001',
    numeroFactura: 'F-1',
    fechaIngreso,
    valorTotal: 999,
    idProveedor: 3,
    proveedor: { id: 3, nombre: 'PROVEEDOR S.A.', nit: '900', contacto: 'x' },
  },
  asignaciones: [],
  ...over,
});

function crear(a: any) {
  const llamadas: any[] = [];
  const prisma = {
    activo: {
      findMany: async (args: any) => (llamadas.push(args), [a]),
      count: async () => 1,
      findFirst: async (args: any) => (llamadas.push(args), a),
    },
  };
  return { service: new DiademasService(prisma as any, {} as any, {} as any, {} as any), llamadas };
}

describe('Diademas: el lote con el que se anexó cada una', () => {
  it('GET /dispositivos devuelve `lote` (compacto) y no expone loteCompra/loteCarga', async () => {
    const { service, llamadas } = crear(activo());

    const { items } = await service.findAll({});

    expect(llamadas[0].include).toMatchObject({ loteCompra: { include: { proveedor: true } } });
    expect(llamadas[0].include).not.toHaveProperty('loteCarga');
    expect(items[0].lote).toEqual({
      id: 7,
      nombre: 'LOTE-DIADEMAS-2026-001',
      numeroFactura: 'F-1',
      fechaIngreso,
      proveedor: { id: 3, nombre: 'PROVEEDOR S.A.' },
    });
    expect(items[0]).not.toHaveProperty('loteCompra');
    expect(items[0]).not.toHaveProperty('loteCarga');
    // No se filtran datos que el frontend no necesita.
    expect(JSON.stringify(items[0])).not.toMatch(/valorTotal|nit/);
  });

  it('una diadema sin lote devuelve lote: null (no revienta)', async () => {
    const { service } = crear(activo({ loteCompra: null }));

    const { items } = await service.findAll({});

    expect(items[0].lote).toBeNull();
  });

  it('GET /dispositivos/:id también trae el lote', async () => {
    const { service, llamadas } = crear(activo());

    const detalle = await service.findOne(1);

    expect(llamadas[0].include).toMatchObject({ loteCompra: { include: { proveedor: true } } });
    expect(detalle.lote?.nombre).toBe('LOTE-DIADEMAS-2026-001');
    expect(detalle).not.toHaveProperty('loteCarga');
  });
});
