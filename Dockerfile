# syntax=docker/dockerfile:1
# Single container for Azure: the API server also serves the built web app (STATIC_DIR).

FROM node:22-slim AS build
WORKDIR /app

# Same pnpm as in Replit, so the lockfile is read the same way.
RUN corepack enable && corepack prepare pnpm@10.28.0 --activate

# Workspace manifests first, for better layer caching.
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY artifacts/api-server/package.json artifacts/api-server/package.json
COPY artifacts/quote-configurator/package.json artifacts/quote-configurator/package.json
COPY lib/api-client-react/package.json lib/api-client-react/package.json
COPY lib/api-spec/package.json lib/api-spec/package.json
COPY lib/api-zod/package.json lib/api-zod/package.json
COPY lib/db/package.json lib/db/package.json
COPY scripts/package.json scripts/package.json
COPY scripts/preinstall.js scripts/preinstall.js

RUN pnpm install --frozen-lockfile

COPY . .

RUN pnpm run typecheck
RUN PORT=24990 BASE_PATH=/ NODE_ENV=production pnpm --filter @workspace/quote-configurator run build
RUN NODE_ENV=production pnpm --filter @workspace/api-server run build

# The server bundle leaves some packages out on purpose (build.mjs "external": @azure/*, sharp,
# ...). Install exactly those, at the versions used in the workspace, for the runtime image.
# Without this the container stops at start with ERR_MODULE_NOT_FOUND.
RUN node deploy/docker-runtime-deps.mjs artifacts/api-server /runtime \
 && cd /runtime && npm install --omit=dev --no-audit --no-fund

FROM node:22-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=24972
ENV STATIC_DIR=/app/public

COPY --from=build /runtime/package.json ./package.json
COPY --from=build /runtime/node_modules ./node_modules
COPY --from=build /app/artifacts/api-server/dist ./dist
COPY --from=build /app/artifacts/quote-configurator/dist/public ./public

EXPOSE 24972
CMD ["node", "dist/index.mjs"]

