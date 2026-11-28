import { definirActaTraslado, formatoFechaHoraColombia, marcasDelActa, na, repartirElementos } from './acta-traslado.layout';
import { PdfBuilderService } from '../../actas-generador/pdf/pdf-builder.service';
import type { ActaTrasladoSnapshot } from './acta-traslado.types';

const sede = (codigo: string, ciudad: string | null = 'BARRANQUILLA') => ({ id: 1, codigo, nombre: codigo, ciudad });
// PNG 1x1 válido (suficiente para que pdfmake lo incruste).
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const firmas = { autorizador: { dataUrl: PNG, ancho: 100, alto: 40 }, autorizado: { dataUrl: PNG, ancho: 100, alto: 40 } };
const acta = (n: number, extra: Partial<ActaTrasladoSnapshot> = {}): ActaTrasladoSnapshot => ({
  version: 1, etapa: 'SALIDA', sedeOrigen: sede('77-1'), sedeDestino: sede('77-2'), ciudad: 'BARRANQUILLA', fecha: '2026-11-20T19:35:00.000Z',
  nombreVigilante: 'SAMIENTO', propiedadElementos: 'ATLANTIC', nombreTercero: null, observaciones: null,
  elementos: Array.from({ length: n }, (_, i) => ({ descripcion: 'DIADEMA', modelo: null, marca: 'LOGITECH', serial: `SN-${i}`, placa: `EC-D${i}` })), ...extra });
const paginas = (pdf: Buffer) => (pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) ?? []).length;

describe('Formato FA-F-22', () => {
  it('marca exclusivamente el proceso del ejemplar y la propiedad declarada', () => {
    expect(marcasDelActa({ etapa: 'ENTRADA', propiedadElementos: 'ATLANTIC' })).toEqual({ entrada: true, salida: false, atlantic: true, tercero: false });
    expect(marcasDelActa({ etapa: 'SALIDA', propiedadElementos: 'TERCERO' })).toEqual({ entrada: false, salida: true, atlantic: false, tercero: true });
  });
  it('muestra la fecha y la hora en horario de Colombia (UTC-5)', () => {
    expect(formatoFechaHoraColombia('2026-11-21T03:30:00.000Z')).toEqual({ fecha: '20/11/2026', hora: '22:30' });
  });
  it('NA para datos ausentes', () => { expect(na(null)).toBe('NA'); expect(na('  ')).toBe('NA'); expect(na(' X ')).toBe('X'); });
  it('reparte los elementos sin perder ninguno y con al menos una fila por hoja', () => {
    const els = acta(95).elementos!;
    const hojas = repartirElementos(els, 'obs '.repeat(100));
    expect(hojas.length).toBeGreaterThan(1);
    expect(hojas.flat()).toEqual(els);
    expect(hojas.every(h => h.length >= 1)).toBe(true);
  });
  it('define carta horizontal, repite el formato por hoja y numera solo si hay varias', () => {
    const una = definirActaTraslado(acta(3), firmas), varias = definirActaTraslado(acta(80), firmas);
    expect(una.pageOrientation).toBe('landscape'); expect(una.pageSize).toBe('LETTER');
    expect(una.footer).toBeUndefined();
    expect((varias.content as unknown[]).length).toBeGreaterThan(1);
    expect(varias.footer).toBeDefined();
  });
  it('el PDF tiene tantas páginas como hojas, también con textos largos', async () => {
    const pdf = new PdfBuilderService();
    for (const a of [acta(1), acta(30), acta(30, { observaciones: 'texto '.repeat(70) }),
      acta(20, { elementos: acta(20).elementos!.map(e => ({ ...e, descripcion: 'DIADEMA INALAMBRICA CON CANCELACION DE RUIDO Y MICROFONO PLEGABLE', marca: 'MARCA MUY LARGA SOCIEDAD ANONIMA' })) })]) {
      const buf = await pdf.renderizarABuffer(definirActaTraslado(a, firmas));
      expect(buf.subarray(0, 5).toString()).toBe('%PDF-');
      expect(paginas(buf)).toBe(repartirElementos(a.elementos!, a.observaciones).length);
    }
  });
});
