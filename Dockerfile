# ═══ Book Técnico — imagem do container ═══
# Node 22 já traz o servidor HTTP, crypto e SQLite; dependências opcionais: MongoDB, SAML, FTP (backup) e e-mail (SMTP).
# Chromium: gera o book automático (abre o app sem janela, sincroniza, exporta e imprime o PDF).
FROM docker.io/library/node:22-alpine

WORKDIR /app
# banco padrão: SQLite em /data (volume). MongoDB: BOOK_STORAGE=mongo + MONGO_URL (o compose já traz o serviço "mongo").
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=8080 \
    BOOK_HTTPS_PORT=8443 \
    BOOK_TLS_CERT=/certs/tls.crt \
    BOOK_TLS_KEY=/certs/tls.key \
    BOOK_DATA_DIR=/data \
    TZ=America/Sao_Paulo \
    BOOK_CHROMIUM=/usr/bin/chromium-browser \
    BOOK_EXPORT_BASE=/exports

# navegador sem janela + fontes (acentos e os emojis dos ícones das seções) para o book automático (~900 MB).
# Sem book automático: BOOK_AUTOMATION=false no .env (a imagem fica com ~200 MB e o 🤖 avisa que falta o navegador).
ARG BOOK_AUTOMATION=true
# openssl: gera o certificado autoassinado do HTTPS quando nenhum é montado em /certs
RUN apk add --no-cache openssl
RUN if [ "$BOOK_AUTOMATION" = "true" ]; then apk add --no-cache chromium nss freetype harfbuzz font-dejavu font-noto-emoji; fi

# app (o servidor monta o index.html com as partes de html/)
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
COPY server ./server
COPY tools ./tools
COPY index.html book-tecnico.html ./
COPY html ./html
COPY css ./css
COPY js ./js
COPY assets ./assets

# dados persistentes (banco SQLite, settings.json) ficam no volume /data
RUN mkdir -p /data /exports && chown -R node:node /data /exports
USER node
VOLUME ["/data"]
# 8080 = HTTP · 8443 = HTTPS (certificado em /certs/tls.crt + /certs/tls.key, ou autoassinado).
# Ex.: docker run -p 8080:8080 -p 8443:8443 ...
EXPOSE 8080 8443

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${PORT}/api/health" >/dev/null || exit 1

CMD ["node", "server/index.js"]
