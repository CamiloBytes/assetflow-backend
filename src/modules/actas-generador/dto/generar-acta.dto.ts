import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  Matches,
  ValidateNested,
} from 'class-validator';
import { TipoActivoActa, TipoOperacionActa } from '@prisma/client';
import { StrictBoolean } from '../../../common/transforms/strict-boolean.transform';

// data:image/png;base64,.... o data:image/jpeg;base64,.... Solo valida la FORMA (prefijo +
// alfabeto base64); el contenido real (tamaño, magic bytes) lo valida FirmaService antes de
// generar el documento — ver services/firma.service.ts.
const FORMATO_FIRMA_REGEX = /^data:image\/(png|jpe?g);base64,[A-Za-z0-9+/]+=*$/;

export class ActivoActaDto {
  @IsString()
  marca!: string;

  @IsOptional()
  @IsString()
  serial?: string;

  @IsString()
  placaActivo!: string;

  @IsOptional()
  @IsNumber()
  @Type(() => Number)
  valor?: number;

  @IsOptional()
  @IsString()
  tipoDiadema?: string;

  // Solo aplica en DEVOLUCION: "CON NOVEDAD" / "SIN NOVEDAD" u otro texto libre del formato oficial.
  @IsOptional()
  @IsString()
  estadoDiadema?: string;
}

export class AsignacionActaDto {
  // Solo aplica en ASIGNACION.
  @IsIn(['TEMPORAL', 'PERMANENTE'])
  tipo!: 'TEMPORAL' | 'PERMANENTE';
}

export class EmpleadoActaDto {
  @IsString()
  nombre!: string;

  @IsString()
  documento!: string;

  @IsOptional()
  @IsString()
  cargo?: string;

  @IsOptional()
  @IsString()
  companiaProceso?: string;
}

export class GenerarActaDto {
  @IsEnum(TipoActivoActa)
  tipoActivo!: TipoActivoActa;

  @IsEnum(TipoOperacionActa)
  tipoOperacion!: TipoOperacionActa;

  @IsString()
  sede!: string;

  @IsInt()
  @IsPositive()
  idRegistro!: number;

  @IsString()
  fecha!: string; // ISO (YYYY-MM-DD)

  /**
   * Código de operación (MOV-AAAA-NNNNNN) que se imprime en el acta. Opcional de entrada: el
   * servicio lo resuelve desde la asignación (`Asignacion.codigoOperacion`) y lo persiste en
   * ActaDocumento, así que el frontend no tiene que mandarlo ni puede inventar uno.
   */
  @IsOptional()
  @IsString()
  codigoOperacion?: string;

  @ValidateNested()
  @Type(() => ActivoActaDto)
  activo!: ActivoActaDto;

  @IsOptional()
  @ValidateNested()
  @Type(() => AsignacionActaDto)
  asignacion?: AsignacionActaDto;

  @IsOptional()
  @IsString()
  observaciones?: string;

  @ValidateNested()
  @Type(() => EmpleadoActaDto)
  empleadoEntrega!: EmpleadoActaDto;

  @ValidateNested()
  @Type(() => EmpleadoActaDto)
  empleadoRecibe!: EmpleadoActaDto;

  // Firma de quien realiza la entrega/asignación. Obligatoria para ASIGNACION (lo valida cada
  // Generator, no aquí, porque la obligatoriedad depende del tipo de operación). Para
  // ASIGNACION, el NOMBRE de "empleadoEntrega" lo determina el backend a partir del usuario
  // autenticado (ver ActasGeneradorService) — esta firma se asocia a ese mismo usuario, nunca a
  // un nombre libre que mande el frontend.
  @IsOptional()
  @Matches(FORMATO_FIRMA_REGEX, {
    message: 'firmaQuienEntrega debe ser una imagen PNG o JPEG en base64: "data:image/png;base64,...."',
  })
  firmaQuienEntrega?: string;

  // Firma de quien recibe (el empleado). Obligatoria para ASIGNACION.
  @IsOptional()
  @Matches(FORMATO_FIRMA_REGEX, {
    message: 'firmaQuienRecibe debe ser una imagen PNG o JPEG en base64: "data:image/png;base64,...."',
  })
  firmaQuienRecibe?: string;

  // Si ya existe un acta con el mismo tipoActivo+tipoOperacion+consecutivo, por defecto se
  // reutiliza (no se duplica silenciosamente). regenerar=true crea una nueva versión explícita.
  @IsOptional()
  @IsBoolean()
  @StrictBoolean()
  regenerar?: boolean;
}
