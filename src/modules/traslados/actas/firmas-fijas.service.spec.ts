import { ConflictException } from '@nestjs/common';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { encajarFirma, FirmasFijasService, leerDimensionesPng } from './firmas-fijas.service';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
describe('firmas fijas de traslados', () => {
  let raiz: string, service: FirmasFijasService, dir: string;
  beforeEach(() => {
    raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'firmas-fijas-'));
    dir = path.join(raiz, 'firmas', 'traslados', 'fijas');
    service = new FirmasFijasService({ resolverRutaAbsoluta: (r: string) => path.join(raiz, r) } as never);
  });
  afterEach(() => fs.rmSync(raiz, { recursive: true, force: true }));

  it('crea la carpeta privada con instrucciones al arrancar', async () => {
    await service.onModuleInit();
    expect(fs.statSync(dir).isDirectory()).toBe(true);
    expect(fs.readFileSync(path.join(dir, 'LEEME.txt'), 'utf8')).toContain('autorizador.png');
    expect(fs.statSync(dir).mode & 0o077).toBe(0);
  });
  it('409 claro si faltan las firmas', async () => {
    await service.onModuleInit();
    await expect(service.cargar()).rejects.toThrow(ConflictException);
    await expect(service.cargar()).rejects.toThrow(/faltan autorizador\.png y autorizado\.png/);
  });
  it('409 si un archivo no es una imagen PNG válida (texto, vacío o PNG truncado)', async () => {
    await service.onModuleInit();
    fs.writeFileSync(path.join(dir, 'autorizador.png'), PNG);
    fs.writeFileSync(path.join(dir, 'autorizado.png'), 'no soy una imagen');
    await expect(service.cargar()).rejects.toThrow(/no es una imagen PNG válida: autorizado\.png/);
    fs.writeFileSync(path.join(dir, 'autorizado.png'), PNG.subarray(0, 30));
    await expect(service.cargar()).rejects.toThrow(ConflictException);
    fs.writeFileSync(path.join(dir, 'autorizado.png'), Buffer.alloc(0));
    await expect(service.cargar()).rejects.toThrow(ConflictException);
  });
  it('carga ambas firmas y conserva la proporción', async () => {
    await service.onModuleInit();
    for (const n of ['autorizador.png', 'autorizado.png']) fs.writeFileSync(path.join(dir, n), PNG);
    const f = await service.cargar();
    expect(f.autorizador.dataUrl).toMatch(/^data:image\/png;base64,/);
    expect(f.autorizador.ancho / f.autorizador.alto).toBeCloseTo(1, 1);
  });
  it('encajar respeta la proporción en ambas direcciones', () => {
    const ancha = encajarFirma(1000, 100), alta = encajarFirma(100, 1000);
    expect(ancha.ancho / ancha.alto).toBeCloseTo(10, 0); expect(alta.ancho / alta.alto).toBeCloseTo(0.1, 1);
    expect(ancha.ancho).toBeLessThanOrEqual(135); expect(alta.alto).toBeLessThanOrEqual(46);
    expect(leerDimensionesPng(PNG)).toEqual({ ancho: 1, alto: 1 });
  });
});
