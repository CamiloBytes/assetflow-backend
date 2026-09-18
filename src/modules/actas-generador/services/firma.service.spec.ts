import { BadRequestException } from '@nestjs/common';
import { FirmaService } from './firma.service';

// PNG real de 1x1 (mínimo válido) — el mismo tipo de payload que produce un canvas al exportar.
const PNG_1X1_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

describe('FirmaService', () => {
  const service = new FirmaService();

  it('decodifica una firma PNG válida (caso 1: firma correcta)', () => {
    const resultado = service.decodificar(`data:image/png;base64,${PNG_1X1_BASE64}`, 'firmaQuienEntrega');
    expect(resultado.extension).toBe('png');
    expect(resultado.buffer.length).toBeGreaterThan(0);
    expect(resultado.buffer.subarray(0, 4)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  });

  it('rechaza un data URL con prefijo inválido (caso 4: firma inválida)', () => {
    expect(() => service.decodificar('esto-no-es-un-data-url', 'firmaQuienEntrega')).toThrow(BadRequestException);
  });

  it('rechaza contenido que no es realmente una imagen PNG/JPEG aunque el prefijo diga que sí (caso 4)', () => {
    const base64Basura = Buffer.from('esto no es una imagen png').toString('base64');
    expect(() => service.decodificar(`data:image/png;base64,${base64Basura}`, 'firmaQuienRecibe')).toThrow(BadRequestException);
  });

  it('rechaza cuando el tipo declarado no coincide con el contenido real', () => {
    // Bytes reales de un PNG pero declarado como jpeg.
    expect(() => service.decodificar(`data:image/jpeg;base64,${PNG_1X1_BASE64}`, 'firmaQuienEntrega')).toThrow(BadRequestException);
  });

  it('rechaza un buffer vacío', () => {
    expect(() => service.decodificar('data:image/png;base64,', 'firmaQuienEntrega')).toThrow(BadRequestException);
  });

  it('rechaza una imagen que excede el tamaño máximo permitido', () => {
    const bufferGigante = Buffer.alloc(4 * 1024 * 1024, 0); // 4MB > límite de 3MB
    // Se le antepone la firma PNG real para que pase la validación de magic bytes y solo falle por tamaño.
    const bufferConFirmaPng = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), bufferGigante]);
    const base64 = bufferConFirmaPng.toString('base64');
    expect(() => service.decodificar(`data:image/png;base64,${base64}`, 'firmaQuienEntrega')).toThrow(BadRequestException);
  });
});
