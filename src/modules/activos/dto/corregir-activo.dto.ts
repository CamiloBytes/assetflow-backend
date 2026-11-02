import { Transform, Type } from 'class-transformer';
import { IsInt, IsNumber, IsOptional, IsString, MaxLength, Min, MinLength } from 'class-validator';

const recortar = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

/**
 * Corrección de datos de un activo ya registrado. Solo placa, serial y valor: el resto (estado,
 * tipo, categoría, lote, fechas) cambia por sus propios flujos. Con `forbidNonWhitelisted`, mandar
 * cualquier otro campo responde 400.
 */
export class CorregirActivoDto {
  @IsOptional()
  @Transform(recortar)
  @IsString()
  @MinLength(1)
  @MaxLength(50)
  numeroActivo?: string;

  @IsOptional()
  @Transform(recortar)
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  serial?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  valorActivo?: number;

  // SOLO para completar un activo que todavía no tiene sede (anteriores a que fuera obligatoria). Si ya
  // tiene una, cambiarla es un traslado y se rechaza aquí.
  @IsOptional()
  @IsInt()
  @Min(1)
  @Type(() => Number)
  idSede?: number;
}
