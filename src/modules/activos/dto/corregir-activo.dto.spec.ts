import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ValidationPipe } from '@nestjs/common';
import { RolNombre } from '../../../common/enums/rol.enum';
import { rolPuedeRecibir } from '../../permisos/permisos.catalog';
import { CorregirActivoDto } from './corregir-activo.dto';

const errores = async (plano: object) => validate(plainToInstance(CorregirActivoDto, plano));

describe('CorregirActivoDto', () => {
  it('acepta placa, serial y valor, recortando espacios', async () => {
    const dto = plainToInstance(CorregirActivoDto, { numeroActivo: '  D-1 ', serial: ' SN ', valorActivo: '1500.50' });
    expect(await validate(dto)).toHaveLength(0);
    expect(dto).toMatchObject({ numeroActivo: 'D-1', serial: 'SN', valorActivo: 1500.5 });
  });

  it('rechaza texto vacío (o solo espacios), valor negativo y más de 2 decimales', async () => {
    expect(await errores({ numeroActivo: '   ' })).not.toHaveLength(0);
    expect(await errores({ serial: '' })).not.toHaveLength(0);
    expect(await errores({ valorActivo: -1 })).not.toHaveLength(0);
    expect(await errores({ valorActivo: 1.234 })).not.toHaveLength(0);
  });

  it('con el ValidationPipe de la app rechaza cualquier otro campo (estado, tipo, categoría...)', async () => {
    const pipe = new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true });
    const meta = { type: 'body' as const, metatype: CorregirActivoDto };
    await expect(pipe.transform({ idEstado: 1 }, meta)).rejects.toThrow();
    await expect(pipe.transform({ idTipoActivo: 3 }, meta)).rejects.toThrow();
    await expect(pipe.transform({ valorActivo: 10 }, meta)).resolves.toBeDefined();
  });
});

describe('capacidad ACTIVOS_EDITAR', () => {
  it('solo la reciben ADMIN_SISTEMA y ADMIN_ACTIVOS_TI (los técnicos e INVITADO no)', () => {
    expect(rolPuedeRecibir(RolNombre.ADMIN_SISTEMA, 'ACTIVOS_EDITAR')).toBe(true);
    expect(rolPuedeRecibir(RolNombre.ADMIN_ACTIVOS_TI, 'ACTIVOS_EDITAR')).toBe(true);
    expect(rolPuedeRecibir(RolNombre.TECNICO, 'ACTIVOS_EDITAR')).toBe(false);
    expect(rolPuedeRecibir(RolNombre.TECNICO_II, 'ACTIVOS_EDITAR')).toBe(false);
    expect(rolPuedeRecibir(RolNombre.INVITADO, 'ACTIVOS_EDITAR')).toBe(false);
  });
});
