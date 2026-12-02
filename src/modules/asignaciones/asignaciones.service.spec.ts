import { BadRequestException, ForbiddenException, NotFoundException, ValidationPipe } from '@nestjs/common';
import { RolNombre } from '../../common/enums/rol.enum';
import { AsignacionesService } from './asignaciones.service';
import { DevolucionDto } from './dto/devolucion.dto';

/**
 * Fake Prisma en memoria: implementa solo el subconjunto que usan AsignacionesService.devolver(),
 * registrarNuevaPlaca() y obtenerInformeDevolucion() (y sus privados). Se comparte la misma
 * instancia como PrismaService y como "tx" ($transaction ejecuta el callback directo, sin
 * transacción real) — suficiente para probar la máquina de estados de la devolución sin una base de
 * datos.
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
      return activo;
    },
  };

  asignacion = {
    // Devuelve COPIAS del activo (como Prisma: un snapshot de la lectura), de modo que el servicio
    // no vea cambios hechos después sobre el mismo objeto.
    findUnique: async ({ where, include }: any) => {
      const asignacion = this.asignaciones.get(where.id);
      if (!asignacion) return null;
      const salida: any = { ...asignacion };
      if (include?.activo) {
        const activo = this.activos.get(asignacion.idActivo);
        salida.activo = { ...activo, estado: { nombreEstado: this.nombreEstado(activo.idEstado) } };
      }
      if (include?.activoRecibido) salida.activoRecibido = this.activos.get(asignacion.idActivoRecibido) ?? null;
      if (include?.usuarioPlaca) {
        salida.usuarioPlaca = asignacion.idUsuarioPlaca ? { id: asignacion.idUsuarioPlaca, nombre: 'Admin Activos' } : null;
      }
      if (include?.actas) {
        salida.actas = this.actas
          .filter((a) => a.idAsignacion === asignacion.id)
          .map((a) => ({ ...a, usuario: { id: a.generadoPorUsuario, nombre: `Usuario ${a.generadoPorUsuario}` } }));
      }
      return salida;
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
    updateMany: async ({ where, data }: any) => {
      const asignacion = this.asignaciones.get(where.id);
      if (!asignacion) return { count: 0 };
      if (where.placaNueva === null && asignacion.placaNueva) return { count: 0 };
      Object.assign(asignacion, data);
      return { count: 1 };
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

  private nombreEstado(idEstado: number): string {
    return [...this.estadosPorNombre.values()].find((e) => e.id === idEstado)!.nombreEstado;
  }

  estadoDe(idActivo: number): string {
    return this.nombreEstado(this.activos.get(idActivo).idEstado);
  }
}

function crearService(prisma: FakePrisma, solicitudesCreadas: any[]) {
  const identificacionesMock = { abrirTx: jest.fn(async (_tx?: any, _params?: any) => ({ id: 700 })) };
  const casosUnidadAjenaMock = { abrirTx: jest.fn(async (_tx?: any, _params?: any) => ({ id: 500 })) };
  const solicitudesServiceMock = {
    registrarReplaqueteoAprobadoTx: jest.fn(async () => ({ id: 900 })),
    crearReplaqueteoPendienteTx: jest.fn(async (_tx: any, data: any) => ({ id: 901, tipoSolicitud: 'REPLAQUETEO', idActivo: data.idActivo })),
    buscarReplaqueteoPendienteDeAsignacion: jest.fn(async () => null as any),
    aprobar: jest.fn(async () => ({})),
    crearParaTx: jest.fn(async (_tx: any, data: any, _rol?: any, _opciones?: any) => {
      const solicitud = { id: solicitudesCreadas.length + 1, estadoSolicitud: 'PENDIENTE', ...data };
      solicitudesCreadas.push(solicitud);
      return solicitud;
    }),
  };

  // Consecutivo falso: emite MOV-2026-000001, 000002, ... en el orden en que se piden. No
  // reproduce el advisory lock (eso lo cubre ConsecutivoOperacionService contra Postgres
  // real), solo hace verificable que cada operación emite UN código y lo propaga.
  let secuencia = 0;
  const codigosEmitidos: string[] = [];
  const consecutivoOperacionMock = {
    generarParaTx: jest.fn(async () => {
      secuencia += 1;
      const codigo = `MOV-2026-${String(secuencia).padStart(6, '0')}`;
      codigosEmitidos.push(codigo);
      return codigo;
    }),
  };

  const service = new AsignacionesService(
    prisma as any,
    {} as any, // EmpleadosService: no lo usa devolver()
    {} as any, // ActasGeneradorService: no lo usa devolver()
    solicitudesServiceMock as any,
    consecutivoOperacionMock as any,
    casosUnidadAjenaMock as any,
    identificacionesMock as any,
    {} as any, // ReservasActivoService: no lo usa devolver()
  );

  return { service, solicitudesServiceMock, consecutivoOperacionMock, casosUnidadAjenaMock, identificacionesMock, codigosEmitidos };
}

// --- Respuestas válidas del cuestionario, una por rama ---

/** Funcional, sin daño físico, placa visible. */
function okConPlaca(numeroPlaca: string, extra: Partial<DevolucionDto> = {}): DevolucionDto {
  return { funcional: true, danioFisico: false, placaVisible: true, numeroPlaca, ...extra };
}

/** No funcional (falla de conexión), placa visible. */
function noFuncionalConPlaca(numeroPlaca: string, extra: Partial<DevolucionDto> = {}): DevolucionDto {
  return { funcional: false, fallasPrincipales: ['SIN_CONEXION' as any], placaVisible: true, numeroPlaca, ...extra };
}

/** Funcional, sin daño, sin placa visible. */
function sinPlaca(extra: Partial<DevolucionDto> = {}): DevolucionDto {
  return { funcional: true, danioFisico: false, placaVisible: false, ...extra };
}

const CONFIRMADA_POR_SERIAL = { identidadConfirmada: true, metodoConfirmacion: 'SERIAL' as any, serialRecibido: 'SN-001' };
const NO_CONFIRMADA = { identidadConfirmada: false, descripcionUnidadRecibida: 'Diadema negra, sin placa ni serial visible' };

function armar(opciones: { activos?: Array<Partial<any> & { id: number; numeroActivo: string }> } = {}) {
  const prisma = new FakePrisma();
  for (const a of opciones.activos ?? [{ id: 1, numeroActivo: 'DIA-001' }]) prisma.seedActivo(a);
  prisma.seedAsignacion({ id: 10, idActivo: 1 });
  const solicitudes: any[] = [];
  const ctx = crearService(prisma, solicitudes);
  return { prisma, solicitudes, ...ctx };
}

describe('AsignacionesService.devolver — flujo de preguntas de inspección', () => {
  // ---------------------------------------------------------------- escenario 1
  it('1. funcional + sin daño + placa visible + coincide -> DEVOLUCION_OK, DISPONIBLE, sin Solicitudes', async () => {
    const { prisma, solicitudes, service } = armar();

    const r = await service.devolver(10, okConPlaca('DIA-001'), 1, RolNombre.TECNICO);

    expect(r.resultado).toBe('DEVOLUCION_OK');
    expect(r.estadoFinal).toBe('DISPONIBLE');
    expect(r.accionesPendientes).toEqual([]);
    expect(prisma.estadoDe(1)).toBe('DISPONIBLE');
    expect(solicitudes).toHaveLength(0);
    expect(prisma.asignaciones.get(10).fechaDevolucion).toBeInstanceOf(Date);
    expect(prisma.asignaciones.get(10).estadoDevolucion).toBe('SIN_NOVEDAD');
  });

  // ---------------------------------------------------------------- escenario 2
  describe('2. funcional + daño físico', () => {
    it('daño que NO afecta el funcionamiento -> sigue siendo DEVOLUCION_OK, con el daño registrado', async () => {
      const { prisma, solicitudes, service } = armar();

      const r = await service.devolver(
        10,
        okConPlaca('DIA-001', { danioFisico: true, tiposDanio: ['CABLE_DETERIORADO' as any], afectaFuncionamiento: false }),
        1,
        RolNombre.TECNICO,
      );

      expect(r.resultado).toBe('DEVOLUCION_OK');
      expect(prisma.estadoDe(1)).toBe('DISPONIBLE');
      expect(solicitudes).toHaveLength(0);
      expect(r.respuestas.tiposDanio).toEqual(['CABLE_DETERIORADO']);
      expect(prisma.asignaciones.get(10).tipoAfectacion).toBe('CABLE_DETERIORADO');
    });

    it('daño que SÍ afecta el funcionamiento -> se trata como no funcional: DANO_FISICO, EN_REVISION, BAJA + DESCUENTO', async () => {
      const { prisma, solicitudes, service } = armar();

      const r = await service.devolver(
        10,
        okConPlaca('DIA-001', { danioFisico: true, tiposDanio: ['CARCASA_ROTA' as any, 'CONECTOR_DANADO' as any], afectaFuncionamiento: true }),
        1,
        RolNombre.TECNICO,
      );

      expect(r.resultado).toBe('DANO_FISICO');
      expect(r.estadoFinal).toBe('EN_REVISION');
      expect(prisma.estadoDe(1)).toBe('EN_REVISION');
      expect(solicitudes.map((s) => s.tipoSolicitud).sort()).toEqual(['BAJA', 'DESCUENTO']);
      // La unidad "funcional" declarada deja de serlo para las reglas: lo que cuenta es lo efectivo.
      expect(prisma.asignaciones.get(10).diademaFuncional).toBe(false);
      expect(r.respuestas.fallasPrincipales).toEqual(['DANO_FISICO']);
    });
  });

  // ---------------------------------------------------------------- escenario 3
  it('3. falla funcional sin daño físico genera solo BAJA', async () => {
    const { prisma, solicitudes, service } = armar();

    const r = await service.devolver(10, noFuncionalConPlaca('DIA-001'), 1, RolNombre.TECNICO);

    expect(r.resultado).toBe('DANO_FISICO');
    expect(prisma.estadoDe(1)).toBe('EN_REVISION');
    expect(solicitudes.map((s) => s.tipoSolicitud).sort()).toEqual(['BAJA']);
    expect(solicitudes.every((s) => s.idActivo === 1 && s.idAsignacionOrigen === 10)).toBe(true);
    expect(prisma.asignaciones.get(10).estadoDevolucion).toBe('CON_NOVEDAD');
  });

  it('no funcional con "Daño físico" como falla exige y conserva el tipo de daño', async () => {
    const { service, solicitudes } = armar();
    await expect(
      service.devolver(10, noFuncionalConPlaca('DIA-001', { fallasPrincipales: ['DANO_FISICO' as any] }), 1, RolNombre.TECNICO),
    ).rejects.toThrow(BadRequestException);

    const r = await service.devolver(
      10,
      noFuncionalConPlaca('DIA-001', { fallasPrincipales: ['DANO_FISICO' as any], tiposDanio: ['DIADEMA_ROTA' as any] }),
      1,
      RolNombre.TECNICO,
    );
    expect(r.respuestas.danioFisico).toBe(true);
    expect(r.respuestas.tiposDanio).toEqual(['DIADEMA_ROTA']);
    expect(solicitudes.map((solicitud) => solicitud.tipoSolicitud)).toEqual(['BAJA', 'DESCUENTO']);
  });

  // ---------------------------------------------------------------- escenarios 4, 5, 6
  describe('sin placa visible', () => {
    it('4/6. sin placa y sin poder confirmar la identidad -> SIN_PLACA_NO_IDENTIFICADA, EN_REVISION, SIN baja ni descuento, con identificación pendiente', async () => {
      const { prisma, solicitudes, identificacionesMock, service } = armar();

      const r = await service.devolver(10, sinPlaca({ ...NO_CONFIRMADA, serialObservado: 'SN-777', observacionesDevolucion: 'No se alcanza a leer' }), 7, RolNombre.TECNICO);

      expect(r.resultado).toBe('SIN_PLACA_NO_IDENTIFICADA');
      expect(prisma.estadoDe(1)).toBe('EN_REVISION');
      expect(solicitudes).toHaveLength(0); // no hay evidencia de pérdida: solo de que no se sabe
      expect(r.solicitudesGeneradas).toEqual([]);
      expect(r.accionesPendientes).toEqual(['VALIDAR_IDENTIDAD']);
      expect(r.permisosRequeridos).toEqual({ VALIDAR_IDENTIDAD: ['TECNICO_II', 'ADMIN_ACTIVOS_TI'] });
      expect(prisma.asignaciones.get(10).diademaIdentificada).toBe(false);
      expect(identificacionesMock.abrirTx.mock.calls[0][1]).toMatchObject({
        idAsignacionOrigen: 10,
        activoEsperado: { id: 1, numeroActivo: 'DIA-001' },
        descripcion: 'Diadema negra, sin placa ni serial visible',
        serialObservado: 'SN-777',
        observacionTecnico: 'No se alcanza a leer',
        evidencia: 'NO_CONCLUYENTE',
        usuarioId: 7,
      });
    });

    describe('confirmar por SERIAL se contrasta con el inventario (no basta con declararlo)', () => {
      const porSerial = (serial: string) => sinPlaca({ identidadConfirmada: true, metodoConfirmacion: 'SERIAL' as any, serialRecibido: serial });

      it('el serial coincide con el de la unidad asignada -> identidad VERIFICADA (sin importar mayúsculas)', async () => {
        const { service, prisma } = armar({ activos: [{ id: 1, numeroActivo: 'DIA-001', serial: 'sn-001' }] });

        const r = await service.devolver(10, porSerial(' SN-001 '), 1, RolNombre.TECNICO);

        expect(r.resultado).toBe('SIN_PLACA_CONFIRMADA');
        expect(prisma.historial.find((h) => h.accion === 'DEVOLUCION').detalles.verificacionSerial).toBe('COINCIDE');
      });

      it('la unidad asignada no tiene serial cargado -> se acepta lo declarado, y queda anotado que NO era verificable', async () => {
        const { service, prisma } = armar();

        const r = await service.devolver(10, porSerial('SN-001'), 1, RolNombre.TECNICO);

        expect(r.resultado).toBe('SIN_PLACA_CONFIRMADA');
        expect(prisma.historial.find((h) => h.accion === 'DEVOLUCION').detalles.verificacionSerial).toBe('NO_VERIFICABLE');
      });

      it('el serial es el de OTRA unidad registrada -> DIADEMA_DIFERENTE (con su caso), exige la observación', async () => {
        const { service, casosUnidadAjenaMock } = armar({
          activos: [{ id: 1, numeroActivo: 'DIA-001', serial: 'SN-AAA' }, { id: 2, numeroActivo: 'DIA-025', serial: 'SN-BBB' }],
        });

        await expect(service.devolver(10, porSerial('SN-BBB'), 1, RolNombre.TECNICO)).rejects.toThrow(/observacionesDevolucion/);

        const r = await service.devolver(10, { ...porSerial('SN-BBB'), observacionesDevolucion: 'El serial es de otra diadema' }, 1, RolNombre.TECNICO);

        expect(r.resultado).toBe('DIADEMA_DIFERENTE');
        expect(r.activoRecibido).toMatchObject({ id: 2, numeroActivo: 'DIA-025' });
        expect(casosUnidadAjenaMock.abrirTx).toHaveBeenCalledTimes(1);
      });

      it('la asignada tiene OTRO serial y el leído no es de nadie -> NO se confirma: queda sin identificar, con evidencia en contra', async () => {
        const { service, prisma, identificacionesMock } = armar({ activos: [{ id: 1, numeroActivo: 'DIA-001', serial: 'SN-AAA' }] });

        const r = await service.devolver(10, porSerial('SN-ZZZ'), 1, RolNombre.TECNICO);

        expect(r.resultado).toBe('SIN_PLACA_NO_IDENTIFICADA');
        expect(prisma.estadoDe(1)).toBe('EN_REVISION');
        expect(identificacionesMock.abrirTx.mock.calls[0][1]).toMatchObject({ evidencia: 'SERIAL_NO_COINCIDE', serialObservado: 'SN-ZZZ' });
      });

      it('confirmar por inspección u otro método sigue siendo una declaración del técnico (sin comparar serial)', async () => {
        const { service } = armar({ activos: [{ id: 1, numeroActivo: 'DIA-001', serial: 'SN-AAA' }] });

        const r = await service.devolver(10, sinPlaca({ identidadConfirmada: true, metodoConfirmacion: 'INSPECCION' as any }), 1, RolNombre.TECNICO);

        expect(r.resultado).toBe('SIN_PLACA_CONFIRMADA');
      });
    });

    it('el cuestionario exige el serial al confirmar por SERIAL, y la descripción al no poder confirmar', async () => {
      const { service } = armar();
      const rechazo = (dto: DevolucionDto) => service.devolver(10, dto, 1, RolNombre.TECNICO).then(() => null, (e) => e.getResponse());

      expect((await rechazo(sinPlaca({ identidadConfirmada: true, metodoConfirmacion: 'SERIAL' as any })))?.faltantes).toEqual(['serialRecibido']);
      expect((await rechazo(sinPlaca({ identidadConfirmada: false })))?.faltantes).toEqual(['descripcionUnidadRecibida']);
      // Y rechaza lo que no aplica: describir una unidad que sí se confirmó.
      expect((await rechazo(sinPlaca({ ...CONFIRMADA_POR_SERIAL, descripcionUnidadRecibida: 'negra' })))?.noAplican).toEqual(['descripcionUnidadRecibida']);
    });

    it('4. sin placa, no identificable y además no funcional -> misma clasificación', async () => {
      const { prisma, service } = armar();

      const r = await service.devolver(
        10,
        { funcional: false, fallasPrincipales: ['NO_ENCIENDE_NO_DETECTADA' as any], placaVisible: false, ...NO_CONFIRMADA },
        1,
        RolNombre.TECNICO,
      );

      expect(r.resultado).toBe('SIN_PLACA_NO_IDENTIFICADA');
      expect(prisma.estadoDe(1)).toBe('EN_REVISION');
    });

    it('5. sin placa + identidad confirmada (técnico) -> SIN_PLACA_CONFIRMADA, EN_REVISION y replaquetado PENDIENTE; NUNCA Disponible', async () => {
      const { prisma, solicitudes, service } = armar();

      const r = await service.devolver(10, sinPlaca(CONFIRMADA_POR_SERIAL), 1, RolNombre.TECNICO);

      expect(r.resultado).toBe('SIN_PLACA_CONFIRMADA');
      expect(r.estadoFinal).toBe('EN_REVISION');
      expect(prisma.estadoDe(1)).not.toBe('DISPONIBLE');
      expect(r.accionesPendientes).toEqual(['REGISTRAR_NUEVA_PLACA']);
      expect(r.permisosRequeridos).toEqual({ REGISTRAR_NUEVA_PLACA: ['ADMIN_ACTIVOS_TI'] });
      expect(solicitudes).toHaveLength(0); // ni baja ni descuento
      expect(prisma.activos.get(1).numeroActivo).toBe('DIA-001'); // la placa no se tocó
      expect(prisma.historial.some((h) => h.accion === 'DEVOLUCION_PENDIENTE_REPLAQUETADO')).toBe(true);
    });

    it('5b. ...y abre una solicitud REPLAQUETEO atada a la devolución (sin nivel 1), que se informa en la respuesta', async () => {
      const { prisma, service, solicitudesServiceMock } = armar();

      const r = await service.devolver(10, sinPlaca(CONFIRMADA_POR_SERIAL), 7, RolNombre.TECNICO);

      expect(solicitudesServiceMock.crearReplaqueteoPendienteTx).toHaveBeenCalledTimes(1);
      expect(solicitudesServiceMock.crearReplaqueteoPendienteTx.mock.calls[0][1]).toMatchObject({
        idActivo: 1,
        idUsuario: 7,
        placaAnterior: 'DIA-001',
        idAsignacionOrigen: 10,
      });
      expect(r.solicitudesGeneradas).toEqual([{ id: 901, tipoSolicitud: 'REPLAQUETEO', idActivo: 1 }]);
      expect(prisma.historial.find((h) => h.accion === 'DEVOLUCION_PENDIENTE_REPLAQUETADO').detalles.idSolicitudReplaqueteo).toBe(901);
    });

    it('5c. con ADMIN_ACTIVOS_TI y nuevaPlaca NO se abre la solicitud pendiente (se registra ya aprobada)', async () => {
      const { service, solicitudesServiceMock } = armar();

      await service.devolver(10, sinPlaca({ ...CONFIRMADA_POR_SERIAL, nuevaPlaca: 'DIA-100' }), 5, RolNombre.ADMIN_ACTIVOS_TI);

      expect(solicitudesServiceMock.crearReplaqueteoPendienteTx).not.toHaveBeenCalled();
      expect(solicitudesServiceMock.registrarReplaqueteoAprobadoTx).toHaveBeenCalledTimes(1);
    });

    it('sin placa + identidad confirmada pero NO funcional -> solo baja, sin replaquetado pendiente', async () => {
      const { prisma, solicitudes, service } = armar();

      const r = await service.devolver(
        10,
        { funcional: false, fallasPrincipales: ['NO_REPRODUCE_AUDIO' as any], placaVisible: false, ...CONFIRMADA_POR_SERIAL },
        1,
        RolNombre.TECNICO,
      );

      expect(r.resultado).toBe('DANO_FISICO');
      expect(r.accionesPendientes).toEqual([]);
      expect(solicitudes.map((s) => s.tipoSolicitud).sort()).toEqual(['BAJA']);
      expect(prisma.activos.get(1).numeroActivo).toBe('DIA-001');
    });
  });

  // ---------------------------------------------------------------- escenario 7
  it('7. placa visible que NO coincide -> DIADEMA_DIFERENTE, ambas EN_REVISION, 2 solicitudes, no se sustituye la original', async () => {
    const { prisma, solicitudes, service } = armar({
      activos: [
        { id: 1, numeroActivo: 'DIA-001' }, // originalmente asignada
        { id: 2, numeroActivo: 'DIA-025' }, // entregada, distinta
      ],
    });

    const r = await service.devolver(10, noFuncionalConPlaca('DIA-025', {
      fallasPrincipales: ['DANO_FISICO' as any],
      tiposDanio: ['DIADEMA_ROTA' as any],
      observacionesDevolucion: 'Entregó una diadema distinta a la asignada',
    }), 1, RolNombre.TECNICO);

    expect(r.resultado).toBe('DIADEMA_DIFERENTE');
    expect(r.placaCoincide).toBe(false);
    expect(prisma.estadoDe(1)).toBe('EN_REVISION');
    expect(prisma.estadoDe(2)).toBe('EN_REVISION');
    // La asignación sigue apuntando a la ORIGINAL; la recibida queda aparte.
    expect(prisma.asignaciones.get(10).idActivo).toBe(1);
    expect(prisma.asignaciones.get(10).idActivoRecibido).toBe(2);
    const porTipo = Object.fromEntries(solicitudes.map((s) => [s.tipoSolicitud, s]));
    expect(porTipo.BAJA.idActivo).toBe(1);
    expect(porTipo.DESCUENTO).toBeUndefined();
    expect(porTipo.REVISION.idActivo).toBe(2);
    expect(r.observacionesGeneradas).toContain('NO corresponde al activo asignado (DIA-001)');
  });

  it('diadema diferente y además no funcional -> clasifica por la identidad, no por el daño', async () => {
    const { solicitudes, service } = armar({ activos: [{ id: 1, numeroActivo: 'DIA-001' }, { id: 2, numeroActivo: 'DIA-025' }] });

    const r = await service.devolver(10, noFuncionalConPlaca('DIA-025', { observacionesDevolucion: 'Entregó una diadema distinta a la asignada' }), 1, RolNombre.TECNICO);

    expect(r.resultado).toBe('DIADEMA_DIFERENTE');
    expect(solicitudes.map((solicitud) => solicitud.tipoSolicitud)).toEqual(['BAJA', 'REVISION']);
  });

  // ---------------------------------------------------------------- escenarios 8, 9, 10
  describe('placa nueva: solo ADMIN_ACTIVOS_TI', () => {
    const conNuevaPlaca = () => sinPlaca({ ...CONFIRMADA_POR_SERIAL, nuevaPlaca: 'DIA-100' });

    it('8. TECNICO (nivel 1) que envía nuevaPlaca -> 403 y no se escribe nada', async () => {
      const { prisma, solicitudes, service } = armar();

      await expect(service.devolver(10, conNuevaPlaca(), 1, RolNombre.TECNICO)).rejects.toThrow(ForbiddenException);

      expect(prisma.asignaciones.get(10).fechaDevolucion).toBeNull();
      expect(prisma.activos.get(1).numeroActivo).toBe('DIA-001');
      expect(prisma.estadoDe(1)).toBe('DISPONIBLE');
      expect(prisma.historial).toHaveLength(0);
      expect(solicitudes).toHaveLength(0);
    });

    it('9. TECNICO_II (nivel 2) que envía nuevaPlaca -> 403 y no se escribe nada', async () => {
      const { prisma, service } = armar();

      await expect(service.devolver(10, conNuevaPlaca(), 1, RolNombre.TECNICO_II)).rejects.toThrow(ForbiddenException);

      expect(prisma.asignaciones.get(10).fechaDevolucion).toBeNull();
      expect(prisma.activos.get(1).numeroActivo).toBe('DIA-001');
    });

    it('el 403 llega antes que el 400: a quien no puede registrar placas no se le explica qué falta', async () => {
      const { service } = armar();
      await expect(service.devolver(10, { funcional: true, nuevaPlaca: 'X' } as any, 1, RolNombre.TECNICO)).rejects.toThrow(ForbiddenException);
    });

    it('10. ADMIN_ACTIVOS_TI con nuevaPlaca -> replaquetea la MISMA fila, DISPONIBLE, y deja la auditoría de la placa', async () => {
      const { prisma, solicitudes, service } = armar();

      const r = await service.devolver(10, conNuevaPlaca(), 5, RolNombre.ADMIN_ACTIVOS_TI);

      expect(r.resultado).toBe('DEVOLUCION_OK');
      expect(r.estadoFinal).toBe('DISPONIBLE');
      expect(solicitudes).toHaveLength(0);
      const activo = prisma.activos.get(1); // misma fila (mismo id), no una nueva
      expect(activo.numeroActivo).toBe('DIA-100');
      expect(prisma.estadoDe(1)).toBe('DISPONIBLE');

      const asignacion = prisma.asignaciones.get(10);
      expect(asignacion).toMatchObject({ placaAnterior: 'DIA-001', placaNueva: 'DIA-100', idUsuarioPlaca: 5 });
      expect(asignacion.fechaCambioPlaca).toBeInstanceOf(Date);
      // Se auditó en el historial con el mismo código de operación.
      expect(prisma.historial.find((h) => h.accion === 'REPLAQUETEO')).toMatchObject({ idUsuario: 5, codigoOperacion: 'MOV-2026-000001' });
      expect(r.observacionesGeneradas).toContain('nueva placa DIA-100');
    });

    it('ADMIN_ACTIVOS_TI: la placa nueva no puede estar ya en uso por otro activo', async () => {
      const { prisma, service } = armar({ activos: [{ id: 1, numeroActivo: 'DIA-001' }, { id: 2, numeroActivo: 'DIA-100' }] });

      await expect(service.devolver(10, conNuevaPlaca(), 5, RolNombre.ADMIN_ACTIVOS_TI)).rejects.toThrow(BadRequestException);
      expect(prisma.activos.get(1).numeroActivo).toBe('DIA-001');
    });

    it('nuevaPlaca cuando no aplica (placa visible) -> 400 por información inconsistente, incluso siendo admin', async () => {
      const { service } = armar();
      await expect(
        service.devolver(10, okConPlaca('DIA-001', { nuevaPlaca: 'DIA-100' }), 5, RolNombre.ADMIN_ACTIVOS_TI),
      ).rejects.toThrow(BadRequestException);
    });

    describe('completar un replaquetado pendiente (registrarNuevaPlaca)', () => {
      async function devolucionPendiente() {
        const ctx = armar();
        await ctx.service.devolver(10, sinPlaca(CONFIRMADA_POR_SERIAL), 1, RolNombre.TECNICO);
        return ctx;
      }

      it('ADMIN_ACTIVOS_TI registra la placa: la unidad pasa a DISPONIBLE y queda quién y cuándo', async () => {
        const { prisma, service } = await devolucionPendiente();

        const informe = await service.registrarNuevaPlaca(10, ' DIA-200 ', 5, RolNombre.ADMIN_ACTIVOS_TI);

        expect(prisma.activos.get(1).numeroActivo).toBe('DIA-200');
        expect(prisma.estadoDe(1)).toBe('DISPONIBLE');
        expect(informe.estadoFinal).toBe('DISPONIBLE');
        expect(informe.accionesPendientes).toEqual([]);
        expect(informe.placa).toMatchObject({ esperada: 'DIA-001', anterior: 'DIA-001', nueva: 'DIA-200' });
        expect(informe.placa.cambiadaPor).toEqual({ id: 5, nombre: 'Admin Activos' });
        expect(informe.placa.fechaCambio).toBeInstanceOf(Date);
        expect(informe.observacionesGeneradas).toContain('nueva placa DIA-200');
      });

      it('si la devolución abrió su solicitud REPLAQUETEO, el atajo la APRUEBA (no deja una pendiente ni crea otra)', async () => {
        const { prisma, service, solicitudesServiceMock } = await devolucionPendiente();
        solicitudesServiceMock.buscarReplaqueteoPendienteDeAsignacion.mockResolvedValueOnce({ id: 77 });

        await service.registrarNuevaPlaca(10, ' DIA-200 ', 5, RolNombre.ADMIN_ACTIVOS_TI);

        expect(solicitudesServiceMock.aprobar).toHaveBeenCalledWith(77, 5, expect.objectContaining({ placa: 'DIA-200' }));
        expect(solicitudesServiceMock.registrarReplaqueteoAprobadoTx).not.toHaveBeenCalled();
        // La aprobación (SolicitudesService) es quien aplica la placa; aquí no se renombra por su cuenta.
        expect(prisma.activos.get(1).numeroActivo).toBe('DIA-001');
      });

      it.each([RolNombre.TECNICO, RolNombre.TECNICO_II, RolNombre.ADMIN_SISTEMA, RolNombre.INVITADO])(
        '%s no puede registrar la placa -> 403 y la unidad sigue EN_REVISION',
        async (rol) => {
          const { prisma, service } = await devolucionPendiente();

          await expect(service.registrarNuevaPlaca(10, 'DIA-200', 1, rol)).rejects.toThrow(ForbiddenException);

          expect(prisma.activos.get(1).numeroActivo).toBe('DIA-001');
          expect(prisma.estadoDe(1)).toBe('EN_REVISION');
        },
      );

      it('no se puede replaquetar dos veces la misma devolución', async () => {
        const { service } = await devolucionPendiente();
        await service.registrarNuevaPlaca(10, 'DIA-200', 5, RolNombre.ADMIN_ACTIVOS_TI);
        await expect(service.registrarNuevaPlaca(10, 'DIA-300', 5, RolNombre.ADMIN_ACTIVOS_TI)).rejects.toThrow(BadRequestException);
      });

      it('una devolución que no quedó pendiente de replaquetado se rechaza', async () => {
        const { service } = armar();
        await service.devolver(10, okConPlaca('DIA-001'), 1, RolNombre.TECNICO);
        await expect(service.registrarNuevaPlaca(10, 'DIA-200', 5, RolNombre.ADMIN_ACTIVOS_TI)).rejects.toThrow(BadRequestException);
      });

      it('una asignación todavía abierta, o inexistente, se rechaza', async () => {
        const { service } = armar();
        await expect(service.registrarNuevaPlaca(10, 'DIA-200', 5, RolNombre.ADMIN_ACTIVOS_TI)).rejects.toThrow(BadRequestException);
        await expect(service.registrarNuevaPlaca(999, 'DIA-200', 5, RolNombre.ADMIN_ACTIVOS_TI)).rejects.toThrow(NotFoundException);
      });
    });
  });

  // ---------------------------------------------------------------- escenario 11
  describe('11. devolución incompleta o inconsistente -> 400, sin escribir nada', () => {
    async function rechazada(dto: any, rol: RolNombre = RolNombre.TECNICO) {
      const { prisma, solicitudes, service } = armar();
      let error: any;
      try {
        await service.devolver(10, dto, 1, rol);
      } catch (e) {
        error = e;
      }
      expect(error).toBeInstanceOf(BadRequestException);
      expect(prisma.asignaciones.get(10).fechaDevolucion).toBeNull();
      expect(prisma.estadoDe(1)).toBe('DISPONIBLE');
      expect(prisma.historial).toHaveLength(0);
      expect(solicitudes).toHaveLength(0);
      return error.getResponse();
    }

    it('faltan las preguntas obligatorias de cada rama', async () => {
      const r = await rechazada({ funcional: true, placaVisible: true });
      expect(r.faltantes).toEqual(['danioFisico', 'numeroPlaca']);
    });

    it('funcional con daño físico: exige tipo de daño y si afecta el funcionamiento', async () => {
      const r = await rechazada(okConPlaca('DIA-001', { danioFisico: true }));
      expect(r.faltantes).toEqual(['tiposDanio', 'afectaFuncionamiento']);
    });

    it('tipo de daño "Otro" exige describirlo', async () => {
      const r = await rechazada(okConPlaca('DIA-001', { danioFisico: true, tiposDanio: ['OTRO' as any], afectaFuncionamiento: false }));
      expect(r.faltantes).toEqual(['observacionDanio']);
    });

    it('no funcional: exige la falla principal; "Otra falla" exige describirla', async () => {
      expect((await rechazada({ funcional: false, placaVisible: true, numeroPlaca: 'DIA-001' })).faltantes).toEqual(['fallasPrincipales']);
      expect(
        (await rechazada(noFuncionalConPlaca('DIA-001', { fallasPrincipales: ['OTRA_FALLA' as any] }))).faltantes,
      ).toEqual(['descripcionFalla']);
    });

    it('sin placa visible: exige confirmar la identidad y, si se confirma, el método', async () => {
      expect((await rechazada({ funcional: true, danioFisico: false, placaVisible: false })).faltantes).toEqual(['identidadConfirmada']);
      expect((await rechazada(sinPlaca({ identidadConfirmada: true }))).faltantes).toEqual(['metodoConfirmacion']);
    });

    it('"Otro método autorizado" exige describir el método', async () => {
      const r = await rechazada(sinPlaca({ identidadConfirmada: true, metodoConfirmacion: 'OTRO_METODO' as any }));
      expect(r.faltantes).toEqual(['observacionMetodo']);
    });

    it('una respuesta en blanco cuenta como no respondida', async () => {
      const r = await rechazada(okConPlaca('   '));
      expect(r.faltantes).toEqual(['numeroPlaca']);
    });

    it('responder una pregunta que no aplica es información inconsistente', async () => {
      const r = await rechazada({ funcional: false, danioFisico: true, fallasPrincipales: ['SIN_CONEXION'], placaVisible: true, numeroPlaca: 'DIA-001' });
      expect(r.noAplican).toEqual(['danioFisico']);

      const r2 = await rechazada(okConPlaca('DIA-001', { identidadConfirmada: true }));
      expect(r2.noAplican).toEqual(['identidadConfirmada']);
    });
  });

  // ---------------------------------------------------------------- escenario 12
  describe('12. observaciones generadas desde las respuestas', () => {
    it('describe el estado, el daño, la placa y el resultado sin que el técnico escriba nada', async () => {
      const { service } = armar();

      const r = await service.devolver(
        10,
        okConPlaca('DIA-001', { danioFisico: true, tiposDanio: ['CABLE_DETERIORADO' as any], afectaFuncionamiento: false }),
        1,
        RolNombre.TECNICO,
      );

      expect(r.observacionesGeneradas).toBe(
        'La unidad fue recibida funcional. ' +
          'Presenta daño físico (Cable deteriorado), sin afectación funcional. ' +
          'La placa de identificación es visible (DIA-001) y coincide con el activo registrado. ' +
          'Resultado: Devolución sin novedad. Estado final de la unidad: Disponible.',
      );
    });

    it('incluye el método de confirmación y lo pendiente cuando falta replaquetar', async () => {
      const { service } = armar();

      const r = await service.devolver(10, sinPlaca(CONFIRMADA_POR_SERIAL), 1, RolNombre.TECNICO);

      expect(r.observacionesGeneradas).toContain('La placa de identificación no es visible.');
      expect(r.observacionesGeneradas).toContain('se confirmó por otro medio (Serial)');
      expect(r.observacionesGeneradas).toContain('Pendiente: registrar la nueva placa (replaquetado).');
    });

    it('describe las fallas de una unidad no funcional y el defecto de fábrica', async () => {
      const { service } = armar();

      const r = await service.devolver(
        10,
        noFuncionalConPlaca('DIA-001', { fallasPrincipales: ['AUDIO_INTERMITENTE' as any, 'OTRA_FALLA' as any], descripcionFalla: 'zumbido', defectoFabricante: true }),
        1,
        RolNombre.TECNICO,
      );

      expect(r.observacionesGeneradas).toContain('La unidad fue recibida no funcional.');
      expect(r.observacionesGeneradas).toContain('Falla principal: Audio intermitente, Otra falla: zumbido.');
      expect(r.observacionesGeneradas).toContain('Se reporta como defecto de fábrica.');
    });

    it('lo que escribe el técnico se anexa al final y NUNCA cambia el resultado', async () => {
      const { prisma, service } = armar();

      const r = await service.devolver(
        10,
        okConPlaca('DIA-001', { observacionesDevolucion: 'la entregó dañadísima, descuento ya!' }),
        1,
        RolNombre.TECNICO,
      );

      expect(r.resultado).toBe('DEVOLUCION_OK');
      expect(prisma.estadoDe(1)).toBe('DISPONIBLE');
      expect(r.observacionesGeneradas.endsWith('Observación del técnico: la entregó dañadísima, descuento ya!')).toBe(true);
    });

    it('el motivo de las Solicitudes sale de las respuestas, no de texto libre', async () => {
      const { solicitudes, service } = armar();

      await service.devolver(10, noFuncionalConPlaca('DIA-001'), 1, RolNombre.TECNICO);

      const baja = solicitudes.find((s) => s.tipoSolicitud === 'BAJA');
      expect(baja.motivo).toContain('Falla principal: No tiene conexión.');
      expect(baja.motivo).toContain('Se genera baja de la unidad originalmente asignada (DIA-001).');
    });
  });

  // ---------------------------------------------------------------- escenario 13
  describe('13. el historial conserva las respuestas, no solo el resultado', () => {
    it('persiste las respuestas y la decisión en la asignación y en el historial', async () => {
      const { prisma, service } = armar();

      await service.devolver(10, noFuncionalConPlaca('DIA-001', { defectoFabricante: false }), 7, RolNombre.TECNICO);

      const checklist = prisma.asignaciones.get(10).checklistDevolucion;
      expect(checklist.version).toBe(2);
      expect(checklist.respuestas).toMatchObject({
        funcional: false,
        fallasPrincipales: ['SIN_CONEXION'],
        placaVisible: true,
        numeroPlaca: 'DIA-001',
        defectoFabricante: false,
        funcionalEfectivo: false,
      });
      expect(checklist.respuestas).not.toHaveProperty('nuevaPlaca');
      expect(checklist.decision).toMatchObject({ resultado: 'DANO_FISICO', estadoFinal: 'EN_REVISION', accionesPendientes: [] });

      const entrada = prisma.historial.find((h) => h.accion === 'DEVOLUCION');
      expect(entrada).toMatchObject({ idUsuario: 7, tipoMovimiento: 'DEVOLUCION' });
      expect(entrada.detalles.clasificacion).toBe('DANO_FISICO');
      expect(entrada.detalles.estadoFinal).toBe('EN_REVISION');
      expect(entrada.detalles.respuestas.fallasPrincipales).toEqual(['SIN_CONEXION']);
    });

    it('permite auditar "¿por qué quedó así?" con el informe consolidado', async () => {
      const { service } = armar();
      await service.devolver(10, noFuncionalConPlaca('DIA-001'), 7, RolNombre.TECNICO);

      const informe = await service.obtenerInformeDevolucion(10);

      expect(informe).toMatchObject({
        origen: 'CUESTIONARIO',
        tipoMovimiento: 'DEVOLUCION',
        resultado: 'DANO_FISICO',
        estadoFinal: 'EN_REVISION',
        estadoUnidad: 'NO_FUNCIONAL',
        codigoOperacion: 'MOV-2026-000001',
        realizadaPor: { id: 7, nombre: 'Usuario 7' },
        acta: { id: 1 },
        activo: { id: 1, placaEsperada: 'DIA-001' },
      });
      expect(informe.respuestas.fallasPrincipales).toEqual(['SIN_CONEXION']);
      expect(informe.inspeccion.map((l) => l.etiqueta)).toEqual(
        expect.arrayContaining(['Tipo de movimiento', 'Estado de la unidad', 'Daño físico', 'Estado de la placa', 'Resultado de la devolución']),
      );
    });

    it('una devolución anterior al cuestionario se reconstruye marcada como LEGADO (sin inventar respuestas)', async () => {
      const prisma = new FakePrisma();
      prisma.seedActivo({ id: 1, numeroActivo: 'DIA-001' });
      prisma.seedAsignacion({
        id: 10,
        idActivo: 1,
        fechaDevolucion: new Date('2026-01-10'),
        clasificacionObservacion: 'DANO_FISICO',
        observacionesDevolucion: 'pantalla rota, texto libre de la época',
        diademaFuncional: false,
        placaCoincide: true,
        checklistDevolucion: { funcional: false, afectacionFisica: true, placaExiste: true },
        tipoAfectacion: 'DIADEMA_ROTA',
      });
      const { service } = crearService(prisma, []);

      const informe = await service.obtenerInformeDevolucion(10);

      expect(informe.origen).toBe('LEGADO');
      expect(informe.resultado).toBe('DANO_FISICO');
      expect(informe.estadoFinal).toBe('EN_REVISION');
      expect(informe.observacionesGeneradas).toBe('pantalla rota, texto libre de la época');
      expect(informe.respuestas.tiposDanio).toEqual(['DIADEMA_ROTA']);
    });

    it('el informe de una asignación sin devolver, o inexistente, se rechaza', async () => {
      const { service } = armar();
      await expect(service.obtenerInformeDevolucion(10)).rejects.toThrow(BadRequestException);
      await expect(service.obtenerInformeDevolucion(999)).rejects.toThrow(NotFoundException);
    });
  });

  // ---------------------------------------------------------------- escenario 16
  describe('16. el frontend no puede forzar un resultado', () => {
    // Mismas opciones que el ValidationPipe global de main.ts.
    const pipe = new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: false },
    });
    const validar = (body: any) => pipe.transform(body, { type: 'body', metatype: DevolucionDto });

    it.each([
      ['clasificacion', 'DEVOLUCION_OK'],
      ['resultado', 'DEVOLUCION_OK'],
      ['estadoFinal', 'DISPONIBLE'],
      ['accionesPendientes', []],
    ])('rechaza con 400 un cuerpo que trae "%s"', async (campo, valor) => {
      await expect(validar({ ...okConPlaca('DIA-001'), [campo]: valor })).rejects.toThrow(BadRequestException);
    });

    it.each(['checklist', 'sinPlaca', 'numeroActivoRecibido', 'mismaUnidadConfirmada'])(
      'rechaza el contrato anterior: ya no existe el campo "%s"',
      async (campo) => {
        await expect(validar({ ...okConPlaca('DIA-001'), [campo]: true })).rejects.toThrow(BadRequestException);
      },
    );

    it('rechaza valores que no son del enum y booleanos ambiguos (StrictBoolean)', async () => {
      await expect(validar(okConPlaca('DIA-001', { danioFisico: true, tiposDanio: ['BAJA' as any], afectaFuncionamiento: false }))).rejects.toThrow(BadRequestException);
      await expect(validar({ ...okConPlaca('DIA-001'), funcional: 'quizas' })).rejects.toThrow(BadRequestException);
    });

    it('acepta un cuestionario bien formado', async () => {
      await expect(validar(okConPlaca('DIA-001'))).resolves.toMatchObject({ funcional: true, placaVisible: true });
    });
  });

  // ---------------------------------------------------------------- reglas que ya existían
  it('la unidad recibida con una asignación abierta ajena NO bloquea la devolución: se registra y el titular se conserva', async () => {
    const { prisma, service } = armar({ activos: [{ id: 1, numeroActivo: 'DIA-001' }, { id: 2, numeroActivo: 'DIA-025', idEstado: 2 }] });
    prisma.seedAsignacion({ id: 11, idActivo: 2, idEmpleado: 999 }); // asignación abierta ajena

    const r = await service.devolver(10, okConPlaca('DIA-025', { observacionesDevolucion: 'Entregó la diadema de otro compañero' }), 1, RolNombre.TECNICO);

    expect(r.resultado).toBe('DIADEMA_DIFERENTE');
    // La devolución del empleado queda registrada y la original en revisión...
    expect(prisma.asignaciones.get(10).fechaDevolucion).not.toBeNull();
    expect(prisma.estadoDe(1)).toBe('EN_REVISION');
    // ...y la unidad ajena conserva su titular, su asignación y su estado.
    expect(prisma.asignaciones.get(11).fechaDevolucion).toBeNull();
    expect(prisma.activos.get(2).idEstado).toBe(2);
    const entrada = prisma.historial.find((h) => h.accion === 'RECIBIDA_EN_DEVOLUCION_AJENA');
    expect(entrada).toMatchObject({ idActivo: 2, detalles: { sigueAsignada: true, idEmpleadoTitular: 999, idAsignacionTitular: 11 } });
  });

  it('entregar una unidad ajena exige la observación del técnico (mínimo 10 caracteres)', async () => {
    const { prisma, service } = armar({ activos: [{ id: 1, numeroActivo: 'DIA-001' }, { id: 2, numeroActivo: 'DIA-025' }] });

    await expect(service.devolver(10, okConPlaca('DIA-025'), 1, RolNombre.TECNICO)).rejects.toThrow(/observacionesDevolucion/);
    await expect(service.devolver(10, okConPlaca('DIA-025', { observacionesDevolucion: 'corta' }), 1, RolNombre.TECNICO)).rejects.toThrow(BadRequestException);
    expect(prisma.asignaciones.get(10).fechaDevolucion).toBeNull();
  });

  it('la placa de otra categoría se rechaza (error de captura), no genera baja ni descuento', async () => {
    const { prisma, solicitudes, service } = armar({ activos: [{ id: 1, numeroActivo: 'DIA-001' }, { id: 2, numeroActivo: 'MON-001', idCategoriaActivo: 2 }] });

    await expect(
      service.devolver(10, okConPlaca('MON-001', { observacionesDevolucion: 'Entregó otra cosa distinta' }), 1, RolNombre.TECNICO),
    ).rejects.toThrow(/otra categoría/);
    expect(solicitudes).toHaveLength(0);
    expect(prisma.estadoDe(1)).toBe('DISPONIBLE');
  });

  it('entregar una unidad ajena abre el caso de revisión con su observación y espera su resolución para la baja', async () => {
    const { prisma, service, casosUnidadAjenaMock, solicitudesServiceMock } = armar({
      activos: [{ id: 1, numeroActivo: 'DIA-001' }, { id: 2, numeroActivo: 'DIA-025', idEstado: 2 }],
    });
    prisma.seedAsignacion({ id: 11, idActivo: 2, idEmpleado: 999 });

    await service.devolver(10, okConPlaca('DIA-025', { observacionesDevolucion: 'Entregó la diadema de otro compañero' }), 7, RolNombre.TECNICO);

    expect(casosUnidadAjenaMock.abrirTx).toHaveBeenCalledTimes(1);
    expect(casosUnidadAjenaMock.abrirTx.mock.calls[0][1]).toMatchObject({
      idAsignacionOrigen: 10,
      activoAsignado: { id: 1, numeroActivo: 'DIA-001' },
      activoRecibido: { id: 2, numeroActivo: 'DIA-025' },
      usuarioId: 7,
      observacion: 'Entregó la diadema de otro compañero',
      codigoOperacion: 'MOV-2026-000001',
    });
    // La baja de la unidad asignada queda pendiente del caso.
    const opciones = solicitudesServiceMock.crearParaTx.mock.calls.map((c) => c[3]);
    expect(opciones).toEqual([{ esperarCaso: true }, undefined]);
  });

  it('el caso se abre ANTES de pasar la unidad ajena a revisión: guarda su estado tal como llegó', async () => {
    const { prisma, service, casosUnidadAjenaMock } = armar({ activos: [{ id: 1, numeroActivo: 'DIA-001' }, { id: 2, numeroActivo: 'DIA-025', idEstado: 1 }] });
    let estadoAlAbrir: string | undefined;
    casosUnidadAjenaMock.abrirTx.mockImplementationOnce(async () => {
      estadoAlAbrir = prisma.estadoDe(2);
      return { id: 500 };
    });

    await service.devolver(10, okConPlaca('DIA-025', { observacionesDevolucion: 'Entregó otra diadema distinta' }), 1, RolNombre.TECNICO);

    expect(estadoAlAbrir).toBe('DISPONIBLE');
    expect(prisma.estadoDe(2)).toBe('EN_REVISION');
  });

  it('una devolución normal, sin placa ajena, NO abre caso', async () => {
    const { service, casosUnidadAjenaMock, solicitudesServiceMock } = armar();

    await service.devolver(10, noFuncionalConPlaca('DIA-001'), 1, RolNombre.TECNICO);

    expect(casosUnidadAjenaMock.abrirTx).not.toHaveBeenCalled();
    // La baja se genera sin esperar un caso de unidad ajena.
    expect(solicitudesServiceMock.crearParaTx.mock.calls.map((c) => c[3])).toEqual([{ esperarCaso: false }]);
  });

  it('la unidad recibida ya DADO_DE_BAJA no se modifica (irreversible) y no genera Solicitud propia', async () => {
    const { prisma, solicitudes, service } = armar({ activos: [{ id: 1, numeroActivo: 'DIA-001' }, { id: 2, numeroActivo: 'DIA-025', idEstado: 4 }] });

    const r = await service.devolver(10, okConPlaca('DIA-025', { observacionesDevolucion: 'Entregó una diadema distinta a la asignada' }), 1, RolNombre.TECNICO);

    expect(r.resultado).toBe('DIADEMA_DIFERENTE');
    expect(prisma.estadoDe(2)).toBe('DADO_DE_BAJA'); // sin cambios
    expect(solicitudes.map((s) => s.tipoSolicitud)).toEqual(['BAJA']); // sin REVISION
  });

  it('placa recibida inexistente en el sistema -> 400, no se procesa nada', async () => {
    const { prisma, service } = armar();
    await expect(service.devolver(10, okConPlaca('NO-EXISTE'), 1, RolNombre.TECNICO)).rejects.toThrow(BadRequestException);
    expect(prisma.estadoDe(1)).toBe('DISPONIBLE');
  });

  it('asignación inexistente -> 404', async () => {
    const { service } = armar();
    await expect(service.devolver(999, okConPlaca('X'), 1, RolNombre.TECNICO)).rejects.toThrow(NotFoundException);
  });

  it('asignación ya devuelta -> 400', async () => {
    const { prisma, service } = armar();
    prisma.asignaciones.get(10).fechaDevolucion = new Date();
    await expect(service.devolver(10, okConPlaca('DIA-001'), 1, RolNombre.TECNICO)).rejects.toThrow(BadRequestException);
  });

  it('registra en HistorialActivo la identidad completa de la devolución irregular', async () => {
    const { prisma, service } = armar({ activos: [{ id: 1, numeroActivo: 'DIA-001' }, { id: 2, numeroActivo: 'DIA-025' }] });

    await service.devolver(10, okConPlaca('DIA-025', { observacionesDevolucion: 'trajo otra' }), 7, RolNombre.TECNICO);

    const entradaDevolucion = prisma.historial.find((h) => h.accion === 'DEVOLUCION');
    expect(entradaDevolucion.idUsuario).toBe(7);
    expect(entradaDevolucion.detalles.clasificacion).toBe('DIADEMA_DIFERENTE');
    expect(entradaDevolucion.detalles.numeroActivoRecibido).toBe('DIA-025');
    expect(entradaDevolucion.detalles.idsSolicitudesGeneradas).toHaveLength(2);

    const entradaRecibida = prisma.historial.find((h) => h.accion === 'RECIBIDA_EN_DEVOLUCION_AJENA');
    expect(entradaRecibida.idActivo).toBe(2);
  });

  it('propaga el codigoOperacion a la asignación, al acta y al historial, y lo devuelve en la respuesta', async () => {
    const { prisma, service, codigosEmitidos } = armar();

    const r = await service.devolver(10, okConPlaca('DIA-001'), 1, RolNombre.TECNICO);

    expect(codigosEmitidos).toEqual(['MOV-2026-000001']);
    expect(r.codigoOperacion).toBe('MOV-2026-000001');
    expect(r.tipoMovimiento).toBe('DEVOLUCION');
    expect(prisma.asignaciones.get(10).codigoOperacion).toBe('MOV-2026-000001');
    expect(prisma.actas[0]).toMatchObject({ codigoOperacion: 'MOV-2026-000001', tipoMovimiento: 'DEVOLUCION' });
    expect(prisma.historial.find((h) => h.accion === 'DEVOLUCION')).toMatchObject({
      codigoOperacion: 'MOV-2026-000001',
      tipoMovimiento: 'DEVOLUCION',
    });
  });

  it('el cuestionario se publica desde el backend, sin duplicarlo en el frontend', () => {
    const { service } = armar();
    const { preguntas } = service.obtenerPreguntasDevolucion();
    expect(preguntas[0]).toMatchObject({ id: 'funcional', obligatoria: true });
    expect(preguntas.find((p) => p.id === 'nuevaPlaca')).toMatchObject({ soloRoles: ['ADMIN_ACTIVOS_TI'], obligatoria: false });
  });

  // ---------------------------------------------------------------- garantía
  describe('ruta de garantía', () => {
    const loteConGarantia = {
      fechaInicioGarantia: new Date('2026-01-01'),
      fechaFinGarantia: new Date('2027-01-01'),
    };

    const defectoDeFabrica = (numeroPlaca = 'DIA-001', extra: Partial<DevolucionDto> = {}) =>
      noFuncionalConPlaca(numeroPlaca, { defectoFabricante: true, ...extra });

    it('G1: defecto de fabricante con garantía vigente -> EN_GARANTIA, sin Solicitudes', async () => {
      const { prisma, solicitudes, service } = armar({
        activos: [{ id: 1, numeroActivo: 'DIA-001', fechaIngreso: new Date('2026-02-01'), loteCompra: loteConGarantia }],
      });

      const r = await service.devolver(10, defectoDeFabrica(), 1, RolNombre.TECNICO);

      expect(prisma.estadoDe(1)).toBe('EN_GARANTIA');
      expect(r.estadoFinal).toBe('EN_GARANTIA');
      // Sin BAJA ni DESCUENTO: no hay pérdida ni incumplimiento del empleado en un defecto de fábrica.
      expect(solicitudes).toHaveLength(0);
      expect(prisma.historial.some((h) => h.accion === 'DEVOLUCION_EN_GARANTIA')).toBe(true);
    });

    it('G2: mismo defecto pero garantía YA vencida -> EN_REVISION con BAJA', async () => {
      const { prisma, solicitudes, service } = armar({
        activos: [
          {
            id: 1,
            numeroActivo: 'DIA-001',
            fechaIngreso: new Date('2024-02-01'),
            loteCompra: { fechaInicioGarantia: new Date('2024-03-01'), fechaFinGarantia: new Date('2025-03-01') },
          },
        ],
      });

      const r = await service.devolver(10, defectoDeFabrica(), 1, RolNombre.TECNICO);

      expect(r.estadoFinal).toBe('EN_REVISION');
      expect(prisma.estadoDe(1)).toBe('EN_REVISION');
      expect(solicitudes.map((s) => s.tipoSolicitud).sort()).toEqual(['BAJA']);
      expect(prisma.historial.some((h) => h.accion === 'DEVOLUCION_EN_GARANTIA')).toBe(false);
    });

    it('G3: defecto declarado en un activo SIN lote de compra -> sin garantía (no hay fecha con la cual comparar)', async () => {
      const { solicitudes, service } = armar({
        activos: [{ id: 1, numeroActivo: 'DIA-001', fechaIngreso: new Date('2026-02-01'), loteCompra: null }],
      });

      const r = await service.devolver(10, defectoDeFabrica(), 1, RolNombre.TECNICO);

      expect(r.estadoFinal).toBe('EN_REVISION');
      expect(solicitudes.map((s) => s.tipoSolicitud).sort()).toEqual(['BAJA']);
    });

    it('G4: la garantía no aplica si la unidad es FUNCIONAL (no hay defecto que reclamar)', async () => {
      const { prisma, service } = armar({
        activos: [{ id: 1, numeroActivo: 'DIA-001', fechaIngreso: new Date('2026-02-01'), loteCompra: loteConGarantia }],
      });

      const r = await service.devolver(10, okConPlaca('DIA-001'), 1, RolNombre.TECNICO);

      expect(r.resultado).toBe('DEVOLUCION_OK');
      expect(prisma.estadoDe(1)).toBe('DISPONIBLE');
    });

    it('G4b: ni siquiera se puede declarar defecto de fábrica en una unidad funcional (la pregunta no aplica)', async () => {
      const { service } = armar();
      await expect(service.devolver(10, okConPlaca('DIA-001', { defectoFabricante: true }), 1, RolNombre.TECNICO)).rejects.toThrow(BadRequestException);
    });

    it('G5: la garantía NO cubre una diadema DIFERENTE (es anomalía de trazabilidad, no reclamo)', async () => {
      const { prisma, solicitudes, service } = armar({
        activos: [
          { id: 1, numeroActivo: 'DIA-001', fechaIngreso: new Date('2026-02-01'), loteCompra: loteConGarantia },
          { id: 2, numeroActivo: 'DIA-025', fechaIngreso: new Date('2026-02-01'), loteCompra: loteConGarantia },
        ],
      });

      const r = await service.devolver(10, defectoDeFabrica('DIA-025', { observacionesDevolucion: 'Entregó una diadema distinta a la asignada' }), 1, RolNombre.TECNICO);

      expect(r.resultado).toBe('DIADEMA_DIFERENTE');
      expect(prisma.estadoDe(1)).toBe('EN_REVISION');
      expect(solicitudes.map((s) => s.tipoSolicitud)).toEqual(['BAJA', 'REVISION']);
    });
  });
});
