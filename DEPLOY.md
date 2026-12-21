# The Majik Room — Deploy Guide

The Majik Room, ready to go public on Railway. This folder is a copy of the
exported Muse app (`~/workspace/majik-room-export/`) plus the standalone
server layer that replaces Muse's space SDK. Nothing here has been bought,
no account has been created, and no service has been signed up for.

## What this is

- **App:** on-demand music platform — uploads, player, artist profiles,
  tips, boosts, shop, battles, charts, live rooms, Auto DJ, badges,
  presence heartbeats. All 58 server actions from the export, unchanged in
  behavior.
- **Data:** SQLite, seeded from the export — White Majik's founder profile
  and his two tracks (My Turn, A Fathers Fight) are already in place.
- **Money:** ledger-only. Tips, boosts, shop sales and host plans are
  recorded, never charged, until Stripe is connected later.

## What changed and why

The export ran on Muse's space SDK, which does not exist outside Muse. The
port replaces that SDK with plain, standard pieces. The app's own code —
`server/src/actions.ts` (all business logic), `server/src/schema.ts`,
`client/src/App.tsx`, the 18 Drizzle migrations, the seed database and the
media files — is untouched except where noted.

### Server (`app/server/src/`)
| File | What it is |
|---|---|
| `sdk.ts` (new) | Standalone replacement for `@hatch/space-sdk` on the server. Exports the same `defineAction`, `z`, `ActionsModule`, `Ctx` the actions file imports, plus `ctx.db` (Drizzle over local SQLite), `ctx.blobs` (file-backed store), and `ctx.invalidateQueries()` (a no-op here — the client invalidates its own queries after mutations, exactly as it already did). |
| `actions.ts` (2 edits) | Import line changed from `@hatch/space-sdk` to `./sdk`. One dead helper removed (`tierNameForHostTiers`, declared but never called anywhere in the original export; removing it was required for a clean typecheck). Nothing else changed. |
| `blobs.ts` (new) | File-backed `ctx.blobs`. Same keys as before (`tracks/<uuid>/audio`, `avatars/<uuid>` …), bytes as files under `MEDIA_DIR`, content type + size in a `blob_meta` table in the same SQLite database. |
| `migrate.ts` (new) | Applies `app/drizzle/` migrations 0001–0018 in journal order, recording each hash (sha256 of the migration file — the same hash drizzle-kit records, so a drizzle-kit database and this one agree). The seeded database is already at 0018, so this is a no-op on first boot; it exists so future schema changes ship as new migration files. |
| `server.ts` (new) | Plain Express + Node. `POST /actions` (same typed RPC the client already speaks: `{action, args, actionCallId}` → `{data}`, or `{error, code, issues}`), `GET /blobs/*` (uploaded files, with HTTP Range support so the audio player can seek), `GET /health`, the built client at `/` with SPA fallback. On first boot with an empty database/media directory it seeds both from `data/app.db` + `media/`; after that the live copies are authoritative and the seeds are never touched again. |
| `schema.ts` | Unchanged. |

### Client (`app/client/src/sdk/` — all new)
Standalone replacements for `@hatch/space-sdk/client` and the
`@hatch/space-sdk/fields` macro, ported from the SDK's own source so
behavior matches:
- `actionClient.ts` — `createActionClient`, `SpaceActionError`, retry policy (`shouldRetryAction` / `actionRetryDelay`), `ApiRequest` / `ApiResponse` types. Same `POST /actions` wire format. Dropped: Muse-host-only auth refresh, the space-unavailable latch, and the cross-viewer invalidation bridge.
- `queryClient.ts` — `spaceQueryClient` with the same defaults (30s stale time, no refetch on focus, auto-invalidate after mutations, failure notice for unhandled mutation errors).
- `field-props.ts` + `fields.generated.ts` — the form-input attributes (`maxLength`, `required`, `min` …) the app spreads onto its inputs, generated from the real action schemas (see `scripts/gen-fields.ts`). Regenerate with `bun run gen:fields` after changing any action's request schema.
- `fileEncoding.ts` — `fileToBase64` / `bytesToBase64` (chunked, safe for multi-MB uploads).
- `safeArea.tsx` — `SafeAreaTopScrim`.
- `failure-notice.ts`, `request-issues.ts` — the save-failure notice and readable zod-issue messages.
- `sdk-base.css` — the SDK's container styles (safe-area vars, full-viewport root, interaction defaults), trimmed to what the app uses. The host-theme rules were dropped: there is no Muse host here, the app is always its own dark funhouse theme.

`app/client/src/api.ts` and `main.tsx` now import from `./sdk/` instead of
the SDK. `App.tsx` changed only in its imports (SDK imports → `./sdk/…`,
`FIELDS` now imported from the generated file instead of the macro) plus one
removed unused `Actions` type import. `client/index.html` title changed
from "Music Platform" to "The Majik Room". `client/build.mjs` is now a plain
`Bun.build` (entry `index.html` → `dist/`, minified, production React,
hashed assets under `dist/assets/`, Tailwind v4 plugin, plus the same
bare-`./<file>` → `./assets/<file>` re-prefix pass the SDK's build did).

### Packaging
- `app/package.json` — renamed to `majik-room`, `@hatch/space-sdk`
  removed, `express` + `@libsql/client` + `tsx` added (runtime),
  `@types/express` + `@types/node` + `bun-plugin-tailwind` added (build).
  Scripts: `start` runs the server (`tsx server/src/server.ts`),
  `build:client` builds the client, `gen:fields` regenerates the field map,
  `typecheck` typechecks client + server.
- `app/package-lock.json` (new) — generated from `package.json` so the
  Docker runtime stage can `npm ci`. `app/bun.lock` regenerated by
  `bun install` (zero references to the space SDK remain).
- `Dockerfile` (new) — multi-stage: Bun builds the client, Node 22-slim
  runs the server with `npm ci --omit=dev` + tsx. No Bun at runtime.
- `railway.json` (new) — Dockerfile builder, `npm start`, healthcheck on
  `/health`, restart on failure.
- `.env.example` (new) — every environment variable, documented.
- `.dockerignore` / `.gitignore` (new) — keep node_modules, build output
  and runtime working copies out of the image/repo.
- `app/AGENTS.md` (rewritten) — the export's copy said "do not build from
  this directory"; that rule governs the live Muse artifact, not this
  standalone deploy copy. This file now says so.
- `README.md` / `EXPORT-MANIFEST.md` / `app/space.json` / `app/DATA-PLAN.md`
  — kept as-is from the export (provenance).

### What was deliberately NOT changed
- No conversion to Postgres. The database is SQLite and stays SQLite, on a
  Railway volume (see below).
- No Stripe code. `STRIPE_SECRET_KEY` / `STRIPE_PUBLISHABLE_KEY` are
  documented as optional env vars; the server does not read them.
- No features added, no UI changed, no copy changed (except the page
  `<title>`).

## Local verification (done 2026-12-10, this VM)

- `bun install` — 162 packages, including `lucide-react@1.89.0` and
  `bun-plugin-tailwind@0.0.15` resolved from the public npm registry.
- `bun run gen:fields` — 58 actions mapped from the live schemas.
- `bun run typecheck` — clean, client + server (strict mode).
- `bun run build:client` — `client/dist/` built (JS 538 KB, CSS 40 KB,
  3 images), `index.html` references `./assets/…` correctly.
- `npm ci --omit=dev` in a clean scratch dir — 146 packages, tsx present.
- Server booted **two ways**, both passed the same smoke tests:
  1. Bun + tsx (`bun run start`, port 3100).
  2. Plain Node 22 + tsx with npm-installed deps only, no Bun anywhere
     (port 3101) — this is exactly what the Dockerfile's runtime stage does.
- Smoke tests passed on both: `GET /` → 200 "The Majik Room";
  `GET /health` → `{"ok":true}`; `POST /actions getPlatform` → founder
  White Majik + 2 tracks (A Fathers Fight 0 plays, My Turn 1 play) with the
  full payload (battles, charts, shop, live sessions…); seeded track audio
  `GET /blobs/…` → 200 `audio/mpeg` 4,357,273 bytes, `Range: bytes=0-1023`
  → 206 with `content-range`; `recordPlay` mutation wrote (A Fathers Fight
  0 → 1 plays); `uploadTrack` with a base64 file → track created and its
  blob served 200 + Range 206; `deleteTrack` → track and blob gone (404
  after); unknown action → 404 `{error, code}`; invalid args → 400
  `{error, code, issues}` with a readable message. No errors in the server
  log. Test tracks were deleted afterwards; the seed data is untouched.
- **Not verified here:** an actual `docker build` — Docker is not installed
  in this VM. The Dockerfile is standard (Bun build stage + `node:22-slim`
  runtime, both base images public), and every step inside it was verified
  separately above, but the first Railway build is the real test of it.

## How to deploy to Railway (step by step)

White already has a Railway account (created 2026-12-10, workspace
"Whitemajik's Pr…", Trial plan). Nothing below creates an account.

1. **Get this folder into a Git repo Railway can see.** Push
   `~/workspace/majik-room-deploy/` to a GitHub repo (private is fine),
   or use `railway up` from this folder with the Railway CLI. Railway
   deploys from the repo; the Dockerfile at the repo root is used.
2. **Create the service.** In White's Railway workspace: New → GitHub Repo
   → pick the repo (or Deploy from the CLI). Railway detects `railway.json`
   and builds with the Dockerfile.
3. **Create the volume (this is what keeps the data).** In the service:
   Settings → Volumes → New Volume, name it `majik-room-data`, mount path
   **`/data`**. Without this, the database and uploads live in the
   container's filesystem and are lost on every redeploy.
4. **Set the variables** (service → Variables):
   - `DB_PATH` = `/data/majik-room.db`
   - `MEDIA_DIR` = `/data/media`
   - `NODE_ENV` = `production` (already set in the Dockerfile; setting it
     here too is harmless)
   - Leave `SESSION_SECRET`, `STRIPE_SECRET_KEY`,
     `STRIPE_PUBLISHABLE_KEY` unset for now (see Env vars below).
   - Do **not** set `PORT` — Railway provides it.
5. **Deploy.** Railway builds the image (Bun stage builds the client,
   Node stage installs prod deps) and starts `npm start`. The healthcheck
   hits `/health`. First boot seeds the volume from `data/app.db` +
   `media/` (founder profile + 2 tracks), then runs any pending
   migrations. Watch the deploy logs for:
   `[majik-room] seeded database from export …`, `[majik-room] seeded 6 media files`,
   `[majik-room] listening on 0.0.0.0:<PORT>`.
6. **Open it.** Railway gives the service a `*.up.railway.app` domain
   (service → Settings → Networking → Generate Domain). Open it and check:
   the Listen feed shows My Turn and A Fathers Fight, and a track plays.
7. **Point the real domain at it** (after the domain is bought — see
   "Still needed from White"): in the service → Settings → Networking →
   Custom Domain, add `themajikroom.com`, then at the registrar add the
   CNAME Railway shows. Railway provisions HTTPS automatically.

### Storage full / uploads failing

The founder Review tab has a STORAGE meter (volume used/free, uploaded
files, orphan files with a one-tap cleanup). Railway volume caps by
plan: **Trial/Free 0.5 GB, Hobby 5 GB**, Pro larger. Songs run
~3–10 MB each, so a trial volume fills after roughly 50–150 songs —
when it fills, uploads are refused with a plain "storage is full"
message and nothing half-saves. To grow it: Railway → project →
`majik-room` service → the volume → **Live Resize** (paid plans; a
trial workspace must upgrade to Hobby first — the volume does not grow
on its own when the plan changes, resize it after upgrading). Volumes
can grow but never shrink, and storage bills on bytes used, so headroom
is cheap. Resize before 100% — at 100% Railway forces an offline
resize with a restart.

### If the first deploy fails
- Build-stage failure: check the log for which step (`bun install`,
  `gen:fields`, `build:client`) failed. All three were verified locally.
- Runtime crash on boot: check `DB_PATH` / `MEDIA_DIR` point at the
  volume (`/data/…`). If the volume is missing, the server still boots
  (it seeds into the container), but data will not survive a redeploy.
- `/health` failing: the server logs the listen line on boot; if it never
  appears, the container likely failed before Express started — read the
  log from the top.

## Environment variables

| Variable | Required? | What it does |
|---|---|---|
| `PORT` | No — Railway sets it | Listen port. Default 3000 for local runs. |
| `DB_PATH` | Yes on Railway | SQLite file. Local default: `<deploy>/data/majik-room.db`. On Railway: `/data/majik-room.db` (the volume). |
| `MEDIA_DIR` | Yes on Railway | Uploaded files (track audio, covers, avatars, banners). Local default: `<deploy>/data/media`. On Railway: `/data/media` (same volume). |
| `SESSION_SECRET` | No — not used yet | Reserved for future sign-in/auth work. The server does not read it today. Set a long random value when auth is added. |
| `STRIPE_SECRET_KEY` | With webhook secret | Turns on real charging with `STRIPE_WEBHOOK_SECRET` (see "Turning on Stripe" below). Either one missing = ledger-only, never charged. |
| `STRIPE_WEBHOOK_SECRET` | With secret key | Signing secret for `POST /stripe/webhook`. |
| `STRIPE_PUBLISHABLE_KEY` | No | Not needed for hosted Checkout; reserved. |
| `STRIPE_HOST_PRICE_ID` | No | Recurring $2.99/mo Price for the Host plan; inline price used when unset. |
| `STRIPE_SHELF_PRICE_ID` | No | Recurring $10/mo Price for the Reel Shelf; inline price used when unset. |
| `SMTP_HOST` | No — needed for emailed password resets | Mail server hostname from the email provider (e.g. `smtp.gmail.com`, `smtp.resend.com`, `email-smtp.us-east-1.amazonaws.com`). **Until this (and `SMTP_FROM` or `SMTP_USER`) is set, no email is sent:** a password-reset link is written to the Railway deploy log instead, for the founder to pass to the artist by hand. |
| `SMTP_PORT` | No | Mail server port. Default `587` (STARTTLS). Use `465` for implicit TLS. |
| `SMTP_USER` | With `SMTP_HOST` | SMTP username from the provider (often the full email address; for Gmail, the Gmail address). |
| `SMTP_PASS` | With `SMTP_USER` | SMTP password / API key from the provider (for Gmail, an **App Password**, not the account password). Set it only in Railway Variables — never in code or chat. |
| `SMTP_FROM` | With `SMTP_HOST` | From address on reset emails, e.g. `The Majik Room <no-reply@themajikroom.com>`. Defaults to `SMTP_USER`. Most providers require this to be an address/domain verified with them. |
| `SMTP_SECURE` | No | `true` = implicit TLS from the first byte (port 465 style). Default: on for port 465, off otherwise (port 587 upgrades via STARTTLS; the server refuses to log in unencrypted). |
| `APP_BASE_URL` | No — recommended | Public origin password-reset links are built on, e.g. `https://themajikroom.com`. Unset, links use whatever host the request came in on. |

## Run it locally (for testing)

```sh
cd ~/workspace/majik-room-deploy/app
bun install            # once
bun run gen:fields     # only after changing an action's request schema
bun run build:client   # rebuild the client
bun run start          # serves on http://localhost:3000
```

First boot creates `~/workspace/majik-room-deploy/data/majik-room.db` and
`data/media/` (seeded from the export) and serves on port 3000. Those two
are runtime working copies — gitignored/dockerignored, safe to delete to
re-seed from scratch.

## Still needed from White (before it can go live)

1. **The deploy itself** — this folder has to reach Railway (push to GitHub
   or `railway up`) and the service + volume + variables above have to be
   created under his Railway account. Muse cannot create accounts or push
   to his GitHub/Railway; White (or someone with his Railway access) runs
   the steps in "How to deploy" — about 15 minutes, no code.
2. **The domain** — `themajikroom.com` is not bought yet. The 4 PM wallet
   ask (cron `ask-domain-wallet-4pm`, 2026-12-10 16:00 CST) covers it:
   $12.08/yr first year ($6.48 with new-customer code NEWCOM648). Once
   bought, point its DNS at Railway (step 7 above). The Railway
   `*.up.railway.app` address works before the domain is ready.
3. **Stripe — later, not a launch blocker.** Money features already record
   as pending until Stripe connects. When he wants real charges: connect
   Stripe (https://agent.meta.ai/connectors/connect/stripe), finish
   verification inside Stripe, and tell Muse — the payment code still has
   to be added after that.
4. **Legal/artist terms** — still open from the launch plan: terms of use,
   artist upload agreement, and a formal takedown process. The app already
   states the no-copyrighted-music rule and has a report/review flow, but
   there is no written legal page yet.

## Costs (from the 2026-12-10 launch plan)

Railway Hobby ~$18/mo + domain ~$1/mo ≈ **~$19/mo all-in year one** for
themajikroom.com. The Railway Trial plan White is on covers the first
deploy; Hobby billing starts when the trial ends — check the trial terms
in his Railway dashboard before it matters.

## Turning on Stripe (env keys only — code is ready)

Until both keys below are set, money stays ledger-only exactly as
today (recorded, never charged) and all copy says so. Setting them
flips tips, boosts, shop sales and the $2.99/mo Host plan to Stripe
hosted Checkout; the ledger row is written by the webhook only after
payment completes, splits stay 90/10, boost guaranteed-play enqueues
on payment, host badge turns on on subscription confirmation, cancel
cancels in Stripe too, and refunds drop out of every total.

1. In Stripe (dashboard.stripe.com) finish account activation
   (business/bank/tax details live in Stripe only — never in chat).
2. Developers → API keys: copy the **Secret key** (`sk_live_…`; use
   `sk_test_…` first to test with card 4242 4242 4242 4242).
3. Developers → Webhooks → Add endpoint:
   URL `https://themajikroom.com/stripe/webhook`, events:
   `checkout.session.completed`, `invoice.paid`,
   `customer.subscription.updated`, `customer.subscription.deleted`,
   `charge.refunded`. Copy the endpoint **Signing secret** (`whsec_…`).
4. Railway service → Variables, set:
   - `STRIPE_SECRET_KEY` = the secret key
   - `STRIPE_WEBHOOK_SECRET` = the signing secret
   - `APP_BASE_URL` = `https://themajikroom.com`
   - Optional `STRIPE_PUBLISHABLE_KEY` (not needed for hosted
     Checkout), optional `STRIPE_HOST_PRICE_ID` (a recurring $2.99/mo
     Price; without it the price is built inline).
5. Redeploy. Boot log must say `payments: Stripe checkout ON`.
   Test one tip end-to-end before announcing.
6. Payouts to artists/hosts are NOT automatic yet: money lands in
   the platform Stripe account and the 90% shares are tracked in the
   ledger. Stripe Connect onboarding per artist is the next build
   when White wants automatic payouts.

Never paste keys in chat or code — Railway Variables only.

## Turning on reset emails (SMTP, env only — code is ready)

Cheapest route: **Resend free plan** (3,000 emails/month, 100/day —
far above reset-link volume).

1. Sign up at resend.com, add domain `themajikroom.com`, add the
   DKIM/SPF DNS records Resend shows at Namecheap, wait for Verified.
2. Create an API key (`re_…`, sending access).
3. Railway Variables:
   - `SMTP_HOST=smtp.resend.com`
   - `SMTP_PORT=465` (implicit TLS; `587` STARTTLS also works)
   - `SMTP_USER=resend` (the literal word)
   - `SMTP_PASS=` the API key
   - `SMTP_FROM=The Majik Room <no-reply@themajikroom.com>`
   - `APP_BASE_URL=https://themajikroom.com`
4. Redeploy, then use Forgot password with a real account and check
   the inbox + Railway log (`password reset email sent to …`).
   Until then reset links go to the Railway log for founder delivery.

Any standard SMTP provider works the same way (Gmail App Password,
Brevo, SES…): host/port/user/pass/from, port 465 or 587.

## Auto DJ runs on the server

No browser needs to stay open: a server timer advances every live
Auto DJ station when the current track's measured length runs out
(duration captured at upload, backfilled when a room plays a song;
240s fallback for unmeasured songs), boosted first, then must-play
submissions, then queue order, refilling when dry. Browser rooms
still nudge on track end; an atomic claim prevents double-advance.
