# Frontend dev server — Vite binds 0.0.0.0 so the port publish from Compose works.
# Phase 9 replaces this with richer UI; image must still build and run today.

FROM node:22-alpine

WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm ci

COPY index.html vite.config.js ./
COPY public ./public/
COPY src ./src/

ENV NODE_ENV=development

EXPOSE 5173

CMD ["npm", "run", "dev", "--", "--host", "0.0.0.0", "--port", "5173"]
