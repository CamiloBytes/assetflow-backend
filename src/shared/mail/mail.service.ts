import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as nodemailer from 'nodemailer';

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private readonly transporter;

  constructor(private readonly config: ConfigService) {
    this.transporter = nodemailer.createTransport({
      host: this.config.get<string>('MAIL_HOST'),
      port: this.config.get<number>('MAIL_PORT'),
      secure: false,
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
