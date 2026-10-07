import { Logger } from '@nestjs/common';
import { ClasificacionMovimiento, EstadoLaboral, EstadoSolicitud, TipoSolicitud } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { ClasificarObservacionService } from './clasificar-observacion.service';
import { RevisarDescuentosService } from './revisar-descuentos.service';

const prismaMock = {
  empleado: { findMany: jest.fn() },
  asignacion: { findMany: jest.fn(), update: jest.fn() },
  solicitud: { findFirst: jest.fn() },
};

const clasificarMock = {
  clasificarTexto: jest.fn(),
};

describe('RevisarDescuentosService', () => {
  let service: RevisarDescuentosService;
  let prisma: typeof prismaMock;
  let clasificar: typeof clasificarMock;

  beforeEach(() => {
    prisma = { ...prismaMock };
    clasificar = { ...clasificarMock };
    service = new RevisarDescuentosService(prisma as unknown as PrismaService, clasificar as unknown as ClasificarObservacionService);
    jest.clearAllMocks();
    // Silenciar logs para que la salida de tests quede limpia.
    jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined as any);
  });

  it('NO sobrescribe una clasificación explícita fijada por el ciclo de vida (DIADEMA_DIFERENTE)', async () => {
    const empleado = { id: 1, identificacion: '123', nombre: 'Ana' };
    const asignacion = {
      id: 10,
      fechaAsignacion: new Date('2026-09-01'),
      fechaDevolucion: new Date('2026-09-20'),
      observacionesDevolucion: 'Se recibió otra diadema',
      estadoDevolucion: 'CON_NOVEDAD',
      idActivo: 100,
      clasificacionObservacion: ClasificacionMovimiento.DIADEMA_DIFERENTE,
      activo: { id: 100, numeroActivo: 'DIA-001' },
    };

    prisma.empleado.findMany.mockResolvedValue([empleado]);
    prisma.asignacion.findMany.mockResolvedValue([asignacion]);
    prisma.solicitud.findFirst.mockResolvedValue(null);

    const resultado = await service.analizarCasosDescuento();

    // No debe llamar al clasificador cuando la clasificación ya viene explícita: eso es la
    // protección clave (texto libre nunca invalida lo que decidió devolver()).
    expect(clasificar.clasificarTexto).not.toHaveBeenCalled();
    // Tampoco debe intentar "corregirla" reescribiendo en BD.
    expect(prisma.asignacion.update).not.toHaveBeenCalled();
    // DIADEMA_DIFERENTE está incluida en CLASIFICACIONES_A_REVISAR, por lo que debe generar caso.
    expect(resultado.casosParaRevision).toHaveLength(1);
    expect(resultado.casosParaRevision[0].clasificacion).toBe(ClasificacionMovimiento.DIADEMA_DIFERENTE);
  });

  it('usa el clasificador SOLO cuando no existe clasificación explícita', async () => {
    const empleado = { id: 1, identificacion: '123', nombre: 'Ana' };
    const asignacion = {
      id: 11,
      fechaAsignacion: new Date('2026-09-01'),
      fechaDevolucion: new Date('2026-09-20'),
      observacionesDevolucion: 'Daño en aro',
      estadoDevolucion: 'CON_NOVEDAD',
      idActivo: 101,
      clasificacionObservacion: null,
      activo: { id: 101, numeroActivo: 'DIA-002' },
    };

    prisma.empleado.findMany.mockResolvedValue([empleado]);
    prisma.asignacion.findMany.mockResolvedValue([asignacion]);
    prisma.solicitud.findFirst.mockResolvedValue(null);
    clasificar.clasificarTexto.mockReturnValue(ClasificacionMovimiento.DANO_FISICO);

    const resultado = await service.analizarCasosDescuento();

    expect(clasificar.clasificarTexto).toHaveBeenCalledWith('Daño en aro', true);
    expect(prisma.asignacion.update).toHaveBeenCalledWith({
      where: { id: 11 },
      data: { clasificacionObservacion: ClasificacionMovimiento.DANO_FISICO },
    });
    expect(resultado.casosParaRevision[0].clasificacion).toBe(ClasificacionMovimiento.DANO_FISICO);
  });

  it('no crea caso para descuento ya realizado (solicitud aprobada)', async () => {
    const empleado = { id: 1, identificacion: '123', nombre: 'Ana' };
    const asignacion = {
      id: 12,
      fechaAsignacion: new Date('2026-08-01'),
      fechaDevolucion: new Date('2026-08-15'),
      observacionesDevolucion: 'Daño',
      estadoDevolucion: 'CON_NOVEDAD',
      idActivo: 102,
      clasificacionObservacion: ClasificacionMovimiento.DANO_FISICO,
      activo: { id: 102, numeroActivo: 'DIA-003' },
    };

    prisma.empleado.findMany.mockResolvedValue([empleado]);
    prisma.asignacion.findMany.mockResolvedValue([asignacion]);
    prisma.solicitud.findFirst.mockResolvedValue({ estadoSolicitud: EstadoSolicitud.APROBADA, tipoSolicitud: TipoSolicitud.DESCUENTO });

    const resultado = await service.analizarCasosDescuento();

    // No debe llamar al clasificador y no debe proponer caso nuevo (ya realizado).
    expect(clasificar.clasificarTexto).not.toHaveBeenCalled();
    // Se actualiza la clasificación para reflejar que ya existe descuento aprobado.
    expect(prisma.asignacion.update).toHaveBeenCalledWith({
      where: { id: 12 },
      data: { clasificacionObservacion: ClasificacionMovimiento.DESCUENTO_YA_REALIZADO },
    });
    expect(resultado.casosParaRevision).toHaveLength(0);
    expect(resultado.clasificaciones[ClasificacionMovimiento.DESCUENTO_YA_REALIZADO]).toBe(1);
  });

  it('considera SIN_PLACA_NO_IDENTIFICADA para revisión (nueva clasificación)', async () => {
    const empleado = { id: 2, identificacion: '999', nombre: 'Luis' };
    const asignacion = {
      id: 20,
      fechaAsignacion: new Date('2026-10-01'),
      fechaDevolucion: new Date('2026-10-05'),
      observacionesDevolucion: 'Sin placa, no se identificó',
      estadoDevolucion: 'CON_NOVEDAD',
      idActivo: 200,
      clasificacionObservacion: ClasificacionMovimiento.SIN_PLACA_NO_IDENTIFICADA,
      activo: { id: 200, numeroActivo: 'DIA-200' },
    };

    prisma.empleado.findMany.mockResolvedValue([empleado]);
    prisma.asignacion.findMany.mockResolvedValue([asignacion]);
    prisma.solicitud.findFirst.mockResolvedValue(null);

    const resultado = await service.analizarCasosDescuento();

    expect(clasificar.clasificarTexto).not.toHaveBeenCalled();
    expect(prisma.asignacion.update).not.toHaveBeenCalled();
    expect(resultado.casosParaRevision).toHaveLength(1);
    expect(resultado.casosParaRevision[0].clasificacion).toBe(ClasificacionMovimiento.SIN_PLACA_NO_IDENTIFICADA);
  });
});