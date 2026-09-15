import { Injectable, Logger } from '@nestjs/common';
import * as XLSX from 'xlsx';
import { EstadoLaboral } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';

interface FilaEmpleadoExcel {
  identificacion: string;
  nombre: string;
  area?: string;
  cargo?: string;
  estado: string; // "activo" | "inactivo" en el archivo fuente
}

@Injectable()
export class ExcelEmpleadosService {
  private readonly logger = new Logger(ExcelEmpleadosService.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Sincroniza el estado laboral de los empleados desde el archivo/cubo de Excel de RRHH.
   * Se pensó para correr por cron (ver @nestjs/schedule) o manualmente desde un endpoint protegido.
   */
  async sincronizarDesdeArchivo(filePath: string) {
    const workbook = XLSX.readFile(filePath);
    const hoja = workbook.Sheets[workbook.SheetNames[0]];
    const filas = XLSX.utils.sheet_to_json<FilaEmpleadoExcel>(hoja);

    let actualizados = 0;
    let creados = 0;

    for (const fila of filas) {
      const estadoLaboral =
        fila.estado?.toLowerCase().trim() === 'activo' ? EstadoLaboral.ACTIVO : EstadoLaboral.INACTIVO;

      const existente = await this.prisma.empleado.findUnique({
        where: { identificacion: fila.identificacion },
      });

      const data = {
        nombre: fila.nombre,
        estadoLaboral,
        ultimaSincronizacion: new Date(),
        // Solo se marca fecha de desactivación la primera vez que pasa a inactivo
        ...(estadoLaboral === EstadoLaboral.INACTIVO && existente?.estadoLaboral !== EstadoLaboral.INACTIVO
          ? { fechaDesactivacion: new Date() }
          : {}),
      };

      if (existente) {
        await this.prisma.empleado.update({ where: { id: existente.id }, data });
        actualizados++;
      } else {
        await this.prisma.empleado.create({
          data: { identificacion: fila.identificacion, cargo: fila.cargo, ...data },
        });
        creados++;
      }
    }

    this.logger.log(`Sincronización de empleados: ${creados} creados, ${actualizados} actualizados`);
    return { creados, actualizados };
  }
}
