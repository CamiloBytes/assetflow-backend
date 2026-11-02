import { Injectable, Logger, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SAML, type Profile } from '@node-saml/node-saml';

export interface PerfilSaml {
  nameId: string;
  email: string;
  nombre?: string;
}

/** Login corporativo SAML 2.0, opcional (SAML_ENABLED). Tras validar la aserción, AuthService emite las mismas cookies que el login local. */
@Injectable()
export class SamlService {
  private readonly logger = new Logger(SamlService.name);
  private saml: SAML | null = null;

  constructor(private readonly config: ConfigService) {
    if (this.habilitado()) {
      this.saml = new SAML({
        entryPoint: this.req('SAML_ENTRY_POINT'),
        issuer: this.req('SAML_ISSUER'),
        callbackUrl: this.req('SAML_CALLBACK_URL'),
        idpCert: this.req('SAML_IDP_CERT').replace(/\\n/g, '\n'),
        // Sin aserción firmada cualquiera podría fabricar un login.
        wantAssertionsSigned: true,
        wantAuthnResponseSigned: this.config.get<string>('SAML_WANT_RESPONSE_SIGNED') !== 'false',
        // Anti-replay: la respuesta debe corresponder a una petición emitida por este servidor
        // (login iniciado en /auth/saml/login). `ifPresent` (SAML_VALIDATE_IN_RESPONSE_TO=ifPresent) acepta
        // además las iniciadas por el IdP sin comprobar nada: solo si se usa el portal de apps del IdP.
        validateInResponseTo: this.modoInResponseTo() as never,
        acceptedClockSkewMs: 5000,
        identifierFormat: null,
        disableRequestedAuthnContext: true,
      });
      this.logger.log('SAML habilitado');
    }
  }

  private modoInResponseTo(): 'always' | 'ifPresent' {
    return this.config.get<string>('SAML_VALIDATE_IN_RESPONSE_TO') === 'ifPresent' ? 'ifPresent' : 'always';
  }

  habilitado(): boolean {
    return this.config.get<string>('SAML_ENABLED') === 'true';
  }

  /** El acceso con correo/contraseña sigue activo salvo que se apague explícitamente. */
  localHabilitado(): boolean {
    return this.config.get<string>('AUTH_LOCAL_ENABLED') !== 'false' || !this.habilitado();
  }

  private req(clave: string): string {
    const v = this.config.get<string>(clave);
    if (!v?.trim()) throw new Error(`SAML_ENABLED=true pero falta ${clave}`);
    return v.trim();
  }

  private instancia(): SAML {
    if (!this.saml) throw new ServiceUnavailableException('El inicio de sesión corporativo no está habilitado.');
    return this.saml;
  }

  urlLogin(relayState = ''): Promise<string> {
    return this.instancia().getAuthorizeUrlAsync(relayState, undefined, {});
  }

  metadata(): string {
    return this.instancia().generateServiceProviderMetadata(null, null);
  }

  async validarRespuesta(samlResponse: string): Promise<PerfilSaml> {
    let profile: Profile | null;
    try {
      ({ profile } = await this.instancia().validatePostResponseAsync({ SAMLResponse: samlResponse }));
    } catch (err) {
      this.logger.warn(`Aserción SAML rechazada: ${(err as Error).message}`);
      throw new UnauthorizedException('No se pudo validar la respuesta del proveedor de identidad.');
    }
    if (!profile?.nameID) throw new UnauthorizedException('La respuesta SAML no trae identificador de usuario.');

    const attr = (clave?: string) => {
      const v = clave ? (profile as Record<string, unknown>)[clave] : undefined;
      return typeof v === 'string' && v.trim() ? v.trim() : undefined;
    };
    const email =
      attr(this.config.get<string>('SAML_EMAIL_ATTRIBUTE')) ??
      attr('email') ??
      attr('mail') ??
      attr('http://schemas.xmlsoap.org/ws/2005/05/identity/claims/emailaddress') ??
      (profile.nameID.includes('@') ? profile.nameID : undefined);
    if (!email) throw new UnauthorizedException('La respuesta SAML no trae correo electrónico.');

    return {
      nameId: profile.nameID,
      email: email.toLowerCase(),
      nombre: attr(this.config.get<string>('SAML_NAME_ATTRIBUTE')) ?? attr('displayName'),
    };
  }
}
