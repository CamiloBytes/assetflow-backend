import { BadRequestException, ConflictException } from '@nestjs/common';
import { TipoAsignacion } from '@prisma/client';
import { AsignacionesService } from './asignaciones.service';
import { CreateAsignacionDto } from './dto/create-asignacion.dto';

/**
 * Fake Prisma en memoria para AsignacionesService.asignar() (y sus privados
 * asignarPermanente/asignarTemporal/validarExclusividadPorCategoria). Independiente del fake de
 * asignaciones.service.spec.ts (ese cubre devolver(), que usa un subconjunto distinto de modelos).
 */
class FakePrisma {
  activos = new Map<number, any>();
  empleados = new Map<number, any>();
  usuarios = new Map<number, any>();
  asignaciones = new Map<number, any>();
  historial: any[] = [];
  actas: any[] = [];
  private nextAsignacionId = 1;
  private nextActaId = 1;
  private nextHistorialId = 1;

  private readonly estadosPorNombre = new Map(
    ['DISPONIBLE', 'ASIGNADO'].map((nombre, i) => [nombre, { id: i + 1, nombreEstado: nombre }]),
  );
  private readonly categoriasPorId = new Map<number, { id: number; nombreCategoria: string }>([
    [1, { id: 1, nombreCategoria: 'Diademas' }],
    [2, { id: 2, nombreCategoria: 'Camaras' }],
  ]);

  activo = {
    findUnique: async ({ where, include }: any) => {
      const activo = this.activos.get(where.id);
      if (!activo) return null;
      if (!include) return activo;
      return {
        ...activo,
        ...(include.estado
          ? { estado: [...this.estadosPorNombre.values()].find((e) => e.id === activo.idEstado) }
          : {}),
        ...(include.categoria ? { categoria: this.categoriasPorId.get(activo.idCategoriaActivo) } : {}),
      };
    },
    update: async ({ where, data }: any) => {
      const activo = this.activos.get(where.id);
      Object.assign(activo, data);
      return activo;
    },
    updateMany: async ({ where, data }: any) => {
      const activo = this.activos.get(where.id);
      if (!activo || (where.idEstado !== undefined && activo.idEstado !== where.idEstado)) return { count: 0 };
      Object.assign(activo, data);
      
      return { count: 1 };
    },
  };

  reservaActivo = { deleteMany: async () => ({ count: 0 }) };

  empleado = {
    findUnique: async ({ where }: any) => this.empleados.get(where.id) ?? null,
  };

  usuarioSistema = {
    findUnique: async ({ where }: any) => this.usuarios.get(where.id) ?? null,
  };

  estado = {
    findUniqueOrThrow: async ({ where }: any) => {
      const estado = this.estadosPorNombre.get(where.nombreEstado);
      if (!estado) throw new Error(`Estado no seedeado en el fake: ${where.nombreEstado}`);
      return estado;
    },
  };

  asignacion = {
    create: async ({ data }: any) => {
      const asignacion = { id: this.nextAsignacionId++, fechaDevolucion: null, ...data };
      this.asignaciones.set(asignacion.id, asignacion);
      return asignacion;
    },
    findFirst: async ({ where }: any) => {
      const candidatas = [...this.asignaciones.values()].filter(
        (a) => a.idEmpleado === where.idEmpleado && a.fechaDevolucion === (where.fechaDevolucion ?? null),
      );
      if (!where.activo) return candidatas[0] ?? null;
      const match = candidatas.find((a) => {
        const activo = this.activos.get(a.idActivo);
        return activo?.idCategoriaActivo === where.activo.idCategoriaActivo;
      });
      if (!match) return null;
      return { ...match, activo: this.activos.get(match.idActivo) };
    },
  };

  acta = {
    create: async ({ data }: any) => {
      const acta = { id: this.nextActaId++, ...data };
      this.actas.push(acta);
      return acta;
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

  // --- Helpers de armado para los tests ---
  seedActivo(overrides: Partial<any> & { id: number; numeroActivo: string; idCategoriaActivo: number }) {
    const estadoDisponible = this.estadosPorNombre.get('DISPONIBLE')!;
    const activo = { idEstado: estadoDisponible.id, ...overrides };
    this.activos.set(activo.id, activo);
    return activo;
  }

  seedEmpleado(overrides: Partial<any> & { id: number }) {
    const empleado = { estadoLaboral: 'ACTIVO', nombre: 'Empleado', identificacion: 'X', ...overrides };
    this.empleados.set(empleado.id, empleado);
    return empleado;
  }

  seedUsuarioSistema(overrides: Partial<any> & { id: number }) {
    const usuario = { nombre: 'Formador', ...overrides };
    this.usuarios.set(usuario.id, usuario);
    return usuario;
  }

  seedAsignacion(overrides: Partial<any> & { id: number; idActivo: number; idEmpleado: number }) {
    const asignacion = { fechaDevolucion: null, tipoAsignacion: TipoAsignacion.PERMANENTE, ...overrides };
    this.asignaciones.set(asignacion.id, asignacion);
    if (asignacion.id >= this.nextAsignacionId) this.nextAsignacionId = asignacion.id + 1;
    return asignacion;
  }
}

function crearService(prisma: FakePrisma, empleadosServiceMock: any = {}) {
  return new AsignacionesService(
    prisma as any,
    empleadosServiceMock as any,
    {} as any, // ActasGeneradorService: no lo usa asignar()
    {} as any, // SolicitudesService: no lo usa asignar()
    {
      generarParaTx: jest.fn(async () => 'MOV-2026-000001'),
    } as any, // ConsecutivoOperacionService: asignar() solo pide el código, no lo usa para decidir
    {} as any, // CasosUnidadAjenaService: no lo usa asignar()
    {} as any, // IdentificacionesPendientesService: no lo usa asignar()
    { exigirLibrePara: jest.fn(async () => undefined), notificarAsignadas: jest.fn() } as any, // ReservasActivoService
  );
}

function dto(overrides: Partial<CreateAsignacionDto> = {}): CreateAsignacionDto {
  return { idActivo: 1, ...overrides } as CreateAsignacionDto;
}

describe('AsignacionesService.asignar — exclusividad por categoría de activo', () => {
  it('bloquea una segunda diadema PERMANENTE si el empleado ya tiene una diadema activa', async () => {
    const prisma = new FakePrisma();
    prisma.seedActivo({ id: 1, numeroActivo: 'DIA-001', idCategoriaActivo: 1 });
    prisma.seedActivo({ id: 2, numeroActivo: 'DIA-002', idCategoriaActivo: 1 });
    prisma.seedEmpleado({ id: 100, nombre: 'Juan Perez' });
    prisma.seedAsignacion({ id: 10, idActivo: 1, idEmpleado: 100 });
    const service = crearService(prisma);

    await expect(service.asignar(dto({ idActivo: 2, idEmpleado: 100 }), 1)).rejects.toThrow(BadRequestException);
    await expect(service.asignar(dto({ idActivo: 2, idEmpleado: 100 }), 1)).rejects.toThrow(/Diademas.*DIA-001/);
    // No se creó ninguna asignación nueva ni se tocó el activo.
    expect(prisma.asignaciones.size).toBe(1);
    expect(prisma.activos.get(2).idEstado).toBe(1);
  });

  it('bloquea una diadema TEMPORAL si el empleado ya tiene una diadema PERMANENTE activa (mismo tipo de activo, distinto tipoAsignacion)', async () => {
    const prisma = new FakePrisma();
    prisma.seedActivo({ id: 1, numeroActivo: 'DIA-001', idCategoriaActivo: 1 });
    prisma.seedActivo({ id: 2, numeroActivo: 'DIA-002', idCategoriaActivo: 1 });
    prisma.seedEmpleado({ id: 100, nombre: 'Juan Perez' });
    prisma.seedUsuarioSistema({ id: 5 });
    prisma.seedAsignacion({ id: 10, idActivo: 1, idEmpleado: 100, tipoAsignacion: TipoAsignacion.PERMANENTE });
    const service = crearService(prisma);

    await expect(
      service.asignar(
        dto({ idActivo: 2, idEmpleado: 100, tipoAsignacion: TipoAsignacion.TEMPORAL, idFormador: 5 }),
        1,
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('asignación temporal de una persona nueva también respeta la exclusividad si su identificación ya tiene un empleado con activo de esa categoría', async () => {
    const prisma = new FakePrisma();
    prisma.seedActivo({ id: 1, numeroActivo: 'DIA-001', idCategoriaActivo: 1 });
    prisma.seedActivo({ id: 2, numeroActivo: 'DIA-002', idCategoriaActivo: 1 });
    prisma.seedUsuarioSistema({ id: 5 });
    prisma.seedEmpleado({ id: 200, identificacion: '999', nombre: 'Persona Temporal', esTemporal: true });
    prisma.seedAsignacion({ id: 10, idActivo: 1, idEmpleado: 200, tipoAsignacion: TipoAsignacion.TEMPORAL });
    const empleadosServiceMock = {
      crearEmpleadoTemporal: jest.fn(async () => prisma.empleados.get(200)),
    };
    const service = crearService(prisma, empleadosServiceMock);

    await expect(
      service.asignar(
        dto({
          idActivo: 2,
          tipoAsignacion: TipoAsignacion.TEMPORAL,
          idFormador: 5,
          nombrePersonaTemporal: 'Persona Temporal',
          identificacionPersonaTemporal: '999',
        }),
        1,
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('permite asignar una categoría de activo distinta aunque ya tenga una diadema activa', async () => {
    const prisma = new FakePrisma();
    prisma.seedActivo({ id: 1, numeroActivo: 'DIA-001', idCategoriaActivo: 1 });
    prisma.seedActivo({ id: 2, numeroActivo: 'CAM-001', idCategoriaActivo: 2 });
    prisma.seedEmpleado({ id: 100, nombre: 'Juan Perez' });
    prisma.seedAsignacion({ id: 10, idActivo: 1, idEmpleado: 100 });
    const service = crearService(prisma);

    const resultado = await service.asignar(dto({ idActivo: 2, idEmpleado: 100 }), 1);

    expect(resultado.success).toBe(true);
    expect(prisma.activos.get(2).idEstado).toBe(2); // ASIGNADO
  });

  it('permite asignar una nueva diadema una vez devuelta la anterior (fechaDevolucion ya no es null)', async () => {
    const prisma = new FakePrisma();
    prisma.seedActivo({ id: 1, numeroActivo: 'DIA-001', idCategoriaActivo: 1 });
    prisma.seedActivo({ id: 2, numeroActivo: 'DIA-002', idCategoriaActivo: 1 });
    prisma.seedEmpleado({ id: 100, nombre: 'Juan Perez' });
    prisma.seedAsignacion({ id: 10, idActivo: 1, idEmpleado: 100, fechaDevolucion: new Date() });
    const service = crearService(prisma);

    const resultado = await service.asignar(dto({ idActivo: 2, idEmpleado: 100 }), 1);

    expect(resultado.success).toBe(true);
  });
});

describe('AsignacionesService.asignar — concurrencia', () => {
  it('si el activo dejó de estar disponible entre la lectura y el UPDATE, responde 409 y no crea la asignación', async () => {
    const prisma = new FakePrisma();
    prisma.seedActivo({ id: 1, numeroActivo: 'AQ-001', idCategoriaActivo: 1 });
    prisma.seedEmpleado({ id: 5 });
    const service = crearService(prisma);
    const original = prisma.estado.findUniqueOrThrow;
    // Simula al otro técnico: justo después de la lectura inicial, la unidad pasa a ASIGNADO.
    prisma.estado.findUniqueOrThrow = async (args: any) => {
      prisma.activos.get(1).idEstado = 2;
      return original(args);
    };
    await expect(service.asignar(dto({ idActivo: 1, idEmpleado: 5 }), 1)).rejects.toThrow(/ya fue asignado/);
    expect(prisma.asignaciones.size).toBe(0);
  });
  it('relee la reserva dentro de la transacción: si otro técnico reservó tras la comprobación temprana, responde 409 y no borra su reserva', async () => {
    const prisma = new FakePrisma();
    prisma.seedActivo({ id: 1, numeroActivo: 'AQ-001', idCategoriaActivo: 1 });
    prisma.seedEmpleado({ id: 5 });
    const borrar = jest.spyOn(prisma.reservaActivo, 'deleteMany');
    const service = crearService(prisma);
    const reservas = (service as any).reservas;
    // La comprobación temprana (sin tx) pasa; la de dentro de la transacción ve la reserva ajena.
    reservas.exigirLibrePara
      .mockImplementationOnce(async () => undefined)
      .mockImplementationOnce(async () => { throw new ConflictException('reservado por otro'); });
    await expect(service.asignar(dto({ idActivo: 1, idEmpleado: 5 }), 1)).rejects.toThrow(/reservado por otro/);
    expect(reservas.exigirLibrePara).toHaveBeenLastCalledWith(1, 1, expect.anything());
    expect(borrar).not.toHaveBeenCalled();
    expect(prisma.asignaciones.size).toBe(0);
  });
});

describe('AsignacionesService.asignar — responsable de una asignación temporal', () => {
  it('acepta un empleado como responsable (idEmpleadoResponsable) y lo deja solo en el historial', async () => {
    const prisma = new FakePrisma();
    prisma.seedActivo({ id: 1, numeroActivo: 'DIA-001', idCategoriaActivo: 1 });
    prisma.seedEmpleado({ id: 100, identificacion: '1151473097', nombre: 'Persona Inactiva', estadoLaboral: 'INACTIVO' });
    prisma.seedEmpleado({ id: 300, identificacion: '555', nombre: 'Tecnico Responsable' });
    const service = crearService(prisma);

    await service.asignar(
      dto({ idActivo: 1, idEmpleado: 100, tipoAsignacion: TipoAsignacion.TEMPORAL, idEmpleadoResponsable: 300 }),
      1,
    );

    const evento = prisma.historial.find((h) => h.accion === 'ASIGNACION_TEMPORAL');
    expect(evento.detalles).toMatchObject({
      idEmpleadoResponsable: 300,
      nombreFormador: 'Tecnico Responsable',
      identificacionFormador: '555',
    });
  });

  it('rechaza una asignación temporal sin responsable', async () => {
    const prisma = new FakePrisma();
    prisma.seedActivo({ id: 1, numeroActivo: 'DIA-001', idCategoriaActivo: 1 });
    prisma.seedEmpleado({ id: 100, nombre: 'Persona Inactiva' });
    const service = crearService(prisma);

    await expect(
      service.asignar(dto({ idActivo: 1, idEmpleado: 100, tipoAsignacion: TipoAsignacion.TEMPORAL }), 1),
    ).rejects.toThrow(/responsable/);
  });
});
