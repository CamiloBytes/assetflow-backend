import { TipoLicencia } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsDateString,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  Min,
  MinLength,
} from 'class-validator';
import { StrictBoolean } from '../../../common/transforms/strict-boolean.transform';

export class CreateLicenciaDto {
  @IsString()
  @MinLength(2)
  producto!: string;

  @IsString()
  @MinLength(2)
  fabricante!: string;

  @IsOptional()
  @IsEnum(TipoLicencia)
  tipoLicencia?: TipoLicencia;

  @IsInt()
  @IsPositive()
  cantidadAdquirida!: number;

  @IsDateString()
  fechaAdquisicion!: string;

  @IsOptional()
  @IsDateString()
  fechaVencimiento?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Type(() => Number)
  costo?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Type(() => Number)
  costoRenovacion?: number;

  @IsOptional()
  @IsInt()
  @Type(() => Number)
  idAreaResponsable?: number;

  @IsOptional()
  @IsInt()
  @Type(() => Number)
  idCampanaResponsable?: number;

  /** @deprecated usar idCampanaResponsable. Se conserva por compatibilidad con el frontend actual. */
  @IsOptional()
  @IsString()
  campanaResponsable?: string;

  @IsOptional()
  @IsInt()
  @Type(() => Number)
  idProveedor?: number;

  @IsOptional()
  @IsBoolean()
  @StrictBoolean()
  renovable?: boolean;

  @IsOptional()
  @IsString()
  observaciones?: string;
}
