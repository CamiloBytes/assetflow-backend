import type { Worksheet } from 'exceljs';
import { TipoActivoActa, TipoOperacionActa } from '@prisma/client';
import { GenerarActaDto } from '../dto/generar-acta.dto';
import type { FirmaDecodificada } from '../services/firma.service';

/** Token de inyección para el arreglo de generadores registrados (multi-provider). Agregar un
 * tipo de activo nuevo no requiere tocar el orquestador: solo registrar el generador acá. */
export const ACTA_GENERATORS = 'ACTA_GENERATORS';

/** Firmas ya decodificadas y validadas (ver FirmaService), listas para insertarse en la
 * plantilla. Cada Generator decide si las usa, dónde, y si son obligatorias (validar()). */
export interface FirmasParaActa {
  quienEntrega?: FirmaDecodificada;
  quienRecibe?: FirmaDecodificada;
}

/**
 * Contrato que debe cumplir cada generador (Diadema, PC, Pantalla, ...) x (Entrega, Devolución).
 * Agregar un tipo de activo nuevo = crear generadores que implementen esto + registrarlos en el
 * módulo; no requiere tocar ConsecutivoService, TemplateService, PdfService, StorageService ni
 * el controller.
 */
export interface ActaGenerator {
  readonly tipoActivo: TipoActivoActa;
  readonly tipoOperacion: TipoOperacionActa;
  /** Ruta relativa a src/modules/actas-generador/templates/ del archivo .xlsx oficial. */
  readonly plantillaArchivo: string;
  /** Nombre de la hoja dentro del .xlsx que contiene el acta real (no la de disclaimer/portada). */
  readonly plantillaHoja: string;

  /** Valida que el DTO traiga los campos específicos que este tipo de acta necesita. */
  validar(dto: GenerarActaDto): void;

  /** Reemplaza únicamente los campos dinámicos de la plantilla ya cargada (incluidas las firmas,
   * si este tipo de acta las usa). No debe alterar estilos, imágenes, merges ni textos
   * legales/estáticos fuera de lo estrictamente dinámico. */
  rellenar(ws: Worksheet, dto: GenerarActaDto, consecutivo: string, firmas: FirmasParaActa): void;
}
