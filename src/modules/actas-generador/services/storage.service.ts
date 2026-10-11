import {
  BadRequestException,
  ConflictException,
  Injectable,
  InternalServerErrorException,
  Logger,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as path from 'path';
import * as fs from 'fs/promises';

/**
 * Almacenamiento persistente de actas y firmas en el SISTEMA DE ARCHIVOS del servidor
 * (nunca dentro de PostgreSQL, nunca dentro del directorio de despliegue de la app).
 *
 * Estructura bajo la raíz configurable ACTAS_STORAGE_PATH:
 *
 *   <ACTAS_STORAGE_PATH>/
 *   ├── actas/
 *   │   └── 2026/09/asignacion/1043136986-772-170926-1234.pdf
 *   ├── firmas/
 *   │   ├── entrega/2026/09/FIRMA-ENTREGA-772-170926-1234-20260917-1b2c3d4e.png
 *   │   └── recibe/2026/09/FIRMA-RECIBE-772-170926-1234-20260917-5f6a7b8c.png
 *   └── .tmp/            (trabajo temporal; se limpia solo, excluir de backups)
 *
 * En la BD SOLO se guarda la ruta RELATIVA a la raíz (ej. "actas/2026/09/ACTA-....pdf"),
 * para que mover el almacenamiento no obligue a actualizar registros.
 */
@Injectable()
export class StorageService implements OnModuleInit {
  private readonly logger = new Logger(StorageService.name);

  constructor(private readonly config: ConfigService) {}

  /**
   * Verificación temprana (al arrancar el backend): la raíz de almacenamiento existe, se puede
   * crear y se puede escribir. Si falla, es preferible no levantar el servidor a descubrirlo
   * cuando un usuario intente generar la primera acta.
   */
  async onModuleInit(): Promise<void> {
    const raiz = this.raiz();
    try {
      await fs.mkdir(raiz, { recursive: true });
      const sonda = path.join(raiz, `.permisos-${process.pid}.tmp`);
      await fs.writeFile(sonda, 'ok');
      await fs.rm(sonda, { force: true });
    } catch (err) {
      throw new Error(
        `ACTAS_STORAGE_PATH="${raiz}" no es utilizable (no se pudo crear o escribir): ${(err as Error).message}. ` +
          `Verifica que el directorio exista y que el usuario que ejecuta el backend tenga permisos de lectura/escritura/creación.`,
      );
    }
    this.logger.log(`Almacenamiento de actas listo en: ${raiz}`);
  }

  /**
   * Raíz de almacenamiento. En producción ACTAS_STORAGE_PATH es OBLIGATORIA (se valida además
   * en env.validation al arrancar). En desarrollo, si no está definida, se usa "<cwd>/storage",
   * que está en .gitignore y es solo para trabajar local.
   */
  raiz(): string {
    const configurada = this.config.get<string>('ACTAS_STORAGE_PATH');
    if (configurada && configurada.trim()) {
      return path.resolve(configurada.trim());
    }
    if (this.config.get<string>('NODE_ENV') === 'production') {
      throw new Error('ACTAS_STORAGE_PATH es obligatoria en producción y no está definida.');
    }
    return path.resolve(process.cwd(), 'storage');
  }

  /** Directorio de trabajo temporal (configurable). Se limpia tras cada generación. */
  raizTemporal(): string {
    const configurada = this.config.get<string>('ACTAS_TEMP_PATH');
    if (configurada && configurada.trim()) return path.resolve(configurada.trim());
    return path.join(this.raiz(), '.tmp');
  }

  private subcarpetaPorFecha(fecha: Date): string {
    const anio = `${fecha.getUTCFullYear()}`;
    const mes = `${fecha.getUTCMonth() + 1}`.padStart(2, '0');
    return path.posix.join(anio, mes);
  }

  /**
   * Convierte una ruta relativa guardada en BD a ruta absoluta, validando que no se salga de la
   * raíz de almacenamiento (protección contra path traversal tipo "../../etc/passwd").
   */
  resolverRutaAbsoluta(rutaRelativa: string): string {
    const raiz = path.resolve(this.raiz());
    const absoluta = path.resolve(raiz, rutaRelativa);
    if (absoluta !== raiz && !absoluta.startsWith(raiz + path.sep)) {
      throw new BadRequestException('Ruta de archivo inválida.');
    }
    return absoluta;
  }

  async existe(rutaRelativa: string): Promise<boolean> {
    return fs
      .access(this.resolverRutaAbsoluta(rutaRelativa))
      .then(() => true)
      .catch(() => false);
  }

  async tamanoBytes(rutaRelativa: string): Promise<number | null> {
    try {
      const stat = await fs.stat(this.resolverRutaAbsoluta(rutaRelativa));
      return stat.size;
    } catch {
      return null;
    }
  }

  /** Borra un archivo ya guardado (se usa para compensar si falla el registro en BD). */
  async eliminar(rutaRelativa: string): Promise<void> {
    await fs.rm(this.resolverRutaAbsoluta(rutaRelativa), { force: true }).catch(() => undefined);
  }

  /**
   * Guarda el PDF del acta en actas/<AAAA>/<MM>/ y devuelve la ruta RELATIVA + el tamaño.
   * Crea los directorios que falten (el administrador solo crea la raíz en el despliegue).
   */
  async guardarActa(
    rutaPdfTemporal: string,
    fecha: Date,
    nombreArchivo: string,
    permitirSobrescribir: boolean,
    tipoOperacion: string,
  ): Promise<{ rutaRelativa: string; tamanoBytes: number }> {
    // Subcarpeta por operación: asignación y devolución de un mismo registro comparten nombre
    // ("<documento>-<consecutivo>.pdf"), y así no se pisan.
    const rutaRelativa = path.posix.join(
      'actas',
      this.subcarpetaPorFecha(fecha),
      tipoOperacion.toLowerCase(),
      nombreArchivo,
    );
    const absoluta = this.resolverRutaAbsoluta(rutaRelativa);

    await this.asegurarDirectorio(path.dirname(absoluta));

    if (!permitirSobrescribir && (await this.existe(rutaRelativa))) {
      throw new ConflictException(`Ya existe un archivo de acta en "${rutaRelativa}".`);
    }

    try {
      await fs.copyFile(rutaPdfTemporal, absoluta);
      const stat = await fs.stat(absoluta);
      return { rutaRelativa, tamanoBytes: stat.size };
    } catch (err) {
      throw new InternalServerErrorException(`No se pudo guardar el acta en el almacenamiento: ${(err as Error).message}`);
    }
  }

  /**
   * Guarda una firma (ya decodificada y validada por FirmaService) como archivo de imagen en
   * firmas/<entrega|recibe>/<AAAA>/<MM>/ y devuelve la ruta RELATIVA.
   */
  async guardarFirma(
    buffer: Buffer,
    quien: 'ENTREGA' | 'RECIBE',
    fecha: Date,
    nombreArchivo: string,
  ): Promise<string> {
    const rutaRelativa = path.posix.join(
      'firmas',
      quien === 'ENTREGA' ? 'entrega' : 'recibe',
      this.subcarpetaPorFecha(fecha),
      nombreArchivo,
    );
    const absoluta = this.resolverRutaAbsoluta(rutaRelativa);

    await this.asegurarDirectorio(path.dirname(absoluta));

    try {
      await fs.writeFile(absoluta, buffer);
      return rutaRelativa;
    } catch (err) {
      throw new InternalServerErrorException(`No se pudo guardar la firma de "${quien}": ${(err as Error).message}`);
    }
  }

  /** Lee un archivo ya guardado (ej. la firma del perfil de un usuario). */
  async leer(rutaRelativa: string): Promise<Buffer> {
    return fs.readFile(this.resolverRutaAbsoluta(rutaRelativa));
  }

  /**
   * Guarda la firma del PERFIL de un usuario en firmas/usuarios/<id>.<ext>, reemplazando la
   * anterior. Es la firma "vigente"; cada acta además conserva su propia copia (ver
   * ActasGeneradorService), así que cambiarla no altera actas ya emitidas.
   */
  async guardarFirmaUsuario(buffer: Buffer, usuarioId: number, extension: 'png' | 'jpg'): Promise<string> {
    const rutaRelativa = path.posix.join('firmas', 'usuarios', `${usuarioId}.${extension}`);
    await this.asegurarDirectorio(path.dirname(this.resolverRutaAbsoluta(rutaRelativa)));
    for (const ext of ['png', 'jpg']) {
      if (ext !== extension) await this.eliminar(path.posix.join('firmas', 'usuarios', `${usuarioId}.${ext}`));
    }
    try {
      await fs.writeFile(this.resolverRutaAbsoluta(rutaRelativa), buffer);
    } catch (err) {
      throw new InternalServerErrorException(`No se pudo guardar la firma del perfil: ${(err as Error).message}`);
    }
    return rutaRelativa;
  }

  private async asegurarDirectorio(directorio: string): Promise<void> {
    try {
      await fs.mkdir(directorio, { recursive: true });
    } catch (err) {
      throw new InternalServerErrorException(
        `No se pudo crear el directorio de almacenamiento "${directorio}": ${(err as Error).message}`,
      );
    }
  }
}
