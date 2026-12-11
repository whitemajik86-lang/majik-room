// Tiny Drizzle-compatible migrator.
//
// Applies the SQL migrations in `app/drizzle/` (0001–0021) in journal order,
// recording each one in `__drizzle_migrations` exactly the way drizzle-kit
// does: the recorded hash is the sha256 of the migration file's bytes, so a
// database migrated by drizzle-kit and one migrated here agree, and already
// applied migrations are skipped. The seeded database (data/app.db) is
// already at 0018, so this is a no-op on first boot — it exists so future
// schema changes can ship as new migration files and apply automatically.
//
// Run at server boot, before the HTTP server starts listening.

import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import type { Client } from "@libsql/client";

interface JournalEntry {
  idx: number;
  tag: string;
  breakpoints: boolean;
}

export async function runMigrations(client: Client, drizzleDir: string): Promise<string[]> {
  const journal = JSON.parse(
    await readFile(path.join(drizzleDir, "meta", "_journal.json"), "utf8"),
  ) as { entries: JournalEntry[] };

  await client.execute(`
    CREATE TABLE IF NOT EXISTS "__drizzle_migrations" (
      id SERIAL PRIMARY KEY,
      hash text NOT NULL,
      created_at numeric
    )
  `);

  const applied = new Set<string>();
  const existing = await client.execute("SELECT hash FROM __drizzle_migrations");
  for (const row of existing.rows) {
    if (typeof row.hash === "string") applied.add(row.hash);
  }

  const appliedNow: string[] = [];
  const entries = [...journal.entries].sort((a, b) => a.idx - b.idx);
  for (const entry of entries) {
    const file = path.join(drizzleDir, `${entry.tag}.sql`);
    const content = await readFile(file, "utf8");
    const hash = createHash("sha256").update(content).digest("hex");
    if (applied.has(hash)) continue;

    // Drizzle files separate statements with `--> statement-breakpoint`.
    const statements = content
      .split("--> statement-breakpoint")
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    for (const statement of statements) {
      await client.execute(statement);
    }
    await client.execute({
      sql: "INSERT INTO __drizzle_migrations (hash, created_at) VALUES (?, ?)",
      args: [hash, Date.now()],
    });
    appliedNow.push(entry.tag);
  }
  return appliedNow;
}
