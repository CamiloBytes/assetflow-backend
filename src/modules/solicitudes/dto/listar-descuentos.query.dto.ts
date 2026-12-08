import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';
import { PaginacionQueryDto } from '../../../common/pagination/paginacion.dto';
import { RecortarTexto } from '../../../common/transforms/recortar-texto.transform';

export class ListarDescuentosQueryDto extends PaginacionQueryDto {
  @ApiPropertyOptional({ description: 'Documento completo del colaborador vinculado', example: '0012345678' })
  @RecortarTexto()
  @IsOptional()
  @IsString()
  @MaxLength(100)
  cedula?: string;
}
