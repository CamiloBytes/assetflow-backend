import { BadRequestException, Injectable } from '@nestjs/common';
import * as XLSX from 'xlsx';
import { EstadoActivo, Prisma } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { exigirSedeActiva } from '../sede-activo.util';
import { validarArchivoXlsx } from '../../../common/utils/validar-xlsx.util';

interface FilaLoteExcel {
  numero_activo?: string | number;
  marca?: string;
  modelo?: string;
  serial?: string;
  valor_unitario?: string | number;
}

interface FilaError {
  fila: number; // número real de fila en el Excel (1 = encabezado, datos empiezan en 2)
  columna: string;
  mensaje: string;
}

export interface DatosLoteExcel {
  idProveedor: number;
  /** Sede de todas las unidades del archivo; se elige en el formulario, no en el Excel. */
  idSede: number;
  ordenCompra?: string;
  numeroFactura?: string;
  fechaIngreso: string;
  fechaInicioGarantia?: string;
  fechaFinGarantia?: string;
}

export interface OpcionesImportacion {
  /** Devuelve un mensaje de error si la placa no cumple el formato del tipo de dispositivo. */
  validarPlaca?: (placa: string) => string | null;
  /** Marca a usar cuando la fila no la trae (ej. YUBICO). */
  marcaPorDefecto?: string;
}

const ENCABEZADOS = ['numero_activo', 'marca', 'modelo', 'serial', 'valor_unitario'] as const;

/**
 * Carga masiva de inventario nuevo por Excel: cada carga se registra como UN LoteCompra
 * (nombre autogenerado tipo "LOTE-DIADEMAS-2026-001"), sin importar cuántas combinaciones
 * marca/modelo distintas traiga el archivo (cada una resuelve/crea su propio TipoActivo).
 * Todo o nada: si hay algún error de validación, no se crea ni el lote ni ningún activo.
 * Distinto de ExcelHistoricoActivosService (que reconstruye asignaciones/devoluciones ya
 * ocurridas); este importa inventario NUEVO, sin asignaciones.
 */
@Injectable()
export class ExcelLoteActivosService {
  constructor(private readonly prisma: PrismaService) {}

  async importar(
    buffer: Buffer,
    datos: DatosLoteExcel,
    idCategoriaActivo: number,
    usuarioId: number,
    opciones: OpcionesImportacion = {},
  ) {
    const categoria = await this.prisma.categoriaActivo.findUnique({ where: { id: idCategoriaActivo } });
    if (!categoria) throw new BadRequestException('Categoría de activo no encontrada.');

    const proveedor = await this.prisma.proveedor.findUnique({ where: { id: datos.idProveedor } });
    if (!proveedor) throw new BadRequestException(`No existe el proveedor con id ${datos.idProveedor}.`);

    await exigirSedeActiva(this.prisma, datos.idSede);

    const filas = this.leerFilas(buffer);
    if (filas.length === 0) {
      throw new BadRequestException(
        'El archivo no contiene filas de datos (revisa que la hoja "Datos" tenga el encabezado y al menos una fila).',
      );
    }

    // Marca por defecto (ej. YUBICO para YubiKey) cuando la fila no la trae.
    if (opciones.marcaPorDefecto) {
      for (const fila of filas) if (!fila.marca?.toString().trim()) fila.marca = opciones.marcaPorDefecto;
    }

    const errores = await this.validarFilas(filas, opciones.validarPlaca);
    if (errores.length > 0) {
      throw new BadRequestException({
        statusCode: 400,
        message: `El archivo tiene ${errores.length} error(es). No se cargó ningún registro (todo o nada).`,
        errores,
      });
    }

    try {
      return await this.prisma.$transaction(async (tx) => {
        const nombreLote = await this.generarNombreLote(tx, categoria.nombreCategoria);

        const lote = await tx.loteCompra.create({
          data: {
            nombre: nombreLote,
            idProveedor: datos.idProveedor,
            ordenCompra: datos.ordenCompra,
            numeroFactura: datos.numeroFactura,
            fechaIngreso: new Date(datos.fechaIngreso),
            fechaInicioGarantia: datos.fechaInicioGarantia ? new Date(datos.fechaInicioGarantia) : undefined,
            fechaFinGarantia: datos.fechaFinGarantia ? new Date(datos.fechaFinGarantia) : undefined,
            valorTotal: this.calcularValorTotal(filas),
          },
        });

        const estadoDisponible = await tx.estado.findUniqueOrThrow({ where: { nombreEstado: EstadoActivo.DISPONIBLE } });
        const tipoActivoCache = new Map<string, number>();
        const activosCreados: { id: number; numeroActivo: string; serial: string | null; valorActivo: unknown }[] = [];

        for (const fila of filas) {
          const idTipoActivo = await this.resolverTipoActivo(
            tx,
            tipoActivoCache,
            idCategoriaActivo,
            String(fila.marca).trim(),
            fila.modelo,
          );

          const activo = await tx.activo.create({
            data: {
              numeroActivo: String(fila.numero_activo).trim(),
              serial: fila.serial?.toString().trim() || undefined,
              idCategoriaActivo,
              idTipoActivo,
              idLoteCompra: lote.id,
              idSede: datos.idSede,
              fechaIngreso: new Date(datos.fechaIngreso),
              valorActivo: this.parseNumero(fila.valor_unitario),
              idEstado: estadoDisponible.id,
            },
          });

          await tx.historialActivo.create({
            data: {
              idActivo: activo.id,
              idUsuario: usuarioId,
              accion: 'INGRESO',
              detalles: { origen: 'carga_masiva_excel', idLoteCompra: lote.id, nombreLote, idSede: datos.idSede },
            },
          });

          activosCreados.push({
            id: activo.id,
            numeroActivo: activo.numeroActivo,
            serial: activo.serial,
            valorActivo: activo.valorActivo,
          });
        }

        return {
          lote: {
            id: lote.id,
            nombre: lote.nombre,
            idProveedor: lote.idProveedor,
            numeroFactura: lote.numeroFactura,
            fechaIngreso: lote.fechaIngreso,
            valorTotal: lote.valorTotal,
            cantidadActivos: activosCreados.length,
          },
          activos: activosCreados,
        };
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new BadRequestException(
          'Se generó un choque al nombrar el lote por una carga simultánea de otro archivo. Intenta subir el archivo de nuevo.',
        );
      }
      throw err;
    }
  }

  /** Genera el .xlsx de plantilla oficial (hoja "Datos" + hoja "Instrucciones"). */
  generarPlantilla(): Buffer {
    const hojaDatos = XLSX.utils.aoa_to_sheet([[...ENCABEZADOS]]);
    hojaDatos['!cols'] = [{ wch: 18 }, { wch: 20 }, { wch: 20 }, { wch: 20 }, { wch: 16 }];

    const instrucciones: (string | undefined)[][] = [
      ['Columna', 'Obligatoria', 'Descripción'],
      ['numero_activo', 'Sí', 'Placa única del activo. No puede repetirse en el archivo ni existir ya en el sistema.'],
      ['marca', 'Sí', 'Marca del tipo de activo (ej. LOGITECH).'],
      ['modelo', 'No', 'Modelo del tipo de activo (ej. H390). Si se deja vacío, se agrupa solo por marca.'],
      ['serial', 'No', 'Serial de fábrica. Si se informa, debe ser único (ni repetido en el archivo ni ya existente).'],
      ['valor_unitario', 'No', 'Valor individual del activo. Solo números, sin separador de miles ni símbolo de moneda.'],
      [],
      ['Notas:'],
      ['- No cambies el nombre de la hoja "Datos" ni el de sus columnas.'],
      ['- Cada fila de la hoja "Datos" es una unidad física distinta.'],
      ['- El proveedor, la factura, la fecha de ingreso y la SEDE (77-1, 77-2 o TOBERIN) se eligen al subir el archivo, no en el Excel. Todas las unidades del archivo quedan en esa sede: sube un archivo por sede.'],
      ['- Si el archivo tiene errores, no se carga nada (todo o nada); revisa el detalle fila por fila que devuelve el sistema.'],
    ];
    const hojaInstrucciones = XLSX.utils.aoa_to_sheet(instrucciones);
    hojaInstrucciones['!cols'] = [{ wch: 20 }, { wch: 12 }, { wch: 90 }];

    const libro = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(libro, hojaDatos, 'Datos');
    XLSX.utils.book_append_sheet(libro, hojaInstrucciones, 'Instrucciones');

    return XLSX.write(libro, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
  }

  private leerFilas(buffer: Buffer): FilaLoteExcel[] {
    validarArchivoXlsx(buffer);
    let workbook: XLSX.WorkBook;
    try {
      workbook = XLSX.read(buffer, { type: 'buffer' });
    } catch {
      throw new BadRequestException('El archivo no se pudo leer como Excel (.xlsx). ¿Está corrupto o no es .xlsx?');
    }

    const nombreHoja = workbook.SheetNames.includes('Datos') ? 'Datos' : workbook.SheetNames[0];
    const hoja = nombreHoja ? workbook.Sheets[nombreHoja] : undefined;
    if (!hoja) {
      throw new BadRequestException('El archivo no contiene ninguna hoja con datos.');
    }

    const filas = XLSX.utils.sheet_to_json<FilaLoteExcel>(hoja, { defval: '' });
    // Descarta filas completamente vacías (comunes al final de un Excel por formato "sobrante").
    return filas.filter((fila) => ENCABEZADOS.some((col) => String(fila[col] ?? '').trim() !== ''));
  }

  private async validarFilas(filas: FilaLoteExcel[], validarPlaca?: (placa: string) => string | null): Promise<FilaError[]> {
    const errores: FilaError[] = [];
    const numerosVistos = new Map<string, number>();
    const serialesVistos = new Map<string, number>();

    filas.forEach((fila, idx) => {
      const numeroFila = idx + 2; // fila 1 = encabezado

      const numeroActivo = fila.numero_activo?.toString().trim();
      if (!numeroActivo) {
        errores.push({ fila: numeroFila, columna: 'numero_activo', mensaje: 'Campo obligatorio vacío.' });
      } else if (numerosVistos.has(numeroActivo)) {
        errores.push({
          fila: numeroFila,
          columna: 'numero_activo',
          mensaje: `Placa duplicada dentro del archivo (ya aparece en la fila ${numerosVistos.get(numeroActivo)}).`,
        });
      } else {
        numerosVistos.set(numeroActivo, numeroFila);
        const errorFormato = validarPlaca?.(numeroActivo);
        if (errorFormato) errores.push({ fila: numeroFila, columna: 'numero_activo', mensaje: errorFormato });
      }

      const marca = fila.marca?.toString().trim();
      if (!marca) {
        errores.push({ fila: numeroFila, columna: 'marca', mensaje: 'Campo obligatorio vacío.' });
      }

      const serial = fila.serial?.toString().trim();
      if (serial) {
        if (serialesVistos.has(serial)) {
          errores.push({
            fila: numeroFila,
            columna: 'serial',
            mensaje: `Serial duplicado dentro del archivo (ya aparece en la fila ${serialesVistos.get(serial)}).`,
          });
        } else {
          serialesVistos.set(serial, numeroFila);
        }
      }

      const valorCrudo = fila.valor_unitario;
      if (valorCrudo !== undefined && valorCrudo !== null && String(valorCrudo).trim() !== '') {
        const valor = this.parseNumero(valorCrudo);
        if (valor === undefined || valor < 0) {
          errores.push({
            fila: numeroFila,
            columna: 'valor_unitario',
            mensaje: 'Debe ser un número mayor o igual a 0 (sin separador de miles ni símbolo de moneda).',
          });
        }
      }
    });

    const numerosActivo = [...numerosVistos.keys()];
    const seriales = [...serialesVistos.keys()];

    const [conMismaPlaca, conMismoSerial] = await Promise.all([
      numerosActivo.length
        ? this.prisma.activo.findMany({ where: { numeroActivo: { in: numerosActivo } }, select: { numeroActivo: true } })
        : Promise.resolve([]),
      seriales.length
        ? this.prisma.activo.findMany({ where: { serial: { in: seriales } }, select: { serial: true } })
        : Promise.resolve([]),
    ]);

    for (const existente of conMismaPlaca) {
      errores.push({
        fila: numerosVistos.get(existente.numeroActivo)!,
        columna: 'numero_activo',
        mensaje: `La placa "${existente.numeroActivo}" ya existe en el sistema.`,
      });
    }
    for (const existente of conMismoSerial) {
      if (!existente.serial) continue;
      errores.push({
        fila: serialesVistos.get(existente.serial)!,
        columna: 'serial',
        mensaje: `El serial "${existente.serial}" ya existe en el sistema.`,
      });
    }

    return errores.sort((a, b) => a.fila - b.fila || a.columna.localeCompare(b.columna));
  }

  private async resolverTipoActivo(
    tx: Prisma.TransactionClient,
    cache: Map<string, number>,
    idCategoriaActivo: number,
    marca: string,
    modeloCrudo?: string,
  ): Promise<number> {
    const modelo = modeloCrudo?.toString().trim() || undefined;
    const identificadorPadre = (modelo ? `${marca}-${modelo}` : marca).toUpperCase();

    const cacheado = cache.get(identificadorPadre);
    if (cacheado) return cacheado;

    const tipoActivo = await tx.tipoActivo.upsert({
      where: { idCategoriaActivo_identificadorPadre: { idCategoriaActivo, identificadorPadre } },
      update: {},
      create: { idCategoriaActivo, identificadorPadre, marca: marca.toUpperCase(), modelo },
    });
    cache.set(identificadorPadre, tipoActivo.id);
    return tipoActivo.id;
  }

  private async generarNombreLote(tx: Prisma.TransactionClient, nombreCategoria: string): Promise<string> {
    const slug = nombreCategoria
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^a-zA-Z0-9]+/g, '')
      .toUpperCase();
    const anio = new Date().getFullYear();
    const prefijo = `LOTE-${slug}-${anio}-`;

    const existentes = await tx.loteCompra.count({ where: { nombre: { startsWith: prefijo } } });
    const consecutivo = String(existentes + 1).padStart(3, '0');
    return `${prefijo}${consecutivo}`;
  }

  private calcularValorTotal(filas: FilaLoteExcel[]): number | undefined {
    const valores = filas.map((f) => this.parseNumero(f.valor_unitario)).filter((v): v is number => v !== undefined);
    if (valores.length === 0) return undefined;
    return valores.reduce((acc, v) => acc + v, 0);
  }

  private parseNumero(valor: unknown): number | undefined {
    if (valor === undefined || valor === null || String(valor).trim() === '') return undefined;
    const num = typeof valor === 'number' ? valor : Number(String(valor).replace(/,/g, '').trim());
    return Number.isFinite(num) ? num : undefined;
  }
}
