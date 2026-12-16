// Standalone replacement for the Muse space SDK server contract
// (`@hatch/space-sdk`, Muse-internal, not available outside Muse).
//
// `server/src/actions.ts` was written against that SDK. This module provides
// the exact surface it uses — nothing more:
//   - `defineAction` / `ActionsModule` / `Ctx`
//   - `z` (plain zod, re-exported)
//   - `ctx.db` — a Drizzle accessor over the local SQLite database
//     (drizzle-orm/libsql, the same driver the Muse runtime used)
//   - `ctx.blobs` — file-backed blob storage (see ./blobs.ts)
//   - `ctx.invalidateQueries()` — a no-op here: in Muse the daemon pushed
//     invalidations to open clients; standalone, the React client invalidates
//     its own queries after every mutation (see App.tsx `invalidate()`).
//
// The business logic in actions.ts is untouched — only its import line
// changed from "@hatch/space-sdk" to "./sdk".

import { z } from "zod";
import type { LibSQLDatabase } from "drizzle-orm/libsql";

export { z };

export interface BlobPutOptions {
  readonly contentType?: string;
  readonly public?: boolean;
}

export interface BlobUrlOptions {
  readonly expiresInSeconds?: number;
  readonly public?: boolean;
}

export interface BlobMetadata {
  readonly key: string;
  readonly contentType: string;
  readonly size: number;
  readonly sizeBytes: number;
  readonly etag: string;
  readonly visibility: "private" | "public";
  readonly createdAtMs: number;
  readonly updatedAtMs: number;
  readonly public: boolean;
}

export interface BlobStorageUsage {
  readonly totalBytes: number;
  readonly freeBytes: number;
  readonly usedBytes: number;
}

export interface BlobClient {
  put(key: string, data: BlobPutData, options?: BlobPutOptions): Promise<void>;
  /** Filesystem capacity for the volume holding the blobs, when known. */
  storageUsage?(): Promise<BlobStorageUsage | null>;
  getUrl(key: string, options?: BlobUrlOptions): Promise<string>;
  delete(key: string): Promise<void>;
  head(key: string): Promise<BlobMetadata | null>;
  list(prefix?: string): Promise<BlobMetadata[]>;
}

export type BlobPutData = string | ArrayBuffer | ArrayBufferView | Blob;

/**
 * Portable typed drizzle-orm DB surface — the same conservative subset the
 * Muse SDK exposed (select/insert/update/delete/run/all/get/batch).
 */
export type SpaceDb<TSchema extends Record<string, unknown> = Record<string, never>> = Pick<
  LibSQLDatabase<TSchema>,
  "select" | "insert" | "update" | "delete" | "run" | "all" | "get" | "batch"
>;

/** Per-invocation typed DB accessor, called as `ctx.db<typeof schema>()`. */
export type SpaceDbAccessor = <TSchema extends Record<string, unknown> = Record<string, never>>() => SpaceDb<TSchema>;

/** Per-invocation context passed to every action handler. */
export interface AuthUser {
  readonly id: number;
  readonly email: string;
  readonly displayName: string;
  /** The artist profile this account owns, or null if it has none yet. */
  readonly artistId: number | null;
}

export interface Ctx {
  readonly slug: string;
  readonly invocationId: string;
  readonly db: SpaceDbAccessor;
  readonly blobs: BlobClient;
  /** No-op standalone (see header comment). Kept so action code is untouched. */
  invalidateQueries(): void;
  /** The logged-in artist/host account for this request, or null when browsing logged out. */
  readonly user: AuthUser | null;
}

export interface ActionDefinition<
  Req extends z.ZodType = z.ZodType,
  Res extends z.ZodType = z.ZodType,
> {
  readonly request: Req;
  readonly response: Res;
  readonly description?: string;
  readonly handler: (ctx: Ctx, args: z.infer<Req>) => Promise<z.infer<Res>>;
}

export type ActionsModule = Record<
  string,
  Omit<ActionDefinition, "handler"> & {
    handler: (ctx: Ctx, args: any) => Promise<any>;
  }
>;

/**
 * Define a single action. The schemas drive runtime validation in
 * server.ts (request parsed before the handler runs, response validated
 * before it is sent) and static typing on the client via the generated
 * field map (see client/src/sdk/fields.generated.ts).
 */
export function defineAction<Req extends z.ZodType, Res extends z.ZodType>(spec: {
  request: Req;
  response: Res;
  description?: string;
  handler: (ctx: Ctx, args: z.infer<Req>) => Promise<z.infer<Res>>;
}): ActionDefinition<Req, Res> {
  return spec;
}
