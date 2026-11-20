import * as os from 'os';
import * as path from 'path';
import { EstadoActaDocumento, TipoActivoActa, TipoOperacionActa } from '@prisma/client';
import { ActasGeneradorService } from './actas-generador.service';
import { GenerarActaDto } from '../dto/generar-acta.dto';

/**
 * Regla: el mismo día + la misma placa (+ sede y tipo de acta) REEMPLAZA el acta anterior con el
 * MISMO consecutivo (nueva versión), aunque el registro (asignación) sea otro.
 */
describe('ActasGeneradorService — reemplazo por mismo día y misma placa', () => {
  const FIRMA = Buffer.from('firma');

  function armar(opts: { actasPrevias: any[]; asignaciones: Record<number, number> }) {
    const creadas: any[] = [];
    const generador = {
      tipoActivo: TipoActivoActa.DIADEMA,
      tipoOperacion: TipoOperacionActa.ASIGNACION,
      validar: jest.fn(),
      construirDocumento: jest.fn(() => {
        throw new Error('corte del test');
      }),
    };
    const prisma: any = {
      asignacion: {
        findUnique: jest.fn(async ({ where }: any) => {
          const idActivo = opts.asignaciones[where.id];
          return idActivo === undefined
            ? null
            : { id: where.id, idActivo, activo: { valorActivo: 100000 }, empleado: { identificacion: '9', nombre: 'Colab' } };
        }),
        findMany: jest.fn(async ({ where }: any) =>
          where.id.in.filter((id: number) => opts.asignaciones[id] === where.idActivo).map((id: number) => ({ id })),
        ),
      },
      usuarioSistema: {
        findUnique: jest.fn(async ({ select }: any) =>
          select ? { rutaFirma: 'firmas/usuarios/7.png' } : { nombre: 'Tec', email: 't@x.com', documento: '1', rol: { nombre: 'TECNICO' } },
        ),
      },
      actaDocumento: {
        findFirst: jest.fn(async ({ where }: any) => opts.actasPrevias.find((a) => a.consecutivo === where.consecutivo) ?? null),
        findMany: jest.fn(async ({ where }: any) =>
          opts.actasPrevias.filter(
            (a) =>
              a.consecutivo.startsWith(where.consecutivo.startsWith) &&
              a.idRegistro !== where.idRegistro.not &&
              a.estado !== EstadoActaDocumento.ERROR,
          ),
        ),
        create: jest.fn(async ({ data }: any) => {
          creadas.push(data);
          return { id: 99, ...data };
        }),
        update: jest.fn(async () => ({})),
      },
    };
    const storage: any = {
      existe: jest.fn(async () => true),
      leer: jest.fn(async () => FIRMA),
      raizTemporal: jest.fn(() => path.join(os.tmpdir(), 'actas-spec')),
    };
    const consecutivoService: any = { generar: (sede: string, _f: Date, id: number) => `${sede}-081026-${id}` };
    const service = new ActasGeneradorService([generador as any], prisma, consecutivoService, {} as any, storage, {} as any);
    return { service, creadas };
  }

  const dto = (idRegistro: number): GenerarActaDto =>
    ({
      tipoActivo: TipoActivoActa.DIADEMA,
      tipoOperacion: TipoOperacionActa.ASIGNACION,
      sede: '772',
      idRegistro,
      fecha: '2026-10-08',
      activo: { marca: 'Plantronics', placaActivo: '1528-41264' },
      empleadoEntrega: { nombre: 'x', documento: 'x' },
      empleadoRecibe: { nombre: 'y', documento: '2' },
    }) as GenerarActaDto;

  const previa = (extra: Partial<any> = {}) => ({
    id: 5, tipoActivo: TipoActivoActa.DIADEMA, tipoOperacion: TipoOperacionActa.ASIGNACION,
    consecutivo: '772-081026-10', idRegistro: 10, version: 1, estado: EstadoActaDocumento.LISTA, ...extra,
  });

  it('misma placa y mismo día en otro registro: reutiliza el consecutivo con versión +1', async () => {
    const { service, creadas } = armar({ actasPrevias: [previa()], asignaciones: { 10: 1, 11: 1 } });
    const res = await service.generarActa(dto(11), 7);
    expect(creadas).toHaveLength(1);
    expect(creadas[0]).toMatchObject({ consecutivo: '772-081026-10', version: 2, idRegistro: 11 });
    expect(res.consecutivo).toBe('772-081026-10');
  });

  it('otra placa el mismo día: consecutivo propio, versión 1', async () => {
    const { service, creadas } = armar({ actasPrevias: [previa()], asignaciones: { 10: 1, 11: 2 } });
    await service.generarActa(dto(11), 7);
    expect(creadas[0]).toMatchObject({ consecutivo: '772-081026-11', version: 1 });
  });

  it('misma placa otro día: consecutivo propio', async () => {
    const { service, creadas } = armar({
      actasPrevias: [previa({ consecutivo: '772-071026-10' })],
      asignaciones: { 10: 1, 11: 1 },
    });
    await service.generarActa(dto(11), 7);
    expect(creadas[0]).toMatchObject({ consecutivo: '772-081026-11', version: 1 });
  });

  it('un acta previa en ERROR no se reemplaza', async () => {
    const { service, creadas } = armar({
      actasPrevias: [previa({ estado: EstadoActaDocumento.ERROR })],
      asignaciones: { 10: 1, 11: 1 },
    });
    await service.generarActa(dto(11), 7);
    expect(creadas[0]).toMatchObject({ consecutivo: '772-081026-11', version: 1 });
  });
});
