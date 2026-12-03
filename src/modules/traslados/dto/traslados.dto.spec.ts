import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { AutorizarSalidaDto, CrearTrasladoDto } from './traslados.dto';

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
  it('valida los datos anidados del acta al crear un traslado', () => {
    const base = { idsActivos: [1], idSedeDestino: 2, motivo: 'Prueba de traslado' };
    expect(errores(CrearTrasladoDto, base)).toEqual([]);
    expect(errores(CrearTrasladoDto, { ...base, datosSalida: {} })).toEqual(['datosSalida']);
    expect(errores(CrearTrasladoDto, { ...base, datosSalida: [] })).toEqual(['datosSalida']);
    expect(errores(CrearTrasladoDto, { ...base, datosSalida: {
      nombreVigilante: 'Origen', nombreVigilanteEntrada: 'Destino', propiedadElementos: 'ATLANTIC', observaciones: 'Sin novedad',
    } })).toEqual([]);
  });

  it('rechaza campos desconocidos', () => {
    expect(errores(AutorizarSalidaDto, { nombreVigilante: 'G', nombreVigilanteEntrada: 'H', propiedadElementos: 'ATLANTIC', observaciones: 'ok', vigilanteSalida: 'P' })).toEqual(['vigilanteSalida']);
  });
});
