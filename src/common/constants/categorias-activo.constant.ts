/**
 * Diademas es hoy la única categoría con datos reales (Etapa 1), pero ya tiene su propio
 * módulo dedicado (`/diademas`, lectura y escritura). El módulo genérico `/activos` queda
 * reservado para las categorías que se agreguen en Etapa 2 (PC, Pantallas, etc.) y por eso
 * excluye Diademas de sus listados/creación — ver `activos.service.ts`/`activos.controller.ts`.
 * Constante centralizada para no repetir el id "1" en cada módulo que necesita distinguirla.
 */
export const CATEGORIA_DIADEMA_ID = 1;
