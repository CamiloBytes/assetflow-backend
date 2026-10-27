import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

interface MicrosoftTokenResponse {
  access_token: string;
  expires_in: number;
}

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private readonly tenantId: string | undefined;
  private readonly clientId: string | undefined;
  private readonly clientSecret: string | undefined;
  private readonly from: string | undefined;
  private readonly tokenUrl: string | undefined;
  private readonly graphUrl: string | undefined;
  private accessToken?: { value: string; expiresAt: number };

  constructor(private readonly config: ConfigService) {
    this.tenantId = this.config.get<string>('MICROSOFT_TENANT_ID');
    this.clientId = this.config.get<string>('MICROSOFT_CLIENT_ID');
    this.clientSecret = this.config.get<string>('MICROSOFT_CLIENT_SECRET');
    this.from = this.config.get<string>('MAIL_FROM');

    const graphConfiguration = [this.tenantId, this.clientId, this.clientSecret, this.from];
    if (graphConfiguration.some(Boolean) && graphConfiguration.some((value) => !value)) {
      throw new Error(
        'La configuración de Microsoft Graph requiere MICROSOFT_TENANT_ID, ' +
          'MICROSOFT_CLIENT_ID, MICROSOFT_CLIENT_SECRET y MAIL_FROM.',
      );
    }

    if (this.tenantId) {
      this.tokenUrl = `https://login.microsoftonline.com/${encodeURIComponent(this.tenantId)}/oauth2/v2.0/token`;
      this.graphUrl = `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(this.from!)}/sendMail`;
    }
  }

  async enviar(destinatario: string, asunto: string, html: string): Promise<boolean> {
    if (!this.tokenUrl || !this.graphUrl || !this.clientId || !this.clientSecret || !this.from) {
      this.logger.warn('Correo no configurado: se omitió el envío de la notificación.');
      return false;
    }

    try {
      const accessToken = await this.obtenerToken();
      const response = await fetch(this.graphUrl, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          message: {
            subject: asunto,
            body: { contentType: 'HTML', content: html },
            toRecipients: [{ emailAddress: { address: destinatario } }],
          },
          saveToSentItems: false,
        }),
      });

      if (!response.ok) {
        throw new Error(`Microsoft Graph rechazó el correo (HTTP ${response.status}).`);
      }

      return true;
    } catch (error) {
      this.logger.error(`Error enviando correo a ${destinatario}`, error as Error);
      return false;
    }
  }

  private async obtenerToken(): Promise<string> {
    if (this.accessToken && this.accessToken.expiresAt > Date.now() + 60_000) {
      return this.accessToken.value;
    }

    const body = new URLSearchParams({
      client_id: this.clientId!,
      client_secret: this.clientSecret!,
      scope: 'https://graph.microsoft.com/.default',
      grant_type: 'client_credentials',
    });

    const response = await fetch(this.tokenUrl!, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    });

    if (!response.ok) {
      throw new Error(`Microsoft Entra ID rechazó el token (HTTP ${response.status}).`);
    }

    const token = (await response.json()) as Partial<MicrosoftTokenResponse>;
    if (!token.access_token || !token.expires_in) {
      throw new Error('Microsoft Entra ID devolvió una respuesta de token inválida.');
    }

    this.accessToken = {
      value: token.access_token,
      expiresAt: Date.now() + token.expires_in * 1000,
    };
    return token.access_token;
  }
}
