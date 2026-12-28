# Build from the repo root: docker build -f apps/api/Dockerfile .
FROM node:24-bookworm-slim AS build
WORKDIR /app
RUN npm install -g pnpm@12.11.2
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
RUN pnpm install --frozen-lockfile --filter api
COPY apps/api apps/api
RUN pnpm --filter api build

FROM node:24-bookworm-slim
ENV NODE_ENV=production MODEL_CACHE_DIR=/app/model-cache
WORKDIR /app
RUN npm install -g pnpm@12.11.2
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
# onnxruntime-node ships binaries for every OS; keep only Linux.
RUN pnpm install --frozen-lockfile --filter api --prod \
 && rm -rf node_modules/.pnpm/onnxruntime-node@*/node_modules/onnxruntime-node/bin/napi-v6/darwin \
           node_modules/.pnpm/onnxruntime-node@*/node_modules/onnxruntime-node/bin/napi-v6/win32 \
 && npm uninstall -g pnpm
COPY --from=build /app/apps/api/dist apps/api/dist
COPY data data
# Download the embedding model now, so a cold start doesn't wait for it.
RUN node apps/api/dist/scripts/prefetch-model.js
USER node
EXPOSE 3001
CMD ["node", "apps/api/dist/main.js"]
