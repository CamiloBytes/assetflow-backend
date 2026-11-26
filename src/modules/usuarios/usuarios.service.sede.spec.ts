import { BadRequestException } from '@nestjs/common';
import { UsuariosService } from './usuarios.service';

const ROLES: Record<number, string> = { 1: 'ADMIN_SISTEMA', 2: 'TECNICO', 3: 'TECNICO_II' };

function crear(usuarioActual: any = { idRol: 3, idSede: 1 }) {
  const prisma: any = {
    usuarioSistema: {
      findUnique: jest.fn(async ({ where }: any) => (where.email || where.documento ? null : usuarioActual && { id: 9, ...usuarioActual })),
      create: jest.fn(async ({ data }: any) => ({ id: 9, ...data })),
      update: jest.fn(async ({ data }: any) => ({ id: 9, ...data })),
    },
    rol: { findUnique: jest.fn(async ({ where }: any) => (ROLES[where.id] ? { id: where.id, nombre: ROLES[where.id] } : null)) },
    sede: { findFirst: jest.fn(async ({ where }: any) => (where.id === 99 ? null : { id: where.id })) },
    usuarioSedeCobertura: { deleteMany: jest.fn() },
  };
  const service = new UsuariosService(prisma, {} as any, {} as any, { esPersonalizado: jest.fn() } as any);
  return { service, prisma };
}
const BASE = { email: 'a@b.co', nombre: 'A', documento: '12345678', password: 'clave-larga-1' };

describe('UsuariosService — sede principal', () => {
  it('un técnico no se crea sin sede', async () => {
    const { service } = crear();
    await expect(service.create({ ...BASE, idRol: 2 } as any)).rejects.toThrow(BadRequestException);
    await expect(service.create({ ...BASE, idRol: 3 } as any)).rejects.toThrow(/sede principal/);
  });

  it('rechaza una sede inexistente o inactiva', async () => {
    const { service } = crear();
    await expect(service.create({ ...BASE, idRol: 3, idSede: 99 } as any)).rejects.toThrow(/inactiva/);
  });

  it('técnico con sede: se guarda; un rol sin sede la ignora', async () => {
    const { service, prisma } = crear();
    await service.create({ ...BASE, idRol: 3, idSede: 4 } as any);
    expect(prisma.usuarioSistema.create.mock.calls[0][0].data.idSede).toBe(4);
    await service.create({ ...BASE, idRol: 1, idSede: 4 } as any);
    expect(prisma.usuarioSistema.create.mock.calls[1][0].data.idSede).toBeNull();
  });

  it('traslado: cambiar idSede actualiza la sede y conserva las coberturas del nivel 2', async () => {
    const { service, prisma } = crear({ idRol: 3, idSede: 1 });
    await service.actualizar(9, { idSede: 2 } as any);
    expect(prisma.usuarioSistema.update.mock.calls[0][0].data.idSede).toBe(2);
    expect(prisma.usuarioSedeCobertura.deleteMany).not.toHaveBeenCalled();
  });

  it('bajar a nivel 1 retira las coberturas; pasar a un rol sin sede la limpia', async () => {
    const { service, prisma } = crear({ idRol: 3, idSede: 1 });
    await service.actualizar(9, { idRol: 2 } as any);
    expect(prisma.usuarioSedeCobertura.deleteMany).toHaveBeenCalledWith({ where: { idUsuario: 9 } });
    await service.actualizar(9, { idRol: 1 } as any);
    expect(prisma.usuarioSistema.update.mock.calls[1][0].data.idSede).toBeNull();
  });

  it('subir a técnico a alguien sin sede exige elegirla', async () => {
    const { service } = crear({ idRol: 1, idSede: null });
    await expect(service.actualizar(9, { idRol: 3 } as any)).rejects.toThrow(/sede principal/);
  });

  it('editar solo el nombre no toca la sede', async () => {
    const { service, prisma } = crear();
    await service.actualizar(9, { nombre: 'Nuevo' } as any);
    expect(prisma.usuarioSistema.update.mock.calls[0][0].data).not.toHaveProperty('idSede');
  });
});
