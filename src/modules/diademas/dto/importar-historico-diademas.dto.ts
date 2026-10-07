import { IsString } from 'class-validator';

/** Igual que ImportarHistoricoDto (activos/dto/importar-historico.dto.ts), sin idCategoriaActivo. */
export class ImportarHistoricoDiademasDto {
  @IsString()
  filePath: string; // ver nota de seguridad en activos.controller.ts / diademas.controller.ts
}
