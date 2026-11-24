import { Body, Controller, Get, HttpCode, HttpStatus, Logger, Post, Req, Res, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { Public } from '../../common/decorators/public.decorator';
import { CurrentUser, AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { AuthService } from './auth.service';
import { SamlService } from './saml.service';
import { LoginDto } from './dto/login.dto';
import { REFRESH_TOKEN_COOKIE, limpiarCookiesSesion, setearCookiesSesion } from './cookies.util';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly config: ConfigService,
    private readonly saml: SamlService,
  ) {}

  private readonly logger = new Logger(AuthController.name);

  private cookiesSeguras(): boolean {
    if (this.config.get<string>('NODE_ENV') === 'production' || this.config.get<string>('REQUIRE_HTTPS') === 'true') return true;
    const configuracion = this.config.get<string>('COOKIE_SECURE');
    return configuracion === undefined
      ? this.config.get<string>('NODE_ENV') === 'production'
      : configuracion === 'true';
  }

  private duraciones() {
    return {
      accessExpiresIn: this.config.get<string>('JWT_ACCESS_EXPIRES_IN')!,
      refreshExpiresIn: this.config.get<string>('JWT_REFRESH_EXPIRES_IN')!,
    };
  }

  /** Qué formas de entrar ofrece este servidor (el login del frontend muestra/oculta botones). */
  @Public()
  @Get('config')
  configuracion() {
    return { local: this.saml.localHabilitado(), saml: this.saml.habilitado() };
  }

  /** Inicia el SSO: redirige al proveedor de identidad. */
  @Public()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Get('saml/login')
  async samlLogin(@Res() res: Response) {
    res.redirect(await this.saml.urlLogin());
  }

  /** El IdP devuelve aquí al usuario (HTTP-POST binding). Emite las mismas cookies que el login local. */
  @Public()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('saml/callback')
  async samlCallback(@Body('SAMLResponse') samlResponse: string, @Res() res: Response) {
    const destino = this.config.get<string>('SAML_FRONTEND_URL') ?? this.config.get<string>('CORS_ORIGIN')!.split(',')[0].trim();
    try {
      if (!samlResponse) throw new UnauthorizedException('Falta SAMLResponse');
      const perfil = await this.saml.validarRespuesta(samlResponse);
      const tokens = await this.authService.loginConSaml(perfil);
      setearCookiesSesion(res, tokens, this.duraciones(), this.cookiesSeguras());
      res.redirect(`${destino}/dashboard`);
    } catch (err) {
      this.logger.warn(`Login SAML fallido: ${(err as Error).message}`);
      res.redirect(`${destino}/login?error=saml`);
    }
  }

  /** Metadata del Service Provider, para registrar este backend en el IdP. */
  @Public()
  @Get('saml/metadata')
  samlMetadata(@Res() res: Response) {
    res.type('application/xml').send(this.saml.metadata());
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } }) // máx 5 intentos de login por minuto por IP
  @HttpCode(HttpStatus.OK)
  @Post('login')
  async login(@Body() dto: LoginDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const tokens = await this.authService.login(dto.email, dto.password, req.ip);
    setearCookiesSesion(res, tokens, this.duraciones(), this.cookiesSeguras());

    // El JWT nunca sale en el body: el frontend solo necesita saber quién inició sesión para la
    // UI, no el token en sí (ver AGENTS.md / API_FRONTEND.md — "no exponer el JWT al cliente").
    const usuario = this.authService.decodificarUsuario(tokens.accessToken);
    return { user: usuario };
  }

  @Public()
  @HttpCode(HttpStatus.OK)
  @Post('refresh')
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const refreshToken: string | undefined = req.cookies?.[REFRESH_TOKEN_COOKIE];
    if (!refreshToken) {
      throw new UnauthorizedException('No hay sesión para renovar');
    }

    const tokens = await this.authService.refresh(refreshToken);
    setearCookiesSesion(res, tokens, this.duraciones(), this.cookiesSeguras());

    const usuario = this.authService.decodificarUsuario(tokens.accessToken);
    return { user: usuario };
  }

  @HttpCode(HttpStatus.OK)
  @Post('logout')
  async logout(@CurrentUser() user: AuthenticatedUser, @Res({ passthrough: true }) res: Response) {
    await this.authService.logout(user.id);
    limpiarCookiesSesion(res, this.cookiesSeguras());
    return { success: true };
  }

  /** Quién soy, según la cookie de sesión — así el frontend nunca decodifica el JWT él mismo. */
  @HttpCode(HttpStatus.OK)
  @Get('me')
  me(@CurrentUser() user: AuthenticatedUser) {
    return { user };
  }
}
