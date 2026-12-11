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
//   STRIPE_*        — Stripe keys; not used yet (money features stay
//                     ledger-only until Stripe is connected)

import { randomUUID } from "node:crypto";
import { copyFile, mkdir, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express, { type NextFunction, type Request, type Response } from "express";
import { z } from "zod";
import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import * as schema from "./schema";
import { Actions } from "./actions";
import { BlobStore } from "./blobs";
import { runMigrations } from "./migrate";
import {
  SESSION_COOKIE,
  SESSION_MAX_AGE_SECONDS,
  createSession,
  destroySession,
  logInUser,
  parseSessionCookie,
  resolveSessionUser,
  signUpUser,
} from "./auth";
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
  app.use(express.json({ limit: "100mb" }));

  app.get("/health", (_req: Request, res: Response) => {
    res.json({ ok: true, time: new Date().toISOString() });
  });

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
    try {
      const result = await def.handler(ctx, parsedArgs.data);
      const parsedResult = def.response.safeParse(result);
      if (!parsedResult.success) {
        console.error(`[majik-room] action ${body.action} returned an invalid response:`, parsedResult.error.issues);
        res.status(500).json({ error: "action returned an invalid response" });
        return;
      }
      console.log(`[majik-room] ${body.action} ${Date.now() - started}ms`);
      res.json({ data: parsedResult.data });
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

  const shutdown = () => {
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
