import { EnteroPositivo } from '../../../common/transforms/entero-positivo.transform';
import { TipoDispositivo } from '../../../common/constants/categorias-activo.constant';
import { IsDateString, IsInt, IsOptional, IsString, Min, IsEnum } from 'class-validator';

/**
 * Campos del formulario (multipart/form-data) que acompañan al archivo .xlsx en
 * POST /dispositivos/importar. El archivo en sí llega por separado (@UploadedFile()), no en el DTO.
 */
export class ImportarLoteExcelDto {
  /** Selector del tipo de activo gestionado: DIADEMA (por defecto) o YUBIKEY. */
  @IsOptional()
  @IsEnum(TipoDispositivo)
  tipoDispositivo?: TipoDispositivo;

  @EnteroPositivo()
  @IsInt()
  idProveedor: number;

  // Sede de TODAS las unidades del archivo (id de GET /sedes). Se elige en el formulario, no va en el Excel:
  // un archivo por sede.
  @EnteroPositivo()
  @IsInt()
  @Min(1)
  idSede: number;

  @IsOptional()
  @IsString()
  ordenCompra?: string;

  @IsOptional()
  @IsString()
  numeroFactura?: string;

  @IsDateString()
  fechaIngreso: string;

  @IsOptional()
  @IsDateString()
  fechaInicioGarantia?: string;

  @IsOptional()
  @IsDateString()
  fechaFinGarantia?: string;
}
