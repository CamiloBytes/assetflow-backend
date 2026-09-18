import { BadRequestException } from '@nestjs/common';
import { TipoActivoActa, TipoOperacionActa } from '@prisma/client';
import { EntregaDiademaGenerator } from './entrega-diadema.generator';
import { GenerarActaDto } from '../../dto/generar-acta.dto';

const PNG_1X1_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

function dtoBase(overrides: Partial<GenerarActaDto> = {}): GenerarActaDto {
  return {
    tipoActivo: TipoActivoActa.DIADEMA,
    tipoOperacion: TipoOperacionActa.ASIGNACION,
    sede: '772',
    idRegistro: 1,
    fecha: '2026-09-17',
    activo: { marca: 'Logitech', placaActivo: 'AQ-001' },
    asignacion: { tipo: 'PERMANENTE' },
    empleadoEntrega: { nombre: 'Admin', documento: '1' },
    empleadoRecibe: { nombre: 'Empleado', documento: '2' },
    firmaQuienEntrega: PNG_1X1_DATA_URL,
    firmaQuienRecibe: PNG_1X1_DATA_URL,
    ...overrides,
  } as GenerarActaDto;
}

describe('EntregaDiademaGenerator.validar', () => {
  const generator = new EntregaDiademaGenerator();

  it('caso 1: no lanza error cuando ambas firmas y el resto de los datos están completos', () => {
    expect(() => generator.validar(dtoBase())).not.toThrow();
  });

  it('caso 2: lanza BadRequestException si falta firmaQuienEntrega', () => {
    const dto = dtoBase({ firmaQuienEntrega: undefined });
    expect(() => generator.validar(dto)).toThrow(BadRequestException);
    expect(() => generator.validar(dto)).toThrow(/firmaQuienEntrega/);
  });

  it('caso 3: lanza BadRequestException si falta firmaQuienRecibe', () => {
    const dto = dtoBase({ firmaQuienRecibe: undefined });
    expect(() => generator.validar(dto)).toThrow(BadRequestException);
    expect(() => generator.validar(dto)).toThrow(/firmaQuienRecibe/);
  });

  it('sigue validando las reglas ya existentes (asignacion.tipo y placaActivo) sin que las firmas las tapen', () => {
    expect(() => generator.validar(dtoBase({ asignacion: undefined }))).toThrow(/asignacion.tipo/);
    expect(() => generator.validar(dtoBase({ activo: { marca: 'Logitech', placaActivo: '' } }))).toThrow(/placaActivo/);
  });
});
