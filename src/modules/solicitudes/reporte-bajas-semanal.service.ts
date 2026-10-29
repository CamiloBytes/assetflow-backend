import { Injectable, Logger } from '@nestjs/common';
import { EstadoActivo, EstadoSolicitud, TipoSolicitud } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { MailService } from '../../shared/mail/mail.service';
import { RolNombre } from '../../common/enums/rol.enum';

export interface FilaBaja {
  tipo: string;
  serial: string;
  placa: string;
  observacion: string;
}

export interface ResumenReporteBajas {
  desde: Date;
  hasta: Date;
  totalBajas: number;
  destinatarios: number;
  enviados: number;
}

/** Quienes reciben el reporte: los que resuelven las bajas. */
const ROLES_DESTINATARIOS = [RolNombre.TECNICO_II, RolNombre.ADMIN_ACTIVOS_TI];

/** Colombia no tiene horario de verano: el desfase con UTC es fijo (UTC-5). */
const DESFASE_BOGOTA_MS = 5 * 3_600_000;

/**
 * Semana en curso en hora de Bogotá: del lunes 00:00 hasta `ahora`. El reporte sale el viernes
 * por la tarde, así que cubre lunes-viernes.
 */
export function ventanaSemana(ahora: Date): { desde: Date; hasta: Date } {
  const local = new Date(ahora.getTime() - DESFASE_BOGOTA_MS); // sus campos UTC son la hora de Bogotá
  const diasDesdeLunes = (local.getUTCDay() + 6) % 7;
  const lunesLocal = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() - diasDesdeLunes);
  return { desde: new Date(lunesLocal + DESFASE_BOGOTA_MS), hasta: ahora };
}

function escaparHtml(texto: string): string {
  return texto.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** Tabla del correo. Las observaciones son texto libre del usuario: siempre se escapan. */
export function construirHtmlReporte(filas: FilaBaja[], desde: Date, hasta: Date): string {
  const formato = new Intl.DateTimeFormat('es-CO', { dateStyle: 'long', timeZone: 'America/Bogota' });
  const rango = `${formato.format(desde)} al ${formato.format(hasta)}`;

  if (filas.length === 0) {
    return `<p>Reporte semanal de bajas (${rango}).</p><p>Esta semana no se dio de baja ningún activo.</p>`;
  }

  const celda = 'border:1px solid #cbd5e1;padding:6px 10px;text-align:left;';
  const encabezados = ['Tipo', 'Serial', 'Placa', 'Observación']
    .map((h) => `<th style="${celda}background:#0f172a;color:#ffffff;">${h}</th>`)
    .join('');
  const cuerpo = filas
    .map(
      (f) =>
        `<tr><td style="${celda}">${escaparHtml(f.tipo)}</td><td style="${celda}">${escaparHtml(f.serial)}</td>` +
        `<td style="${celda}">${escaparHtml(f.placa)}</td><td style="${celda}">${escaparHtml(f.observacion)}</td></tr>`,
    )
    .join('');

  return (
    `<p>Reporte semanal de bajas (${rango}).</p>` +
    `<p>Se dieron de baja <b>${filas.length}</b> activo(s) esta semana:</p>` +
    `<table style="border-collapse:collapse;font-family:Arial,sans-serif;font-size:13px;">` +
    `<thead><tr>${encabezados}</tr></thead><tbody>${cuerpo}</tbody></table>`
  );
}

@Injectable()
export class ReporteBajasSemanalService {
  private readonly logger = new Logger(ReporteBajasSemanalService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
  ) {}

  /**
   * Activos que HOY están dados de baja y cuya baja ocurrió en el rango. La baja llega por dos
   * caminos y se unen sin duplicar: una solicitud BAJA aprobada (incluye la auto-aprobación de
   * una devolución) y el cambio de estado directo a DADO_DE_BAJA. La carga histórica no cuenta:
   * no es una baja de esta semana.
   */
  async obtenerBajas(desde: Date, hasta: Date): Promise<FilaBaja[]> {
    const rango = { gte: desde, lte: hasta };
    const siguenDeBaja = { estado: { nombreEstado: EstadoActivo.DADO_DE_BAJA } };
    const incluirActivo = { activo: { include: { categoria: true } } } as const;

    const [solicitudes, cambiosDeEstado] = await Promise.all([
      this.prisma.solicitud.findMany({
        where: {
          tipoSolicitud: TipoSolicitud.BAJA,
          estadoSolicitud: EstadoSolicitud.APROBADA,
          fechaRespuesta: rango,
          activo: siguenDeBaja,
        },
        include: incluirActivo,
      }),
      this.prisma.historialActivo.findMany({
        where: { accion: `CAMBIO_ESTADO_${EstadoActivo.DADO_DE_BAJA}`, fechaAccion: rango, activo: siguenDeBaja },
        include: incluirActivo,
      }),
    ]);

    const porActivo = new Map<number, FilaBaja>();
    const agregar = (activo: { id: number; numeroActivo: string; serial: string | null; categoria: { nombreCategoria: string } }, observacion: string) => {
      if (porActivo.has(activo.id)) return;
      porActivo.set(activo.id, {
        tipo: activo.categoria.nombreCategoria,
        serial: activo.serial ?? '—',
        placa: activo.numeroActivo,
        observacion: observacion.trim() || '—',
      });
    };

    for (const s of solicitudes) {
      // La aprobación automática deja un texto de sistema en la respuesta: no aporta, el motivo sí.
      const respuesta = s.observacionesRespuesta && !s.observacionesRespuesta.startsWith('Aprobación automática') ? s.observacionesRespuesta : '';
      agregar(s.activo, respuesta ? `${s.motivo} — Resolución: ${respuesta}` : s.motivo);
    }
    for (const h of cambiosDeEstado) {
      const motivo = (h.detalles as { motivo?: unknown } | null)?.motivo;
      agregar(h.activo, typeof motivo === 'string' ? motivo : '');
    }

    return [...porActivo.values()].sort((a, b) => a.tipo.localeCompare(b.tipo) || a.placa.localeCompare(b.placa));
  }

  /** Arma el reporte de la semana en curso y lo envía a cada TECNICO_II y ADMIN_ACTIVOS_TI activo. */
  async enviarReporteSemanal(ahora = new Date()): Promise<ResumenReporteBajas> {
    const { desde, hasta } = ventanaSemana(ahora);
    const filas = await this.obtenerBajas(desde, hasta);

    const usuarios = await this.prisma.usuarioSistema.findMany({
      where: { estado: true, rol: { nombre: { in: ROLES_DESTINATARIOS } } },
      select: { email: true },
    });

    const asunto = `Reporte semanal de bajas — ${filas.length} activo(s)`;
    const html = construirHtmlReporte(filas, desde, hasta);

    let enviados = 0;
    for (const { email } of usuarios) {
      if (await this.mail.enviar(email, asunto, html)) enviados++;
    }

    this.logger.log(`Reporte de bajas: ${filas.length} baja(s), ${enviados}/${usuarios.length} correo(s) enviado(s).`);
    return { desde, hasta, totalBajas: filas.length, destinatarios: usuarios.length, enviados };
  }
}
