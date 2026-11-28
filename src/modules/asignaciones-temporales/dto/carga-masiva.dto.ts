import { RecortarTexto } from '../../../common/transforms/recortar-texto.transform';
import { EnteroPositivo } from '../../../common/transforms/entero-positivo.transform';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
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

export const MAX_FILAS_CARGA_MASIVA = 200;

/** Datos generales de la carga (paso 1). Se usan tal cual en validar (multipart) y en confirmar. */
export class DatosGeneralesCargaDto {
  @ApiProperty({ description: 'Id de la campaña (Area)' })
  @EnteroPositivo()
  @IsInt({ message: 'idArea debe ser un entero' })
  @IsPositive({ message: 'idArea debe ser positivo' })
  idArea!: number;

  @ApiProperty({ example: '987654321' })
  @RecortarTexto()
  @IsString()
  @IsNotEmpty({ message: 'La cédula del formador es obligatoria' })
  @Matches(/^[0-9A-Za-z.-]{5,20}$/, { message: 'La cédula del formador no es válida' })
  cedulaFormador!: string;

  @ApiProperty({ example: 'Carlos Rodríguez' })
  @RecortarTexto()
  @IsString()
  @IsNotEmpty({ message: 'El nombre del formador es obligatorio' })
  @MaxLength(150)
  nombreFormador!: string;
}

const FORMATO_FIRMA = /^data:image\/(png|jpe?g);base64,[A-Za-z0-9+/]+=*$/;

export class FilaCargaDto {
  @ApiProperty() @IsString() @MaxLength(50) documento!: string;
  @ApiProperty() @IsString() @MaxLength(150) nombre!: string;
  @ApiProperty() @IsString() @MaxLength(50) placa!: string;

  @ApiProperty({ description: 'Firma digital del asesor (data URL PNG/JPEG). Va en su acta IT-F-44.' })
  @IsString()
  @Matches(FORMATO_FIRMA, { message: 'La firma del asesor debe ser una imagen PNG/JPEG en base64 (data URL)' })
  firma!: string;
}

export class ConfirmarCargaMasivaDto extends DatosGeneralesCargaDto {
  @ApiProperty({ type: [FilaCargaDto], description: `Filas ya validadas, cada una con la firma de su asesor (máx. ${MAX_FILAS_CARGA_MASIVA}). El backend las revalida.` })
  @IsArray()
  @ArrayMinSize(1, { message: 'La carga no tiene filas' })
  @ArrayMaxSize(MAX_FILAS_CARGA_MASIVA, { message: `Máximo ${MAX_FILAS_CARGA_MASIVA} filas por carga` })
  @ValidateNested({ each: true })
  @Type(() => FilaCargaDto)
  filas!: FilaCargaDto[];

  @ApiProperty({ description: 'Sede para el consecutivo del acta (igual que en la asignación individual)' })
  @RecortarTexto()
  @IsString()
  @IsNotEmpty({ message: 'La sede es obligatoria' })
  @MaxLength(60)
  sede!: string;

  @ApiProperty({ description: 'Firma de quien entrega (TI), única; se usa en todas las actas de la carga' })
  @IsString()
  @Matches(FORMATO_FIRMA, { message: 'firmaEntrega debe ser una imagen PNG/JPEG en base64 (data URL)' })
  firmaEntrega!: string;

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
  @ApiPropertyOptional() @IsOptional() @IsString() firma?: string;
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
  @ApiPropertyOptional({ description: 'Filtra por campaña (Area)' }) @IsOptional() @EnteroPositivo() @IsInt() @IsPositive() idArea?: number;
  @ApiPropertyOptional({ description: 'Busca por código TMP, nombre o cédula del formador' }) @IsOptional() @IsString() @MaxLength(100) q?: string;
}
