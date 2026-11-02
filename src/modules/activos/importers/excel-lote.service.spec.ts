import { BadRequestException } from '@nestjs/common';
import * as XLSX from 'xlsx';
import { ExcelLoteActivosService, DatosLoteExcel } from './excel-lote.service';

function construirBuffer(filas: (string | number)[][]): Buffer {
  const datos = [['numero_activo', 'marca', 'modelo', 'serial', 'valor_unitario'], ...filas];
  const hoja = XLSX.utils.aoa_to_sheet(datos);
  const libro = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(libro, hoja, 'Datos');
  return XLSX.write(libro, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}

/** Fake Prisma en memoria: solo el subconjunto de modelos que usa ExcelLoteActivosService. */
class FakePrisma {
  categorias = new Map<number, any>([[1, { id: 1, nombreCategoria: 'Diademas' }]]);
  proveedores = new Map<number, any>([[1, { id: 1, nombre: 'ACME', nit: '900123456' }]]);
  activosExistentes = new Set<string>();
  serialesExistentes = new Set<string>();
  tiposActivo = new Map<string, any>();
  lotes: any[] = [];
  activosCreados: any[] = [];
  historial: any[] = [];
  private nextTipoActivoId = 1;
  private nextLoteId = 1;
  private nextActivoId = 1;
  private nextHistorialId = 1;

  private readonly estadosPorNombre = new Map([['DISPONIBLE', { id: 1, nombreEstado: 'DISPONIBLE' }]]);

  categoriaActivo = {
    findUnique: async ({ where }: any) => this.categorias.get(where.id) ?? null,
  };

  sede = {
    findUnique: async ({ where }: any) =>
      ({ 1: { id: 1, codigo: '77-1', estado: true }, 2: { id: 2, codigo: 'TOBERIN', estado: false } } as Record<number, any>)[where.id] ?? null,
  };

  proveedor = {
    findUnique: async ({ where }: any) => this.proveedores.get(where.id) ?? null,
  };

  activo = {
    findMany: async ({ where }: any) => {
      if (where.numeroActivo?.in) {
        return where.numeroActivo.in
          .filter((n: string) => this.activosExistentes.has(n))
          .map((n: string) => ({ numeroActivo: n }));
      }
      if (where.serial?.in) {
        return where.serial.in
          .filter((s: string) => this.serialesExistentes.has(s))
          .map((s: string) => ({ serial: s }));
      }
      return [];
    },
    create: async ({ data }: any) => {
      const activo = { id: this.nextActivoId++, ...data };
      this.activosCreados.push(activo);
      return activo;
    },
  };

  estado = {
    findUniqueOrThrow: async ({ where }: any) => {
      const estado = this.estadosPorNombre.get(where.nombreEstado);
      if (!estado) throw new Error(`Estado no seedeado en el fake: ${where.nombreEstado}`);
      return estado;
    },
  };

  tipoActivo = {
    upsert: async ({ where, create }: any) => {
      const clave = `${where.idCategoriaActivo_identificadorPadre.idCategoriaActivo}::${where.idCategoriaActivo_identificadorPadre.identificadorPadre}`;
      const existente = this.tiposActivo.get(clave);
      if (existente) return existente;
      const tipo = { id: this.nextTipoActivoId++, ...create };
      this.tiposActivo.set(clave, tipo);
      return tipo;
    },
  };

  loteCompra = {
    count: async ({ where }: any) => {
      const prefijo: string | undefined = where?.nombre?.startsWith;
      if (!prefijo) return this.lotes.length;
      return this.lotes.filter((l) => l.nombre?.startsWith(prefijo)).length;
    },
    create: async ({ data }: any) => {
      const lote = { id: this.nextLoteId++, ...data };
      this.lotes.push(lote);
      return lote;
    },
  };

  historialActivo = {
    create: async ({ data }: any) => {
      const entrada = { id: this.nextHistorialId++, ...data };
      this.historial.push(entrada);
      return entrada;
    },
  };

  async $transaction(cb: (tx: this) => Promise<any>) {
    return cb(this);
  }
}

function crearService(prisma: FakePrisma) {
  return new ExcelLoteActivosService(prisma as any);
}

function datosBase(overrides: Partial<DatosLoteExcel> = {}): DatosLoteExcel {
  return { idProveedor: 1, idSede: 1, fechaIngreso: '2026-09-28', ...overrides };
}

describe('ExcelLoteActivosService.importar — carga masiva de inventario nuevo', () => {
  it('crea un LoteCompra con nombre autogenerado y un Activo por fila', async () => {
    const prisma = new FakePrisma();
    const service = crearService(prisma);
    const buffer = construirBuffer([
      ['DIA-100', 'LOGITECH', 'H390', 'SN-100', 50000],
      ['DIA-101', 'LOGITECH', 'H390', '', 50000],
    ]);

    const resultado = await service.importar(buffer, datosBase(), 1, 7);

    expect(resultado.lote.nombre).toMatch(/^LOTE-DIADEMAS-\d{4}-001$/);
    expect(resultado.lote.cantidadActivos).toBe(2);
    expect(resultado.activos).toHaveLength(2);
    expect(resultado.lote.valorTotal).toBe(100000);
    expect(prisma.activosCreados.every((a) => a.idLoteCompra === resultado.lote.id)).toBe(true);
    expect(prisma.activosCreados.every((a) => a.idSede === 1)).toBe(true);
    expect(prisma.historial).toHaveLength(2);
  });

  it('incrementa el consecutivo del lote dentro de la misma categoría y año', async () => {
    const prisma = new FakePrisma();
    const service = crearService(prisma);

    await service.importar(construirBuffer([['DIA-1', 'LOGITECH', '', '', '']]), datosBase(), 1, 7);
    const segundo = await service.importar(construirBuffer([['DIA-2', 'LOGITECH', '', '', '']]), datosBase(), 1, 7);

    expect(segundo.lote.nombre).toMatch(/-002$/);
  });

  it('agrupa varias marca/modelo del mismo archivo en UN solo lote, con un TipoActivo por grupo', async () => {
    const prisma = new FakePrisma();
    const service = crearService(prisma);

    await service.importar(
      construirBuffer([
        ['DIA-1', 'LOGITECH', 'H390', '', ''],
        ['DIA-2', 'JABRA', 'EVOLVE2', '', ''],
      ]),
      datosBase(),
      1,
      7,
    );

    expect(prisma.lotes).toHaveLength(1);
    expect(prisma.tiposActivo.size).toBe(2);
  });

  it('todo o nada: si una fila tiene numero_activo vacío, no crea ni el lote ni ningún activo', async () => {
    const prisma = new FakePrisma();
    const service = crearService(prisma);
    const buffer = construirBuffer([
      ['DIA-1', 'LOGITECH', '', '', ''],
      ['', 'LOGITECH', '', '', ''],
    ]);

    await expect(service.importar(buffer, datosBase(), 1, 7)).rejects.toThrow(BadRequestException);
    expect(prisma.lotes).toHaveLength(0);
    expect(prisma.activosCreados).toHaveLength(0);
  });

  it('reporta fila y columna exactas del error', async () => {
    const prisma = new FakePrisma();
    const service = crearService(prisma);
    const buffer = construirBuffer([['', 'LOGITECH', '', '', '']]);

    try {
      await service.importar(buffer, datosBase(), 1, 7);
      fail('debía rechazar el archivo');
    } catch (err: any) {
      expect(err).toBeInstanceOf(BadRequestException);
      expect(err.getResponse().errores).toEqual(
        expect.arrayContaining([{ fila: 2, columna: 'numero_activo', mensaje: 'Campo obligatorio vacío.' }]),
      );
    }
  });

  it('detecta placas duplicadas dentro del mismo archivo', async () => {
    const prisma = new FakePrisma();
    const service = crearService(prisma);
    const buffer = construirBuffer([
      ['DIA-1', 'LOGITECH', '', '', ''],
      ['DIA-1', 'JABRA', '', '', ''],
    ]);

    await expect(service.importar(buffer, datosBase(), 1, 7)).rejects.toThrow(BadRequestException);
    expect(prisma.lotes).toHaveLength(0);
  });

  it('detecta placas que ya existen en el sistema (choque contra BD)', async () => {
    const prisma = new FakePrisma();
    prisma.activosExistentes.add('DIA-999');
    const service = crearService(prisma);
    const buffer = construirBuffer([['DIA-999', 'LOGITECH', '', '', '']]);

    await expect(service.importar(buffer, datosBase(), 1, 7)).rejects.toThrow(BadRequestException);
  });

  it('detecta seriales duplicados y seriales ya existentes', async () => {
    const prisma = new FakePrisma();
    prisma.serialesExistentes.add('SN-YA-EXISTE');
    const service = crearService(prisma);
    const buffer = construirBuffer([
      ['DIA-1', 'LOGITECH', '', 'SN-DUP', ''],
      ['DIA-2', 'LOGITECH', '', 'SN-DUP', ''],
      ['DIA-3', 'LOGITECH', '', 'SN-YA-EXISTE', ''],
    ]);

    await expect(service.importar(buffer, datosBase(), 1, 7)).rejects.toThrow(BadRequestException);
    expect(prisma.activosCreados).toHaveLength(0);
  });

  it('rechaza valor_unitario no numérico', async () => {
    const prisma = new FakePrisma();
    const service = crearService(prisma);
    const buffer = construirBuffer([['DIA-1', 'LOGITECH', '', '', 'abc']]);

    await expect(service.importar(buffer, datosBase(), 1, 7)).rejects.toThrow(BadRequestException);
  });

  it('rechaza si el proveedor no existe (antes de tocar el archivo)', async () => {
    const prisma = new FakePrisma();
    const service = crearService(prisma);
    const buffer = construirBuffer([['DIA-1', 'LOGITECH', '', '', '']]);

    await expect(service.importar(buffer, datosBase({ idProveedor: 999 }), 1, 7)).rejects.toThrow(BadRequestException);
    expect(prisma.activosCreados).toHaveLength(0);
  });

  it('rechaza un archivo sin filas de datos', async () => {
    const prisma = new FakePrisma();
    const service = crearService(prisma);

    await expect(service.importar(construirBuffer([]), datosBase(), 1, 7)).rejects.toThrow(BadRequestException);
  });
});

describe('ExcelLoteActivosService.generarPlantilla', () => {
  it('genera un .xlsx válido con las hojas "Datos" e "Instrucciones" y el encabezado esperado', () => {
    const service = crearService(new FakePrisma());

    const buffer = service.generarPlantilla();
    const libro = XLSX.read(buffer, { type: 'buffer' });

    expect(libro.SheetNames).toEqual(['Datos', 'Instrucciones']);
    const encabezado = XLSX.utils.sheet_to_json(libro.Sheets['Datos'], { header: 1 })[0];
    expect(encabezado).toEqual(['numero_activo', 'marca', 'modelo', 'serial', 'valor_unitario']);
  });

  it('exige una sede válida y activa: sin ella no se carga nada', async () => {
    const prisma = new FakePrisma();
    const service = crearService(prisma);
    const buffer = construirBuffer([['DIA-100', 'LOGITECH', 'H390', '', 50000]]);

    await expect(service.importar(buffer, datosBase({ idSede: 99 }), 1, 7)).rejects.toThrow(/sede #99 no existe/);
    await expect(service.importar(buffer, datosBase({ idSede: 2 }), 1, 7)).rejects.toThrow(/desactivada/);
    expect(prisma.activosCreados).toHaveLength(0);
  });

  it('la plantilla avisa que la sede se elige al subir el archivo', () => {
    const libro = XLSX.read(crearService(new FakePrisma()).generarPlantilla(), { type: 'buffer' });
    const texto = JSON.stringify(XLSX.utils.sheet_to_json(libro.Sheets['Instrucciones'], { header: 1 }));
    expect(texto).toMatch(/SEDE/);
  });
});
