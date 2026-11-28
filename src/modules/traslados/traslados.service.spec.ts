import { ConflictException, ForbiddenException } from '@nestjs/common';
import { TrasladosService } from './traslados.service';
const user = (id: number, rol: string) => ({ id, rol, email: 'test@local.test' });
const sedeO = { id: 1, codigo: '77-1', nombre: 'Calle 77-1', ciudad: 'BARRANQUILLA' }, sedeD = { id: 2, codigo: '77-2', nombre: 'Calle 77-2', ciudad: 'CALI' };
const base: Record<string, unknown> & { items: unknown[] } = { id: 1, idSolicitante: 10, idSedeOrigen: 1, idSedeDestino: 2, sedeOrigen: sedeO, sedeDestino: sedeD, estado: 'PENDIENTE_SALIDA', codigoOperacion: 'MOV-2026-000001', motivo: 'Traslado', items: [{ idActivo: 50 }], actaSalida: null, actaEntrada: null };
const salidaDto = { nombreVigilante: 'Pérez', nombreVigilanteEntrada: 'Gómez', propiedadElementos: 'ATLANTIC' as never, observaciones: 'Sin novedad' };
const itemsDb = [{ numeroActivo: 'EC-D1', serial: 'SN1', activo: { serial: 'SN1', categoria: { nombreCategoria: 'DIADEMA' }, tipoActivo: { descripcion: 'DIADEMA INALAMBRICA', marca: 'LOGITECH', modelo: 'H390' } } }];
function montar(traslado: Record<string, unknown> = base) {
 const tx = {
  $queryRaw: jest.fn(),
  trasladoActivo: { findUnique: jest.fn().mockResolvedValue(traslado), update: jest.fn().mockImplementation(({ data }) => ({ ...traslado, ...data })) },
  trasladoItem: { updateMany: jest.fn(), findMany: jest.fn().mockResolvedValue(itemsDb) },
  activo: { findMany: jest.fn().mockResolvedValue([{ id: 50 }]), updateMany: jest.fn() },
  sede: { count: jest.fn().mockResolvedValue(2) },
  estado: { findUniqueOrThrow: jest.fn().mockResolvedValue({ id: 7 }) },
  historialActivo: { createMany: jest.fn() },
 };
 const prisma = { $transaction: (fn: (t: unknown) => unknown) => fn(tx) };
 const sedes = { accesoDe: jest.fn().mockResolvedValue({ todas: false, editar: [1], ver: [2] }) };
 const avisos = { notificarUsuario: jest.fn(), notificarRol: jest.fn() };
 return { service: new TrasladosService(prisma as never, sedes as never, {} as never, avisos as never), tx, sedes, avisos };
}
const admin = () => user(30, 'ADMIN_ACTIVOS_TI');
const guardados = { nombreVigilante: 'Pérez', nombreVigilanteEntrada: 'Gómez', propiedadElementos: 'ATLANTIC', nombreTercero: null, observaciones: null };
const aprobado = { ...base, estado: 'APROBADO_NIVEL_1', datosSalida: guardados };
describe('Verificación de traslados', () => {
 it('nivel 1 (TECNICO_II origen) deja el traslado pendiente del admin sin mover equipos', async () => {
  const { service, tx } = montar();
  const r = await service.resolver(1, 'nivel1', user(20, 'TECNICO_II'), undefined, { ...salidaDto, nombreTercero: 'ACME' });
  expect(r.estado).toBe('APROBADO_NIVEL_1');
  expect(tx.activo.updateMany).not.toHaveBeenCalled();
  const data = tx.trasladoActivo.update.mock.calls[0][0].data;
  expect(data).toMatchObject({ idAprobadorNivel1: 20, datosSalida: { nombreVigilante: 'Pérez', nombreVigilanteEntrada: 'Gómez', propiedadElementos: 'ATLANTIC', nombreTercero: null } });
  expect(data.idAutoriza).toBeUndefined(); expect(data.actaSalida).toBeUndefined(); expect(data.fechaSalida).toBeUndefined();
  expect(r).not.toHaveProperty('datosSalida');
 });
 it('la aprobación final (solo admin) pasa a tránsito y congela el acta con los datos del nivel 1', async () => {
  const { service, tx, sedes } = montar(aprobado); sedes.accesoDe.mockResolvedValue({ todas: true, editar: [], ver: [] });
  expect((await service.resolver(1, 'salida', admin())).estado).toBe('EN_TRANSITO');
  expect(tx.activo.updateMany.mock.calls[0][0].data).toEqual({ idEstado: 7 });
  expect(tx.trasladoActivo.update.mock.calls[0][0].data).toMatchObject({ idAutoriza: 30, actaSalida: { nombreVigilante: 'Pérez', propiedadElementos: 'ATLANTIC' } });
 });
 it('mantiene el historial por unidad y avisa a los demás si falla el solicitante', async () => {
  const { service, tx, sedes, avisos } = montar({ ...aprobado, items: [{ idActivo: 50 }, { idActivo: 51 }] });
  sedes.accesoDe.mockResolvedValue({ todas: true, editar: [], ver: [] });
  tx.activo.findMany.mockResolvedValue([{ id: 50 }, { id: 51 }]);
  avisos.notificarUsuario.mockRejectedValue(new Error('Servicio no disponible'));
  await expect(service.resolver(1, 'salida', admin())).resolves.toMatchObject({ estado: 'EN_TRANSITO' });
  expect(tx.historialActivo.createMany).toHaveBeenCalledTimes(1);
  expect(tx.historialActivo.createMany.mock.calls[0][0].data).toEqual([50, 51].map(idActivo =>
    expect.objectContaining({ idActivo, idUsuario: 30, accion: 'TRASLADO_EN_TRANSITO', codigoOperacion: base.codigoOperacion }),
  ));
  expect(avisos.notificarRol.mock.calls.map(llamada => llamada[0])).toEqual(['TECNICO_II', 'ADMIN_ACTIVOS_TI']);
 });
 it('el TECNICO_II no da la aprobación final y el admin no da el nivel 1', async () => {
  await expect(montar(aprobado).service.resolver(1, 'salida', user(20, 'TECNICO_II'))).rejects.toThrow(ForbiddenException);
  await expect(montar().service.resolver(1, 'nivel1', admin(), undefined, salidaDto)).rejects.toThrow(ForbiddenException);
 });
 it('no se salta niveles: la aprobación final exige nivel 1 previo y el nivel 1 no se repite', async () => {
  await expect(montar().service.resolver(1, 'salida', admin())).rejects.toThrow(ConflictException);
  await expect(montar(aprobado).service.resolver(1, 'nivel1', user(20, 'TECNICO_II'), undefined, salidaDto)).rejects.toThrow(ConflictException);
 });
 it('sin datos del nivel 1 la aprobación final no continúa', async () => {
  const { service, sedes } = montar({ ...aprobado, datosSalida: null }); sedes.accesoDe.mockResolvedValue({ todas: true, editar: [], ver: [] });
  await expect(service.resolver(1, 'salida', admin())).rejects.toThrow(ConflictException);
 });
 it('pendiente del admin: solo él rechaza; el solicitante o el admin pueden cancelar', async () => {
  await expect(montar(aprobado).service.resolver(1, 'rechazar', user(20, 'TECNICO_II'), 'No')).rejects.toThrow(ForbiddenException);
  const { service, sedes } = montar(aprobado); sedes.accesoDe.mockResolvedValue({ todas: true, editar: [], ver: [] });
  expect((await service.resolver(1, 'rechazar', admin(), 'No procede')).estado).toBe('RECHAZADO');
  expect((await montar(aprobado).service.resolver(1, 'cancelar', admin(), 'Ya no')).estado).toBe('CANCELADO');
 });
 it('no permite aprobar el nivel 1 de su propia solicitud', async () => {
  await expect(montar().service.resolver(1, 'nivel1', user(10, 'TECNICO_II'), undefined, salidaDto)).rejects.toThrow(ForbiddenException);
 });
 it('cobertura VER no permite recibir', async () => {
  await expect(montar({ ...base, estado: 'EN_TRANSITO' }).service.resolver(1, 'recepcion', user(20, 'TECNICO_II'))).rejects.toThrow(ForbiddenException);
 });
 it('ADMIN_SISTEMA no puede operar traslados', async () => {
  await expect(montar().service.resolver(1, 'nivel1', user(20, 'ADMIN_SISTEMA'), undefined, salidaDto)).rejects.toThrow(ForbiddenException);
 });
 it('recepción cambia sede y libera todo el grupo', async () => {
  const { service, tx, sedes } = montar({ ...base, estado: 'EN_TRANSITO' });
  sedes.accesoDe.mockResolvedValue({ todas: false, editar: [2], ver: [] });
  expect((await service.resolver(1, 'recepcion', user(20, 'TECNICO_II'))).estado).toBe('RECIBIDO');
  expect(tx.activo.updateMany.mock.calls[0][0].data).toEqual({ idEstado: 7, idSede: 2 });
  expect(tx.trasladoItem.updateMany).toHaveBeenCalledWith({ where: { idTraslado: 1 }, data: { vigente: false } });
 });
 it('si falta una unidad no recibe parcialmente', async () => {
  const { service, tx, sedes } = montar({ ...base, estado: 'EN_TRANSITO' }); sedes.accesoDe.mockResolvedValue({ todas: true, editar: [], ver: [] });
  tx.activo.findMany.mockResolvedValue([]);
  await expect(service.resolver(1, 'recepcion', user(20, 'ADMIN_ACTIVOS_TI'))).rejects.toThrow(ConflictException);
  expect(tx.activo.updateMany).not.toHaveBeenCalled(); expect(tx.trasladoActivo.update).not.toHaveBeenCalled();
 });
 it('una transición repetida devuelve conflicto', async () => {
  await expect(montar({ ...base, estado: 'RECIBIDO' }).service.resolver(1, 'recepcion', user(20, 'TECNICO_II'))).rejects.toThrow(ConflictException);
 });
 it('un fallo de historial se propaga y aborta la transacción', async () => {
  const { service, tx } = montar(); tx.historialActivo.createMany.mockRejectedValue(new Error('auditoría'));
  await expect(service.resolver(1, 'nivel1', user(20, 'TECNICO_II'), undefined, salidaDto)).rejects.toThrow('auditoría');
 });

 it('la aprobación final congela vigilante, propiedad, ciudad y elementos en la MISMA actualización del paso', async () => {
  const datos = { nombreVigilante: 'Pérez', nombreVigilanteEntrada: 'Gómez', propiedadElementos: 'TERCERO', nombreTercero: 'ACME', observaciones: 'Frágil' };
  const { service, tx, sedes } = montar({ ...base, estado: 'APROBADO_NIVEL_1', datosSalida: datos }); sedes.accesoDe.mockResolvedValue({ todas: true, editar: [], ver: [] });
  const r = await service.resolver(1, 'salida', admin());
  const data = tx.trasladoActivo.update.mock.calls[0][0].data;
  expect(data).toMatchObject({ estado: 'EN_TRANSITO', idAutoriza: 30, actaSalida: { etapa: 'SALIDA', ciudad: 'BARRANQUILLA', nombreVigilante: 'Pérez', vigilanteEntradaPrevisto: 'Gómez', propiedadElementos: 'TERCERO', nombreTercero: 'ACME', observaciones: 'Frágil',
   elementos: [{ descripcion: 'DIADEMA INALAMBRICA', modelo: 'H390', marca: 'LOGITECH', serial: 'SN1', placa: 'EC-D1' }] } });
  expect(data.actaEntrada).toBeUndefined();
  expect(tx.historialActivo.createMany.mock.calls[0][0].data[0].detalles).toMatchObject({ nombreVigilante: 'Pérez', propiedadElementos: 'TERCERO' });
  expect(r).not.toHaveProperty('actaSalida'); expect(r.actas).toEqual({ salida: true, entrada: true });
 });
 it('la recepción no pide datos: usa el vigilante y las observaciones de la salida y reutiliza los elementos congelados de la salida', async () => {
  const salida = { version: 1, etapa: 'SALIDA', sedeOrigen: sedeO, sedeDestino: sedeD, nombreVigilante: 'Pérez', vigilanteEntradaPrevisto: 'Gómez', observaciones: 'Sin novedad', fecha: '2026-11-21T14:00:00.000Z', propiedadElementos: 'TERCERO', nombreTercero: 'ACME', elementos: [{ placa: 'EC-D1' }] };
  const { service, tx, sedes } = montar({ ...base, estado: 'EN_TRANSITO', actaSalida: salida });
  sedes.accesoDe.mockResolvedValue({ todas: false, editar: [2], ver: [] });
  await service.resolver(1, 'recepcion', user(20, 'TECNICO_II'));
  const { actaEntrada, actaSalida } = tx.trasladoActivo.update.mock.calls[0][0].data;
  expect(actaSalida).toBeUndefined();
  expect(actaEntrada).toMatchObject({ etapa: 'ENTRADA', ciudad: 'CALI', nombreVigilante: 'Gómez', fecha: '2026-11-21T14:00:00.000Z', propiedadElementos: 'TERCERO', nombreTercero: 'ACME', observaciones: 'Sin novedad', elementos: [{ placa: 'EC-D1' }] });
  expect(tx.trasladoItem.findMany).not.toHaveBeenCalled(); // no relee el catálogo: usa lo congelado
 });
 it('sin vigilante no se confirma el paso ni se toca ningún equipo', async () => {
  const { service, tx } = montar();
  await expect(service.resolver(1, 'nivel1', user(20, 'TECNICO_II'), undefined, { nombreVigilante: '  ', nombreVigilanteEntrada: 'G', propiedadElementos: 'ATLANTIC' as never, observaciones: 'x' })).rejects.toThrow(/vigilante/);
  expect(tx.activo.updateMany).not.toHaveBeenCalled(); expect(tx.trasladoActivo.update).not.toHaveBeenCalled();
 });
 it('rechazar y cancelar no escriben instantáneas', async () => {
  const { service, tx } = montar();
  await service.resolver(1, 'rechazar', user(20, 'TECNICO_II'), 'No procede');
  const data = tx.trasladoActivo.update.mock.calls[0][0].data;
  expect(data.actaSalida).toBeUndefined(); expect(data.actaEntrada).toBeUndefined();
 });
});
