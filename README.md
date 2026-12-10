# The Majik Room — full export

Exported 2026-12-10 from the Muse web artifact `music-platform` ("The Majik Room")
at White Majik's request, so the platform can be deployed to outside hosting
(the public-launch plan points at Railway or Fly.io).

## What's in here

| Path | What it is |
| --- | --- |
| `app/` | The complete application source, copied verbatim (see notes below) |
| `app/client/src/` | React + TypeScript client: `App.tsx` (the whole UI), `api.ts`, `theme.css`, image assets |
| `app/server/src/` | Server: `actions.ts` (every API action) and `schema.ts` (Drizzle table definitions) |
| `app/drizzle/` | All 18 SQL migrations (`0001`–`0018`) plus `meta/_journal.json` |
| `data/app.db` | The live SQLite database file, byte-for-byte |
| `data/database.sql` | Full SQL dump (schema + every row) — restores into any SQLite database |
| `data/schema.sql` | Schema only (DDL for all 26 tables) |
| `data/database.json` | Every table as JSON rows, for importing into another stack |
| `media/` | Every uploaded file (track audio, covers, avatar, banner) under its database key |
| `media-manifest.json` | Maps each database blob key → exported file, content type, size, SHA-256 |

## The data, as exported

- 26 tables, 29 rows total. The real content: 1 artist (White Majik, founder),
  2 tracks ("My Turn", "A Fathers Fight") with audio + cover art, 2 song-battle
  rows, 5 host boost tiers, 1 past live session. Every other table is present
  with its full schema and zero rows — nothing was invented to fill them.
- 6 media files, 13,907,110 bytes (~13.3 MB): 2 track MP3s, 2 cover images,
  1 avatar, 1 banner. SHA-256 for each is in `media-manifest.json`.

## Restore the database

```sh
sqlite3 majik-room.db < data/database.sql
```

Verified at export time: the dump restores cleanly and every table's row
count matches the live database. Or just use `data/app.db` directly — it is
the live database file.

## Deploying outside Muse — read this first

The client (`app/client/`) is a standard React + Vite-style TypeScript app and
the database is plain SQLite + Drizzle, so those parts travel as-is. The
server (`app/server/src/actions.ts`) is written against Muse's space SDK
(`@hatch/space-sdk`): actions are declared with `defineAction`, storage goes
through `ctx.db` (Drizzle over SQLite) and uploaded files through `ctx.blobs`.
On outside hosting that thin runtime layer has to be replaced with an
equivalent one — a small HTTP server (Node/Bun) that exposes the same action
names, runs the same Drizzle schema against `data/app.db`, and serves the
files in `media/` for the blob keys stored in the database rows. The business
logic in `actions.ts` (splits, battles, charts, live sessions, Auto DJ) does
not depend on Muse beyond those calls, and `package.json` lists the public
dependencies (React 19, Drizzle ORM, Zod, TanStack Query, lucide-react,
Tailwind CSS 4). `@hatch/space-sdk` itself is Muse-internal and is the one
dependency to swap out.

Money note, unchanged from the app itself: tips, boosts, shop sales and host
signups are ledger records only — no card is charged until a Stripe account
is connected on the new host.
