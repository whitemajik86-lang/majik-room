// File-backed blob storage — standalone replacement for `ctx.blobs`.
//
// The Muse runtime stored uploads in its own blob store, keyed like
// `tracks/<uuid>/audio`, `avatars/<uuid>`, `banners/<uuid>` (no file
// extension on the key). This store keeps the same keys and the same
// `BlobClient` surface (put / getUrl / delete / head / list), but the bytes
// live as files under MEDIA_DIR and the content type + size live in a
// `blob_meta` table in the same SQLite database as the app data.
//
// Files are content-addressed by random-UUID keys, so a key is never
// overwritten with different bytes — safe to serve with a long immutable
// cache. `getUrl` returns a same-origin path (`/blobs/<key>`) that the
// Express server serves with HTTP Range support, so the audio player can
// seek.

import { createHash } from "node:crypto";
import { copyFile, mkdir, readFile, rm, stat, statfs, writeFile } from "node:fs/promises";
import path from "node:path";
import { sql } from "drizzle-orm";
import type { LibSQLDatabase } from "drizzle-orm/libsql";
import type { BlobClient, BlobMetadata, BlobPutData, BlobPutOptions, BlobStorageUsage, BlobUrlOptions } from "./sdk";

interface ManifestEntry {
  key: string;
  file: string;
  contentType: string;
  sizeBytes: number;
  sha256: string;
}

export class BlobStore implements BlobClient {
  // Typed as only the Drizzle methods this store uses (run/all), so any
  // schema-typed database can be passed in.
  constructor(
    private readonly mediaDir: string,
    private readonly db: Pick<LibSQLDatabase, "run" | "all">,
  ) {}

  /** Create the blob_meta table if it does not exist yet. */
  async init(): Promise<void> {
    await this.db.run(sql`
      CREATE TABLE IF NOT EXISTS blob_meta (
        key TEXT PRIMARY KEY,
        content_type TEXT NOT NULL,
        size_bytes INTEGER NOT NULL,
        created_at_ms INTEGER NOT NULL
      )
    `);
  }

  /**
   * Seed the store from the export's media files.
   *
   * Idempotent and safe to run on every boot: a manifest entry is copied
   * only when its file is missing or its bytes no longer match the
   * manifest hash, and its meta row is recorded whenever it is absent.
   * This matters because the server used to seed only when MEDIA_DIR was
   * empty — a seed file lost or corrupted on a live volume (e.g. White
   * Majik's avatar) was never restored, and a file without a meta row
   * stayed unservable even though the bytes were on disk.
   * Returns how many files were (re)copied.
   */
  async seedFromManifest(manifestPath: string, seedMediaRoot: string): Promise<number> {
    let manifest: ManifestEntry[];
    try {
      manifest = JSON.parse(await readFile(manifestPath, "utf8")) as ManifestEntry[];
    } catch {
      return 0;
    }
    let copied = 0;
    for (const entry of manifest) {
      const dest = this.filePath(entry.key);
      let intact = false;
      try {
        const data = await readFile(dest);
        intact = createHash("sha256").update(data).digest("hex") === entry.sha256;
      } catch {
        intact = false; // missing or unreadable — re-copy below
      }
      if (!intact) {
        const src = path.join(seedMediaRoot, path.relative("media", entry.file));
        try {
          await mkdir(path.dirname(dest), { recursive: true });
          await copyFile(src, dest);
        } catch {
          continue; // seed file missing — leave the key unseeded
        }
        copied += 1;
      }
      // Record the meta row whenever it is absent, even when the file was
      // already there: without it, /blobs answers 404 for a file on disk.
      await this.db.run(sql`
        INSERT INTO blob_meta (key, content_type, size_bytes, created_at_ms)
        VALUES (${entry.key}, ${entry.contentType}, ${entry.sizeBytes}, ${Date.now()})
        ON CONFLICT(key) DO NOTHING
      `);
    }
    return copied;
  }

  /** Resolve a key to a path inside MEDIA_DIR; rejects traversal. */
  private filePath(key: string): string {
    if (!key || key.includes("..") || path.isAbsolute(key)) {
      throw new Error(`invalid blob key: ${key}`);
    }
    const resolved = path.resolve(this.mediaDir, key);
    const root = path.resolve(this.mediaDir);
    if (resolved !== root && !resolved.startsWith(root + path.sep)) {
      throw new Error(`invalid blob key: ${key}`);
    }
    return resolved;
  }

  private async toBuffer(data: BlobPutData): Promise<Buffer> {
    if (typeof data === "string") return Buffer.from(data, "utf8");
    if (data instanceof Blob) return Buffer.from(await data.arrayBuffer());
    if (data instanceof ArrayBuffer) return Buffer.from(data);
    return Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  }

  async storageUsage(): Promise<BlobStorageUsage | null> {
    try {
      const fs = await statfs(this.mediaDir);
      const totalBytes = Number(fs.blocks) * Number(fs.bsize);
      const freeBytes = Number(fs.bavail) * Number(fs.bsize);
      if (!Number.isFinite(totalBytes) || totalBytes <= 0) return null;
      return { totalBytes, freeBytes, usedBytes: Math.max(0, totalBytes - freeBytes) };
    } catch {
      return null;
    }
  }

  async put(key: string, data: BlobPutData, options?: BlobPutOptions): Promise<void> {
    const file = this.filePath(key);
    const bytes = await this.toBuffer(data);
    await mkdir(path.dirname(file), { recursive: true });
    // Refuse before writing when the volume cannot hold this file plus a
    // small reserve for the database — a half-written song and a raw
    // ENOSPC error help nobody. The message says exactly what happened.
    const usage = await this.storageUsage();
    const RESERVE_BYTES = 10 * 1024 * 1024;
    if (usage && usage.freeBytes < bytes.length + RESERVE_BYTES) {
      throw new Error(
        "The Majik Room storage is full, so this upload can't be saved right now. Nothing was uploaded. The founder needs to grow the storage volume, then try again.",
      );
    }
    try {
      await writeFile(file, bytes);
    } catch (err) {
      // Never leave a partial file behind eating the volume.
      await rm(file, { force: true }).catch(() => {});
      const code = (err as { code?: string })?.code;
      if (code === "ENOSPC" || code === "EDQUOT") {
        throw new Error(
          "The Majik Room storage is full, so this upload can't be saved right now. Nothing was uploaded. The founder needs to grow the storage volume, then try again.",
        );
      }
      throw err;
    }
    const contentType = options?.contentType ?? "application/octet-stream";
    await this.db.run(sql`
      INSERT INTO blob_meta (key, content_type, size_bytes, created_at_ms)
      VALUES (${key}, ${contentType}, ${bytes.length}, ${Date.now()})
      ON CONFLICT(key) DO UPDATE SET
        content_type = excluded.content_type,
        size_bytes = excluded.size_bytes
    `);
  }

  async getUrl(key: string, _options?: BlobUrlOptions): Promise<string> {
    // Same-origin path served by GET /blobs/<key> in server.ts.
    // Keys are path segments (tracks/<uuid>/audio); encodeURI keeps the
    // slashes and escapes anything else.
    return `/blobs/${encodeURI(key)}`;
  }

  async delete(key: string): Promise<void> {
    const file = this.filePath(key);
    await rm(file, { force: true });
    await this.db.run(sql`DELETE FROM blob_meta WHERE key = ${key}`);
  }

  async head(key: string): Promise<BlobMetadata | null> {
    const rows = await this.db.all<{ key: string; content_type: string; size_bytes: number; created_at_ms: number }>(
      sql`SELECT key, content_type, size_bytes, created_at_ms FROM blob_meta WHERE key = ${key}`,
    );
    const row = rows[0];
    if (!row) return null;
    let size = row.size_bytes;
    try {
      size = (await stat(this.filePath(key))).size;
    } catch {
      return null;
    }
    return {
      key: row.key,
      contentType: row.content_type,
      size,
      sizeBytes: size,
      etag: createHash("sha256").update(`${row.key}:${size}`).digest("hex").slice(0, 32),
      visibility: "private",
      createdAtMs: row.created_at_ms,
      updatedAtMs: row.created_at_ms,
      public: false,
    };
  }

  async list(prefix = ""): Promise<BlobMetadata[]> {
    const rows = await this.db.all<{ key: string; content_type: string; size_bytes: number; created_at_ms: number }>(
      sql`SELECT key, content_type, size_bytes, created_at_ms FROM blob_meta WHERE key LIKE ${prefix + "%"} ORDER BY key`,
    );
    const out: BlobMetadata[] = [];
    for (const row of rows) {
      const meta = await this.head(row.key);
      if (meta) out.push(meta);
    }
    return out;
  }

  /** Content type for a key, from the meta table (null when unknown). */
  async contentType(key: string): Promise<string | null> {
    const rows = await this.db.all<{ content_type: string }>(
      sql`SELECT content_type FROM blob_meta WHERE key = ${key}`,
    );
    return rows[0]?.content_type ?? null;
  }

  /** Absolute file path for a key (validated). Used by the /blobs route. */
  resolvePath(key: string): string {
    return this.filePath(key);
  }
}
