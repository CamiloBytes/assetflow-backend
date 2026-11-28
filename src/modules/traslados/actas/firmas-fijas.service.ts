import { ConflictException, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import * as fs from 'fs/promises';
import * as path from 'path';
import { StorageService } from '../../actas-generador/services/storage.service';
import type { FirmaImagen, FirmasFijas } from './acta-traslado.layout';

export const CARPETA_FIRMAS_FIJAS = path.posix.join('firmas', 'traslados', 'fijas');
const ARCHIVOS = { autorizador: 'autorizador.png', autorizado: 'autorizado.png' } as const;
const BYTES_MAXIMOS = 3 * 1024 * 1024;
const PIXELES_MAXIMOS_LADO = 8000;
// Caja (pt) en la que se encaja cada firma conservando su proporción.
const CAJA_FIRMA = { ancho: 135, alto: 46 };
const FIRMA_PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const LEEME = `Firmas FIJAS del formato FA-F-22 (traslados). Carpeta privada: no se versiona ni se expone por HTTP.

Coloca aquí dos imágenes PNG con estos nombres exactos:

  autorizador.png   firma de JOSE GUILLERMO FIGUEROA (jefe de servicios TI)
  autorizado.png    firma de KERLYN MERCADO (líder de logística IT)

Recomendado: PNG con fondo transparente o blanco, recortado al trazo, de hasta 3 MB. Se insertan
conservando su proporción. Sin ambos archivos (o si no son PNG válidos) la descarga de las actas
de traslado responde 409; las operaciones del traslado no se ven afectadas.
Las líneas de ACTIVOS FIJOS y VIGILANTE se firman a mano sobre el impreso.
`;

/** Valida estructura PNG (firma, IHDR primero, IEND al final, dimensiones sensatas) y devuelve su tamaño en px. */
export function leerDimensionesPng(buf: Buffer): { ancho: number; alto: number } | null {
  if (buf.length < 45 || buf.length > BYTES_MAXIMOS || !buf.subarray(0, 8).equals(FIRMA_PNG)) return null;
  let off = 8, primero = true, ancho = 0, alto = 0, fin = false;
  while (off + 12 <= buf.length) {
    const largo = buf.readUInt32BE(off), tipo = buf.toString('ascii', off + 4, off + 8);
    if (off + 12 + largo > buf.length) return null;
    if (primero) {
      if (tipo !== 'IHDR' || largo !== 13) return null;
      ancho = buf.readUInt32BE(off + 8); alto = buf.readUInt32BE(off + 12); primero = false;
    }
    off += 12 + largo;
    if (tipo === 'IEND') { fin = true; break; }
  }
  if (!fin || off !== buf.length || ancho < 1 || alto < 1 || ancho > PIXELES_MAXIMOS_LADO || alto > PIXELES_MAXIMOS_LADO) return null;
  return { ancho, alto };
}

export function encajarFirma(ancho: number, alto: number): { ancho: number; alto: number } {
  const k = Math.min(CAJA_FIRMA.ancho / ancho, CAJA_FIRMA.alto / alto);
  return { ancho: Math.round(ancho * k * 10) / 10, alto: Math.round(alto * k * 10) / 10 };
}

@Injectable()
export class FirmasFijasService implements OnModuleInit {
  private readonly logger = new Logger(FirmasFijasService.name);
  constructor(private readonly storage: StorageService) {}

  private carpeta(): string { return this.storage.resolverRutaAbsoluta(CARPETA_FIRMAS_FIJAS); }

  /** Crea la carpeta privada (<ACTAS_STORAGE_PATH>/firmas/traslados/fijas/) y deja instrucciones. No bloquea el arranque si falla. */
  async onModuleInit(): Promise<void> {
    try {
      const dir = this.carpeta();
      await fs.mkdir(dir, { recursive: true, mode: 0o700 });
      await fs.writeFile(path.join(dir, 'LEEME.txt'), LEEME, { flag: 'wx' }).catch(() => undefined);
    } catch (err) {
      this.logger.warn(`No se pudo preparar la carpeta de firmas fijas de traslados: ${(err as Error).message}`);
    }
  }

  /** 409 con mensaje claro si falta alguna firma o no es un PNG válido. Lee en cada descarga (se pueden reemplazar en caliente). */
  async cargar(): Promise<FirmasFijas> {
    const faltan: string[] = [], invalidas: string[] = [];
    const leidas: Partial<Record<keyof typeof ARCHIVOS, FirmaImagen>> = {};
    for (const [clave, archivo] of Object.entries(ARCHIVOS) as Array<[keyof typeof ARCHIVOS, string]>) {
      let buf: Buffer;
      try { buf = await fs.readFile(path.join(this.carpeta(), archivo)); } catch { faltan.push(archivo); continue; }
      const dim = leerDimensionesPng(buf);
      if (!dim) { invalidas.push(archivo); continue; }
      const { ancho, alto } = encajarFirma(dim.ancho, dim.alto);
      leidas[clave] = { dataUrl: `data:image/png;base64,${buf.toString('base64')}`, ancho, alto };
    }
    if (faltan.length || invalidas.length) {
      const partes = [faltan.length ? `faltan ${faltan.join(' y ')}` : '', invalidas.length ? `no es una imagen PNG válida: ${invalidas.join(' y ')}` : ''].filter(Boolean);
      throw new ConflictException(`No se puede generar el acta: las firmas fijas del formato FA-F-22 no están disponibles (${partes.join('; ')}). Pide al administrador que las coloque en ${CARPETA_FIRMAS_FIJAS}/ del almacenamiento de actas.`);
    }
    return { autorizador: leidas.autorizador!, autorizado: leidas.autorizado! };
  }
}
