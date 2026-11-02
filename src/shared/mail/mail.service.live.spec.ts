import { ConfigService } from '@nestjs/config';
import { MailService } from './mail.service';

// Lista separada por comas en MAIL_LIVE_TEST_DESTINATARIOS; no se versionan correos reales.
const DESTINATARIOS = (process.env.MAIL_LIVE_TEST_DESTINATARIOS ?? 'sin-destinatarios@example.com')
  .split(',')
  .map((correo) => correo.trim())
  .filter(Boolean);
const ejecutarPruebaReal = process.env.RUN_MAIL_LIVE_TEST === 'true';

describe('MailService - prueba real Microsoft Graph', () => {
  const prueba = ejecutarPruebaReal ? it : it.skip;

  prueba.each(DESTINATARIOS)('envía un correo a %s', async (destinatario) => {
    const mail = new MailService(new ConfigService(process.env));
    const enviado = await mail.enviar(
      destinatario,
      'Prueba de correo - AQI AssesFlow',
      '<p>Este es un correo de prueba enviado por AQI AssesFlow mediante Microsoft Graph.</p>',
    );

    expect(enviado).toBe(true);
  });
});
