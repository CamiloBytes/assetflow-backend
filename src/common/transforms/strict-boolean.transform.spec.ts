import { ValidationPipe } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { DevolucionDto } from '../../modules/asignaciones/dto/devolucion.dto';
import { ReaparicionDiademaDto } from '../../modules/diademas/dto/reaparicion-diadema.dto';
import { ListarConsumosQueryDto } from '../../modules/licencias/dto/listar-consumos-query.dto';

/** El mismo pipe que instala main.ts, para que el test mida el comportamiento real. */
const pipe = new ValidationPipe({
  whitelist: true,
  forbidNonWhitelisted: true,
  transform: true,
  transformOptions: { enableImplicitConversion: false },
});

async function validar<T extends object>(clase: new () => T, payload: unknown): Promise<{ dto: T; errores: string[] }> {
  const dto = plainToInstance(clase, payload, { enableImplicitConversion: false });
  let errores: string[] = [];
  try {
    await pipe.transform(dto, { type: 'body', metatype: clase });
  } catch (e) {
    const respuesta = (e as { getResponse?: () => { message?: unknown } }).getResponse?.();
    const mensaje = respuesta?.message;
    errores = Array.isArray(mensaje) ? (mensaje as string[]) : [String(e)];
  }
  return { dto, errores };
}

describe('ValidaciónPipe sin enableImplicitConversion', () => {
  describe('booleanos', () => {
    it('interpreta el string "false" como false, no como true', async () => {
      const { dto, errores } = await validar(DevolucionDto, {
        sinPlaca: 'true',
        mismaUnidadConfirmada: 'false',
        funcional: 'false',
        numeroActivoRecibido: 'ABC-1',
      });
      expect(errores).toEqual([]);
      expect(dto.mismaUnidadConfirmada).toBe(false);
      expect(dto.funcional).toBe(false);
    });

    it('interpreta el string "true" como true', async () => {
      const { dto, errores } = await validar(DevolucionDto, {
        sinPlaca: 'true',
        mismaUnidadConfirmada: 'true',
        funcional: 'true',
        nuevaPlaca: 'PLACA-NUEVA',
      });
      expect(errores).toEqual([]);
      expect(dto.mismaUnidadConfirmada).toBe(true);
    });

    it('rechaza un booleano que no sea true/false en vez de asumir true', async () => {
      const { errores } = await validar(ReaparicionDiademaDto, { funcional: 'quizá', motivo: 'prueba' });
      expect(errores.length).toBeGreaterThan(0);
      expect(errores.join(' ')).toContain('funcional');
    });

    it('no acepta "0" como true', async () => {
      const { dto } = await validar(ListarConsumosQueryDto, { activo: '0', page: '1' });
      expect(dto.activo).toBe(false);
    });
  });

  describe('la brecha que abre el string "false" en DevolucionDto', () => {
    // El backend exige nuevaPlaca cuando sinPlaca=true, mismaUnidadConfirmada=true y funcional=true.
    // Si el booleano llega como texto y se coerciona a true, la validación cruzada se salta y la
    // diadema queda DISPONIBLE sin volver a identificarse.
    it('exige nuevaPlaca cuando los tres booleanos llegan como string', async () => {
      const { errores } = await validar(DevolucionDto, {
        sinPlaca: 'true',
        mismaUnidadConfirmada: 'true',
        funcional: 'true',
      });
      expect(errores.length).toBeGreaterThan(0);
      expect(errores.join(' ')).toContain('nuevaPlaca');
    });

    it('no exige nuevaPlaca si mismaUnidadConfirmada es false de verdad', async () => {
      const { errores } = await validar(DevolucionDto, {
        sinPlaca: 'true',
        mismaUnidadConfirmada: 'false',
        funcional: 'true',
      });
      expect(errores).toEqual([]);
    });

    // Regresión verificada contra el código anterior (enableImplicitConversion: true):
    //   sinPlaca: 'false'  ->  se coercionaba a true  ->  numeroActivoRecibido dejaba de ser
    //   obligatorio  ->  el backend tomaba el camino "devolución sin placa" con una unidad que sí
    //   traía placa, sin haber registrado nunca el numeroActivoRecibido.
    it('sigue exigiendo numeroActivoRecibido cuando sinPlaca llega como "false"', async () => {
      const { dto, errores } = await validar(DevolucionDto, { sinPlaca: 'false', funcional: 'true' });
      expect(dto.sinPlaca).toBe(false);
      expect(errores.length).toBeGreaterThan(0);
      expect(errores.join(' ')).toContain('numeroActivoRecibido');
    });
  });

  describe('numéricos', () => {
    it('convierte un id numérico que llega como string en query params', async () => {
      const { dto, errores } = await validar(ListarConsumosQueryDto, { page: '2', limit: '50' });
      expect(errores).toEqual([]);
      expect(dto.page).toBe(2);
      expect(dto.limit).toBe(50);
    });

    it('sigue rechazando un page que no es numérico', async () => {
      const { errores } = await validar(ListarConsumosQueryDto, { page: 'dos' });
      expect(errores.length).toBeGreaterThan(0);
    });
  });
});