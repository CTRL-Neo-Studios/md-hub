FROM oven/bun:1 AS build
WORKDIR /app
COPY . .
RUN bun install --frozen-lockfile && bun run build

# Hocuspocus (phase 3) needs Node 22 or later.
FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production PORT=3000
COPY --from=build /app/.output ./.output
# Local file storage when no S3 bucket is configured.
RUN mkdir .data && chown node:node .data
USER node
EXPOSE 3000
# Applies pending database migrations, then serves. Run exactly one container (plans/README.md, invariant 8).
CMD ["node", ".output/server/index.mjs"]
