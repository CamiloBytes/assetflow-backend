import { Body, Controller, Get, HttpCode, HttpStatus, Post, Req, Res, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { Public } from '../../common/decorators/public.decorator';
import { CurrentUser, AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { AuthService } from './auth.service';
import { LoginDto } from './dto/login.dto';
import { REFRESH_TOKEN_COOKIE, limpiarCookiesSesion, setearCookiesSesion } from './cookies.util';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly config: ConfigService,
  ) {}

  private esProduccion(): boolean {
    return this.config.get<string>('NODE_ENV') === 'production';
  }

  private duraciones() {
    return {
      accessExpiresIn: this.config.get<string>('JWT_ACCESS_EXPIRES_IN')!,
      refreshExpiresIn: this.config.get<string>('JWT_REFRESH_EXPIRES_IN')!,
    };
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } }) // máx 5 intentos de login por minuto por IP
  @HttpCode(HttpStatus.OK)
  @Post('login')
  async login(@Body() dto: LoginDto, @Res({ passthrough: true }) res: Response) {
    const tokens = await this.authService.login(dto.email, dto.password);
    setearCookiesSesion(res, tokens, this.duraciones(), this.esProduccion());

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
    setearCookiesSesion(res, tokens, this.duraciones(), this.esProduccion());

    const usuario = this.authService.decodificarUsuario(tokens.accessToken);
    return { user: usuario };
  }

  @HttpCode(HttpStatus.OK)
  @Post('logout')
  async logout(@CurrentUser() user: AuthenticatedUser, @Res({ passthrough: true }) res: Response) {
    await this.authService.logout(user.id);
    limpiarCookiesSesion(res, this.esProduccion());
    return { success: true };
  }

  /** Quién soy, según la cookie de sesión — así el frontend nunca decodifica el JWT él mismo. */
  @HttpCode(HttpStatus.OK)
  @Get('me')
  me(@CurrentUser() user: AuthenticatedUser) {
    return { user };
  }
}
