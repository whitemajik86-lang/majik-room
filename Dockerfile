# The Majik Room — Railway Dockerfile.
#
# Two stages:
#   1. build (Bun) — installs the app's own toolchain deps, generates the
#      form-field map from the action schemas, and builds the React client.
#   2. runtime (plain Node 22) — installs only production deps with npm and
#      runs the Express server with tsx. No Bun at runtime.
#
# Layout inside the image mirrors the deploy folder:
#   /app/app/…        — server source, built client, drizzle migrations
#   /app/data/…       — seed database (copied once on first boot, see below)
#   /app/media/…      — seed media files
#   /data             — Railway volume mount (see DEPLOY.md): the live
#                       database and uploads live here, so they survive
#                       redeploys. Set DB_PATH=/data/majik-room.db and
#                       MEDIA_DIR=/data/media.
#   PORT              — provided by Railway; the server listens on it.

# syntax=docker/dockerfile:1

FROM oven/bun:1 AS build
WORKDIR /build/app
COPY app/package.json app/bun.lock app/bunfig.toml ./
RUN bun install --frozen-lockfile
COPY app/ ./
COPY scripts/ /build/scripts/
RUN bun run gen:fields && bun run build:client

FROM node:22-slim AS runtime
ENV NODE_ENV=production
WORKDIR /app/app

# ffmpeg + ffprobe: reel uploads are probed and transcoded to web
# MP4 on the server (Reel Shelf). Without this the upload action
# refuses video with a plain message instead of saving phone-sized
# originals.
RUN apt-get update \
  && apt-get install -y --no-install-recommends ffmpeg \
  && rm -rf /var/lib/apt/lists/*

# Production dependencies only (tsx is a runtime dependency: it runs the
# TypeScript server). Needs package-lock.json — generated from package.json
# with `npm install --package-lock-only` and committed in app/.
COPY app/package.json app/package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund

# Server source + tsconfigs (tsx reads server/tsconfig.json, which extends
# tsconfig.base.json), migrations, and the client built in stage 1.
COPY app/server ./server
COPY app/tsconfig.base.json ./
COPY app/server/tsconfig.json ./server/tsconfig.json
COPY app/drizzle ./drizzle
COPY --from=build /build/app/client/dist ./client/dist

# Seed data: the exported live database + media. On first boot the server
# copies data/app.db to DB_PATH and the media files to MEDIA_DIR when those
# are empty, then never touches the seeds again.
WORKDIR /app
COPY data ./data
COPY media ./media
COPY media-manifest.json ./

WORKDIR /app/app
EXPOSE 3000
CMD ["npm", "start"]
