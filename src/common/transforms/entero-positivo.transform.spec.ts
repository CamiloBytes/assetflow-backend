import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { CreateLoteDiademasDto } from '../../modules/diademas/dto/create-lote-diademas.dto';
import { CrearTrasladoDto } from '../../modules/traslados/dto/traslados.dto';

describe('IDs positivos en los DTO', () => {
  const validar = (dto: object) => validateSync(dto, { whitelist: true, forbidNonWhitelisted: true });

  it('acepta números y cadenas decimales en IDs individuales y arreglos', () => {
    const dto = plainToInstance(CrearTrasladoDto, { motivo: '  Prueba  ', idsActivos: ['12', 13], idSedeDestino: '3' });
    expect(validar(dto)).toEqual([]);
    expect(dto).toMatchObject({ motivo: 'Prueba', idsActivos: [12, 13], idSedeDestino: 3 });
  });

  it.each([true, false, '', ' ', '1e2', '2.5', 2.5, -1, '0', Number.MAX_SAFE_INTEGER + 1])(
    'rechaza %p como ID',
    id => {
      const dto = plainToInstance(CrearTrasladoDto, { motivo: 'Prueba', idsActivos: [id], idSedeDestino: id });
      expect(validar(dto).map(error => error.property)).toEqual(expect.arrayContaining(['idsActivos', 'idSedeDestino']));
    },
  );

  it('valida los campos heredados y las unidades del lote de dispositivos', () => {
    const datos = { idProveedor: '1', fechaIngreso: '2026-11-22', valorTotal: '10', idTipoActivo: '2', idSede: '3' };
    expect(validar(plainToInstance(CreateLoteDiademasDto, { ...datos, unidades: [{ numeroActivo: 'P1' }] }))).toEqual([]);
    expect(validar(plainToInstance(CreateLoteDiademasDto, { ...datos, unidades: [{ numeroActivo: 5 }] })))
      .toEqual([expect.objectContaining({ property: 'unidades' })]);
  });
});
