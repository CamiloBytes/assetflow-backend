import { BadRequestException, NotFoundException } from '@nestjs/common';
import { CasosUnidadAjenaService } from './casos-unidad-ajena.service';

/** Fake Prisma en memoria con lo que usan abrirTx() y resolver(). */
class FakePrisma {
  casos = new Map<number, any>();
  solicitudes = new Map<number, any>();
  activos = new Map<number, any>();
  asignaciones: any[] = [];
  historial: any[] = [];
  private nextCasoId = 1;
  private nextSolicitudId = 1;

  private readonly estados = [
    { id: 1, nombreEstado: 'DISPONIBLE' },
    { id: 2, nombreEstado: 'ASIGNADO' },
    { id: 3, nombreEstado: 'EN_GARANTIA' },
    { id: 4, nombreEstado: 'DADO_DE_BAJA' },
    { id: 5, nombreEstado: 'EN_REVISION' },
  ];

  estado = { findUnique: async ({ where }: any) => this.estados.find((e) => e.id === where.id) ?? null };

  asignacion = {
    findFirst: async ({ where }: any) =>
      this.asignaciones.find((a) => a.idActivo === where.idActivo && a.fechaDevolucion === where.fechaDevolucion) ?? null,
  };

  activo = {
    findUnique: async ({ where }: any) => {
      const a = this.activos.get(where.id);
      return a ? { ...a, estado: this.estados.find((e) => e.id === a.idEstado) } : null;
    },
    findMany: async ({ where }: any) =>
      where.id.in.map((id: number) => this.activos.get(id)).filter(Boolean).map((a: any) => ({ idSede: a.idSede ?? null })),
  };

  casoUnidadAjena = {
    findFirst: async ({ where }: any) =>
      [...this.casos.values()].find((c) => {
        if (where.idCasoRelacionado !== undefined) return c.idCasoRelacionado === where.idCasoRelacionado;
        return (
          c.estado === where.estado && c.idActivoAsignado === where.idActivoAsignado && c.idActivoRecibido === where.idActivoRecibido
        );
      }) ?? null,
    findUnique: async ({ where }: any) => this.casos.get(where.id) ?? null,
    create: async ({ data }: any) => {
      const caso = { id: this.nextCasoId++, estado: 'ABIERTO', ...data };
      this.casos.set(caso.id, caso);
      return caso;
    },
    update: async ({ where, data }: any) => Object.assign(this.casos.get(where.id), data),
  };

  solicitud = {
    findMany: async ({ where }: any) =>
      [...this.solicitudes.values()].filter(
        (s) =>
          s.idAsignacionOrigen === where.idAsignacionOrigen &&
          where.tipoSolicitud.in.includes(s.tipoSolicitud) &&
          where.estadoSolicitud.in.includes(s.estadoSolicitud),
      ),
    findFirst: async ({ where }: any) =>
      [...this.solicitudes.values()].find(
        (s) => s.idActivo === where.idActivo && s.tipoSolicitud === where.tipoSolicitud && s.estadoSolicitud === where.estadoSolicitud,
      ) ?? null,
    update: async ({ where, data }: any) => Object.assign(this.solicitudes.get(where.id), data),
    create: async ({ data }: any) => {
      const s = { id: this.nextSolicitudId++, estadoSolicitud: 'PENDIENTE', idAsignacionOrigen: null, ...data };
      this.solicitudes.set(s.id, s);
      return s;
    },
  };

  historialActivo = {
    create: async ({ data }: any) => {
      this.historial.push(data);
      return data;
    },
  };

  async $transaction(cb: (tx: this) => Promise<any>) {
    return cb(this);
  }

  seedActivo(id: number, numeroActivo: string, idEstado = 1) {
    this.activos.set(id, { id, numeroActivo, idEstado, serial: null, tipoActivo: { marca: 'Jabra', modelo: 'Evolve' } });
  }

  seedSolicitud(o: Partial<any> & { tipoSolicitud: string; idActivo: number; idAsignacionOrigen: number }) {
    const s = { id: this.nextSolicitudId++, estadoSolicitud: 'APROBADA_NIVEL_1', ...o };
    this.solicitudes.set(s.id, s);
    return s;
  }
}

function crear(prisma: FakePrisma) {
  const notificaciones = { notificarRol: jest.fn(), notificarUsuario: jest.fn() };
  const service = new CasosUnidadAjenaService(prisma as any, notificaciones as any, { accesoDe: jest.fn().mockResolvedValue({ todas: true, editar: [], ver: [] }) } as any);
  // obtener() hace consultas de lectura que este fake no cubre: el test de resolver() solo mira efectos.
  jest.spyOn(service, 'obtener').mockResolvedValue({} as any);
  return { service, notificaciones };
}

const abrir = (service: CasosUnidadAjenaService, prisma: FakePrisma, over: Partial<any> = {}) =>
  service.abrirTx(prisma as any, {
    idAsignacionOrigen: 10,
    idEmpleadoEntrega: 100,
    activoAsignado: { id: 1, numeroActivo: 'DIA-001' },
    activoRecibido: { id: 2, numeroActivo: 'DIA-002', idEstado: 2 },
    usuarioId: 7,
    observacion: 'Entregó la diadema de un compañero',
    codigoOperacion: 'MOV-2026-000001',
    ...over,
  });

describe('CasosUnidadAjenaService.abrirTx', () => {
  it('guarda la unidad recibida tal como llegó: su estado, su titular y la observación del técnico', async () => {
    const prisma = new FakePrisma();
    prisma.asignaciones.push({ id: 55, idActivo: 2, idEmpleado: 200, fechaDevolucion: null });
    const { service } = crear(prisma);

    const caso = await abrir(service, prisma);

    expect(caso).toMatchObject({
      estado: 'ABIERTO',
      idAsignacionOrigen: 10,
      idActivoAsignado: 1,
      idActivoRecibido: 2,
      idEmpleadoEntrega: 100,
      idEmpleadoTitular: 200,
      idAsignacionTitular: 55,
      estadoActivoRecibido: 'ASIGNADO',
      observacionTecnico: 'Entregó la diadema de un compañero',
      idUsuarioRecibe: 7,
      idCasoRelacionado: null,
    });
  });

  it('una unidad ya retirada (sin asignación abierta) queda sin titular y con su estado', async () => {
    const prisma = new FakePrisma();
    const { service } = crear(prisma);

    const caso = await abrir(service, prisma, { activoRecibido: { id: 2, numeroActivo: 'DIA-002', idEstado: 4 } });

    expect(caso).toMatchObject({ estadoActivoRecibido: 'DADO_DE_BAJA', idEmpleadoTitular: null, idAsignacionTitular: null });
  });

  it('deja constancia en el historial de las dos unidades y avisa a los validadores', async () => {
    const prisma = new FakePrisma();
    const { service, notificaciones } = crear(prisma);

    await abrir(service, prisma);

    expect(prisma.historial.map((h) => [h.idActivo, h.accion])).toEqual([
      [1, 'CASO_UNIDAD_AJENA_ABIERTO'],
      [2, 'CASO_UNIDAD_AJENA_ABIERTO'],
    ]);
    expect(notificaciones.notificarRol).toHaveBeenCalledWith('ADMIN_ACTIVOS_TI', expect.objectContaining({ tipo: 'CASO_UNIDAD_AJENA' }));
    // Sin sede en ninguna de las dos unidades, el nivel 2 no recibe aviso (los admins sí).
    expect(notificaciones.notificarRol).not.toHaveBeenCalledWith('TECNICO_II', expect.anything(), expect.anything());
  });

  it('detecta el intercambio cruzado: el otro empleado ya entregó la unidad de este, y este entrega la suya', async () => {
    const prisma = new FakePrisma();
    const { service, notificaciones } = crear(prisma);
    // Empleado 200 tenía la DIA-002 pero entregó la DIA-001 (la del empleado 100).
    const primero = await abrir(service, prisma, {
      idAsignacionOrigen: 20,
      idEmpleadoEntrega: 200,
      activoAsignado: { id: 2, numeroActivo: 'DIA-002' },
      activoRecibido: { id: 1, numeroActivo: 'DIA-001', idEstado: 5 },
    });
    // Ahora el empleado 100 (tenía la DIA-001) entrega la DIA-002.
    const segundo = await abrir(service, prisma);

    expect(primero.idCasoRelacionado).toBeNull();
    expect(segundo.idCasoRelacionado).toBe(primero.id);
    expect(notificaciones.notificarRol).toHaveBeenLastCalledWith(
      'ADMIN_ACTIVOS_TI',
      expect.objectContaining({ titulo: 'Posible intercambio de unidades entre empleados' }),
    );
  });

  it('un caso ya resuelto, o de otras unidades, no se toma como espejo', async () => {
    const prisma = new FakePrisma();
    const { service } = crear(prisma);
    const previo = await abrir(service, prisma, {
      idAsignacionOrigen: 20,
      activoAsignado: { id: 2, numeroActivo: 'DIA-002' },
      activoRecibido: { id: 1, numeroActivo: 'DIA-001', idEstado: 5 },
    });
    previo.estado = 'RESUELTO';

    const nuevo = await abrir(service, prisma);
    expect(nuevo.idCasoRelacionado).toBeNull();

    const otras = await abrir(service, prisma, {
      idAsignacionOrigen: 30,
      activoAsignado: { id: 8, numeroActivo: 'DIA-008' },
      activoRecibido: { id: 9, numeroActivo: 'DIA-009', idEstado: 1 },
    });
    expect(otras.idCasoRelacionado).toBeNull();
  });
});

describe('CasosUnidadAjenaService.resolver', () => {
  async function conCaso(over: Partial<any> = {}) {
    const prisma = new FakePrisma();
    prisma.seedActivo(1, 'DIA-001', 5); // la asignada, EN_REVISION tras la devolución
    prisma.seedActivo(2, 'DIA-002', 2);
    const ctx = crear(prisma);
    const caso = await abrir(ctx.service, prisma, over);
    const baja = prisma.seedSolicitud({ tipoSolicitud: 'BAJA', idActivo: 1, idAsignacionOrigen: 10 });
    const descuento = prisma.seedSolicitud({ tipoSolicitud: 'DESCUENTO', idActivo: 1, idAsignacionOrigen: 10, estadoSolicitud: 'PENDIENTE' });
    return { prisma, ...ctx, caso, baja, descuento };
  }
  const dto = (resolucion: string) => ({ resolucion: resolucion as any, observaciones: 'Se verificó con el jefe del área' });

  it.each(['PRESTAMO_AUTORIZADO', 'ERROR_DE_CAPTURA'])(
    '%s: rechaza la baja y el descuento pendientes y abre una REVISION de la unidad asignada',
    async (resolucion) => {
      const { prisma, service, caso, baja, descuento } = await conCaso();

      await service.resolver(caso.id, dto(resolucion), 9);

      expect(prisma.casos.get(caso.id)).toMatchObject({ estado: 'RESUELTO', resolucion, idUsuarioResuelve: 9 });
      expect(prisma.solicitudes.get(baja.id).estadoSolicitud).toBe('RECHAZADA');
      expect(prisma.solicitudes.get(descuento.id).estadoSolicitud).toBe('RECHAZADA');
      const revision = [...prisma.solicitudes.values()].find((s) => s.tipoSolicitud === 'REVISION');
      expect(revision).toMatchObject({ idActivo: 1, estadoSolicitud: 'PENDIENTE' });
      expect(revision.motivo).toContain('DIA-001');
    },
  );

  it('DEVOLUCION_INCORRECTA_CONFIRMADA: cierra el caso y deja la baja y el descuento seguir su curso', async () => {
    const { prisma, service, caso, baja, descuento } = await conCaso();

    await service.resolver(caso.id, dto('DEVOLUCION_INCORRECTA_CONFIRMADA'), 9);

    expect(prisma.casos.get(caso.id).estado).toBe('RESUELTO');
    expect(prisma.solicitudes.get(baja.id).estadoSolicitud).toBe('APROBADA_NIVEL_1');
    expect(prisma.solicitudes.get(descuento.id).estadoSolicitud).toBe('PENDIENTE');
    expect([...prisma.solicitudes.values()].some((s) => s.tipoSolicitud === 'REVISION')).toBe(false);
  });

  it('DATO_INCONSISTENTE: solo libera el caso, decide la cola normal', async () => {
    const { prisma, service, caso, baja } = await conCaso();

    await service.resolver(caso.id, dto('DATO_INCONSISTENTE'), 9);

    expect(prisma.casos.get(caso.id).estado).toBe('RESUELTO');
    expect(prisma.solicitudes.get(baja.id).estadoSolicitud).toBe('APROBADA_NIVEL_1');
  });

  it('el INTERCAMBIO se confirma por parejas: resuelve los dos casos y anula los efectos de los dos empleados', async () => {
    const { prisma, service, caso } = await conCaso();
    // El espejo: el empleado 200 tenía la DIA-002 y entregó la DIA-001.
    prisma.seedActivo(2, 'DIA-002', 5);
    const espejo = await abrir(service, prisma, {
      idAsignacionOrigen: 20,
      idEmpleadoEntrega: 200,
      activoAsignado: { id: 2, numeroActivo: 'DIA-002' },
      activoRecibido: { id: 1, numeroActivo: 'DIA-001', idEstado: 5 },
    });
    // abrir() del espejo se hizo DESPUÉS: el primero apunta al segundo solo si el segundo se abre después.
    // Aquí el espejo se abrió después, así que es él quien trae idCasoRelacionado = caso.id.
    expect(espejo.idCasoRelacionado).toBe(caso.id);
    const bajaEspejo = prisma.seedSolicitud({ tipoSolicitud: 'BAJA', idActivo: 2, idAsignacionOrigen: 20 });

    await service.resolver(caso.id, dto('INTERCAMBIO_ENTRE_EMPLEADOS'), 9);

    expect(prisma.casos.get(caso.id).estado).toBe('RESUELTO');
    expect(prisma.casos.get(espejo.id)).toMatchObject({ estado: 'RESUELTO', resolucion: 'INTERCAMBIO_ENTRE_EMPLEADOS' });
    expect(prisma.solicitudes.get(bajaEspejo.id).estadoSolicitud).toBe('RECHAZADA');
  });

  it('el INTERCAMBIO se puede confirmar desde cualquiera de los dos casos', async () => {
    const { prisma, service, caso } = await conCaso();
    prisma.seedActivo(2, 'DIA-002', 5);
    const espejo = await abrir(service, prisma, {
      idAsignacionOrigen: 20,
      idEmpleadoEntrega: 200,
      activoAsignado: { id: 2, numeroActivo: 'DIA-002' },
      activoRecibido: { id: 1, numeroActivo: 'DIA-001', idEstado: 5 },
    });

    await service.resolver(espejo.id, dto('INTERCAMBIO_ENTRE_EMPLEADOS'), 9);

    expect(prisma.casos.get(caso.id).estado).toBe('RESUELTO');
    expect(prisma.casos.get(espejo.id).estado).toBe('RESUELTO');
  });

  it('un INTERCAMBIO sin caso espejo se rechaza: aún no se sabe que el otro empleado entregó la unidad de este', async () => {
    const { prisma, service, caso } = await conCaso();

    await expect(service.resolver(caso.id, dto('INTERCAMBIO_ENTRE_EMPLEADOS'), 9)).rejects.toThrow(/caso espejo/);
    expect(prisma.casos.get(caso.id).estado).toBe('ABIERTO');
  });

  it('un caso ya resuelto, o inexistente, se rechaza', async () => {
    const { service, caso } = await conCaso();
    await service.resolver(caso.id, dto('ERROR_DE_CAPTURA'), 9);

    await expect(service.resolver(caso.id, dto('ERROR_DE_CAPTURA'), 9)).rejects.toThrow(BadRequestException);
    await expect(service.resolver(999, dto('ERROR_DE_CAPTURA'), 9)).rejects.toThrow(NotFoundException);
  });

  it('avisa al técnico que recibió la unidad', async () => {
    const { service, notificaciones, caso } = await conCaso();

    await service.resolver(caso.id, dto('PRESTAMO_AUTORIZADO'), 9);

    expect(notificaciones.notificarUsuario).toHaveBeenCalledWith(7, expect.objectContaining({ tipo: 'CASO_UNIDAD_AJENA_RESUELTO' }));
  });
});
