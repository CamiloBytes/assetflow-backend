import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsPositive,
  IsString,
  Matches,
  MaxLength,
  ValidateNested,
} from 'class-validator';

export const MAX_FILAS_CARGA_MASIVA = 500;

const recortar = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

/** Datos generales de la carga (paso 1). Se usan tal cual en validar (multipart) y en confirmar. */
export class DatosGeneralesCargaDto {
  @ApiProperty({ description: 'Id de la campaña (Area)' })
  @Type(() => Number)
  @IsInt({ message: 'idArea debe ser un entero' })
  @IsPositive({ message: 'idArea debe ser positivo' })
  idArea!: number;

  @ApiProperty({ example: '987654321' })
  @Transform(recortar)
  @IsString()
  @IsNotEmpty({ message: 'La cédula del formador es obligatoria' })
  @Matches(/^[0-9A-Za-z.-]{5,20}$/, { message: 'La cédula del formador no es válida' })
  cedulaFormador!: string;

  @ApiProperty({ example: 'Carlos Rodríguez' })
  @Transform(recortar)
  @IsString()
  @IsNotEmpty({ message: 'El nombre del formador es obligatorio' })
  @MaxLength(150)
  nombreFormador!: string;
}

export class FilaCargaDto {
  @ApiProperty() @IsString() @MaxLength(50) documento!: string;
  @ApiProperty() @IsString() @MaxLength(150) nombre!: string;
  @ApiProperty() @IsString() @MaxLength(50) placa!: string;
}

export class ConfirmarCargaMasivaDto extends DatosGeneralesCargaDto {
  @ApiProperty({ type: [FilaCargaDto], description: `Filas ya validadas (máx. ${MAX_FILAS_CARGA_MASIVA}). El backend las revalida.` })
  @IsArray()
  @ArrayMinSize(1, { message: 'La carga no tiene filas' })
  @ArrayMaxSize(MAX_FILAS_CARGA_MASIVA, { message: `Máximo ${MAX_FILAS_CARGA_MASIVA} filas por carga` })
  @ValidateNested({ each: true })
  @Type(() => FilaCargaDto)
  filas!: FilaCargaDto[];

  @ApiProperty({ description: 'Firma del formador como data URL base64 (PNG/JPEG), única para toda la carga' })
  @IsString()
  @Matches(/^data:image\/(png|jpe?g);base64,[A-Za-z0-9+/=]+$/, { message: 'firmaFormador debe ser una imagen PNG/JPEG en base64 (data URL)' })
  firmaFormador!: string;

  @ApiPropertyOptional({ description: 'Nombre del Excel original (solo trazabilidad)' })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  nombreArchivo?: string;
}

export class FilaErrorDto {
  @ApiProperty() @Type(() => Number) @IsInt() fila!: number;
  @ApiProperty() @IsString() documento!: string;
  @ApiProperty() @IsString() nombre!: string;
  @ApiProperty() @IsString() placa!: string;
  @ApiProperty({ type: [String] }) @IsArray() @IsString({ each: true }) errores!: string[];
}

export class DescargarErroresDto {
  @ApiProperty({ type: [FilaErrorDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_FILAS_CARGA_MASIVA)
  @ValidateNested({ each: true })
  @Type(() => FilaErrorDto)
  filas!: FilaErrorDto[];
}

export class ListarCargasDto {
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @IsPositive() page?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @IsPositive() limit?: number;
  @ApiPropertyOptional({ description: 'Filtra por campaña (Area)' }) @IsOptional() @Type(() => Number) @IsInt() @IsPositive() idArea?: number;
  @ApiPropertyOptional({ description: 'Busca por código TMP, nombre o cédula del formador' }) @IsOptional() @IsString() @MaxLength(100) q?: string;
}
