import { HistorialActivosService } from './historial-activos.service';
function montar(ids: number[] = [7]) {
  const documentos = [{ id: 1, idRegistro: 7 }, { id: 2, idRegistro: 8 }];
  const db = {
    historialActivo: { findMany: jest.fn().mockResolvedValue([{ id: 1, idActivo: 10, fechaAccion: new Date(), tipoMovimiento: null, accion: 'ASIGNACION', detalles: {}, usuario: null }]) },
    activo: { findMany: jest.fn().mockResolvedValue([]) },
    asignacion: { findMany: jest.fn().mockResolvedValue(ids.map(id => ({ id }))) },
    actaDocumento: { findMany: jest.fn().mockImplementation(({ where }) => Promise.resolve(documentos.filter(d => !where.idRegistro || where.idRegistro.in.includes(d.idRegistro)))) },
  };
  return { db, service: new HistorialActivosService(db as never) };
}
describe('Documentos de operación según sede', () => {
  it('consulta global conserva las actas aunque el evento antiguo no guarde idAsignacion', async () => {
    const { service } = montar();
    expect((await service.findByOperacion('MOV-2026-000001', {})).actas).toHaveLength(2);
  });
  it('un técnico recibe solo documentos vinculados a sus activos visibles', async () => {
    const { service, db } = montar(); const scope = { idSede: { in: [1] } };
    expect((await service.findByOperacion('MOV-2026-000001', scope)).actas).toEqual([{ id: 1, idRegistro: 7 }]);
    expect(db.asignacion.findMany).toHaveBeenCalledWith({ where: { codigoOperacion: 'MOV-2026-000001', activo: scope }, select: { id: true } });
  });
  it('no expone documentos de otras sedes si no hay asignaciones visibles', async () => {
    expect((await montar([]).service.findByOperacion('MOV-2026-000001', { idSede: { in: [1] } })).actas).toEqual([]);
  });
});
