import { definirActaTraslado, formatoFechaHoraColombia, marcasDelActa, na } from './acta-traslado.layout';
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
  it.each([1, 2, 3])('detalla %i equipos en el formato sin adjunto', equipos => {
    const doc = definirActaTraslado(acta(equipos), firmas, 'MOV-2026-000001');
    expect(doc.content).toHaveLength(1);
    expect(doc.footer).toBeUndefined();
    const formato = JSON.stringify(doc.content);
    expect(formato).not.toContain('ADJUNTO');
    expect(formato).toContain(`"text":"SN-${equipos - 1}"`);
    expect(formato).toContain(`"text":"EC-D${equipos - 1}"`);
  });
  it('resume 21 equipos y usa el adjunto para modelo, marca, serial y placa', () => {
    const doc = definirActaTraslado(acta(21), firmas, 'MOV-2026-000001');
    const [principal, adjunto] = doc.content as unknown[];
    expect(doc.pageSize).toBe('LETTER');
    expect(doc.pageOrientation).toBe('landscape');
    const portada = JSON.stringify(principal);
    expect(portada.match(/"text":"ADJUNTO"/g)).toHaveLength(4);
    expect(portada).toContain('"text":"21"');
    expect(portada).toContain('"text":"DIADEMA"');
    expect(portada).not.toContain('SN-20');
    expect(adjunto).toMatchObject({
      pageBreak: 'before',
      stack: [
        { text: 'ADJUNTO — DETALLE DE EQUIPOS' },
        { text: expect.stringContaining('MOV-2026-000001') },
        { table: {
          headerRows: 1,
          dontBreakRows: true,
          body: expect.arrayContaining([['NA', 'LOGITECH', 'SN-20', 'EC-D20'].map(text => ({ text }))]),
        } },
      ],
    });
  });

  it.each(['SALIDA', 'ENTRADA'] as const)('agrupa los 60 equipos por categoría en el acta de %s', async etapa => {
    const a = acta(60, { etapa });
    const categorias = ['CPU', 'DIADEMA', 'PANTALLA'];
    a.elementos = a.elementos!.map((elemento, i) => ({
      ...elemento,
      categoria: categorias[i % categorias.length],
      descripcion: `${categorias[i % categorias.length]} modelo ${i}`,
    }));
    const doc = definirActaTraslado(a, firmas, 'MOV-2026-000002');
    const [principal, adjunto] = doc.content as [{ table: { body: { stack: unknown[] }[][] } }, unknown];
    const [tablaEquipos] = principal.table.body[3][0].stack;
    expect(tablaEquipos).toMatchObject({
      table: { body: [expect.any(Array), ...categorias.map(categoria =>
        ['20', categoria, 'ADJUNTO', 'ADJUNTO', 'ADJUNTO', 'ADJUNTO'].map(text => ({ text })))],
      },
    });
    expect(adjunto).toMatchObject({
      pageBreak: 'before',
      stack: [expect.any(Object), expect.any(Object), { table: {
        body: [
          expect.any(Array),
          ...a.elementos.map(elemento => [elemento.descripcion, 'NA', 'LOGITECH', elemento.serial, elemento.placa].map(text => ({ text }))),
        ],
      } }],
    });
    expect(paginas(await new PdfBuilderService().renderizarABuffer(doc))).toBeGreaterThan(1);
  });

  it('genera el adjunto desde el cuarto equipo y pagina anexos grandes', async () => {
    const pdf = new PdfBuilderService();
    const renderizar = (a: ActaTrasladoSnapshot) => pdf.renderizarABuffer(definirActaTraslado(a, firmas, 'MOV-2026-000001'));
    expect(paginas(await renderizar(acta(3)))).toBe(1);
    expect(paginas(await renderizar(acta(4)))).toBe(2);
    const normal = await renderizar(acta(21, { observaciones: 'texto '.repeat(70) }));
    expect(normal.subarray(0, 5).toString()).toBe('%PDF-');
    expect(paginas(normal)).toBe(2);
    expect(paginas(await renderizar(acta(500)))).toBeGreaterThan(2);
  });
});
