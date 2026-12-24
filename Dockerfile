FROM oven/bun:1.5-alpine AS base
WORKDIR /app
RUN apk add --no-cache openssl libstdc++

# 依存パッケージの一覧だけを先に写し、ソースを直しただけなら入れ直さないようにする
FROM base AS manifests
COPY package.json bun.lock ./
COPY packages/shared/package.json ./packages/shared/
COPY apps/server/package.json ./apps/server/
COPY apps/web/package.json ./apps/web/

# 画面と Prisma クライアントを作る
FROM manifests AS builder
RUN bun install --frozen-lockfile
COPY tsconfig.base.json ./
COPY packages/shared ./packages/shared
COPY apps/web ./apps/web
COPY apps/server ./apps/server
RUN bun run db:generate && bun run build

# 動かすのに要るものだけを入れる
FROM manifests AS runner
RUN bun install --frozen-lockfile --production --filter @s4sa-field/server
COPY packages/shared/src ./packages/shared/src
COPY apps/server/prisma ./apps/server/prisma
COPY apps/server/prisma.config.ts ./apps/server/
COPY apps/server/src ./apps/server/src
COPY --from=builder /app/apps/server/src/generated ./apps/server/src/generated
COPY --from=builder /app/apps/web/dist ./apps/web/dist

ENV NODE_ENV=production
ENV PORT=3000
EXPOSE 3000

CMD ["bun", "apps/server/src/index.ts"]
