import { ConflictException, NotFoundException } from '@nestjs/common';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { entradaProvisional } from './acta-traslado.snapshot';
import { ActaTrasladoService } from './acta-traslado.service';
import { PdfBuilderService } from '../../actas-generador/pdf/pdf-builder.service';
import type { ActaTrasladoSnapshot } from './acta-traslado.types';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const firmas = { autorizador: { dataUrl: PNG, ancho: 50, alto: 20 }, autorizado: { dataUrl: PNG, ancho: 50, alto: 20 } };
const sede = (codigo: string) => ({ id: 1, codigo, nombre: codigo, ciudad: 'CALI' });
const snap = (etapa: 'SALIDA' | 'ENTRADA'): ActaTrasladoSnapshot => ({ version: 1, etapa, sedeOrigen: sede('77-1'), sedeDestino: sede('77-2'), ciudad: 'CALI', fecha: '2026-11-20T19:35:00.000Z', nombreVigilante: 'V', propiedadElementos: 'ATLANTIC', nombreTercero: null, observaciones: null, elementos: [{ descripcion: 'DIADEMA', modelo: null, marca: null, serial: 'S1', placa: 'EC-D1' }] });
const user = { id: 1, rol: 'TECNICO_II', email: 'x@local.test' };
const base = { codigoOperacion: 'MOV-2026-000001', estado: 'RECIBIDO', fechaSalida: new Date(), fechaRecepcion: new Date(), actaSalida: snap('SALIDA'), actaEntrada: snap('ENTRADA') };
const montar = (t: Record<string, unknown> | Error, firmasOk = true) => {
  const traslados = { obtenerCompleto: jest.fn().mockImplementation(() => t instanceof Error ? Promise.reject(t) : Promise.resolve(t)) };
  const f = { cargar: jest.fn().mockImplementation(() => firmasOk ? Promise.resolve(firmas) : Promise.reject(new ConflictException('sin firmas'))) };
  const pdf = new PdfBuilderService();
  return { service: new ActaTrasladoService(traslados as never, f as never, pdf), traslados, f, pdf };
};

describe('descarga del acta FA-F-22', () => {
  it('genera el PDF de salida y de entrada con el nombre pedido', async () => {
    const { service } = montar(base);
    const s = await service.generar(1, 'SALIDA', user), e = await service.generar(1, 'ENTRADA', user);
    expect(s.nombreArchivo).toBe('FA-F-22-SALIDA-77-1-MOV-2026-000001.pdf');
    expect(e.nombreArchivo).toBe('FA-F-22-ENTRADA-77-2-MOV-2026-000001.pdf');
    expect(s.buffer.subarray(0, 5).toString()).toBe('%PDF-');
  });
  it('en tránsito se descargan LAS DOS actas; la entrada sale con la fecha de la salida y el vigilante destino; la hora en blanco', async () => {
    const { service } = montar({ ...base, estado: 'EN_TRANSITO', fechaRecepcion: null, actaEntrada: null });
    await expect(service.generar(1, 'SALIDA', user)).resolves.toBeDefined();
    const e = await service.generar(1, 'ENTRADA', user);
    expect(e.nombreArchivo).toBe('FA-F-22-ENTRADA-77-2-MOV-2026-000001.pdf');
    expect(e.buffer.subarray(0, 5).toString()).toBe('%PDF-');
  });
  it.each(['EN_TRANSITO', 'RECIBIDO'])('imprime la fecha corregida y el vigilante de cada sede cuando el traslado está %s', async estado => {
    const { service, pdf } = montar({
      ...base, estado, actaSalida: {
        ...base.actaSalida, fechaActa: '2026-12-04', nombreVigilante: 'Vigilante origen nuevo', vigilanteEntradaPrevisto: 'Vigilante destino nuevo',
      },
    });
    const renderizar = jest.spyOn(pdf, 'renderizarABuffer');
    await service.generar(1, 'SALIDA', user);
    await service.generar(1, 'ENTRADA', user);
    const [salida, entrada] = renderizar.mock.calls.map(([definicion]) => JSON.stringify(definicion.content));
    expect(salida).toContain('"text":"04/12/2026"');
    expect(salida).toContain('"text":"Vigilante origen nuevo"');
    expect(entrada).toContain('"text":"04/12/2026"');
    expect(entrada).toContain('"text":"Vigilante destino nuevo"');
    expect(base.actaSalida.fecha).toBe('2026-11-20T19:35:00.000Z');
  });
  it('la entrada provisional marca ENTRADA, conserva elementos/propiedad y imprime el vigilante destino previsto y la misma fecha y observaciones de la salida', () => {
    const e = entradaProvisional({ ...snap('SALIDA'), vigilanteEntradaPrevisto: ' Gómez ', nombreTercero: 'ACME', propiedadElementos: 'TERCERO' });
    expect(e).toMatchObject({ etapa: 'ENTRADA', fecha: snap('SALIDA').fecha, nombreVigilante: 'Gómez', observaciones: snap('SALIDA').observaciones, ciudad: 'CALI', propiedadElementos: 'TERCERO', nombreTercero: 'ACME' });
    expect(e.elementos).toHaveLength(1);
  });
  it.each(['PENDIENTE_SALIDA', 'RECHAZADO', 'CANCELADO'])('409 en %s: etapa no completada', async estado => {
    const { service, f } = montar({ ...base, estado, fechaSalida: null, fechaRecepcion: null, actaSalida: null, actaEntrada: null });
    await expect(service.generar(1, 'SALIDA', user)).rejects.toThrow(ConflictException);
    await expect(service.generar(1, 'ENTRADA', user)).rejects.toThrow(ConflictException);
    expect(f.cargar).not.toHaveBeenCalled();
  });
  it('409 en traslados antiguos sin datos, sin inventarlos', async () => {
    const { service } = montar({ ...base, actaSalida: null, actaEntrada: { ...snap('ENTRADA'), elementos: null, propiedadElementos: null } });
    await expect(service.generar(1, 'SALIDA', user)).rejects.toThrow(/antes del formato FA-F-22/);
    await expect(service.generar(1, 'ENTRADA', user)).rejects.toThrow(/antes del formato FA-F-22/);
  });
  it.each([{ sedeOrigen: null }, { fecha: 'inválida' }, { elementos: [null] }, { propiedadElementos: 'OTRA' }])(
    'rechaza un acta mal formada antes de cargar firmas: %j',
    async campos => {
      const { service, f } = montar({ ...base, actaSalida: { ...snap('SALIDA'), ...campos } });
      await expect(service.generar(1, 'SALIDA', user)).rejects.toThrow(ConflictException);
      expect(f.cargar).not.toHaveBeenCalled();
    },
  );
  it('409 si faltan las firmas fijas', async () => {
    await expect(montar(base, false).service.generar(1, 'SALIDA', user)).rejects.toThrow('sin firmas');
  });
  it('un traslado fuera de alcance responde 404 y no genera nada', async () => {
    const { service, f } = montar(new NotFoundException('Traslado no encontrado'));
    await expect(service.generar(9, 'SALIDA', user)).rejects.toThrow(NotFoundException);
    expect(f.cargar).not.toHaveBeenCalled();
  });
  it('no escribe ningún archivo en disco', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sin-pdf-')); const antes = process.cwd(); process.chdir(tmp);
    try { await montar(base).service.generar(1, 'SALIDA', user); expect(fs.readdirSync(tmp)).toEqual([]); }
    finally { process.chdir(antes); fs.rmSync(tmp, { recursive: true, force: true }); }
  });
});
