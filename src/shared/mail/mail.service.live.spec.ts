import { ConfigService } from '@nestjs/config';
import { MailService } from './mail.service';

const DESTINATARIOS = ['cparra@atlanticqi.com', 'jofandino@atlanticqi.com'];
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
