import { IsOptional, IsString } from 'class-validator';

export class CreateCategoriaDto {
  @IsString()
  nombreCategoria: string;

  @IsOptional()
  @IsString()
  descripcion?: string;
}
