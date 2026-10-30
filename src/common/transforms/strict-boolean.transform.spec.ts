import { ValidationPipe } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { RolNombre } from '../enums/rol.enum';
import { DevolucionDto } from '../../modules/asignaciones/dto/devolucion.dto';
import { normalizarRespuestasDevolucion } from '../../modules/asignaciones/devolucion/respuestas-devolucion';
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
        funcional: 'false',
        fallasPrincipales: ['SIN_CONEXION'],
        placaVisible: 'true',
        numeroPlaca: 'ABC-1',
      });
      expect(errores).toEqual([]);
      expect(dto.funcional).toBe(false);
      expect(dto.placaVisible).toBe(true);
    });

    it('interpreta el string "true" como true', async () => {
      const { dto, errores } = await validar(DevolucionDto, {
        funcional: 'true',
        danioFisico: 'false',
        placaVisible: 'false',
        identidadConfirmada: 'true',
        metodoConfirmacion: 'SERIAL',
      });
      expect(errores).toEqual([]);
      expect(dto.identidadConfirmada).toBe(true);
      expect(dto.danioFisico).toBe(false);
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
    // Las preguntas del cuestionario dependen de las respuestas booleanas anteriores (qué aplica y
    // qué es obligatorio). Si un "false" llegara coercionado a true, se pediría la rama equivocada:
    // p. ej. una unidad SIN placa visible se trataría como "con placa" y nunca se exigiría confirmar
    // su identidad, dejándola pasar como identificada.
    async function respuestaDelNormalizador(payload: Record<string, unknown>) {
      const { dto, errores } = await validar(DevolucionDto, payload);
      expect(errores).toEqual([]);
      try {
        normalizarRespuestasDevolucion(dto, RolNombre.TECNICO);
        return undefined;
      } catch (e) {
        return (e as { getResponse: () => { faltantes: string[]; noAplican: string[] } }).getResponse();
      }
    }

    it('placaVisible="false" activa la rama sin placa: exige confirmar la identidad (no pide numeroPlaca)', async () => {
      const r = await respuestaDelNormalizador({ funcional: 'true', danioFisico: 'false', placaVisible: 'false' });
      expect(r?.faltantes).toEqual(['identidadConfirmada']);
    });

    it('funcional="false" activa la rama no funcional: el daño físico ya no aplica', async () => {
      const r = await respuestaDelNormalizador({
        funcional: 'false',
        danioFisico: 'true',
        fallasPrincipales: ['SIN_CONEXION'],
        placaVisible: 'true',
        numeroPlaca: 'ABC-1',
      });
      expect(r?.noAplican).toEqual(['danioFisico']);
    });

    it('identidadConfirmada="false" NO pide método de confirmación', async () => {
      const r = await respuestaDelNormalizador({
        funcional: 'true',
        danioFisico: 'false',
        placaVisible: 'false',
        identidadConfirmada: 'false',
        // Sin confirmar, lo único que se pide es describir la unidad (no el método de confirmación).
        descripcionUnidadRecibida: 'Diadema negra sin placa',
      });
      expect(r).toBeUndefined();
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