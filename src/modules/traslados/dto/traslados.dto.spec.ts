import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { AutorizarSalidaDto } from './traslados.dto';

const errores = <T extends object>(c: new () => T, plano: object) => validateSync(plainToInstance(c, plano), { whitelist: true, forbidNonWhitelisted: true }).map(e => e.property);
describe('DTO del FA-F-22', () => {
  it('la salida exige vigilante y propiedad', () => {
    expect(errores(AutorizarSalidaDto, {})).toEqual(expect.arrayContaining(['nombreVigilante', 'nombreVigilanteEntrada', 'propiedadElementos', 'observaciones']));
    expect(errores(AutorizarSalidaDto, { nombreVigilante: '   ', nombreVigilanteEntrada: 'G', propiedadElementos: 'ATLANTIC', observaciones: 'ok' })).toEqual(['nombreVigilante']);
    expect(errores(AutorizarSalidaDto, { nombreVigilante: 'Pérez', nombreVigilanteEntrada: 'G', propiedadElementos: 'OTRO', observaciones: 'ok' })).toEqual(['propiedadElementos']);
  });
  it('TERCERO exige el nombre del tercero; ATLANTIC no', () => {
    expect(errores(AutorizarSalidaDto, { nombreVigilante: 'P', nombreVigilanteEntrada: 'G', propiedadElementos: 'TERCERO', observaciones: 'ok' })).toEqual(['nombreTercero']);
    expect(errores(AutorizarSalidaDto, { nombreVigilante: 'P', nombreVigilanteEntrada: 'G', propiedadElementos: 'TERCERO', nombreTercero: 'ACME', observaciones: 'ok' })).toEqual([]);
    expect(errores(AutorizarSalidaDto, { nombreVigilante: 'P', nombreVigilanteEntrada: 'G', propiedadElementos: 'ATLANTIC', observaciones: 'ok' })).toEqual([]);
    expect(errores(AutorizarSalidaDto, { nombreVigilante: 'P', nombreVigilanteEntrada: 'G', propiedadElementos: 'ATLANTIC', observaciones: '   ' })).toEqual(['observaciones']);
  });
  it('admite nombreTercero para ATLANTIC y deja que la persistencia lo ignore', () => {
    expect(errores(AutorizarSalidaDto, {
      nombreVigilante: 'P', nombreVigilanteEntrada: 'G', propiedadElementos: 'ATLANTIC',
      nombreTercero: 'ACME', observaciones: 'ok',
    })).toEqual([]);
  });
  it('rechaza campos desconocidos', () => {
    expect(errores(AutorizarSalidaDto, { nombreVigilante: 'G', nombreVigilanteEntrada: 'H', propiedadElementos: 'ATLANTIC', observaciones: 'ok', vigilanteSalida: 'P' })).toEqual(['vigilanteSalida']);
  });
});
