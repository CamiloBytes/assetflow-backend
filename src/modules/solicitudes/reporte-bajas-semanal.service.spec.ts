import { construirHtmlReporte, ReporteBajasSemanalService, ventanaSemana } from './reporte-bajas-semanal.service';

const activo = (id: number, placa: string, serial: string | null, categoria: string) => ({
  id,
  numeroActivo: placa,
  serial,
  categoria: { nombreCategoria: categoria },
});

function crearServicio(opts: { solicitudes?: unknown[]; historial?: unknown[]; usuarios?: { email: string }[]; mailOk?: boolean }) {
  const prisma = {
    solicitud: { findMany: jest.fn().mockResolvedValue(opts.solicitudes ?? []) },
    historialActivo: { findMany: jest.fn().mockResolvedValue(opts.historial ?? []) },
    usuarioSistema: { findMany: jest.fn().mockResolvedValue(opts.usuarios ?? []) },
  };
  const mail = { enviar: jest.fn().mockResolvedValue(opts.mailOk ?? true) };
  const service = new ReporteBajasSemanalService(prisma as never, mail as never);
  return { service, prisma, mail };
}

describe('ventanaSemana', () => {
  it('un viernes 5 pm en Bogotá empieza el lunes 00:00 de Bogotá', () => {
    // Vie 2026-10-30 17:00 Bogotá = 22:00 UTC. Lunes 2026-10-26 00:00 Bogotá = 05:00 UTC.
    const ahora = new Date('2026-10-30T22:00:00Z');
    const { desde, hasta } = ventanaSemana(ahora);
    expect(desde.toISOString()).toBe('2026-10-26T05:00:00.000Z');
    expect(hasta).toBe(ahora);
  });

  it('un domingo pertenece a la semana que termina (no a la siguiente)', () => {
    const { desde } = ventanaSemana(new Date('2026-11-01T15:00:00Z')); // domingo
    expect(desde.toISOString()).toBe('2026-10-26T05:00:00.000Z');
  });

  it('el lunes de madrugada en Bogotá (aún domingo en UTC) cuenta como lunes', () => {
    const { desde } = ventanaSemana(new Date('2026-10-26T06:00:00Z')); // lun 01:00 Bogotá
    expect(desde.toISOString()).toBe('2026-10-26T05:00:00.000Z');
  });
});

describe('construirHtmlReporte', () => {
  const desde = new Date('2026-10-26T05:00:00Z');
  const hasta = new Date('2026-10-30T22:00:00Z');

  it('escapa el HTML de las observaciones', () => {
    const html = construirHtmlReporte([{ tipo: 'CPU', serial: 'S1', placa: 'P1', observacion: '<script>x</script>' }], desde, hasta);
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
  });

  it('sin bajas avisa en lugar de mostrar una tabla vacía', () => {
    const html = construirHtmlReporte([], desde, hasta);
    expect(html).toContain('no se dio de baja ningún activo');
    expect(html).not.toContain('<table');
  });
});

describe('ReporteBajasSemanalService', () => {
  it('une solicitud y cambio de estado sin duplicar el mismo activo y ordena por tipo', async () => {
    const { service } = crearServicio({
      solicitudes: [
        { activo: activo(2, 'P-2', 'SER-2', 'Pantalla'), motivo: 'Pantalla rota', observacionesRespuesta: 'Aprobación automática: la devolución la registró el propio Administrador de Activos.' },
        { activo: activo(1, 'P-1', null, 'CPU'), motivo: 'No enciende', observacionesRespuesta: 'Confirmado por soporte' },
      ],
      historial: [
        { activo: activo(1, 'P-1', null, 'CPU'), detalles: { motivo: 'otro motivo' } },
        { activo: activo(3, 'P-3', 'SER-3', 'Diadema'), detalles: { motivo: 'Obsoleta' } },
      ],
    });

    const filas = await service.obtenerBajas(new Date(0), new Date());

    expect(filas).toEqual([
      { tipo: 'CPU', serial: '—', placa: 'P-1', observacion: 'No enciende — Resolución: Confirmado por soporte' },
      { tipo: 'Diadema', serial: 'SER-3', placa: 'P-3', observacion: 'Obsoleta' },
      { tipo: 'Pantalla', serial: 'SER-2', placa: 'P-2', observacion: 'Pantalla rota' },
    ]);
  });

  it('envía un correo por destinatario y cuenta solo los que Graph aceptó', async () => {
    const { service, mail } = crearServicio({ usuarios: [{ email: 'a@x.com' }, { email: 'b@x.com' }], mailOk: false });
    const resumen = await service.enviarReporteSemanal(new Date('2026-10-30T22:00:00Z'));
    expect(mail.enviar).toHaveBeenCalledTimes(2);
    expect(resumen).toMatchObject({ totalBajas: 0, destinatarios: 2, enviados: 0 });
  });
});
