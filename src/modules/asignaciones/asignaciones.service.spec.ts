import { BadRequestException, NotFoundException } from '@nestjs/common';
import { RolNombre } from '../../common/enums/rol.enum';
import { AsignacionesService } from './asignaciones.service';
import { DevolucionDto } from './dto/devolucion.dto';

/**
 * Fake Prisma en memoria: implementa solo el subconjunto que usa
 * AsignacionesService.devolver() (y sus privados). Se comparte la misma instancia como
 * PrismaService y como "tx" ($transaction ejecuta el callback directo, sin transacción real) —
 * suficiente para probar la máquina de estados de la devolución sin una base de datos.
 */
class FakePrisma {
  activos = new Map<number, any>();
  asignaciones = new Map<number, any>();
  historial: any[] = [];
  actas: any[] = [];
  private nextHistorialId = 1;
  private nextActaId = 1;

  private readonly estadosPorNombre = new Map(
    ['DISPONIBLE', 'ASIGNADO', 'EN_GARANTIA', 'DADO_DE_BAJA', 'EN_REVISION'].map((nombre, i) => [
      nombre,
      { id: i + 1, nombreEstado: nombre },
    ]),
  );

  activo = {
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
      return activo;
    },
  };

  asignacion = {
    findUnique: async ({ where, include }: any) => {
      const asignacion = this.asignaciones.get(where.id);
      if (!asignacion) return null;
      if (include?.activo) return { ...asignacion, activo: this.activos.get(asignacion.idActivo) };
      return asignacion;
    },
    findFirst: async ({ where }: any) => {
      return (
        [...this.asignaciones.values()].find(
          (a) => a.idActivo === where.idActivo && a.fechaDevolucion === (where.fechaDevolucion ?? null),
        ) ?? null
      );
    },
    update: async ({ where, data }: any) => {
      const asignacion = this.asignaciones.get(where.id);
      Object.assign(asignacion, data);
      return asignacion;
    },
  };

  estado = {
    findUniqueOrThrow: async ({ where }: any) => {
      const estado = this.estadosPorNombre.get(where.nombreEstado);
      if (!estado) throw new Error(`Estado no seedeado en el fake: ${where.nombreEstado}`);
      return estado;
    },
    findUnique: async ({ where }: any) => {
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

  // --- Helpers de armado para los tests ---
  seedActivo(overrides: Partial<any> & { id: number; numeroActivo: string }) {
    const estadoDisponible = this.estadosPorNombre.get('DISPONIBLE')!;
    const activo = { idEstado: estadoDisponible.id, idTipoActivo: 1, idCategoriaActivo: 1, ...overrides };
    this.activos.set(activo.id, activo);
    return activo;
  }

  seedAsignacion(overrides: Partial<any> & { id: number; idActivo: number }) {
    const asignacion = { idEmpleado: 100, fechaDevolucion: null, ...overrides };
    this.asignaciones.set(asignacion.id, asignacion);
    return asignacion;
  }

  estadoDe(idActivo: number): string {
    const activo = this.activos.get(idActivo);
    return [...this.estadosPorNombre.values()].find((e) => e.id === activo.idEstado)!.nombreEstado;
  }
}

function crearService(prisma: FakePrisma, solicitudesCreadas: any[]) {
  const solicitudesServiceMock = {
    crearParaTx: jest.fn(async (_tx: any, data: any) => {
      const solicitud = { id: solicitudesCreadas.length + 1, estadoSolicitud: 'PENDIENTE', ...data };
      solicitudesCreadas.push(solicitud);
      return solicitud;
    }),
  };

  const service = new AsignacionesService(
    prisma as any,
    {} as any, // EmpleadosService: no lo usa devolver()
    {} as any, // ActasGeneradorService: no lo usa devolver()
    solicitudesServiceMock as any,
  );

  return { service, solicitudesServiceMock };
}

function dtoBase(overrides: Partial<DevolucionDto> = {}): DevolucionDto {
  return { funcional: true, ...overrides } as DevolucionDto;
}

describe('AsignacionesService.devolver — ciclo de vida de devoluciones', () => {
  // 1. Misma diadema + placa correcta + funcional
  it('caso 1: misma unidad, placa coincide, funcional -> DEVOLUCION_OK, DISPONIBLE, sin Solicitudes', async () => {
    const prisma = new FakePrisma();
    prisma.seedActivo({ id: 1, numeroActivo: 'DIA-001' });
    prisma.seedAsignacion({ id: 10, idActivo: 1 });
    const solicitudes: any[] = [];
    const { service } = crearService(prisma, solicitudes);

    const resultado = await service.devolver(10, dtoBase({ numeroActivoRecibido: 'DIA-001' }), 1, RolNombre.TECNICO);

    expect(resultado.clasificacion).toBe('DEVOLUCION_OK');
    expect(prisma.estadoDe(1)).toBe('DISPONIBLE');
    expect(solicitudes).toHaveLength(0);
    expect(prisma.asignaciones.get(10).fechaDevolucion).toBeInstanceOf(Date);
  });

  // 2. Misma diadema + placa correcta + dañada
  it('caso 2: misma unidad, placa coincide, dañada -> DANO_FISICO, EN_REVISION, BAJA + DESCUENTO', async () => {
    const prisma = new FakePrisma();
    prisma.seedActivo({ id: 1, numeroActivo: 'DIA-001' });
    prisma.seedAsignacion({ id: 10, idActivo: 1 });
    const solicitudes: any[] = [];
    const { service } = crearService(prisma, solicitudes);

    const resultado = await service.devolver(10, dtoBase({ numeroActivoRecibido: 'DIA-001', funcional: false }), 1, RolNombre.TECNICO);

    expect(resultado.clasificacion).toBe('DANO_FISICO');
    expect(prisma.estadoDe(1)).toBe('EN_REVISION');
    expect(solicitudes.map((s) => s.tipoSolicitud).sort()).toEqual(['BAJA', 'DESCUENTO']);
    expect(solicitudes.every((s) => s.idActivo === 1 && s.idAsignacionOrigen === 10)).toBe(true);
  });

  // 3. Diadema diferente + funcional / 5. genera descuento / 6. baja de la original / 15 / 16
  it('caso 3: diadema diferente, funcional -> DIADEMA_DIFERENTE, ambas EN_REVISION, 3 Solicitudes, NO se sustituye la original', async () => {
    const prisma = new FakePrisma();
    prisma.seedActivo({ id: 1, numeroActivo: 'DIA-001' }); // originalmente asignada
    prisma.seedActivo({ id: 2, numeroActivo: 'DIA-025' }); // entregada, distinta
    prisma.seedAsignacion({ id: 10, idActivo: 1 });
    const solicitudes: any[] = [];
    const { service } = crearService(prisma, solicitudes);

    const resultado = await service.devolver(10, dtoBase({ numeroActivoRecibido: 'DIA-025' }), 1, RolNombre.TECNICO);

    expect(resultado.clasificacion).toBe('DIADEMA_DIFERENTE');
    // Punto 15/18: ninguna de las dos queda Disponible automáticamente.
    expect(prisma.estadoDe(1)).toBe('EN_REVISION');
    expect(prisma.estadoDe(2)).toBe('EN_REVISION');
    // Punto 16: la asignación sigue apuntando a la ORIGINAL; la recibida queda aparte.
    const asignacion = prisma.asignaciones.get(10);
    expect(asignacion.idActivo).toBe(1);
    expect(asignacion.idActivoRecibido).toBe(2);
    // Punto 5/6: baja + descuento de la original, y una revisión aparte para la recibida.
    const porTipo = Object.fromEntries(solicitudes.map((s) => [s.tipoSolicitud, s]));
    expect(porTipo.BAJA.idActivo).toBe(1);
    expect(porTipo.DESCUENTO.idActivo).toBe(1);
    expect(porTipo.REVISION.idActivo).toBe(2);
    expect(solicitudes.every((s) => s.idAsignacionOrigen === 10)).toBe(true);
  });

  // 4. Diadema diferente + dañada
  it('caso 4: diadema diferente, además dañada -> sigue clasificando por la identidad (DIADEMA_DIFERENTE), no por el daño', async () => {
    const prisma = new FakePrisma();
    prisma.seedActivo({ id: 1, numeroActivo: 'DIA-001' });
    prisma.seedActivo({ id: 2, numeroActivo: 'DIA-025' });
    prisma.seedAsignacion({ id: 10, idActivo: 1 });
    const solicitudes: any[] = [];
    const { service } = crearService(prisma, solicitudes);

    const resultado = await service.devolver(10, dtoBase({ numeroActivoRecibido: 'DIA-025', funcional: false }), 1, RolNombre.TECNICO);

    expect(resultado.clasificacion).toBe('DIADEMA_DIFERENTE');
    expect(solicitudes).toHaveLength(3);
  });

  // 19. Evitar duplicar asignaciones (anomalía: la unidad recibida ya tiene asignación abierta)
  it('la unidad recibida con una asignación abierta ajena bloquea la devolución (anomalía, no se resuelve sola)', async () => {
    const prisma = new FakePrisma();
    prisma.seedActivo({ id: 1, numeroActivo: 'DIA-001' });
    prisma.seedActivo({ id: 2, numeroActivo: 'DIA-025', idEstado: 2 }); // ASIGNADO
    prisma.seedAsignacion({ id: 10, idActivo: 1 });
    prisma.seedAsignacion({ id: 11, idActivo: 2, idEmpleado: 999 }); // asignación abierta ajena
    const solicitudes: any[] = [];
    const { service } = crearService(prisma, solicitudes);

    await expect(service.devolver(10, dtoBase({ numeroActivoRecibido: 'DIA-025' }), 1, RolNombre.TECNICO)).rejects.toThrow(BadRequestException);
    // La asignación nunca queda marcada como devuelta: en la BD real esto corre dentro de
    // $transaction, así que un throw aquí también revierte las Solicitudes ya insertadas en esa
    // misma transacción (verificado manualmente contra Postgres real; este fake in-memory no
    // emula rollback transaccional, por eso no se afirma aquí sobre el arreglo `solicitudes`).
    expect(prisma.asignaciones.get(10).fechaDevolucion).toBeNull();
  });

  // Unidad recibida ya DADO_DE_BAJA: se audita, no se toca (irreversible) ni se abre Solicitud para ella.
  it('la unidad recibida ya DADO_DE_BAJA no se modifica (irreversible) y no genera Solicitud propia', async () => {
    const prisma = new FakePrisma();
    prisma.seedActivo({ id: 1, numeroActivo: 'DIA-001' });
    prisma.seedActivo({ id: 2, numeroActivo: 'DIA-025', idEstado: 4 }); // DADO_DE_BAJA
    prisma.seedAsignacion({ id: 10, idActivo: 1 });
    const solicitudes: any[] = [];
    const { service } = crearService(prisma, solicitudes);

    const resultado = await service.devolver(10, dtoBase({ numeroActivoRecibido: 'DIA-025' }), 1, RolNombre.TECNICO);

    expect(resultado.clasificacion).toBe('DIADEMA_DIFERENTE');
    expect(prisma.estadoDe(2)).toBe('DADO_DE_BAJA'); // sin cambios
    expect(solicitudes.map((s) => s.tipoSolicitud)).toEqual(['BAJA', 'DESCUENTO']); // sin REVISION
  });

  it('placa recibida inexistente en el sistema -> 400, no se procesa nada', async () => {
    const prisma = new FakePrisma();
    prisma.seedActivo({ id: 1, numeroActivo: 'DIA-001' });
    prisma.seedAsignacion({ id: 10, idActivo: 1 });
    const solicitudes: any[] = [];
    const { service } = crearService(prisma, solicitudes);

    await expect(service.devolver(10, dtoBase({ numeroActivoRecibido: 'NO-EXISTE' }), 1, RolNombre.TECNICO)).rejects.toThrow(BadRequestException);
    expect(prisma.estadoDe(1)).toBe('DISPONIBLE'); // sin cambios
  });

  it('asignación inexistente -> 404', async () => {
    const prisma = new FakePrisma();
    const { service } = crearService(prisma, []);
    await expect(service.devolver(999, dtoBase({ numeroActivoRecibido: 'X' }), 1, RolNombre.TECNICO)).rejects.toThrow(NotFoundException);
  });

  it('asignación ya devuelta -> 400', async () => {
    const prisma = new FakePrisma();
    prisma.seedActivo({ id: 1, numeroActivo: 'DIA-001' });
    prisma.seedAsignacion({ id: 10, idActivo: 1, fechaDevolucion: new Date() });
    const { service } = crearService(prisma, []);
    await expect(service.devolver(10, dtoBase({ numeroActivoRecibido: 'DIA-001' }), 1, RolNombre.TECNICO)).rejects.toThrow(BadRequestException);
  });

  // 10. Sin placa + misma diadema confirmada + funcional -> replaqueteo inmediato (misma fila)
  it('caso 10: sin placa, confirmada, funcional -> exige nuevaPlaca y replaquetea la MISMA fila a DISPONIBLE', async () => {
    const prisma = new FakePrisma();
    prisma.seedActivo({ id: 1, numeroActivo: 'DIA-001' });
    prisma.seedAsignacion({ id: 10, idActivo: 1 });
    const solicitudes: any[] = [];
    const { service } = crearService(prisma, solicitudes);

    // Sin nuevaPlaca: debe rechazar (regla de negocio, además del DTO).
    await expect(
      service.devolver(10, dtoBase({ sinPlaca: true, mismaUnidadConfirmada: true }), 1, RolNombre.TECNICO),
    ).rejects.toThrow(BadRequestException);

    const resultado = await service.devolver(
      10,
      dtoBase({ sinPlaca: true, mismaUnidadConfirmada: true, nuevaPlaca: 'DIA-100' }),
      1, RolNombre.TECNICO,
    );

    expect(resultado.clasificacion).toBe('DEVOLUCION_OK');
    expect(solicitudes).toHaveLength(0);
    const activo = prisma.activos.get(1); // misma fila (mismo id), no una nueva
    expect(activo.numeroActivo).toBe('DIA-100');
    expect(prisma.estadoDe(1)).toBe('DISPONIBLE');
  });

  // 11. Sin placa + misma diadema confirmada + dañada
  it('caso 11: sin placa, confirmada, dañada -> DANO_FISICO, EN_REVISION, BAJA + DESCUENTO (sin replaqueteo)', async () => {
    const prisma = new FakePrisma();
    prisma.seedActivo({ id: 1, numeroActivo: 'DIA-001' });
    prisma.seedAsignacion({ id: 10, idActivo: 1 });
    const solicitudes: any[] = [];
    const { service } = crearService(prisma, solicitudes);

    const resultado = await service.devolver(
      10,
      dtoBase({ sinPlaca: true, mismaUnidadConfirmada: true, funcional: false }),
      1, RolNombre.TECNICO,
    );

    expect(resultado.clasificacion).toBe('DANO_FISICO');
    expect(prisma.estadoDe(1)).toBe('EN_REVISION');
    expect(prisma.activos.get(1).numeroActivo).toBe('DIA-001'); // no se tocó la placa
    expect(solicitudes.map((s) => s.tipoSolicitud).sort()).toEqual(['BAJA', 'DESCUENTO']);
  });

  // 12/13. Sin placa + no identificable (funcional)
  it('caso 12: sin placa, no identificable, funcional -> SIN_PLACA_NO_IDENTIFICADA, EN_REVISION, BAJA + DESCUENTO, NO Disponible', async () => {
    const prisma = new FakePrisma();
    prisma.seedActivo({ id: 1, numeroActivo: 'DIA-001' });
    prisma.seedAsignacion({ id: 10, idActivo: 1 });
    const solicitudes: any[] = [];
    const { service } = crearService(prisma, solicitudes);

    const resultado = await service.devolver(10, dtoBase({ sinPlaca: true }), 1, RolNombre.TECNICO);

    expect(resultado.clasificacion).toBe('SIN_PLACA_NO_IDENTIFICADA');
    expect(prisma.estadoDe(1)).toBe('EN_REVISION');
    expect(solicitudes.map((s) => s.tipoSolicitud).sort()).toEqual(['BAJA', 'DESCUENTO']);
  });

  // 14. Sin placa + no identificable + dañada
  it('caso 14: sin placa, no identificable, dañada -> misma clasificación SIN_PLACA_NO_IDENTIFICADA', async () => {
    const prisma = new FakePrisma();
    prisma.seedActivo({ id: 1, numeroActivo: 'DIA-001' });
    prisma.seedAsignacion({ id: 10, idActivo: 1 });
    const solicitudes: any[] = [];
    const { service } = crearService(prisma, solicitudes);

    const resultado = await service.devolver(10, dtoBase({ sinPlaca: true, funcional: false }), 1, RolNombre.TECNICO);

    expect(resultado.clasificacion).toBe('SIN_PLACA_NO_IDENTIFICADA');
    expect(prisma.estadoDe(1)).toBe('EN_REVISION');
  });

  // 18. Auditoría completa: historial con los datos mínimos exigidos.
  it('registra en HistorialActivo la identidad completa de la devolución irregular', async () => {
    const prisma = new FakePrisma();
    prisma.seedActivo({ id: 1, numeroActivo: 'DIA-001' });
    prisma.seedActivo({ id: 2, numeroActivo: 'DIA-025' });
    prisma.seedAsignacion({ id: 10, idActivo: 1 });
    const solicitudes: any[] = [];
    const { service } = crearService(prisma, solicitudes);

    await service.devolver(10, dtoBase({ numeroActivoRecibido: 'DIA-025', observacionesDevolucion: 'trajo otra' }), 7, RolNombre.TECNICO);

    const entradaDevolucion = prisma.historial.find((h) => h.accion === 'DEVOLUCION');
    expect(entradaDevolucion.idUsuario).toBe(7);
    expect(entradaDevolucion.detalles.clasificacion).toBe('DIADEMA_DIFERENTE');
    expect(entradaDevolucion.detalles.numeroActivoRecibido).toBe('DIA-025');
    expect(entradaDevolucion.detalles.idsSolicitudesGeneradas.length).toBe(3);

    const entradaRecibida = prisma.historial.find((h) => h.accion === 'RECIBIDA_EN_DEVOLUCION_AJENA');
    expect(entradaRecibida.idActivo).toBe(2);
  });
});
