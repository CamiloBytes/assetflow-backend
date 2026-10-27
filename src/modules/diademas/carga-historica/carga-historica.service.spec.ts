import { NotFoundException } from '@nestjs/common';
import { CargaHistoricaService } from './carga-historica.service';

/** Fake Prisma en memoria: solo el subconjunto que usa CargaHistoricaService. */
class FakePrisma {
  registros = new Map<number, any>();
  private nextId = 1;

  cargaHistorica = {
    create: async ({ data }: any) => {
      const registro = { id: this.nextId++, mensajeError: null, resumen: null, rutasReporte: null, fechaFin: null, ...data };
      this.registros.set(registro.id, registro);
      return registro;
    },
    update: async ({ where, data }: any) => {
      const registro = { ...this.registros.get(where.id), ...data };
      this.registros.set(where.id, registro);
      return registro;
    },
    findUnique: async ({ where }: any) => this.registros.get(where.id) ?? null,
  };
}

/** Espera a que el trabajo en segundo plano (disparado sin await) termine. */
const esperarMicrotareas = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('CargaHistoricaService — orquestación asíncrona con estado persistido', () => {
  it('persiste EN_ESPERA, corre en segundo plano y termina en CARGADO con el resumen', async () => {
    const prisma = new FakePrisma();
    const resumen = { creadas: 3, yaExistian: 1 };
    const cargaService = {
      importarDesdeBuffers: jest.fn().mockResolvedValue({ resumen, rutasReporte: { detalle: 'x.csv' } }),
    };
    const service = new CargaHistoricaService(prisma as any, cargaService as any);

    const inicial = await service.iniciar({ nombre: 'sedes.xlsm', buffer: Buffer.from('x') }, 1, 42);
    expect(inicial.estado).toBe('EN_ESPERA');
    expect(inicial.numeroLote).toBe(1);

    await esperarMicrotareas();

    const final = await service.obtenerEstado(inicial.id);
    expect(final.estado).toBe('CARGADO');
    expect(final.resumen).toEqual(resumen);
    expect(final.rutasReporte).toEqual({ detalle: 'x.csv' });
    expect(final.fechaFin).toBeInstanceOf(Date);
    expect(cargaService.importarDesdeBuffers).toHaveBeenCalledWith(
      [{ nombre: 'sedes.xlsm', buffer: expect.any(Buffer) }],
      1,
      42,
    );
  });

  it('si la carga falla, termina en ERROR con el mensaje y no propaga la excepción', async () => {
    const prisma = new FakePrisma();
    const cargaService = {
      importarDesdeBuffers: jest.fn().mockRejectedValue(new Error('Excel corrupto')),
    };
    const service = new CargaHistoricaService(prisma as any, cargaService as any);

    const inicial = await service.iniciar({ nombre: 'malo.xlsx', buffer: Buffer.from('x') }, 2, 7);
    await esperarMicrotareas();

    const final = await service.obtenerEstado(inicial.id);
    expect(final.estado).toBe('ERROR');
    expect(final.mensajeError).toBe('Excel corrupto');
    expect(final.fechaFin).toBeInstanceOf(Date);
  });

  it('obtenerEstado lanza NotFound si el id no existe', async () => {
    const service = new CargaHistoricaService(new FakePrisma() as any, {} as any);
    await expect(service.obtenerEstado(999)).rejects.toBeInstanceOf(NotFoundException);
  });
});
