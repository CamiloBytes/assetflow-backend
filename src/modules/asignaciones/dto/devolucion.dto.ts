import { TipoAfectacion } from '@prisma/client';
import { ArrayUnique, IsArray, IsBoolean, IsEnum, IsOptional, IsString } from 'class-validator';
import { StrictBoolean } from '../../../common/transforms/strict-boolean.transform';
import { FallaFuncional, MetodoConfirmacionIdentidad } from '../devolucion/devolucion.enums';

/**
 * Respuestas del cuestionario de inspección de una devolución (ver PREGUNTAS_DEVOLUCION).
 *
 * Aquí solo se valida el TIPO de cada respuesta. Qué preguntas son obligatorias y cuáles no aplican
 * según las respuestas anteriores lo decide normalizarRespuestasDevolucion() recorriendo el árbol
 * de preguntas, que es la fuente única de esas reglas (y lo que publica
 * GET /asignaciones/devolucion/preguntas).
 *
 * Deliberadamente NO existe ningún campo de resultado, clasificación ni estado final: el
 * ValidationPipe global (forbidNonWhitelisted) rechaza con 400 cualquier intento de enviarlo. El
 * resultado lo calcula siempre el backend a partir de estas respuestas.
 */
export class DevolucionDto {
  // --- 1. Funcionamiento ---

  @IsBoolean()
  @StrictBoolean()
  funcional!: boolean;

  // --- 2. Rama funcional: daño físico ---

  @IsOptional()
  @IsBoolean()
  @StrictBoolean()
  danioFisico?: boolean;

  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsEnum(TipoAfectacion, {
    each: true,
    message: `tiposDanio debe contener solo: ${Object.values(TipoAfectacion).join(', ')}`,
  })
  tiposDanio?: TipoAfectacion[];

  @IsOptional()
  @IsString()
  observacionDanio?: string;

  @IsOptional()
  @IsBoolean()
  @StrictBoolean()
  afectaFuncionamiento?: boolean;

  // --- 3. Rama NO funcional ---

  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsEnum(FallaFuncional, {
    each: true,
    message: `fallasPrincipales debe contener solo: ${Object.values(FallaFuncional).join(', ')}`,
  })
  fallasPrincipales?: FallaFuncional[];

  @IsOptional()
  @IsString()
  descripcionFalla?: string;

  @IsOptional()
  @IsBoolean()
  @StrictBoolean()
  defectoFabricante?: boolean;

  // --- 4. Identificación ---

  @IsBoolean()
  @StrictBoolean()
  placaVisible!: boolean;

  @IsOptional()
  @IsString()
  numeroPlaca?: string;

  @IsOptional()
  @IsBoolean()
  @StrictBoolean()
  identidadConfirmada?: boolean;

  @IsOptional()
  @IsEnum(MetodoConfirmacionIdentidad, {
    message: `metodoConfirmacion debe ser uno de: ${Object.values(MetodoConfirmacionIdentidad).join(', ')}`,
  })
  metodoConfirmacion?: MetodoConfirmacionIdentidad;

  @IsOptional()
  @IsString()
  observacionMetodo?: string;

  // Serial leído en la unidad recibida. Obligatorio si el método de confirmación es SERIAL (el
  // backend lo compara con el registrado); opcional, como `serialObservado`, si no se confirmó.
  @IsOptional()
  @IsString()
  serialRecibido?: string;

  // Sin placa y sin confirmar: el serial que se alcance a ver, si lo hay.
  @IsOptional()
  @IsString()
  serialObservado?: string;

  // Sin placa y sin confirmar: cómo es la unidad (marca, modelo, color, señas). Es lo único con lo
  // que luego se la podrá comparar contra el inventario.
  @IsOptional()
  @IsString()
  descripcionUnidadRecibida?: string;

  // Solo ADMIN_ACTIVOS_TI (403 para cualquier otro rol).
  @IsOptional()
  @IsString()
  nuevaPlaca?: string;

  // --- Complemento libre (no determina el resultado) ---

  @IsOptional()
  @IsString()
  observacionesDevolucion?: string;
}
