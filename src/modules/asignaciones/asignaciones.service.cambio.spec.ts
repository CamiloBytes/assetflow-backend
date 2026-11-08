import { BadRequestException, ForbiddenException, ValidationPipe } from '@nestjs/common';
import { RolNombre } from '../../common/enums/rol.enum';
import { AsignacionesService } from './asignaciones.service';
import { CambioDiademaDto } from './dto/cambio-diadema.dto';

/**
 * Fake Prisma en memoria para el CAMBIO. A diferencia del fake de asignaciones.service.spec.ts,
 * aquí los activos se guardan YA con `estado`, `categoria` y `loteCompra` embebidos (que es lo que
 * el servicio recibe vía `include`), y `activo.update({ idEstado })` re-sincroniza el objeto
 * `estado` embebido: sin eso el test no podría observar el estado final real de la unidad.
 */
class FakePrisma {
  activos = new Map<number, any>();
  asignaciones = new Map<number, any>();
  historial: any[] = [];
  actas: any[] = [];
  empleados = new Map<number, any>();
  private nextAsignacionId = 100;
  private nextHistorialId = 1;
  private nextActaId = 1;

  private readonly estadosPorNombre = new Map(
    ['DISPONIBLE', 'ASIGNADO', 'EN_GARANTIA', 'DADO_DE_BAJA', 'EN_REVISION'].map((nombre, i) => [
      nombre,
      { id: i + 1, nombreEstado: nombre },
    ]),
  );

  private estadoPorNombre(nombre: string) {
    const estado = this.estadosPorNombre.get(nombre);
    if (!estado) throw new Error(`Estado no seedeado en el fake: ${nombre}`);
    return estado;
  }

  activo = {
    findFirst: async ({ where }: any) =>
      [...this.activos.values()].find((x) => x.serial && x.serial.toLowerCase() === where.serial.equals.toLowerCase()) ?? null,
    findUnique: async ({ where }: any) => {
      if (where.id !== undefined) return this.activos.get(where.id) ?? null;
      if (where.numeroActivo !== undefined) {
        return [...this.activos.values()].find((a) => a.numeroActivo === where.numeroActivo) ?? null;
      }
      return null;
    },
    update: async ({ where, data }: any) => {
      const activo = this.activos.get(where.id);
      Object.assign(activo, data);
      // Re-sincroniza el estado embebido con el idEstado nuevo (ver nota de la clase).
      if (data.idEstado !== undefined) {
        activo.estado = [...this.estadosPorNombre.values()].find((e) => e.id === data.idEstado);
      }
      return activo;
    },
    updateMany: async ({ where, data }: any) => {
      const activo = this.activos.get(where.id);
      if (!activo || (where.idEstado !== undefined && activo.idEstado !== where.idEstado)) return { count: 0 };
      Object.assign(activo, data);
      if (data.idEstado !== undefined) activo.estado = [...this.estadosPorNombre.values()].find((e) => e.id === data.idEstado);
      return { count: 1 };
    },
  };

  reservaActivo = { deleteMany: async () => ({ count: 0 }) };

  asignacion = {
    findUnique: async ({ where, include }: any) => {
      const asignacion = this.asignaciones.get(where.id);
      if (!asignacion) return null;
      if (include?.activo) {
        return { ...asignacion, activo: this.activos.get(asignacion.idActivo) };
      }
      return asignacion;
    },
    // Traduce el filtro anidado real (activo.idCategoriaActivo) para poder simular la
    // exclusividad por categoría que valida el servicio.
    findFirst: async ({ where }: any) => {
      const encontrada =
        [...this.asignaciones.values()].find((a) => {
          if (where.idEmpleado !== undefined && a.idEmpleado !== where.idEmpleado) return false;
          if (where.idActivo !== undefined && a.idActivo !== where.idActivo) return false;
          const fechaEsperada = where.fechaDevolucion === undefined ? null : where.fechaDevolucion;
          if ((a.fechaDevolucion ?? null) !== fechaEsperada) return false;
          const categoriaEsperada = where.activo?.idCategoriaActivo;
          if (categoriaEsperada !== undefined) {
            const activo = this.activos.get(a.idActivo);
            if (!activo || activo.idCategoriaActivo !== categoriaEsperada) return false;
          }
          return true;
        }) ?? null;
      // Prisma resuelve `include: { activo: true }` que usa validarExclusividadPorCategoria para
      // poder nombrar la placa en el mensaje de error.
      return encontrada ? { ...encontrada, activo: this.activos.get(encontrada.idActivo) } : null;
    },
    create: async ({ data }: any) => {
      const asignacion = { id: this.nextAsignacionId++, fechaDevolucion: null, ...data };
      this.asignaciones.set(asignacion.id, asignacion);
      return asignacion;
    },
    update: async ({ where, data }: any) => {
      const asignacion = this.asignaciones.get(where.id);
      Object.assign(asignacion, data);
      return asignacion;
    },
  };

  estado = {
    findUniqueOrThrow: async ({ where }: any) => this.estadoPorNombre(where.nombreEstado),
    findUnique: async ({ where }: any) => {
      if (where.nombreEstado) return this.estadosPorNombre.get(where.nombreEstado) ?? null;
      return [...this.estadosPorNombre.values()].find((e) => e.id === where.id) ?? null;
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

  // --- Helpers de armado ---
  seedActivo(overrides: Partial<any> & { id: number; numeroActivo: string; idCategoriaActivo: number }) {
    const activo = {
      fechaIngreso: new Date('2026-01-15'),
      loteCompra: null,
      tipoAfectacion: null,
      ...overrides,
      estado: overrides.estado ?? this.estadoPorNombre(overrides.estadoInicial ?? 'DISPONIBLE'),
      categoria: overrides.categoria ?? { idCategoriaActivo: overrides.idCategoriaActivo, nombreCategoria: 'Diademas' },
    };
    this.activos.set(activo.id, activo);
    return activo;
  }

  seedAsignacion(overrides: Partial<any> & { id: number; idActivo: number; idEmpleado: number }) {
    const asignacion = { fechaDevolucion: null, tipoAsignacion: 'PERMANENTE', ...overrides };
    this.asignaciones.set(asignacion.id, asignacion);
    return asignacion;
  }

  estadoDe(idActivo: number): string {
    return this.activos.get(idActivo).estado.nombreEstado;
  }
}

function crearService(prisma: FakePrisma, solicitudesCreadas: any[]) {
  let secuencia = 0;
  const codigosEmitidos: string[] = [];
  const consecutivoMock = {
    generarParaTx: jest.fn(async () => {
      secuencia += 1;
      const codigo = `MOV-2026-${String(secuencia).padStart(6, '0')}`;
      codigosEmitidos.push(codigo);
      return codigo;
    }),
  };
  const solicitudesMock = {
    registrarReplaqueteoAprobadoTx: jest.fn(async () => ({ id: 900 })),
    crearReplaqueteoPendienteTx: jest.fn(async (_tx: any, data: any) => ({ id: 901, tipoSolicitud: 'REPLAQUETEO', idActivo: data.idActivo })),
    buscarReplaqueteoPendienteDeAsignacion: jest.fn(async () => null),
    crearParaTx: jest.fn(async (_tx: any, data: any) => {
      const solicitud = { id: solicitudesCreadas.length + 1, estadoSolicitud: 'PENDIENTE', ...data };
      solicitudesCreadas.push(solicitud);
      return solicitud;
    }),
  };

  const service = new AsignacionesService(
    prisma as any,
    {} as any, // EmpleadosService
    {} as any, // ActasGeneradorService
    solicitudesMock as any,
    consecutivoMock as any,
    { abrirTx: jest.fn(async () => ({ id: 500 })) } as any, // CasosUnidadAjenaService
    { abrirTx: jest.fn(async () => ({ id: 700 })) } as any, // IdentificacionesPendientesService
    { exigirLibrePara: jest.fn(async () => undefined), notificarAsignadas: jest.fn() } as any, // ReservasActivoService
  );

  return { service, solicitudesMock, codigosEmitidos };
}

function dto(overrides: Partial<CambioDiademaDto> = {}): CambioDiademaDto {
  return { idActivoNuevo: 2, ...overrides } as CambioDiademaDto;
}

const ROL = RolNombre.TECNICO_II;

/** Inspección de la unidad que sale: funcional, sin daño, placa visible y coincidente. */
const SALIDA_OK = { funcional: true, danioFisico: false, placaVisible: true, numeroPlaca: 'DIA-001' };

describe('AsignacionesService.cambiar — CAMBIO como una sola operación', () => {
  it('emite UN solo codigoOperacion, compartido por la salida, la entrada, ambas actas y ambos historiales', async () => {
    const prisma = new FakePrisma();
    prisma.seedActivo({ id: 1, numeroActivo: 'DIA-001', idCategoriaActivo: 1, estadoInicial: 'ASIGNADO' });
    prisma.seedActivo({ id: 2, numeroActivo: 'DIA-002', idCategoriaActivo: 1 });
    prisma.seedAsignacion({ id: 10, idActivo: 1, idEmpleado: 100 });
    const solicitudes: any[] = [];
    const { service, codigosEmitidos } = crearService(prisma, solicitudes);

    const res = await service.cambiar(
      10,
      dto({ devolucion: SALIDA_OK as any }),
      7,
      ROL,
    );

    // Un único código emitido: es lo que prueba que no son dos operaciones sueltas.
    expect(codigosEmitidos).toEqual(['MOV-2026-000001']);
    expect(res.codigoOperacion).toBe('MOV-2026-000001');

    // La unidad que sale pasó por el cuestionario: el backend decidió el resultado y conservó las respuestas.
    expect(res.devolucion).toMatchObject({ resultado: 'DEVOLUCION_OK', estadoFinal: 'DISPONIBLE', accionesPendientes: [] });
    expect(res.devolucion.observacionesGeneradas).toContain('coincide con el activo registrado');
    const saliente = prisma.asignaciones.get(10);
    expect(saliente.checklistDevolucion.version).toBe(2);
    expect(saliente.checklistDevolucion.respuestas).toMatchObject({ funcional: true, placaVisible: true, numeroPlaca: 'DIA-001' });
    expect(prisma.historial.find((h) => h.detalles.rolEnElCambio === 'ACTIVO_RETIRADO').detalles.respuestas.funcional).toBe(true);

    const asignaciones = [...prisma.asignaciones.values()];
    expect(asignaciones.every((a) => a.codigoOperacion === 'MOV-2026-000001')).toBe(true);

    // Dos actas (la de la salida y la de la entrada), ambas CAMBIO y con el mismo código.
    expect(prisma.actas).toHaveLength(2);
    expect(prisma.actas.every((a) => a.tipoMovimiento === 'CAMBIO')).toBe(true);
    expect(codigoDe(prisma.actas)).toEqual(['MOV-2026-000001', 'MOV-2026-000001']);

    // Dos filas de historial (una por unidad), ambas CAMBIO y con el mismo código.
    expect(prisma.historial).toHaveLength(2);
    expect(prisma.historial.every((h) => h.tipoMovimiento === 'CAMBIO')).toBe(true);
    expect(codigoDe(prisma.historial)).toEqual(['MOV-2026-000001', 'MOV-2026-000001']);
  });

  it('deja la unidad saliente DISPONIBLE y la entrante ASIGNADA, sin Solicitudes', async () => {
    const prisma = new FakePrisma();
    prisma.seedActivo({ id: 1, numeroActivo: 'DIA-001', idCategoriaActivo: 1, estadoInicial: 'ASIGNADO' });
    prisma.seedActivo({ id: 2, numeroActivo: 'DIA-002', idCategoriaActivo: 1 });
    prisma.seedAsignacion({ id: 10, idActivo: 1, idEmpleado: 100, tipoAsignacion: 'TEMPORAL' });
    const solicitudes: any[] = [];
    const { service } = crearService(prisma, solicitudes);

    const res = await service.cambiar(
      10,
      dto({ devolucion: SALIDA_OK as any }),
      7,
      ROL,
    );

    expect(res.clasificacionDevolucion).toBe('DEVOLUCION_OK');
    expect(prisma.estadoDe(1)).toBe('DISPONIBLE');
    expect(prisma.estadoDe(2)).toBe('ASIGNADO');
    expect(solicitudes).toHaveLength(0);

    // La asignación nueva hereda el tipo de la que se cierra (no se decide nada implícito).
    const nueva = [...prisma.asignaciones.values()].find((a) => a.idActivo === 2)!;
    expect(nueva.tipoAsignacion).toBe('TEMPORAL');
    expect(nueva.idEmpleado).toBe(100);
    expect(prisma.asignaciones.get(10).fechaDevolucion).toBeInstanceOf(Date);
  });

  it('el cambio NO blanquea un daño real: unidad saliente dañada queda EN_REVISION con BAJA y DESCUENTO, y aun así se entrega la nueva', async () => {
    const prisma = new FakePrisma();
    prisma.seedActivo({ id: 1, numeroActivo: 'DIA-001', idCategoriaActivo: 1, estadoInicial: 'ASIGNADO' });
    prisma.seedActivo({ id: 2, numeroActivo: 'DIA-002', idCategoriaActivo: 1 });
    prisma.seedAsignacion({ id: 10, idActivo: 1, idEmpleado: 100 });
    const solicitudes: any[] = [];
    const { service } = crearService(prisma, solicitudes);

    await service.cambiar(
      10,
      dto({
        devolucion: {
          funcional: false,
          fallasPrincipales: ['CABLE_CONECTOR_DEFECTUOSO'],
          placaVisible: true,
          numeroPlaca: 'DIA-001',
        } as any,
      }),
      7,
      ROL,
    );

    expect(prisma.estadoDe(1)).toBe('EN_REVISION');
    expect(solicitudes.map((s) => s.tipoSolicitud)).toEqual(['BAJA', 'DESCUENTO']);
    // El empleado no se queda sin herramienta: la entrega ocurre igual.
    expect(prisma.estadoDe(2)).toBe('ASIGNADO');
  });

  it('rechaza entregar un activo de otra categoría y no escribe nada', async () => {
    const prisma = new FakePrisma();
    prisma.seedActivo({ id: 1, numeroActivo: 'DIA-001', idCategoriaActivo: 1, estadoInicial: 'ASIGNADO' });
    prisma.seedActivo({ id: 2, numeroActivo: 'PC-001', idCategoriaActivo: 2, categoria: { id: 2, nombreCategoria: 'PC' } });
    prisma.seedAsignacion({ id: 10, idActivo: 1, idEmpleado: 100 });
    const solicitudes: any[] = [];
    const { service } = crearService(prisma, solicitudes);

    await expect(
      service.cambiar(
        10,
        dto({ idActivoNuevo: 2, devolucion: SALIDA_OK as any }),
        7,
        ROL,
      ),
    ).rejects.toThrow(/misma categor/i);

    expect(prisma.historial).toHaveLength(0);
    expect(prisma.actas).toHaveLength(0);
    expect(prisma.estadoDe(1)).toBe('ASIGNADO');
    expect(prisma.estadoDe(2)).toBe('DISPONIBLE');
  });

  it('rechaza un activo a entregar que no esté DISPONIBLE', async () => {
    const prisma = new FakePrisma();
    prisma.seedActivo({ id: 1, numeroActivo: 'DIA-001', idCategoriaActivo: 1, estadoInicial: 'ASIGNADO' });
    prisma.seedActivo({ id: 2, numeroActivo: 'DIA-002', idCategoriaActivo: 1, estadoInicial: 'EN_REVISION' });
    prisma.seedAsignacion({ id: 10, idActivo: 1, idEmpleado: 100 });
    const solicitudes: any[] = [];
    const { service } = crearService(prisma, solicitudes);

    await expect(
      service.cambiar(
        10,
        dto({ devolucion: SALIDA_OK as any }),
        7,
        ROL,
      ),
    ).rejects.toThrow(/no está disponible/i);

    expect(prisma.historial).toHaveLength(0);
  });

  it('detecta DIADEMA_DIFERENTE y deja la unidad recibida EN_REVISION con su propia REVISION', async () => {
    const prisma = new FakePrisma();
    prisma.seedActivo({ id: 1, numeroActivo: 'DIA-001', idCategoriaActivo: 1, estadoInicial: 'ASIGNADO' });
    prisma.seedActivo({ id: 2, numeroActivo: 'DIA-002', idCategoriaActivo: 1 });
    prisma.seedActivo({ id: 3, numeroActivo: 'DIA-003', idCategoriaActivo: 1, estadoInicial: 'DISPONIBLE' });
    prisma.seedAsignacion({ id: 10, idActivo: 1, idEmpleado: 100 });
    const solicitudes: any[] = [];
    const { service } = crearService(prisma, solicitudes);

    // El empleado devuelve DIA-003, que no es la asignada, pero es funcional.
    const res = await service.cambiar(
      10,
      dto({ idActivoNuevo: 2, devolucion: { ...SALIDA_OK, numeroPlaca: 'DIA-003', observacionesDevolucion: 'Entregó una diadema distinta a la asignada' } as any }),
      7,
      ROL,
    );

    expect(res.clasificacionDevolucion).toBe('DIADEMA_DIFERENTE');
    expect(prisma.estadoDe(1)).toBe('EN_REVISION');
    expect(prisma.estadoDe(3)).toBe('EN_REVISION');
    expect(solicitudes.map((s) => s.tipoSolicitud)).toEqual(['BAJA', 'DESCUENTO', 'REVISION']);
    expect(solicitudes[2].idActivo).toBe(3);
  });

  it('rechaza el cambio si el empleado ya tiene OTRA unidad de la misma categoría abierta', async () => {
    const prisma = new FakePrisma();
    prisma.seedActivo({ id: 1, numeroActivo: 'DIA-001', idCategoriaActivo: 1, estadoInicial: 'ASIGNADO' });
    prisma.seedActivo({ id: 2, numeroActivo: 'DIA-002', idCategoriaActivo: 1 });
    prisma.seedActivo({ id: 4, numeroActivo: 'DIA-004', idCategoriaActivo: 1, estadoInicial: 'ASIGNADO' });
    prisma.seedAsignacion({ id: 10, idActivo: 1, idEmpleado: 100 });
    prisma.seedAsignacion({ id: 11, idActivo: 4, idEmpleado: 100 });
    const solicitudes: any[] = [];
    const { service } = crearService(prisma, solicitudes);

    // La unidad que se cierra (asignación #10) no bloquea el cambio — por eso un cambio
    // successful es en sí la prueba de que la exclusividad se valida DESPUÉS de cerrar la salida.
    await expect(
      service.cambiar(
        10,
        dto({ devolucion: SALIDA_OK as any }),
        7,
        ROL,
      ),
    ).rejects.toThrow(BadRequestException);

    expect(prisma.estadoDe(2)).toBe('DISPONIBLE');
  });

  it('rechaza cambiar por la misma unidad', async () => {
    const prisma = new FakePrisma();
    prisma.seedActivo({ id: 1, numeroActivo: 'DIA-001', idCategoriaActivo: 1, estadoInicial: 'ASIGNADO' });
    prisma.seedAsignacion({ id: 10, idActivo: 1, idEmpleado: 100 });
    const solicitudes: any[] = [];
    const { service } = crearService(prisma, solicitudes);

    await expect(
      service.cambiar(
        10,
        dto({ idActivoNuevo: 1, devolucion: SALIDA_OK as any }),
        7,
        ROL,
      ),
    ).rejects.toThrow(/distintos/);
  });

  it('rechaza un cambio sobre una asignación ya devuelta', async () => {
    const prisma = new FakePrisma();
    prisma.seedActivo({ id: 1, numeroActivo: 'DIA-001', idCategoriaActivo: 1, estadoInicial: 'ASIGNADO' });
    prisma.seedActivo({ id: 2, numeroActivo: 'DIA-002', idCategoriaActivo: 1 });
    prisma.seedAsignacion({ id: 10, idActivo: 1, idEmpleado: 100, fechaDevolucion: new Date() });
    const solicitudes: any[] = [];
    const { service } = crearService(prisma, solicitudes);

    await expect(
      service.cambiar(
        10,
        dto({ devolucion: SALIDA_OK as any }),
        7,
        ROL,
      ),
    ).rejects.toThrow(/ya fue devuelta/);
  });
  it('la unidad que sale debe pasar por el cuestionario: una inspección incompleta se rechaza y no escribe nada', async () => {
    const prisma = new FakePrisma();
    prisma.seedActivo({ id: 1, numeroActivo: 'DIA-001', idCategoriaActivo: 1, estadoInicial: 'ASIGNADO' });
    prisma.seedActivo({ id: 2, numeroActivo: 'DIA-002', idCategoriaActivo: 1 });
    prisma.seedAsignacion({ id: 10, idActivo: 1, idEmpleado: 100 });
    const { service } = crearService(prisma, []);

    await expect(service.cambiar(10, dto({ devolucion: { funcional: true } as any }), 7, ROL)).rejects.toThrow(BadRequestException);

    expect(prisma.asignaciones.get(10).fechaDevolucion).toBeNull();
    expect(prisma.historial).toHaveLength(0);
    expect(prisma.estadoDe(2)).toBe('DISPONIBLE');
  });

  it.each([RolNombre.TECNICO, RolNombre.TECNICO_II])('%s no puede registrar una placa nueva dentro de un cambio -> 403', async (rol) => {
    const prisma = new FakePrisma();
    prisma.seedActivo({ id: 1, numeroActivo: 'DIA-001', idCategoriaActivo: 1, estadoInicial: 'ASIGNADO' });
    prisma.seedActivo({ id: 2, numeroActivo: 'DIA-002', idCategoriaActivo: 1 });
    prisma.seedAsignacion({ id: 10, idActivo: 1, idEmpleado: 100 });
    const { service } = crearService(prisma, []);

    await expect(
      service.cambiar(
        10,
        dto({ devolucion: { funcional: true, danioFisico: false, placaVisible: false, identidadConfirmada: true, metodoConfirmacion: 'SERIAL', serialRecibido: 'SN-001', nuevaPlaca: 'DIA-900' } as any }),
        7,
        rol,
      ),
    ).rejects.toThrow(ForbiddenException);

    expect(prisma.activos.get(1).numeroActivo).toBe('DIA-001');
    expect(prisma.asignaciones.get(10).fechaDevolucion).toBeNull();
    expect(prisma.estadoDe(2)).toBe('DISPONIBLE');
  });

  it('sin placa visible e identidad confirmada: la unidad saliente queda pendiente de replaquetado y la nueva se entrega igual', async () => {
    const prisma = new FakePrisma();
    prisma.seedActivo({ id: 1, numeroActivo: 'DIA-001', idCategoriaActivo: 1, estadoInicial: 'ASIGNADO' });
    prisma.seedActivo({ id: 2, numeroActivo: 'DIA-002', idCategoriaActivo: 1 });
    prisma.seedAsignacion({ id: 10, idActivo: 1, idEmpleado: 100 });
    const solicitudes: any[] = [];
    const { service } = crearService(prisma, solicitudes);

    const res = await service.cambiar(
      10,
      dto({ devolucion: { funcional: true, danioFisico: false, placaVisible: false, identidadConfirmada: true, metodoConfirmacion: 'INSPECCION' } as any }),
      7,
      ROL,
    );

    expect(res.devolucion).toMatchObject({
      resultado: 'SIN_PLACA_CONFIRMADA',
      estadoFinal: 'EN_REVISION',
      accionesPendientes: ['REGISTRAR_NUEVA_PLACA'],
      permisosRequeridos: { REGISTRAR_NUEVA_PLACA: ['ADMIN_ACTIVOS_TI'] },
    });
    expect(prisma.estadoDe(1)).toBe('EN_REVISION'); // nunca Disponible mientras requiera replaquetado
    expect(prisma.estadoDe(2)).toBe('ASIGNADO');
    expect(solicitudes).toHaveLength(0);
  });

  describe('contrato del cuerpo (ValidationPipe global)', () => {
    const pipe = new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: false },
    });
    const validar = (body: any) => pipe.transform(body, { type: 'body', metatype: CambioDiademaDto });

    it('exige la inspección de la unidad que sale', async () => {
      await expect(validar({ idActivoNuevo: 2 })).rejects.toThrow(BadRequestException);
    });

    it('el contrato anterior (checklist) ya no se acepta', async () => {
      await expect(validar({ idActivoNuevo: 2, devolucion: SALIDA_OK, checklist: { funcional: true } })).rejects.toThrow(BadRequestException);
    });

    it('no acepta un resultado dentro de la inspección', async () => {
      await expect(validar({ idActivoNuevo: 2, devolucion: { ...SALIDA_OK, clasificacion: 'DEVOLUCION_OK' } })).rejects.toThrow(BadRequestException);
    });

    it('acepta un cambio bien formado', async () => {
      await expect(validar({ idActivoNuevo: 2, devolucion: SALIDA_OK })).resolves.toMatchObject({ idActivoNuevo: 2 });
    });
  });

});

/** Extrae el codigoOperacion de una lista de filas, en orden. */
function codigoDe(filas: any[]): string[] {
  return filas.map((f) => f.codigoOperacion);
}