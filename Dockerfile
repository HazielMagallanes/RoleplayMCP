FROM node:26-bookworm-slim@sha256:c54438ba7af5c051f986abcbd084d07111a0c442343f3c27941806a4dddcb57c AS build

RUN npm install -g pnpm@11.23.0
WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json tsconfig.json ./
COPY packages/contracts/package.json packages/contracts/package.json
COPY packages/core/package.json packages/core/package.json
COPY packages/mcp/package.json packages/mcp/package.json
COPY packages/ui/package.json packages/ui/package.json
COPY packages/web/package.json packages/web/package.json
COPY integrations/opencode/plugins/roleplay-enforcer/package.json integrations/opencode/plugins/roleplay-enforcer/package.json
RUN pnpm install --frozen-lockfile

COPY . .
RUN pnpm build

FROM node:26-bookworm-slim@sha256:c54438ba7af5c051f986abcbd084d07111a0c442343f3c27941806a4dddcb57c AS prod-deps

RUN npm install -g pnpm@11.23.0
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/contracts/package.json packages/contracts/package.json
COPY packages/core/package.json packages/core/package.json
COPY packages/mcp/package.json packages/mcp/package.json
COPY packages/ui/package.json packages/ui/package.json
COPY packages/web/package.json packages/web/package.json
COPY integrations/opencode/plugins/roleplay-enforcer/package.json integrations/opencode/plugins/roleplay-enforcer/package.json
RUN printf '\nnodeLinker: hoisted\n' >> pnpm-workspace.yaml \
  && pnpm install --prod --frozen-lockfile --filter "@roleplay/web..." --filter "@roleplay/mcp..."

FROM node:26-bookworm-slim@sha256:c54438ba7af5c051f986abcbd084d07111a0c442343f3c27941806a4dddcb57c AS runtime

ENV NODE_ENV=production
# Wildcard bind: set ROLEPLAY_API_TOKEN, or opt in with
# ROLEPLAY_ALLOW_INSECURE_WILDCARD=true only when the published port is loopback.
ENV ROLEPLAY_WEB_HOST=0.0.0.0
ENV ROLEPLAY_WEB_PORT=4317
ENV ROLEPLAY_MEDIA_DIR=/app/data/media
ENV ROLEPLAY_IMPORT_DIR=/app/data/imports
ENV ROLEPLAY_MIGRATIONS_DIR=/app/packages/core/drizzle
WORKDIR /app

COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=build /app/LICENSE ./LICENSE
COPY --from=build /app/package.json /app/pnpm-workspace.yaml ./
COPY --from=build /app/packages/contracts/package.json ./packages/contracts/package.json
COPY --from=build /app/packages/core/package.json ./packages/core/package.json
COPY --from=build /app/packages/mcp/package.json ./packages/mcp/package.json
COPY --from=build /app/packages/ui/package.json ./packages/ui/package.json
COPY --from=build /app/packages/web/package.json ./packages/web/package.json
COPY --from=build /app/integrations/opencode/plugins/roleplay-enforcer/package.json ./integrations/opencode/plugins/roleplay-enforcer/package.json
COPY --from=build /app/packages/core/drizzle ./packages/core/drizzle
COPY --from=build /app/packages/core/dist ./packages/core/dist
COPY --from=build /app/packages/mcp/dist ./packages/mcp/dist
COPY --from=build /app/packages/web/dist ./packages/web/dist
COPY --from=build /app/packages/ui/dist ./packages/ui/dist
COPY --from=build /app/scripts/docker-entrypoint.sh ./scripts/docker-entrypoint.sh
RUN chmod +x scripts/docker-entrypoint.sh && mkdir -p data/media data/imports && chown -R node:node /app

USER node
EXPOSE 4317
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:4317/api/health').then((r)=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
ENTRYPOINT ["sh", "scripts/docker-entrypoint.sh"]
