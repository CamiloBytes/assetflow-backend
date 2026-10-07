import * as zlib from 'zlib';
import { prepararFirmaComoDataUrl } from './firma-imagen.util';

const FIRMA_PNG = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000040000000408060000007399e3b40000001c49444154789c636460f8cf000101010018dd8db00000000049454e44ae426082',
  'hex',
);

/**
 * PNG RGBA-8 sin entrelazar que DECLARA unas dimensiones y lleva un IDAT diminuto.
 * Esta es la forma real de la bomba: el archivo ocupa unos cientos de bytes y el IHDR pide
 * gigabytes. Nada de lo que declara el archivo se materializa para construir el fixture.
 */
function pngConDimensionesDeclaradas(width: number, height: number): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type RGBA
  ihdr[12] = 0; // sin entrelazar

  const chunk = (tipo: string, datos: Buffer): Buffer => {
    const largo = Buffer.alloc(4);
    largo.writeUInt32BE(datos.length, 0);
    return Buffer.concat([largo, Buffer.from(tipo, 'ascii'), datos, Buffer.alloc(4)]);
  };

  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(Buffer.alloc(64))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

describe('prepararFirmaComoDataUrl', () => {
  it('procesa un PNG de firma de tamaño normal', () => {
    const url = prepararFirmaComoDataUrl(FIRMA_PNG, 'png');
    expect(url.startsWith('data:image/png;base64,')).toBe(true);
    // el PNG reempaquetado sigue siendo un PNG con el mismo tamaño declarado
    const decodificado = Buffer.from(url.split(',')[1], 'base64');
    expect(decodificado.readUInt32BE(16)).toBe(FIRMA_PNG.readUInt32BE(16));
  });

  it('deja intacto un JPEG sin transformarlo', () => {
    const jpeg = Buffer.from('ffd8ffe000104a464946', 'hex');
    const url = prepararFirmaComoDataUrl(jpeg, 'jpg');
    expect(url).toBe(`data:image/jpeg;base64,${jpeg.toString('base64')}`);
  });

  describe('cotas contra bombas de descompresión', () => {
    it.each([
      ['dimensiones por debajo del máximo de píxeles', pngConDimensionesDeclaradas(4096, 4096)],
      ['dimensiones por encima del máximo por lado', pngConDimensionesDeclaradas(30_000, 30_000)],
      ['dimensiones absurdas declaradas en IHDR', pngConDimensionesDeclaradas(0xffff_ffff, 0xffff_ffff)],
      ['dimensiones que desbordan el entero de JS', pngConDimensionesDeclaradas(2_000_000, 2_000_000)],
      ['dimensiones en cero', pngConDimensionesDeclaradas(0, 0)],
    ])('rechaza el PNG y devuelve la firma original: %s', (_caso, png) => {
      const url = prepararFirmaComoDataUrl(png, 'png');
      expect(url).toBe(`data:image/png;base64,${png.toString('base64')}`);
    });

    it('rechaza un PNG cuyo IDAT no corresponde a las dimensiones declaradas', () => {
      // 800x400 caben en el presupuesto, pero el IDAT solo trae 64 bytes: sin la comprobación de
      // longitud, desfiltrarScanlinesPng leería fuera de rango y reempaquetaría píxeles de relleno.
      const png = pngConDimensionesDeclaradas(800, 400);
      expect(prepararFirmaComoDataUrl(png, 'png')).toBe(`data:image/png;base64,${png.toString('base64')}`);
    });

    it('no reserva memoria proporcional a las dimensiones declaradas', () => {
      // Con el IHDR a 0xffff_ffff y unos pocos bytes de IDAT, un decodificador sin cotas intentaría
      // reservar varios TB. Este caso debe resolverse en microsegundos y devolver la entrada.
      const inicio = Date.now();
      prepararFirmaComoDataUrl(pngConDimensionesDeclaradas(0xffff_ffff, 0xffff_ffff), 'png');
      expect(Date.now() - inicio).toBeLessThan(1_000);
    });
  });

  it('tolera un PNG con estructura inesperada sin lanzar', () => {
    const truncado = FIRMA_PNG.subarray(0, 20);
    expect(() => prepararFirmaComoDataUrl(truncado, 'png')).not.toThrow();
    expect(() => prepararFirmaComoDataUrl(Buffer.alloc(0), 'png')).not.toThrow();
  });
});