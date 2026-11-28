import { ConflictException, NotFoundException } from '@nestjs/common';
import { InventarioAccesoService, exigirSinTraslado } from './inventario-acceso.service';
const user = (rol: string) => ({ id: 1, email: 'test@local.test', rol });
describe('Inventario por sede', () => {
  const sedes = { accesoDe: jest.fn() };
  const db = { activo: { findFirst: jest.fn() } };
  const service = new InventarioAccesoService(db as never, sedes as never);
  beforeEach(() => { jest.clearAllMocks(); sedes.accesoDe.mockResolvedValue({ todas: false, editar: [1], ver: [2] }); });
  it.each(['ADMIN_SISTEMA', 'ADMIN_ACTIVOS_TI', 'INVITADO'])('%s mantiene lectura global', async rol => {
    expect(await service.filtro(user(rol))).toEqual({}); expect(sedes.accesoDe).not.toHaveBeenCalled();
  });
  it('nivel 2 puede leer coberturas VER, pero solo operar EDITAR', async () => {
    expect(await service.filtro(user('TECNICO_II'))).toEqual({ idSede: { in: [1, 2] } });
    expect(await service.filtro(user('TECNICO_II'), true)).toEqual({ idSede: { in: [1] } });
  });
  it('sin sede no hay fallback global', async () => {
    sedes.accesoDe.mockResolvedValue({ todas: false, editar: [], ver: [] });
    expect(await service.filtro(user('TECNICO'))).toEqual({ idSede: { in: [] } });
  });
  it('un detalle ajeno devuelve 404', async () => {
    db.activo.findFirst.mockResolvedValue(null);
    await expect(service.exigir(user('TECNICO'), 999)).rejects.toThrow(NotFoundException);
  });
  it('las métricas reciben un filtro interno que conserva el filtro solicitado', async () => {
    expect(await service.estadisticas({ idSede: 99 }, user('TECNICO'))).toEqual({ idSede: 99, scopeActivo: { idSede: { in: [1, 2] } } });
  });
  it.each(['RESERVADO_TRASLADO', 'EN_TRANSITO'])('no permite editar ni tramitar %s', estado => {
    expect(() => exigirSinTraslado(estado)).toThrow(ConflictException);
  });
});
