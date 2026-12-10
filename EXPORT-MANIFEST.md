# Export manifest — The Majik Room

- Exported: 2026-12-10
- Source: Muse web artifact `music-platform` ("The Majik Room"), baseline v21
- Requested by: White Majik ("Make the code come out")

## Source code — `app/` (42 files, copied verbatim)

- `app/client/` — `index.html`, `build.mjs`, `tsconfig.json`, and `src/`
  (`App.tsx`, `api.ts`, `main.tsx`, `theme.css`, `globals.d.ts`, `assets/`
  with the funhouse hero, default cover and default avatar images)
- `app/server/` — `tsconfig.json` and `src/` (`actions.ts`, `schema.ts`)
- `app/drizzle/` — migrations `0001_initial.sql` through
  `0018_add_auto_dj_to_live_sessions.sql`, plus `meta/_journal.json`
- `app/package.json`, `app/bun.lock`, `app/bunfig.toml`,
  `app/tsconfig.base.json`, `app/space.json`, `app/icon.webp`,
  `app/AGENTS.md`, `app/DATA-PLAN.md`
- Excluded on purpose: `node_modules/` (reinstall from `package.json`),
  build outputs (`client/dist*`, `server/dist`, `.space-build*`), audit
  screenshots, and Muse runtime internals (`.harness/`, `.bun-cache/`)

## Database — `data/`

- `app.db` — the live SQLite database, byte-for-byte (integrity check: ok)
- `database.sql` — full dump; restore verified at export time, row counts match
- `schema.sql` — DDL for all 26 tables
- `database.json` — all 26 tables as JSON

Row counts at export: artists 1 · tracks 2 · battles 2 · host_boost_tiers 5 ·
live_sessions 1 · __drizzle_migrations 18 · all other tables 0 (schema
exported in full; the platform's other features simply have no rows yet).

## Media — `media/` (6 files, 13,907,110 bytes)

Keys and hashes are in `media-manifest.json`. Files:

- `media/tracks/0116946f-2177-4c40-a831-aa97bf002dcb/audio.mp3` + `cover.jpg`
- `media/tracks/ec6800e1-8d95-4360-9768-3ef7bb1c38ea/audio.mp3` + `cover.jpg`
- `media/avatars/7ab22798-a1e7-48e2-ba03-3b879c6ca3b4.jpg`
- `media/banners/1bffa48f-9e36-4e6c-adc9-a3dd83cab513.jpg`

## Not included

- No Stripe keys or payment credentials exist in the app (Stripe was never
  connected), so there are none to export.
- `majik-room-export.zip`, sitting next to this folder, is the same export
  zipped for easy download/transfer.
