// The Majik Room — standalone server.
//
// Plain Express + Node. Replaces the Muse space runtime:
//   - POST /actions  — the same typed RPC the React client already speaks:
//     body { action, args, actionCallId } -> { data } on success, or
//     { error, code, issues } on failure. Every action in
//     server/src/actions.ts runs here, validated by its own zod schemas.
//   - GET /blobs/<key> — uploaded files (track audio, covers, avatars,
//     banners) with HTTP Range support, so the audio player can seek.
//   - GET / — the built React client (client/dist), SPA fallback.
//   - GET /health — liveness probe for Railway.
//
// Data: SQLite via drizzle-orm/libsql (the same driver the Muse runtime
// used), at DB_PATH. Uploads live as files under MEDIA_DIR. On first boot
// with an empty database/media directory, both are seeded from the export
// (data/app.db + media/) so the platform starts with White Majik's profile
// and his two tracks already in place. Migrations in app/drizzle/ apply
// automatically at boot (see migrate.ts).
//
// Environment:
//   PORT            — listen port (Railway sets this; default 3000)
//   DB_PATH         — SQLite file (default <deploy>/data/majik-room.db;
//                     on Railway set to /data/majik-room.db, a volume)
//   MEDIA_DIR       — uploaded-file directory (default <deploy>/data/media;
//                     on Railway set to /data/media, the same volume)
//   SESSION_SECRET  — not used: sessions are random bearer tokens stored
//                     server-side (see server/src/auth.ts), not signed JWTs
//   STRIPE_SECRET_KEY + STRIPE_WEBHOOK_SECRET — set both in Railway
//                     Variables to turn on real charging (hosted
//                     Checkout + /stripe/webhook). Unset = ledger-only,
//                     exactly as before. See DEPLOY.md.
//   SMTP_HOST / SMTP_PORT / SMTP_USER / SMTP_PASS / SMTP_FROM /
//   SMTP_SECURE     — outgoing mail for password reset links (see
//                     server/src/mail.ts). Unset = no email is sent; the
//                     reset link is written to the server log for the
//                     founder to pass on by hand.
//   APP_BASE_URL    — public origin reset links are built on (e.g.
//                     https://themajikroom.com). Unset = the request's
//                     own origin.

import { randomUUID } from "node:crypto";
import { copyFile, mkdir, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express, { type NextFunction, type Request, type Response } from "express";
import { z } from "zod";
import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import * as schema from "./schema";
import { Actions, advanceDueAutoDjSessions, ensureWeeklyWinners, handleStripeEvent } from "./actions";
import { paymentsEnabled, verifyStripeWebhook } from "./stripe";
import { BlobStore } from "./blobs";
import { runMigrations } from "./migrate";
import {
  SESSION_COOKIE,
  SESSION_MAX_AGE_SECONDS,
  createSession,
  destroySession,
  logInUser,
  normalizeEmail,
  parseSessionCookie,
  requestPasswordReset,
  resetPassword,
  resolveSessionUser,
  signUpListener,
  signUpUser,
} from "./auth";
import { appBaseUrl, sendPasswordResetEmail } from "./mail";
import type { ActionDefinition, Ctx } from "./sdk";

const DEPLOY_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const CLIENT_DIST = path.join(DEPLOY_ROOT, "app", "client", "dist");
const DRIZZLE_DIR = path.join(DEPLOY_ROOT, "app", "drizzle");
const SEED_DB = path.join(DEPLOY_ROOT, "data", "app.db");
const SEED_MEDIA_DIR = path.join(DEPLOY_ROOT, "media");
const SEED_MANIFEST = path.join(DEPLOY_ROOT, "media-manifest.json");

const PORT = Number(process.env.PORT ?? 3000);
const DB_PATH = process.env.DB_PATH ?? path.join(DEPLOY_ROOT, "data", "majik-room.db");
const MEDIA_DIR = process.env.MEDIA_DIR ?? path.join(DEPLOY_ROOT, "data", "media");

function readableZodMessage(error: { issues: { path: readonly PropertyKey[]; message: string }[] }): string {
  const parts = error.issues.map((issue) => {
    const at = issue.path.length > 0 ? `${issue.path.map(String).join(".")}: ` : "";
    return `${at}${issue.message}`;
  });
  return parts.join("; ") || "invalid request";
}

async function main(): Promise<void> {
  await mkdir(path.dirname(DB_PATH), { recursive: true });
  await mkdir(MEDIA_DIR, { recursive: true });

  // Seed the database on first boot: copy the exported live database so the
  // platform starts with the founder profile and tracks already in place.
  // After that the volume's copy is authoritative — never overwritten.
  let seededDb = false;
  try {
    await stat(DB_PATH);
  } catch {
    try {
      await copyFile(SEED_DB, DB_PATH);
      seededDb = true;
      console.log(`[majik-room] seeded database from export (${DB_PATH})`);
    } catch {
      console.log("[majik-room] no seed database found; starting with an empty database");
    }
  }

  const client = createClient({ url: `file:${DB_PATH}` });
  const db = drizzle(client, { schema });

  // The database lives on a network volume, where SQLite's WAL mode pays
  // a large fixed cost per read burst — one tiny SELECT measured ~8s live
  // (same query: ~3ms on local disk), because every read transaction
  // works the shared-memory wal-index and file locks over the network.
  // Rollback-journal mode has no wal-index or shared-memory files, so
  // reads stay cheap. It is SQLite's default mode, safe for this
  // single-process server, and reversible with one PRAGMA. Set once at
  // boot — it persists in the database header.
  try {
    const jm = await client.execute("PRAGMA journal_mode=DELETE");
    console.log("[majik-room] journal_mode:", JSON.stringify(jm.rows?.[0] ?? null));
  } catch (err) {
    console.log("[majik-room] could not set journal_mode=DELETE, keeping WAL:", err instanceof Error ? err.message : err);
  }

  const applied = await runMigrations(client, DRIZZLE_DIR);
  if (applied.length > 0) console.log(`[majik-room] applied migrations: ${applied.join(", ")}`);

  const blobs = new BlobStore(MEDIA_DIR, db);
  await blobs.init();
  // Re-seed on every boot, not only when MEDIA_DIR is empty: the seed is
  // idempotent (it only copies files that are missing or corrupted and
  // only records meta rows that are absent), so a live volume that lost
  // a seed file heals itself on the next deploy instead of serving a
  // blank photo forever.
  const seededMedia = await blobs.seedFromManifest(SEED_MANIFEST, SEED_MEDIA_DIR);
  if (seededMedia > 0) console.log(`[majik-room] seeded ${seededMedia} media files`);
  if (seededDb) console.log("[majik-room] database seeded from the export");

  const app = express();
  // Railway terminates TLS at the edge and forwards the proto — trust it so
  // req.secure is right and the session cookie gets the Secure flag on HTTPS.
  app.set("trust proxy", 1);

  // Stripe webhook: needs the RAW body for signature verification, so
  // it mounts before the JSON parser. Unconfigured (no keys) it 404s
  // like any unknown route — money stays ledger-only.
  app.post("/stripe/webhook", express.raw({ type: "application/json", limit: "1mb" }), async (req: Request, res: Response) => {
    if (!paymentsEnabled()) {
      res.status(404).json({ error: "not configured" });
      return;
    }
    const raw = req.body as Buffer;
    if (!verifyStripeWebhook(raw, req.headers["stripe-signature"] as string | undefined)) {
      res.status(400).json({ error: "bad signature" });
      return;
    }
    try {
      const event = JSON.parse(raw.toString("utf8")) as Record<string, unknown>;
      const ctx: Ctx = {
        slug: "music-platform",
        invocationId: randomUUID(),
        db: (() => db) as unknown as Ctx["db"],
        blobs,
        invalidateQueries: () => {},
        user: null,
      };
      await handleStripeEvent(ctx, event);
      invalidatePlatformCache();
      res.json({ received: true });
    } catch (err) {
      console.error("[majik-room] stripe webhook failed:", err instanceof Error ? err.message : err);
      // 500 makes Stripe retry — fulfillment is idempotent, so a
      // retry after a partial failure reconciles instead of doubling.
      res.status(500).json({ error: "webhook failed" });
    }
  });

  // 150mb: a reel upload carries a phone video (100 MB cap) as
  // base64 (~134 MB on the wire) inside the JSON action call.
  app.use(express.json({ limit: "150mb" }));

  app.get("/health", (_req: Request, res: Response) => {
    res.json({ ok: true, time: new Date().toISOString() });
  });

  // ---- getPlatform cache ----
  // The platform payload is the front page's whole data load, and the
  // client re-asks for it every 20s per open tab. The store behind it is
  // SQLite on a network volume, where one burst of reads costs seconds
  // and the driver runs each query synchronously on the event loop — so
  // uncached polls queue up behind each other and the page takes minutes
  // to load. The payload is therefore cached in memory per caller:
  //   - key: the caller's identity — user:<id> when logged in, otherwise
  //     anon:<voterKey> (the per-browser id). Private slices (my saves,
  //     my queue, my spend, my battle votes, owner money fields) never
  //     leak across callers; two browsers never share an entry.
  //   - TTL 30s: live data (chat, votes, presence) goes stale by at most
  //     30s, inside the client's own 20s poll cadence.
  //   - single-flight: concurrent callers awaiting the same key share one
  //     recompute instead of queueing a burst each.
  //   - invalidation: any successful write action (and a new signup)
  //     bumps the version, so the next load re-reads immediately — a
  //     caller's own vote, tip, upload or signup is never stale. Pure
  //     presence heartbeats are exempt: their staleness is bounded by
  //     the TTL anyway, and bumping on every heartbeat would defeat
  //     the cache during a live show.
  const PLATFORM_CACHE_TTL_MS = 30_000;
  const PLATFORM_CACHE_MAX_ENTRIES = 50;
  let platformVersion = 0;
  interface PlatformCacheEntry {
    version: number;
    at: number;
    promise: Promise<unknown>;
  }
  const platformCache = new Map<string, PlatformCacheEntry>();
  const platformCacheKey = (user: { id: number } | null, voterKey?: string | null): string =>
    user ? `user:${user.id}` : `anon:${(voterKey ?? "").trim()}`;
  const invalidatePlatformCache = () => {
    platformVersion += 1;
    platformCache.clear();
  };

  // Email + password accounts for artists and hosts. Browsing and listening
  // stay open — these endpoints are only for signing up / logging in. The
  // session lives in an HttpOnly cookie (Secure on HTTPS); the browser never
  // sees the token value in JavaScript.
  const signUpBody = z.object({
    email: z.string().min(3).max(120),
    password: z.string().min(8).max(200),
    displayName: z.string().trim().min(1).max(80),
  });
  const logInBody = z.object({
    email: z.string().min(3).max(120),
    password: z.string().min(1).max(200),
  });
  const setSessionCookie = (res: Response, token: string, req: Request) => {
    const secure = req.secure ? "; Secure" : "";
    res.setHeader(
      "Set-Cookie",
      `${SESSION_COOKIE}=${token}; HttpOnly; Path=/; Max-Age=${SESSION_MAX_AGE_SECONDS}; SameSite=Lax${secure}`,
    );
  };
  const authError = (res: Response, err: unknown) => {
    res.status(400).json({ error: err instanceof Error ? err.message : "That didn't go through — try again." });
  };

  app.post("/auth/signup", async (req: Request, res: Response) => {
    const parsed = signUpBody.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: readableZodMessage(parsed.error) });
      return;
    }
    try {
      const user = await signUpUser(db, parsed.data);
      const session = await createSession(db, user.id);
      setSessionCookie(res, session.token, req);
      // A new account means a new artist profile — drop cached payloads
      // so the next front-page load shows them.
      invalidatePlatformCache();
      res.json({ user });
    } catch (err) {
      authError(res, err);
    }
  });

  // Listener signup (White, 2027-01-01): same session machinery,
  // but the account owns a listener profile (name, photo, bio)
  // and no artist profile — see signUpListener in auth.ts.
  const signUpListenerBody = z.object({
    email: z.string().min(3).max(120),
    password: z.string().min(8).max(200),
    displayName: z.string().trim().min(1).max(80),
    bio: z.string().trim().max(600).default(""),
  });
  app.post("/auth/signup-listener", async (req: Request, res: Response) => {
    const parsed = signUpListenerBody.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: readableZodMessage(parsed.error) });
      return;
    }
    try {
      const user = await signUpListener(db, parsed.data);
      const session = await createSession(db, user.id);
      setSessionCookie(res, session.token, req);
      // A new listener profile — drop cached payloads so the next
      // load carries it.
      invalidatePlatformCache();
      res.json({ user });
    } catch (err) {
      authError(res, err);
    }
  });

  app.post("/auth/login", async (req: Request, res: Response) => {
    const parsed = logInBody.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: readableZodMessage(parsed.error) });
      return;
    }
    try {
      const user = await logInUser(db, parsed.data);
      const session = await createSession(db, user.id);
      setSessionCookie(res, session.token, req);
      res.json({ user });
    } catch (err) {
      authError(res, err);
    }
  });

  app.post("/auth/logout", async (req: Request, res: Response) => {
    await destroySession(db, parseSessionCookie(req.headers.cookie));
    res.setHeader("Set-Cookie", `${SESSION_COOKIE}=; HttpOnly; Path=/; Max-Age=0; SameSite=Lax`);
    res.json({ ok: true });
  });

  // Forgot password: ask for a reset link, then set a new password from
  // it. The ask always answers the same — account or no account, email
  // sent or waiting on founder manual delivery (no mail service yet, see
  // mail.ts) — so it can't probe which emails have accounts and never
  // claims an email was sent when it wasn't. The token itself only ever
  // travels in the emailed/logged link, never in a response here.
  //
  // Rate limits are in-memory sliding windows (same pattern as the
  // delete-profile guard in actions.ts): a restart resets the counters,
  // never the protection that matters. Every ask counts, known email or
  // not, so hitting the limit reveals nothing either.
  const resetRateWindows = new Map<string, number[]>();
  const resetRateLimited = (key: string, limit: number, windowMs: number): boolean => {
    const now = Date.now();
    const hits = (resetRateWindows.get(key) ?? []).filter((at) => now - at < windowMs);
    if (hits.length >= limit) {
      resetRateWindows.set(key, hits);
      return true;
    }
    hits.push(now);
    resetRateWindows.set(key, hits);
    return false;
  };
  const RESET_RATE_WINDOW_MS = 60 * 60 * 1000;
  const forgotPasswordBody = z.object({ email: z.string().min(3).max(120) });
  const resetPasswordBody = z.object({
    token: z.string().min(1).max(200),
    password: z.string().min(1).max(200),
  });

  app.post("/auth/forgot-password", async (req: Request, res: Response) => {
    const parsed = forgotPasswordBody.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: readableZodMessage(parsed.error) });
      return;
    }
    const email = normalizeEmail(parsed.data.email);
    if (
      resetRateLimited(`forgot:email:${email}`, 5, RESET_RATE_WINDOW_MS) ||
      resetRateLimited(`forgot:ip:${req.ip ?? "unknown"}`, 20, RESET_RATE_WINDOW_MS)
    ) {
      res.status(429).json({ error: "Too many reset requests — wait a bit and try again." });
      return;
    }
    try {
      const issued = await requestPasswordReset(db, email);
      if (issued) {
        const origin = `${req.protocol}://${req.get("host") ?? "localhost"}`;
        const resetUrl = `${appBaseUrl(origin)}/reset-password?token=${issued.token}`;
        await sendPasswordResetEmail({ to: issued.email, resetUrl });
      }
    } catch (err) {
      // Even a server hiccup answers the same — the requester learns
      // nothing about whether the account exists.
      console.error("[majik-room] password reset request failed:", err instanceof Error ? err.message : err);
    }
    res.json({ ok: true, message: "If that email has an account, a reset link is on its way." });
  });

  app.post("/auth/reset-password", async (req: Request, res: Response) => {
    const parsed = resetPasswordBody.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: readableZodMessage(parsed.error) });
      return;
    }
    if (resetRateLimited(`reset:ip:${req.ip ?? "unknown"}`, 30, RESET_RATE_WINDOW_MS)) {
      res.status(429).json({ error: "Too many reset requests — wait a bit and try again." });
      return;
    }
    try {
      await resetPassword(db, parsed.data);
      // Every session for the account was just invalidated — clear this
      // browser's cookie too and send them to log in fresh.
      res.setHeader("Set-Cookie", `${SESSION_COOKIE}=; HttpOnly; Path=/; Max-Age=0; SameSite=Lax`);
      res.json({ ok: true });
    } catch (err) {
      authError(res, err);
    }
  });

  // Typed RPC: the client POSTs { action, args, actionCallId } and reads
  // { data }; on failure it reads { error } (and code/issues when present).
  app.post("/actions", async (req: Request, res: Response) => {
    const started = Date.now();
    const body = (req.body ?? {}) as { action?: unknown; args?: unknown };
    if (typeof body.action !== "string" || body.action.length === 0) {
      res.status(400).json({ error: "missing action", code: "invalid_request" });
      return;
    }
    const def = (Actions as Record<string, ActionDefinition | undefined>)[body.action];
    if (!def) {
      res.status(404).json({ error: `unknown action: ${body.action}`, code: "unknown_action" });
      return;
    }
    const parsedArgs = def.request.safeParse(body.args ?? {});
    if (!parsedArgs.success) {
      res.status(400).json({
        error: readableZodMessage(parsedArgs.error),
        code: "invalid_request",
        issues: parsedArgs.error.issues.map((issue) => ({
          path: issue.path,
          message: issue.message,
        })),
      });
      return;
    }
    const ctx: Ctx = {
      slug: "music-platform",
      invocationId: randomUUID(),
      db: (() => db) as unknown as Ctx["db"],
      blobs,
      invalidateQueries: () => {},
      // Whoever's session cookie this is — null when browsing logged out.
      // Artist/host actions check it; listeners never need it.
      user: await resolveSessionUser(db, parseSessionCookie(req.headers.cookie)),
    };
    // Run one action and validate its response, exactly as before.
    const runAction = async () => {
      const result = await def.handler(ctx, parsedArgs.data);
      const parsedResult = def.response.safeParse(result);
      if (!parsedResult.success) {
        console.error(`[majik-room] action ${body.action} returned an invalid response:`, parsedResult.error.issues);
        throw new Error("action returned an invalid response");
      }
      return parsedResult.data;
    };
    try {
      if (body.action === "getPlatform") {
        const key = platformCacheKey(ctx.user, (parsedArgs.data as { voterKey?: string }).voterKey);
        const hit = platformCache.get(key);
        if (hit && hit.version === platformVersion && Date.now() - hit.at < PLATFORM_CACHE_TTL_MS) {
          const data = await hit.promise;
          console.log(`[majik-room] getPlatform (cached) ${Date.now() - started}ms`);
          res.json({ data });
          return;
        }
        const entry: PlatformCacheEntry = { version: platformVersion, at: Date.now(), promise: runAction() };
        platformCache.set(key, entry);
        if (platformCache.size > PLATFORM_CACHE_MAX_ENTRIES) {
          const oldest = platformCache.keys().next().value;
          if (oldest !== undefined && oldest !== key) platformCache.delete(oldest);
        }
        let data: unknown;
        try {
          data = await entry.promise;
        } catch (err) {
          if (platformCache.get(key) === entry) platformCache.delete(key);
          throw err;
        }
        console.log(`[majik-room] ${body.action} ${Date.now() - started}ms`);
        res.json({ data });
        return;
      }
      const data = await runAction();
      // A successful write changes what getPlatform returns — drop every
      // cached payload so the next load re-reads. Presence heartbeats
      // only move last-seen timestamps, so they leave the cache alone.
      // Direct messages are private and never ride the platform payload,
      // so they leave the cache alone too — the client polls them for
      // unread counts, and busting the cache on every poll would undo
      // the speed fix.
      if (
        body.action !== "heartbeatLiveListener" &&
        body.action !== "tuneInLive" &&
        body.action !== "leaveLiveListener" &&
        body.action !== "sendDirectMessage" &&
        body.action !== "getDirectMessages" &&
        body.action !== "getDirectMessageThread"
      ) {
        invalidatePlatformCache();
      }
      console.log(`[majik-room] ${body.action} ${Date.now() - started}ms`);
      res.json({ data });
    } catch (err) {
      console.error(`[majik-room] action ${body.action} failed:`, err);
      const message = err instanceof Error ? err.message : "action failed";
      // Auth refusals get their real status so the client treats them as
      // permanent (no retry) and shows the plain sentence.
      const status = message.startsWith("Log in")
        ? 401
        : message.startsWith("That's not your") || message.startsWith("Only the platform owner")
          ? 403
          : 500;
      res.status(status).json({ error: message });
    }
  });

  // Uploaded files. Keys look like tracks/<uuid>/audio (no extension), so
  // the content type comes from the blob_meta table, not the filename.
  // res.sendFile handles HTTP Range requests, which the audio player needs
  // for seeking. Keys are random UUIDs, so a long immutable cache is safe.
  app.get("/blobs/*", async (req: Request, res: Response) => {
    const key = decodeURIComponent((req.params as unknown as string[])[0] ?? "");
    let file: string;
    try {
      file = blobs.resolvePath(key);
    } catch {
      res.status(400).json({ error: "invalid blob key" });
      return;
    }
    const meta = await blobs.head(key);
    if (!meta) {
      res.status(404).json({ error: "blob not found" });
      return;
    }
    res.sendFile(file, {
      dotfiles: "deny",
      headers: {
        "Content-Type": meta.contentType,
        "Cache-Control": "public, max-age=31536000, immutable",
      },
    });
  });

  // Built client. Hashed assets cache for a year; index.html never caches.
  app.use(express.static(CLIENT_DIST, { index: false, maxAge: "1y", immutable: true }));
  app.get("*", (_req: Request, res: Response) => {
    res.sendFile(path.join(CLIENT_DIST, "index.html"), {
      headers: { "Cache-Control": "no-cache" },
    });
  });

  // JSON error handler (keeps the client contract: always { error }).
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    console.error("[majik-room] request failed:", err);
    if (err instanceof SyntaxError) {
      res.status(400).json({ error: "invalid JSON body", code: "invalid_request" });
      return;
    }
    res.status(500).json({ error: err instanceof Error ? err.message : "request failed" });
  });

  const server = app.listen(PORT, "0.0.0.0", () => {
    console.log(`[majik-room] listening on 0.0.0.0:${PORT}`);
    console.log(`[majik-room] db: ${DB_PATH}`);
    console.log(`[majik-room] media: ${MEDIA_DIR}`);
  });

  // Warm the anonymous platform cache in the background: the first
  // visitor after a deploy would otherwise pay the full read burst
  // before seeing anything. Runs after listen so boot is not delayed;
  // a failure only logs — the next request recomputes on its own.
  void (async () => {
    try {
      const warmCtx: Ctx = {
        slug: "music-platform",
        invocationId: randomUUID(),
        db: (() => db) as unknown as Ctx["db"],
        blobs,
        invalidateQueries: () => {},
        user: null,
      };
      const warmDef = Actions.getPlatform;
      const result = await warmDef.handler(warmCtx, {});
      const parsed = warmDef.response.safeParse(result);
      if (parsed.success) {
        platformCache.set("anon:", { version: platformVersion, at: Date.now(), promise: Promise.resolve(parsed.data) });
        console.log("[majik-room] warmed anonymous platform cache");
      }
    } catch (err) {
      console.log("[majik-room] platform cache warmup failed:", err instanceof Error ? err.message : err);
    }
  })();

  // Server Auto DJ: advance live Auto DJ stations on track length so
  // the music keeps moving with no browser open anywhere. Browser
  // rooms still nudge on track end; the atomic claim in the advance
  // makes double-advance impossible.
  let autoDjTickRunning = false;
  const autoDjTimer = setInterval(() => {
    if (autoDjTickRunning) return;
    autoDjTickRunning = true;
    void (async () => {
      try {
        const ctx: Ctx = {
          slug: "music-platform",
          invocationId: randomUUID(),
          db: (() => db) as unknown as Ctx["db"],
          blobs,
          invalidateQueries: () => {},
          user: null,
        };
        const advanced = await advanceDueAutoDjSessions(ctx);
        // Week rollover: last week's coldest song gets its free
        // 24-hour boost in every host queue, hottest gets its badge.
        const weeklyChanged = await ensureWeeklyWinners(ctx);
        if (advanced > 0 || weeklyChanged) invalidatePlatformCache();
      } catch (err) {
        console.error("[majik-room] auto-dj timer failed:", err instanceof Error ? err.message : err);
      } finally {
        autoDjTickRunning = false;
      }
    })();
  }, 5_000);
  autoDjTimer.unref();
  console.log(`[majik-room] payments: ${paymentsEnabled() ? "Stripe checkout ON" : "ledger-only (Stripe keys not set)"}`);

  const shutdown = () => {
    clearInterval(autoDjTimer);
    server.close(() => {
      client.close();
      process.exit(0);
    });
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}

main().catch((err) => {
  console.error("[majik-room] failed to start:", err);
  process.exit(1);
});
