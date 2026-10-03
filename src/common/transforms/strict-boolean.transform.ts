import { Transform, TransformFnParams } from 'class-transformer';

const VERDADEROS = new Set(['true', '1']);
const FALSOS = new Set(['false', '0']);

/**
 * Convierte a booleano SOLO las tres formas inequívocas de expressarlo, y deja intacto
 * cualquier otro valor para que `@IsBoolean()` lo rechace con un 400 explícito.
 *
 * Por qué existe: con `enableImplicitConversion: true` en el ValidationPipe global, class-transformer
 * convertía cualquier string no vacío a `true` ANTES de que `@Transform` pudiera intervenir, así que
 * un cliente que enviara `"false"` ( habitual al mandar un `<input type="hidden">` o un param de
 * query) activaba el camino bueno de la máquina de estados. En `DevolucionDto` eso permitía saltarse
 * la obligatoriedad de `nuevaPlaca` y dejar una diadema sin placa como `DISPONIBLE` sin volver a
 * identificarla.
 *
 * Acepta además 1 y 0 porque los query params de Express siempre llegan como string.
 */
export function StrictBoolean(): PropertyDecorator {
  return Transform(({ value }: TransformFnParams) => {
    if (typeof value === 'boolean') return value;
    if (typeof value === 'number') return value === 1 ? true : value === 0 ? false : value;

    if (typeof value === 'string') {
      const normalizado = value.trim().toLowerCase();
      if (VERDADEROS.has(normalizado)) return true;
      if (FALSOS.has(normalizado)) return false;
    }

    // No se toca: si no es una forma reconocida, la validación debe fallar y decir qué se espera.
    return value;
  });
}