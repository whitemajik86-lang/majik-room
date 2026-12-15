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
// `/assets/<file>`. Absolute paths matter: index.html is also the SPA
// fallback for deep links (/artist/<slug>, /track/<id>), where a
// relative `./assets/…` would resolve under /artist/ and 404 into the
// fallback. Static root files (favicon, OG image, manifest, icons)
// live in client/public/ and are copied to the dist root verbatim.

import tailwind from "bun-plugin-tailwind";
import { cp, readdir, readFile, rm, writeFile } from "node:fs/promises";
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

// Root static files: /og-image.jpg, /favicon.ico, /manifest.webmanifest,
// /icon-192.png … — served by Express static from the dist root.
try {
  await cp(path.join(root, "public"), outdir, { recursive: true });
} catch {
  // No public directory — nothing to copy.
}

// Inject the root-static links Bun's HTML bundler cannot carry (it
// tries to bundle-resolve root-path hrefs). Absolute paths, so the
// SPA fallback at /artist/<slug> still loads icon + manifest.
{
  const indexPath = path.join(outdir, "index.html");
  let html = await readFile(indexPath, "utf8");
  if (!html.includes("/manifest.webmanifest")) {
    const links = [
      '<link rel="icon" href="/favicon.ico" sizes="16x16 32x32 48x48" />',
      '<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32.png" />',
      '<link rel="apple-touch-icon" href="/apple-touch-icon.png" />',
      '<link rel="manifest" href="/manifest.webmanifest" />',
    ].join("\n    ");
    html = html.replace("</head>", `    ${links}\n  </head>`);
    await writeFile(indexPath, html);
  }
}

// Re-prefix bare `./<file>` references to `/assets/<file>` when the file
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
    const prefixed = `/assets/${name}`;
    if (text.includes(bare) && !text.includes(prefixed)) {
      text = text.split(bare).join(prefixed);
      changed = true;
    }
  }
  if (text.includes("./assets/")) {
    text = text.split("./assets/").join("/assets/");
    changed = true;
  }
  if (changed) await writeFile(file, text);
}

console.log(`client build ok -> ${outdir}`);
