# Budowanie z katalogu głównego repozytorium, patrz docker-compose.yml.
FROM node:24-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202 AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY src src
COPY cloud/src cloud/src
COPY cloud/executor cloud/executor
RUN npx esbuild cloud/executor/main.ts --bundle --platform=node --target=node24 --format=esm --outfile=dist/main.mjs \
  --banner:js="import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);"

FROM node:24-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202
COPY --from=build /app/dist/main.mjs /app/main.mjs
USER node
CMD ["node", "--max-old-space-size=384", "/app/main.mjs"]
