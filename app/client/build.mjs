// Client bundle — standalone replacement for the SDK's `buildClient`.
//
// Plain Bun.build: entry `index.html` -> `dist/`, minified, production
// React, hashed assets under `dist/assets/`, Tailwind v4 via
// bun-plugin-tailwind. Run with `bun run build:client` (from the app
// directory) or `bun run build` (from the deploy root's app package).
//
// The post-pass below mirrors what the SDK's build did: Bun sometimes
// emits an asset reference as a bare `./<file>` even though the file
// landed in `dist/assets/`; those references are re-prefixed to
// `./assets/<file>` so the page loads the same served from any path.

import tailwind from "bun-plugin-tailwind";
import { readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";

const root = import.meta.dir;
const outdir = path.join(root, "dist");

// Clean first: Bun.build never removes stale output, so old hashed bundles
// pile up in dist/assets and index.html can end up pointing at a bundle
// from an earlier build. A clean output dir keeps dist == this build.
await rm(outdir, { recursive: true, force: true });

const result = await Bun.build({
  entrypoints: [path.join(root, "index.html")],
  outdir,
  target: "browser",
  minify: true,
  splitting: true,
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  naming: {
    chunk: "assets/[name]-[hash].[ext]",
    asset: "assets/[name]-[hash].[ext]",
  },
  plugins: [tailwind],
});

if (!result.success) {
  for (const log of result.logs) console.error(log);
  throw new Error("client build failed");
}

// Re-prefix bare `./<file>` references to `./assets/<file>` when the file
// actually lives in dist/assets/ (and not at the dist root).
//
// Bun emits imported images as bare `./<name>` strings inside the JS
// bundle — the browser then resolves them against the page URL, so they
// 404 at the dist root and the SPA fallback answers with index.html,
// which the browser reports as a failed image decode. The post-pass must
// cover the JS bundles, not just index.html and CSS, because that is
// where the image URLs live.
const assetNames = new Set();
try {
  for (const name of await readdir(path.join(outdir, "assets"))) {
    assetNames.add(name);
  }
} catch {
  // No assets directory — nothing to re-prefix.
}
const textFiles = [path.join(outdir, "index.html")];
try {
  for (const name of await readdir(path.join(outdir, "assets"))) {
    if (name.endsWith(".css") || name.endsWith(".js")) textFiles.push(path.join(outdir, "assets", name));
  }
} catch {
  // ignore
}
for (const file of textFiles) {
  let text;
  try {
    text = await readFile(file, "utf8");
  } catch {
    continue;
  }
  let changed = false;
  for (const name of assetNames) {
    // JS/CSS chunks are imported relative to the importing chunk (already
    // inside assets/), so re-prefixing them would break lazy imports
    // (e.g. the language dictionaries). Only media assets need this.
    if (name.endsWith(".js") || name.endsWith(".css")) continue;
    const bare = `./${name}`;
    const prefixed = `./assets/${name}`;
    if (text.includes(bare) && !text.includes(prefixed)) {
      text = text.split(bare).join(prefixed);
      changed = true;
    }
  }
  if (changed) await writeFile(file, text);
}

console.log(`client build ok -> ${outdir}`);
