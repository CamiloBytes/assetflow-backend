ARG NODE_IMAGE=node:24-alpine

# ---------- dependencies ----------
FROM ${NODE_IMAGE} AS dependencies

WORKDIR /app

RUN corepack enable \
 && apk add --no-cache openssl ca-certificates

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile

# ---------- build ----------
FROM ${NODE_IMAGE} AS build

WORKDIR /app

RUN corepack enable \
 && apk add --no-cache openssl ca-certificates

COPY --from=dependencies /app/node_modules ./node_modules
COPY --from=dependencies /app/package.json /app/pnpm-lock.yaml /app/pnpm-workspace.yaml ./
COPY . .
RUN pnpm prisma generate && pnpm build
RUN pnpm prune --prod

# ---------- runtime ----------
FROM ${NODE_IMAGE} AS runtime

WORKDIR /app
ENV NODE_ENV=production
# Hora de Colombia para logs y fechas locales del proceso (las columnas de la BD siguen en UTC).
ENV TZ=America/Bogota

RUN apk add --no-cache openssl ca-certificates tzdata

# En runtime no se instala ningún package manager. El entrypoint invoca el CLI de Prisma
# directamente con node, evitando que pnpm intente modificar el store de dependencias.

# El proceso antes corría como root (el usuario por defecto de la imagen node), así que un
# RCE en la API daba control de todo el contenedor. Se crea un usuario sin privilegios y se le
# da escritura únicamente en el directorio de actas, que es el único volumen que se monta.
RUN addgroup -S -g 1001 aqi \
 && adduser -S -D -H -u 1001 -G aqi -s /sbin/nologin aqi \
 && mkdir -p /var/lib/aqi-assesflow/storage \
 && chown -R aqi:aqi /var/lib/aqi-assesflow/storage \
 && chmod 755 /var/lib/aqi-assesflow

COPY --from=build /app/package.json ./package.json
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/prisma ./prisma
COPY docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
RUN chmod 755 /usr/local/bin/docker-entrypoint.sh

USER aqi

# Nginx y el mapeo de puertos de Docker llegan por la interfaz de red interna del contenedor.
ENV BACKEND_BIND_HOST=0.0.0.0
EXPOSE 4000

ENTRYPOINT ["/usr/local/bin/docker-entrypoint.sh"]
CMD ["start"]
