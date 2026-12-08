import { BadRequestException } from '@nestjs/common';
import { rolPuedeRecibir } from './permisos.catalog';
import { PermisosService } from './permisos.service';

const prisma = {
  rol: { findUnique: jest.fn().mockResolvedValue({ id: 3, nombre: 'TECNICO' }) },
  rolPermiso: {
    createMany: jest.fn(),
    deleteMany: jest.fn(),
    count: jest.fn().mockResolvedValue(1),
    findMany: jest.fn().mockResolvedValue([
      { capacidad: 'ACTIVOS_CREAR', rol: { nombre: 'TECNICO' } },
      { capacidad: 'ASIGNACIONES_CREAR', rol: { nombre: 'TECNICO' } },
    ]),
  },
  usuarioPermisoDenegado: {
    findMany: jest.fn().mockResolvedValue([{ idUsuario: 5, capacidad: 'ACTIVOS_CREAR' }]),
    deleteMany: jest.fn(),
    createMany: jest.fn(),
  },
  usuarioSistema: {
    findUnique: jest.fn().mockResolvedValue({ id: 5, email: 'a@b.c', nombre: 'A', rol: { nombre: 'TECNICO' } }),
  },
  $transaction: jest.fn().mockResolvedValue([]),
};

describe('PermisosService (permisos por usuario)', () => {
  let svc: PermisosService;
  beforeEach(async () => {
    svc = new PermisosService(prisma as never);
    await svc.onModuleInit();
  });

  it('el usuario hereda su rol salvo lo que se le quitó', () => {
    expect(svc.tiene('TECNICO', 'ASIGNACIONES_CREAR', 5)).toBe(true);
    expect(svc.tiene('TECNICO', 'ACTIVOS_CREAR', 5)).toBe(false);
    expect(svc.tiene('TECNICO', 'ACTIVOS_CREAR', 6)).toBe(true);
    expect(svc.delUsuario('TECNICO', 5)).toEqual(['ASIGNACIONES_CREAR']);
  });

  it('no deja conceder capacidades que el rol no tiene', async () => {
    await expect(svc.actualizarUsuario(5, ['LICENCIAS_GESTIONAR'])).rejects.toThrow(BadRequestException);
  });

  it('guarda como denegadas las capacidades del rol no elegidas', async () => {
    await svc.actualizarUsuario(5, ['ACTIVOS_CREAR']);
    expect(prisma.usuarioPermisoDenegado.createMany).toHaveBeenCalledWith({
      data: [{ idUsuario: 5, capacidad: 'ASIGNACIONES_CREAR' }],
    });
  });
});

describe('Techo de capacidades por rol', () => {
  it('INVITADO nunca puede recibir una capacidad', () => {
    expect(rolPuedeRecibir('INVITADO', 'ACTIVOS_CREAR')).toBe(false);
    expect(rolPuedeRecibir('INVITADO', 'SOLICITUDES_CREAR')).toBe(false);
  });

  it('una capacidad no sensible se puede dar como permiso especial a otro rol', () => {
    expect(rolPuedeRecibir('TECNICO', 'ACTIVOS_CREAR')).toBe(true);
  });

  it('una capacidad sensible no se extiende más allá de sus roles por defecto', () => {
    expect(rolPuedeRecibir('ADMIN_ACTIVOS_TI', 'SOLICITUDES_APROBAR_FINAL')).toBe(true);
    expect(rolPuedeRecibir('TECNICO', 'SOLICITUDES_APROBAR_FINAL')).toBe(false);
    expect(rolPuedeRecibir('TECNICO_II', 'SOLICITUDES_APROBAR_FINAL')).toBe(false);
  });

  it('una clave desconocida no se concede a nadie', () => {
    expect(rolPuedeRecibir('ADMIN_SISTEMA', 'INVENTADA')).toBe(false);
  });

  describe('PermisosService', () => {
    let svc: PermisosService;
    beforeEach(async () => {
      prisma.rolPermiso.findMany.mockResolvedValue([
        { capacidad: 'ACTIVOS_CREAR', rol: { nombre: 'TECNICO' } },
        { capacidad: 'SOLICITUDES_APROBAR_FINAL', rol: { nombre: 'TECNICO' } },
        { capacidad: 'SOLICITUDES_CREAR', rol: { nombre: 'INVITADO' } },
      ]);
      svc = new PermisosService(prisma as never);
      await svc.onModuleInit();
    });

    it('concede un permiso especial no sensible a un rol', async () => {
      await svc.actualizarRol('TECNICO' as never, ['ACTIVOS_CREAR']);
      expect(prisma.rolPermiso.createMany).toHaveBeenCalledWith({ data: [{ idRol: 3, capacidad: 'ACTIVOS_CREAR' }] });
    });

    it('rechaza conceder una capacidad sensible fuera de sus roles', async () => {
      await expect(svc.actualizarRol('TECNICO' as never, ['SOLICITUDES_APROBAR_FINAL'])).rejects.toThrow(
        BadRequestException,
      );
    });

    it('rechaza cualquier capacidad para INVITADO', async () => {
      await expect(svc.actualizarRol('INVITADO' as never, ['SOLICITUDES_CREAR'])).rejects.toThrow(BadRequestException);
    });

    it('al evaluar ignora filas guardadas fuera del techo (BD tocada a mano)', () => {
      expect(svc.tiene('TECNICO', 'ACTIVOS_CREAR')).toBe(true);
      expect(svc.tiene('TECNICO', 'SOLICITUDES_APROBAR_FINAL')).toBe(false);
      expect(svc.tiene('INVITADO', 'SOLICITUDES_CREAR')).toBe(false);
    });
  });
});

describe('PermisosService (siembra inicial)', () => {
  const montar = (configuradas: number) => {
    const createMany = jest.fn();
    const db = {
      rol: { findMany: jest.fn().mockResolvedValue([{ id: 1, nombre: 'TECNICO' }]) },
      rolPermiso: { count: jest.fn().mockResolvedValue(configuradas), createMany, findMany: jest.fn().mockResolvedValue([]) },
      usuarioPermisoDenegado: { findMany: jest.fn().mockResolvedValue([]) },
    };
    return { svc: new PermisosService(db as never), db, createMany };
  };

  it('siembra aunque la tabla solo tenga capacidades introducidas por migraciones', async () => {
    const { svc, db, createMany } = montar(0);
    await svc.onModuleInit();
    expect(db.rolPermiso.count).toHaveBeenCalledWith({ where: { capacidad: { notIn: expect.arrayContaining(['ACTIVOS_EDITAR', 'DESCUENTOS_VER_HISTORIAL']) } } });
    expect(createMany).toHaveBeenCalledWith({
      data: expect.arrayContaining([{ idRol: 1, capacidad: 'DESCUENTOS_VER_HISTORIAL' }]),
      skipDuplicates: true,
    });
  });

  it('no siembra si ya hay permisos configurados', async () => {
    const { svc, createMany } = montar(12);
    await svc.onModuleInit();
    expect(createMany).not.toHaveBeenCalled();
  });
});

it('el técnico hereda el historial de descuentos salvo denegación individual', async () => {
  const svc = new PermisosService({
    rolPermiso: {
      count: jest.fn().mockResolvedValue(1),
      findMany: jest.fn().mockResolvedValue([
        { capacidad: 'DESCUENTOS_VER_HISTORIAL', rol: { nombre: 'TECNICO' } },
        { capacidad: 'DESCUENTOS_VER_HISTORIAL', rol: { nombre: 'TECNICO_II' } },
      ]),
    },
    usuarioPermisoDenegado: { findMany: jest.fn().mockResolvedValue([{ idUsuario: 5, capacidad: 'DESCUENTOS_VER_HISTORIAL' }]) },
  } as never);
  await svc.onModuleInit();
  expect(svc.tiene('TECNICO', 'DESCUENTOS_VER_HISTORIAL', 6)).toBe(true);
  expect(svc.tiene('TECNICO', 'DESCUENTOS_VER_HISTORIAL', 5)).toBe(false);
  expect(svc.tiene('TECNICO_II', 'DESCUENTOS_VER_HISTORIAL', 6)).toBe(false);
});
