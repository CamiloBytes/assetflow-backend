import { TipoActivoActa, TipoOperacionActa } from '@prisma/client';
import type { TDocumentDefinitions } from 'pdfmake/interfaces';
import { GenerarActaDto } from '../dto/generar-acta.dto';
import type { FirmaDecodificada } from '../services/firma.service';
import type { InformeDevolucion } from '../../asignaciones/devolucion/informe-devolucion';

/** Token de inyección para el arreglo de generadores registrados (multi-provider). Agregar un
 * tipo de activo nuevo no requiere tocar el orquestador: solo registrar el generador acá. */
export const ACTA_GENERATORS = 'ACTA_GENERATORS';

/** Firmas ya decodificadas y validadas (ver FirmaService), listas para insertarse en el PDF.
 * Cada Generator decide si las usa, dónde, y si son obligatorias (validar()). */
export interface FirmasParaActa {
  quienEntrega?: FirmaDecodificada;
  quienRecibe?: FirmaDecodificada;
}

/**
 * Datos que el BACKEND resuelve para el acta y que el cliente no puede enviar ni alterar. Hoy solo
 * el informe consolidado de una devolución hecha con el cuestionario de inspección: el acta de
 * retorno lo consume en vez de re-derivar observaciones o estados por su cuenta.
 */
export interface ContextoActa {
  informeDevolucion?: InformeDevolucion;
}

/**
 * Contrato que debe cumplir cada generador (Diadema, PC, Pantalla, ...) x (Entrega, Devolución).
 * Agregar un tipo de activo nuevo = crear generadores que implementen esto + registrarlos en el
 * módulo; no requiere tocar ConsecutivoService, PdfBuilderService, StorageService ni el
 * controller.
 *
 * El acta se dibuja directamente en código (pdfmake) — no hay plantilla Excel ni LibreOffice de
 * por medio (ver carpeta pdf/). Esto es deliberado: generar el PDF vía LibreOffice tardaba
 * ~20s por arrancar el proceso desde cero en cada acta; dibujarlo en código toma milisegundos y
 * el servidor ya no necesita tener LibreOffice instalado. El costo es que un cambio de texto o
 * diseño del acta ahora requiere tocar código (el generador correspondiente) en vez de editar
 * directamente el .xlsx oficial — los .xlsx originales se conservan en templates/ como
 * referencia de diseño, pero ya no los lee el código.
 */
export interface ActaGenerator {
  readonly tipoActivo: TipoActivoActa;
  readonly tipoOperacion: TipoOperacionActa;

  /** Valida que el DTO traiga los campos específicos que este tipo de acta necesita. */
  validar(dto: GenerarActaDto): void;

  /** Arma la definición completa del documento (pdfmake) con los datos ya resueltos, incluidas
   * las firmas si este tipo de acta las usa. */
  construirDocumento(dto: GenerarActaDto, consecutivo: string, firmas: FirmasParaActa, contexto?: ContextoActa): TDocumentDefinitions;
}
