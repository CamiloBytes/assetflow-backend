import { NotificacionesService } from './notificaciones.service';

function crear(usuarios: { id: number }[]) {
  const prisma: any = {
    usuarioSistema: { findMany: jest.fn(async () => usuarios) },
    notificacion: { createMany: jest.fn() },
  };
  const gateway = { emitirARol: jest.fn(), emitirAUsuario: jest.fn() };
  return { service: new NotificacionesService(prisma, gateway as any), prisma, gateway };
}
const AVISO = { tipo: 'X', titulo: 't', mensaje: 'm' };

describe('NotificacionesService.notificarRol por sede', () => {
  it('sin opciones se comporta como antes: todo el rol y emit al room del rol', async () => {
    const { service, prisma, gateway } = crear([{ id: 1 }, { id: 2 }]);
    await service.notificarRol('ADMIN_ACTIVOS_TI' as any, AVISO);
    expect(prisma.usuarioSistema.findMany.mock.calls[0][0].where).not.toHaveProperty('OR');
    expect(gateway.emitirARol).toHaveBeenCalledTimes(1);
    expect(gateway.emitirAUsuario).not.toHaveBeenCalled();
  });

  it('con sede: filtra por principal o cobertura EDITAR vigente y emite SOLO a cada destinatario', async () => {
    const { service, prisma, gateway } = crear([{ id: 10 }, { id: 11 }]);
    await service.notificarRol('TECNICO_II' as any, AVISO, { idSede: 3 });
    const where = prisma.usuarioSistema.findMany.mock.calls[0][0].where;
    expect(where.OR[0]).toEqual({ idSede: 3 });
    expect(where.OR[1].sedesCobertura.some).toMatchObject({ idSede: 3, nivel: 'EDITAR' });
    expect(where.OR[1].sedesCobertura.some.OR[0]).toEqual({ fechaFin: null });
    expect(prisma.notificacion.createMany.mock.calls[0][0].data.map((d: any) => d.idUsuario)).toEqual([10, 11]);
    expect(gateway.emitirAUsuario).toHaveBeenCalledTimes(2);
    expect(gateway.emitirARol).not.toHaveBeenCalled(); // el room del rol llegaría a otras sedes
  });

  it('activo sin sede: no consulta ni notifica a nadie del rol', async () => {
    const { service, prisma, gateway } = crear([{ id: 1 }]);
    await service.notificarRol('TECNICO_II' as any, AVISO, { idSede: null });
    expect(prisma.usuarioSistema.findMany).not.toHaveBeenCalled();
    expect(prisma.notificacion.createMany).not.toHaveBeenCalled();
    expect(gateway.emitirARol).not.toHaveBeenCalled();
  });

  it('con sede y sin técnicos que la cubran no crea nada', async () => {
    const { service, prisma, gateway } = crear([]);
    await service.notificarRol('TECNICO_II' as any, AVISO, { idSede: 9 });
    expect(prisma.notificacion.createMany).not.toHaveBeenCalled();
    expect(gateway.emitirAUsuario).not.toHaveBeenCalled();
  });
});
