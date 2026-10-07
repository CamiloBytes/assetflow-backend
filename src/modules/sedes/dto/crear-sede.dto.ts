import { Transform } from 'class-transformer';
import { IsArray, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

/**
 * Alta de sede. El código es el dato que viaja al acta, así que se valida con formato laxo pero
 * se normaliza a MAYÚSCULAS (ver SedesService.create): no se imponen guiones ni prefijos porque
 * cada ciudad ya tiene su convención y agregar un dígito equivocado es más fácil que inventar un
 * formato que no existe.
 */
export class CrearSedeDto {
  @IsString()
  @MinLength(1)
  @MaxLength(20)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  codigo: string;

  @IsString()
  @MinLength(2)
  @MaxLength(100)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  nombre: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  ciudad?: string;

  /**
   * Variantes de escritura que ya vinieron en los datos (p.ej. "CALLE 77-2", "772", "TOBERÍN").
   * Se guardan como alias para que resolverSede() normalice sin tocar los registros históricos.
   */
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @MaxLength(60, { each: true })
  alias?: string[];
}