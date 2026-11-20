import * as os from 'os';
import * as path from 'path';
import { ClasificacionMovimiento, EstadoActivo, TipoActivoActa, TipoOperacionActa } from '@prisma/client';
import { ActasGeneradorService } from './actas-generador.service';
import { GenerarActaDto } from '../dto/generar-acta.dto';
import { asignacionDevueltaConCuestionario } from '../../asignaciones/devolucion/informe-devolucion.test-util';

/**
 * El orquestador resuelve en el BACKEND lo que el acta de devolución muestra (observaciones, estado
 * de la unidad, código de operación) a partir de la asignación; lo que mande el frontend en esos
 * campos se descarta. Se usa un generador espía que corta la generación del PDF apenas recibe los
 * datos: aquí solo interesa QUÉ se le entrega.
 */
describe('ActasGeneradorService — acta de DEVOLUCIÓN alimentada por el informe de la devolución', () => {
  const FIRMA = Buffer.from('firma');

  function armar(asignacion: any) {
    const capturado: { dto?: GenerarActaDto; contexto?: any } = {};
    const generador = {
      tipoActivo: TipoActivoActa.DIADEMA,
      tipoOperacion: TipoOperacionActa.DEVOLUCION,
      validar: jest.fn(),
      construirDocumento: jest.fn((dto: GenerarActaDto, _consecutivo: string, _firmas: any, contexto: any) => {
        capturado.dto = { ...dto };
        capturado.contexto = contexto;
        throw new Error('corte del test: ya se capturaron los datos');
      }),
    };
    const prisma: any = {
      asignacion: {
        findUnique: jest.fn(async () => ({
          ...asignacion,
          empleado: asignacion.empleado ?? { identificacion: '1043136986', nombre: 'Colaborador de prueba' },
        })),
      },
      usuarioSistema: {
        findUnique: jest.fn(async ({ select }: any) =>
          select
            ? { rutaFirma: 'firmas/usuarios/7.png' }
            : { nombre: 'Tecnico Prueba', email: 't@x.com', documento: '123', rol: { nombre: 'TECNICO' } },
        ),
      },
      actaDocumento: {
        findFirst: jest.fn(async () => null),
        findMany: jest.fn(async () => []),
        create: jest.fn(async ({ data }: any) => ({ id: 1, ...data })),
        update: jest.fn(async () => ({})),
      },
    };
    const storage: any = {
      existe: jest.fn(async () => true),
      leer: jest.fn(async () => FIRMA),
      raizTemporal: jest.fn(() => path.join(os.tmpdir(), 'actas-spec')),
    };
    const service = new ActasGeneradorService(
      [generador as any],
      prisma,
      { generar: jest.fn(() => 'CON-772-1') } as any,
      {} as any,
      storage,
      {} as any,
    );
    return { service, capturado, prisma };
  }

  const dtoDelFrontend = (): GenerarActaDto =>
    ({
      tipoActivo: TipoActivoActa.DIADEMA,
      tipoOperacion: TipoOperacionActa.DEVOLUCION,
      sede: '772',
      idRegistro: 10,
      fecha: '2026-10-08',
      // El frontend intenta imponer su propia versión de los hechos:
      observaciones: 'Todo perfecto, sin novedad (texto inventado por el cliente)',
      activo: { marca: 'Logitech', placaActivo: 'DIA-001', estadoDiadema: 'SIN NOVEDAD' },
      empleadoEntrega: { nombre: 'Empleado', documento: '2' },
      empleadoRecibe: { nombre: 'x', documento: 'x' },
    }) as GenerarActaDto;

  /** La generación corre en segundo plano: se espera a que el generador reciba los datos. */
  async function esperarCaptura(capturado: { dto?: GenerarActaDto }) {
    for (let i = 0; i < 200 && !capturado.dto; i++) await new Promise((r) => setTimeout(r, 5));
    expect(capturado.dto).toBeDefined();
  }

  it('14. con cuestionario: las observaciones, el estado de la unidad y el código salen del backend, no del cliente', async () => {
    const asignacion = asignacionDevueltaConCuestionario(
      { funcional: false, fallasPrincipales: ['SIN_CONEXION' as any], placaVisible: true, numeroPlaca: 'DIA-001' },
      { resultado: ClasificacionMovimiento.DANO_FISICO, estadoFinal: EstadoActivo.EN_REVISION },
    );
    const { service, capturado } = armar(asignacion);

    await service.generarActa(dtoDelFrontend(), 7);
    await esperarCaptura(capturado);

    expect(capturado.dto!.observaciones).toBe((asignacion.checklistDevolucion as any).decision.observacionesGeneradas);
    expect(capturado.dto!.observaciones).toContain('Falla principal: No tiene conexión.');
    expect(capturado.dto!.observaciones).not.toContain('inventado');
    expect(capturado.dto!.activo.estadoDiadema).toBe('NO FUNCIONAL');
    expect(capturado.dto!.codigoOperacion).toBe('MOV-2026-000042');
    // La identidad de quien recibe tampoco la pone el cliente.
    expect(capturado.dto!.empleadoRecibe).toMatchObject({ nombre: 'Tecnico Prueba', documento: '123' });

    // El generador recibe el informe consolidado para dibujar la sección de inspección.
    expect(capturado.contexto.informeDevolucion).toMatchObject({
      origen: 'CUESTIONARIO',
      resultado: 'DANO_FISICO',
      estadoFinal: 'EN_REVISION',
      estadoUnidad: 'NO_FUNCIONAL',
    });
  });

  it('con una unidad funcional el estado de la unidad es FUNCIONAL', async () => {
    const asignacion = asignacionDevueltaConCuestionario(
      { funcional: true, danioFisico: false, placaVisible: true, numeroPlaca: 'DIA-001' },
      { resultado: ClasificacionMovimiento.DEVOLUCION_OK, estadoFinal: EstadoActivo.DISPONIBLE },
    );
    const { service, capturado } = armar(asignacion);

    await service.generarActa(dtoDelFrontend(), 7);
    await esperarCaptura(capturado);

    expect(capturado.dto!.activo.estadoDiadema).toBe('FUNCIONAL');
  });

  it('devolución anterior al cuestionario (LEGADO): conserva lo que manda el frontend y no hay informe', async () => {
    const asignacion = {
      ...asignacionDevueltaConCuestionario(
        { funcional: true, danioFisico: false, placaVisible: true, numeroPlaca: 'DIA-001' },
        { resultado: ClasificacionMovimiento.DEVOLUCION_OK, estadoFinal: EstadoActivo.DISPONIBLE },
      ),
      checklistDevolucion: null,
    };
    const { service, capturado } = armar(asignacion);

    await service.generarActa(dtoDelFrontend(), 7);
    await esperarCaptura(capturado);

    expect(capturado.dto!.observaciones).toBe('Todo perfecto, sin novedad (texto inventado por el cliente)');
    expect(capturado.dto!.activo.estadoDiadema).toBe('SIN NOVEDAD');
    expect(capturado.contexto.informeDevolucion).toBeUndefined();
  });
});
