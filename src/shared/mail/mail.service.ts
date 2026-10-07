import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as nodemailer from 'nodemailer';

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private readonly transporter;

  constructor(private readonly config: ConfigService) {
    // MAIL_* no está declarado en env.validation.ts, así que llega como string desde process.env.
    const port = Number(this.config.get<string | number>('MAIL_PORT'));
    this.transporter = nodemailer.createTransport({
      host: this.config.get<string>('MAIL_HOST'),
      port,
      // secure = TLS implícito, propio del puerto 465 (SMTPS). En el 587 se hace STARTTLS.
      secure: port === 465,
      // Sin esto, si el servidor SMTP no anuncia STARTTLS, nodemailer continúa en claro y manda
      // MAIL_USER y MAIL_PASSWORD sin cifrar. Con requireTLS la conexión falla en vez de degradarse,
      // que es justo lo que debe ocurrir con credenciales de correo.
      requireTLS: port !== 465,
      auth: {
        user: this.config.get<string>('MAIL_USER'),
        pass: this.config.get<string>('MAIL_PASSWORD'),
      },
    });
  }

  async enviar(destinatario: string, asunto: string, html: string) {
    try {
      await this.transporter.sendMail({
        from: this.config.get<string>('MAIL_FROM'),
        to: destinatario,
        subject: asunto,
        html,
      });
    } catch (error) {
      // Un fallo de correo NO debe tumbar la operación de negocio (ej: la aprobación de una baja).
      // Se loggea para reintento/monitoreo, pero la transacción principal ya se hizo commit.
      this.logger.error(`Error enviando correo a ${destinatario}`, error as Error);
    }
  }
}
