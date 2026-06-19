# Backend image — Node 22 + Prisma client generation.
# Why Alpine + openssl: Prisma engines expect TLS/crypto libs on slim images.

FROM node:22-alpine

RUN apk add --no-cache openssl libc6-compat

WORKDIR /app

COPY package.json package-lock.json* ./
COPY prisma ./prisma/

RUN npm ci

RUN npx prisma generate

COPY src ./src/

ENV NODE_ENV=production
ENV BACKEND_PORT=3000

EXPOSE 3000

# Apply SQL migrations on container start so a fresh volume gets tables before traffic.
# Why migrate deploy (not dev): non-interactive, safe for Compose / CI.
CMD ["sh", "-c", "npx prisma migrate deploy && node src/index.js"]
