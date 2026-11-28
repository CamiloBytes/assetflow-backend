import { Transform } from 'class-transformer';

export function EnteroPositivo(): PropertyDecorator {
  return Transform(({ value }) => {
    const convertir = (entrada: unknown) => {
      const numero = typeof entrada === 'string' && /^\d+$/.test(entrada)
        ? Number(entrada)
        : entrada;
      if (numero == null) return numero;
      return typeof numero === 'number' && Number.isSafeInteger(numero) && numero > 0
        ? numero
        : Number.NaN;
    };
    return Array.isArray(value) ? value.map(convertir) : convertir(value);
  });
}
