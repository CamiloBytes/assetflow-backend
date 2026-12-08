# Login mediante HTTPS: assetflow.atlanticqi.com

## Cambios del backend

- HttpsGuard es global, anterior a autenticación/JWT y también protege rutas públicas como login, refresh y SAML.
- Producción exige HTTPS. Una petición HTTP recibe 403; no se autentica ni emite sesión. La excepción HTTP es exclusivamente GET/HEAD `/api/v1/health` desde loopback, sin Origin ni cabeceras de proxy.
- No se permite que un proxy local omita X-Forwarded-Proto y haga pasar un login HTTP como llamada interna.
- Incluso sobre transporte HTTPS, un Origin HTTP —incluido `http://assetflow.atlanticqi.com:3000/`— se rechaza.
- Producción rechaza CORS con orígenes HTTP, COOKIE_SECURE=false, REQUIRE_HTTPS=false y TRUST_PROXY configurado como número de saltos. Identificar las IPs/CIDR de los proxies confiables.
- Cookies de acceso/refresh siempre Secure y HttpOnly cuando HTTPS es obligatorio.

Estas medidas rechazan conexiones inseguras; el cifrado en tránsito lo proporciona TLS en el servidor/proxy. Las credenciales que un cliente ya envió por HTTP pueden haber sido observadas antes de recibir el 403. Por eso la página de login también debe servirse exclusivamente mediante HTTPS.

## Configuración prevista: Nginx en el mismo servidor

Ejemplo listo para adaptar: [assetflow.atlanticqi.com.conf.example](../deploy/nginx/assetflow.atlanticqi.com.conf.example).

```text
Navegador → HTTPS :443 Nginx → frontend 127.0.0.1:3000
                           → /api/* backend 127.0.0.1:4000
```

TLS 1.2/1.3 termina en Nginx. El tramo HTTP interno queda limitado a loopback del mismo host. Si el proxy está en otra máquina, este ejemplo no aplica: ese tramo también debe protegerse mediante TLS y configurar las IPs reales de confianza.

Al ejecutar Nest directamente, `BACKEND_BIND_HOST` usa `127.0.0.1` por defecto. La imagen Docker fija `0.0.0.0` dentro del contenedor y Docker Compose publica el puerto del backend únicamente en `127.0.0.1` del host.

Configurar el entorno de despliegue (no se modificó `.env` ni ninguna conexión de BD):

```env
NODE_ENV=production
REQUIRE_HTTPS=true
COOKIE_SECURE=true
CORS_ORIGIN=https://assetflow.atlanticqi.com
TRUST_PROXY=loopback
```

**Docker con red bridge:** aunque Nginx esté en el mismo host, el backend puede ver al proxy como la IP gateway del bridge. En ese caso configurar TRUST_PROXY con esa IP exacta verificada, en lugar de loopback. No usar un número de saltos ni confiar en toda una red por comodidad. Loopback corresponde a procesos en la misma red del host.

1. Confirmar Nginx en el mismo host y disponer de certificado público válido para el dominio. El ejemplo utiliza rutas de Let's Encrypt; no incluye certificados ni claves y no los emite.
2. Ajustar las rutas del certificado y de su clave privada en el ejemplo. Proteger la clave privada y mantener la renovación del certificado.
3. Publicar externamente solo 80/443. El frontend en 3000 y backend en 4000 deben escuchar/publicarse únicamente en 127.0.0.1; bloquear acceso externo directo a ambos puertos. El guard del backend no puede cerrar un puerto del frontend.
4. Instalar la configuración en Nginx, validar con `nginx -t` y recargarlo únicamente cuando la validación pase. No se ejecutó ninguno de estos pasos desde esta sesión.
5. Nginx fija X-Forwarded-Proto desde su conexión y sobrescribe las cabeceras de forwarding del cliente. HTTP GET/HEAD redirige a HTTPS; otras operaciones HTTP responden 403. HSTS se envía en HTTPS.
6. El frontend debe cargar `https://assetflow.atlanticqi.com` y consumir rutas relativas `/api/v1/*` con credentials include. Eliminar referencias públicas a `http://...:3000` y APIs HTTP. No registrar contraseñas/tokens en logs.

## Aceptación del despliegue

- Certificado vigente, confiable y con el nombre correcto; navegador sin advertencias.
- Login/refresh por HTTPS funciona y las cookies incluyen Secure/HttpOnly.
- HTTP login/refresh responde 403 antes de autenticarse, incluido un proxy loopback que omita cabeceras.
- Origin HTTP o cabecera X-Forwarded-Proto falsificada desde una IP no confiable no habilita el login.
- El puerto 3000 y el 4000 no son accesibles desde otra máquina.
- GET HTTP de la página pública redirige a la URL HTTPS canónica; se recibe HSTS en HTTPS.
- WebSocket del navegador usa WSS a través del proxy.

## Validación en el repositorio

Pruebas focalizadas de transporte, cookies, configuración y protección de origen. El repositorio tiene un conflicto de merge previo en `asignaciones.service.ts`; se preservó y puede impedir el build general hasta que se resuelva. No se ejecutó Docker ni se instaló TLS en el servidor.
