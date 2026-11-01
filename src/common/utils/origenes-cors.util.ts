/** Orígenes del frontend a partir de `CORS_ORIGIN` (lista separada por comas). */
export function listarOrigenesCors(valor: string | undefined): string[] {
  return (valor ?? '')
    .split(',')
    .map((origen) => origen.trim().replace(/\/+$/, ''))
    .filter(Boolean);
}
