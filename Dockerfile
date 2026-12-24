# Stage 1: Install workspace dependencies
FROM oven/bun:1.5-alpine AS deps
WORKDIR /app

RUN apk add --no-cache openssl libstdc++

COPY package.json bun.lock* ./
COPY packages/shared/package.json ./packages/shared/package.json
COPY apps/server/package.json ./apps/server/package.json
COPY apps/web/package.json ./apps/web/package.json

RUN bun install --frozen-lockfile || bun install

# Stage 2: Generate Prisma client and build frontend static bundle
FROM deps AS builder
WORKDIR /app

COPY tsconfig.base.json ./tsconfig.base.json
COPY packages/shared ./packages/shared
COPY apps/web ./apps/web
COPY apps/server ./apps/server

RUN bun run --filter @s4sa-field/server db:generate
RUN bun run --filter @s4sa-field/web build

# Stage 3: Runtime image (API + WebSocket + built SPA)
FROM oven/bun:1.5-alpine AS runner
WORKDIR /app

RUN apk add --no-cache openssl libstdc++

ENV NODE_ENV=production
ENV PORT=3000

COPY --from=deps /app/node_modules ./node_modules
COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/packages/shared ./packages/shared
COPY --from=builder /app/apps/server ./apps/server
COPY --from=builder /app/apps/web/dist ./apps/web/dist

EXPOSE 3000

CMD ["bun", "apps/server/src/index.ts"]
