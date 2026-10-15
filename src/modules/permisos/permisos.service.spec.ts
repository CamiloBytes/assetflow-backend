import { BadRequestException } from '@nestjs/common';
import { PermisosService } from './permisos.service';

const prisma = {
  rolPermiso: {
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
