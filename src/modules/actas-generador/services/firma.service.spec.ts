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

  describe('validarArchivo (firma subida como archivo)', () => {
    it('acepta un PNG real y deduce el tipo de los bytes, no del cliente', () => {
      const r = service.validarArchivo(Buffer.from(PNG_1X1_BASE64, 'base64'), 'firma');
      expect(r.extension).toBe('png');
    });

    it('acepta un JPEG real', () => {
      const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(20)]);
      expect(service.validarArchivo(jpeg, 'firma').extension).toBe('jpg');
    });

    it('rechaza un archivo que no es imagen aunque el cliente lo etiquete como .png', () => {
      expect(() => service.validarArchivo(Buffer.from('<?php system($_GET[1]); ?>'), 'firma')).toThrow(BadRequestException);
      expect(() => service.validarArchivo(Buffer.from('<svg onload=alert(1)></svg>'), 'firma')).toThrow(BadRequestException);
    });

    it('rechaza vacío y tamaño excesivo', () => {
      expect(() => service.validarArchivo(Buffer.alloc(0), 'firma')).toThrow(BadRequestException);
      const grande = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(4 * 1024 * 1024)]);
      expect(() => service.validarArchivo(grande, 'firma')).toThrow(BadRequestException);
    });
  });
});
