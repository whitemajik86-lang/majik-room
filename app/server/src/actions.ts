import { defineAction, z, type ActionsModule, type AuthUser, type Ctx } from "./sdk";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { and, asc, desc, eq, gt, gte, inArray, isNull, lt, lte, ne, or, sql } from "drizzle-orm";
import * as schema from "./schema";
import { claimArtistProfile } from "./auth";
import { detectLang, hasLetters, translateText } from "./translate";
import {
  cancelStripeSubscription,
  createAccountLink,
  createCheckoutSession,
  createConnectAccount,
  createTransfer,
  getConnectAccount,
  paymentsEnabled,
  stripePublishableKey,
} from "./stripe";

const fileInput = z.object({
  dataBase64: z.string().min(1).max(40_000_000),
  mimeType: z.string().min(1).max(100),
});

// Reel uploads carry a whole phone video: 100 MB of bytes is
// ~134 MB of base64, so the video input gets its own, bigger cap.
const videoFileInput = z.object({
  dataBase64: z.string().min(1).max(140_000_000),
  mimeType: z.string().min(1).max(100),
});

const HOST_PRICE_CENTS = 299;
// Reel Shelf (White, 2026-12-20): a separate $5/month benefit
// (price cut from $10 by White, 2026-12-23), independent of the
// Host plan. Zero free reels — an active shelf opens REEL_SLOTS
// slots of REEL_MAX_DURATION_SEC-second clips.
const SHELF_PRICE_CENTS = 500;
const REEL_SLOTS = 5;
// Front-Page Highlight (White, 2026-12-20): $3 one-time rents the
// front page for 24 hours (price cut from $7 by White, 2026-12-23)
// to crown one of your own reels — paid to the house, no split.
// Rentals run as a line: one at a time in the order paid, each a
// full 24 hours, chained at read time.
const HIGHLIGHT_PRICE_CENTS = 300;
const HIGHLIGHT_DURATION_MS = 24 * 60 * 60 * 1000;
// Premium (White, 2026-12-20): two more subscriptions, each its own
// door — Artist Premium (profile extras) and Host Premium (station
// extras). Either premium puts a verified badge by the member's
// name; every paid cycle drops PREMIUM_MONTHLY_BOOSTS free boosts
// + 1 front-page reel spot credit, and the spot runs its own
// 24-hour front-page line.
// Price overhaul (White, 2026-12-30): premiums are the ONLY plans
// left — Artist Premium $10.00/month, Host Premium $20.00/month,
// MONTHLY ONLY (the yearly prices are gone), and hosting itself
// runs through Host Premium. The old $2.99 Basic→Host Premium
// upgrade credit is retired with the Basic plan: an upgrade pays
// the full premium price, and a live paid Basic row is still
// REPLACED by Host Premium — never two subscriptions, no host gap.
const ARTIST_PREMIUM_PRICE_CENTS = 1000;
const HOST_PREMIUM_PRICE_CENTS = 2000;
const PREMIUM_MONTHLY_BOOSTS = 5;
const PREMIUM_SPOT_DURATION_MS = 24 * 60 * 60 * 1000;
// Pimp My Room asset caps: decals per surface ride the image cap;
// the intro sting is a short audio drop, capped well under a song.
const PIMP_MAX_DECALS = 6;
const MAX_STING_BYTES = 10_000_000;
type PremiumKind = "artist_premium" | "host_premium";
function premiumPlanFor(kind: PremiumKind): { name: string; priceCents: number } {
  return kind === "artist_premium"
    ? { name: "Artist Premium", priceCents: ARTIST_PREMIUM_PRICE_CENTS }
    : { name: "Host Premium", priceCents: HOST_PREMIUM_PRICE_CENTS };
}
const REEL_MAX_DURATION_SEC = 10;
// Phone containers routinely timestamp a "10 second" recording a
// hair over the nominal length (10.0–10.3s), so the reject line sits
// half a second past the cap instead of failing honest 10s clips.
const REEL_DURATION_REJECT_SEC = 10.5;
// Pre-transcode upload cap for a phone video, plain decimal MB like
// the audio cap below. The transcoded web copy lands far smaller.
const MAX_VIDEO_BYTES = 100_000_000;
// Host blessing (White, 2026-12-16): 5 free boosts on host signup.
const HOST_FREE_BOOSTS = 5;
const FREE_MONTH_DAYS = 30;
const TIP_PLATFORM_PERCENT = 0;
const BOOST_PLATFORM_PERCENT = 0;
const SHOP_PLATFORM_PERCENT = 0;
const SHOP_MIN_CENTS = 50; // $0.50
const SHOP_MAX_CENTS = 50000; // $500
// Digital downloads (White, 2026-12-21): one file per listing — a
// ZIP, PDF or TXT the buyer downloads after paying. 25 MB covers a
// fat prompt pack or sample bundle without eating the volume.
const MAX_DOWNLOAD_BYTES = 25_000_000;
// Custom merch photos (White, 2026-12-22): a customer sends ONE
// photo for custom merch — the build-for-you custom service is the
// founder's alone on the platform, except artists he blesses with
// a "custom" founder grant. Same 25 MB ceiling as a digital
// download — a phone photo fits easily, the volume stays sane.
// Only the four web image types the spec names.
const MAX_CUSTOM_PHOTO_BYTES = 25_000_000;
const CUSTOM_PHOTO_MIMES = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);
// Battle of the Songs: first side to reach this many votes wins the matchup.
// (White, 2026-12-20: the race drops from 50 to 10 — every vote visibly
// moves the needle and crowns change hands in days, not months.)
const BATTLE_VOTE_GOAL = 10;
// Winner spoils (White, 2026-12-20): for this long after a crown, the
// winning song gets Auto DJ priority and the front-page latest-crown
// line. The Crown Board keeps the full record server-side; the payload
// shows the latest CROWN_BOARD_LIMIT crowns and at most
// CALLED_IT_DISPLAY_LIMIT "Called it" names per crown.
const CROWN_WINDOW_MS = 24 * 60 * 60 * 1000;
const CROWN_BOARD_LIMIT = 20;
const CALLED_IT_DISPLAY_LIMIT = 30;
// Live presence: a tuned-in listener heartbeats every ~10s; a listener counts
// as "listening now" while their last heartbeat is inside this window.
// The window is ~30s so a listener who leaves without checking out
// (tab closed, app killed) clears from the count within about half a
// minute, while a present listener's 10s heartbeat lands three beats
// inside the window — one slow beat never flickers them out.
const LIVE_LISTENER_WINDOW_MS = 30_000;
// Host watchdog: a submission or boost still unplayed this long after
// it reached a host lands on the founder's watchdog list in the Live
// tab. One place to change the threshold.
const HOST_WATCHDOG_OVERDUE_MS = 24 * 60 * 60 * 1000;
// Direct messages: one message caps at this many characters, a thread
// view returns at most this many of the latest messages, and one artist
// can send at most this many messages inside the rate window.
const DM_MAX_BODY_CHARS = 1000;
const DM_THREAD_LIMIT = 200;
const DM_RATE_LIMIT = 30;
const DM_RATE_WINDOW_MS = 60_000;
// The Community Room: one open chatroom for the whole platform. History
// loads in pages of this many; posting is paced so one artist can't
// flood the room; presence counts browsers polling inside the window.
const COMMUNITY_PAGE_SIZE = 100;
const COMMUNITY_MAX_BODY_CHARS = 500;
const COMMUNITY_MIN_GAP_MS = 2_000;
const COMMUNITY_RATE_LIMIT = 20;
const COMMUNITY_RATE_WINDOW_MS = 60_000;
const COMMUNITY_PRESENCE_WINDOW_MS = 30_000;
const COMMUNITY_DEFAULT_PIN = "Welcome home — AI music has a home with us. — White Majik, founder";

// The 22 battle/shop categories — the same list the client offers.
// Uploads and track edits must land in one of these, never free text,
// so a typo can't invent a 23rd battle category.
const GENRES = ["Hip-Hop / Rap", "R&B", "Rock", "Pop", "Country", "Electronic", "Gospel", "Holiday", "Kids & Family", "Metal", "Jazz", "Blues", "Latin", "Reggae", "Dance", "Soul / Funk", "Punk", "Folk", "Instrumental", "Spoken Word / Poetry", "Comedy", "Other"] as const;
// Plain decimal MB, same math the upload form shows the artist —
// "60 MB" means 60,000,000 bytes on both sides, no surprise gap.
const MAX_AUDIO_BYTES = 60_000_000;
const MAX_IMAGE_BYTES = 8_000_000;
// Auto DJ anti-grief: a listener-driven advance only lands once the
// current track has had a real chance to play (the server stores no
// duration, so this age floor stands in for it). The host's own room
// advances immediately, and the client retries, so a genuinely short
// or broken track still moves on once the floor passes.
const AUTO_DJ_MIN_TRACK_AGE_MS = 45_000;
// Live chat pacing: one identity can post this many messages per window
// (plus a small gap), mirroring the Community Room limits.
const LIVE_CHAT_RATE_LIMIT = 20;
const LIVE_CHAT_RATE_WINDOW_MS = 60_000;
const LIVE_CHAT_MIN_GAP_MS = 1_000;
const liveChatPostTimes = new Map<string, number[]>();

function requireGenre(genre: string): void {
  if (!(GENRES as readonly string[]).includes(genre)) {
    throw new Error("Pick one of the platform genres for this track.");
  }
}

function decodedSizeBytes(dataBase64: string): number {
  const clean = dataBase64.replace(/\s/g, "");
  const padding = clean.endsWith("==") ? 2 : clean.endsWith("=") ? 1 : 0;
  return Math.max(0, Math.floor((clean.length * 3) / 4) - padding);
}

// The client infers the type from the extension when a phone reports
// none (iOS MP3s), so the declared type alone can't be trusted — check
// the file's opening bytes are really a known audio/image container.
function hasKnownSignature(dataBase64: string, kind: "audio" | "image"): boolean {
  const head = Buffer.from(dataBase64.replace(/\s/g, "").slice(0, 48), "base64");
  const ascii = (from: number, to: number) => head.subarray(from, to).toString("latin1");
  if (kind === "audio") {
    if (ascii(0, 3) === "ID3" || ascii(0, 8) === "APETAGEX") return true; // MP3 with tags
    if (head.length >= 2 && head[0] === 0xff && ((head[1] ?? 0) & 0xe0) === 0xe0) return true; // MP3/AAC frame sync
    if (ascii(4, 8) === "ftyp") return true; // M4A/MP4 audio
    if ((ascii(0, 4) === "RIFF" || ascii(0, 4) === "RIFX" || ascii(0, 4) === "RF64") && ascii(8, 12) === "WAVE") return true;
    if (ascii(0, 4) === "OggS" || ascii(0, 4) === "fLaC" || ascii(0, 4) === "caff") return true;
    if (ascii(0, 4) === "FORM" && ascii(8, 12).startsWith("AIFF")) return true;
    if (ascii(0, 5) === "#!AMR") return true;
    return false;
  }
  if (head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return true; // JPEG
  if (ascii(1, 4) === "PNG" || ascii(0, 3) === "GIF" || ascii(0, 2) === "BM") return true;
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return true;
  if (ascii(4, 8) === "ftyp") return true; // HEIC/HEIF/AVIF
  const text = head.toString("utf8").trimStart().toLowerCase();
  if (text.startsWith("<") && text.includes("<svg")) return true;
  return false;
}

function requireUploadFile(file: { dataBase64: string; mimeType: string }, kind: "audio" | "image"): void {
  const mime = file.mimeType.trim().toLowerCase();
  if (kind === "audio" && (!mime.startsWith("audio/") || !hasKnownSignature(file.dataBase64, kind))) {
    throw new Error("That file isn't audio — upload a song file (MP3, WAV, M4A…).");
  }
  if (kind === "image" && (!mime.startsWith("image/") || !hasKnownSignature(file.dataBase64, kind))) {
    throw new Error("That file isn't a picture — upload an image file (JPG, PNG…).");
  }
  const cap = kind === "audio" ? MAX_AUDIO_BYTES : MAX_IMAGE_BYTES;
  const size = decodedSizeBytes(file.dataBase64);
  if (size > cap) {
    const mb = (size / 1_000_000).toFixed(1);
    throw new Error(
      kind === "audio"
        ? `This song file is ${mb} MB — the limit is 60 MB. Export a smaller copy and upload that.`
        : `This picture is ${mb} MB — the limit is 8 MB. Export a smaller JPG or PNG copy and upload that.`,
    );
  }
}

// Digital-download files: same distrust as audio/image — the declared
// type is a claim, the opening bytes are the truth. A ZIP starts with
// PK, a PDF with %PDF; a TXT has no signature, so it must decode as
// plain text with no NUL bytes in its head.
function requireDownloadFile(file: { dataBase64: string; mimeType: string }): void {
  const head = Buffer.from(file.dataBase64.replace(/\s/g, "").slice(0, 1024), "base64");
  const ascii = (from: number, to: number) => head.subarray(from, to).toString("latin1");
  const isZip = ascii(0, 2) === "PK" && head.length >= 4 && ((head[2] === 0x03 && head[3] === 0x04) || (head[2] === 0x05 && head[3] === 0x06));
  const isPdf = ascii(0, 4) === "%PDF";
  const isTxt = !head.includes(0) && /^[\x09\x0a\x0d\x20-\x7e\u00a0-\uffff]*$/.test(head.toString("utf8"));
  if (!isZip && !isPdf && !isTxt) {
    throw new Error("That file isn't a ZIP, PDF or text file — upload one of those for a digital download.");
  }
  const size = decodedSizeBytes(file.dataBase64);
  if (size > MAX_DOWNLOAD_BYTES) {
    const mb = (size / 1_000_000).toFixed(1);
    throw new Error(`This file is ${mb} MB — the limit for a download is 25 MB. Zip it up or trim it down and upload that.`);
  }
}

// Custom merch photos: the declared type must be one of the four
// named image types AND the opening bytes must be a real image
// (same signature check as every other image upload).
function requireCustomPhotoFile(file: { dataBase64: string; mimeType: string }): void {
  const mime = file.mimeType.trim().toLowerCase();
  if (!CUSTOM_PHOTO_MIMES.has(mime) || !hasKnownSignature(file.dataBase64, "image")) {
    throw new Error("That file isn't a photo — send a PNG, JPG, WebP or GIF.");
  }
  const size = decodedSizeBytes(file.dataBase64);
  if (size > MAX_CUSTOM_PHOTO_BYTES) {
    const mb = (size / 1_000_000).toFixed(1);
    throw new Error(`This photo is ${mb} MB — the limit is 25 MB. Send a smaller copy.`);
  }
}

// A store link is the artist's own storefront address, pasted whole:
// it must parse as an https URL with no credentials riding in it.
// Anything else is refused plainly instead of saved broken. (No host
// allow-list — the artist's store can live wherever their store is.)
function cleanStoreUrl(raw: string): string {
  const v = raw.trim();
  if (!v) return "";
  let url: URL;
  try {
    url = new URL(v);
  } catch {
    throw new Error("That doesn't look like a store link — paste the full link to your store, starting with https://");
  }
  if (url.protocol !== "https:" || url.username !== "" || url.password !== "") {
    throw new Error("That doesn't look like a store link — paste the full link to your store, starting with https://");
  }
  return url.toString();
}

// Reel video: the declared type can't be trusted either — check the
// container signature (MP4/MOV family or WebM/Matroska).
function hasVideoSignature(dataBase64: string): boolean {
  const head = Buffer.from(dataBase64.replace(/\s/g, "").slice(0, 48), "base64");
  const ascii = (from: number, to: number) => head.subarray(from, to).toString("latin1");
  if (ascii(4, 8) === "ftyp") return true; // MP4 / MOV / HEVC
  if (head.length >= 4 && head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3) return true; // WebM / Matroska
  return false;
}

function requireVideoFile(file: { dataBase64: string; mimeType: string }): void {
  const mime = file.mimeType.trim().toLowerCase();
  if (!mime.startsWith("video/") || !hasVideoSignature(file.dataBase64)) {
    throw new Error("That file isn't a video — upload a short clip (MP4 or MOV).");
  }
  const size = decodedSizeBytes(file.dataBase64);
  if (size > MAX_VIDEO_BYTES) {
    const mb = (size / 1_000_000).toFixed(1);
    throw new Error(`This video is ${mb} MB — the limit is 100 MB. Trim it or export a smaller copy and upload that.`);
  }
}

// Reel transcoding shells out to ffmpeg/ffprobe (installed in the
// server image — see the Dockerfile). Availability is probed once;
// without the tools, uploads refuse plainly instead of storing
// phone-sized originals on the volume.
const execFileAsync = promisify(execFile);
let ffmpegReady: Promise<boolean> | null = null;
function checkFfmpeg(): Promise<boolean> {
  ffmpegReady ??= (async () => {
    try {
      await execFileAsync("ffmpeg", ["-version"], { timeout: 10_000 });
      await execFileAsync("ffprobe", ["-version"], { timeout: 10_000 });
      return true;
    } catch {
      return false;
    }
  })();
  return ffmpegReady;
}

async function probeVideoDurationSec(filePath: string): Promise<number> {
  const { stdout } = await execFileAsync(
    "ffprobe",
    ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", filePath],
    { timeout: 30_000 },
  );
  const sec = Number(String(stdout).trim());
  if (!Number.isFinite(sec) || sec <= 0) {
    throw new Error("That video couldn't be read — try a different clip.");
  }
  return sec;
}

// Shrinks a phone original to a web MP4: H.264, longest side capped
// at 1280 (720p portrait / 720p landscape), yuv420p + faststart so
// browsers stream it inline. Aspect is preserved, never upscaled.
async function transcodeReelMp4(inPath: string, outPath: string): Promise<void> {
  await execFileAsync(
    "ffmpeg",
    [
      "-y",
      "-i", inPath,
      "-vf", "scale=w='min(1280,iw)':h='min(1280,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2",
      "-c:v", "libx264", "-preset", "veryfast", "-crf", "28", "-pix_fmt", "yuv420p",
      "-c:a", "aac", "-b:a", "96k",
      "-movflags", "+faststart",
      outPath,
    ],
    { timeout: 180_000, maxBuffer: 16 * 1024 * 1024 },
  );
}

// If anything after a blob write fails, the written files must not stay
// behind as orphans eating the storage volume.
async function putBlobsOrRollback(
  ctx: Ctx,
  files: { key: string; file: { dataBase64: string; mimeType: string } }[],
): Promise<void> {
  const written: string[] = [];
  try {
    for (const f of files) {
      await ctx.blobs.put(f.key, decodeBase64(f.file.dataBase64), { contentType: f.file.mimeType });
      written.push(f.key);
    }
  } catch (err) {
    for (const key of written) await ctx.blobs.delete(key).catch(() => {});
    throw err;
  }
}

async function deleteBlobsQuietly(ctx: Ctx, keys: (string | null | undefined)[]): Promise<void> {
  for (const key of keys) {
    if (key) await ctx.blobs.delete(key).catch(() => {});
  }
}

// Delete-my-profile confirmation attempts: a handful of wrong name
// confirmations inside the window locks further tries for a while, so a
// hijacked session can't brute-force the confirmation. In-memory is
// enough — a restart only resets the counter, never the guard itself.
const DELETE_PROFILE_MAX_ATTEMPTS = 5;
const DELETE_PROFILE_WINDOW_MS = 10 * 60_000;
const deleteProfileAttempts = new Map<number, number[]>();

const BOOST_TIERS = [
  { name: "Spark", amountCents: 500, blurb: "Featured on the host's station board" },
  { name: "Rising", amountCents: 1000, blurb: "Featured + pinned above regular tracks" },
  { name: "Featured", amountCents: 2000, blurb: "Top of the boosted board on the station" },
  { name: "Spotlight", amountCents: 3500, blurb: "Spotlight slot — first thing listeners see" },
  { name: "Headliner", amountCents: 5000, blurb: "Headliner — the biggest feature the station has" },
] as const;

const BOOST_MIN_CENTS = 500;
const BOOST_MAX_CENTS = 5000;
// Hosts can set their own boost prices within these bounds.
const HOST_BOOST_MIN_CENTS = 100; // $1
const HOST_BOOST_MAX_CENTS = 20000; // $200
const HOST_BOOST_MAX_TIERS = 8;

function tierNameForAmount(amountCents: number): string {
  let name: string = BOOST_TIERS[0].name;
  for (const tier of BOOST_TIERS) {
    if (amountCents >= tier.amountCents) name = tier.name;
  }
  return name;
}
function defaultBoostTiers(): { name: string; amountCents: number; blurb: string }[] {
  return BOOST_TIERS.map((t) => ({ name: t.name, amountCents: t.amountCents, blurb: t.blurb }));
}

function splitBoost(amountCents: number): { platformFeeCents: number; hostShareCents: number } {
  const platformFeeCents = Math.round(amountCents * (BOOST_PLATFORM_PERCENT / 100));
  return { platformFeeCents, hostShareCents: amountCents - platformFeeCents };
}

function boostSplitForRow(row: { amountCents: number; platformFeeCents: number; hostShareCents: number }): {
  platformFeeCents: number;
  hostShareCents: number;
} {
  if (row.platformFeeCents === 0 && row.hostShareCents === 0 && row.amountCents > 0) {
    return splitBoost(row.amountCents);
  }
  return { platformFeeCents: row.platformFeeCents, hostShareCents: row.hostShareCents };
}

function splitShop(amountCents: number): { platformFeeCents: number; artistShareCents: number } {
  const platformFeeCents = Math.round(amountCents * (SHOP_PLATFORM_PERCENT / 100));
  return { platformFeeCents, artistShareCents: amountCents - platformFeeCents };
}

function shopSplitForRow(row: { amountCents: number; platformFeeCents: number; artistShareCents: number }): {
  platformFeeCents: number;
  artistShareCents: number;
} {
  if (row.platformFeeCents === 0 && row.artistShareCents === 0 && row.amountCents > 0) {
    return splitShop(row.amountCents);
  }
  return { platformFeeCents: row.platformFeeCents, artistShareCents: row.artistShareCents };
}

function splitTip(amountCents: number): { platformFeeCents: number; artistShareCents: number } {
  const platformFeeCents = Math.round(amountCents * (TIP_PLATFORM_PERCENT / 100));
  return { platformFeeCents, artistShareCents: amountCents - platformFeeCents };
}

function tipSplitForRow(row: { amountCents: number; platformFeeCents: number; artistShareCents: number }): {
  platformFeeCents: number;
  artistShareCents: number;
} {
  // Rows written before the split columns existed have 0s — derive from gross.
  if (row.platformFeeCents === 0 && row.artistShareCents === 0 && row.amountCents > 0) {
    return splitTip(row.amountCents);
  }
  return { platformFeeCents: row.platformFeeCents, artistShareCents: row.artistShareCents };
}

// ---- Stripe Connect payouts ----
// "Owed" is the artist's share of money that REALLY moved: rows the
// Stripe webhook wrote with paymentStatus 'paid', not yet claimed by a
// payout (payout_id null). The split math is exactly the platform's own
// — tipSplitForRow for tips (recipient: tips.artistId), boostSplitForRow
// for boosts (recipient: boosts.hostArtistId, the host whose station was
// boosted), shopSplitForRow for shop orders (seller: the artist who owns
// the product). 'ledger' rows were never charged and 'free' boosts are
// $0, so neither can ever pay out.
const PAYOUT_MIN_CENTS = 100; // $1.00

async function loadOwedRows(db: Db, artistId: number) {
  const tipRows = await db
    .select()
    .from(schema.tips)
    .where(and(eq(schema.tips.artistId, artistId), eq(schema.tips.paymentStatus, "paid"), isNull(schema.tips.payoutId)));
  const boostRows = await db
    .select()
    .from(schema.boosts)
    .where(
      and(eq(schema.boosts.hostArtistId, artistId), eq(schema.boosts.paymentStatus, "paid"), isNull(schema.boosts.payoutId)),
    );
  const ownProducts = await db.select().from(schema.shopProducts).where(eq(schema.shopProducts.artistId, artistId));
  const ownProductIds = ownProducts.map((p) => p.id);
  const shopRows = ownProductIds.length
    ? await db
        .select()
        .from(schema.shopOrders)
        .where(
          and(
            inArray(schema.shopOrders.productId, ownProductIds),
            eq(schema.shopOrders.paymentStatus, "paid"),
            isNull(schema.shopOrders.payoutId),
          ),
        )
    : [];
  const owedCents =
    tipRows.reduce((sum, t) => sum + tipSplitForRow(t).artistShareCents, 0) +
    boostRows.reduce((sum, b) => sum + boostSplitForRow(b).hostShareCents, 0) +
    shopRows.reduce((sum, o) => sum + shopSplitForRow(o).artistShareCents, 0);
  return { tipRows, boostRows, shopRows, owedCents };
}

/** Total of this artist's completed cash-outs, ever. */
async function loadPaidOutCents(db: Db, artistId: number): Promise<number> {
  const rows = await db
    .select()
    .from(schema.payouts)
    .where(and(eq(schema.payouts.artistId, artistId), eq(schema.payouts.status, "completed")));
  return rows.reduce((sum, p) => sum + p.amountCents, 0);
}

/**
 * Whether Stripe says this artist can receive payouts right now. Live
 * from Stripe when an account exists (authoritative over the stored
 * flag, and the stored flag is refreshed to match); a Stripe hiccup
 * falls back to the stored flag instead of breaking the money page.
 */
async function refreshPayoutsEnabled(db: Db, artist: typeof schema.artists.$inferSelect): Promise<boolean> {
  if (!artist.stripeConnectAccountId) return false;
  try {
    const live = await getConnectAccount(artist.stripeConnectAccountId);
    const enabled = live.payoutsEnabled ? 1 : 0;
    if (enabled !== artist.stripePayoutsEnabled) {
      await db
        .update(schema.artists)
        .set({ stripePayoutsEnabled: enabled })
        .where(eq(schema.artists.id, artist.id));
    }
    return live.payoutsEnabled;
  } catch {
    return artist.stripePayoutsEnabled === 1;
  }
}

const REACTION_TYPES = ["fire", "love", "hype", "respect"] as const;
type ReactionType = (typeof REACTION_TYPES)[number];

const boostTierOut = z.object({
  name: z.string(),
  amountCents: z.number(),
  blurb: z.string(),
});

const artistPhotoOut = z.object({
  id: z.number(),
  url: z.string(),
  caption: z.string(),
});

// One comment on a reel or an uploaded photo (media viewer, White,
// 2026-12-21). Author basics ride along so the viewer can render the
// thread without a second fetch; the name style comes from the
// payload's artist rows on the client, like everywhere else.
const mediaCommentOut = z.object({
  id: z.number(),
  authorArtistId: z.number(),
  authorName: z.string(),
  authorAvatarUrl: z.string().nullable(),
  body: z.string(),
  createdAt: z.string(),
});

const MAX_ARTIST_PHOTOS = 12;

const reactionCountsOut = z.object({
  fire: z.number(),
  love: z.number(),
  hype: z.number(),
  respect: z.number(),
  total: z.number(),
});

const commentOut = z.object({
  id: z.number(),
  trackId: z.number(),
  trackTitle: z.string().nullable(),
  trackArtistName: z.string().nullable(),
  authorName: z.string(),
  body: z.string(),
  createdAt: z.string(),
});

const followOut = z.object({
  id: z.number(),
  artistId: z.number(),
  artistName: z.string(),
  followerName: z.string(),
  createdAt: z.string(),
});

// Badges & trophies — earned from real platform activity only, computed in
// loadPlatform from the platform's own rows (battles, plays, tips, boosts,
// follows, reactions, comments, shop sales, live tune-ins, listener actions).
// kind "crown" = currently holding a Battle of the Songs crown in a genre;
// kind "trophy" = a top-tier achievement (chart #1s, host earnings, play
// milestones, battle wins); kind "badge" = an activity milestone.
const badgeOut = z.object({
  key: z.string(),
  label: z.string(),
  detail: z.string(),
  kind: z.enum(["crown", "trophy", "badge"]),
  icon: z.string(),
});

const crownOut = z.object({
  genre: z.string(),
  trackId: z.number(),
  trackTitle: z.string(),
  streak: z.number(),
});

// The confirmed, live Pimp My Room profile setup for an artist —
// public (it IS their profile's look), served only while their
// Artist Premium is active and a setup is confirmed. Every asset is
// member-uploaded; the platform provides no furniture.
const pimpProfileOut = z.object({
  backgroundUrl: z.string().nullable(),
  bannerUrl: z.string().nullable(),
  decalUrls: z.array(z.string()),
  accentColor: z.string(),
  sectionOrder: z.array(z.string()),
  profileSongTrackId: z.number().nullable(),
  // The tip photo: shows at the top of the artist's Tips tab and in
  // the visitor tip dialog — the two places tips happen.
  tipPhotoUrl: z.string().nullable(),
  // The picture frame: a member-uploaded image wrapped around the
  // big profile photo. The name style: the lettering pick for how
  // the artist's name renders (null = plain).
  profileFrameUrl: z.string().nullable(),
  nameStyle: z.enum(["graffiti", "chrome", "fire"]).nullable(),
});

// The confirmed, live Pimp My Room station setup — public like the
// profile setup, served only while Host Premium is active.
const pimpStationOut = z.object({
  backgroundUrl: z.string().nullable(),
  bannerUrl: z.string().nullable(),
  alertGraphicUrl: z.string().nullable(),
  stingUrl: z.string().nullable(),
  // The stage frame: a member-uploaded image wrapped around the
  // Now Playing panel in the host's live room.
  stageFrameUrl: z.string().nullable(),
  chatNameColor: z.string(),
  chatTextColor: z.string(),
  welcomeLine: z.string(),
});

const artistOut = z.object({
  id: z.number(),
  name: z.string(),
  bio: z.string(),
  location: z.string(),
  tagline: z.string(),
  genre: z.string(),
  website: z.string(),
  avatarUrl: z.string().nullable(),
  bannerUrl: z.string().nullable(),
  photos: z.array(artistPhotoOut),
  isFounder: z.boolean(),
  isHost: z.boolean(),
  // The co-host this host has named (Host Premium), or null. Public:
  // the room credits who can run the host's shows, and the co-host's
  // own console finds its station through this.
  coHostArtistId: z.number().nullable(),
  // Premium (2026-12-20): isVerified rides while EITHER premium is
  // active; the two kind flags say which doors are open. pimpProfile
  // / pimpStation carry the confirmed Pimp My Room setup for that
  // surface — null unless the matching premium is active AND a setup
  // is confirmed (a lapse hides the look, never the record).
  isVerified: z.boolean(),
  isArtistPremium: z.boolean(),
  isHostPremium: z.boolean(),
  // Reel Shelf: the artist's shelf is live right now — a live paid
  // row, or the founder's free comp (2026-12-21). The profile's
  // shelf section reads this so the founder sees his shelf as on,
  // never a paywall, even though he holds no subscription row.
  hasActiveShelf: z.boolean(),
  pimpProfile: pimpProfileOut.nullable(),
  pimpStation: pimpStationOut.nullable(),
  badges: z.array(badgeOut),
  crowns: z.array(crownOut),
  // Last week's hottest song by this artist, badged all this week.
  hottestOfWeek: z.object({ trackId: z.number(), trackTitle: z.string() }).nullable(),
  // All-time weekly hottest wins — the history in the trophy case.
  hottestWins: z.number(),
  battleWins: z.number(),
  stationName: z.string(),
  twitchUrl: z.string(),
  tiktokUrl: z.string(),
  youtubeUrl: z.string(),
  spotifyUrl: z.string(),
  // Custom merch store door: the artist's own store link, served
  // ONLY while their store is active (door live + link saved) —
  // null for everyone else, so a lapsed door hands out no link.
  storeUrl: z.string().nullable(),
  // Pay link (White, 2026-12-30): the artist's own money link,
  // served UNGATED — every artist can save one and everyone can
  // see it, because tips/boosts/highlights/shop sales run through
  // it now. Null until the artist saves one.
  payUrl: z.string().nullable(),
  // Custom Requests access: true for the founder and for artists
  // holding a live "custom" founder grant — the profiles whose
  // Custom Requests section exists. Recipient-side only; receiving
  // a photo still needs the store active (storeUrl above).
  customRequests: z.boolean(),
  isLive: z.boolean(),
  liveTitle: z.string(),
  liveStartedAt: z.string().nullable(),
  // Host submission rules, set by the host on their own profile:
  // whether they take submissions while offline, and their caps
  // (null = no limit on that one).
  acceptOfflineSubmissions: z.boolean(),
  // Auto DJ queue fill (White, 2026-12-18): whether this host lets Auto
  // DJ refill their queue from the whole platform when it runs dry.
  autoDjFillQueue: z.boolean(),
  maxSubmissions: z.number().nullable(),
  maxSubmissionsPerListenerPerDay: z.number().nullable(),
  // Host submission price (White, 2026-12-31): what this host charges
  // to submit a song to their station, in cents, served UNGATED like
  // payUrl — submitters need to see the price before they submit.
  // 0 = submissions to this host are free.
  submissionPriceCents: z.number(),
  // My House (White, 2027-01-01): the host's membership house on
  // their profile, served UNGATED like payUrl — visitors need the
  // pitch, welcome, price and member count before they join. The
  // chat itself never rides this payload (see getHouse).
  houseOpen: z.boolean(),
  housePriceCents: z.number(),
  housePitch: z.string(),
  houseWelcome: z.string(),
  houseAccent: z.string().nullable(),
  houseMemberCount: z.number(),
  followerCount: z.number(),
  followers: z.array(z.string()),
  trackCount: z.number(),
  totalPlays: z.number(),
  tipsCents: z.number(),
  tipsGrossCents: z.number(),
  platformCutFromTipsCents: z.number(),
  boostEarningsCents: z.number(),
  boostsGrossCents: z.number(),
  platformCutFromBoostsCents: z.number(),
  boostCount: z.number(),
  boostTiers: z.array(boostTierOut),
  usesCustomBoostPricing: z.boolean(),
  shopProductCount: z.number(),
  shopSalesCount: z.number(),
  shopGrossCents: z.number(),
  shopEarningsCents: z.number(),
  platformCutFromShopCents: z.number(),
  createdAt: z.string(),
});

const hostSubscriptionOut = z.object({
  id: z.number(),
  artistId: z.number(),
  artistName: z.string(),
  subscriberName: z.string(),
  email: z.string(),
  stationName: z.string(),
  planName: z.string(),
  priceCents: z.number(),
  status: z.string(),
  createdAt: z.string(),
});

// One Reel Shelf subscription — same privacy as host subscriptions:
// an artist sees only their own row. reelCount counts ALL of the
// artist's reels (visible or shelf-lapsed), so the owner can see
// what comes back when they renew.
const reelSubscriptionOut = z.object({
  id: z.number(),
  artistId: z.number(),
  artistName: z.string(),
  subscriberName: z.string(),
  email: z.string(),
  planName: z.string(),
  priceCents: z.number(),
  status: z.string(),
  reelCount: z.number(),
  createdAt: z.string(),
});

// One reel. Only reels whose owner's shelf is active are ever sent —
// a lapsed shelf's reels don't reach any client at all.
const reelOut = z.object({
  id: z.number(),
  artistId: z.number(),
  videoUrl: z.string(),
  durationSec: z.number(),
  createdAt: z.string(),
});

// The Front-Page Highlight on the front page right now — public
// fields only (it IS the front page). Null when no rental is live.
const frontHighlightOut = z.object({
  id: z.number(),
  artistId: z.number(),
  artistName: z.string(),
  avatarUrl: z.string().nullable(),
  reelId: z.number(),
  videoUrl: z.string(),
  durationSec: z.number(),
  endsAt: z.string(),
});

// One of the viewer's own Front-Page Highlight rentals — only ever
// sent to the artist who bought them. position is their place in
// line: 1 = on the front page now, 2 = next, and so on; 0 once the
// turn is over (done or skipped). startsAt/endsAt are the settled
// 24-hour window; null only on a rental not yet settled into the line.
const myHighlightOut = z.object({
  id: z.number(),
  reelId: z.number(),
  status: z.enum(["queued", "active", "done", "skipped"]),
  position: z.number(),
  startsAt: z.string().nullable(),
  endsAt: z.string().nullable(),
  createdAt: z.string(),
});

// One Premium subscription — same privacy as the other subscription
// tables: an artist sees only their own rows. kind says which door.
const premiumSubscriptionOut = z.object({
  id: z.number(),
  artistId: z.number(),
  kind: z.string(),
  subscriberName: z.string(),
  email: z.string(),
  planName: z.string(),
  priceCents: z.number(),
  status: z.string(),
  createdAt: z.string(),
});

// The premium reel spot on the front page right now — public fields
// only. Null when no claimed spot is live.
const frontPremiumSpotOut = z.object({
  id: z.number(),
  artistId: z.number(),
  artistName: z.string(),
  avatarUrl: z.string().nullable(),
  videoUrl: z.string(),
  durationSec: z.number(),
  endsAt: z.string(),
  // Which reel the spot carries (exactly one of the two) — the media
  // viewer keys the spot's comment thread to the reel itself, so the
  // front page and the profile shelf share one thread per reel.
  reelId: z.number().nullable(),
  spotReelId: z.number().nullable(),
});

// One of the viewer's own premium reel spots — only ever sent to the
// member who claimed it. Mirrors myHighlightOut.
const myPremiumSpotOut = z.object({
  id: z.number(),
  kind: z.string(),
  status: z.enum(["queued", "active", "done", "skipped"]),
  position: z.number(),
  startsAt: z.string().nullable(),
  endsAt: z.string().nullable(),
  createdAt: z.string(),
});

// One reel the member uploaded just for a premium spot (their own
// rows only — the spot carries the reel itself, no shelf needed).
const premiumSpotReelOut = z.object({
  id: z.number(),
  artistId: z.number(),
  videoUrl: z.string(),
  durationSec: z.number(),
  createdAt: z.string(),
});

// The viewer's own Pimp My Room workshop state — draft asset URLs,
// the confirmed snapshots, and whether the draft has unconfirmed
// edits. liveHasContent says whether the CONFIRMED live setup holds
// at least one set piece (an uploaded asset or a setting): the tab
// label reads "Pimped Out" only for a confirmed, clean surface whose
// live setup actually has something in it — a confirmed-but-empty
// room is still "Pimp My Room". Owner-only: never sent to anyone but
// the profile's owner.
const myPimpRoomOut = z.object({
  profile: z.object({
    backgroundUrl: z.string().nullable(),
    bannerUrl: z.string().nullable(),
    decalUrls: z.array(z.string()),
    accentColor: z.string(),
    sectionOrder: z.array(z.string()),
    profileSongTrackId: z.number().nullable(),
    tipPhotoUrl: z.string().nullable(),
    profileFrameUrl: z.string().nullable(),
    nameStyle: z.enum(["graffiti", "chrome", "fire"]).nullable(),
    confirmed: z.boolean(),
    dirty: z.boolean(),
    liveHasContent: z.boolean(),
  }),
  station: z.object({
    backgroundUrl: z.string().nullable(),
    bannerUrl: z.string().nullable(),
    alertGraphicUrl: z.string().nullable(),
    stingUrl: z.string().nullable(),
    stageFrameUrl: z.string().nullable(),
    chatNameColor: z.string(),
    chatTextColor: z.string(),
    welcomeLine: z.string(),
    confirmed: z.boolean(),
    dirty: z.boolean(),
    liveHasContent: z.boolean(),
  }),
});

// One free month of hosting, granted by the founder. The founder sees
// every grant; an artist sees only their own; nobody else sees any.
const freeHostMonthOut = z.object({
  id: z.number(),
  artistId: z.number(),
  artistName: z.string(),
  startsAt: z.string(),
  endsAt: z.string(),
  status: z.string(),
  createdAt: z.string(),
});

// One founder gift: a free month of hosting or of a premium,
// granted by the founder's hand. Same privacy as free host months —
// the founder sees every gift, an artist sees only their own, and
// nobody else sees any. `live` is the gift's state right now: not
// taken back, and the month hasn't run out.
const founderGrantOut = z.object({
  id: z.number(),
  artistId: z.number(),
  artistName: z.string(),
  kind: z.string(),
  startsAt: z.string(),
  endsAt: z.string(),
  revokedAt: z.string().nullable(),
  live: z.boolean(),
  createdAt: z.string(),
});

// One stored notification from the recipient's own inbox. The words
// were rendered when the thing happened (a gift's gratitude note
// carries its until-date), so the read path is a plain list; readAt
// is null while the bell badge still counts it.
const notificationOut = z.object({
  id: z.number(),
  kind: z.string(),
  body: z.string(),
  createdAt: z.string(),
  readAt: z.string().nullable(),
});

// One founder invitation to become a host. The founder sees every
// invite; an artist sees only their own; nobody else sees any.
const hostInviteOut = z.object({
  id: z.number(),
  artistId: z.number(),
  artistName: z.string(),
  status: z.string(),
  createdAt: z.string(),
});

// One skipped song on the founder's host watchdog: a submission or a
// boost that reached a host and is still unplayed past the watchdog
// threshold (HOST_WATCHDOG_OVERDUE_MS). Founder-only — every other
// viewer gets an empty list. `paid` is set only on a boost that was
// actually charged (paymentStatus 'paid' with a real amount).
const hostWatchdogOut = z.object({
  id: z.string(),
  hostArtistId: z.number(),
  hostName: z.string(),
  trackId: z.number(),
  trackTitle: z.string(),
  senderName: z.string(),
  kind: z.enum(["submission", "boost"]),
  paid: z.boolean(),
  waitingSince: z.string(),
});

// One row on the founder's Battle Watchdog list (White, 2026-12-28):
// a caught repeat-vote attempt, a vote that arrived with no human box
// ticked, or a burst of votes landing faster than a room votes. Founder-
// only — every other viewer gets an empty list. A row is a heads-up,
// never a punishment: the founder decides what it means.
const battleWatchdogOut = z.object({
  id: z.string(),
  kind: z.enum(["repeat_vote", "no_human_box", "burst"]),
  genre: z.string(),
  round: z.number(),
  detail: z.string(),
  at: z.string(),
});

// Listener profiles (White, 2027-01-01): one signed-up
// listener's public profile — a name, a photo and a bio, nothing
// more. Every registered listener rides the platform payload so
// a listener's name wherever it appears (a house member list, a
// house chat line, a blog comment) can open this profile.
const listenerAccountOut = z.object({
  id: z.number(),
  name: z.string(),
  avatarUrl: z.string().nullable(),
  bio: z.string(),
});

// My House (White, 2027-01-01): the house detail getHouse returns.
// The public half (pitch, welcome, price, member count, the door
// fee door) is for everyone; members, messages and the watchdog
// only fill in for viewers allowed inside — the host, a member, or
// the founder. canChat says whether THIS viewer may read/post in
// the house chatroom; isMember whether they belong to the house.
const houseMemberOut = z.object({
  id: z.number(),
  memberArtistId: z.number().nullable(),
  memberName: z.string(),
  createdAt: z.string(),
});

const houseMessageOut = z.object({
  id: z.number(),
  authorArtistId: z.number().nullable(),
  authorName: z.string(),
  body: z.string(),
  createdAt: z.string(),
});

// One row on the founder's House Watchdog list: a house-chat
// message a participant flagged for disrespect. Founder-only —
// every other viewer gets an empty list. A flag is a heads-up,
// never a punishment.
const houseReportOut = z.object({
  id: z.number(),
  houseArtistId: z.number(),
  houseName: z.string(),
  messageId: z.number(),
  messageBody: z.string(),
  messageAuthorName: z.string(),
  reporterName: z.string(),
  createdAt: z.string(),
});

// House Blog (White, 2027-01-01): one comment on a blog post,
// and one post carrying its comments, its love/dislike counts and
// THIS viewer's own reaction. Posts only ever fill in for viewers
// allowed inside the house (host, member, founder) — a stranger's
// getHouse returns an empty posts list, always.
const housePostCommentOut = z.object({
  id: z.number(),
  authorArtistId: z.number().nullable(),
  authorName: z.string(),
  body: z.string(),
  createdAt: z.string(),
});

const housePostOut = z.object({
  id: z.number(),
  body: z.string(),
  createdAt: z.string(),
  comments: z.array(housePostCommentOut),
  loveCount: z.number(),
  dislikeCount: z.number(),
  myReaction: z.enum(["love", "dislike"]).nullable(),
});

const houseOut = z.object({
  houseArtistId: z.number(),
  houseName: z.string(),
  open: z.boolean(),
  // The one-time door fee (cents) a host pays through the
  // founder's link to open the house — HOUSE_DOOR_FEE_CENTS.
  doorFeeCents: z.number(),
  priceCents: z.number(),
  pitch: z.string(),
  welcome: z.string(),
  accent: z.string().nullable(),
  // House Blog dressing — public like the pitch and the welcome:
  // everyone who can see the door sees how the blog is dressed.
  // The posts themselves stay members-only (see housePostOut).
  blogAccent: z.string().nullable(),
  blogTitle: z.string(),
  posts: z.array(housePostOut),
  hostPayUrl: z.string().nullable(),
  // The founder's pay link — the $3 door fee runs through it. Only
  // the house's own host needs it (the unlock door); everyone else
  // gets null.
  founderPayUrl: z.string().nullable(),
  memberCount: z.number(),
  isMember: z.boolean(),
  canChat: z.boolean(),
  members: z.array(houseMemberOut),
  messages: z.array(houseMessageOut),
  reports: z.array(houseReportOut),
});

// Artist Spotlight: the founder's weekly front-page feature. Public
// fields only — the same discipline as the Artists directory, no money
// or private data. Guests receive it only once startsAt has passed;
// the founder additionally receives the scheduled pick so he can verify
// it's set before it goes live.
const spotlightOut = z.object({
  id: z.number(),
  artistId: z.number(),
  artistName: z.string(),
  avatarUrl: z.string().nullable(),
  isHost: z.boolean(),
  genre: z.string(),
  trackId: z.number(),
  trackTitle: z.string(),
  coverUrl: z.string().nullable(),
  audioUrl: z.string().nullable(),
  startsAt: z.string(),
});

const trackOut = z.object({
  id: z.number(),
  artistId: z.number(),
  artistName: z.string(),
  title: z.string(),
  genre: z.string(),
  description: z.string(),
  explicit: z.boolean(),
  plays: z.number(),
  likes: z.number(),
  // True when the track is profile-only: it lives on the artist's own
  // profile and does not show in public lists across the room.
  profileOnly: z.boolean(),
  // True when the artist turned battles on for this song: only then may
  // it step up as champion or challenger in Battle of the Songs. New
  // uploads default to false — battles are the artist's choice only.
  battleOptIn: z.boolean(),
  durationSec: z.number().nullable(),
  audioUrl: z.string().nullable(),
  coverUrl: z.string().nullable(),
  boostCount: z.number(),
  boostTotalCents: z.number(),
  commentCount: z.number(),
  reactions: reactionCountsOut,
  // Fire / Cold ratings this week (Mon-Sun, America/Chicago) and the
  // caller's own rating, so every surface shows the same counts and
  // the same selected state. One rating per listener per song a week.
  weeklyFire: z.number(),
  weeklyCold: z.number(),
  myWeeklyRating: z.enum(["fire", "cold"]).nullable(),
  // True while this song holds last week's HOTTEST OF THE WEEK badge.
  isHottestOfWeek: z.boolean(),
  createdAt: z.string(),
});

const boostOut = z.object({
  id: z.number(),
  trackId: z.number(),
  trackTitle: z.string().nullable(),
  trackArtistName: z.string().nullable(),
  hostArtistId: z.number(),
  hostName: z.string(),
  stationName: z.string(),
  boosterName: z.string(),
  amountCents: z.number(),
  platformFeeCents: z.number(),
  hostShareCents: z.number(),
  tierName: z.string(),
  message: z.string(),
  // 'free' marks a host's free signup boost in the ledger.
  paymentStatus: z.string(),
  createdAt: z.string(),
});

const tipOut = z.object({
  id: z.number(),
  artistId: z.number(),
  artistName: z.string(),
  trackId: z.number().nullable(),
  trackTitle: z.string().nullable(),
  tipperName: z.string(),
  amountCents: z.number(),
  platformFeeCents: z.number(),
  artistShareCents: z.number(),
  message: z.string(),
  createdAt: z.string(),
});

const shopProductOut = z.object({
  id: z.number(),
  artistId: z.number(),
  artistName: z.string(),
  trackId: z.number().nullable(),
  trackTitle: z.string().nullable(),
  kind: z.string(),
  title: z.string(),
  description: z.string(),
  priceCents: z.number(),
  imageUrl: z.string().nullable(),
  coverUrl: z.string().nullable(),
  audioUrl: z.string().nullable(),
  // Digital downloads: hasFile says a file is attached (its URL/key
  // never ride here); ownedByViewer says THIS caller already paid for
  // it, so their tile trades the Buy button for a Download button.
  hasFile: z.boolean(),
  ownedByViewer: z.boolean(),
  active: z.boolean(),
  salesCount: z.number(),
  salesGrossCents: z.number(),
  createdAt: z.string(),
});

const shopOrderOut = z.object({
  id: z.number(),
  productId: z.number(),
  productTitle: z.string().nullable(),
  productKind: z.string().nullable(),
  artistId: z.number().nullable(),
  artistName: z.string().nullable(),
  buyerName: z.string(),
  quantity: z.number(),
  amountCents: z.number(),
  platformFeeCents: z.number(),
  artistShareCents: z.number(),
  createdAt: z.string(),
});

const reportOut = z.object({
  id: z.number(),
  trackId: z.number(),
  trackTitle: z.string().nullable(),
  artistName: z.string().nullable(),
  reporterName: z.string(),
  reason: z.string(),
  details: z.string(),
  status: z.string(),
  createdAt: z.string(),
});

const liveQueueItemOut = z.object({
  id: z.number(),
  trackId: z.number(),
  trackTitle: z.string().nullable(),
  trackArtistName: z.string().nullable(),
  coverUrl: z.string().nullable(),
  audioUrl: z.string().nullable(),
  played: z.boolean(),
  isCurrent: z.boolean(),
  submittedBy: z.string(),
  isSubmission: z.boolean(),
  isColdestBoost: z.boolean(),
  boostTotalCents: z.number(),
  // When the item entered the queue — the daily per-listener submission
  // cap counts submissions sent today, so the client needs the instant.
  createdAt: z.string(),
});

// One track submitted to a host while the host was offline. 'pending' =
// waiting for the host's next on-platform live show; 'queued' = moved
// into that live session's queue.
const offlineSubmissionOut = z.object({
  id: z.number(),
  hostArtistId: z.number(),
  // The station the submission waits for (the primary's id when the
  // row predates stations).
  stationId: z.number().nullable(),
  trackId: z.number(),
  trackTitle: z.string().nullable(),
  trackArtistName: z.string().nullable(),
  submittedBy: z.string(),
  isColdestBoost: z.boolean(),
  status: z.string(),
  createdAt: z.string(),
});

const liveChatMessageOut = z.object({
  id: z.number(),
  authorName: z.string(),
  body: z.string(),
  createdAt: z.string(),
});

// Direct messages are private: these shapes only ever go to one of the
// two artists in the conversation, from the DM actions below — never
// through getPlatform or any other public payload.
const directMessageOut = z.object({
  id: z.number(),
  senderArtistId: z.number(),
  recipientArtistId: z.number(),
  body: z.string(),
  createdAt: z.string(),
  readAt: z.string().nullable(),
});

const directMessageConversationOut = z.object({
  artistId: z.number(),
  artistName: z.string(),
  avatarUrl: z.string().nullable(),
  lastMessageBody: z.string(),
  lastMessageAt: z.string(),
  lastMessageFromMe: z.boolean(),
  unreadCount: z.number(),
});

// One of a host's stations (Host Premium stations, 2026-12-21).
// Every host has the primary; a Host Premium host may add a second.
// `slug` is the public named link (themajikroom.com/live/<slug>) —
// sent only while the host's Host Premium is live, so a lapsed link
// simply stops resolving; `ownerSlug` is the saved name, sent only
// to the station's owner so their console can show it either way.
const stationOut = z.object({
  id: z.number(),
  hostArtistId: z.number(),
  hostName: z.string(),
  name: z.string(),
  isPrimary: z.boolean(),
  slug: z.string().nullable(),
  ownerSlug: z.string().nullable(),
  isLive: z.boolean(),
  liveSessionId: z.number().nullable(),
  liveTitle: z.string(),
});

const liveSessionOut = z.object({
  id: z.number(),
  hostArtistId: z.number(),
  // Which of the host's stations this show runs on — the primary
  // station's id for shows from before stations existed.
  stationId: z.number().nullable(),
  hostName: z.string(),
  stationName: z.string(),
  hostAvatarUrl: z.string().nullable(),
  title: z.string(),
  currentQueueItemId: z.number().nullable(),
  currentStartedAt: z.string().nullable(),
  tunedInCount: z.number(),
  listeningNow: z.number(),
  autoDj: z.boolean(),
  queue: z.array(liveQueueItemOut),
  chat: z.array(liveChatMessageOut),
  // The host's confirmed Pimp My Room station setup, live only while
  // their Host Premium is active — the room renders its backdrop,
  // banner, welcome line, chat colors, alert graphic and sting.
  pimp: pimpStationOut.nullable(),
  // Tip alert signal (White, 2026-12-21): the latest recorded tips TO
  // THIS HOST (webhook-recorded rows only ever exist once paid), so
  // room clients riding the normal payload refresh can pop the host's
  // alert graphic when a tip lands — keyed by tip id, so the same tip
  // never pops twice, and tips to anyone else never appear here.
  recentTips: z.array(z.object({ id: z.number(), amountCents: z.number(), tipperName: z.string() })),
  createdAt: z.string(),
});

// Show results recap (White's order, 2026-12-15): what a host sees when
// their live ends, and on their own profile after. Owner-only — the
// money lines never ride getPlatform or any public payload. Every
// number is counted from real rows; nothing is estimated.
const showTrackStatOut = z.object({
  trackId: z.number(),
  title: z.string(),
  artistName: z.string(),
  count: z.number(),
});

const showResultsOut = z.object({
  sessionId: z.number(),
  title: z.string(),
  startedAt: z.string(),
  endedAt: z.string(),
  durationSec: z.number(),
  peakListeners: z.number(),
  tunedInCount: z.number(),
  chatCount: z.number(),
  requestCount: z.number(),
  submissionsReceived: z.number(),
  submissionsPlayed: z.number(),
  tracksPlayed: z.number(),
  tipsCount: z.number(),
  tipsGrossCents: z.number(),
  tipsKeptCents: z.number(),
  boostsCount: z.number(),
  boostsGrossCents: z.number(),
  boostsKeptCents: z.number(),
  mostPlayed: showTrackStatOut.nullable(),
  mostReacted: showTrackStatOut.nullable(),
});

const showHistoryItemOut = z.object({
  sessionId: z.number(),
  title: z.string(),
  startedAt: z.string(),
  endedAt: z.string(),
  durationSec: z.number(),
  tunedInCount: z.number(),
  peakListeners: z.number(),
});

const songRequestOut = z.object({
  id: z.number(),
  hostArtistId: z.number(),
  hostName: z.string(),
  stationName: z.string(),
  // The station the request belongs to: its session's station, or
  // the host's primary for external-stream requests (no session).
  stationId: z.number().nullable(),
  sessionId: z.number().nullable(),
  trackId: z.number().nullable(),
  trackTitle: z.string().nullable(),
  trackArtistName: z.string().nullable(),
  coverUrl: z.string().nullable(),
  audioUrl: z.string().nullable(),
  requestedTitle: z.string(),
  requestedArtist: z.string(),
  requesterName: z.string(),
  message: z.string(),
  status: z.string(),
  createdAt: z.string(),
});

const battleSideOut = z.object({
  trackId: z.number(),
  trackTitle: z.string(),
  trackArtistName: z.string(),
  // The song's artist holds an active premium right now (either
  // door) — drives the verified badge by their name in the matchup.
  artistVerified: z.boolean(),
  coverUrl: z.string().nullable(),
  audioUrl: z.string().nullable(),
  genre: z.string(),
  plays: z.number(),
  votes: z.number(),
});

const battleVoteOut = z.object({
  trackId: z.number(),
  // True when this vote is the requesting voter's own — the client never
  // sees anyone's voter key, and no name is asked for anymore.
  mine: z.boolean(),
});

const battleOut = z.object({
  id: z.number(),
  genre: z.string(),
  round: z.number(),
  status: z.string(),
  voteGoal: z.number(),
  champion: battleSideOut.nullable(),
  challenger: battleSideOut.nullable(),
  championStreak: z.number(),
  totalVotes: z.number(),
  votes: z.array(battleVoteOut),
  createdAt: z.string(),
});

const battleResultOut = z.object({
  id: z.number(),
  genre: z.string(),
  winnerTrackId: z.number().nullable(),
  loserTrackId: z.number().nullable(),
  winnerTitle: z.string(),
  winnerArtistName: z.string(),
  loserTitle: z.string(),
  loserArtistName: z.string(),
  winnerVotes: z.number(),
  loserVotes: z.number(),
  outcome: z.string(),
  // "Called it": the signed-in members who voted for the winner,
  // snapshotted into the crown record at crown time. Empty for
  // withdrawn matchups and for wins no named member backed.
  calledIt: z.array(z.string()),
  createdAt: z.string(),
});

// Crown Board entry — one per crowned winner, most recent first in
// the payload. Kept whole server-side; only the latest
// CROWN_BOARD_LIMIT ride in the payload. (Distinct from the artist
// trophy-case `crownOut` above, which lists crowns currently held.)
const battleCrownOut = z.object({
  id: z.number(),
  genre: z.string(),
  winnerTrackId: z.number().nullable(),
  winnerArtistId: z.number().nullable(),
  winnerTitle: z.string(),
  winnerArtistName: z.string(),
  loserTitle: z.string(),
  loserArtistName: z.string(),
  winnerVotes: z.number(),
  loserVotes: z.number(),
  calledIt: z.array(z.string()),
  crownedAt: z.string(),
});

const playlistItemOut = z.object({
  id: z.number(),
  trackId: z.number(),
  trackTitle: z.string().nullable(),
  trackArtistName: z.string().nullable(),
  coverUrl: z.string().nullable(),
  audioUrl: z.string().nullable(),
  genre: z.string(),
  plays: z.number(),
});

const playlistOut = z.object({
  id: z.number(),
  ownerName: z.string(),
  title: z.string(),
  description: z.string(),
  trackCount: z.number(),
  items: z.array(playlistItemOut),
  createdAt: z.string(),
});

const librarySaveOut = z.object({
  id: z.number(),
  listenerName: z.string(),
  trackId: z.number(),
  trackTitle: z.string().nullable(),
  trackArtistName: z.string().nullable(),
  coverUrl: z.string().nullable(),
  audioUrl: z.string().nullable(),
  createdAt: z.string(),
});

const queueItemOut = z.object({
  id: z.number(),
  listenerName: z.string(),
  trackId: z.number(),
  trackTitle: z.string().nullable(),
  trackArtistName: z.string().nullable(),
  coverUrl: z.string().nullable(),
  audioUrl: z.string().nullable(),
  sortOrder: z.number(),
  createdAt: z.string(),
});

const trackChartOut = z.object({
  id: z.number(),
  title: z.string(),
  artistId: z.number(),
  artistName: z.string(),
  coverUrl: z.string().nullable(),
  genre: z.string(),
  plays: z.number(),
  likes: z.number(),
  reactionsTotal: z.number(),
  commentCount: z.number(),
  boostTotalCents: z.number(),
  boostCount: z.number(),
});

const artistChartOut = z.object({
  id: z.number(),
  name: z.string(),
  avatarUrl: z.string().nullable(),
  genre: z.string(),
  totalPlays: z.number(),
  followerCount: z.number(),
  trackCount: z.number(),
  totalLikes: z.number(),
  totalReactions: z.number(),
  totalComments: z.number(),
  tipsGrossCents: z.number(),
  tipsKeptCents: z.number(),
  boostEarningsCents: z.number(),
  boostsGrossCents: z.number(),
  shopEarningsCents: z.number(),
  shopGrossCents: z.number(),
  totalEarningsCents: z.number(),
});

const hostChartOut = z.object({
  id: z.number(),
  name: z.string(),
  stationName: z.string(),
  avatarUrl: z.string().nullable(),
  isLive: z.boolean(),
  followerCount: z.number(),
  totalPlays: z.number(),
  trackCount: z.number(),
  boostCount: z.number(),
  boostsGrossCents: z.number(),
  boostEarningsCents: z.number(),
  tunedInCount: z.number(),
  tipsKeptCents: z.number(),
});

const listenerChartOut = z.object({
  name: z.string(),
  displayName: z.string(),
  score: z.number(),
  tipsCount: z.number(),
  tipsCents: z.number(),
  boostsCount: z.number(),
  boostsCents: z.number(),
  commentsCount: z.number(),
  reactionsCount: z.number(),
  followsCount: z.number(),
  savesCount: z.number(),
  playlistsCount: z.number(),
  requestsCount: z.number(),
  purchasesCount: z.number(),
  purchasesCents: z.number(),
  battleVotesCount: z.number(),
  badges: z.array(badgeOut),
  totalSpendCents: z.number(),
  totalActions: z.number(),
});

const genreChartOut = z.object({
  genre: z.string(),
  trackCount: z.number(),
  artistCount: z.number(),
  totalPlays: z.number(),
  totalLikes: z.number(),
  totalReactions: z.number(),
});

const weeklyRatingChartOut = z.object({
  trackId: z.number(),
  title: z.string(),
  artistId: z.number(),
  artistName: z.string(),
  coverUrl: z.string().nullable(),
  audioUrl: z.string().nullable(),
  genre: z.string(),
  plays: z.number(),
  fire: z.number(),
  cold: z.number(),
  net: z.number(),
});

const chartsOut = z.object({
  topTracksByPlays: z.array(trackChartOut),
  topTracksByLikes: z.array(trackChartOut),
  topTracksByReactions: z.array(trackChartOut),
  topTracksByComments: z.array(trackChartOut),
  topTracksByBoosts: z.array(trackChartOut),
  topArtistsByPlays: z.array(artistChartOut),
  topArtistsByFollowers: z.array(artistChartOut),
  topArtistsByTips: z.array(artistChartOut),
  topArtistsByEarnings: z.array(artistChartOut),
  topArtistsByReactions: z.array(artistChartOut),
  topHostsByBoostEarnings: z.array(hostChartOut),
  topHostsByFollowers: z.array(hostChartOut),
  topHostsByPlays: z.array(hostChartOut),
  topHostsByTuneIns: z.array(hostChartOut),
  topListenersOverall: z.array(listenerChartOut),
  topListenersBySupport: z.array(listenerChartOut),
  topListenersByTips: z.array(listenerChartOut),
  topListenersByComments: z.array(listenerChartOut),
  topListenersByReactions: z.array(listenerChartOut),
  genreCharts: z.array(genreChartOut),
});

// One Community Room message. A deleted message rides as a tombstone:
// deleted=true and an empty body — the words never go out again.
const communityMessageOut = z.object({
  id: z.number(),
  artistId: z.number(),
  artistName: z.string(),
  avatarUrl: z.string().nullable(),
  isFounder: z.boolean(),
  isHost: z.boolean(),
  // Either premium active right now — the verified badge by the
  // author's name in the room.
  isVerified: z.boolean(),
  body: z.string(),
  // A reel shared with the post — the reel's own video, served only
  // while its owner's shelf is active. Null on plain text posts, and
  // on reel posts whose shelf has lapsed (those read as removed).
  reel: z
    .object({
      id: z.number(),
      videoUrl: z.string(),
      durationSec: z.number(),
    })
    .nullable(),
  deleted: z.boolean(),
  createdAt: z.string(),
});

// A report on a community message — founder-only, rides getPlatform
// into the same Review queue as track reports. The founder sees the
// reported words even after removal, so the decision stays checkable.
const communityReportOut = z.object({
  id: z.number(),
  messageId: z.number(),
  messageBody: z.string().nullable(),
  authorName: z.string().nullable(),
  reporterName: z.string(),
  reason: z.string(),
  details: z.string(),
  status: z.string(),
  createdAt: z.string(),
});

const platformResponse = z.object({
  viewer: z
    .object({
      id: z.number(),
      email: z.string(),
      displayName: z.string(),
      artistId: z.number().nullable(),
      // The viewer's own free host boosts left (0 for guests and
      // non-hosts) — private, only ever sent to the account itself.
      freeBoostsBalance: z.number(),
      // The viewer's own listener profile when their account is a
      // listener account (no artist profile rides along) — null
      // for artist accounts and for accounts without one.
      listener: listenerAccountOut.nullable(),
    })
    .nullable(),
  artists: z.array(artistOut),
  tracks: z.array(trackOut),
  charts: chartsOut,
  // Every host's stations (primary for all hosts; a second one for
  // Host Premium hosts who opened it) — the directory lists these,
  // and named links resolve through them.
  stations: z.array(stationOut),
  liveSessions: z.array(liveSessionOut),
  offlineSubmissions: z.array(offlineSubmissionOut),
  boosts: z.array(boostOut),
  tips: z.array(tipOut),
  reports: z.array(reportOut),
  // Founder-only community-message reports for the Review queue.
  communityReports: z.array(communityReportOut),
  // Signed-in artist's unread Community Room count for the tab badge.
  communityUnreadCount: z.number(),
  // The viewer's own stored notifications (newest first) and how many
  // are still unread, for the bell panel and its badge. Recipient-only
  // privacy: an artist's rows are sent to that artist alone — never to
  // the founder, never to other artists, never to guests.
  notifications: z.array(notificationOut),
  notificationUnreadCount: z.number(),
  comments: z.array(commentOut),
  follows: z.array(followOut),
  shopProducts: z.array(shopProductOut),
  shopOrders: z.array(shopOrderOut),
  hostSubscriptions: z.array(hostSubscriptionOut),
  // Reel Shelf: subscriptions are private like host subscriptions
  // (own rows only); reels are public but only ever carry artists
  // whose shelf is active right now.
  reelSubscriptions: z.array(reelSubscriptionOut),
  reels: z.array(reelOut),
  freeHostMonths: z.array(freeHostMonthOut),
  founderGrants: z.array(founderGrantOut),
  hostInvites: z.array(hostInviteOut),
  // Founder-only watchdog: submissions/boosts a host still hasn't
  // played past the threshold. Empty for everyone but the founder.
  hostWatchdog: z.array(hostWatchdogOut),
  battleWatchdog: z.array(battleWatchdogOut),
  // The live Artist Spotlight (startsAt passed) — null when none is
  // live, including while one is merely scheduled.
  spotlight: spotlightOut.nullable(),
  // Founder-only: the current pick whether scheduled or live, so the
  // founder can verify what's set. Null for everyone else.
  founderSpotlight: spotlightOut.nullable(),
  // Founder-only: the total tap-ins ever recorded (one row per
  // listener per Chicago day). Null for everyone else.
  tapInTotal: z.number().nullable(),
  playlists: z.array(playlistOut),
  librarySaves: z.array(librarySaveOut),
  queueItems: z.array(queueItemOut),
  songRequests: z.array(songRequestOut),
  battles: z.array(battleOut),
  battleResults: z.array(battleResultOut),
  // Battle upgrade (White, 2026-12-20): the Crown Board (latest
  // crowns, most recent first), the latest crown while its 24-hour
  // spoils window is open (null outside it), and — since 2026-12-21,
  // when battles came OFF the front page — the BATTLE OF THE DAY for
  // the Battles tab: the active battle with the most votes cast
  // today (America/Chicago), null only when no battle is active.
  battleCrowns: z.array(battleCrownOut),
  battleOfTheDay: battleOut.nullable(),
  latestCrown: z
    .object({
      trackId: z.number(),
      title: z.string(),
      artistId: z.number(),
      artistName: z.string(),
      genre: z.string(),
      coverUrl: z.string().nullable(),
      audioUrl: z.string().nullable(),
      crownedAt: z.string(),
      endsAt: z.string(),
    })
    .nullable(),
  // Fire / Cold weekly charts (current week, Mon-Sun Chicago) plus
  // last week's coldest song while its free 24-hour all-hosts boost
  // is running. hottestOfWeek is THIS week's leader, computed from
  // the same ratings as the hottest chart (null while the week has
  // no fire ratings); reigningHottest is last week's winner wearing
  // the badge this week — a different window, kept in its own field
  // so the two can never be labeled as the same week.
  weeklyCharts: z.object({
    weekKey: z.string(),
    hottest: z.array(weeklyRatingChartOut),
    coldest: z.array(weeklyRatingChartOut),
    coldestBoost: z
      .object({
        trackId: z.number(),
        title: z.string(),
        artistId: z.number(),
        artistName: z.string(),
        coverUrl: z.string().nullable(),
        audioUrl: z.string().nullable(),
        endsAt: z.string(),
      })
      .nullable(),
    hottestOfWeek: z
      .object({
        trackId: z.number(),
        title: z.string(),
        artistId: z.number(),
        artistName: z.string(),
      })
      .nullable(),
    reigningHottest: z
      .object({
        trackId: z.number(),
        title: z.string(),
        artistId: z.number(),
        artistName: z.string(),
      })
      .nullable(),
  }),
  battleVoteGoal: z.number(),
  listenerProfiles: z.array(listenerChartOut),
  // Every signed-up listener's public profile (name, photo, bio)
  // — the registered listeners, distinct from the computed
  // listenerProfiles above (earned-badge standings by name).
  listenerAccounts: z.array(listenerAccountOut),
  hostPlan: z.object({
    name: z.string(),
    priceCents: z.number(),
    interval: z.string(),
  }),
  reelShelfPlan: z.object({
    name: z.string(),
    priceCents: z.number(),
    interval: z.string(),
    slots: z.number(),
  }),
  // Front-Page Highlight: the rental on the front page right now
  // (public — it is the front page), how many rentals are waiting
  // behind it, the viewer's own rentals, and the standing deal.
  frontHighlight: frontHighlightOut.nullable(),
  highlightLineCount: z.number(),
  myHighlights: z.array(myHighlightOut),
  highlightPlan: z.object({
    name: z.string(),
    priceCents: z.number(),
    hours: z.number(),
  }),
  // Premium (2026-12-20): subscriptions are private like the other
  // subscription tables (own rows only). Plans carry the standing
  // deal for both doors. myPremium is the viewer's own premium
  // state: which doors are active, banked reel spot credits, their
  // claimed spots, their spot reels, and their Pimp My Room workshop
  // state — all null/empty for guests and non-owners.
  premiumSubscriptions: z.array(premiumSubscriptionOut),
  premiumPlans: z.object({
    artistPremium: z.object({ name: z.string(), priceCents: z.number(), interval: z.string() }),
    hostPremium: z.object({ name: z.string(), priceCents: z.number(), interval: z.string() }),
    // Monthly only (White, 2026-12-30): the yearly plans are gone.
    // The upgrade deal, stated wherever the ladder is stated: the
    // old $2.99 Basic credit is retired, so upgrading to Host
    // Premium costs the full premium price — hostPremiumUpgradePriceCents
    // IS the Host Premium price; basicHostPriceCents stays only as
    // the record of what the retired Basic plan cost.
    basicHostPriceCents: z.number(),
    hostPremiumUpgradePriceCents: z.number(),
  }),
  myPremium: z
    .object({
      artistPremiumActive: z.boolean(),
      hostPremiumActive: z.boolean(),
      // Founder comp: true when the viewer is the founder, who holds
      // both premiums free — the tab shows them as founder-held and
      // never shows a price, a subscribe prompt or a cancel.
      founderComp: z.boolean(),
      spotCredits: z.number(),
    })
    .nullable(),
  frontPremiumSpot: frontPremiumSpotOut.nullable(),
  premiumSpotLineCount: z.number(),
  myPremiumSpots: z.array(myPremiumSpotOut),
  premiumSpotReels: z.array(premiumSpotReelOut),
  myPimpRoom: myPimpRoomOut.nullable(),
  // True only when Stripe keys are set server-side: money buttons then
  // go through Stripe Checkout and copy says so. False = ledger-only,
  // exactly as before.
  paymentsEnabled: z.boolean(),
  // Stripe's public key, when the server has one: the client loads
  // Stripe.js with it and mounts embedded checkouts in place. Null =
  // hosted checkout fallback (callers get a redirect URL instead).
  stripePublishableKey: z.string().nullable(),
  tipSplit: z.object({
    platformPercent: z.number(),
    artistPercent: z.number(),
  }),
  boostTiers: z.array(
    z.object({
      name: z.string(),
      amountCents: z.number(),
      blurb: z.string(),
    }),
  ),
  boostSplit: z.object({
    platformPercent: z.number(),
    hostPercent: z.number(),
  }),
  shopSplit: z.object({
    platformPercent: z.number(),
    artistPercent: z.number(),
  }),
  stats: z.object({
    artistCount: z.number(),
    trackCount: z.number(),
    totalPlays: z.number(),
    totalLikes: z.number(),
    tipsCents: z.number(),
    tipsGrossCents: z.number(),
    platformCutCents: z.number(),
    artistTipsCents: z.number(),
    hostCount: z.number(),
    hostMrrCents: z.number(),
    liveNowCount: z.number(),
    listeningNowCount: z.number(),
    autoDjCount: z.number(),
    pendingReports: z.number(),
    boostCount: z.number(),
    boostsGrossCents: z.number(),
    boostPlatformCutCents: z.number(),
    hostBoostEarningsCents: z.number(),
    boostedTrackCount: z.number(),
    commentCount: z.number(),
    reactionCount: z.number(),
    followCount: z.number(),
    shopProductCount: z.number(),
    shopOrderCount: z.number(),
    shopGrossCents: z.number(),
    shopPlatformCutCents: z.number(),
    shopArtistEarningsCents: z.number(),
    playlistCount: z.number(),
    librarySaveCount: z.number(),
    queueItemCount: z.number(),
    songRequestCount: z.number(),
    pendingSongRequestCount: z.number(),
    activeBattleCount: z.number(),
    battleVoteCount: z.number(),
    battlesDecidedCount: z.number(),
    crownsHeldCount: z.number(),
    trophiesEarnedCount: z.number(),
    badgesEarnedCount: z.number(),
  }),
});

function decodeBase64(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

// Auth guards — browsing and listening stay open, artist/host actions don't.
// Every guard throws a plain sentence the client shows as-is.
function requireAuth(ctx: Ctx): AuthUser {
  if (!ctx.user) throw new Error("Log in first — artist and host accounts only. Browsing and listening stay free.");
  return ctx.user;
}

function requireOwnArtist(ctx: Ctx, artistId: number): AuthUser {
  const user = requireAuth(ctx);
  if (user.artistId !== artistId) {
    throw new Error("That's not your artist profile — log in with the account that owns it.");
  }
  return user;
}

// Direct messages belong to artist profiles, so the caller must be
// logged in AND own one. The caller's artist id always comes from their
// session — a client-supplied sender id is never trusted.
function requireOwnArtistId(ctx: Ctx): number {
  const user = requireAuth(ctx);
  if (user.artistId == null) {
    throw new Error("You need an artist profile to message other artists — create yours from your profile first.");
  }
  return user.artistId;
}

async function requireOwnTrack(ctx: Ctx, trackId: number): Promise<AuthUser> {
  const db = ctx.db<typeof schema>();
  const rows = await db.select().from(schema.tracks).where(eq(schema.tracks.id, trackId)).limit(1);
  const track = rows[0];
  if (!track) throw new Error("That track doesn't exist anymore.");
  return requireOwnArtist(ctx, track.artistId);
}

// Media comment targets (White, 2026-12-21) — the key scheme, kept in
// exactly one place so the viewer and the server can never drift:
//   target_type "reel":  target_key is the shelf reel's id as text
//                        ("42"), or "spot:<id>" for a premium spot
//                        reel (premium_spot_reels — its own table).
//   target_type "photo": "artist:<artistId>:profile"  profile photo
//                        "artist:<artistId>:banner"   header banner
//                        "artist:<artistId>:tip"      tip photo
//                        "artist:<artistId>:decal:<n>"  nth live decal
//                        "artist:<artistId>:photo:<photoId>"  gallery
//                        "product:<productId>"  shop listing image
// A target only counts if the media it names is really there right
// now — an existing reel row, an artist who actually has that piece
// set (pimp pieces read from the CONFIRMED live setup, premium-gated
// exactly like the profile renders them), a gallery row of that
// artist, or an existing shop product. Anything else is junk and is
// rejected with a plain error, on reads as well as writes, so a
// thread can never hang off media that doesn't exist.
async function livePimpProfileSetup(db: Db, artistId: number, artistRow?: typeof schema.artists.$inferSelect) {
  const artist = artistRow ?? (await db.select().from(schema.artists).where(eq(schema.artists.id, artistId)).limit(1))[0];
  if (!artist) return null;
  let hasArtistPremium = artist.isFounder === 1;
  if (!hasArtistPremium) {
    const subRows = await db.select().from(schema.premiumSubscriptions).where(eq(schema.premiumSubscriptions.artistId, artistId));
    const grantRows = await founderGrantsFor(db, artistId);
    hasArtistPremium = premiumKindsFromRows(subRows, artistId, grantRows).has("artist_premium");
  }
  if (!hasArtistPremium) return null;
  const roomRows = await db.select().from(schema.pimpRooms).where(eq(schema.pimpRooms.artistId, artistId)).limit(1);
  return roomRows[0] ? parseProfileLive(roomRows[0].profileLiveJson) : null;
}

async function resolveMediaTarget(
  db: Db,
  targetType: "reel" | "photo",
  targetKey: string,
): Promise<{ ownerArtistId: number }> {
  if (targetType === "reel") {
    const spotMatch = /^spot:(\d+)$/.exec(targetKey);
    if (spotMatch) {
      const rows = await db.select().from(schema.premiumSpotReels).where(eq(schema.premiumSpotReels.id, Number(spotMatch[1]))).limit(1);
      if (!rows[0]) throw new Error("That reel doesn't exist anymore.");
      return { ownerArtistId: rows[0].artistId };
    }
    if (/^\d+$/.test(targetKey)) {
      const rows = await db.select().from(schema.reels).where(eq(schema.reels.id, Number(targetKey))).limit(1);
      if (!rows[0]) throw new Error("That reel doesn't exist anymore.");
      return { ownerArtistId: rows[0].artistId };
    }
    throw new Error("That reel doesn't exist anymore.");
  }
  const productMatch = /^product:(\d+)$/.exec(targetKey);
  if (productMatch) {
    const rows = await db.select().from(schema.shopProducts).where(eq(schema.shopProducts.id, Number(productMatch[1]))).limit(1);
    if (!rows[0]) throw new Error("That listing doesn't exist anymore.");
    return { ownerArtistId: rows[0].artistId };
  }
  const artistMatch = /^artist:(\d+):(profile|banner|tip|decal:\d+|photo:\d+)$/.exec(targetKey);
  if (artistMatch) {
    const artistId = Number(artistMatch[1]);
    const kind = artistMatch[2] as string;
    const artistRows = await db.select().from(schema.artists).where(eq(schema.artists.id, artistId)).limit(1);
    const artist = artistRows[0];
    if (!artist) throw new Error("That photo doesn't exist anymore.");
    if (kind === "profile") {
      if (!artist.avatarBlobKey) throw new Error("That photo doesn't exist anymore.");
      return { ownerArtistId: artistId };
    }
    if (kind === "banner") {
      // The header shows the pimp banner when one is live, else the
      // plain banner — either one being set makes the target real.
      if (artist.bannerBlobKey) return { ownerArtistId: artistId };
      const live = await livePimpProfileSetup(db, artistId, artist);
      if (live?.bannerKey) return { ownerArtistId: artistId };
      throw new Error("That photo doesn't exist anymore.");
    }
    if (kind === "tip") {
      const live = await livePimpProfileSetup(db, artistId, artist);
      if (live?.tipPhotoKey) return { ownerArtistId: artistId };
      throw new Error("That photo doesn't exist anymore.");
    }
    if (kind.startsWith("decal:")) {
      const n = Number(kind.slice("decal:".length));
      const live = await livePimpProfileSetup(db, artistId, artist);
      if (live && live.decalKeys[n]) return { ownerArtistId: artistId };
      throw new Error("That photo doesn't exist anymore.");
    }
    // photo:<photoId> — a Photos-tab gallery picture of this artist.
    const photoId = Number(kind.slice("photo:".length));
    const photoRows = await db.select().from(schema.artistPhotos).where(eq(schema.artistPhotos.id, photoId)).limit(1);
    if (!photoRows[0] || photoRows[0].artistId !== artistId) throw new Error("That photo doesn't exist anymore.");
    return { ownerArtistId: artistId };
  }
  throw new Error("That photo doesn't exist anymore.");
}

// The Review tab is the platform owner's moderation queue — only the
// founder's account can resolve reports or hand out free host months.
// Every blob key some live row points at. Anything stored but not in
// this set is an orphan (replaced picture, failed upload) safe to clean.
async function referencedBlobKeys(ctx: Ctx): Promise<Set<string>> {
  const db = ctx.db<typeof schema>();
  const keys = new Set<string>();
  const add = (key: string | null | undefined) => { if (key) keys.add(key); };
  for (const a of await db.select().from(schema.artists)) { add(a.avatarBlobKey); add(a.bannerBlobKey); }
  for (const l of await db.select().from(schema.listeners)) add(l.avatarBlobKey);
  for (const t of await db.select().from(schema.tracks)) { add(t.audioBlobKey); add(t.coverBlobKey); }
  for (const p of await db.select().from(schema.artistPhotos)) add(p.blobKey);
  for (const p of await db.select().from(schema.shopProducts)) add(p.imageBlobKey);
  for (const r of await db.select().from(schema.reels)) add(r.videoBlobKey);
  return keys;
}

async function requireFounder(ctx: Ctx): Promise<AuthUser> {
  const user = requireAuth(ctx);
  if (user.artistId == null) throw new Error("Only the platform owner can do that.");
  const db = ctx.db<typeof schema>();
  const rows = await db.select().from(schema.artists).where(eq(schema.artists.id, user.artistId)).limit(1);
  if (rows[0]?.isFounder !== 1) throw new Error("Only the platform owner can do that.");
  return user;
}

// Listener-owned rows (playlists, queue items, comments) are keyed by
// display name — listeners have no accounts. The caller must supply the
// name that owns the row; a mismatch is a 403 ("That's not your" — the
// server maps that prefix to 403). A missing row is a no-op, matching the
// handlers' existing behaviour for rows that are already gone.
async function requirePlaylistOwner(ctx: Ctx, playlistId: number, ownerName: string): Promise<void> {
  const db = ctx.db<typeof schema>();
  const rows = await db.select().from(schema.playlists).where(eq(schema.playlists.id, playlistId)).limit(1);
  const pl = rows[0];
  if (pl && pl.ownerName.trim().toLowerCase() !== ownerName.trim().toLowerCase()) {
    throw new Error("That's not your playlist — only the listener who made it can change it.");
  }
}

async function requireQueueItemOwner(
  ctx: Ctx,
  queueItemId: number,
  identity: string | null,
  legacyNames: Set<string>,
): Promise<void> {
  const db = ctx.db<typeof schema>();
  const rows = await db.select().from(schema.listenerQueue).where(eq(schema.listenerQueue.id, queueItemId)).limit(1);
  const item = rows[0];
  if (item && !ownsListenerRow(identity, legacyNames, item.ownerKey, item.listenerName)) {
    throw new Error("That's not your queue — only the listener who queued it can remove it.");
  }
}

// Listener display names are typed by the caller — listeners have no
// accounts. A name that belongs to someone on the platform (an artist
// profile or an account) is reserved: only the account that owns that
// identity may act under it. Everyone else keeps their own name, so
// nobody can post a comment, tip, boost, song request or chat message
// as another artist. Empty stays empty — some callers (deleteComment)
// pass "" to mean "not claiming authorship".
async function resolveListenerName(ctx: Ctx, supplied: string): Promise<string> {
  const name = supplied.trim();
  if (name === "") return name;
  const lower = name.toLowerCase();
  const db = ctx.db<typeof schema>();
  if (ctx.user) {
    if (ctx.user.displayName.trim().toLowerCase() === lower) return name;
    if (ctx.user.artistId != null) {
      const rows = await db.select().from(schema.artists).where(eq(schema.artists.id, ctx.user.artistId)).limit(1);
      if (rows[0] && rows[0].name.trim().toLowerCase() === lower) return name;
    }
  }
  const artistRows = await db.select().from(schema.artists);
  if (artistRows.some((a) => a.name.trim().toLowerCase() === lower)) {
    throw new Error("That name belongs to an artist on the platform — use your own name.");
  }
  const userRows = await db.select().from(schema.users);
  if (userRows.some((u) => u.displayName.trim().toLowerCase() === lower)) {
    throw new Error("That name belongs to an account on the platform — use your own name.");
  }
  // A signed-up listener's profile name is reserved the same way
  // (their account's display name already covers it above; this
  // keeps the guard whole even if the two ever drift).
  const listenerRows = await db.select().from(schema.listeners);
  if (listenerRows.some((l) => l.name.trim().toLowerCase() === lower)) {
    throw new Error("That name belongs to a listener on the platform — use your own name.");
  }
  return name;
}

// A follow where the follower name is the artist's own name is a
// self-follow ("Willow now follows Willow" in Latest Follows,
// 2026-12-15). followArtist rejects creating one; getPlatform filters
// any legacy rows out of the feed and every count, and migration 0034
// deletes them.
function isSelfFollowName(artistName: string, followerName: string): boolean {
  const follower = followerName.trim().toLowerCase();
  return follower.length > 0 && follower === artistName.trim().toLowerCase();
}

type Db = ReturnType<Ctx["db"]>;

// Grant the 5 free host boosts exactly once ever per artist: the
// granted flag is the guard, so cancel/rejoin, a free month rolling
// onto the paid plan, or a Stripe webhook replay can never double it.
async function grantHostFreeBoosts(db: Db, artistId: number): Promise<void> {
  const rows = await db.select().from(schema.artists).where(eq(schema.artists.id, artistId)).limit(1);
  const artist = rows[0];
  if (!artist || artist.freeBoostsGranted === 1) return;
  await db
    .update(schema.artists)
    .set({ freeBoostsGranted: 1, freeBoostsBalance: sql`${schema.artists.freeBoostsBalance} + ${HOST_FREE_BOOSTS}` })
    .where(and(eq(schema.artists.id, artistId), eq(schema.artists.freeBoostsGranted, 0)));
}

// Reel Shelf state, mirroring how the Host plan reads its rows: a
// subscription counts as live when it isn't cancelled — except that
// once Stripe is on, a 'pending_stripe' row is just a checkout the
// artist walked away from (the webhook writes 'active' on payment),
// so only 'active' counts then. Ledger mode (no Stripe keys) grants
// on signup exactly like the Host plan does.
function shelfRowIsLive(row: typeof schema.reelSubscriptions.$inferSelect): boolean {
  if (row.status === "cancelled") return false;
  if (paymentsEnabled()) return row.status === "active";
  return true;
}

async function artistHasActiveShelf(
  db: Db,
  artistId: number,
  rows?: (typeof schema.reelSubscriptions.$inferSelect)[],
): Promise<boolean> {
  const mine = rows ?? (await db.select().from(schema.reelSubscriptions).where(eq(schema.reelSubscriptions.artistId, artistId)));
  if (mine.some((r) => r.artistId === artistId && shelfRowIsLive(r))) return true;
  // Founder comp (White, 2026-12-21): the founder's shelf is always
  // live — no subscription row, no Stripe — exactly like his
  // premiums, whose checks start from the same isFounder flag.
  const artistRows = await db.select().from(schema.artists).where(eq(schema.artists.id, artistId)).limit(1);
  return artistRows[0]?.isFounder === 1;
}

/** Every artist whose Reel Shelf is live right now — the payload
 *  serves reels only for these artists, so a lapse hides the reels
 *  everywhere at once and a renewal brings them all back. The
 *  founder is always in the set: his shelf is a free comp, computed
 *  here and never stored as a subscription row, mirroring how
 *  premiumKindsByArtist's payload pass carries his premiums. */
async function activeShelfArtistIds(
  db: Db,
  rows?: (typeof schema.reelSubscriptions.$inferSelect)[],
): Promise<Set<number>> {
  const all = rows ?? (await db.select().from(schema.reelSubscriptions));
  const ids = new Set<number>();
  for (const r of all) if (shelfRowIsLive(r)) ids.add(r.artistId);
  const founderRows = await db
    .select({ id: schema.artists.id })
    .from(schema.artists)
    .where(eq(schema.artists.isFounder, 1));
  for (const f of founderRows) ids.add(f.id);
  return ids;
}

// Founder gifts (White, 2026-12-21): a free month of hosting, Artist
// Premium, or Host Premium, granted by the founder's hand. A gift is
// live while it hasn't been taken back and its month hasn't run out.
// Gifts are folded into the SAME reads as paid rows — premiumKinds
// below for the premium kinds, artistKeepsHosting for hosting — so a
// gift reads exactly like the plan being on, everywhere, with no
// subscription row and no Stripe anywhere near it. A fourth kind,
// "custom" (White, 2026-12-22), blesses one artist with Custom
// Requests access for a month: it is NOT a premium — premiumKinds
// ignores it and it never drops boosts or spot credits — it only
// opens the custom-photo door (see customAccessLive below).
type FounderGrantRow = typeof schema.founderGrants.$inferSelect;
type FounderGiftKind = "host" | "artist_premium" | "host_premium" | "custom";

function founderGrantIsLive(row: FounderGrantRow, now: Date = new Date()): boolean {
  return row.revokedAt == null && row.endsAt > now;
}

async function founderGrantsFor(db: Db, artistId: number): Promise<FounderGrantRow[]> {
  return db.select().from(schema.founderGrants).where(eq(schema.founderGrants.artistId, artistId));
}

async function hasLiveFounderGrant(db: Db, artistId: number, kind: FounderGiftKind): Promise<boolean> {
  const rows = await founderGrantsFor(db, artistId);
  return rows.some((g) => g.kind === kind && founderGrantIsLive(g));
}

// The gratitude note a founder gift leaves in the recipient's bell
// (White, 2026-12-21: "The artists will be sent a message showing
// gratitude with the free month"). The words are rendered once, at
// grant time, with the gift's until-date baked in — the note is the
// record of the gift, so a later revoke neither edits nor removes it.
function founderGiftNotificationBody(kind: FounderGiftKind, endsAt: Date): string {
  const until = endsAt.toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "America/Chicago",
  });
  if (kind === "host") {
    return `Thank you for being part of The Majik Room. White Majik gifted you a free host month — it's on now, until ${until}.`;
  }
  if (kind === "artist_premium") {
    return `Thank you for being part of The Majik Room. White Majik gifted you Artist Premium for a month — it's on now, until ${until}.`;
  }
  if (kind === "custom") {
    return `Thank you for being part of The Majik Room. White Majik gifted you Custom Requests access — it's on now, until ${until}.`;
  }
  return `Thank you for being part of The Majik Room. White Majik gifted you Host Premium for a month — it's on now, until ${until}.`;
}

// Premium state, mirroring the shelf's read rules exactly: a row
// counts as live when it isn't cancelled — except once Stripe is on,
// a 'pending_stripe' row is just a checkout the member walked away
// from (the webhook writes 'active' on payment). Ledger mode grants
// on signup like the other plans.
type PremiumSubRow = typeof schema.premiumSubscriptions.$inferSelect;
function premiumRowIsLive(row: PremiumSubRow): boolean {
  if (row.status === "cancelled") return false;
  if (paymentsEnabled()) return row.status === "active";
  return true;
}

/** Which premium doors are open for one artist right now. Live
 *  founder gifts of a premium kind count exactly like paid rows —
 *  callers that loaded the artist's gift rows pass them in. */
function premiumKindsFromRows(rows: PremiumSubRow[], artistId: number, grants?: FounderGrantRow[]): Set<PremiumKind> {
  const kinds = new Set<PremiumKind>();
  for (const r of rows) {
    if (r.artistId !== artistId || !premiumRowIsLive(r)) continue;
    if (r.kind === "artist_premium" || r.kind === "host_premium") kinds.add(r.kind);
  }
  if (grants) {
    for (const g of grants) {
      if (g.artistId !== artistId || !founderGrantIsLive(g)) continue;
      if (g.kind === "artist_premium" || g.kind === "host_premium") kinds.add(g.kind);
    }
  }
  return kinds;
}

/** Every artist's open premium doors, for payload-wide reads. Live
 *  founder gifts fold in the same way when the caller passes them. */
function premiumKindsByArtist(rows: PremiumSubRow[], grants?: FounderGrantRow[]): Map<number, Set<PremiumKind>> {
  const map = new Map<number, Set<PremiumKind>>();
  for (const r of rows) {
    if (!premiumRowIsLive(r)) continue;
    if (r.kind !== "artist_premium" && r.kind !== "host_premium") continue;
    const set = map.get(r.artistId) ?? new Set<PremiumKind>();
    set.add(r.kind);
    map.set(r.artistId, set);
  }
  if (grants) {
    for (const g of grants) {
      if (!founderGrantIsLive(g)) continue;
      if (g.kind !== "artist_premium" && g.kind !== "host_premium") continue;
      const set = map.get(g.artistId) ?? new Set<PremiumKind>();
      set.add(g.kind);
      map.set(g.artistId, set);
    }
  }
  return map;
}

type HostSubRow = typeof schema.hostSubscriptions.$inferSelect;

/** The artist's live Basic host rows (anything not cancelled). */
async function liveBasicHostRows(db: Db, artistId: number): Promise<HostSubRow[]> {
  const rows = await db.select().from(schema.hostSubscriptions).where(eq(schema.hostSubscriptions.artistId, artistId));
  return rows.filter((h) => h.status !== "cancelled");
}

/**
 * Hosting survives while ANY hosting door is open: the founder, a
 * live Basic host row, a live Host Premium row, or a live founder
 * gift of either — Host Premium is a SUPERSET of Basic (White,
 * 2026-12-20), the room rides inside it.
 * Every place that takes hosting away checks all three doors, so
 * the Basic → Premium upgrade swap lands in any event order without
 * the host badge ever dropping.
 */
async function artistKeepsHosting(db: Db, artistId: number): Promise<boolean> {
  const artistRows = await db.select().from(schema.artists).where(eq(schema.artists.id, artistId)).limit(1);
  if (artistRows[0]?.isFounder === 1) return true;
  if ((await liveBasicHostRows(db, artistId)).length > 0) return true;
  // A live founder gift of hosting — or of Host Premium, which
  // carries the room — keeps the badge on exactly like a paid door.
  const grantRows = await founderGrantsFor(db, artistId);
  if (grantRows.some((g) => g.kind === "host" && founderGrantIsLive(g))) return true;
  const premiumRows = await db.select().from(schema.premiumSubscriptions).where(eq(schema.premiumSubscriptions.artistId, artistId));
  return premiumKindsFromRows(premiumRows, artistId, grantRows).has("host_premium");
}

// ---- Custom merch store door (White, 2026-12-22) ----
// The store door is a PAID door — "They need to pay for the door":
// it is live while ANY of these is live for the artist, read through
// the same liveness paths as every other surface (paid rows plus
// founder grants): Artist Premium, Host Premium, or a Basic host
// plan (a live founder "host" gift carries hosting, so it carries
// the door too). The founder holds everything, so his door is live.
// "Store active" = the door is live AND the artist saved a store
// link (artists.store_url) — a lapse hides the door everywhere and
// a renewal brings it back, link intact.

async function storeDoorLive(db: Db, artistId: number): Promise<boolean> {
  const artistRows = await db.select().from(schema.artists).where(eq(schema.artists.id, artistId)).limit(1);
  if (artistRows[0]?.isFounder === 1) return true;
  const grantRows = await founderGrantsFor(db, artistId);
  const premiumRows = await db
    .select()
    .from(schema.premiumSubscriptions)
    .where(eq(schema.premiumSubscriptions.artistId, artistId));
  const kinds = premiumKindsFromRows(premiumRows, artistId, grantRows);
  if (kinds.has("artist_premium") || kinds.has("host_premium")) return true;
  if (grantRows.some((g) => g.kind === "host" && founderGrantIsLive(g))) return true;
  return (await liveBasicHostRows(db, artistId)).length > 0;
}

/** The same gate for the whole platform at once — the payload pass.
 *  premiumKinds already folds in live founder premium gifts and the
 *  founder comp; host rows and founder "host" gifts fold in here the
 *  same way liveBasicHostRows / founderGrantIsLive judge them. */
function storeDoorLiveArtistIds(
  artistRows: { id: number; isFounder: number }[],
  premiumKinds: Map<number, Set<PremiumKind>>,
  hostRows: HostSubRow[],
  grants: FounderGrantRow[],
): Set<number> {
  const ids = new Set<number>();
  for (const a of artistRows) if (a.isFounder === 1) ids.add(a.id);
  for (const [artistId, kinds] of premiumKinds) {
    if (kinds.has("artist_premium") || kinds.has("host_premium")) ids.add(artistId);
  }
  for (const h of hostRows) if (h.status !== "cancelled") ids.add(h.artistId);
  for (const g of grants) {
    if (g.kind === "host" && founderGrantIsLive(g)) ids.add(g.artistId);
  }
  return ids;
}

// Custom Requests access (White, 2026-12-22): the build-for-you
// custom service belongs to the founder — and to any artist he
// blesses with a live "custom" founder grant. While the blessing
// runs, that artist is a custom-photo recipient like the founder;
// when it lapses or is taken back, the door closes again. Access
// is separate from the store door: a recipient still needs their
// store active (storeDoorLive + a saved link) to receive photos.
async function customAccessLive(db: Db, artistId: number): Promise<boolean> {
  const artistRows = await db.select().from(schema.artists).where(eq(schema.artists.id, artistId)).limit(1);
  if (artistRows[0]?.isFounder === 1) return true;
  return hasLiveFounderGrant(db, artistId, "custom");
}

/** The same access for the whole platform at once — the payload
 *  pass: the founder, plus every artist holding a live "custom"
 *  grant among the rows loadPlatform already loaded. */
function customAccessArtistIds(
  artistRows: { id: number; isFounder: number }[],
  grants: FounderGrantRow[],
): Set<number> {
  const ids = new Set<number>();
  for (const a of artistRows) if (a.isFounder === 1) ids.add(a.id);
  for (const g of grants) {
    if (g.kind === "custom" && founderGrantIsLive(g)) ids.add(g.artistId);
  }
  return ids;
}

// ---- Stations (Host Premium, 2026-12-21) ----
// A host's rooms: the primary station that always existed (its row
// was backfilled by migration 0052, and is created lazily here for
// hosts who sign up later) plus, for Host Premium hosts, one second
// station. Live sessions and waiting submissions carry the station
// they belong to; a null station_id reads as the primary everywhere.

type StationRow = typeof schema.stations.$inferSelect;

/** Every station a host owns, primary first, then by creation. */
async function listStations(db: Db, hostArtistId: number): Promise<StationRow[]> {
  const rows = await db.select().from(schema.stations).where(eq(schema.stations.hostArtistId, hostArtistId));
  return rows.sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary) || a.id - b.id);
}

async function findPrimaryStation(db: Db, hostArtistId: number): Promise<StationRow | null> {
  const rows = await listStations(db, hostArtistId);
  return rows.find((s) => s.isPrimary === 1) ?? rows[0] ?? null;
}

/** Station #1 for a host, created from the artist row on first use. */
async function getOrCreatePrimaryStation(
  db: Db,
  artist: { id: number; stationName: string },
): Promise<StationRow> {
  const existing = await findPrimaryStation(db, artist.id);
  if (existing) return existing;
  const [row] = await db
    .insert(schema.stations)
    .values({ hostArtistId: artist.id, name: artist.stationName ?? "", isPrimary: 1 })
    .returning();
  if (!row) throw new Error("getOrCreatePrimaryStation: insert returned no rows");
  return row;
}

/** Every path that turns hosting ON also makes sure the primary
 *  station row exists, so the stations list, the named link and the
 *  second-station door always have their row to hang on. Hosts from
 *  before stations existed were backfilled by migration 0052. */
async function ensurePrimaryStationFor(db: Db, artistId: number): Promise<void> {
  const rows = await db.select().from(schema.artists).where(eq(schema.artists.id, artistId)).limit(1);
  if (rows[0]) await getOrCreatePrimaryStation(db, rows[0]);
}

/** Host Premium open for this artist right now — the founder holds
 *  it free, exactly like every other premium surface. */
async function artistHasHostPremium(db: Db, artistId: number): Promise<boolean> {
  const rows = await db.select().from(schema.artists).where(eq(schema.artists.id, artistId)).limit(1);
  if (rows[0]?.isFounder === 1) return true;
  const premiumRows = await db
    .select()
    .from(schema.premiumSubscriptions)
    .where(eq(schema.premiumSubscriptions.artistId, artistId));
  const grantRows = await founderGrantsFor(db, artistId);
  return premiumKindsFromRows(premiumRows, artistId, grantRows).has("host_premium");
}

/** Uploads ride on a monthly premium (White, 2026-12-31): free and
 *  unlimited with Artist Premium or Host Premium, and only then.
 *  The SAME read the payload uses — premiumKindsFromRows over the
 *  artist's paid rows plus live founder gifts, so the two-week trial
 *  and the standing free passes count exactly like paid months.
 *  The founder is exempt, like every other premium surface. */
async function artistCanUpload(db: Db, artistId: number): Promise<boolean> {
  const rows = await db.select().from(schema.artists).where(eq(schema.artists.id, artistId)).limit(1);
  if (rows[0]?.isFounder === 1) return true;
  const premiumRows = await db
    .select()
    .from(schema.premiumSubscriptions)
    .where(eq(schema.premiumSubscriptions.artistId, artistId));
  const grantRows = await founderGrantsFor(db, artistId);
  const kinds = premiumKindsFromRows(premiumRows, artistId, grantRows);
  return kinds.has("artist_premium") || kinds.has("host_premium");
}

/**
 * Who may run a host's shows: the host themselves, or the co-host
 * they named — and the co-host's keys only turn while the host's
 * Host Premium is live (the co-host is a Host Premium extra; a lapse
 * pauses the keys, it never deletes the pick). Money and settings
 * actions keep calling requireOwnArtist: a co-host never passes
 * those, here or anywhere else.
 */
async function requireHostOrCoHost(
  ctx: Ctx,
  hostArtistId: number,
): Promise<{ user: AuthUser; role: "host" | "cohost" }> {
  const user = requireAuth(ctx);
  if (user.artistId === hostArtistId) return { user, role: "host" };
  if (user.artistId != null) {
    const db = ctx.db<typeof schema>();
    const rows = await db.select().from(schema.artists).where(eq(schema.artists.id, hostArtistId)).limit(1);
    if (rows[0]?.coHostArtistId === user.artistId && (await artistHasHostPremium(db, hostArtistId))) {
      return { user, role: "cohost" };
    }
  }
  throw new Error("That's not your station — only the host, or their co-host, can run this show.");
}

/** The artist row's live fields mirror the host's live sessions:
 *  on air while any station is live, titled after the primary
 *  station's show when it is the one running (else the earliest
 *  running show). Returns false when nothing is live — the caller
 *  decides what "off air" writes (external streams clear by hand). */
async function syncArtistLiveFields(db: Db, hostArtistId: number): Promise<boolean> {
  const sessions = await db.select().from(schema.liveSessions).where(eq(schema.liveSessions.hostArtistId, hostArtistId));
  const live = sessions.filter((s) => s.status === "live").sort((a, b) => a.id - b.id);
  if (live.length === 0) return false;
  const primary = await findPrimaryStation(db, hostArtistId);
  const rep = live.find((s) => (s.stationId ?? primary?.id ?? null) === (primary?.id ?? null)) ?? live[0]!;
  await db
    .update(schema.artists)
    .set({ isLive: 1, liveTitle: rep.title, liveStartedAt: rep.createdAt })
    .where(eq(schema.artists.id, hostArtistId));
  return true;
}

// Link names the site's own doors already own — a station link can
// never shadow one of them.
const STATION_SLUG_RESERVED = new Set([
  "live", "home", "artists", "profile", "community", "battles", "api", "actions", "admin", "www",
]);

/**
 * The upgrade swap: Host Premium REPLACES the Basic host plan —
 * never two subscriptions, never a double charge. Cancels every
 * live Basic row, at Stripe first (a failure there leaves the local
 * row live, so a webhook retry can finish the swap) and then in the
 * local ledger. Host status is untouched here: the caller has just
 * turned Host Premium on, and the premium carries the room.
 */
async function cancelBasicHostRowsForUpgrade(db: Db, artistId: number): Promise<void> {
  const basics = await liveBasicHostRows(db, artistId);
  for (const basic of basics) {
    if (paymentsEnabled() && basic.stripeSubscriptionId) {
      await cancelStripeSubscription(basic.stripeSubscriptionId);
    }
    await db.update(schema.hostSubscriptions).set({ status: "cancelled" }).where(eq(schema.hostSubscriptions.id, basic.id));
  }
}

/**
 * The premium renewal drop: 5 free boosts + 1 reel spot credit,
 * granted exactly once per paid invoice. Replay safety is the
 * premium_grants row itself — the Stripe invoice id is unique in
 * that table, so a redelivered webhook (or the checkout handler and
 * the invoice handler both firing for the first cycle) finds the
 * existing row and grants nothing. Returns true when it granted.
 */
async function grantPremiumDrop(
  db: Db,
  sub: Pick<PremiumSubRow, "id" | "artistId" | "kind">,
  invoiceId: string,
): Promise<boolean> {
  if (!invoiceId) return false;
  const existing = await db
    .select()
    .from(schema.premiumGrants)
    .where(eq(schema.premiumGrants.stripeInvoiceId, invoiceId))
    .limit(1);
  if (existing.length > 0) return false;
  let grant: typeof schema.premiumGrants.$inferSelect | undefined;
  try {
    [grant] = await db
      .insert(schema.premiumGrants)
      .values({
        subscriptionId: sub.id,
        artistId: sub.artistId,
        kind: sub.kind,
        stripeInvoiceId: invoiceId,
        boostsGranted: PREMIUM_MONTHLY_BOOSTS,
        spotCreditsGranted: 1,
      })
      .returning();
  } catch {
    // Unique index lost a race with a twin delivery — already granted.
    return false;
  }
  if (!grant) return false;
  await db
    .update(schema.artists)
    .set({ freeBoostsBalance: sql`${schema.artists.freeBoostsBalance} + ${PREMIUM_MONTHLY_BOOSTS}` })
    .where(eq(schema.artists.id, sub.artistId));
  await db.insert(schema.premiumSpotCredits).values({
    artistId: sub.artistId,
    kind: sub.kind,
    grantId: grant.id,
  });
  return true;
}

/**
 * Founder comp (White, 2026-12-20): "As the founder I shall receive
 * everything free." The founder holds BOTH premiums with no
 * subscription, no checkout, no charge — loadPlatform carries both
 * kinds for the founder's artist row in the premiumKinds map every
 * premium surface reads, and the monthly drop lands here: settled
 * in loadPlatform by calendar month, ledgered in premium_grants
 * under a founder key (founder:<artistId>:<kind>:<YYYY-MM>) with
 * subscription id 0 (no subscription exists), so a month can never
 * double-grant no matter how often the payload loads. The drop
 * itself is the member drop: 5 free boosts + 1 reel spot credit,
 * per premium.
 */
async function settleFounderPremiumDrops(db: Db, founderArtistIds: number[]): Promise<void> {
  if (founderArtistIds.length === 0) return;
  const now = new Date();
  const month = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
  for (const artistId of founderArtistIds) {
    for (const kind of ["artist_premium", "host_premium"] as PremiumKind[]) {
      await grantPremiumDrop(db, { id: 0, artistId, kind }, `founder:${artistId}:${kind}:${month}`);
    }
  }
}

// ---- Pimp My Room setups ----
// A surface's setup, as stored in the confirmed live snapshot. Blob
// keys stay server-side; the payload resolves them to URLs.
interface PimpProfileSetup {
  bgKey: string | null;
  bannerKey: string | null;
  decalKeys: string[];
  accentColor: string;
  sectionOrder: string[];
  songTrackId: number | null;
  tipPhotoKey: string | null;
  frameKey: string | null;
  // "" = no lettering pick; otherwise "graffiti" | "chrome" | "fire".
  nameStyle: string;
}
interface PimpStationSetup {
  bgKey: string | null;
  bannerKey: string | null;
  alertGraphicKey: string | null;
  stingKey: string | null;
  stageFrameKey: string | null;
  chatNameColor: string;
  chatTextColor: string;
  welcomeLine: string;
}
type PimpRoomRow = typeof schema.pimpRooms.$inferSelect;

function parseStringArray(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function profileDraftSetup(row: PimpRoomRow): PimpProfileSetup {
  return {
    bgKey: row.profileBgKey,
    bannerKey: row.profileBannerKey,
    decalKeys: parseStringArray(row.profileDecalKeys),
    accentColor: row.profileAccentColor,
    sectionOrder: parseStringArray(row.profileSectionOrder),
    songTrackId: row.profileSongTrackId,
    tipPhotoKey: row.profileTipPhotoKey,
    frameKey: row.profileFrameKey,
    nameStyle: row.profileNameStyle,
  };
}
function stationDraftSetup(row: PimpRoomRow): PimpStationSetup {
  return {
    bgKey: row.stationBgKey,
    bannerKey: row.stationBannerKey,
    alertGraphicKey: row.alertGraphicKey,
    stingKey: row.stingAudioKey,
    stageFrameKey: row.stationStageFrameKey,
    chatNameColor: row.chatNameColor,
    chatTextColor: row.chatTextColor,
    welcomeLine: row.welcomeLine,
  };
}
function parseProfileLive(raw: string | null): PimpProfileSetup | null {
  if (!raw) return null;
  try {
    const p = JSON.parse(raw) as Partial<PimpProfileSetup>;
    return {
      bgKey: typeof p.bgKey === "string" ? p.bgKey : null,
      bannerKey: typeof p.bannerKey === "string" ? p.bannerKey : null,
      decalKeys: Array.isArray(p.decalKeys) ? p.decalKeys.filter((x): x is string => typeof x === "string") : [],
      accentColor: typeof p.accentColor === "string" ? p.accentColor : "",
      sectionOrder: Array.isArray(p.sectionOrder) ? p.sectionOrder.filter((x): x is string => typeof x === "string") : [],
      songTrackId: typeof p.songTrackId === "number" ? p.songTrackId : null,
      tipPhotoKey: typeof p.tipPhotoKey === "string" ? p.tipPhotoKey : null,
      frameKey: typeof p.frameKey === "string" ? p.frameKey : null,
      nameStyle: p.nameStyle === "graffiti" || p.nameStyle === "chrome" || p.nameStyle === "fire" ? p.nameStyle : "",
    };
  } catch {
    return null;
  }
}
function parseStationLive(raw: string | null): PimpStationSetup | null {
  if (!raw) return null;
  try {
    const p = JSON.parse(raw) as Partial<PimpStationSetup>;
    return {
      bgKey: typeof p.bgKey === "string" ? p.bgKey : null,
      bannerKey: typeof p.bannerKey === "string" ? p.bannerKey : null,
      alertGraphicKey: typeof p.alertGraphicKey === "string" ? p.alertGraphicKey : null,
      stingKey: typeof p.stingKey === "string" ? p.stingKey : null,
      stageFrameKey: typeof p.stageFrameKey === "string" ? p.stageFrameKey : null,
      chatNameColor: typeof p.chatNameColor === "string" ? p.chatNameColor : "",
      chatTextColor: typeof p.chatTextColor === "string" ? p.chatTextColor : "",
      welcomeLine: typeof p.welcomeLine === "string" ? p.welcomeLine : "",
    };
  } catch {
    return null;
  }
}

function hasProfileDraftContent(s: PimpProfileSetup): boolean {
  return s.bgKey != null || s.bannerKey != null || s.decalKeys.length > 0 || s.accentColor !== "" || s.sectionOrder.length > 0 || s.songTrackId != null || s.tipPhotoKey != null || s.frameKey != null || s.nameStyle !== "";
}
function hasStationDraftContent(s: PimpStationSetup): boolean {
  return s.bgKey != null || s.bannerKey != null || s.alertGraphicKey != null || s.stingKey != null || s.stageFrameKey != null || s.chatNameColor !== "" || s.chatTextColor !== "" || s.welcomeLine !== "";
}

/** Gets the artist's Pimp My Room row, creating the empty workshop on first use. */
async function getOrCreatePimpRoom(db: Db, artistId: number): Promise<PimpRoomRow> {
  const rows = await db.select().from(schema.pimpRooms).where(eq(schema.pimpRooms.artistId, artistId)).limit(1);
  if (rows[0]) return rows[0];
  const [row] = await db.insert(schema.pimpRooms).values({ artistId }).returning();
  if (!row) throw new Error("getOrCreatePimpRoom: insert returned no rows");
  return row;
}

type PremiumSpotRow = typeof schema.premiumSpots.$inferSelect;
type PremiumSpotStatus = "queued" | "active" | "done" | "skipped";
interface PremiumSpotChainEntry {
  row: PremiumSpotRow;
  status: PremiumSpotStatus;
  startsAt: Date | null;
  endsAt: Date | null;
  /** 1 = on the front page now, 2 = next, …; 0 once the turn is over. */
  position: number;
}

/**
 * Settles the premium reel spot line — the Highlight chain's twin,
 * in its own line. Each claimed spot's 24 hours start at the later
 * of its own claim time and the end of the spot ahead of it. A spot
 * is valid only while its reel still exists (and is the artist's)
 * and the premium that granted its credit is still active; an
 * invalid spot settles to 'skipped' — sticky, no refund (a bundled
 * credit) — and never holds the line up. A spot that was already
 * live at the last settle and whose full day ran out is 'done'.
 */
async function settlePremiumSpots(
  db: Db,
  kindsByArtist: Map<number, Set<PremiumKind>>,
  shelfReelById: Map<number, typeof schema.reels.$inferSelect>,
  spotReelById: Map<number, typeof schema.premiumSpotReels.$inferSelect>,
): Promise<PremiumSpotChainEntry[]> {
  const rows = await db
    .select()
    .from(schema.premiumSpots)
    .orderBy(asc(schema.premiumSpots.createdAt), asc(schema.premiumSpots.id));
  const now = Date.now();
  const entries: PremiumSpotChainEntry[] = [];
  let cursor: number | null = null;
  for (const row of rows) {
    if (row.status === "done" || row.status === "skipped") {
      entries.push({ row, status: row.status, startsAt: row.startsAt, endsAt: row.endsAt, position: 0 });
      continue;
    }
    const reelOk =
      row.reelId != null
        ? shelfReelById.get(row.reelId)?.artistId === row.artistId
        : row.spotReelId != null
          ? spotReelById.get(row.spotReelId)?.artistId === row.artistId
          : false;
    const kind = row.kind === "host_premium" ? "host_premium" : "artist_premium";
    const premiumOk = kindsByArtist.get(row.artistId)?.has(kind) === true;
    const valid = reelOk && premiumOk;
    const claimedAt = row.createdAt.getTime();
    const start = Math.max(claimedAt, cursor ?? claimedAt);
    const end = start + PREMIUM_SPOT_DURATION_MS;
    if (!valid) {
      const status: PremiumSpotStatus = now >= end && row.status === "active" ? "done" : "skipped";
      await db
        .update(schema.premiumSpots)
        .set({ status, startsAt: new Date(start), endsAt: new Date(end) })
        .where(eq(schema.premiumSpots.id, row.id));
      entries.push({ row: { ...row, status }, status, startsAt: new Date(start), endsAt: new Date(end), position: 0 });
      continue;
    }
    cursor = end;
    const status: PremiumSpotStatus = now >= end ? "done" : now >= start ? "active" : "queued";
    if (row.status !== status || row.startsAt?.getTime() !== start || row.endsAt?.getTime() !== end) {
      await db
        .update(schema.premiumSpots)
        .set({ status, startsAt: new Date(start), endsAt: new Date(end) })
        .where(eq(schema.premiumSpots.id, row.id));
    }
    entries.push({ row: { ...row, status }, status, startsAt: new Date(start), endsAt: new Date(end), position: 0 });
  }
  let position = 0;
  for (const entry of entries) {
    if (entry.status === "active" || entry.status === "queued") entry.position = ++position;
  }
  return entries;
}

type HighlightRow = typeof schema.reelHighlights.$inferSelect;
type HighlightStatus = "queued" | "active" | "done" | "skipped";

interface HighlightChainEntry {
  row: HighlightRow;
  status: HighlightStatus;
  startsAt: Date | null;
  endsAt: Date | null;
  /** 1 = on the front page now, 2 = next, …; 0 once the turn is over. */
  position: number;
}

/**
 * Settles the Front-Page Highlight line and returns it in payment
 * order. The line is a chain derived from the paid rentals: each
 * valid rental's 24 hours start at the later of its own payment time
 * and the end of the rental ahead of it, so the current highlight is
 * a pure function of the timestamps — true at any read, with no
 * timer having to fire at the changeover moment. Settled windows and
 * statuses are written back to the rows, so the data itself shows
 * the line's state.
 *
 * A rental is valid only while its reel still exists and its owner's
 * Reel Shelf is live. An invalid rental cannot show: while its day
 * is still ahead or running it settles to 'skipped' — sticky, it
 * loses its place for good (no automatic refund; White decides
 * refunds by hand) — and it does not hold the line up: the rentals
 * behind it chain past it. One exception: a rental that was already
 * live at the last settle and whose full day has since run out is
 * 'done', not 'skipped' — it got its day. Refunded rentals never
 * enter the chain at all.
 */
async function settleReelHighlights(
  db: Db,
  shelfLiveArtistIds: Set<number>,
  reelById: Map<number, typeof schema.reels.$inferSelect>,
): Promise<HighlightChainEntry[]> {
  const rows = await db
    .select()
    .from(schema.reelHighlights)
    .where(inArray(schema.reelHighlights.paymentStatus, ["paid", "ledger"]))
    .orderBy(asc(schema.reelHighlights.createdAt), asc(schema.reelHighlights.id));
  const now = Date.now();
  const entries: HighlightChainEntry[] = [];
  let cursor: number | null = null; // end of the last valid rental in the chain
  for (const row of rows) {
    if (row.status === "done" || row.status === "skipped") {
      // Final states never re-enter the chain.
      entries.push({ row, status: row.status, startsAt: row.startsAt, endsAt: row.endsAt, position: 0 });
      continue;
    }
    const reel = reelById.get(row.reelId);
    const valid = reel != null && reel.artistId === row.artistId && shelfLiveArtistIds.has(row.artistId);
    const paidAt = row.createdAt.getTime();
    const start = Math.max(paidAt, cursor ?? paidAt);
    const end = start + HIGHLIGHT_DURATION_MS;
    if (!valid) {
      const status: HighlightStatus = now >= end && row.status === "active" ? "done" : "skipped";
      await db
        .update(schema.reelHighlights)
        .set({ status, startsAt: new Date(start), endsAt: new Date(end) })
        .where(eq(schema.reelHighlights.id, row.id));
      entries.push({ row: { ...row, status }, status, startsAt: new Date(start), endsAt: new Date(end), position: 0 });
      continue; // a skipped rental never holds the line up
    }
    cursor = end;
    const status: HighlightStatus = now >= end ? "done" : now >= start ? "active" : "queued";
    if (row.status !== status || row.startsAt?.getTime() !== start || row.endsAt?.getTime() !== end) {
      await db
        .update(schema.reelHighlights)
        .set({ status, startsAt: new Date(start), endsAt: new Date(end) })
        .where(eq(schema.reelHighlights.id, row.id));
    }
    entries.push({ row: { ...row, status }, status, startsAt: new Date(start), endsAt: new Date(end), position: 0 });
  }
  let position = 0;
  for (const entry of entries) {
    if (entry.status === "active" || entry.status === "queued") entry.position = ++position;
  }
  return entries;
}

type TrackRow = typeof schema.tracks.$inferSelect;
type BattleRow = typeof schema.battles.$inferSelect;
type BattleResultRow = typeof schema.battleResults.$inferSelect;
// "Called it" — the signed-in members who voted for the winning song
// in the decided round, in the order they voted. Only logged-in votes
// carry a name (voteBattle records the account display name; guest
// votes carry none), so guests count toward the score but are never
// named. Deduped by name so a legacy double-row can't list anyone
// twice.
async function calledItNamesFor(
  db: Db,
  battleId: number,
  round: number,
  winnerTrackId: number,
): Promise<string[]> {
  const votes = await db
    .select()
    .from(schema.battleVotes)
    .where(and(eq(schema.battleVotes.battleId, battleId), eq(schema.battleVotes.round, round)))
    .orderBy(asc(schema.battleVotes.id));
  const names: string[] = [];
  const seen = new Set<string>();
  for (const v of votes) {
    if (v.trackId !== winnerTrackId) continue;
    const name = v.voterName.trim();
    if (!name) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    names.push(name);
  }
  return names;
}

// Reads a crown row's snapshotted "Called it" names back out of
// their JSON column. A corrupt value reads as no names, never a crash.
function parseCalledItNames(raw: string): string[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

// Writes a decided battle to the record: the Battle History row AND
// the Crown Board row, in the same pass — the crown is the durable
// record (battles rotate immediately, so past champions can never be
// re-derived from live battle state), and its "Called it" names are
// snapshotted here, at crown time, so later account changes or
// deletions can't rewrite the board. Returns the history row.
async function recordBattleCrown(
  db: Db,
  battle: BattleRow,
  winnerTrack: TrackRow,
  loserTrack: TrackRow,
  winnerVotes: number,
  loserVotes: number,
  artistNameOf: (artistId: number) => string,
): Promise<BattleResultRow> {
  const [result] = await db
    .insert(schema.battleResults)
    .values({
      genre: battle.genre,
      winnerTrackId: winnerTrack.id,
      loserTrackId: loserTrack.id,
      winnerTitle: winnerTrack.title,
      winnerArtistName: artistNameOf(winnerTrack.artistId),
      loserTitle: loserTrack.title,
      loserArtistName: artistNameOf(loserTrack.artistId),
      winnerVotes,
      loserVotes,
    })
    .returning();
  const calledIt = await calledItNamesFor(db, battle.id, battle.round, winnerTrack.id);
  await db.insert(schema.battleCrowns).values({
    battleResultId: result ? result.id : null,
    battleId: battle.id,
    genre: battle.genre,
    round: battle.round,
    winnerTrackId: winnerTrack.id,
    winnerArtistId: winnerTrack.artistId,
    winnerTitle: winnerTrack.title,
    winnerArtistName: artistNameOf(winnerTrack.artistId),
    loserTrackId: loserTrack.id,
    loserTitle: loserTrack.title,
    loserArtistName: artistNameOf(loserTrack.artistId),
    winnerVotes,
    loserVotes,
    calledItNames: JSON.stringify(calledIt),
  });
  return result!;
}

// Battle of the Songs — king of the hill, one battle per genre category.
// The champion defends against a challenger; listeners vote, first side to
// BATTLE_VOTE_GOAL wins, and the winner stays champion to face the next song.
// The next challenger is the track in the category that has fought the fewest
// battles (so every song gets its shot), then the most played, then oldest in.
function pickBattleChallenger(
  genreTracks: TrackRow[],
  championTrackId: number,
  results: BattleResultRow[],
): TrackRow | null {
  const candidates = genreTracks.filter((t) => t.id !== championTrackId);
  if (candidates.length === 0) return null;
  const appearances = new Map<number, number>();
  for (const r of results) {
    if (r.winnerTrackId != null) appearances.set(r.winnerTrackId, (appearances.get(r.winnerTrackId) ?? 0) + 1);
    if (r.loserTrackId != null) appearances.set(r.loserTrackId, (appearances.get(r.loserTrackId) ?? 0) + 1);
  }
  const sorted = [...candidates].sort(
    (a, b) =>
      (appearances.get(a.id) ?? 0) - (appearances.get(b.id) ?? 0) ||
      b.plays - a.plays ||
      a.id - b.id,
  );
  return sorted[0] ?? null;
}

// Keeps every genre's battle in step with the tracks that actually exist:
// creates a battle when a category reaches two songs, repairs one when its
// champion or challenger was removed, and parks it as "waiting" when a
// category drops below two songs. Runs inside loadPlatform so the Battles
// tab is always showing a real, current matchup.
async function syncBattles(db: Db, trackRows: TrackRow[], resultRows: BattleResultRow[]): Promise<BattleRow[]> {
  const battleRows = await db.select().from(schema.battles).orderBy(asc(schema.battles.id));
  const byGenre = new Map<string, BattleRow>();
  for (const b of battleRows) byGenre.set(b.genre, b);

  const genres = new Map<string, TrackRow[]>();
  for (const t of trackRows) {
    const g = t.genre || "Other";
    const list = genres.get(g) ?? [];
    list.push(t);
    genres.set(g, list);
  }

  const out: BattleRow[] = [];
  for (const [genre, allGenreTracks] of genres) {
    // Battles are opt-in per song: only tracks whose artist turned
    // battles on for them fight. Songs not opted in are left out of the
    // eligible list, but the genre is still visited so a stale battle
    // row gets parked as waiting instead of lingering.
    const genreTracks = allGenreTracks.filter((t) => t.battleOptIn === 1);
    const results = resultRows.filter((r) => r.genre === genre);
    const ranked = [...genreTracks].sort((a, b) => b.plays - a.plays || a.id - b.id);
    let battle = byGenre.get(genre) ?? null;

    if (!battle) {
      const champion = ranked[0];
      if (!champion) continue;
      const challenger = genreTracks.length >= 2 ? pickBattleChallenger(genreTracks, champion.id, results) : null;
      const [row] = await db
        .insert(schema.battles)
        .values({
          genre,
          championTrackId: champion.id,
          challengerTrackId: challenger ? challenger.id : null,
          championVotes: 0,
          challengerVotes: 0,
          round: 1,
          status: challenger ? "active" : "waiting",
        })
        .returning();
      if (row) out.push(row);
      continue;
    }

    const trackIds = new Set(genreTracks.map((t) => t.id));
    let championId = battle.championTrackId != null && trackIds.has(battle.championTrackId) ? battle.championTrackId : null;
    let challengerId = battle.challengerTrackId != null && trackIds.has(battle.challengerTrackId) ? battle.challengerTrackId : null;
    if (challengerId != null && challengerId === championId) challengerId = null;
    let resetVotes = false;
    if (championId == null) {
      // Champion is gone: the challenger takes the crown, else the top song.
      championId = challengerId ?? ranked[0]?.id ?? null;
      challengerId = null;
      resetVotes = true;
    }
    if (championId != null && challengerId == null && genreTracks.length >= 2) {
      const next = pickBattleChallenger(genreTracks, championId, results);
      challengerId = next ? next.id : null;
      if (challengerId != null && battle.status !== "active") resetVotes = true;
    }
    const status: "active" | "waiting" = championId != null && challengerId != null ? "active" : "waiting";
    // Either side changing means a new matchup — the old votes don't carry over.
    if (championId !== battle.championTrackId || challengerId !== battle.challengerTrackId) resetVotes = true;
    const changed =
      championId !== battle.championTrackId ||
      challengerId !== battle.challengerTrackId ||
      status !== battle.status ||
      resetVotes;
    if (changed) {
      if (resetVotes) {
        // Only the outgoing matchup's votes go: votes from earlier rounds are
        // history (a decided win keeps them), and an ended matchup's votes
        // stay on the record. The round bump in voteBattle / removeFromBattle
        // already scopes old votes out of the one-vote-per-matchup check.
        await db
          .delete(schema.battleVotes)
          .where(and(eq(schema.battleVotes.battleId, battle.id), eq(schema.battleVotes.round, battle.round)));
      }
      await db
        .update(schema.battles)
        .set({
          championTrackId: championId,
          challengerTrackId: challengerId,
          status,
          ...(resetVotes ? { championVotes: 0, challengerVotes: 0 } : {}),
        })
        .where(eq(schema.battles.id, battle.id));
      battle = {
        ...battle,
        championTrackId: championId,
        challengerTrackId: challengerId,
        status,
        ...(resetVotes ? { championVotes: 0, challengerVotes: 0 } : {}),
      };
    }
    out.push(battle);
  }

  // Settle pass (White, 2026-12-20): a battle ALWAYS runs, and a
  // decided battle never sits idle. The race is first to
  // BATTLE_VOTE_GOAL now — a matchup carried over from the old
  // first-to-50 race can already be past the new line, so any active
  // battle at or over the goal is crowned HERE, in the same pass that
  // keeps battles in step: the crown is recorded and the next
  // opted-in challenger rotates in immediately, no gap, no manual
  // step, no waiting on a vote or a page load to start the next
  // fight. (A vote that reaches the goal still crowns inside
  // voteBattle itself; this pass catches every other path.) Both
  // sides past the line: the higher score wins; a tie goes to the
  // champion — the crown stays unless it's taken.
  const overGoal = out.filter(
    (b) =>
      b.status === "active" &&
      b.championTrackId != null &&
      b.challengerTrackId != null &&
      (b.championVotes >= BATTLE_VOTE_GOAL || b.challengerVotes >= BATTLE_VOTE_GOAL),
  );
  if (overGoal.length > 0) {
    const artistRows = await db.select().from(schema.artists);
    const artistNameOf = (artistId: number) => artistRows.find((a) => a.id === artistId)?.name ?? "Unknown artist";
    const trackById = new Map(trackRows.map((t) => [t.id, t]));
    const results = [...resultRows];
    for (const battle of overGoal) {
      const championTrack = trackById.get(battle.championTrackId!);
      const challengerTrack = trackById.get(battle.challengerTrackId!);
      if (!championTrack || !challengerTrack) continue;
      const championWins = battle.championVotes >= battle.challengerVotes;
      const winnerTrack = championWins ? championTrack : challengerTrack;
      const loserTrack = championWins ? challengerTrack : championTrack;
      const winnerVotes = championWins ? battle.championVotes : battle.challengerVotes;
      const loserVotes = championWins ? battle.challengerVotes : battle.championVotes;
      const result = await recordBattleCrown(db, battle, winnerTrack, loserTrack, winnerVotes, loserVotes, artistNameOf);
      results.push(result);
      const genreTracks = trackRows.filter((t) => (t.genre || "Other") === battle.genre && t.battleOptIn === 1);
      const nextChallenger = pickBattleChallenger(genreTracks, winnerTrack.id, results.filter((r) => r.genre === battle.genre));
      const status: "active" | "waiting" = nextChallenger ? "active" : "waiting";
      await db
        .update(schema.battles)
        .set({
          championTrackId: winnerTrack.id,
          challengerTrackId: nextChallenger ? nextChallenger.id : null,
          championVotes: 0,
          challengerVotes: 0,
          round: battle.round + 1,
          status,
        })
        .where(eq(schema.battles.id, battle.id));
      battle.championTrackId = winnerTrack.id;
      battle.challengerTrackId = nextChallenger ? nextChallenger.id : null;
      battle.championVotes = 0;
      battle.challengerVotes = 0;
      battle.round = battle.round + 1;
      battle.status = status;
    }
  }
  return out;
}

// Pulls a song out of its Battle of the Songs matchup — the shared ending
// used by removeFromBattle and by turning a song's Battles toggle off.
// 1. Marks the song out of battles (battleOptIn 0, battleOptOut 1) so
// syncBattles never puts it back in as champion or challenger. The track
// itself stays on the platform. 2. Records the ended matchup in Battle
// History as ended (outcome "withdrawn"), never a win. 3. Ends the
// matchup: challenger removed, the champion keeps the crown and waits;
// champion removed, the challenger does NOT auto-promote — both sides
// clear and the category has no champion until the next load re-forms the
// battle from the remaining songs. The round bumps so the ended matchup's
// votes stay on the record and can't block votes in the next matchup;
// nothing is deleted.
async function withdrawTrackFromBattle(
  db: Db,
  battle: BattleRow,
  removedTrack: TrackRow,
  otherTrack: TrackRow | undefined,
  artistNameOf: (artistId: number) => string,
  isChampion: boolean,
): Promise<void> {
  await db.update(schema.tracks).set({ battleOptIn: 0, battleOptOut: 1 }).where(eq(schema.tracks.id, removedTrack.id));
  await db.insert(schema.battleResults).values({
    genre: battle.genre,
    winnerTrackId: otherTrack ? otherTrack.id : null,
    loserTrackId: removedTrack.id,
    winnerTitle: otherTrack ? otherTrack.title : "",
    winnerArtistName: otherTrack ? artistNameOf(otherTrack.artistId) : "",
    loserTitle: removedTrack.title,
    loserArtistName: artistNameOf(removedTrack.artistId),
    winnerVotes: isChampion ? battle.challengerVotes : battle.championVotes,
    loserVotes: isChampion ? battle.championVotes : battle.challengerVotes,
    outcome: "withdrawn",
  });
  await db
    .update(schema.battles)
    .set({
      championTrackId: isChampion ? null : battle.championTrackId,
      challengerTrackId: null,
      championVotes: 0,
      challengerVotes: 0,
      round: battle.round + 1,
      status: "waiting",
    })
    .where(eq(schema.battles.id, battle.id));
}

// Caller identity — the same key battles, saved songs, queue entries and
// spend are all bound to. A logged-in caller is tied to their account;
// a logged-out caller is tied to the per-browser id their browser sends.
// Either way it's one identity per listener, and the key itself never
// leaves the server.
function callerIdentity(ctx: Ctx, voterKey?: string | null): string | null {
  if (ctx.user) return `user:${ctx.user.id}`;
  const key = (voterKey ?? "").trim();
  return key ? `anon:${key}` : null;
}

// Battle watchdog (White, 2026-12-28): voteBattle reports a caught
// attempt here — a repeat vote in a matchup, or a vote with no human
// box ticked. One flag per browser + matchup + kind per 6 hours, so a
// stubborn repeater leaves one row, not a flood. The founder reads the
// flags in the Battle Watchdog list on the Battles tab.
const BATTLE_WATCHDOG_FLAG_WINDOW_MS = 6 * 60 * 60 * 1000;
async function flagBattleWatchdog(
  db: Db,
  flag: { battleId: number; round: number; kind: string; voterKey: string; browserKey: string },
): Promise<void> {
  const since = new Date(Date.now() - BATTLE_WATCHDOG_FLAG_WINDOW_MS);
  const existing = await db
    .select()
    .from(schema.battleWatchdogFlags)
    .where(
      and(
        eq(schema.battleWatchdogFlags.battleId, flag.battleId),
        eq(schema.battleWatchdogFlags.round, flag.round),
        eq(schema.battleWatchdogFlags.kind, flag.kind),
        eq(schema.battleWatchdogFlags.browserKey, flag.browserKey),
      ),
    );
  if (existing.some((f) => f.createdAt >= since)) return;
  await db.insert(schema.battleWatchdogFlags).values(flag);
}

// ---- Fire / Cold weekly ratings (White, 2026-12-16) ----
// While a song plays, listeners tap FIRE or COLD — in a live station
// queue or in their own player anywhere a song plays (White,
// 2026-12-18: guests listen, vote and rate free; everything else
// needs an account). One rating per listener per song per week,
// changeable. The week runs Monday to
// Sunday, America/Chicago time; week_key is that Monday's date there.
// When a week ends: its coldest song is boosted free in ALL hosts'
// queues for 24 hours ("COLDEST OF THE WEEK — SHOW LOVE", must-play,
// no charge — always show love), and its hottest song carries the
// plain-text HOTTEST OF THE WEEK badge for the week that follows.
const RATING_TIME_ZONE = "America/Chicago";

function chicagoDateParts(now: Date): { year: number; month: number; day: number; weekday: number } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: RATING_TIME_ZONE,
    year: "numeric",
    month: "numeric",
    day: "numeric",
    weekday: "short",
  }).formatToParts(now);
  const get = (type: string) => parts.find((x) => x.type === type)?.value ?? "";
  const weekdays: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return {
    year: Number(get("year")),
    month: Number(get("month")),
    day: Number(get("day")),
    weekday: weekdays[get("weekday")] ?? 1,
  };
}

function weekKeyFromParts(year: number, month: number, day: number): string {
  const mm = String(month).padStart(2, "0");
  const dd = String(day).padStart(2, "0");
  return `${year}-${mm}-${dd}`;
}

// Monday of the week `now` falls in, as a Chicago calendar date.
function chicagoWeekKey(now: Date = new Date()): string {
  const { year, month, day, weekday } = chicagoDateParts(now);
  const sinceMonday = (weekday + 6) % 7;
  const monday = new Date(Date.UTC(year, month - 1, day - sinceMonday));
  return weekKeyFromParts(monday.getUTCFullYear(), monday.getUTCMonth() + 1, monday.getUTCDate());
}

function shiftWeekKey(weekKey: string, weeks: number): string {
  const [y, m, d] = weekKey.split("-").map(Number);
  const date = new Date(Date.UTC(y!, m! - 1, d! + weeks * 7));
  return weekKeyFromParts(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
}

// The UTC instant of midnight in Chicago on a calendar date (DST-safe:
// guess UTC midnight, read what Chicago clock that lands on, adjust).
function chicagoMidnightUtc(weekKey: string): Date {
  const [y, m, d] = weekKey.split("-").map(Number);
  let guess = Date.UTC(y!, m! - 1, d!);
  for (let i = 0; i < 3; i++) {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: RATING_TIME_ZONE,
      year: "numeric", month: "numeric", day: "numeric",
      hour: "numeric", minute: "numeric", second: "numeric", hourCycle: "h23",
    }).formatToParts(new Date(guess));
    const get = (type: string) => Number(parts.find((x) => x.type === type)?.value ?? "0");
    const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
    const diff = Date.UTC(y!, m! - 1, d!) - asUtc;
    if (diff === 0) break;
    guess += diff;
  }
  return new Date(guess);
}

type WeeklyRatingCounts = { fire: number; cold: number };

function ratingCountsByTrack(rows: { trackId: number; rating: string }[]): Map<number, WeeklyRatingCounts> {
  const map = new Map<number, WeeklyRatingCounts>();
  for (const r of rows) {
    const entry = map.get(r.trackId) ?? { fire: 0, cold: 0 };
    if (r.rating === "fire") entry.fire += 1;
    else if (r.rating === "cold") entry.cold += 1;
    map.set(r.trackId, entry);
  }
  return map;
}

// Hottest = most FIRE (tie: higher net, then most plays).
// Coldest = most COLD (tie: lower net, then most plays — the song
// people actually heard and still called cold gets the love).
function pickWeeklyWinner(
  counts: Map<number, WeeklyRatingCounts>,
  publicTracks: { id: number; plays: number }[],
  kind: "hottest" | "coldest",
): number | null {
  const playsById = new Map(publicTracks.map((t) => [t.id, t.plays]));
  const candidates = [...counts.entries()]
    .filter(([trackId, c]) => playsById.has(trackId) && (kind === "hottest" ? c.fire > 0 : c.cold > 0))
    .sort(([aId, a], [bId, b]) => {
      if (kind === "hottest") {
        return b.fire - a.fire || (b.fire - b.cold) - (a.fire - a.cold) || (playsById.get(bId) ?? 0) - (playsById.get(aId) ?? 0) || aId - bId;
      }
      return b.cold - a.cold || (a.fire - a.cold) - (b.fire - b.cold) || (playsById.get(bId) ?? 0) - (playsById.get(aId) ?? 0) || aId - bId;
    });
  return candidates[0]?.[0] ?? null;
}

// Puts the coldest song at the front of one host's queue, must-play
// and labeled, free. Live host: front of the unplayed line (or the
// current item gets the label if it's already playing). Offline
// host: waiting submission for their next show, same label. Already
// queued/waiting/played this window = never duplicated.
async function enqueueColdestBoostForHost(
  db: Db,
  hostArtistId: number,
  trackId: number,
  windowStart: Date,
): Promise<boolean> {
  const sessions = await db
    .select()
    .from(schema.liveSessions)
    .where(eq(schema.liveSessions.hostArtistId, hostArtistId))
    .orderBy(desc(schema.liveSessions.id));
  const sessionIds = new Set(sessions.map((x) => x.id));
  const allItems = await db.select().from(schema.liveQueueItems);
  const hostItems = allItems.filter((i) => sessionIds.has(i.sessionId) && i.trackId === trackId && i.isColdestBoost === 1 && i.createdAt >= windowStart);
  if (hostItems.some((i) => i.played === 1)) return false;
  const live = sessions.find((x) => x.status === "live") ?? null;
  if (live) {
    const items = allItems.filter((i) => i.sessionId === live.id);
    const current = items.find((i) => i.id === live.currentQueueItemId) ?? null;
    if (current && current.trackId === trackId) {
      if (current.isColdestBoost !== 1) {
        await db.update(schema.liveQueueItems).set({ isColdestBoost: 1, isSubmission: 1 }).where(eq(schema.liveQueueItems.id, current.id));
        return true;
      }
      return false;
    }
    const unplayed = items.filter((i) => i.played !== 1 && i.id !== live.currentQueueItemId);
    const frontOrder = (unplayed.length > 0 ? Math.min(...unplayed.map((i) => i.sortOrder)) : items.length) - 1;
    const existing = unplayed.find((i) => i.trackId === trackId);
    if (existing) {
      if (existing.isColdestBoost === 1 && existing.sortOrder === frontOrder) return false;
      await db
        .update(schema.liveQueueItems)
        .set({ sortOrder: frontOrder, isSubmission: 1, isColdestBoost: 1, submittedBy: "The Majik Room" })
        .where(eq(schema.liveQueueItems.id, existing.id));
      return true;
    }
    await db.insert(schema.liveQueueItems).values({
      sessionId: live.id,
      trackId,
      sortOrder: frontOrder,
      played: 0,
      submittedBy: "The Majik Room",
      isSubmission: 1,
      isColdestBoost: 1,
    });
    return true;
  }
  const waiting = await db
    .select()
    .from(schema.offlineSubmissions)
    .where(and(eq(schema.offlineSubmissions.hostArtistId, hostArtistId), eq(schema.offlineSubmissions.trackId, trackId)));
  const open = waiting.find((w) => w.status === "pending" || w.status === "queued");
  if (open) {
    if (open.isColdestBoost === 1) return false;
    await db.update(schema.offlineSubmissions).set({ isColdestBoost: 1 }).where(eq(schema.offlineSubmissions.id, open.id));
    return true;
  }
  await db.insert(schema.offlineSubmissions).values({
    hostArtistId,
    trackId,
    submittedBy: "The Majik Room",
    isColdestBoost: 1,
    status: "pending",
  });
  return true;
}

// Week rollover determination, run by the server timer: last week's
// coldest song gets its free 24-hour boost in every host queue, and
// last week's hottest earns the badge for this week. Each runs once
// per rated week (unique week_key); while the boost window is open,
// hosts who join or go live still get the song queued. Returns true
// when anything changed (so the caller can drop the platform cache).
export async function ensureWeeklyWinners(ctx: Ctx, now: Date = new Date()): Promise<boolean> {
  const db = ctx.db<typeof schema>();
  const currentWeek = chicagoWeekKey(now);
  const ratedWeek = shiftWeekKey(currentWeek, -1);
  let changed = false;

  const ratingRows = await db
    .select()
    .from(schema.trackRatings)
    .where(eq(schema.trackRatings.weekKey, ratedWeek));
  if (ratingRows.length === 0) return false;
  const trackRows = await db.select().from(schema.tracks);
  const publicTracks = trackRows.filter((t) => t.profileOnly !== 1);
  const counts = ratingCountsByTrack(ratingRows);

  // Hottest badge for this week.
  const hottestId = pickWeeklyWinner(counts, publicTracks, "hottest");
  if (hottestId != null) {
    const existing = await db
      .select()
      .from(schema.weeklyHottestWinners)
      .where(eq(schema.weeklyHottestWinners.weekKey, ratedWeek))
      .limit(1);
    if (existing.length === 0) {
      await db.insert(schema.weeklyHottestWinners).values({
        weekKey: ratedWeek,
        trackId: hottestId,
        badgeStartsAt: chicagoMidnightUtc(currentWeek),
        badgeEndsAt: chicagoMidnightUtc(shiftWeekKey(currentWeek, 1)),
      });
      changed = true;
    }
  }

  // Coldest boost: 24 hours from determination (the timer runs every
  // few seconds, so in practice Monday midnight Chicago to Tuesday).
  const coldestId = pickWeeklyWinner(counts, publicTracks, "coldest");
  if (coldestId == null) return changed;
  let boostRows = await db
    .select()
    .from(schema.weeklyColdestBoosts)
    .where(eq(schema.weeklyColdestBoosts.weekKey, ratedWeek))
    .limit(1);
  if (boostRows.length === 0) {
    const [row] = await db
      .insert(schema.weeklyColdestBoosts)
      .values({
        weekKey: ratedWeek,
        trackId: coldestId,
        startsAt: now,
        endsAt: new Date(now.getTime() + 24 * 60 * 60 * 1000),
      })
      .returning();
    if (row) boostRows = [row];
    changed = true;
  }
  const boost = boostRows[0];
  if (!boost || now >= boost.endsAt) return changed;
  const artistRows = await db.select().from(schema.artists);
  const hosts = artistRows.filter((a) => a.isHost === 1 || a.isFounder === 1);
  for (const host of hosts) {
    if (await enqueueColdestBoostForHost(db, host.id, boost.trackId, boost.startsAt)) changed = true;
  }
  return changed;
}

// Names a logged-in caller owns for rows written before owner keys
// existed: their account display name and their artist profile name,
// lowercased. A legacy listener row carries only a typed name, so it
// comes back only to the logged-in account that owns that name — never
// to a logged-out caller who merely knows it.
async function legacyOwnedNames(ctx: Ctx): Promise<Set<string>> {
  const names = new Set<string>();
  if (!ctx.user) return names;
  names.add(ctx.user.displayName.trim().toLowerCase());
  if (ctx.user.artistId != null) {
    const rows = await ctx.db<typeof schema>().select().from(schema.artists).where(eq(schema.artists.id, ctx.user.artistId)).limit(1);
    if (rows[0]) names.add(rows[0].name.trim().toLowerCase());
  }
  return names;
}

// A listener row belongs to the caller when its owner key is the caller's
// browser/account identity, or — for rows written before owner keys
// existed — when the caller is logged in as the account that owns the
// name on the row.
function ownsListenerRow(identity: string | null, legacyNames: Set<string>, ownerKey: string | null, name: string): boolean {
  if (ownerKey != null) return identity != null && ownerKey === identity;
  return legacyNames.has(name.trim().toLowerCase());
}

type FreeHostMonthRow = typeof schema.hostFreeMonths.$inferSelect;

// Settles free host months that have run out. Runs at the top of
// loadPlatform, the same way syncBattles keeps battles in step: a grant
// whose month has ended flips to 'expired', and the artist moves onto the
// normal $2.99/mo Host plan (recorded as pending until Stripe is
// connected, same as any host signup) — the host badge stays on. Returns
// the grant rows as they stand after settling, so the response never
// shows a spent month as live.
async function settleExpiredFreeHostMonths(db: Db): Promise<FreeHostMonthRow[]> {
  const grants = await db.select().from(schema.hostFreeMonths).orderBy(desc(schema.hostFreeMonths.id));
  const now = new Date();
  for (const g of grants) {
    if (g.status !== "active" || g.endsAt > now) continue;
    await db.update(schema.hostFreeMonths).set({ status: "expired" }).where(eq(schema.hostFreeMonths.id, g.id));
    g.status = "expired";
    const subs = await db.select().from(schema.hostSubscriptions).where(eq(schema.hostSubscriptions.artistId, g.artistId));
    if (subs.some((h) => h.status !== "cancelled")) continue;
    // A cancelled plan stays cancelled: expiry never resurrects a
    // pending subscription the artist already walked away from. The
    // free month simply ends and the host badge comes off (the founder
    // hosts regardless).
    if (subs.some((h) => h.status === "cancelled")) {
      // A live Host Premium keeps the room open on its own — the
      // free month ending never drops a premium host's badge.
      if (!(await artistKeepsHosting(db, g.artistId))) {
        await db.update(schema.artists).set({ isHost: 0 }).where(eq(schema.artists.id, g.artistId));
        await endLiveForArtist(db, g.artistId);
      }
      continue;
    }
    // Host Premium already covers this artist's room (superset of
    // Basic): no pending Basic row is queued behind the free month.
    // A live founder gift — of Host Premium, or of hosting itself —
    // covers the room the same way: nothing rolls onto a paid plan
    // while a gift is still running.
    const premiumRows = await db.select().from(schema.premiumSubscriptions).where(eq(schema.premiumSubscriptions.artistId, g.artistId));
    const giftRows = await founderGrantsFor(db, g.artistId);
    if (premiumKindsFromRows(premiumRows, g.artistId, giftRows).has("host_premium")) continue;
    if (giftRows.some((gr) => gr.kind === "host" && founderGrantIsLive(gr))) continue;
    const artistRows = await db.select().from(schema.artists).where(eq(schema.artists.id, g.artistId)).limit(1);
    const artist = artistRows[0];
    if (!artist) continue;
    const ownerRows = await db.select().from(schema.users).where(eq(schema.users.artistId, g.artistId)).limit(1);
    await db.insert(schema.hostSubscriptions).values({
      artistId: g.artistId,
      subscriberName: artist.name,
      email: ownerRows[0]?.email ?? "",
      stationName: artist.stationName,
      planName: "Host",
      priceCents: HOST_PRICE_CENTS,
      status: "pending_stripe",
    });
    await db.update(schema.artists).set({ isHost: 1, acceptOfflineSubmissions: 1 }).where(eq(schema.artists.id, g.artistId));
    await grantHostFreeBoosts(db, g.artistId);
    await ensurePrimaryStationFor(db, g.artistId);
  }
  return grants;
}

/**
 * Settles founder host gifts whose month has run out. Premium gifts
 * need no settle — their liveness is computed from endsAt at every
 * read. A host gift is different: granting it stamped the artist's
 * isHost flag on, so when the month ends with no other hosting door
 * open (no paid row, no free month, no newer gift, no Host Premium),
 * the badge comes off and any live session ends — the same landing
 * as a revoked gift. Runs at the top of loadPlatform beside the free
 * month settle; returns every grant row for the payload.
 */
async function settleExpiredFounderHostGrants(db: Db): Promise<FounderGrantRow[]> {
  const grants = await db.select().from(schema.founderGrants).orderBy(desc(schema.founderGrants.id));
  const now = new Date();
  const spentHostArtists = new Set<number>();
  for (const g of grants) {
    if (g.kind === "host" && g.revokedAt == null && g.endsAt <= now) spentHostArtists.add(g.artistId);
  }
  for (const artistId of spentHostArtists) {
    if (grants.some((g) => g.artistId === artistId && g.kind === "host" && founderGrantIsLive(g, now))) continue;
    if (await artistKeepsHosting(db, artistId)) continue;
    const freeMonths = await db.select().from(schema.hostFreeMonths).where(eq(schema.hostFreeMonths.artistId, artistId));
    if (freeMonths.some((g) => g.status === "active" && g.endsAt > now)) continue;
    const artistRows = await db.select().from(schema.artists).where(eq(schema.artists.id, artistId)).limit(1);
    if (artistRows[0]?.isHost === 1) {
      await db.update(schema.artists).set({ isHost: 0 }).where(eq(schema.artists.id, artistId));
      await endLiveForArtist(db, artistId);
    }
  }
  return grants;
}

// Newest-N slice of a full table load, identical to ORDER BY id DESC LIMIT n:
// ids are unique integers, so sorting by id desc and slicing reproduces the
// capped query exactly — without a second round-trip to the store.
function topByIdDesc<T extends { id: number }>(rows: T[], n: number): T[] {
  return [...rows].sort((a, b) => b.id - a.id).slice(0, n);
}

async function loadPlatform(ctx: Ctx, voterKey?: string): Promise<z.infer<typeof platformResponse>> {
  const db = ctx.db<typeof schema>();
  // Private listener data (saved songs, queue, spend totals) is bound to
  // the caller's browser/account identity, so knowing someone's display
  // name is never enough to read their rows.
  // Settle spent free months first, so host rows loaded below already
  // include the $2.99/mo plan a just-expired grant moves onto.
  const grantRows = await settleExpiredFreeHostMonths(db);
  // Founder gifts settle alongside: a host gift whose month ran out
  // drops the badge here (premium gifts are computed live at read).
  const founderGrantRows = await settleExpiredFounderHostGrants(db);
  // Artist Spotlight: the current pick is the one uncleared row.
  const spotlightRows = await db
    .select()
    .from(schema.artistSpotlights)
    .where(isNull(schema.artistSpotlights.clearedAt))
    .orderBy(desc(schema.artistSpotlights.id))
    .limit(1);
  const currentSpotlightRow = spotlightRows[0] ?? null;
  const artistRows = await db.select().from(schema.artists).orderBy(desc(schema.artists.isFounder), asc(schema.artists.id));
  const viewerArtistId = ctx.user?.artistId ?? null;
  const viewerIsFounder =
    viewerArtistId != null && artistRows.some((a) => a.id === viewerArtistId && a.isFounder === 1);
  // Tap-ins (White, 2026-12-30): the founder alone sees the running
  // total — for everyone else the payload carries null and the
  // table is never even counted.
  const tapInTotal = viewerIsFounder ? (await db.select().from(schema.tapIns)).length : null;
  // Host invites settle here, the same way free months do above: a
  // pending invite whose artist has become a host (paid plan confirmed
  // or free month granted — the invite itself never grants it) flips
  // to 'accepted', so the founder's list and the artist's card always
  // show the invite's true state.
  const inviteRows = await db.select().from(schema.hostInvites).orderBy(desc(schema.hostInvites.id));
  for (const inv of inviteRows) {
    if (inv.status !== "pending") continue;
    const invited = artistRows.find((a) => a.id === inv.artistId);
    if (invited && (invited.isHost === 1 || invited.isFounder === 1)) {
      await db.update(schema.hostInvites).set({ status: "accepted" }).where(eq(schema.hostInvites.id, inv.id));
      inv.status = "accepted";
    }
  }
  const trackRows = await db.select().from(schema.tracks).orderBy(desc(schema.tracks.id));
  // Listener profiles (White, 2027-01-01): every signed-up
  // listener's public profile rides the payload, and the viewer's
  // own profile is picked out of the same rows for the viewer
  // object below.
  const listenerAccountRows = await db.select().from(schema.listeners).orderBy(asc(schema.listeners.id));
  const listenerAccounts: z.infer<typeof listenerAccountOut>[] = await Promise.all(
    listenerAccountRows.map(async (l) => ({
      id: l.id,
      name: l.name,
      avatarUrl: l.avatarBlobKey ? await ctx.blobs.getUrl(l.avatarBlobKey) : null,
      bio: l.bio,
    })),
  );
  const viewerUserId = ctx.user?.id ?? null;
  const viewerListenerRow =
    viewerUserId != null && ctx.user?.artistId == null
      ? listenerAccountRows.find((l) => l.userId === viewerUserId) ?? null
      : null;
  const viewerListener: z.infer<typeof listenerAccountOut> | null = viewerListenerRow
    ? listenerAccounts.find((l) => l.id === viewerListenerRow.id) ?? null
    : null;
  // Each table is read once: the recent-N lists the response carries are
  // sliced out of the full load in memory, so a slow store is hit once per
  // table instead of twice (capped list + full load for totals/charts).
  // Full loads for every ledger/review table: the response caps are
  // applied AFTER filtering to the viewer (or to pending), so a busy
  // platform can never push an artist's own tips, subscription or the
  // founder's pending reports out of their own payload.
  const allTips = (await db.select().from(schema.tips)).filter((t) => t.paymentStatus !== "refunded");
  const hostRows = await db.select().from(schema.hostSubscriptions).orderBy(desc(schema.hostSubscriptions.id));
  // Reel Shelf: reels are served ONLY for artists whose shelf is
  // live right now — a lapse takes every reel down at once without
  // deleting a row, and a renewal brings them all back.
  const reelSubRows = await db.select().from(schema.reelSubscriptions).orderBy(desc(schema.reelSubscriptions.id));
  const reelRows = await db.select().from(schema.reels).orderBy(desc(schema.reels.id));
  const shelfLiveArtistIds = await activeShelfArtistIds(db, reelSubRows);
  const reels: z.infer<typeof reelOut>[] = [];
  for (const r of reelRows) {
    if (!shelfLiveArtistIds.has(r.artistId)) continue;
    reels.push({
      id: r.id,
      artistId: r.artistId,
      videoUrl: (await ctx.blobs.getUrl(r.videoBlobKey)) ?? "",
      durationSec: r.durationSec,
      createdAt: r.createdAt.toISOString(),
    });
  }
  // Front-Page Highlight: settle the rental line against the reels
  // and shelves just loaded (all reels, not only the served ones —
  // a missing reel is exactly what the settle has to see), so the
  // payload serves the rental that is truly current at this moment.
  const highlightChain = await settleReelHighlights(
    db,
    shelfLiveArtistIds,
    new Map(reelRows.map((r) => [r.id, r])),
  );
  // Premium (2026-12-20): subscription rows drive the verified badge
  // and both Pimp My Room surfaces; the spot line settles against
  // the premium state and both reel tables, exactly like the
  // Highlight line above. Pimp setups render only from the CONFIRMED
  // snapshot and only while the matching premium is live — a lapse
  // hides the look everywhere at once, deleting nothing.
  const premiumSubRows = await db.select().from(schema.premiumSubscriptions).orderBy(desc(schema.premiumSubscriptions.id));
  // Founder comp (White, 2026-12-20): the founder holds both
  // premiums free — no subscription rows, no Stripe. Settle this
  // month's founder drops first (ledgered, once per premium per
  // month), then carry both kinds for the founder in the map every
  // premium surface reads: badge, both pimp surfaces, top billing,
  // spot settle, the works.
  const founderArtistIds = artistRows.filter((a) => a.isFounder === 1).map((a) => a.id);
  await settleFounderPremiumDrops(db, founderArtistIds);
  // Founder gifts of a premium kind fold into the same map — a
  // gifted premium reads as on everywhere a paid one does.
  const premiumKinds = premiumKindsByArtist(premiumSubRows, founderGrantRows);
  for (const founderId of founderArtistIds) {
    premiumKinds.set(founderId, new Set<PremiumKind>(["artist_premium", "host_premium"]));
  }
  // Custom merch store door: which artists' doors are live right
  // now, from the rows already loaded (premium kinds, host rows,
  // founder grants) — the artist pass below serves storeUrl only
  // for these artists, and only when they saved a link.
  const storeDoorIds = storeDoorLiveArtistIds(artistRows, premiumKinds, hostRows, founderGrantRows);
  // Custom Requests access, from the same grant rows: the founder
  // plus every artist he has blessed with a live "custom" gift.
  const customAccessIds = customAccessArtistIds(artistRows, founderGrantRows);
  const pimpRoomRows = await db.select().from(schema.pimpRooms);
  const pimpRoomByArtist = new Map(pimpRoomRows.map((r) => [r.artistId, r]));
  const spotReelRows = await db.select().from(schema.premiumSpotReels).orderBy(desc(schema.premiumSpotReels.id));
  const premiumSpotChain = await settlePremiumSpots(
    db,
    premiumKinds,
    new Map(reelRows.map((r) => [r.id, r])),
    new Map(spotReelRows.map((r) => [r.id, r])),
  );
  const premiumCreditRows = await db.select().from(schema.premiumSpotCredits);
  // Resolves an artist's CONFIRMED profile setup to payload shape —
  // null unless Artist Premium is live for them right now.
  const pimpProfileFor = async (artistId: number): Promise<z.infer<typeof pimpProfileOut> | null> => {
    if (!premiumKinds.get(artistId)?.has("artist_premium")) return null;
    const room = pimpRoomByArtist.get(artistId);
    const live = room ? parseProfileLive(room.profileLiveJson) : null;
    if (!room || !live) return null;
    const decalUrls: string[] = [];
    for (const key of live.decalKeys) {
      const url = await ctx.blobs.getUrl(key);
      if (url) decalUrls.push(url);
    }
    return {
      backgroundUrl: live.bgKey ? await ctx.blobs.getUrl(live.bgKey) : null,
      bannerUrl: live.bannerKey ? await ctx.blobs.getUrl(live.bannerKey) : null,
      decalUrls,
      accentColor: live.accentColor,
      sectionOrder: live.sectionOrder,
      profileSongTrackId: live.songTrackId,
      tipPhotoUrl: live.tipPhotoKey ? await ctx.blobs.getUrl(live.tipPhotoKey) : null,
      profileFrameUrl: live.frameKey ? await ctx.blobs.getUrl(live.frameKey) : null,
      nameStyle: live.nameStyle === "graffiti" || live.nameStyle === "chrome" || live.nameStyle === "fire" ? live.nameStyle : null,
    };
  };
  const pimpStationFor = async (artistId: number): Promise<z.infer<typeof pimpStationOut> | null> => {
    if (!premiumKinds.get(artistId)?.has("host_premium")) return null;
    const room = pimpRoomByArtist.get(artistId);
    const live = room ? parseStationLive(room.stationLiveJson) : null;
    if (!room || !live) return null;
    return {
      backgroundUrl: live.bgKey ? await ctx.blobs.getUrl(live.bgKey) : null,
      bannerUrl: live.bannerKey ? await ctx.blobs.getUrl(live.bannerKey) : null,
      alertGraphicUrl: live.alertGraphicKey ? await ctx.blobs.getUrl(live.alertGraphicKey) : null,
      stingUrl: live.stingKey ? await ctx.blobs.getUrl(live.stingKey) : null,
      stageFrameUrl: live.stageFrameKey ? await ctx.blobs.getUrl(live.stageFrameKey) : null,
      chatNameColor: live.chatNameColor,
      chatTextColor: live.chatTextColor,
      welcomeLine: live.welcomeLine,
    };
  };
  const reportRows = await db.select().from(schema.reports).orderBy(desc(schema.reports.id));
  const communityReportRows = await db.select().from(schema.communityReports).orderBy(desc(schema.communityReports.id));
  const allBoosts = (await db.select().from(schema.boosts)).filter((b) => b.paymentStatus !== "refunded");
  const hostTierRows = await db.select().from(schema.hostBoostTiers).orderBy(asc(schema.hostBoostTiers.sortOrder), asc(schema.hostBoostTiers.amountCents));
  const photoRows = await db.select().from(schema.artistPhotos).orderBy(asc(schema.artistPhotos.sortOrder), asc(schema.artistPhotos.id));
  // My House member counts (White, 2027-01-01): one count per house
  // on every artist payload — the membership rows themselves and
  // the house chats never ride this payload (see getHouse).
  const houseMemberRows = await db.select().from(schema.houseMembers);
  const houseMemberCountByHouse = new Map<number, number>();
  for (const m of houseMemberRows) {
    houseMemberCountByHouse.set(m.houseArtistId, (houseMemberCountByHouse.get(m.houseArtistId) ?? 0) + 1);
  }
  const allComments = await db.select().from(schema.comments);
  const reactionRows = await db.select().from(schema.trackReactions);
  const rawFollows = await db.select().from(schema.follows);
  const shopProductRows = await db.select().from(schema.shopProducts).orderBy(desc(schema.shopProducts.id));
  const allShopOrders = (await db.select().from(schema.shopOrders)).filter((o) => o.paymentStatus !== "refunded");
  const allLiveSessionRows = await db.select().from(schema.liveSessions);
  const liveSessionRows = allLiveSessionRows.filter((s) => s.status === "live").sort((a, b) => b.id - a.id);
  // Stations: a session with no station stamped on it belongs to its
  // host's primary station (every session written before stations
  // existed, and external-mode bookkeeping).
  const stationRows = await db.select().from(schema.stations);
  const primaryStationIdByHost = new Map<number, number>();
  for (const st of stationRows) {
    if (st.isPrimary === 1) primaryStationIdByHost.set(st.hostArtistId, st.id);
  }
  const effSessionStationId = (s: { hostArtistId: number; stationId: number | null }): number | null =>
    s.stationId ?? primaryStationIdByHost.get(s.hostArtistId) ?? null;
  const liveSessionStationById = new Map(liveSessionRows.map((s) => [s.id, effSessionStationId(s)]));
  // ONE live state for every indicator: a station is on air when its
  // isLive flag is set (external stream) OR it has a live on-platform
  // session. Deriving both from this set keeps the ON AIR badge, the
  // header count, and the station card from ever contradicting.
  const liveSessionHostIds = new Set(liveSessionRows.map((s) => s.hostArtistId));
  const stationOnAir = (a: { id: number; isLive: number }) => a.isLive === 1 || liveSessionHostIds.has(a.id);
  const liveListenerRows = await db
    .select()
    .from(schema.liveListeners)
    .where(gte(schema.liveListeners.lastSeenAt, new Date(Date.now() - LIVE_LISTENER_WINDOW_MS)));
  const listeningNowBySession = new Map<number, number>();
  for (const row of liveListenerRows) {
    listeningNowBySession.set(row.sessionId, (listeningNowBySession.get(row.sessionId) ?? 0) + 1);
  }
  const liveQueueRows = await db.select().from(schema.liveQueueItems).orderBy(asc(schema.liveQueueItems.sortOrder), asc(schema.liveQueueItems.id));
  const offlineSubmissionRows = await db.select().from(schema.offlineSubmissions).orderBy(asc(schema.offlineSubmissions.createdAt), asc(schema.offlineSubmissions.id));
  // Derived submission state (2026-12-16 midnight check): a 'queued'
  // offline row is only still waiting while its live-queue item is
  // unplayed. Once that item played, the row reads 'played' right away
  // instead of lingering as invisible 'queued' until show end; a queued
  // row no live queue item claims reads 'pending' (waiting)
  // so every waiting list shows it. Each queue item claims at most one
  // row (same host + track + submitter), oldest first.
  const derivedOfflineStatus = new Map<number, string>();
  {
    const liveSessionById = new Map(liveSessionRows.map((s) => [s.id, s]));
    const claimable = liveQueueRows
      .filter((q) => q.isSubmission === 1 && liveSessionById.has(q.sessionId))
      .map((q) => ({ hostArtistId: liveSessionById.get(q.sessionId)!.hostArtistId, trackId: q.trackId, submittedBy: (q.submittedBy ?? "").trim().toLowerCase(), played: q.played === 1, isCurrent: liveSessionById.get(q.sessionId)!.currentQueueItemId === q.id }));
    for (const s of offlineSubmissionRows) {
      if (s.status !== "queued") { derivedOfflineStatus.set(s.id, s.status); continue; }
      const idx = claimable.findIndex((q) => q.hostArtistId === s.hostArtistId && q.trackId === s.trackId && q.submittedBy === (s.submittedBy ?? "").trim().toLowerCase());
      if (idx < 0) { derivedOfflineStatus.set(s.id, "pending"); continue; }
      const item = claimable.splice(idx, 1)[0]!;
      derivedOfflineStatus.set(s.id, item.played && !item.isCurrent ? "played" : "queued");
    }
  }
  const liveChatRows = await db.select().from(schema.liveChatMessages).orderBy(desc(schema.liveChatMessages.id)).limit(300);
  const playlistRows = await db.select().from(schema.playlists).orderBy(desc(schema.playlists.id));
  const playlistTrackRows = await db.select().from(schema.playlistTracks).orderBy(asc(schema.playlistTracks.sortOrder), asc(schema.playlistTracks.id));
  const allLibrarySaves = await db.select().from(schema.librarySaves);
  const allPlaylistsForCharts = playlistRows;
  const queueRows = await db.select().from(schema.listenerQueue).orderBy(asc(schema.listenerQueue.sortOrder), asc(schema.listenerQueue.id));
  const allSongRequests = await db.select().from(schema.songRequests);
  let allBattleResults = await db.select().from(schema.battleResults).orderBy(desc(schema.battleResults.id));
  const battleRows = await syncBattles(db, trackRows, allBattleResults);
  // syncBattles settles any battle the shorter race has already
  // decided (see its settle pass) — reload the history so this very
  // response carries the crown it just wrote, not the next one.
  allBattleResults = await db.select().from(schema.battleResults).orderBy(desc(schema.battleResults.id));
  const allBattleVotes = await db.select().from(schema.battleVotes).orderBy(asc(schema.battleVotes.id));
  const crownRows = await db.select().from(schema.battleCrowns).orderBy(desc(schema.battleCrowns.id));
  // Whose battle votes are these — so the client can mark "your vote" on
  // the matchup without ever seeing anyone's voter key. The same identity
  // binds the caller's saved songs, queue and spend below.
  const identity = callerIdentity(ctx, voterKey);
  const myBattleIdentity = identity;
  // The same browser-key the vote action records (White, 2026-12-28):
  // a matchup this browser already voted in reads as "your vote" even
  // if the vote was cast signed out and the viewer has since signed in.
  const myBrowserKey = voterKey && voterKey.trim() ? `anon:${voterKey.trim()}` : null;
  // Names this caller owns on legacy rows (written before owner keys).
  const legacyNames = await legacyOwnedNames(ctx);
  // Does a listener row belong to this caller — by owner key, or by
  // legacy name when logged in as the account that owns the name.
  const ownsRow = (ownerKey: string | null, name: string): boolean => ownsListenerRow(identity, legacyNames, ownerKey, name);

  const photosByArtist = new Map<number, z.infer<typeof artistPhotoOut>[]>();
  for (const p of photoRows) {
    const list = photosByArtist.get(p.artistId) ?? [];
    list.push({ id: p.id, url: (await ctx.blobs.getUrl(p.blobKey)) ?? "", caption: p.caption });
    photosByArtist.set(p.artistId, list);
  }

  const tiersByHost = new Map<number, { name: string; amountCents: number; blurb: string }[]>();
  for (const row of hostTierRows) {
    const list = tiersByHost.get(row.hostArtistId) ?? [];
    list.push({ name: row.name, amountCents: row.amountCents, blurb: row.blurb });
    tiersByHost.set(row.hostArtistId, list);
  }

  const artistName = new Map(artistRows.map((a) => [a.id, a.name]));
  // Self-follows never count and never show: filtering here, once,
  // keeps the Latest Follows feed, follower counts, listener
  // followsCount and the platform followCount honest even if a legacy
  // row is still in the table.
  const allFollows = rawFollows.filter(
    (f) => !isSelfFollowName(artistName.get(f.artistId) ?? "", f.followerName),
  );
  const followRows = topByIdDesc(allFollows, 200);
  const trackTitle = new Map(trackRows.map((t) => [t.id, t.title]));
  const trackArtistId = new Map(trackRows.map((t) => [t.id, t.artistId]));

  const followersByArtist = new Map<number, string[]>();
  for (const f of allFollows) {
    const list = followersByArtist.get(f.artistId) ?? [];
    list.push(f.followerName);
    followersByArtist.set(f.artistId, list);
  }
  const reactionsByTrack = new Map<number, z.infer<typeof reactionCountsOut>>();
  for (const t of trackRows) {
    reactionsByTrack.set(t.id, { fire: 0, love: 0, hype: 0, respect: 0, total: 0 });
  }
  for (const r of reactionRows) {
    const counts = reactionsByTrack.get(r.trackId);
    if (!counts) continue;
    const key = r.reactionType as ReactionType;
    if (key === "fire" || key === "love" || key === "hype" || key === "respect") {
      counts[key] += 1;
      counts.total += 1;
    }
  }
  // Fire / Cold this week + last week's winners (coldest boost window,
  // hottest badge). Counts ride on every track so the player, live
  // room, song rows and weekly charts can never disagree.
  const ratingWeekKey = chicagoWeekKey();
  const weeklyRatingRows = await db
    .select()
    .from(schema.trackRatings)
    .where(eq(schema.trackRatings.weekKey, ratingWeekKey));
  const weeklyCounts = ratingCountsByTrack(weeklyRatingRows);
  const myWeeklyRatings = new Map<number, "fire" | "cold">();
  if (identity) {
    for (const r of weeklyRatingRows) {
      if (r.ownerKey === identity) myWeeklyRatings.set(r.trackId, r.rating);
    }
  }
  const nowMs = Date.now();
  const coldestBoostRows = await db
    .select()
    .from(schema.weeklyColdestBoosts)
    .orderBy(desc(schema.weeklyColdestBoosts.id));
  const activeColdestBoost = coldestBoostRows.find(
    (b) => b.startsAt.getTime() <= nowMs && nowMs < b.endsAt.getTime(),
  ) ?? null;
  const hottestWinnerRows = await db
    .select()
    .from(schema.weeklyHottestWinners)
    .orderBy(desc(schema.weeklyHottestWinners.id));
  const activeHottest = hottestWinnerRows.find(
    (w) => w.badgeStartsAt.getTime() <= nowMs && nowMs < w.badgeEndsAt.getTime(),
  ) ?? null;
  const commentCountByTrack = new Map<number, number>();
  for (const c of allComments) {
    commentCountByTrack.set(c.trackId, (commentCountByTrack.get(c.trackId) ?? 0) + 1);
  }

  const artists: z.infer<typeof artistOut>[] = [];
  for (const a of artistRows) {
    const own = trackRows.filter((t) => t.artistId === a.id);
    const customTiers = tiersByHost.get(a.id);
    const hasCustom = !!(customTiers && customTiers.length > 0);
    const followerNames = followersByArtist.get(a.id) ?? [];
    artists.push({
      id: a.id,
      name: a.name,
      bio: a.bio,
      location: a.location,
      tagline: a.tagline ?? "",
      genre: a.genre ?? "",
      website: a.website ?? "",
      avatarUrl: a.avatarBlobKey ? await ctx.blobs.getUrl(a.avatarBlobKey) : null,
      // A banner URL is only served when the blob actually exists —
      // a key whose file is gone used to hand the profile a URL that
      // rendered as a big empty banner block (White, 2026-12-21).
      bannerUrl: a.bannerBlobKey && (await ctx.blobs.head(a.bannerBlobKey)) ? await ctx.blobs.getUrl(a.bannerBlobKey) : null,
      photos: photosByArtist.get(a.id) ?? [],
      isFounder: a.isFounder === 1,
      isHost: a.isHost === 1 || a.isFounder === 1,
      isVerified: (premiumKinds.get(a.id)?.size ?? 0) > 0,
      isArtistPremium: premiumKinds.get(a.id)?.has("artist_premium") === true,
      isHostPremium: premiumKinds.get(a.id)?.has("host_premium") === true,
      hasActiveShelf: shelfLiveArtistIds.has(a.id),
      coHostArtistId: a.coHostArtistId ?? null,
      pimpProfile: await pimpProfileFor(a.id),
      pimpStation: await pimpStationFor(a.id),
      badges: [],
      crowns: [],
      hottestOfWeek: null,
      hottestWins: 0,
      battleWins: 0,
      stationName: a.stationName ?? "",
      twitchUrl: a.twitchUrl ?? "",
      tiktokUrl: a.tiktokUrl ?? "",
      youtubeUrl: a.youtubeUrl ?? "",
      spotifyUrl: a.spotifyUrl ?? "",
      storeUrl: storeDoorIds.has(a.id) && a.storeUrl ? a.storeUrl : null,
      payUrl: a.payUrl ?? null,
      customRequests: customAccessIds.has(a.id),
      isLive: stationOnAir(a),
      liveTitle: a.liveTitle ?? "",
      liveStartedAt: a.liveStartedAt ? a.liveStartedAt.toISOString() : null,
      acceptOfflineSubmissions: a.acceptOfflineSubmissions === 1,
      autoDjFillQueue: a.autoDjFillQueue === 1,
      maxSubmissions: a.maxSubmissions ?? null,
      maxSubmissionsPerListenerPerDay: a.maxSubmissionsPerListenerPerDay ?? null,
      submissionPriceCents: a.submissionPriceCents ?? 0,
      houseOpen: a.houseOpen === 1,
      housePriceCents: a.housePriceCents ?? 0,
      housePitch: a.housePitch ?? "",
      houseWelcome: a.houseWelcome ?? "",
      houseAccent: a.houseAccent ?? null,
      houseMemberCount: houseMemberCountByHouse.get(a.id) ?? 0,
      followerCount: followerNames.length,
      followers: followerNames.slice(0, 50),
      trackCount: own.length,
      totalPlays: own.reduce((sum, t) => sum + t.plays, 0),
      tipsCents: 0,
      tipsGrossCents: 0,
      platformCutFromTipsCents: 0,
      boostEarningsCents: 0,
      boostsGrossCents: 0,
      platformCutFromBoostsCents: 0,
      boostCount: 0,
      boostTiers: hasCustom ? customTiers! : defaultBoostTiers(),
      usesCustomBoostPricing: hasCustom,
      shopProductCount: 0,
      shopSalesCount: 0,
      shopGrossCents: 0,
      shopEarningsCents: 0,
      platformCutFromShopCents: 0,
      createdAt: a.createdAt.toISOString(),
    });
  }

  const tracks: z.infer<typeof trackOut>[] = [];
  for (const t of trackRows) {
    tracks.push({
      id: t.id,
      artistId: t.artistId,
      artistName: artistName.get(t.artistId) ?? "Unknown artist",
      title: t.title,
      genre: t.genre,
      description: t.description,
      explicit: t.explicit === 1,
      plays: t.plays,
      likes: t.likes,
      // Profile-only only controls where the song shows up, not who can
      // play it: it lives on the artist's own profile and never appears
      // in the feed or public lists, but anyone opening that profile
      // gets the row and can play it.
      profileOnly: t.profileOnly === 1,
      battleOptIn: t.battleOptIn === 1,
      durationSec: t.durationSec ?? null,
      audioUrl: await ctx.blobs.getUrl(t.audioBlobKey),
      coverUrl: t.coverBlobKey ? await ctx.blobs.getUrl(t.coverBlobKey) : null,
      boostCount: allBoosts.filter((b) => b.trackId === t.id).length,
      boostTotalCents: allBoosts.filter((b) => b.trackId === t.id).reduce((sum, b) => sum + b.amountCents, 0),
      commentCount: commentCountByTrack.get(t.id) ?? 0,
      reactions: reactionsByTrack.get(t.id) ?? { fire: 0, love: 0, hype: 0, respect: 0, total: 0 },
      weeklyFire: weeklyCounts.get(t.id)?.fire ?? 0,
      weeklyCold: weeklyCounts.get(t.id)?.cold ?? 0,
      myWeeklyRating: myWeeklyRatings.get(t.id) ?? null,
      isHottestOfWeek: activeHottest?.trackId === t.id,
      createdAt: t.createdAt.toISOString(),
    });
  }
  // Hottest-of-the-week badge on the artist + win history count.
  for (const a of artists) {
    const wins = hottestWinnerRows.filter((w) => trackArtistId.get(w.trackId) === a.id);
    a.hottestWins = wins.length;
    if (activeHottest && trackArtistId.get(activeHottest.trackId) === a.id) {
      a.hottestOfWeek = {
        trackId: activeHottest.trackId,
        trackTitle: trackTitle.get(activeHottest.trackId) ?? "",
      };
    }
  }
  // Weekly Fire / Cold charts: public songs only, top 5 each way.
  const weeklyChartEntry = (t: z.infer<typeof trackOut>): z.infer<typeof weeklyRatingChartOut> => ({
    trackId: t.id,
    title: t.title,
    artistId: t.artistId,
    artistName: t.artistName,
    coverUrl: t.coverUrl,
    audioUrl: t.audioUrl,
    genre: t.genre,
    plays: t.plays,
    fire: t.weeklyFire,
    cold: t.weeklyCold,
    net: t.weeklyFire - t.weeklyCold,
  });
  const weeklyRated = tracks.filter((t) => !t.profileOnly && (t.weeklyFire > 0 || t.weeklyCold > 0));
  const hottestEntries = weeklyRated
    .filter((t) => t.weeklyFire > 0)
    .sort((a, b) => b.weeklyFire - a.weeklyFire || (b.weeklyFire - b.weeklyCold) - (a.weeklyFire - a.weeklyCold) || b.plays - a.plays || a.id - b.id)
    .slice(0, 5)
    .map(weeklyChartEntry);
  const weeklyCharts: z.infer<typeof platformResponse>["weeklyCharts"] = {
    weekKey: ratingWeekKey,
    hottest: hottestEntries,
    coldest: weeklyRated
      .filter((t) => t.weeklyCold > 0)
      .sort((a, b) => b.weeklyCold - a.weeklyCold || (a.weeklyFire - a.weeklyCold) - (b.weeklyFire - b.weeklyCold) || b.plays - a.plays || a.id - b.id)
      .slice(0, 5)
      .map(weeklyChartEntry),
    coldestBoost: (() => {
      if (!activeColdestBoost) return null;
      const t = tracks.find((x) => x.id === activeColdestBoost.trackId);
      if (!t) return null;
      return {
        trackId: t.id,
        title: t.title,
        artistId: t.artistId,
        artistName: t.artistName,
        coverUrl: t.coverUrl,
        audioUrl: t.audioUrl,
        endsAt: activeColdestBoost.endsAt.toISOString(),
      };
    })(),
    // This week's leader — the head of the SAME chart computed
    // above, so the leader line and the chart can never disagree.
    // Null while this week has no fire ratings: the section then
    // falls back to the reigning winner, labeled as last week's.
    hottestOfWeek: hottestEntries[0]
      ? {
          trackId: hottestEntries[0].trackId,
          title: hottestEntries[0].title,
          artistId: hottestEntries[0].artistId,
          artistName: hottestEntries[0].artistName,
        }
      : null,
    reigningHottest: (() => {
      if (!activeHottest) return null;
      const t = tracks.find((x) => x.id === activeHottest.trackId);
      if (!t) return null;
      return { trackId: t.id, title: t.title, artistId: t.artistId, artistName: t.artistName };
    })(),
  };

  // The public list: every public track, plus the viewer's own tracks
  // (public and profile-only). The feed and charts below are computed
  // from this list, so a profile-only track never shows in a public
  // ranking. The response itself carries the full track list — a
  // profile-only song lives only on its artist's profile, but everyone
  // who opens that profile can see and play it.
  const publicTracks = tracks.filter((t) => !t.profileOnly || t.artistId === viewerArtistId);

  // Battles: one king-of-the-hill matchup per genre. Champion win streak =
  // consecutive wins at the top of that genre's result history. Battles use
  // the full track list on purpose: a profile-only track can still hold a
  // crown, so flipping a song to profile-only never ends a championship
  // silently — the Battles tab is the one public place it still appears.
  const trackOutById = new Map(tracks.map((t) => [t.id, t]));
  const battleSide = (trackId: number | null, votes: number): z.infer<typeof battleSideOut> | null => {
    if (trackId == null) return null;
    const t = trackOutById.get(trackId);
    if (!t) return null;
    return {
      trackId: t.id,
      trackTitle: t.title,
      trackArtistName: t.artistName,
      artistVerified: (premiumKinds.get(t.artistId)?.size ?? 0) > 0,
      coverUrl: t.coverUrl,
      audioUrl: t.audioUrl,
      genre: t.genre,
      plays: t.plays,
      votes,
    };
  };
  const battles: z.infer<typeof battleOut>[] = battleRows.map((b) => {
    const genreResults = allBattleResults.filter((r) => r.genre === b.genre);
    let streak = 0;
    if (b.championTrackId != null) {
      for (const r of genreResults) {
        // A withdrawn matchup is not a win — it breaks the streak.
        if (r.outcome !== "win") break;
        if (r.winnerTrackId === b.championTrackId) streak += 1;
        else break;
      }
    }
    const roundVotes = allBattleVotes.filter((v) => v.battleId === b.id && v.round === b.round);
    return {
      id: b.id,
      genre: b.genre,
      round: b.round,
      status: b.status,
      voteGoal: BATTLE_VOTE_GOAL,
      champion: battleSide(b.championTrackId, b.championVotes),
      challenger: battleSide(b.challengerTrackId, b.challengerVotes),
      championStreak: streak,
      totalVotes: b.championVotes + b.challengerVotes,
      votes: roundVotes.map((v) => ({
        trackId: v.trackId,
        mine: (myBattleIdentity != null && v.voterKey === myBattleIdentity) || (myBrowserKey != null && v.browserKey !== "" && v.browserKey === myBrowserKey),
      })),
      createdAt: b.createdAt.toISOString(),
    };
  });
  // Battle watchdog (founder-only, White, 2026-12-28): the flags
  // voteBattle wrote when it caught a repeat attempt or an unticked
  // human box, plus bursts derived from the vote rows themselves —
  // 8 or more votes on one matchup inside a single minute is faster
  // than a room votes. Every other viewer gets an empty list. Rows
  // are heads-ups only; nothing here punishes anyone by itself.
  const battleWatchdogRows: z.infer<typeof battleWatchdogOut>[] = await (async () => {
    if (!viewerIsFounder) return [];
    const genreOfBattle = new Map(battleRows.map((b) => [b.id, b.genre]));
    const rows: (z.infer<typeof battleWatchdogOut> & { atMs: number })[] = [];
    const flagRows = await db
      .select()
      .from(schema.battleWatchdogFlags)
      .orderBy(desc(schema.battleWatchdogFlags.id))
      .limit(60);
    for (const f of flagRows) {
      rows.push({
        id: `flag-${f.id}`,
        kind: f.kind === "no_human_box" ? "no_human_box" : "repeat_vote",
        genre: genreOfBattle.get(f.battleId) ?? "Battle",
        round: f.round,
        detail: f.kind === "no_human_box" ? "A vote arrived with no human box ticked — it was refused." : "Someone who already voted tried to vote again — refused.",
        at: f.createdAt.toISOString(),
        atMs: f.createdAt.getTime(),
      });
    }
    const votesByMatchup = new Map<string, { battleId: number; round: number; times: number[] }>();
    for (const v of allBattleVotes) {
      const key = `${v.battleId}|${v.round}`;
      const entry = votesByMatchup.get(key) ?? { battleId: v.battleId, round: v.round, times: [] };
      entry.times.push(v.createdAt.getTime());
      votesByMatchup.set(key, entry);
    }
    const burstWindowStart = Date.now() - 7 * 24 * 60 * 60 * 1000;
    for (const entry of votesByMatchup.values()) {
      const times = entry.times.sort((a, b) => a - b);
      let best = 0;
      let bestAt = 0;
      for (let i = 0; i < times.length; i++) {
        let count = 0;
        for (let j = i; j < times.length && times[j]! - times[i]! < 60_000; j++) count++;
        if (count > best) { best = count; bestAt = times[i]!; }
      }
      if (best >= 8 && bestAt >= burstWindowStart) {
        rows.push({
          id: `burst-${entry.battleId}-${entry.round}`,
          kind: "burst",
          genre: genreOfBattle.get(entry.battleId) ?? "Battle",
          round: entry.round,
          detail: `${best} votes landed inside one minute on this matchup.`,
          at: new Date(bestAt).toISOString(),
          atMs: bestAt,
        });
      }
    }
    return rows
      .sort((a, b) => b.atMs - a.atMs)
      .slice(0, 30)
      .map(({ atMs: _atMs, ...row }) => row);
  })();
  const calledItByResultId = new Map<number, string[]>();
  for (const c of crownRows) {
    if (c.battleResultId != null) calledItByResultId.set(c.battleResultId, parseCalledItNames(c.calledItNames));
  }
  const battleResults: z.infer<typeof battleResultOut>[] = allBattleResults.slice(0, 30).map((r) => ({
    id: r.id,
    genre: r.genre,
    winnerTrackId: r.winnerTrackId ?? null,
    loserTrackId: r.loserTrackId ?? null,
    winnerTitle: r.winnerTitle,
    winnerArtistName: r.winnerArtistName,
    loserTitle: r.loserTitle,
    loserArtistName: r.loserArtistName,
    winnerVotes: r.winnerVotes,
    loserVotes: r.loserVotes,
    outcome: r.outcome,
    calledIt: r.outcome === "win" ? (calledItByResultId.get(r.id) ?? []).slice(0, CALLED_IT_DISPLAY_LIMIT) : [],
    createdAt: r.createdAt.toISOString(),
  }));

  // Crown Board: the latest crowns, most recent first. The record
  // itself is kept whole server-side; the payload caps the display.
  const battleCrowns: z.infer<typeof battleCrownOut>[] = crownRows.slice(0, CROWN_BOARD_LIMIT).map((c) => ({
    id: c.id,
    genre: c.genre,
    winnerTrackId: c.winnerTrackId ?? null,
    winnerArtistId: c.winnerArtistId ?? null,
    winnerTitle: c.winnerTitle,
    winnerArtistName: c.winnerArtistName,
    loserTitle: c.loserTitle,
    loserArtistName: c.loserArtistName,
    winnerVotes: c.winnerVotes,
    loserVotes: c.loserVotes,
    calledIt: parseCalledItNames(c.calledItNames).slice(0, CALLED_IT_DISPLAY_LIMIT),
    crownedAt: c.crownedAt.toISOString(),
  }));

  // BATTLE OF THE DAY (White, 2026-12-21): battles came OFF the
  // front page — the Battles tab showcases ONE fight for the day.
  // The pick is the old featured-battle pick re-homed and
  // day-scoped: among active battles, the one with the most votes
  // cast TODAY (America/Chicago calendar day, current round); ties
  // break on the most recent of today's votes, then on category
  // order (the GENRES list), then battle id — fully deterministic,
  // so every load within a day names the same fight. Null only when
  // no battle is active anywhere, which can only mean no category
  // has two opted-in songs to run a fight with.
  const genreOrder = (genre: string) => {
    const i = (GENRES as readonly string[]).indexOf(genre);
    return i === -1 ? GENRES.length : i;
  };
  const chicagoTodayParts = chicagoDateParts(new Date());
  const dayStartUtcMs = chicagoMidnightUtc(
    weekKeyFromParts(chicagoTodayParts.year, chicagoTodayParts.month, chicagoTodayParts.day),
  ).getTime();
  const votesTodayByBattle = new Map<number, number>();
  const lastVoteTodayByBattle = new Map<number, number>();
  for (const v of allBattleVotes) {
    const b = battleRows.find((x) => x.id === v.battleId);
    if (!b || v.round !== b.round) continue;
    const at = v.createdAt.getTime();
    if (at < dayStartUtcMs) continue;
    votesTodayByBattle.set(v.battleId, (votesTodayByBattle.get(v.battleId) ?? 0) + 1);
    if (at > (lastVoteTodayByBattle.get(v.battleId) ?? 0)) lastVoteTodayByBattle.set(v.battleId, at);
  }
  const battleOfTheDayRow = battleRows
    .filter((b) => b.status === "active" && b.championTrackId != null && b.challengerTrackId != null)
    .sort(
      (a, b) =>
        (votesTodayByBattle.get(b.id) ?? 0) - (votesTodayByBattle.get(a.id) ?? 0) ||
        (lastVoteTodayByBattle.get(b.id) ?? b.createdAt.getTime()) - (lastVoteTodayByBattle.get(a.id) ?? a.createdAt.getTime()) ||
        genreOrder(a.genre) - genreOrder(b.genre) ||
        a.id - b.id,
    )[0];
  const battleOfTheDay: z.infer<typeof battleOut> | null = battleOfTheDayRow
    ? (battles.find((b) => b.id === battleOfTheDayRow.id) ?? null)
    : null;

  // The latest crown, while its 24-hour spoils window is open: the
  // Battles tab shows the winning song and artist next to the Crown
  // Board, and Auto DJ gives the song priority (runAutoDjAdvance
  // reads the same window).
  const latestCrownRow = crownRows[0] ?? null;
  const latestCrown: z.infer<typeof platformResponse>["latestCrown"] = (() => {
    if (!latestCrownRow || latestCrownRow.winnerTrackId == null || latestCrownRow.winnerArtistId == null) return null;
    if (Date.now() - latestCrownRow.crownedAt.getTime() >= CROWN_WINDOW_MS) return null;
    const t = trackOutById.get(latestCrownRow.winnerTrackId);
    if (!t) return null;
    return {
      trackId: latestCrownRow.winnerTrackId,
      title: latestCrownRow.winnerTitle,
      artistId: latestCrownRow.winnerArtistId,
      artistName: latestCrownRow.winnerArtistName,
      genre: latestCrownRow.genre,
      coverUrl: t.coverUrl,
      audioUrl: t.audioUrl,
      crownedAt: latestCrownRow.crownedAt.toISOString(),
      endsAt: new Date(latestCrownRow.crownedAt.getTime() + CROWN_WINDOW_MS).toISOString(),
    };
  })();

  // Tips totals: recompute from every tip row so headline numbers stay true.
  // Platform takes 10% of each tip; artist keeps 90%.
  const tipsGrossTotal = allTips.reduce((sum, tip) => sum + tip.amountCents, 0);
  let platformCutTotal = 0;
  let artistTipsTotal = 0;
  for (const tip of allTips) {
    const split = tipSplitForRow(tip);
    platformCutTotal += split.platformFeeCents;
    artistTipsTotal += split.artistShareCents;
  }
  for (const a of artists) {
    const ownTips = allTips.filter((tip) => tip.artistId === a.id);
    const gross = ownTips.reduce((sum, tip) => sum + tip.amountCents, 0);
    let cut = 0;
    let share = 0;
    for (const tip of ownTips) {
      const split = tipSplitForRow(tip);
      cut += split.platformFeeCents;
      share += split.artistShareCents;
    }
    a.tipsGrossCents = gross;
    a.platformCutFromTipsCents = cut;
    // tipsCents is what the artist actually keeps (90%)
    a.tipsCents = share;
  }

  // Boost totals: the host keeps 90% of every boost on their station, platform takes 10%.
  const boostsGrossTotal = allBoosts.reduce((sum, b) => sum + b.amountCents, 0);
  let boostPlatformCutTotal = 0;
  let hostBoostEarningsTotal = 0;
  for (const b of allBoosts) {
    const split = boostSplitForRow(b);
    boostPlatformCutTotal += split.platformFeeCents;
    hostBoostEarningsTotal += split.hostShareCents;
  }
  const stationNameByArtist = new Map(artistRows.map((a) => [a.id, a.stationName ?? ""]));
  for (const a of artists) {
    const ownBoosts = allBoosts.filter((b) => b.hostArtistId === a.id);
    let cut = 0;
    let share = 0;
    for (const b of ownBoosts) {
      const split = boostSplitForRow(b);
      cut += split.platformFeeCents;
      share += split.hostShareCents;
    }
    a.boostsGrossCents = ownBoosts.reduce((sum, b) => sum + b.amountCents, 0);
    a.platformCutFromBoostsCents = cut;
    // boostEarningsCents is what the host actually keeps (90%)
    a.boostEarningsCents = share;
    a.boostCount = ownBoosts.length;
  }
  const boostedTrackCount = new Set(allBoosts.map((b) => b.trackId)).size;

  // Shop totals: platform takes 10% of any sold music or merchandise, artist keeps 90%.
  const productById = new Map(shopProductRows.map((p) => [p.id, p]));
  const shopGrossTotal = allShopOrders.reduce((sum, o) => sum + o.amountCents, 0);
  let shopPlatformCutTotal = 0;
  let shopArtistEarningsTotal = 0;
  for (const o of allShopOrders) {
    const split = shopSplitForRow(o);
    shopPlatformCutTotal += split.platformFeeCents;
    shopArtistEarningsTotal += split.artistShareCents;
  }
  for (const a of artists) {
    const ownProducts = shopProductRows.filter((p) => p.artistId === a.id);
    const ownProductIds = new Set(ownProducts.map((p) => p.id));
    const ownOrders = allShopOrders.filter((o) => ownProductIds.has(o.productId));
    let cut = 0;
    let share = 0;
    for (const o of ownOrders) {
      const split = shopSplitForRow(o);
      cut += split.platformFeeCents;
      share += split.artistShareCents;
    }
    a.shopProductCount = ownProducts.length;
    a.shopSalesCount = ownOrders.reduce((sum, o) => sum + o.quantity, 0);
    a.shopGrossCents = ownOrders.reduce((sum, o) => sum + o.amountCents, 0);
    a.shopEarningsCents = share;
    a.platformCutFromShopCents = cut;
  }
  const trackById = new Map(trackRows.map((t) => [t.id, t]));
  const shopProducts: z.infer<typeof shopProductOut>[] = [];
  for (const p of shopProductRows) {
    const linkedTrack = p.trackId != null ? trackById.get(p.trackId) : undefined;
    const ownOrders = allShopOrders.filter((o) => o.productId === p.id);
    shopProducts.push({
      id: p.id,
      artistId: p.artistId,
      artistName: artistName.get(p.artistId) ?? "Unknown artist",
      trackId: p.trackId ?? null,
      trackTitle: linkedTrack ? linkedTrack.title : null,
      kind: p.kind,
      title: p.title,
      description: p.description,
      priceCents: p.priceCents,
      imageUrl: p.imageBlobKey ? await ctx.blobs.getUrl(p.imageBlobKey) : null,
      coverUrl: linkedTrack?.coverBlobKey ? await ctx.blobs.getUrl(linkedTrack.coverBlobKey) : null,
      // The download itself: only the seller, the founder, or a buyer
      // who actually ordered this product gets its audio URL here.
      audioUrl:
        linkedTrack &&
        (viewerArtistId === p.artistId ||
          viewerIsFounder ||
          ownOrders.some((o) => ownsRow(o.ownerKey, o.buyerName)))
          ? await ctx.blobs.getUrl(linkedTrack.audioBlobKey)
          : null,
      hasFile: p.fileBlobKey != null,
      // A download is owned the way getShopDownload judges it: an
      // order for this product, in this caller's name/key, that counts
      // as paid ('paid' from Stripe's webhook, 'ledger' when money is
      // recorded without Stripe — the same pair reel rentals settle
      // on). Refunded orders were filtered out of allShopOrders above.
      ownedByViewer: ownOrders.some(
        (o) =>
          (o.paymentStatus === "paid" || o.paymentStatus === "ledger") &&
          ownsRow(o.ownerKey, o.buyerName),
      ),
      active: p.active === 1,
      salesCount: ownOrders.reduce((sum, o) => sum + o.quantity, 0),
      // Per-product sales gross is the seller's money — only their own
      // product's gross rides in the payload. The sold count stays public:
      // the shop card shows "N SOLD" to everyone.
      salesGrossCents:
        viewerArtistId === p.artistId || viewerIsFounder
          ? ownOrders.reduce((sum, o) => sum + o.amountCents, 0)
          : 0,
      createdAt: p.createdAt.toISOString(),
    });
  }

  // Live sessions happening on the platform itself right now, with their queues.
  const artistById = new Map(artistRows.map((a) => [a.id, a]));
  const liveSessions: z.infer<typeof liveSessionOut>[] = [];
  for (const s of liveSessionRows) {
    const host = artistById.get(s.hostArtistId);
    const items = liveQueueRows.filter((q) => q.sessionId === s.id);
    // Boosts paid to THIS station per track — Auto DJ plays boosted tracks
    // first, and the queue shows which tracks are boosted.
    const stationBoostByTrack = new Map<number, number>();
    for (const b of allBoosts) {
      if (b.hostArtistId === s.hostArtistId) {
        stationBoostByTrack.set(b.trackId, (stationBoostByTrack.get(b.trackId) ?? 0) + b.amountCents);
      }
    }
    const queue: z.infer<typeof liveQueueItemOut>[] = [];
    for (const q of items) {
      const track = trackById.get(q.trackId);
      queue.push({
        id: q.id,
        trackId: q.trackId,
        trackTitle: track ? track.title : null,
        trackArtistName: track ? (artistName.get(track.artistId) ?? null) : null,
        coverUrl: track?.coverBlobKey ? await ctx.blobs.getUrl(track.coverBlobKey) : null,
        audioUrl: track ? await ctx.blobs.getUrl(track.audioBlobKey) : null,
        played: q.played === 1,
        isCurrent: s.currentQueueItemId === q.id,
        submittedBy: q.submittedBy ?? "",
        isSubmission: q.isSubmission === 1,
        isColdestBoost: q.isColdestBoost === 1,
        boostTotalCents: stationBoostByTrack.get(q.trackId) ?? 0,
        createdAt: q.createdAt.toISOString(),
      });
    }
    const chat = liveChatRows
      .filter((m) => m.sessionId === s.id)
      .slice(0, 60)
      .reverse()
      .map((m) => ({ id: m.id, authorName: m.authorName, body: m.body, createdAt: m.createdAt.toISOString() }));
    liveSessions.push({
      id: s.id,
      hostArtistId: s.hostArtistId,
      stationId: effSessionStationId(s),
      hostName: host ? host.name : "Unknown host",
      // A second station's show carries the second station's name —
      // the room is branded by the station running it. The primary
      // station's row was backfilled from the host's station name, so
      // this matches the old host-row value there.
      stationName: stationRows.find((st) => st.id === effSessionStationId(s))?.name ?? (host ? (host.stationName ?? "") : ""),
      hostAvatarUrl: host?.avatarBlobKey ? await ctx.blobs.getUrl(host.avatarBlobKey) : null,
      title: s.title,
      currentQueueItemId: s.currentQueueItemId ?? null,
      currentStartedAt: s.currentStartedAt ? s.currentStartedAt.toISOString() : null,
      tunedInCount: s.tunedInCount,
      listeningNow: listeningNowBySession.get(s.id) ?? 0,
      autoDj: s.autoDj === 1,
      queue,
      chat,
      pimp: await pimpStationFor(s.hostArtistId),
      recentTips: allTips
        .filter((t) => t.artistId === s.hostArtistId)
        .sort((a, b) => b.id - a.id)
        .slice(0, 10)
        .map((t) => ({ id: t.id, amountCents: t.amountCents, tipperName: t.tipperName })),
      createdAt: s.createdAt.toISOString(),
    });
  }

  // Playlists & Library — listener-owned collections
  const playlists: z.infer<typeof playlistOut>[] = [];
  for (const pl of playlistRows) {
    const itemsRaw = playlistTrackRows.filter((pt) => pt.playlistId === pl.id);
    const items: z.infer<typeof playlistItemOut>[] = [];
    for (const pt of itemsRaw) {
      const track = trackById.get(pt.trackId);
      items.push({
        id: pt.id,
        trackId: pt.trackId,
        trackTitle: track ? track.title : null,
        trackArtistName: track ? (artistName.get(track.artistId) ?? null) : null,
        coverUrl: track?.coverBlobKey ? await ctx.blobs.getUrl(track.coverBlobKey) : null,
        audioUrl: track ? await ctx.blobs.getUrl(track.audioBlobKey) : null,
        genre: track ? track.genre : "",
        plays: track ? track.plays : 0,
      });
    }
    playlists.push({
      id: pl.id,
      ownerName: pl.ownerName,
      title: pl.title,
      description: pl.description,
      trackCount: items.length,
      items,
      createdAt: pl.createdAt.toISOString(),
    });
  }
  const librarySaves: z.infer<typeof librarySaveOut>[] = [];
  for (const s of topByIdDesc(allLibrarySaves, allLibrarySaves.length)) {
    if (librarySaves.length >= 500) break;
    // Saved songs are private to the listener who saved them — only
    // rows owned by this caller's browser/account (or legacy rows under
    // a name their account owns) ride in this payload.
    if (!ownsRow(s.ownerKey, s.listenerName)) continue;
    const track = trackById.get(s.trackId);
    librarySaves.push({
      id: s.id,
      listenerName: s.listenerName,
      trackId: s.trackId,
      trackTitle: track ? track.title : null,
      trackArtistName: track ? (artistName.get(track.artistId) ?? null) : null,
      coverUrl: track?.coverBlobKey ? await ctx.blobs.getUrl(track.coverBlobKey) : null,
      audioUrl: track ? await ctx.blobs.getUrl(track.audioBlobKey) : null,
      createdAt: s.createdAt.toISOString(),
    });
  }
  const queueItems: z.infer<typeof queueItemOut>[] = [];
  for (const q of queueRows) {
    if (queueItems.length >= 500) break;
    // Same as saved songs: the queue is private to the listener who
    // queued the tracks.
    if (!ownsRow(q.ownerKey, q.listenerName)) continue;
    const track = trackById.get(q.trackId);
    queueItems.push({
      id: q.id,
      listenerName: q.listenerName,
      trackId: q.trackId,
      trackTitle: track ? track.title : null,
      trackArtistName: track ? (artistName.get(track.artistId) ?? null) : null,
      coverUrl: track?.coverBlobKey ? await ctx.blobs.getUrl(track.coverBlobKey) : null,
      audioUrl: track ? await ctx.blobs.getUrl(track.audioBlobKey) : null,
      sortOrder: q.sortOrder,
      createdAt: q.createdAt.toISOString(),
    });
  }

  // Song requests belong to the show they're asked on: only requests for
  // a session that's live right now ride in this payload — or, for a host
  // live through an outside stream (no on-platform session), requests
  // made while that host is on air. Requests from ended shows stay out:
  // they were for that show, and the board starts fresh next time.
  const liveSessionIds = new Set(liveSessionRows.map((s) => s.id));
  const liveHostIds = new Set(artistRows.filter((a) => stationOnAir(a)).map((a) => a.id));
  const songRequests: z.infer<typeof songRequestOut>[] = [];
  for (const r of topByIdDesc(allSongRequests, allSongRequests.length)) {
    if (songRequests.length >= 200) break;
    const sessionLive = r.sessionId != null && liveSessionIds.has(r.sessionId);
    const externalLive = r.sessionId == null && liveHostIds.has(r.hostArtistId);
    if (!sessionLive && !externalLive) continue;
    const track = r.trackId != null ? trackById.get(r.trackId) : undefined;
    const host = artistById.get(r.hostArtistId);
    songRequests.push({
      id: r.id,
      hostArtistId: r.hostArtistId,
      hostName: host ? host.name : "Unknown host",
      stationName: host ? (host.stationName ?? "") : "",
      sessionId: r.sessionId ?? null,
      stationId: r.sessionId != null ? (liveSessionStationById.get(r.sessionId) ?? null) : null,
      trackId: r.trackId ?? null,
      trackTitle: track ? track.title : null,
      trackArtistName: track ? (artistName.get(track.artistId) ?? null) : null,
      coverUrl: track?.coverBlobKey ? await ctx.blobs.getUrl(track.coverBlobKey) : null,
      audioUrl: track ? await ctx.blobs.getUrl(track.audioBlobKey) : null,
      requestedTitle: r.requestedTitle ?? "",
      requestedArtist: r.requestedArtist ?? "",
      requesterName: r.requesterName,
      message: r.message,
      status: r.status,
      createdAt: r.createdAt.toISOString(),
    });
  }

  const activeHosts = hostRows.filter((h) => h.status !== "cancelled");
  // Founder counts as a host without a paid subscription row
  const founderIsHost = artistRows.some((a) => a.isFounder === 1);
  const paidHostIds = new Set(activeHosts.map((h) => h.artistId));
  const hostArtistCount = artistRows.filter((a) => a.isHost === 1 || paidHostIds.has(a.id)).length;
  const hostCount = Math.max(hostArtistCount, founderIsHost ? 1 : 0);
  const hostMrrCents = activeHosts.reduce((sum, h) => sum + h.priceCents, 0);

  // ---- Charts: top plays, top artists / hosts / listeners in every category, genre charts, all from real rows ----
  // Charts run on the public list, so a profile-only track never shows in a
  // public ranking. Charts themselves stay public, by White's call.
  const trackChartEntries: z.infer<typeof trackChartOut>[] = publicTracks.map((t) => ({
    id: t.id,
    title: t.title,
    artistId: t.artistId,
    artistName: t.artistName,
    coverUrl: t.coverUrl,
    genre: t.genre,
    plays: t.plays,
    likes: t.likes,
    reactionsTotal: t.reactions.total,
    commentCount: t.commentCount,
    boostTotalCents: t.boostTotalCents,
    boostCount: t.boostCount,
  }));
  const byNum = <T,>(arr: T[], fn: (x: T) => number) => [...arr].sort((a, b) => fn(b) - fn(a)).slice(0, 20);
  const topTracksByPlays = byNum(trackChartEntries, (t) => t.plays);
  const topTracksByLikes = byNum(trackChartEntries, (t) => t.likes);
  const topTracksByReactions = byNum(trackChartEntries, (t) => t.reactionsTotal);
  const topTracksByComments = byNum(trackChartEntries, (t) => t.commentCount);
  const topTracksByBoosts = byNum(trackChartEntries, (t) => t.boostTotalCents);

  const artistChartEntries: z.infer<typeof artistChartOut>[] = artists.map((a) => {
    const ownTracks = publicTracks.filter((t) => t.artistId === a.id);
    const totalLikes = ownTracks.reduce((s, t) => s + t.likes, 0);
    const totalReactions = ownTracks.reduce((s, t) => s + t.reactions.total, 0);
    const totalComments = ownTracks.reduce((s, t) => s + t.commentCount, 0);
    const totalEarningsCents = a.tipsCents + a.boostEarningsCents + a.shopEarningsCents;
    return {
      id: a.id,
      name: a.name,
      avatarUrl: a.avatarUrl,
      genre: a.genre,
      totalPlays: a.totalPlays,
      followerCount: a.followerCount,
      trackCount: a.trackCount,
      totalLikes,
      totalReactions,
      totalComments,
      tipsGrossCents: a.tipsGrossCents,
      tipsKeptCents: a.tipsCents,
      boostEarningsCents: a.boostEarningsCents,
      boostsGrossCents: a.boostsGrossCents,
      shopEarningsCents: a.shopEarningsCents,
      shopGrossCents: a.shopGrossCents,
      totalEarningsCents,
    };
  });
  const topArtistsByPlays = byNum(artistChartEntries, (a) => a.totalPlays);
  const topArtistsByFollowers = byNum(artistChartEntries, (a) => a.followerCount);
  const topArtistsByTips = byNum(artistChartEntries, (a) => a.tipsGrossCents);
  const topArtistsByEarnings = byNum(artistChartEntries, (a) => a.totalEarningsCents);
  const topArtistsByReactions = byNum(artistChartEntries, (a) => a.totalReactions);

  const tunedByHost = new Map<number, number>();
  for (const s of allLiveSessionRows) tunedByHost.set(s.hostArtistId, (tunedByHost.get(s.hostArtistId) ?? 0) + s.tunedInCount);
  const sessionsByHost = new Map<number, number>();
  for (const s of allLiveSessionRows) sessionsByHost.set(s.hostArtistId, (sessionsByHost.get(s.hostArtistId) ?? 0) + 1);
  const hostChartEntries: z.infer<typeof hostChartOut>[] = artists
    .filter((a) => a.isHost)
    .map((a) => ({
      id: a.id,
      name: a.name,
      stationName: a.stationName,
      avatarUrl: a.avatarUrl,
      isLive: a.isLive,
      followerCount: a.followerCount,
      totalPlays: a.totalPlays,
      trackCount: a.trackCount,
      boostCount: a.boostCount,
      boostsGrossCents: a.boostsGrossCents,
      boostEarningsCents: a.boostEarningsCents,
      tunedInCount: tunedByHost.get(a.id) ?? 0,
      tipsKeptCents: a.tipsCents,
    }));
  const topHostsByBoostEarnings = byNum(hostChartEntries, (h) => h.boostEarningsCents);
  const topHostsByFollowers = byNum(hostChartEntries, (h) => h.followerCount);
  const topHostsByPlays = byNum(hostChartEntries, (h) => h.totalPlays);
  const topHostsByTuneIns = byNum(hostChartEntries, (h) => h.tunedInCount);

  // Top listeners — identity is the display name used across tips/boosts/comments/reactions/follows/saves/playlists/requests/shop.
  type ListenerMutable = z.infer<typeof listenerChartOut>;
  const listenerMap = new Map<string, ListenerMutable>();
  const ensureListener = (raw: string): ListenerMutable | null => {
    const display = (raw ?? "").trim();
    if (!display) return null;
    const key = display.toLowerCase();
    const existing = listenerMap.get(key);
    if (existing) return existing;
    const entry: ListenerMutable = {
      name: key,
      displayName: display,
      score: 0,
      tipsCount: 0,
      tipsCents: 0,
      boostsCount: 0,
      boostsCents: 0,
      commentsCount: 0,
      reactionsCount: 0,
      followsCount: 0,
      savesCount: 0,
      playlistsCount: 0,
      requestsCount: 0,
      purchasesCount: 0,
      purchasesCents: 0,
      battleVotesCount: 0,
      badges: [],
      totalSpendCents: 0,
      totalActions: 0,
    };
    listenerMap.set(key, entry);
    return entry;
  };
  for (const tip of allTips) { const e = ensureListener(tip.tipperName); if (e) { e.tipsCount += 1; e.tipsCents += tip.amountCents; } }
  for (const b of allBoosts) { const e = ensureListener(b.boosterName); if (e) { e.boostsCount += 1; e.boostsCents += b.amountCents; } }
  for (const c of allComments) { const e = ensureListener(c.authorName); if (e) e.commentsCount += 1; }
  for (const r of reactionRows) { const e = ensureListener(r.reactorName); if (e) e.reactionsCount += 1; }
  for (const f of allFollows) { const e = ensureListener(f.followerName); if (e) e.followsCount += 1; }
  for (const s of allLibrarySaves) { const e = ensureListener(s.listenerName); if (e) e.savesCount += 1; }
  for (const p of allPlaylistsForCharts) { const e = ensureListener(p.ownerName); if (e) e.playlistsCount += 1; }
  for (const r of allSongRequests) { const e = ensureListener(r.requesterName); if (e) e.requestsCount += 1; }
  for (const o of allShopOrders) { const e = ensureListener(o.buyerName); if (e) { e.purchasesCount += 1; e.purchasesCents += o.amountCents; } }
  for (const v of allBattleVotes) { const e = ensureListener(v.voterName); if (e) e.battleVotesCount += 1; }
  for (const e of listenerMap.values()) {
    e.totalSpendCents = e.tipsCents + e.boostsCents + e.purchasesCents;
    e.totalActions = e.tipsCount + e.boostsCount + e.commentsCount + e.reactionsCount + e.followsCount + e.savesCount + e.playlistsCount + e.requestsCount + e.purchasesCount + e.battleVotesCount;
    // Score: support weighs heaviest, then community activity. $5 spent = 1 extra point.
    e.score = e.tipsCount * 10 + e.boostsCount * 10 + e.purchasesCount * 8 + e.commentsCount * 3 + e.reactionsCount * 2 + e.followsCount * 4 + e.savesCount * 2 + e.playlistsCount * 5 + e.requestsCount * 3 + e.battleVotesCount * 2 + Math.floor(e.totalSpendCents / 500);
  }
  const allListeners = [...listenerMap.values()];
  const topListenersOverall = byNum(allListeners, (l) => l.score);
  const topListenersBySupport = byNum(allListeners, (l) => l.totalSpendCents);
  const topListenersByTips = byNum(allListeners, (l) => l.tipsCents);
  const topListenersByComments = byNum(allListeners, (l) => l.commentsCount);
  const topListenersByReactions = byNum(allListeners, (l) => l.reactionsCount);

  const genreMap = new Map<string, { genre: string; trackIds: Set<number>; artistIds: Set<number>; totalPlays: number; totalLikes: number; totalReactions: number }>();
  for (const t of publicTracks) {
    const g = t.genre || "Other";
    const entry = genreMap.get(g) ?? { genre: g, trackIds: new Set<number>(), artistIds: new Set<number>(), totalPlays: 0, totalLikes: 0, totalReactions: 0 };
    entry.trackIds.add(t.id);
    entry.artistIds.add(t.artistId);
    entry.totalPlays += t.plays;
    entry.totalLikes += t.likes;
    entry.totalReactions += t.reactions.total;
    genreMap.set(g, entry);
  }
  const genreCharts: z.infer<typeof genreChartOut>[] = [...genreMap.values()]
    .map((g) => ({ genre: g.genre, trackCount: g.trackIds.size, artistCount: g.artistIds.size, totalPlays: g.totalPlays, totalLikes: g.totalLikes, totalReactions: g.totalReactions }))
    .sort((a, b) => b.totalPlays - a.totalPlays);

  const charts: z.infer<typeof chartsOut> = {
    topTracksByPlays,
    topTracksByLikes,
    topTracksByReactions,
    topTracksByComments,
    topTracksByBoosts,
    topArtistsByPlays,
    topArtistsByFollowers,
    topArtistsByTips,
    topArtistsByEarnings,
    topArtistsByReactions,
    topHostsByBoostEarnings,
    topHostsByFollowers,
    topHostsByPlays,
    topHostsByTuneIns,
    topListenersOverall,
    topListenersBySupport,
    topListenersByTips,
    topListenersByComments,
    topListenersByReactions,
    genreCharts,
  };

  // ---- Badges & trophies: crowns for battle champions, trophies for hosts
  // and chart-toppers, badges for listeners and artists — every one earned
  // from the platform's real rows above. Nothing is granted by hand.
  // Badge details never carry exact dollar amounts: the labels name the
  // milestone ("$100+ Tipped"), the detail says what it was for. ----
  type Badge = z.infer<typeof badgeOut>;

  // Battle wins per artist (from decided battle history) and current crowns.
  const battleWinsByArtist = new Map<number, number>();
  for (const r of allBattleResults) {
    if (r.outcome !== "win") continue;
    if (r.winnerTrackId == null) continue;
    const ownerId = trackArtistId.get(r.winnerTrackId);
    if (ownerId != null) battleWinsByArtist.set(ownerId, (battleWinsByArtist.get(ownerId) ?? 0) + 1);
  }
  const artistChartById = new Map(artistChartEntries.map((a) => [a.id, a]));
  const topTrack = topTracksByPlays[0];
  const topArtistPlaysId = topArtistsByPlays[0]?.totalPlays ? topArtistsByPlays[0].id : null;
  const topArtistFollowersId = topArtistsByFollowers[0]?.followerCount ? topArtistsByFollowers[0].id : null;
  const topArtistEarningsId = topArtistsByEarnings[0]?.totalEarningsCents ? topArtistsByEarnings[0].id : null;
  const topHostIds = new Set<number>();
  for (const list of [topHostsByBoostEarnings, topHostsByFollowers, topHostsByPlays, topHostsByTuneIns]) {
    const first = list[0];
    if (first && (first.boostEarningsCents > 0 || first.followerCount > 0 || first.totalPlays > 0 || first.tunedInCount > 0)) topHostIds.add(first.id);
  }

  for (const a of artists) {
    const badges: Badge[] = [];
    const chart = artistChartById.get(a.id);
    const totalReactions = chart?.totalReactions ?? 0;
    const totalComments = chart?.totalComments ?? 0;
    const wins = battleWinsByArtist.get(a.id) ?? 0;
    a.battleWins = wins;

    // Crowns — this artist holds the crown in a genre right now.
    for (const b of battles) {
      if (!b.champion) continue;
      if (trackArtistId.get(b.champion.trackId) !== a.id) continue;
      a.crowns.push({ genre: b.genre, trackId: b.champion.trackId, trackTitle: b.champion.trackTitle, streak: b.championStreak });
      badges.push({
        key: `crown-${b.genre}`,
        label: `${b.genre} Champion`,
        detail: `“${b.champion.trackTitle}” holds the Battle of the Songs crown${b.championStreak >= 2 ? ` — ${b.championStreak} straight wins` : ""}`,
        kind: "crown",
        icon: "crown",
      });
    }
    if (a.crowns.length >= 2) {
      badges.push({ key: "multi-crown", label: "Multi-Crown Holder", detail: `Holding ${a.crowns.length} battle crowns at once`, kind: "trophy", icon: "crown" });
    }
    // Hottest of the Week history — every weekly win stays in the case.
    if (a.hottestWins >= 1) badges.push({ key: "hottest-of-week", label: `Hottest of the Week ×${a.hottestWins}`, detail: `${a.hottestWins} week${a.hottestWins === 1 ? "" : "s"} with the hottest-rated song in the room`, kind: "trophy", icon: "flame" });
    // Battle trophies & streaks.
    if (wins >= 1) badges.push({ key: "battle-winner", label: `Battle Winner ×${wins}`, detail: `${wins} Battle of the Songs win${wins === 1 ? "" : "s"} — first to ${BATTLE_VOTE_GOAL} votes takes it`, kind: "trophy", icon: "swords" });
    const bestStreak = a.crowns.reduce((m, c) => Math.max(m, c.streak), 0);
    if (bestStreak >= 3) badges.push({ key: "win-streak", label: `On Fire — ${bestStreak} Straight Wins`, detail: "Consecutive battle wins defending the crown", kind: "badge", icon: "flame" });
    // Chart #1 trophies.
    if (topTrack && topTrack.artistId === a.id && topTrack.plays > 0) badges.push({ key: "chart-topper", label: "Chart Topper — #1 Track", detail: `“${topTrack.title}” is the most played track on the platform`, kind: "trophy", icon: "trending" });
    if (topArtistPlaysId === a.id) badges.push({ key: "most-played-artist", label: "Most Played Artist — #1", detail: `${a.totalPlays.toLocaleString()} total plays across the catalog`, kind: "trophy", icon: "play" });
    if (topArtistFollowersId === a.id) badges.push({ key: "most-followed-artist", label: "Most Followed Artist — #1", detail: `${a.followerCount} followers — the biggest crowd on the platform`, kind: "trophy", icon: "users" });
    if (topArtistEarningsId === a.id) badges.push({ key: "top-earner", label: "Top Earner — #1", detail: "Kept from tips, boosts and shop sales", kind: "trophy", icon: "dollar" });
    // Play milestones (highest tier only).
    if (a.totalPlays >= 5000) badges.push({ key: "plays-5000", label: "5,000 Plays Club", detail: `${a.totalPlays.toLocaleString()} total plays`, kind: "trophy", icon: "play" });
    else if (a.totalPlays >= 1000) badges.push({ key: "plays-1000", label: "1,000 Plays Club", detail: `${a.totalPlays.toLocaleString()} total plays`, kind: "trophy", icon: "play" });
    else if (a.totalPlays >= 500) badges.push({ key: "plays-500", label: "500 Plays", detail: `${a.totalPlays.toLocaleString()} total plays`, kind: "badge", icon: "play" });
    else if (a.totalPlays >= 100) badges.push({ key: "plays-100", label: "100 Plays Club", detail: `${a.totalPlays.toLocaleString()} total plays`, kind: "badge", icon: "play" });
    // Followers (highest tier only).
    if (a.followerCount >= 25) badges.push({ key: "followers-25", label: "Crowd Favorite — 25+ Followers", detail: `${a.followerCount} listeners following`, kind: "trophy", icon: "users" });
    else if (a.followerCount >= 10) badges.push({ key: "followers-10", label: "Fan Favorite — 10+ Followers", detail: `${a.followerCount} listeners following`, kind: "badge", icon: "users" });
    else if (a.followerCount >= 1) badges.push({ key: "followers-1", label: "First Fan", detail: "First listener followed this profile", kind: "badge", icon: "users" });
    // Tips received (highest tier only).
    if (a.tipsGrossCents >= 10000) badges.push({ key: "tips-100", label: "Tip Jar Star — $100+ Tipped", detail: "Tipped by listeners", kind: "trophy", icon: "dollar" });
    else if (a.tipsGrossCents >= 2500) badges.push({ key: "tips-25", label: "$25+ Tipped", detail: "Tipped by listeners", kind: "badge", icon: "dollar" });
    else if (a.tipsGrossCents > 0) badges.push({ key: "tips-first", label: "Tipped Artist", detail: "Listeners have tipped this artist", kind: "badge", icon: "dollar" });
    // Catalog depth (highest tier only).
    if (a.trackCount >= 10) badges.push({ key: "catalog-10", label: "Deep Vault — 10+ Tracks", detail: `${a.trackCount} tracks on the platform`, kind: "trophy", icon: "list" });
    else if (a.trackCount >= 5) badges.push({ key: "catalog-5", label: "Catalog Builder — 5+ Tracks", detail: `${a.trackCount} tracks on the platform`, kind: "badge", icon: "list" });
    else if (a.trackCount >= 1) badges.push({ key: "catalog-1", label: "On the Board", detail: "First track live on the platform", kind: "badge", icon: "list" });
    // Crowd response.
    if (totalReactions >= 50) badges.push({ key: "reactions-50", label: "Crowd Went Off — 50+ Reactions", detail: `${totalReactions} reactions across their tracks`, kind: "badge", icon: "flame" });
    else if (totalReactions >= 10) badges.push({ key: "reactions-10", label: "Reacted — 10+ Reactions", detail: `${totalReactions} reactions across their tracks`, kind: "badge", icon: "flame" });
    if (totalComments >= 10) badges.push({ key: "comments-10", label: "Talked About — 10+ Comments", detail: `${totalComments} comments on their tracks`, kind: "badge", icon: "message" });
    // Shop sales (highest tier only).
    if (a.shopSalesCount >= 10) badges.push({ key: "shop-10", label: "Shop Mover — 10+ Sold", detail: `${a.shopSalesCount} items sold in the Shop`, kind: "trophy", icon: "bag" });
    else if (a.shopSalesCount >= 1) badges.push({ key: "shop-1", label: "Shop Seller", detail: "First sale in the Shop", kind: "badge", icon: "bag" });
    if (a.isFounder) badges.push({ key: "founder", label: "Founder", detail: "Built The Majik Room", kind: "badge", icon: "star" });

    // Host trophies — only for hosts, only from real station activity.
    if (a.isHost) {
      if (topHostIds.has(a.id)) badges.push({ key: "top-host", label: "Top Host — #1 Station", detail: "Ranked #1 host in a host chart category", kind: "trophy", icon: "trophy" });
      if (a.boostEarningsCents >= 5000) badges.push({ key: "host-boost-50", label: "Boost Star — $50+ Kept", detail: "Kept from boosts on this station", kind: "trophy", icon: "zap" });
      else if (a.boostEarningsCents >= 1000) badges.push({ key: "host-boost-10", label: "Boost Earner — $10+ Kept", detail: "Kept from boosts on this station", kind: "badge", icon: "zap" });
      else if (a.boostCount >= 1) badges.push({ key: "host-boost-1", label: "First Boost", detail: "This station has been boosted", kind: "badge", icon: "zap" });
      const tuneIns = tunedByHost.get(a.id) ?? 0;
      if (tuneIns >= 25) badges.push({ key: "host-tuneins-25", label: "Crowd Puller — 25+ Tune-Ins", detail: `${tuneIns} listeners tuned in live`, kind: "trophy", icon: "radio" });
      else if (tuneIns >= 1) badges.push({ key: "host-tuneins-1", label: "On Air", detail: "Listeners have tuned in to this station live", kind: "badge", icon: "radio" });
      const sessionCount = sessionsByHost.get(a.id) ?? 0;
      if (sessionCount >= 5) badges.push({ key: "host-sessions-5", label: "Seasoned Host — 5+ Live Sessions", detail: `${sessionCount} live sessions hosted`, kind: "trophy", icon: "mic" });
      else if (sessionCount >= 1) badges.push({ key: "host-sessions-1", label: "Went Live", detail: "Hosted a live session on the platform", kind: "badge", icon: "mic" });
      if (a.usesCustomBoostPricing) badges.push({ key: "host-own-prices", label: "Own Prices", detail: "This host sets their own boost prices", kind: "badge", icon: "zap" });
    }

    // Crowns first, then trophies, then badges — the shelf reads in rank order.
    const rank = { crown: 0, trophy: 1, badge: 2 } as const;
    a.badges = badges.sort((x, y) => rank[x.kind] - rank[y.kind]);
  }

  // Listener badges — ranked and milestone badges for every listener name.
  const listenersByScore = [...allListeners].sort((x, y) => y.score - x.score);
  const overallRank = new Map(listenersByScore.map((l, i) => [l.name, i + 1]));
  const topTipperName = topListenersByTips[0]?.tipsCents ? topListenersByTips[0].name : null;
  const topSupporterName = topListenersBySupport[0]?.totalSpendCents ? topListenersBySupport[0].name : null;
  for (const l of allListeners) {
    const badges: Badge[] = [];
    const rankPos = overallRank.get(l.name) ?? 999;
    if (l.score > 0 && rankPos === 1) badges.push({ key: "listener-top-1", label: "Top Listener — #1 Overall", detail: `${l.score} pts — the most active listener on the platform`, kind: "trophy", icon: "trophy" });
    else if (l.score > 0 && rankPos <= 3) badges.push({ key: "listener-top-3", label: `Top 3 Listener — #${rankPos}`, detail: `${l.score} pts on the listeners chart`, kind: "badge", icon: "medal" });
    else if (l.score > 0 && rankPos <= 20) badges.push({ key: "listener-top-20", label: `Top 20 Listener — #${rankPos}`, detail: `${l.score} pts on the listeners chart`, kind: "badge", icon: "medal" });
    if (topTipperName === l.name) badges.push({ key: "listener-top-tipper", label: "Top Tipper — #1", detail: "Tipped to artists", kind: "trophy", icon: "dollar" });
    if (topSupporterName === l.name && topTipperName !== l.name) badges.push({ key: "listener-top-supporter", label: "Biggest Supporter — #1", detail: "Spent supporting artists", kind: "trophy", icon: "heart" });
    if (l.totalActions >= 100) badges.push({ key: "actions-100", label: "Majik Regular — 100+ Actions", detail: `${l.totalActions} actions across the platform`, kind: "trophy", icon: "sparkles" });
    else if (l.totalActions >= 50) badges.push({ key: "actions-50", label: "Platform Regular — 50+ Actions", detail: `${l.totalActions} actions across the platform`, kind: "badge", icon: "sparkles" });
    if (l.tipsCount >= 10) badges.push({ key: "tips-10", label: "Big Tipper — 10+ Tips", detail: `${l.tipsCount} tips sent`, kind: "badge", icon: "dollar" });
    else if (l.tipsCount >= 5) badges.push({ key: "tips-5", label: "Tipper — 5+ Tips", detail: `${l.tipsCount} tips sent`, kind: "badge", icon: "dollar" });
    else if (l.tipsCount >= 1) badges.push({ key: "tips-1", label: "First Tip", detail: "Tipped an artist", kind: "badge", icon: "dollar" });
    if (l.totalSpendCents >= 10000) badges.push({ key: "spend-100", label: "Super Supporter — $100+ Spent", detail: "Across tips, boosts and the Shop", kind: "trophy", icon: "heart" });
    else if (l.totalSpendCents >= 2500) badges.push({ key: "spend-25", label: "Supporter — $25+ Spent", detail: "Across tips, boosts and the Shop", kind: "badge", icon: "heart" });
    if (l.boostsCount >= 5) badges.push({ key: "boosts-5", label: "Boost Crew — 5+ Boosts", detail: `${l.boostsCount} tracks boosted onto stations`, kind: "badge", icon: "zap" });
    else if (l.boostsCount >= 1) badges.push({ key: "boosts-1", label: "Booster", detail: "Boosted a track onto a host station", kind: "badge", icon: "zap" });
    if (l.commentsCount >= 20) badges.push({ key: "comments-20", label: "Commentator — 20+ Comments", detail: `${l.commentsCount} comments posted`, kind: "badge", icon: "message" });
    else if (l.commentsCount >= 5) badges.push({ key: "comments-5", label: "Voice in the Crowd — 5+ Comments", detail: `${l.commentsCount} comments posted`, kind: "badge", icon: "message" });
    if (l.reactionsCount >= 25) badges.push({ key: "reactions-25", label: "Reaction Machine — 25+ Reactions", detail: `${l.reactionsCount} reactions given`, kind: "badge", icon: "flame" });
    else if (l.reactionsCount >= 10) badges.push({ key: "reactions-10", label: "Reactor — 10+ Reactions", detail: `${l.reactionsCount} reactions given`, kind: "badge", icon: "flame" });
    if (l.followsCount >= 5) badges.push({ key: "follows-5", label: "Super Fan — Follows 5+ Artists", detail: `Following ${l.followsCount} artists`, kind: "badge", icon: "users" });
    else if (l.followsCount >= 1) badges.push({ key: "follows-1", label: "Fan", detail: "Following artists on the platform", kind: "badge", icon: "users" });
    if (l.savesCount >= 15) badges.push({ key: "saves-15", label: "Archivist — 15+ Saved Tracks", detail: `${l.savesCount} tracks in their library`, kind: "badge", icon: "bookmark" });
    else if (l.savesCount >= 5) badges.push({ key: "saves-5", label: "Collector — 5+ Saved Tracks", detail: `${l.savesCount} tracks in their library`, kind: "badge", icon: "bookmark" });
    if (l.playlistsCount >= 3) badges.push({ key: "playlists-3", label: "Playlist Maker — 3+ Playlists", detail: `${l.playlistsCount} playlists built`, kind: "badge", icon: "list" });
    else if (l.playlistsCount >= 1) badges.push({ key: "playlists-1", label: "Curator", detail: "Built a playlist", kind: "badge", icon: "list" });
    if (l.requestsCount >= 3) badges.push({ key: "requests-3", label: "Request Regular — 3+ Requests", detail: `${l.requestsCount} songs requested on live stations`, kind: "badge", icon: "mic" });
    else if (l.requestsCount >= 1) badges.push({ key: "requests-1", label: "Requester", detail: "Requested a song on a live station", kind: "badge", icon: "mic" });
    if (l.purchasesCount >= 5) badges.push({ key: "purchases-5", label: "Shop Regular — 5+ Purchases", detail: `${l.purchasesCount} Shop purchases`, kind: "badge", icon: "bag" });
    else if (l.purchasesCount >= 1) badges.push({ key: "purchases-1", label: "Shopper", detail: "Bought music or merch in the Shop", kind: "badge", icon: "bag" });
    if (l.battleVotesCount >= 10) badges.push({ key: "battle-votes-10", label: "Battle Judge — 10+ Battle Votes", detail: `${l.battleVotesCount} votes cast in Battle of the Songs`, kind: "badge", icon: "swords" });
    else if (l.battleVotesCount >= 1) badges.push({ key: "battle-votes-1", label: "Battle Voter", detail: "Voted in Battle of the Songs", kind: "badge", icon: "swords" });
    const rank = { crown: 0, trophy: 1, badge: 2 } as const;
    l.badges = badges.sort((x, y) => rank[x.kind] - rank[y.kind]);
  }
  const listenerProfiles: z.infer<typeof listenerChartOut>[] = listenersByScore;
  const crownsHeldCount = artists.reduce((sum, a) => sum + a.crowns.length, 0);
  const trophiesEarnedCount =
    artists.reduce((sum, a) => sum + a.badges.filter((b) => b.kind === "trophy").length, 0) +
    allListeners.reduce((sum, l) => sum + l.badges.filter((b) => b.kind === "trophy").length, 0);
  const badgesEarnedCount =
    artists.reduce((sum, a) => sum + a.badges.length, 0) + allListeners.reduce((sum, l) => sum + l.badges.length, 0);

  // Private stats: money an artist keeps is only ever sent to the account
  // that owns the profile. Everyone else gets the public profile with the
  // money fields zeroed — the client only shows the stats line to the owner,
  // and the numbers never reach anyone else's browser at all. Public counts
  // (tracks, plays, followers) stay: plays already show on every track row
  // and follower names already show on the profile.
  const viewerArtistRow = viewerArtistId != null ? artistRows.find((a) => a.id === viewerArtistId) : undefined;
  const viewer = ctx.user
    ? {
        id: ctx.user.id,
        email: ctx.user.email,
        displayName: ctx.user.displayName,
        artistId: ctx.user.artistId,
        freeBoostsBalance: viewerArtistRow?.freeBoostsBalance ?? 0,
        listener: viewerListener,
      }
    : null;
  for (const a of artists) {
    // Owner and founder see the money; everyone else gets zeros.
    if (viewerArtistId !== a.id && !viewerIsFounder) {
      a.tipsCents = 0;
      a.tipsGrossCents = 0;
      a.platformCutFromTipsCents = 0;
      a.boostEarningsCents = 0;
      a.boostsGrossCents = 0;
      a.platformCutFromBoostsCents = 0;
      a.boostCount = 0;
      a.shopGrossCents = 0;
      a.shopEarningsCents = 0;
      a.platformCutFromShopCents = 0;
      a.shopSalesCount = 0;
    }
  }
  // Per-track boost dollars are money too: only the track's owner and
  // the founder see them; everyone else keeps the boost count.
  for (const t of tracks) {
    if (t.artistId !== viewerArtistId && !viewerIsFounder) t.boostTotalCents = 0;
  }
  for (const entry of trackChartEntries) {
    if (entry.artistId !== viewerArtistId && !viewerIsFounder) entry.boostTotalCents = 0;
  }
  // A song's battle opt-in is the owner's choice — other viewers get the
  // public matchup from the battles list, not the per-track flag.
  for (const t of tracks) {
    if (t.artistId !== viewerArtistId && !viewerIsFounder) t.battleOptIn = false;
  }
  // Charts stay public by White's call — rank order and counts were
  // computed above, before this strip — but the exact money behind the
  // ranks doesn't ride along: every chart entry's dollar fields are
  // zeroed for everyone but the artist/host they belong to. The top
  // lists hold the same entry objects, so zeroing the entries covers
  // every list. Badges were already computed above, so the top-earner
  // and chart #1 badges still land.
  for (const entry of artistChartEntries) {
    if (entry.id !== viewerArtistId && !viewerIsFounder) {
      entry.tipsGrossCents = 0;
      entry.tipsKeptCents = 0;
      entry.boostEarningsCents = 0;
      entry.boostsGrossCents = 0;
      entry.shopGrossCents = 0;
      entry.shopEarningsCents = 0;
      entry.totalEarningsCents = 0;
    }
  }
  for (const entry of hostChartEntries) {
    if (entry.id !== viewerArtistId && !viewerIsFounder) {
      entry.boostsGrossCents = 0;
      entry.boostEarningsCents = 0;
      entry.tipsKeptCents = 0;
    }
  }
  // Listener spend totals are private to that listener — each name's
  // money comes only from rows this caller owns (their browser/account
  // identity, or a legacy row under a name their account owns). A caller
  // who merely knows a listener's name sees zeros, and two listeners
  // sharing a display name never see each other's spend. Counts and
  // scores stay: they rank the leaderboard.
  const myTipsCents = new Map<string, number>();
  const myBoostsCents = new Map<string, number>();
  const myPurchasesCents = new Map<string, number>();
  const addMySpend = (map: Map<string, number>, name: string, cents: number, ownerKey: string | null) => {
    if (!ownsRow(ownerKey, name)) return;
    const key = name.trim().toLowerCase();
    map.set(key, (map.get(key) ?? 0) + cents);
  };
  for (const tip of allTips) addMySpend(myTipsCents, tip.tipperName, tip.amountCents, tip.ownerKey);
  for (const b of allBoosts) addMySpend(myBoostsCents, b.boosterName, b.amountCents, b.ownerKey);
  for (const o of allShopOrders) addMySpend(myPurchasesCents, o.buyerName, o.amountCents, o.ownerKey);
  for (const entry of allListeners) {
    entry.tipsCents = myTipsCents.get(entry.name) ?? 0;
    entry.boostsCents = myBoostsCents.get(entry.name) ?? 0;
    entry.purchasesCents = myPurchasesCents.get(entry.name) ?? 0;
    entry.totalSpendCents = entry.tipsCents + entry.boostsCents + entry.purchasesCents;
  }

  // Artist Spotlight payload: public fields only, built from the same
  // artist/track rows the directory uses. The public `spotlight` is
  // live only once startsAt has passed — a scheduled pick never leaks
  // to guests early. The founder also gets `founderSpotlight` (the
  // current pick scheduled or live) to verify what's set. If the
  // artist or featured track is gone, there is no spotlight.
  const spotlightPayload = ((): z.infer<typeof spotlightOut> | null => {
    if (!currentSpotlightRow) return null;
    const artist = artists.find((a) => a.id === currentSpotlightRow.artistId);
    const track = tracks.find((t) => t.id === currentSpotlightRow.trackId);
    // A profile-only song never rides the front page — if the featured
    // track was flipped profile-only after the pick, there is no
    // spotlight until the founder picks a public song.
    if (!artist || !track || track.artistId !== artist.id || track.profileOnly) return null;
    return {
      id: currentSpotlightRow.id,
      artistId: artist.id,
      artistName: artist.name,
      avatarUrl: artist.avatarUrl,
      isHost: artist.isHost,
      genre: artist.genre,
      trackId: track.id,
      trackTitle: track.title,
      coverUrl: track.coverUrl,
      audioUrl: track.audioUrl,
      startsAt: currentSpotlightRow.startsAt.toISOString(),
    };
  })();
  // A spotlight runs one week from its start, then it is over — for
  // guests and for the founder's own display alike.
  const spotlightEnded =
    currentSpotlightRow != null &&
    Date.now() >= currentSpotlightRow.startsAt.getTime() + 7 * 24 * 60 * 60 * 1000;
  const spotlightIsLive =
    spotlightPayload != null &&
    currentSpotlightRow != null &&
    currentSpotlightRow.startsAt.getTime() <= Date.now() &&
    !spotlightEnded;

  // Community Room unread badge: messages since this artist last
  // visited the room (not their own, not deleted). No read marker yet
  // means never visited — history is not unread, badge stays 0.
  let communityUnreadCount = 0;
  if (viewerArtistId != null) {
    const readRows = await db
      .select()
      .from(schema.communityReads)
      .where(eq(schema.communityReads.artistId, viewerArtistId))
      .limit(1);
    if (readRows[0]) {
      const unreadRows = await db
        .select({ id: schema.communityMessages.id })
        .from(schema.communityMessages)
        .where(
          and(
            gt(schema.communityMessages.id, readRows[0].lastReadMessageId),
            ne(schema.communityMessages.artistId, viewerArtistId),
            isNull(schema.communityMessages.deletedAt),
          ),
        );
      communityUnreadCount = unreadRows.length;
    }
  }
  // The viewer's own notifications for the bell: their rows only,
  // newest first, unread counted across the whole inbox (not just the
  // slice the panel shows). Guests and artist-less accounts have none.
  let notificationRows: (typeof schema.notifications.$inferSelect)[] = [];
  if (viewerArtistId != null) {
    notificationRows = await db
      .select()
      .from(schema.notifications)
      .where(eq(schema.notifications.artistId, viewerArtistId))
      .orderBy(desc(schema.notifications.id));
  }
  const notificationUnreadCount = notificationRows.filter((n) => n.readAt == null).length;
  // Founder Review queue: the reported community messages themselves.
  const reportedCommunityMessages = new Map<number, { body: string; artistId: number }>();
  if (viewerIsFounder && communityReportRows.length > 0) {
    const rows = await db
      .select()
      .from(schema.communityMessages)
      .where(inArray(schema.communityMessages.id, communityReportRows.map((r) => r.messageId)));
    for (const row of rows) reportedCommunityMessages.set(row.id, { body: row.body, artistId: row.artistId });
  }

  // Host watchdog (founder-only): every submission or boost that
  // reached a host and is still unplayed HOST_WATCHDOG_OVERDUE_MS
  // later, derived from the real records — no tracking table. A
  // submission waits as an offline row (derived status 'pending', or
  // 'queued' while its live-queue item is unplayed) or as an unplayed
  // item in a live session's queue that no offline row claims. A
  // boost rides the same entries — it IS a queue /
  // offline entry under the booster's name — so a boost matched to a
  // waiting entry upgrades that row to a boost; a boost with no entry
  // left counts as played only when a played queue item on that
  // host's station covers it (a session still running at boost time
  // or ended after it), otherwise the obligation vanished unplayed
  // and the boost still counts. The weekly coldest boost is the
  // platform's own free promo, never a watchdog row; refunded boosts
  // are already out of allBoosts; songs that no longer exist can't
  // be played and drop out. One row per host + song + sender.
  const hostWatchdogRows: z.infer<typeof hostWatchdogOut>[] = (() => {
    if (!viewerIsFounder) return [];
    const normName = (n: string | null | undefined) => (n ?? "").trim().toLowerCase();
    const keyOf = (hostId: number, trackId: number, name: string | null | undefined) =>
      `${hostId}|${trackId}|${normName(name)}`;
    type Obligation = {
      id: string;
      hostArtistId: number;
      trackId: number;
      senderName: string;
      kind: "submission" | "boost";
      paid: boolean;
      waitingSince: Date;
    };
    const obligations = new Map<string, Obligation>();
    const anySessionById = new Map(allLiveSessionRows.map((s) => [s.id, s]));
    const liveSessionById = new Map(liveSessionRows.map((s) => [s.id, s]));
    // Earliest unplayed queue-item time per entry — a submission a
    // show parked back to waiting keeps its original wait start.
    const earliestUnplayedItemAt = new Map<string, Date>();
    for (const q of liveQueueRows) {
      if (q.isSubmission !== 1 || q.isColdestBoost === 1 || q.played === 1) continue;
      const sess = anySessionById.get(q.sessionId);
      if (!sess) continue;
      const k = keyOf(sess.hostArtistId, q.trackId, q.submittedBy);
      const prev = earliestUnplayedItemAt.get(k);
      if (!prev || q.createdAt < prev) earliestUnplayedItemAt.set(k, q.createdAt);
    }
    // Offline rows still waiting, per the derived status above.
    const offlineClaimCount = new Map<string, number>();
    for (const s of offlineSubmissionRows) {
      if (s.isColdestBoost === 1 || !trackById.has(s.trackId)) continue;
      const derived = derivedOfflineStatus.get(s.id) ?? s.status;
      if (derived !== "pending" && derived !== "queued") continue;
      const k = keyOf(s.hostArtistId, s.trackId, s.submittedBy);
      offlineClaimCount.set(k, (offlineClaimCount.get(k) ?? 0) + 1);
      const itemAt = earliestUnplayedItemAt.get(k);
      const since = itemAt && itemAt < s.createdAt ? itemAt : s.createdAt;
      const existing = obligations.get(k);
      if (!existing || since < existing.waitingSince) {
        obligations.set(k, {
          id: `offline-${s.id}`,
          hostArtistId: s.hostArtistId,
          trackId: s.trackId,
          senderName: s.submittedBy ?? "",
          kind: "submission",
          paid: false,
          waitingSince: since,
        });
      }
    }
    // Submissions made during a live show: unplayed queue items in a
    // live session that no waiting offline row claims (each offline
    // row claims at most one, the same discipline as the derived
    // status). The item on air right now is playing, not skipped.
    for (const q of liveQueueRows) {
      if (q.isSubmission !== 1 || q.isColdestBoost === 1 || q.played === 1) continue;
      const sess = liveSessionById.get(q.sessionId);
      if (!sess || sess.currentQueueItemId === q.id || !trackById.has(q.trackId)) continue;
      const k = keyOf(sess.hostArtistId, q.trackId, q.submittedBy);
      const claims = offlineClaimCount.get(k) ?? 0;
      if (claims > 0) {
        offlineClaimCount.set(k, claims - 1);
        continue;
      }
      if (!obligations.has(k)) {
        obligations.set(k, {
          id: `queue-${q.id}`,
          hostArtistId: sess.hostArtistId,
          trackId: q.trackId,
          senderName: q.submittedBy ?? "",
          kind: "submission",
          paid: false,
          waitingSince: q.createdAt,
        });
      }
    }
    // Boosts: attach to a waiting entry when one matches; otherwise
    // only a real play on that host's station settles them.
    for (const b of allBoosts) {
      if (!trackById.has(b.trackId)) continue;
      const k = keyOf(b.hostArtistId, b.trackId, b.boosterName);
      const paid = b.paymentStatus === "paid" && b.amountCents > 0;
      const existing = obligations.get(k);
      if (existing) {
        existing.kind = "boost";
        existing.paid = existing.paid || paid;
        if (b.createdAt < existing.waitingSince) existing.waitingSince = b.createdAt;
        continue;
      }
      const playedOnStation = liveQueueRows.some((q) => {
        if (q.trackId !== b.trackId || q.played !== 1) return false;
        const sess = anySessionById.get(q.sessionId);
        if (!sess || sess.hostArtistId !== b.hostArtistId) return false;
        return sess.endedAt == null || sess.endedAt >= b.createdAt;
      });
      if (playedOnStation) continue;
      obligations.set(k, {
        id: `boost-${b.id}`,
        hostArtistId: b.hostArtistId,
        trackId: b.trackId,
        senderName: b.boosterName ?? "",
        kind: "boost",
        paid,
        waitingSince: b.createdAt,
      });
    }
    const cutoff = Date.now() - HOST_WATCHDOG_OVERDUE_MS;
    return [...obligations.values()]
      .filter((o) => o.waitingSince.getTime() <= cutoff)
      .sort((a, b) => a.waitingSince.getTime() - b.waitingSince.getTime())
      .map((o) => ({
        id: o.id,
        hostArtistId: o.hostArtistId,
        hostName: artistName.get(o.hostArtistId) ?? "Unknown host",
        trackId: o.trackId,
        trackTitle: trackById.get(o.trackId)?.title ?? "Untitled track",
        senderName: o.senderName,
        kind: o.kind,
        paid: o.paid,
        waitingSince: o.waitingSince.toISOString(),
      }));
  })();

  // Stations (Host Premium doors): every host's primary station plus
  // any second station, each labeled with its host. The public slug
  // rides along only while the owner holds Host Premium right now —
  // a lapse hides it, a resubscribe brings it back, and the saved
  // name is never deleted. The owner always sees their own saved
  // slug (ownerSlug) so their host settings can show the link they
  // picked even mid-lapse.
  const stations: z.infer<typeof stationOut>[] = stationRows.map((st) => {
    const host = artistById.get(st.hostArtistId);
    const hostPremium = premiumKinds.get(st.hostArtistId)?.has("host_premium") === true;
    const live = liveSessionRows.find((s) => s.hostArtistId === st.hostArtistId && effSessionStationId(s) === st.id) ?? null;
    const externalLive = st.isPrimary === 1 && host?.isLive === 1;
    return {
      id: st.id,
      hostArtistId: st.hostArtistId,
      hostName: host?.name ?? "Unknown host",
      name: st.name,
      isPrimary: st.isPrimary === 1,
      slug: hostPremium ? st.slug : null,
      ownerSlug: viewerArtistId === st.hostArtistId ? st.slug : null,
      isLive: live != null || externalLive,
      liveSessionId: live?.id ?? null,
      liveTitle: live?.title ?? (externalLive ? (host?.liveTitle ?? "") : ""),
    };
  });

  return {
    viewer,
    charts,
    artists,
    stations,
    // The full track list: profile-only songs are visible and playable
    // to everyone on their artist's profile — they only stay out of the
    // feed and the public lists (charts), which are computed separately.
    tracks,
    liveSessions,
    // Tracks sent to hosts while they were offline — 'pending' ones are
    // waiting for the host's next live show; 'queued' ones already moved
    // into a live session's queue. The host sees them on their profile;
    // listeners see the queue state on the Live tab.
    offlineSubmissions: offlineSubmissionRows.map((s) => {
      const track = trackById.get(s.trackId);
      return {
        id: s.id,
        hostArtistId: s.hostArtistId,
        stationId: s.stationId ?? null,
        trackId: s.trackId,
        trackTitle: track ? track.title : null,
        trackArtistName: track ? (artistName.get(track.artistId) ?? null) : null,
        submittedBy: s.submittedBy ?? "",
        isColdestBoost: s.isColdestBoost === 1,
        // Derived above: queued+unplayed = in the live queue (WAITING
        // there), queued+played = 'played', queued with no
        // queue item claiming it = 'pending' waiting. Never invisible.
        status: derivedOfflineStatus.get(s.id) ?? s.status,
        createdAt: s.createdAt.toISOString(),
      };
    }),
    // Boosts are the host's private ledger — a host sees only boosts to
    // their own station. Logged out, that list is empty.
    boosts: topByIdDesc(allBoosts.filter((b) => b.hostArtistId === viewerArtistId), 100).map((b) => {
      const split = boostSplitForRow(b);
      const trackOwnerId = trackArtistId.get(b.trackId);
      return {
        id: b.id,
        trackId: b.trackId,
        trackTitle: trackTitle.get(b.trackId) ?? null,
        trackArtistName: trackOwnerId != null ? (artistName.get(trackOwnerId) ?? null) : null,
        hostArtistId: b.hostArtistId,
        hostName: artistName.get(b.hostArtistId) ?? "Unknown host",
        stationName: stationNameByArtist.get(b.hostArtistId) ?? "",
        boosterName: b.boosterName,
        amountCents: b.amountCents,
        platformFeeCents: split.platformFeeCents,
        hostShareCents: split.hostShareCents,
        tierName: b.tierName || tierNameForAmount(b.amountCents),
        message: b.message,
        paymentStatus: b.paymentStatus,
        createdAt: b.createdAt.toISOString(),
      };
    }),
    // Tips are the tipped artist's private ledger — an artist sees only
    // tips to their own profile. Logged out, that list is empty.
    tips: topByIdDesc(allTips.filter((tip) => tip.artistId === viewerArtistId), 50).map((tip) => {
      const split = tipSplitForRow(tip);
      return {
        id: tip.id,
        artistId: tip.artistId,
        artistName: artistName.get(tip.artistId) ?? "Unknown artist",
        trackId: tip.trackId ?? null,
        trackTitle: tip.trackId != null ? (trackTitle.get(tip.trackId) ?? null) : null,
        tipperName: tip.tipperName,
        amountCents: tip.amountCents,
        platformFeeCents: split.platformFeeCents,
        artistShareCents: split.artistShareCents,
        message: tip.message,
        createdAt: tip.createdAt.toISOString(),
      };
    }),
    // Reports are founder-only: reporter names, reasons and details go
    // to the review queue, never to the public payload.
    reports: viewerIsFounder
      ? [
          ...reportRows.filter((r) => r.status === "pending").slice(0, 200),
          ...reportRows.filter((r) => r.status !== "pending").slice(0, 50),
        ].map((r) => {
          const ownerId = trackArtistId.get(r.trackId);
          return {
            id: r.id,
            trackId: r.trackId,
            trackTitle: trackTitle.get(r.trackId) ?? null,
            artistName: ownerId != null ? (artistName.get(ownerId) ?? null) : null,
            reporterName: r.reporterName,
            reason: r.reason,
            details: r.details,
            status: r.status,
            createdAt: r.createdAt.toISOString(),
          };
        })
      : [],
    communityReports: viewerIsFounder
      ? [
          ...communityReportRows.filter((r) => r.status === "pending").slice(0, 200),
          ...communityReportRows.filter((r) => r.status !== "pending").slice(0, 50),
        ].map((r) => {
          const msg = reportedCommunityMessages.get(r.messageId);
          return {
            id: r.id,
            messageId: r.messageId,
            messageBody: msg ? msg.body : null,
            authorName: msg ? (artistName.get(msg.artistId) ?? null) : null,
            reporterName: r.reporterName,
            reason: r.reason,
            details: r.details,
            status: r.status,
            createdAt: r.createdAt.toISOString(),
          };
        })
      : [],
    communityUnreadCount,
    notifications: topByIdDesc(notificationRows, 50).map((n) => ({
      id: n.id,
      kind: n.kind,
      body: n.body,
      createdAt: n.createdAt.toISOString(),
      readAt: n.readAt ? n.readAt.toISOString() : null,
    })),
    notificationUnreadCount,
    comments: (() => {
      // Newest 200 platform-wide, plus the viewer's own tracks' newest
      // comments so moderation never loses them to the cap.
      const picked = new Map<number, (typeof allComments)[number]>();
      for (const c of topByIdDesc(allComments, 200)) picked.set(c.id, c);
      if (viewerArtistId != null) {
        const mine = allComments.filter((c) => trackArtistId.get(c.trackId) === viewerArtistId);
        for (const c of topByIdDesc(mine, 200)) picked.set(c.id, c);
      }
      return [...picked.values()].sort((a, b) => b.id - a.id);
    })().map((c) => {
      const ownerId = trackArtistId.get(c.trackId);
      return {
        id: c.id,
        trackId: c.trackId,
        trackTitle: trackTitle.get(c.trackId) ?? null,
        trackArtistName: ownerId != null ? (artistName.get(ownerId) ?? null) : null,
        authorName: c.authorName,
        body: c.body,
        createdAt: c.createdAt.toISOString(),
      };
    }),
    follows: followRows.map((f) => ({
      id: f.id,
      artistId: f.artistId,
      artistName: artistName.get(f.artistId) ?? "Unknown artist",
      followerName: f.followerName,
      createdAt: f.createdAt.toISOString(),
    })),
    shopProducts,
    // Shop orders are the seller's private ledger — an artist sees only
    // orders for their own products. Logged out, that list is empty.
    shopOrders: topByIdDesc(
      allShopOrders.filter((o) => {
        const product = productById.get(o.productId);
        return product != null && product.artistId === viewerArtistId;
      }),
      100,
    )
      .map((o) => {
      const split = shopSplitForRow(o);
      const product = productById.get(o.productId);
      return {
        id: o.id,
        productId: o.productId,
        productTitle: product ? product.title : null,
        productKind: product ? product.kind : null,
        artistId: product ? product.artistId : null,
        artistName: product ? (artistName.get(product.artistId) ?? null) : null,
        buyerName: o.buyerName,
        quantity: o.quantity,
        amountCents: o.amountCents,
        platformFeeCents: split.platformFeeCents,
        artistShareCents: split.artistShareCents,
        createdAt: o.createdAt.toISOString(),
      };
    }),
    // Host subscriptions carry billing names and emails — an artist sees
    // only their own subscription. Logged out, that list is empty.
    hostSubscriptions: hostRows.filter((h) => h.artistId === viewerArtistId).slice(0, 50).map((h) => ({
      id: h.id,
      artistId: h.artistId,
      artistName: artistName.get(h.artistId) ?? "Unknown artist",
      subscriberName: h.subscriberName,
      email: h.email,
      stationName: h.stationName,
      planName: h.planName,
      priceCents: h.priceCents,
      status: h.status,
      createdAt: h.createdAt.toISOString(),
    })),
    // Reel Shelf subscriptions carry billing names and emails — an
    // artist sees only their own, exactly like host subscriptions.
    reelSubscriptions: reelSubRows.filter((s) => s.artistId === viewerArtistId).slice(0, 50).map((s) => ({
      id: s.id,
      artistId: s.artistId,
      artistName: artistName.get(s.artistId) ?? "Unknown artist",
      subscriberName: s.subscriberName,
      email: s.email,
      planName: s.planName,
      priceCents: s.priceCents,
      status: s.status,
      reelCount: reelRows.filter((r) => r.artistId === s.artistId).length,
      createdAt: s.createdAt.toISOString(),
    })),
    reels,
    // Free host months are founder-only to see in full: the founder gets
    // every grant, an artist gets only their own, and nobody else gets any.
    freeHostMonths: (() => {
      const viewerArtistId = ctx.user?.artistId ?? null;
      const viewerIsFounder =
        viewerArtistId != null && artistRows.some((a) => a.id === viewerArtistId && a.isFounder === 1);
      const visibleGrants = viewerIsFounder
        ? grantRows
        : viewerArtistId != null
          ? grantRows.filter((g) => g.artistId === viewerArtistId)
          : [];
      return visibleGrants.map((g) => ({
        id: g.id,
        artistId: g.artistId,
        artistName: artistName.get(g.artistId) ?? "Unknown artist",
        startsAt: g.startsAt.toISOString(),
        endsAt: g.endsAt.toISOString(),
        status: g.status,
        createdAt: g.createdAt.toISOString(),
      }));
    })(),
    // Founder gifts get the same privacy as free host months: the
    // founder sees every gift, an artist sees only their own, and
    // nobody else sees any.
    founderGrants: (() => {
      const visibleGifts = viewerIsFounder
        ? founderGrantRows
        : viewerArtistId != null
          ? founderGrantRows.filter((g) => g.artistId === viewerArtistId)
          : [];
      return visibleGifts.map((g) => ({
        id: g.id,
        artistId: g.artistId,
        artistName: artistName.get(g.artistId) ?? "Unknown artist",
        kind: g.kind,
        startsAt: g.startsAt.toISOString(),
        endsAt: g.endsAt.toISOString(),
        revokedAt: g.revokedAt ? g.revokedAt.toISOString() : null,
        live: founderGrantIsLive(g),
        createdAt: g.createdAt.toISOString(),
      }));
    })(),
    // Host invites get the same privacy as free months: the founder
    // sees every invite, an artist sees only their own, nobody else
    // sees any.
    hostInvites: (() => {
      const visibleInvites = viewerIsFounder
        ? inviteRows
        : viewerArtistId != null
          ? inviteRows.filter((i) => i.artistId === viewerArtistId)
          : [];
      return visibleInvites.map((i) => ({
        id: i.id,
        artistId: i.artistId,
        artistName: artistName.get(i.artistId) ?? "Unknown artist",
        status: i.status,
        createdAt: i.createdAt.toISOString(),
      }));
    })(),
    // Host watchdog rows were computed founder-only above; every
    // other viewer already holds an empty list.
    hostWatchdog: hostWatchdogRows,
    battleWatchdog: battleWatchdogRows,
    spotlight: spotlightIsLive ? spotlightPayload : null,
    founderSpotlight: viewerIsFounder && !spotlightEnded ? spotlightPayload : null,
    tapInTotal,
    playlists,
    librarySaves,
    queueItems,
    songRequests,
    battles,
    battleResults,
    battleCrowns,
    battleOfTheDay,
    latestCrown,
    weeklyCharts,
    battleVoteGoal: BATTLE_VOTE_GOAL,
    listenerProfiles,
    listenerAccounts,
    hostPlan: {
      name: "Host",
      priceCents: HOST_PRICE_CENTS,
      interval: "month",
    },
    reelShelfPlan: {
      name: "Reel Shelf",
      priceCents: SHELF_PRICE_CENTS,
      interval: "month",
      slots: REEL_SLOTS,
    },
    // Front-Page Highlight: the settled line, public where the front
    // page is public. The current rental rides with its reel's served
    // video and its artist's public profile fields; the line length
    // counts the rentals waiting behind it; an artist's own rentals
    // ride only to that artist.
    frontHighlight: (() => {
      const current = highlightChain.find((e) => e.status === "active");
      if (!current) return null;
      const artist = artists.find((a) => a.id === current.row.artistId);
      const reel = reels.find((r) => r.id === current.row.reelId);
      if (!artist || !reel || !current.endsAt) return null;
      return {
        id: current.row.id,
        artistId: artist.id,
        artistName: artist.name,
        avatarUrl: artist.avatarUrl,
        reelId: reel.id,
        videoUrl: reel.videoUrl,
        durationSec: reel.durationSec,
        endsAt: current.endsAt.toISOString(),
      };
    })(),
    highlightLineCount: highlightChain.filter((e) => e.status === "queued").length,
    myHighlights:
      viewerArtistId == null
        ? []
        : highlightChain
            .filter((e) => e.row.artistId === viewerArtistId)
            .slice(-20)
            .map((e) => ({
              id: e.row.id,
              reelId: e.row.reelId,
              status: e.status,
              position: e.position,
              startsAt: e.startsAt?.toISOString() ?? null,
              endsAt: e.endsAt?.toISOString() ?? null,
              createdAt: e.row.createdAt.toISOString(),
            })),
    highlightPlan: {
      name: "Front-Page Highlight",
      priceCents: HIGHLIGHT_PRICE_CENTS,
      hours: HIGHLIGHT_DURATION_MS / (60 * 60 * 1000),
    },
    // Premium: subscriptions ride with the same privacy as the other
    // subscription tables — the founder sees none of these, an artist
    // sees only their own rows.
    premiumSubscriptions: premiumSubRows
      .filter((s) => viewerArtistId != null && s.artistId === viewerArtistId)
      .map((s) => ({
        id: s.id,
        artistId: s.artistId,
        kind: s.kind,
        subscriberName: s.subscriberName,
        email: s.email,
        planName: s.planName,
        priceCents: s.priceCents,
        status: s.status,
        createdAt: s.createdAt.toISOString(),
      })),
    premiumPlans: {
      artistPremium: { name: "Artist Premium", priceCents: ARTIST_PREMIUM_PRICE_CENTS, interval: "month" },
      hostPremium: { name: "Host Premium", priceCents: HOST_PREMIUM_PRICE_CENTS, interval: "month" },
      basicHostPriceCents: HOST_PRICE_CENTS,
      // No upgrade credit anymore (White, 2026-12-30): upgrading
      // from Basic costs the full Host Premium price.
      hostPremiumUpgradePriceCents: HOST_PREMIUM_PRICE_CENTS,
    },
    myPremium:
      viewerArtistId == null
        ? null
        : {
            artistPremiumActive: premiumKinds.get(viewerArtistId)?.has("artist_premium") === true,
            hostPremiumActive: premiumKinds.get(viewerArtistId)?.has("host_premium") === true,
            founderComp: viewerIsFounder,
            spotCredits: premiumCreditRows.filter((c) => c.artistId === viewerArtistId && c.usedSpotId == null).length,
          },
    // The premium spot line, public where the front page is public.
    // The video resolves straight from the reel's blob: the spot
    // carries the reel itself, so it plays even if the artist's
    // Reel Shelf has lapsed since they uploaded it.
    frontPremiumSpot: await (async (): Promise<z.infer<typeof frontPremiumSpotOut> | null> => {
      const current = premiumSpotChain.find((e) => e.status === "active");
      if (!current || !current.endsAt) return null;
      const artist = artists.find((a) => a.id === current.row.artistId);
      if (!artist) return null;
      const shelfReel = current.row.reelId != null ? reelRows.find((r) => r.id === current.row.reelId) : undefined;
      const spotReel = current.row.spotReelId != null ? spotReelRows.find((r) => r.id === current.row.spotReelId) : undefined;
      const blobKey = shelfReel?.videoBlobKey ?? spotReel?.videoBlobKey;
      if (!blobKey) return null;
      return {
        id: current.row.id,
        artistId: artist.id,
        artistName: artist.name,
        avatarUrl: artist.avatarUrl,
        videoUrl: (await ctx.blobs.getUrl(blobKey)) ?? "",
        durationSec: shelfReel?.durationSec ?? spotReel?.durationSec ?? 0,
        endsAt: current.endsAt.toISOString(),
        reelId: current.row.reelId ?? null,
        spotReelId: current.row.spotReelId ?? null,
      };
    })(),
    premiumSpotLineCount: premiumSpotChain.filter((e) => e.status === "queued").length,
    myPremiumSpots:
      viewerArtistId == null
        ? []
        : premiumSpotChain
            .filter((e) => e.row.artistId === viewerArtistId)
            .slice(-20)
            .map((e) => ({
              id: e.row.id,
              kind: e.row.kind,
              status: e.status,
              position: e.position,
              startsAt: e.startsAt?.toISOString() ?? null,
              endsAt: e.endsAt?.toISOString() ?? null,
              createdAt: e.row.createdAt.toISOString(),
            })),
    premiumSpotReels:
      viewerArtistId == null
        ? []
        : await (async () => {
            const mine: z.infer<typeof premiumSpotReelOut>[] = [];
            for (const r of spotReelRows) {
              if (r.artistId !== viewerArtistId) continue;
              mine.push({
                id: r.id,
                artistId: r.artistId,
                videoUrl: (await ctx.blobs.getUrl(r.videoBlobKey)) ?? "",
                durationSec: r.durationSec,
                createdAt: r.createdAt.toISOString(),
              });
            }
            return mine;
          })(),
    // The viewer's own Pimp My Room workshop: draft URLs, confirmed
    // state, and whether each surface's draft has unconfirmed edits.
    myPimpRoom: await (async (): Promise<z.infer<typeof myPimpRoomOut> | null> => {
      if (viewerArtistId == null) return null;
      const room = pimpRoomByArtist.get(viewerArtistId);
      if (!room) {
        return {
          profile: { backgroundUrl: null, bannerUrl: null, decalUrls: [], accentColor: "", sectionOrder: [], profileSongTrackId: null, tipPhotoUrl: null, profileFrameUrl: null, nameStyle: null, confirmed: false, dirty: false, liveHasContent: false },
          station: { backgroundUrl: null, bannerUrl: null, alertGraphicUrl: null, stingUrl: null, stageFrameUrl: null, chatNameColor: "", chatTextColor: "", welcomeLine: "", confirmed: false, dirty: false, liveHasContent: false },
        };
      }
      const pDraft = profileDraftSetup(room);
      const sDraft = stationDraftSetup(room);
      const pLive = parseProfileLive(room.profileLiveJson);
      const sLive = parseStationLive(room.stationLiveJson);
      const decalUrls: string[] = [];
      for (const key of pDraft.decalKeys) {
        const url = await ctx.blobs.getUrl(key);
        if (url) decalUrls.push(url);
      }
      return {
        profile: {
          backgroundUrl: pDraft.bgKey ? await ctx.blobs.getUrl(pDraft.bgKey) : null,
          bannerUrl: pDraft.bannerKey ? await ctx.blobs.getUrl(pDraft.bannerKey) : null,
          decalUrls,
          accentColor: pDraft.accentColor,
          sectionOrder: pDraft.sectionOrder,
          profileSongTrackId: pDraft.songTrackId,
          tipPhotoUrl: pDraft.tipPhotoKey ? await ctx.blobs.getUrl(pDraft.tipPhotoKey) : null,
          profileFrameUrl: pDraft.frameKey ? await ctx.blobs.getUrl(pDraft.frameKey) : null,
          nameStyle: pDraft.nameStyle === "graffiti" || pDraft.nameStyle === "chrome" || pDraft.nameStyle === "fire" ? pDraft.nameStyle : null,
          confirmed: pLive != null,
          dirty: pLive == null ? hasProfileDraftContent(pDraft) : JSON.stringify(pDraft) !== JSON.stringify(pLive),
          liveHasContent: pLive != null && hasProfileDraftContent(pLive),
        },
        station: {
          backgroundUrl: sDraft.bgKey ? await ctx.blobs.getUrl(sDraft.bgKey) : null,
          bannerUrl: sDraft.bannerKey ? await ctx.blobs.getUrl(sDraft.bannerKey) : null,
          alertGraphicUrl: sDraft.alertGraphicKey ? await ctx.blobs.getUrl(sDraft.alertGraphicKey) : null,
          stingUrl: sDraft.stingKey ? await ctx.blobs.getUrl(sDraft.stingKey) : null,
          stageFrameUrl: sDraft.stageFrameKey ? await ctx.blobs.getUrl(sDraft.stageFrameKey) : null,
          chatNameColor: sDraft.chatNameColor,
          chatTextColor: sDraft.chatTextColor,
          welcomeLine: sDraft.welcomeLine,
          confirmed: sLive != null,
          dirty: sLive == null ? hasStationDraftContent(sDraft) : JSON.stringify(sDraft) !== JSON.stringify(sLive),
          liveHasContent: sLive != null && hasStationDraftContent(sLive),
        },
      };
    })(),
    paymentsEnabled: paymentsEnabled(),
    stripePublishableKey: stripePublishableKey() || null,
    tipSplit: {
      platformPercent: TIP_PLATFORM_PERCENT,
      artistPercent: 100 - TIP_PLATFORM_PERCENT,
    },
    boostTiers: BOOST_TIERS.map((t) => ({ name: t.name, amountCents: t.amountCents, blurb: t.blurb })),
    boostSplit: {
      platformPercent: BOOST_PLATFORM_PERCENT,
      hostPercent: 100 - BOOST_PLATFORM_PERCENT,
    },
    shopSplit: {
      platformPercent: SHOP_PLATFORM_PERCENT,
      artistPercent: 100 - SHOP_PLATFORM_PERCENT,
    },
    stats: {
      artistCount: artistRows.length,
      trackCount: trackRows.length,
      totalPlays: trackRows.reduce((sum, t) => sum + t.plays, 0),
      totalLikes: trackRows.reduce((sum, t) => sum + t.likes, 0),
      // Platform-wide money totals are the founder's books, not public
      // numbers — counts stay public, dollars ride only to the founder.
      tipsCents: viewerIsFounder ? tipsGrossTotal : 0,
      tipsGrossCents: viewerIsFounder ? tipsGrossTotal : 0,
      platformCutCents: viewerIsFounder ? platformCutTotal : 0,
      artistTipsCents: viewerIsFounder ? artistTipsTotal : 0,
      hostCount,
      hostMrrCents: viewerIsFounder ? hostMrrCents : 0,
      liveNowCount: artistRows.filter((a) => stationOnAir(a)).length,
      listeningNowCount: liveSessionRows.reduce((sum, s) => sum + (listeningNowBySession.get(s.id) ?? 0), 0),
      autoDjCount: liveSessionRows.filter((s) => s.autoDj === 1).length,
      pendingReports: viewerIsFounder
        ? reportRows.filter((r) => r.status === "pending").length +
          communityReportRows.filter((r) => r.status === "pending").length
        : 0,
      boostCount: allBoosts.length,
      boostsGrossCents: viewerIsFounder ? boostsGrossTotal : 0,
      boostPlatformCutCents: viewerIsFounder ? boostPlatformCutTotal : 0,
      hostBoostEarningsCents: viewerIsFounder ? hostBoostEarningsTotal : 0,
      boostedTrackCount,
      commentCount: allComments.length,
      reactionCount: reactionRows.length,
      followCount: allFollows.length,
      shopProductCount: shopProductRows.length,
      shopOrderCount: allShopOrders.length,
      shopGrossCents: viewerIsFounder ? shopGrossTotal : 0,
      shopPlatformCutCents: viewerIsFounder ? shopPlatformCutTotal : 0,
      shopArtistEarningsCents: viewerIsFounder ? shopArtistEarningsTotal : 0,
      playlistCount: playlistRows.length,
      librarySaveCount: allLibrarySaves.length,
      queueItemCount: queueRows.length,
      songRequestCount: songRequests.length,
      pendingSongRequestCount: songRequests.filter((r) => r.status === "pending").length,
      activeBattleCount: battleRows.filter((b) => b.status === "active").length,
      battleVoteCount: allBattleVotes.length,
      battlesDecidedCount: allBattleResults.filter((r) => r.outcome === "win").length,
      crownsHeldCount,
      trophiesEarnedCount,
      badgesEarnedCount,
    },
  };
}

const STREAM_HOSTS: Record<string, string[]> = {
  Twitch: ["twitch.tv", "www.twitch.tv", "m.twitch.tv"],
  TikTok: ["tiktok.com", "www.tiktok.com", "m.tiktok.com", "vm.tiktok.com", "vt.tiktok.com"],
  YouTube: ["youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com", "youtu.be", "www.youtu.be"],
};

// A stream link must really point at that platform — no lookalike or
// unrelated hosts riding the station page's Watch buttons.
function cleanStreamUrl(raw: string, platform: "Twitch" | "TikTok" | "YouTube"): string {
  const v = raw.trim();
  if (!v) return "";
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(v) ? v : `https://${v}`);
  } catch {
    throw new Error(`That doesn't look like a ${platform} link — paste your ${platform} channel link.`);
  }
  const hosts = STREAM_HOSTS[platform] ?? [];
  if (
    (url.protocol !== "https:" && url.protocol !== "http:") ||
    !hosts.includes(url.hostname.toLowerCase()) ||
    url.username !== "" ||
    url.password !== "" ||
    (url.port !== "" && url.port !== "443" && url.port !== "80")
  ) {
    throw new Error(`That doesn't look like a ${platform} link — paste your ${platform} channel link.`);
  }
  url.protocol = "https:";
  url.port = "";
  return url.toString();
}

// Ends whatever live state an artist has — on-platform session closed,
// unplayed submissions settled back to waiting, ON AIR cleared. Shared
// by cancelHost / revokeFreeHostMonth / free-month expiry so losing
// host status can never leave a station live. Returns the session that
// was ended, if any.
async function endLiveForArtist(
  db: Db,
  artistId: number,
): Promise<typeof schema.liveSessions.$inferSelect | null> {
  const existing = await db.select().from(schema.liveSessions).where(eq(schema.liveSessions.hostArtistId, artistId));
  let ended: typeof schema.liveSessions.$inferSelect | null = null;
  for (const s of existing) {
    if (s.status === "live") {
      ended = s;
      await db
        .update(schema.liveSessions)
        .set({ status: "ended", endedAt: new Date(), currentQueueItemId: null, currentStartedAt: null })
        .where(eq(schema.liveSessions.id, s.id));
      await settleSessionSubmissions(db, s);
    }
  }
  await db
    .update(schema.artists)
    .set({ isLive: 0, liveTitle: "", liveStartedAt: null })
    .where(eq(schema.artists.id, artistId));
  return ended;
}

// Removes a track and everything that would dangle off it: live queue
// items (clearing "now playing" where needed), offline submissions,
// song requests, comments and their translations, reactions, playlist
// / library / queue rows, battle votes, and the spotlight if it
// featured this song. Shop listings for the track are deactivated and
// unlinked so past orders keep their ledger. Money rows (tips/boosts)
// stay as history. Shared by deleteTrack and resolveReport-removed.
async function deleteTrackCascade(ctx: Ctx, track: TrackRow): Promise<void> {
  const db = ctx.db<typeof schema>();
  const commentRows = await db.select().from(schema.comments).where(eq(schema.comments.trackId, track.id));
  if (commentRows.length > 0) {
    await db
      .delete(schema.messageTranslations)
      .where(
        and(
          eq(schema.messageTranslations.kind, "comment"),
          inArray(schema.messageTranslations.messageId, commentRows.map((c) => c.id)),
        ),
      );
    await db.delete(schema.comments).where(eq(schema.comments.trackId, track.id));
  }
  const queueItems = await db.select().from(schema.liveQueueItems).where(eq(schema.liveQueueItems.trackId, track.id));
  if (queueItems.length > 0) {
    const itemIds = new Set(queueItems.map((q) => q.id));
    const sessions = await db.select().from(schema.liveSessions);
    for (const s of sessions) {
      if (s.currentQueueItemId != null && itemIds.has(s.currentQueueItemId)) {
        await db
          .update(schema.liveSessions)
          .set({ currentQueueItemId: null, currentStartedAt: null })
          .where(eq(schema.liveSessions.id, s.id));
      }
    }
    await db.delete(schema.liveQueueItems).where(eq(schema.liveQueueItems.trackId, track.id));
  }
  await db.delete(schema.offlineSubmissions).where(eq(schema.offlineSubmissions.trackId, track.id));
  await db.delete(schema.songRequests).where(eq(schema.songRequests.trackId, track.id));
  await db.delete(schema.trackReactions).where(eq(schema.trackReactions.trackId, track.id));
  await db.delete(schema.trackRatings).where(eq(schema.trackRatings.trackId, track.id));
  await db.delete(schema.playlistTracks).where(eq(schema.playlistTracks.trackId, track.id));
  await db.delete(schema.librarySaves).where(eq(schema.librarySaves.trackId, track.id));
  await db.delete(schema.listenerQueue).where(eq(schema.listenerQueue.trackId, track.id));
  await db.delete(schema.battleVotes).where(eq(schema.battleVotes.trackId, track.id));
  const products = await db.select().from(schema.shopProducts).where(eq(schema.shopProducts.trackId, track.id));
  for (const product of products) {
    await db
      .update(schema.shopProducts)
      .set({ active: 0, trackId: null })
      .where(eq(schema.shopProducts.id, product.id));
  }
  const now = new Date();
  await db
    .update(schema.artistSpotlights)
    .set({ clearedAt: now, updatedAt: now })
    .where(and(eq(schema.artistSpotlights.trackId, track.id), isNull(schema.artistSpotlights.clearedAt)));
  await db.delete(schema.tracks).where(eq(schema.tracks.id, track.id));
  try {
    await ctx.blobs.delete(track.audioBlobKey);
    if (track.coverBlobKey) await ctx.blobs.delete(track.coverBlobKey);
  } catch {
    // Row is gone; a leftover blob is harmless.
  }
}

// A boost puts the boosted track into the host's live queue as a
// submission, prioritized to the front of the unplayed line, or — host
// offline / external — waits as an offline
// submission for the next on-platform show. Already-queued unplayed
// items are prioritized in place instead of duplicated.
async function enqueueBoostGuaranteedPlay(
  db: Db,
  hostArtistId: number,
  trackId: number,
  boosterName: string,
  stationId?: number | null,
): Promise<void> {
  const sessions = await db
    .select()
    .from(schema.liveSessions)
    .where(eq(schema.liveSessions.hostArtistId, hostArtistId))
    .orderBy(desc(schema.liveSessions.id));
  const primary = await findPrimaryStation(db, hostArtistId);
  const effStation = (s: (typeof sessions)[number]) => s.stationId ?? primary?.id ?? null;
  const liveSessions = sessions.filter((s) => s.status === "live");
  // A boost names its station when it was bought in a room; without
  // one it lands on the primary station's show, as it always has.
  const session =
    stationId != null
      ? (liveSessions.find((s) => effStation(s) === stationId) ?? null)
      : (liveSessions.find((s) => effStation(s) === (primary?.id ?? null)) ?? liveSessions[0] ?? null);
  if (session) {
    const items = await db.select().from(schema.liveQueueItems).where(eq(schema.liveQueueItems.sessionId, session.id));
    const unplayed = items.filter((i) => i.played !== 1 && i.id !== session.currentQueueItemId);
    const frontOrder = (unplayed.length > 0 ? Math.min(...unplayed.map((i) => i.sortOrder)) : items.length) - 1;
    const existing = unplayed.find((i) => i.trackId === trackId);
    if (existing) {
      await db
        .update(schema.liveQueueItems)
        .set({
          sortOrder: frontOrder,
          isSubmission: 1,
          ...(existing.isSubmission === 1 ? {} : { submittedBy: boosterName }),
        })
        .where(eq(schema.liveQueueItems.id, existing.id));
    } else if (session.currentQueueItemId == null || !items.some((i) => i.id === session.currentQueueItemId && i.trackId === trackId)) {
      await db.insert(schema.liveQueueItems).values({
        sessionId: session.id,
        trackId,
        sortOrder: frontOrder,
        played: 0,
        submittedBy: boosterName,
        isSubmission: 1,
      });
    }
    return;
  }
  const waiting = await db
    .select()
    .from(schema.offlineSubmissions)
    .where(
      and(
        eq(schema.offlineSubmissions.hostArtistId, hostArtistId),
        eq(schema.offlineSubmissions.trackId, trackId),
        inArray(schema.offlineSubmissions.status, ["pending", "queued"]),
      ),
    );
  if (waiting.length === 0) {
    await db.insert(schema.offlineSubmissions).values({
      hostArtistId,
      stationId: stationId ?? null,
      trackId,
      submittedBy: boosterName,
      status: "pending",
    });
  }
}

async function loadLiveSessionForHost(ctx: Ctx, hostArtistId: number, stationId?: number | null) {
  const db = ctx.db<typeof schema>();
  const rows = await db
    .select()
    .from(schema.liveSessions)
    .where(eq(schema.liveSessions.hostArtistId, hostArtistId))
    .orderBy(desc(schema.liveSessions.id));
  const live = rows.filter((s) => s.status === "live");
  if (stationId == null) return live[0] ?? null;
  const primary = await findPrimaryStation(db, hostArtistId);
  return live.find((s) => (s.stationId ?? primary?.id ?? null) === stationId) ?? null;
}

// Across shows: a submitted song that didn't get played
// before the host ended the show goes back to WAITING (offline
// 'pending') for the next live show — it never just vanishes. Played
// submissions are settled: their offline row is removed so 'queued'
// rows can't pile up or be mistaken for still-waiting later. (Before
// this, ending a show stranded unplayed submissions at status
// 'queued' with no live session — invisible in every waiting list,
// 2026-12-15 detailed check.) Callers end the session row first, then
// settle its queue here.
async function settleSessionSubmissions(db: Db, session: typeof schema.liveSessions.$inferSelect): Promise<void> {
  const queue = await db
    .select()
    .from(schema.liveQueueItems)
    .where(eq(schema.liveQueueItems.sessionId, session.id))
    .orderBy(asc(schema.liveQueueItems.sortOrder), asc(schema.liveQueueItems.id));
  const submissions = queue.filter((q) => q.isSubmission === 1);
  // Offline rows this host had moved into a live queue ('queued').
  // Each queue item consumes at most one matching row (same track +
  // submitter), so duplicate submissions of one track settle one by one.
  // Only rows waiting for THIS session's station settle here — the
  // other station's waiting songs are not this show's to settle.
  const primaryStation = await findPrimaryStation(db, session.hostArtistId);
  const sessionStationId = session.stationId ?? primaryStation?.id ?? null;
  const queuedRows = (
    await db
      .select()
      .from(schema.offlineSubmissions)
      .where(and(eq(schema.offlineSubmissions.hostArtistId, session.hostArtistId), eq(schema.offlineSubmissions.status, "queued")))
      .orderBy(asc(schema.offlineSubmissions.createdAt), asc(schema.offlineSubmissions.id))
  ).filter((r) => (r.stationId ?? primaryStation?.id ?? null) === sessionStationId);
  const existingTrackIds = new Set(
    submissions.length === 0
      ? []
      : (await db.select({ id: schema.tracks.id }).from(schema.tracks).where(inArray(schema.tracks.id, submissions.map((q) => q.trackId)))).map((t) => t.id),
  );
  const normName = (n: string | null) => (n ?? "").trim().toLowerCase();
  for (const item of submissions) {
    const matchIdx = queuedRows.findIndex((r) => r.trackId === item.trackId && normName(r.submittedBy) === normName(item.submittedBy));
    const match = matchIdx >= 0 ? queuedRows.splice(matchIdx, 1)[0] : undefined;
    if (item.played === 1) {
      // Played = promise kept. Drop the offline row so it can never
      // resurface as waiting.
      if (match) await db.delete(schema.offlineSubmissions).where(eq(schema.offlineSubmissions.id, match.id));
    } else if (!existingTrackIds.has(item.trackId)) {
      // Track is gone — nothing left to play; drop the row too.
      if (match) await db.delete(schema.offlineSubmissions).where(eq(schema.offlineSubmissions.id, match.id));
    } else if (match) {
      await db.update(schema.offlineSubmissions).set({ status: "pending" }).where(eq(schema.offlineSubmissions.id, match.id));
    } else {
      // Submitted during the live show itself — park it as waiting
      // for the next one, on the same station it was submitted to.
      await db.insert(schema.offlineSubmissions).values({
        hostArtistId: session.hostArtistId,
        stationId: session.stationId,
        trackId: item.trackId,
        submittedBy: item.submittedBy,
        status: "pending",
      });
    }
  }
  // Any 'queued' row no queue item claimed (name drift, purged queue,
  // duplicate) goes back to waiting — never stranded invisible.
  for (const row of queuedRows) {
    await db.update(schema.offlineSubmissions).set({ status: "pending" }).where(eq(schema.offlineSubmissions.id, row.id));
  }
}

// Show results recap: counted from the session's real rows — chat,
// requests and queue items are session-scoped; tips, boosts and
// reactions are counted inside the show window (start to end). Money
// shows gross and the host/artist 90% share from the ledger rows
// themselves. Owner-only: callers must requireOwnArtist first.
async function computeShowResults(
  ctx: Ctx,
  session: typeof schema.liveSessions.$inferSelect,
  endedAt: Date,
): Promise<z.infer<typeof showResultsOut>> {
  const db = ctx.db<typeof schema>();
  const startedAt = session.createdAt;
  const [chatRows, requestRows, queueRows, tipRows, boostRows] = await Promise.all([
    db.select().from(schema.liveChatMessages).where(eq(schema.liveChatMessages.sessionId, session.id)),
    db.select().from(schema.songRequests).where(eq(schema.songRequests.sessionId, session.id)),
    db.select().from(schema.liveQueueItems).where(eq(schema.liveQueueItems.sessionId, session.id)),
    db
      .select()
      .from(schema.tips)
      .where(
        and(
          eq(schema.tips.artistId, session.hostArtistId),
          gte(schema.tips.createdAt, startedAt),
          lte(schema.tips.createdAt, endedAt),
        ),
      ),
    db
      .select()
      .from(schema.boosts)
      .where(
        and(
          eq(schema.boosts.hostArtistId, session.hostArtistId),
          gte(schema.boosts.createdAt, startedAt),
          lte(schema.boosts.createdAt, endedAt),
        ),
      ),
  ]);

  const submissions = queueRows.filter((q) => q.isSubmission === 1);
  const submissionsPlayed = submissions.filter(
    (q) => q.played === 1 || q.playCount > 0 || q.id === session.currentQueueItemId,
  ).length;
  const tracksPlayed = queueRows.reduce((sum, q) => sum + q.playCount, 0);

  // Most played / most reacted need track titles; load only queued tracks.
  const queuedTrackIds = [...new Set(queueRows.map((q) => q.trackId))];
  const trackRows = queuedTrackIds.length
    ? await db.select().from(schema.tracks).where(inArray(schema.tracks.id, queuedTrackIds))
    : [];
  const trackById = new Map(trackRows.map((t) => [t.id, t]));
  const artistIds = [...new Set(trackRows.map((t) => t.artistId))];
  const artistRows = artistIds.length
    ? await db.select().from(schema.artists).where(inArray(schema.artists.id, artistIds))
    : [];
  const artistNameById = new Map(artistRows.map((a) => [a.id, a.name]));
  const statFor = (trackId: number, count: number) => {
    const track = trackById.get(trackId);
    if (!track) return null;
    return { trackId, title: track.title, artistName: artistNameById.get(track.artistId) ?? "", count };
  };

  const playsByTrack = new Map<number, number>();
  for (const q of queueRows) {
    if (q.playCount > 0) playsByTrack.set(q.trackId, (playsByTrack.get(q.trackId) ?? 0) + q.playCount);
  }
  let mostPlayed: z.infer<typeof showTrackStatOut> | null = null;
  for (const [trackId, count] of playsByTrack) {
    if (!mostPlayed || count > mostPlayed.count) mostPlayed = statFor(trackId, count) ?? mostPlayed;
  }

  let mostReacted: z.infer<typeof showTrackStatOut> | null = null;
  if (queuedTrackIds.length) {
    const reactionRows = await db
      .select()
      .from(schema.trackReactions)
      .where(
        and(
          inArray(schema.trackReactions.trackId, queuedTrackIds),
          gte(schema.trackReactions.createdAt, startedAt),
          lte(schema.trackReactions.createdAt, endedAt),
        ),
      );
    const reactionsByTrack = new Map<number, number>();
    for (const r of reactionRows) reactionsByTrack.set(r.trackId, (reactionsByTrack.get(r.trackId) ?? 0) + 1);
    for (const [trackId, count] of reactionsByTrack) {
      if (!mostReacted || count > mostReacted.count) mostReacted = statFor(trackId, count) ?? mostReacted;
    }
  }

  return {
    sessionId: session.id,
    title: session.title,
    startedAt: startedAt.toISOString(),
    endedAt: endedAt.toISOString(),
    durationSec: Math.max(0, Math.round((endedAt.getTime() - startedAt.getTime()) / 1000)),
    peakListeners: session.peakListeners,
    tunedInCount: session.tunedInCount,
    chatCount: chatRows.length,
    requestCount: requestRows.length,
    submissionsReceived: submissions.length,
    submissionsPlayed,
    tracksPlayed,
    tipsCount: tipRows.length,
    tipsGrossCents: tipRows.reduce((sum, t) => sum + t.amountCents, 0),
    tipsKeptCents: tipRows.reduce((sum, t) => sum + tipSplitForRow(t).artistShareCents, 0),
    boostsCount: boostRows.length,
    boostsGrossCents: boostRows.reduce((sum, b) => sum + b.amountCents, 0),
    boostsKeptCents: boostRows.reduce((sum, b) => sum + boostSplitForRow(b).hostShareCents, 0),
    mostPlayed,
    mostReacted,
  };
}

// Fair-random order (White's rule, 2026-12-17): shuffle each artist's
// songs, then deal them out round-robin — one from each artist in turn,
// artist order shuffled too — so no artist's songs clump into a block.
// With a single artist in the list it is just that artist's songs
// shuffled, and every call deals a fresh mix.
function shuffleInPlace<T>(arr: T[]): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = arr[i]!;
    arr[i] = arr[j]!;
    arr[j] = tmp;
  }
  return arr;
}

function fairRandomOrder<T extends { artistId: number }>(list: T[]): T[] {
  const byArtist = new Map<number, T[]>();
  for (const item of list) {
    const group = byArtist.get(item.artistId) ?? [];
    group.push(item);
    byArtist.set(item.artistId, group);
  }
  const groups = [...byArtist.values()];
  for (const g of groups) shuffleInPlace(g);
  shuffleInPlace(groups);
  const out: T[] = [];
  let dealt = true;
  while (dealt) {
    dealt = false;
    for (const g of groups) {
      const next = g.shift();
      if (next !== undefined) {
        out.push(next);
        dealt = true;
      }
    }
  }
  return out;
}

// Auto DJ: moves a live session to its next track with nobody at the controls.
// Order of play: tracks boosted on this station first (highest boost total
// first), then a song crowned in the last 24
// hours (winner spoils), then listener submissions, then the rest of
// the queue in queue order. When
// the queue runs dry, Auto DJ refills it with every song on the platform
// that isn't already in the queue (founder's station excepted: it refills
// with the founder's own songs only, White 2026-12-31) — boosted tracks for this station stay
// at the front in boost order, and everything else is dealt out
// fair-random, each artist's songs shuffled and spread round-robin across
// all artists so nobody's songs stack up in a block and the queue ends up
// holding the whole platform. When there is
// nothing new to add it starts the queue over, re-dealing the restarted
// songs the same fair-random way so every cycle plays in a fresh mix, and
// the station never goes silent while Auto DJ is on. Returns true when a
// track is playing after the advance.
async function runAutoDjAdvance(
  ctx: Ctx,
  session: { id: number; hostArtistId: number; currentQueueItemId: number | null },
): Promise<boolean> {
  const db = ctx.db<typeof schema>();
  const boostRows = await db.select().from(schema.boosts).where(eq(schema.boosts.hostArtistId, session.hostArtistId));
  const boostByTrack = new Map<number, number>();
  for (const b of boostRows) boostByTrack.set(b.trackId, (boostByTrack.get(b.trackId) ?? 0) + b.amountCents);

  // Winner spoils (White, 2026-12-20): a song crowned in the last 24
  // hours gets Auto DJ priority — it jumps the play order the same
  // way the weekly coldest boost's front-of-queue items do: right
  // behind this station's paid boosts and ahead of submissions and the
  // plain queue order.
  const crownRows = await db
    .select()
    .from(schema.battleCrowns)
    .where(gte(schema.battleCrowns.crownedAt, new Date(Date.now() - CROWN_WINDOW_MS)));
  const crownPriority = new Set(
    crownRows.map((c) => c.winnerTrackId).filter((id): id is number => id != null),
  );

  if (session.currentQueueItemId != null) {
    // Atomic claim: only the caller that flips the current item to
    // played advances the station. The server timer and any browser
    // rooms race here — the loser sees zero rows and backs off, so
    // the queue can never skip a track on a double advance.
    const claimed = await db
      .update(schema.liveQueueItems)
      .set({ played: 1 })
      .where(and(eq(schema.liveQueueItems.id, session.currentQueueItemId), eq(schema.liveQueueItems.played, 0)))
      .returning({ id: schema.liveQueueItems.id });
    if (claimed.length === 0) return true; // someone else already advanced
  } else {
    // Idle station: claim the session itself so two callers don't both
    // drop a first track.
    const claimed = await db
      .update(schema.liveSessions)
      .set({ currentStartedAt: new Date() })
      .where(and(eq(schema.liveSessions.id, session.id), isNull(schema.liveSessions.currentQueueItemId)))
      .returning({ id: schema.liveSessions.id });
    if (claimed.length === 0) return true;
  }
  const loadItems = () =>
    db
      .select()
      .from(schema.liveQueueItems)
      .where(eq(schema.liveQueueItems.sessionId, session.id))
      .orderBy(asc(schema.liveQueueItems.sortOrder), asc(schema.liveQueueItems.id));
  let items = await loadItems();
  let unplayed = items.filter((i) => i.played !== 1);

  // Queue fill is the host's choice (White, 2026-12-18): a host can turn
  // Auto DJ's platform refill off and run only their own queue — their
  // picks, submissions and boosts, which are already in the queue and
  // are never gated here. The founder's station always fills: his Auto
  // DJ stays the way it is.
  let mayFillQueue = true;
  let founderOnly = false;
  if (unplayed.length === 0) {
    const hostRows = await db.select().from(schema.artists).where(eq(schema.artists.id, session.hostArtistId)).limit(1);
    const hostRow = hostRows[0];
    mayFillQueue = !hostRow || hostRow.isFounder === 1 || hostRow.autoDjFillQueue === 1;
    // Founder's station (White, 2026-12-31): his Auto DJ refills with
    // ONLY his own music. Other artists reach his station by submitting
    // to it — submissions already in the queue are never gated here.
    founderOnly = !!hostRow && hostRow.isFounder === 1;
  }

  if (unplayed.length === 0 && mayFillQueue) {
    // Refill from the platform: EVERY song not already in this queue
    // (White's rule, 2026-12-17 — Auto DJ shuffles through all songs on
    // the platform, no top-12, no host-first or most-played picking).
    // Exception: the founder's own station refills from his tracks only
    // (White, 2026-12-31).
    const inQueue = new Set(items.map((i) => i.trackId));
    const allTracks = await db.select().from(schema.tracks);
    const pool = allTracks.filter(
      (t) => !inQueue.has(t.id) && t.profileOnly !== 1 && (!founderOnly || t.artistId === session.hostArtistId),
    );
    // Boosted tracks keep the front in boost order; every other song on
    // the platform is dealt
    // fair-random so the queue holds the whole platform mixed across
    // all artists, not one artist's block.
    const boostedPicks = pool
      .filter((t) => (boostByTrack.get(t.id) ?? 0) > 0)
      .sort((a, b) => (boostByTrack.get(b.id) ?? 0) - (boostByTrack.get(a.id) ?? 0) || a.id - b.id);
    // Crowned-in-24h songs refill right behind the boosted picks;
    // everything else is dealt fair-random as always.
    const crownedPicks = pool.filter((t) => (boostByTrack.get(t.id) ?? 0) <= 0 && crownPriority.has(t.id));
    const orderedPool = [
      ...boostedPicks,
      ...crownedPicks,
      ...fairRandomOrder(pool.filter((t) => (boostByTrack.get(t.id) ?? 0) <= 0 && !crownPriority.has(t.id))),
    ];
    let order = items.length;
    for (const t of orderedPool) {
      await db
        .insert(schema.liveQueueItems)
        .values({ sessionId: session.id, trackId: t.id, sortOrder: order++, played: 0, submittedBy: "Auto DJ", isSubmission: 0 });
    }
    if (pool.length > 0) {
      items = await loadItems();
      unplayed = items.filter((i) => i.played !== 1);
    }
  }

  if (unplayed.length === 0 && items.length > 0) {
    // Nothing new to add — start the queue over so the station keeps
    // playing. Played submissions stay played: their promise was kept,
    // and resurrecting them would put them back to WAITING.
    const restartable = items.filter((i) => i.isSubmission !== 1);
    if (restartable.length > 0) {
      await db
        .update(schema.liveQueueItems)
        .set({ played: 0 })
        .where(and(eq(schema.liveQueueItems.sessionId, session.id), eq(schema.liveQueueItems.isSubmission, 0)));
      // Fresh mix for the new cycle: re-deal the restarted items
      // fair-random into the sortOrder slots they already held, so the
      // same order never repeats. Submission items keep their state
      // and sortOrder untouched.
      const restartTracks = await db.select().from(schema.tracks);
      const artistByTrack = new Map(restartTracks.map((t) => [t.id, t.artistId]));
      const redealt = fairRandomOrder(restartable.map((i) => ({ item: i, artistId: artistByTrack.get(i.trackId) ?? 0 })));
      const slots = restartable.map((i) => i.sortOrder).sort((a, b) => a - b);
      unplayed = [];
      for (let k = 0; k < redealt.length; k++) {
        const entry = redealt[k]!;
        const slot = slots[k]!;
        await db
          .update(schema.liveQueueItems)
          .set({ sortOrder: slot })
          .where(eq(schema.liveQueueItems.id, entry.item.id));
        unplayed.push({ ...entry.item, sortOrder: slot });
      }
    }
  }

  if (unplayed.length === 0) {
    await db
      .update(schema.liveSessions)
      .set({ currentQueueItemId: null, currentStartedAt: null })
      .where(eq(schema.liveSessions.id, session.id));
    return false;
  }

  const next = [...unplayed].sort(
    (a, b) =>
      (boostByTrack.get(b.trackId) ?? 0) - (boostByTrack.get(a.trackId) ?? 0) ||
      (crownPriority.has(b.trackId) ? 1 : 0) - (crownPriority.has(a.trackId) ? 1 : 0) ||
      (b.isSubmission === 1 ? 1 : 0) - (a.isSubmission === 1 ? 1 : 0) ||
      a.sortOrder - b.sortOrder ||
      a.id - b.id,
  )[0];
  if (!next) return false;
  await db
    .update(schema.liveQueueItems)
    .set({ playCount: next.playCount + 1 })
    .where(eq(schema.liveQueueItems.id, next.id));
  await db
    .update(schema.liveSessions)
    .set({ currentQueueItemId: next.id, currentStartedAt: new Date() })
    .where(eq(schema.liveSessions.id, session.id));
  return true;
}

// ---- Server Auto DJ timer ----
// The station no longer needs a browser open: server.ts calls this on
// an interval and every live Auto DJ session whose current track has
// run its length (duration measured at upload, or backfilled by a
// room that played it) advances here — boosted first, then
// submissions, then queue order, refilling when dry, exactly the
// runAutoDjAdvance order. Browser rooms still nudge on track end for
// snappier changeovers; the atomic claim inside runAutoDjAdvance
// means timer + browsers can never double-advance. Tracks with no
// measured duration yet use the fallback so an unmeasured song still
// eventually moves on instead of stalling the station forever.
const AUTO_DJ_FALLBACK_DURATION_SEC = 240;
const AUTO_DJ_GRACE_MS = 2_000;

export async function advanceDueAutoDjSessions(ctx: Ctx): Promise<number> {
  const db = ctx.db<typeof schema>();
  const sessions = await db
    .select()
    .from(schema.liveSessions)
    .where(and(eq(schema.liveSessions.status, "live"), eq(schema.liveSessions.autoDj, 1)));
  let advanced = 0;
  for (const session of sessions) {
    try {
      if (session.currentQueueItemId == null) {
        // Idle Auto DJ station (queue was empty, music arrived since):
        // drop the next track without waiting for a browser.
        if (await runAutoDjAdvance(ctx, session)) advanced += 1;
        continue;
      }
      const startedAt = session.currentStartedAt?.getTime() ?? null;
      if (startedAt == null) continue;
      const items = await db
        .select()
        .from(schema.liveQueueItems)
        .where(eq(schema.liveQueueItems.id, session.currentQueueItemId))
        .limit(1);
      const item = items[0];
      if (!item) continue;
      const trackRows = await db.select().from(schema.tracks).where(eq(schema.tracks.id, item.trackId)).limit(1);
      const durationSec = trackRows[0]?.durationSec ?? AUTO_DJ_FALLBACK_DURATION_SEC;
      if (Date.now() - startedAt >= durationSec * 1000 + AUTO_DJ_GRACE_MS) {
        if (await runAutoDjAdvance(ctx, session)) advanced += 1;
      }
    } catch (err) {
      console.error(`[majik-room] auto-dj timer session ${session.id} failed:`, err instanceof Error ? err.message : err);
    }
  }
  return advanced;
}

// ---- Host submission limits (enforced server-side on every submit) ----
// The queue cap counts a host's outstanding submissions: pending offline
// submissions plus unplayed submission items in the live session. The
// daily cap counts submissions this listener name sent to this host
// today (UTC) — offline ones plus live-queue ones, played or not.
// Both caps are host-set; null means the host set no limit on that one.
const MAX_SUBMISSIONS_CAP = 500;
const MAX_SUBMISSIONS_PER_LISTENER_PER_DAY_CAP = 100;

function startOfTodayUtc(): Date {
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  return d;
}

type SubmissionHostRow = {
  id: number;
  maxSubmissions: number | null;
  maxSubmissionsPerListenerPerDay: number | null;
};

async function submissionCounts(
  ctx: Ctx,
  hostArtistId: number,
  submitterName: string,
  stationId?: number | null,
): Promise<{ queueCount: number; myToday: number }> {
  const db = ctx.db<typeof schema>();
  const session = await loadLiveSessionForHost(ctx, hostArtistId, stationId);
  // With a station named, the caps count that station's line only;
  // without one they count the host's whole line, as before stations.
  const primary = stationId != null ? await findPrimaryStation(db, hostArtistId) : null;
  const forStation = (s: { stationId: number | null }) =>
    stationId == null || (s.stationId ?? primary?.id ?? null) === stationId;
  const pendingOffline = (
    await db
      .select()
      .from(schema.offlineSubmissions)
      .where(
        and(
          eq(schema.offlineSubmissions.hostArtistId, hostArtistId),
          session ? eq(schema.offlineSubmissions.status, "pending") : inArray(schema.offlineSubmissions.status, ["pending", "queued"]),
        ),
      )
  ).filter(forStation);
  let liveItems: (typeof schema.liveQueueItems.$inferSelect)[] = [];
  if (session) {
    liveItems = await db.select().from(schema.liveQueueItems).where(eq(schema.liveQueueItems.sessionId, session.id));
  }
  const unplayedLiveSubs = liveItems.filter((i) => i.isSubmission === 1 && i.played !== 1);
  const queueCount = pendingOffline.length + unplayedLiveSubs.length;
  const todayStart = startOfTodayUtc();
  const offlineRows = (await db.select().from(schema.offlineSubmissions).where(eq(schema.offlineSubmissions.hostArtistId, hostArtistId))).filter(forStation);
  const myToday =
    offlineRows.filter((s) => s.submittedBy === submitterName && s.createdAt >= todayStart).length +
    liveItems.filter((i) => i.isSubmission === 1 && i.submittedBy === submitterName && i.createdAt >= todayStart).length;
  return { queueCount, myToday };
}

async function checkSubmissionLimits(
  ctx: Ctx,
  host: SubmissionHostRow,
  submitterName: string,
  stationId?: number | null,
): Promise<{ queueCount: number; myToday: number }> {
  const counts = await submissionCounts(ctx, host.id, submitterName, stationId);
  if (host.maxSubmissions != null && counts.queueCount >= host.maxSubmissions) {
    throw new Error(`This station's submission queue is full — the host caps it at ${host.maxSubmissions} submission${host.maxSubmissions === 1 ? "" : "s"}.`);
  }
  if (host.maxSubmissionsPerListenerPerDay != null && counts.myToday >= host.maxSubmissionsPerListenerPerDay) {
    throw new Error(
      `You've already sent ${host.maxSubmissionsPerListenerPerDay} submission${host.maxSubmissionsPerListenerPerDay === 1 ? "" : "s"} to this station today — try again tomorrow.`,
    );
  }
  return counts;
}

// Auto-translate (White's order, 2026-12-15): chat, DMs and comments in
// the reader's language. Translations are cached forever in
// `message_translations` (messages never edit), so polling clients only
// ever pay provider calls for brand-new messages. These in-memory guards
// cover the cache-miss path only: a per-identity and a global cap on
// provider calls per minute, and a failure cooldown so a provider outage
// doesn't get hammered by every 5-second chat poll. All three reset on
// restart, which is fine — the database cache is the durable part.
const TRANSLATE_RATE_PER_IDENTITY = 60;
const TRANSLATE_RATE_GLOBAL = 240;
const TRANSLATE_RATE_WINDOW_MS = 60_000;
const TRANSLATE_FAILURE_TTL_MS = 5 * 60_000;
const TRANSLATE_CONCURRENCY = 4;

const translateCallTimesByIdentity = new Map<string, number[]>();
let translateGlobalCallTimes: number[] = [];
const translateFailureUntil = new Map<string, number>();

/** Claims one provider-call slot; false when either cap is full. */
function takeTranslateSlot(identity: string): boolean {
  const now = Date.now();
  const cutoff = now - TRANSLATE_RATE_WINDOW_MS;
  translateGlobalCallTimes = translateGlobalCallTimes.filter((t) => t > cutoff);
  const mine = (translateCallTimesByIdentity.get(identity) ?? []).filter((t) => t > cutoff);
  if (mine.length >= TRANSLATE_RATE_PER_IDENTITY || translateGlobalCallTimes.length >= TRANSLATE_RATE_GLOBAL) {
    translateCallTimesByIdentity.set(identity, mine);
    return false;
  }
  mine.push(now);
  translateCallTimesByIdentity.set(identity, mine);
  translateGlobalCallTimes.push(now);
  return true;
}

// ---- Stripe webhook fulfillment ----
// Called by server.ts after signature verification. Idempotent by
// Stripe session id: Stripe retries webhooks, and a retry must never
// double-write a tip/boost/order or double-enqueue a boost.
// Amounts are re-split here from the metadata amount the server itself
// put on the checkout — the client never names a split.
export async function handleStripeEvent(ctx: Ctx, event: Record<string, unknown>): Promise<void> {
  const db = ctx.db<typeof schema>();
  const type = typeof event.type === "string" ? event.type : "";
  const obj = ((event.data as { object?: Record<string, unknown> } | undefined)?.object ?? {}) as Record<string, unknown>;
  const meta = (obj.metadata ?? {}) as Record<string, string>;
  const str = (v: unknown): string => (typeof v === "string" ? v : "");
  const num = (v: string | undefined): number => {
    const n = Number(v ?? "");
    return Number.isFinite(n) ? Math.trunc(n) : 0;
  };

  if (type === "checkout.session.completed") {
    if (str(obj.payment_status) && str(obj.payment_status) !== "paid" && meta.kind !== "host" && meta.kind !== "shelf" && meta.kind !== "artist_premium" && meta.kind !== "host_premium") return;
    const sessionId = str(obj.id);
    const paymentIntentId = str(obj.payment_intent) || null;
    const kind = meta.kind ?? "";
    if (kind === "tip") {
      const existing = await db.select().from(schema.tips).where(eq(schema.tips.stripeSessionId, sessionId)).limit(1);
      if (existing.length > 0) return;
      const amountCents = num(meta.amountCents);
      const { platformFeeCents, artistShareCents } = splitTip(amountCents);
      await db.insert(schema.tips).values({
        artistId: num(meta.artistId),
        trackId: meta.trackId ? num(meta.trackId) : null,
        tipperName: meta.tipperName ?? "",
        ownerKey: meta.ownerKey || null,
        amountCents,
        platformFeeCents,
        artistShareCents,
        message: meta.message ?? "",
        paymentStatus: "paid",
        stripeSessionId: sessionId,
        stripePaymentIntentId: paymentIntentId,
      });
    } else if (kind === "boost") {
      const existing = await db.select().from(schema.boosts).where(eq(schema.boosts.stripeSessionId, sessionId)).limit(1);
      if (existing.length > 0) return;
      const amountCents = num(meta.amountCents);
      const { platformFeeCents, hostShareCents } = splitBoost(amountCents);
      await db.insert(schema.boosts).values({
        trackId: num(meta.trackId),
        hostArtistId: num(meta.hostArtistId),
        boosterName: meta.boosterName ?? "",
        ownerKey: meta.ownerKey || null,
        amountCents,
        platformFeeCents,
        hostShareCents,
        tierName: meta.tierName ?? "",
        message: meta.message ?? "",
        paymentStatus: "paid",
        stripeSessionId: sessionId,
        stripePaymentIntentId: paymentIntentId,
      });
      await enqueueBoostGuaranteedPlay(
        db,
        num(meta.hostArtistId),
        num(meta.trackId),
        meta.boosterName ?? "",
        meta.stationId ? num(meta.stationId) : null,
      );
    } else if (kind === "shop") {
      const existing = await db.select().from(schema.shopOrders).where(eq(schema.shopOrders.stripeSessionId, sessionId)).limit(1);
      if (existing.length > 0) return;
      const amountCents = num(meta.amountCents);
      const { platformFeeCents, artistShareCents } = splitShop(amountCents);
      await db.insert(schema.shopOrders).values({
        productId: num(meta.productId),
        buyerName: meta.buyerName ?? "",
        ownerKey: meta.ownerKey || null,
        quantity: Math.max(1, num(meta.quantity)),
        amountCents,
        platformFeeCents,
        artistShareCents,
        paymentStatus: "paid",
        stripeSessionId: sessionId,
        stripePaymentIntentId: paymentIntentId,
      });
    } else if (kind === "highlight") {
      // Front-Page Highlight: a one-time $3 rental of the front page,
      // paid to the house — no split, no Connect share. The row is
      // written only here, on confirmed payment, exactly like a
      // boost; it joins the rental line in payment order and the
      // line settles at read time.
      const existing = await db.select().from(schema.reelHighlights).where(eq(schema.reelHighlights.stripeSessionId, sessionId)).limit(1);
      if (existing.length > 0) return;
      await db.insert(schema.reelHighlights).values({
        artistId: num(meta.artistId),
        reelId: num(meta.reelId),
        buyerName: meta.buyerName ?? "",
        amountCents: HIGHLIGHT_PRICE_CENTS,
        paymentStatus: "paid",
        status: "queued",
        stripeSessionId: sessionId,
        stripePaymentIntentId: paymentIntentId,
      });
    } else if (kind === "host") {
      const artistId = num(meta.artistId);
      const customerId = str(obj.customer) || null;
      const subscriptionId = str(obj.subscription) || null;
      const existing = await db.select().from(schema.hostSubscriptions).where(eq(schema.hostSubscriptions.artistId, artistId));
      const live = existing.find((h) => h.status !== "cancelled");
      if (live) {
        await db
          .update(schema.hostSubscriptions)
          .set({ status: "active", stationName: meta.stationName ?? live.stationName, stripeCustomerId: customerId, stripeSubscriptionId: subscriptionId, stripeSessionId: sessionId })
          .where(eq(schema.hostSubscriptions.id, live.id));
      } else {
        await db.insert(schema.hostSubscriptions).values({
          artistId,
          subscriberName: meta.subscriberName ?? "",
          email: meta.email ?? "",
          stationName: meta.stationName ?? "",
          planName: "Host",
          priceCents: HOST_PRICE_CENTS,
          status: "active",
          stripeCustomerId: customerId,
          stripeSubscriptionId: subscriptionId,
          stripeSessionId: sessionId,
        });
      }
      await db.update(schema.artists).set({ isHost: 1, acceptOfflineSubmissions: 1, stationName: meta.stationName ?? "" }).where(eq(schema.artists.id, artistId));
      await grantHostFreeBoosts(db, artistId);
      await ensurePrimaryStationFor(db, artistId);
    } else if (kind === "shelf") {
      // Reel Shelf: a subscription of its own — activating it never
      // touches host status, and its lapse never touches anything but
      // reel visibility (derived from this row's status at read time).
      const artistId = num(meta.artistId);
      const customerId = str(obj.customer) || null;
      const subscriptionId = str(obj.subscription) || null;
      const existing = await db.select().from(schema.reelSubscriptions).where(eq(schema.reelSubscriptions.artistId, artistId));
      const live = existing.find((s) => s.status !== "cancelled");
      if (live) {
        await db
          .update(schema.reelSubscriptions)
          .set({ status: "active", stripeCustomerId: customerId, stripeSubscriptionId: subscriptionId, stripeSessionId: sessionId })
          .where(eq(schema.reelSubscriptions.id, live.id));
      } else {
        await db.insert(schema.reelSubscriptions).values({
          artistId,
          subscriberName: meta.subscriberName ?? "",
          email: meta.email ?? "",
          planName: "Reel Shelf",
          priceCents: SHELF_PRICE_CENTS,
          status: "active",
          stripeCustomerId: customerId,
          stripeSubscriptionId: subscriptionId,
          stripeSessionId: sessionId,
        });
      }
    } else if (kind === "artist_premium" || kind === "host_premium") {
      // Premium: a subscription of its own — activating it touches
      // nothing but premium state (badge, drops, pimping all derive
      // from this row at read time). The first cycle's drop rides
      // the invoice id on the session; invoice.paid grants it too —
      // grantPremiumDrop's invoice ledger makes the pair grant once.
      const artistId = num(meta.artistId);
      const customerId = str(obj.customer) || null;
      const subscriptionId = str(obj.subscription) || null;
      const plan = premiumPlanFor(kind);
      const existing = await db.select().from(schema.premiumSubscriptions).where(eq(schema.premiumSubscriptions.artistId, artistId));
      const live = existing.find((s) => s.kind === kind && s.status !== "cancelled");
      let subRow: PremiumSubRow;
      if (live) {
        await db
          .update(schema.premiumSubscriptions)
          .set({ status: "active", stripeCustomerId: customerId, stripeSubscriptionId: subscriptionId, stripeSessionId: sessionId })
          .where(eq(schema.premiumSubscriptions.id, live.id));
        subRow = { ...live, status: "active", stripeCustomerId: customerId, stripeSubscriptionId: subscriptionId, stripeSessionId: sessionId };
      } else {
        const [inserted] = await db
          .insert(schema.premiumSubscriptions)
          .values({
            artistId,
            kind,
            subscriberName: meta.subscriberName ?? "",
            email: meta.email ?? "",
            planName: plan.name,
            priceCents: plan.priceCents,
            status: "active",
            stripeCustomerId: customerId,
            stripeSubscriptionId: subscriptionId,
            stripeSessionId: sessionId,
          })
          .returning();
        if (!inserted) return;
        subRow = inserted;
      }
      if (kind === "host_premium") {
        // Host Premium is a SUPERSET of Basic: the room rides inside
        // it, so activation turns hosting ON — a fresh buyer becomes
        // a host, an upgrader's room never closes.
        await db.update(schema.artists).set({ isHost: 1, acceptOfflineSubmissions: 1 }).where(eq(schema.artists.id, artistId));
        await ensurePrimaryStationFor(db, artistId);
      }
      const invoiceId = str(obj.invoice);
      if (invoiceId) await grantPremiumDrop(db, subRow, invoiceId);
      if (kind === "host_premium" && meta.upgradeFromBasic === "1") {
        // The upgrade swap, in the same pass: the Basic subscription
        // is replaced — cancelled at Stripe and in the ledger —
        // while hosting stays on through the premium. (The old
        // $2.99 first-invoice credit is retired, White 2026-12-30;
        // the swap itself is unchanged.) Replay-safe: a redelivery
        // finds no live Basic rows left to cancel.
        await cancelBasicHostRowsForUpgrade(db, artistId);
      }
    }
    return;
  }

  if (type === "invoice.paid" || type === "customer.subscription.updated") {
    const subscriptionId = str(obj.subscription) || str(obj.id);
    if (!subscriptionId) return;
    const rows = await db.select().from(schema.hostSubscriptions).where(eq(schema.hostSubscriptions.stripeSubscriptionId, subscriptionId)).limit(1);
    const sub = rows[0];
    if (sub && sub.status !== "cancelled") {
      await db.update(schema.hostSubscriptions).set({ status: "active" }).where(eq(schema.hostSubscriptions.id, sub.id));
      await db.update(schema.artists).set({ isHost: 1, acceptOfflineSubmissions: 1 }).where(eq(schema.artists.id, sub.artistId));
      await grantHostFreeBoosts(db, sub.artistId);
      await ensurePrimaryStationFor(db, sub.artistId);
      return;
    }
    // Not a host subscription — it may be a Reel Shelf one. A
    // subscription id belongs to exactly one of the two tables.
    const shelfRows = await db.select().from(schema.reelSubscriptions).where(eq(schema.reelSubscriptions.stripeSubscriptionId, subscriptionId)).limit(1);
    const shelf = shelfRows[0];
    if (shelf && shelf.status !== "cancelled") {
      await db.update(schema.reelSubscriptions).set({ status: "active" }).where(eq(schema.reelSubscriptions.id, shelf.id));
      return;
    }
    // Or a Premium one: renewal keeps it active, and an invoice.paid
    // drops the month's 5 free boosts + 1 reel spot credit — the
    // invoice id on the grant row makes a replay grant nothing.
    const premiumSubId = type === "invoice.paid" ? str(obj.subscription) : subscriptionId;
    if (!premiumSubId) return;
    const premiumRows = await db.select().from(schema.premiumSubscriptions).where(eq(schema.premiumSubscriptions.stripeSubscriptionId, premiumSubId)).limit(1);
    const premium = premiumRows[0];
    if (premium && premium.status !== "cancelled") {
      await db.update(schema.premiumSubscriptions).set({ status: "active" }).where(eq(schema.premiumSubscriptions.id, premium.id));
      if (premium.kind === "host_premium") {
        // The room rides inside Host Premium — a paid premium cycle
        // always means hosting is on.
        await db.update(schema.artists).set({ isHost: 1, acceptOfflineSubmissions: 1 }).where(eq(schema.artists.id, premium.artistId));
        await ensurePrimaryStationFor(db, premium.artistId);
      }
      if (type === "invoice.paid") {
        await grantPremiumDrop(db, premium, str(obj.id));
      }
    }
    return;
  }

  if (type === "customer.subscription.deleted") {
    const subscriptionId = str(obj.id);
    if (!subscriptionId) return;
    const rows = await db.select().from(schema.hostSubscriptions).where(eq(schema.hostSubscriptions.stripeSubscriptionId, subscriptionId)).limit(1);
    const sub = rows[0];
    if (!sub) {
      // Not a host subscription — a deleted Reel Shelf subscription
      // cancels the shelf row only. The artist's reels hide at read
      // time; songs, profile and host status are never touched.
      const shelfRows = await db.select().from(schema.reelSubscriptions).where(eq(schema.reelSubscriptions.stripeSubscriptionId, subscriptionId)).limit(1);
      const shelf = shelfRows[0];
      if (shelf) {
        await db.update(schema.reelSubscriptions).set({ status: "cancelled" }).where(eq(schema.reelSubscriptions.id, shelf.id));
        return;
      }
      // Or a Premium subscription: cancel its row only — the badge,
      // drops and pimped look all derive from it at read time and
      // hide with it; banked boosts and the pimp record stay.
      const premiumRows = await db.select().from(schema.premiumSubscriptions).where(eq(schema.premiumSubscriptions.stripeSubscriptionId, subscriptionId)).limit(1);
      const premium = premiumRows[0];
      if (premium) {
        await db.update(schema.premiumSubscriptions).set({ status: "cancelled" }).where(eq(schema.premiumSubscriptions.id, premium.id));
        if (premium.kind === "host_premium" && !(await artistKeepsHosting(db, premium.artistId))) {
          // Host Premium carried the room and no other hosting door
          // is open: hosting ends with it, same as a Basic lapse
          // (unless the member takes Basic — a fresh Basic row would
          // have kept this check green).
          await db.update(schema.artists).set({ isHost: 0 }).where(eq(schema.artists.id, premium.artistId));
          await endLiveForArtist(db, premium.artistId);
        }
      }
      return;
    }
    await db.update(schema.hostSubscriptions).set({ status: "cancelled" }).where(eq(schema.hostSubscriptions.id, sub.id));
    // Hosting comes off only when NO hosting door stays open — a
    // live Host Premium row keeps the room (this is the event the
    // upgrade swap itself fires for the replaced Basic sub, and it
    // must never drop the badge mid-swap).
    if (!(await artistKeepsHosting(db, sub.artistId))) {
      await db.update(schema.artists).set({ isHost: 0 }).where(eq(schema.artists.id, sub.artistId));
      await endLiveForArtist(db, sub.artistId);
    }
    return;
  }

  if (type === "charge.refunded") {
    const paymentIntentId = str(obj.payment_intent);
    if (!paymentIntentId) return;
    // Ledger reconciliation: refunded money leaves every total (the
    // payload filters paymentStatus 'refunded' out).
    await db.update(schema.tips).set({ paymentStatus: "refunded" }).where(eq(schema.tips.stripePaymentIntentId, paymentIntentId));
    await db.update(schema.boosts).set({ paymentStatus: "refunded" }).where(eq(schema.boosts.stripePaymentIntentId, paymentIntentId));
    await db.update(schema.shopOrders).set({ paymentStatus: "refunded" }).where(eq(schema.shopOrders.stripePaymentIntentId, paymentIntentId));
    // A refunded highlight drops out of the rental line at the next
    // settle (the chain only carries 'paid'/'ledger' rows), and the
    // next rental in line takes the front page.
    await db.update(schema.reelHighlights).set({ paymentStatus: "refunded" }).where(eq(schema.reelHighlights.stripePaymentIntentId, paymentIntentId));
    return;
  }

  if (type === "account.updated") {
    // A connected artist finished (or changed) their Stripe setup:
    // keep the stored payouts flag warm. The payout status action
    // refreshes live from Stripe anyway, so this is only a cache — and
    // the dashboard webhook endpoint needs 'account.updated' added to
    // its events before Stripe will ever send it.
    const accountId = str(obj.id);
    if (!accountId) return;
    await db
      .update(schema.artists)
      .set({ stripePayoutsEnabled: obj.payouts_enabled === true ? 1 : 0 })
      .where(eq(schema.artists.stripeConnectAccountId, accountId));
  }
}

// ---- My House (White, 2027-01-01) ----
// A host's own membership house on their profile. The door fee and
// the memberships both run on the door model: money moves through
// pay links (the founder's for the $3 door fee, the host's own for
// memberships), the site never touches it and never verifies it —
// the payer confirms in the tab and the action records the state.
// The host keeps 100% of membership money; no ledger rows exist
// for it anywhere.
const HOUSE_DOOR_FEE_CENTS = 300;
const HOUSE_MAX_PRICE_CENTS = 20000;
const HOUSE_MESSAGE_LIMIT = 50;
// House Blog (White, 2027-01-01): how much of the blog one
// getHouse carries — the latest posts, and each post's latest
// comments. A blog post runs longer than a chat line, so it gets
// its own body cap; comments match the Community Room's.
const HOUSE_POST_LIMIT = 20;
const HOUSE_POST_COMMENT_LIMIT = 20;
const HOUSE_POST_BODY_MAX_CHARS = 2000;

// The signed-in listener's own profile row, when the session
// belongs to a listener account (an account with no artist
// profile and a listeners row). Everywhere a listener member
// used to be found by a typed name, the session now carries the
// identity instead — the name on the profile IS the membership
// name, and resolveListenerName reserves it for everyone else.
async function sessionListenerProfile(
  db: Db,
  ctx: Ctx,
): Promise<typeof schema.listeners.$inferSelect | null> {
  if (!ctx.user || ctx.user.artistId != null) return null;
  const rows = await db.select().from(schema.listeners).where(eq(schema.listeners.userId, ctx.user.id)).limit(1);
  return rows[0] ?? null;
}

// Who is looking at a house, resolved once for every house action:
// the host themselves, the founder, a signed-in member (by artist
// id), a signed-in listener member (by their session — their
// profile name is the membership name), or a guest listener member
// (by the name they joined under — the listenerName pattern; names
// belonging to artists are reserved by resolveListenerName, and a
// registered listener's name resolves only for their own session,
// so a name match can only be that listener).
async function houseAccess(
  db: Db,
  ctx: Ctx,
  houseArtistId: number,
  memberName?: string,
): Promise<{ host: typeof schema.artists.$inferSelect; isHost: boolean; isFounder: boolean; isMember: boolean; memberRow: typeof schema.houseMembers.$inferSelect | null }> {
  const hostRows = await db.select().from(schema.artists).where(eq(schema.artists.id, houseArtistId)).limit(1);
  const host = hostRows[0];
  if (!host) throw new Error("That house doesn't exist anymore.");
  const viewerArtistId = ctx.user?.artistId ?? null;
  const isHost = viewerArtistId != null && viewerArtistId === houseArtistId;
  let isFounder = false;
  if (viewerArtistId != null && !isHost) {
    const viewerRows = await db.select().from(schema.artists).where(eq(schema.artists.id, viewerArtistId)).limit(1);
    isFounder = viewerRows[0]?.isFounder === 1;
  }
  let memberRow: typeof schema.houseMembers.$inferSelect | null = null;
  if (viewerArtistId != null) {
    const rows = await db
      .select()
      .from(schema.houseMembers)
      .where(and(eq(schema.houseMembers.houseArtistId, houseArtistId), eq(schema.houseMembers.memberArtistId, viewerArtistId)))
      .limit(1);
    memberRow = rows[0] ?? null;
  }
  if (!memberRow && memberName && memberName.trim() !== "") {
    const rows = await db
      .select()
      .from(schema.houseMembers)
      .where(and(eq(schema.houseMembers.houseArtistId, houseArtistId), eq(schema.houseMembers.memberName, memberName.trim())))
      .limit(1);
    const row = rows[0] ?? null;
    if (row && row.memberArtistId == null) {
      // A name-leg row only ever speaks for a GUEST member. If
      // the name is a registered listener's profile name, the row
      // is that account's membership — their session leg below is
      // the only way in, and a typed copy of their name resolves
      // nothing (the reserved-name guard's whole point).
      const claimed = await db
        .select()
        .from(schema.listeners)
        .where(eq(schema.listeners.name, row.memberName))
        .limit(1);
      if (claimed.length === 0) memberRow = row;
    }
  }
  if (!memberRow && viewerArtistId == null) {
    // A signed-in listener's membership lives under their profile
    // name — the session carries it, so no typed name is needed
    // (the client sends an empty memberName for signed-in viewers).
    const listener = await sessionListenerProfile(db, ctx);
    if (listener) {
      const rows = await db
        .select()
        .from(schema.houseMembers)
        .where(and(eq(schema.houseMembers.houseArtistId, houseArtistId), eq(schema.houseMembers.memberName, listener.name)))
        .limit(1);
      memberRow = rows[0] ?? null;
    }
  }
  return { host, isHost, isFounder, isMember: memberRow != null, memberRow };
}

export const Actions = {
  getPlatform: defineAction({
    description: "Returns the whole platform: artist profiles with badges, crowns and trophies earned from real platform activity (battle champions hold a crown on their profile, hosts earn station trophies, top listeners earn badges — all computed from the platform's own rows, plus a listenerProfiles list carrying every listener's earned badges), tracks with playable audio URLs, recent tips, totals, charts — top tracks by plays/likes/reactions/comments/boosts, top artists and top hosts in different categories, top listeners, and genre charts, all computed from real platform rows — plus the Battle of the Songs: one king-of-the-hill matchup per genre with the current champion, challenger, live vote counts, and recent battle results. Live sessions carry their Auto DJ state — a host can hand the station to Auto DJ, which keeps it playing on its own (boosted tracks first, then submissions, then the queue) until the host takes over.",
    request: z.object({
      // The caller's per-browser id (logged-out callers only) — lets the
      // platform mark which battle vote is theirs and scope private
      // listener data (saved songs, queue, spend totals) to their own
      // browser. Logged-in callers are identified by their account
      // instead. A supplied display name is never enough to read
      // another listener's rows.
      voterKey: z.string().trim().max(80).optional(),
    }),
    response: platformResponse,
    async handler(ctx, args) {
      return loadPlatform(ctx, args.voterKey);
    },
  }),

  seedFounder: defineAction({
    description: "Creates the founder artist profile for White Majik (Majik Made Entertainment) if the platform has no artists yet; safe to call more than once.",
    request: z.object({}),
    response: z.object({ created: z.boolean(), artistId: z.number().nullable() }),
    async handler(ctx): Promise<{ created: boolean; artistId: number | null }> {
      const db = ctx.db<typeof schema>();
      const existing = await db.select().from(schema.artists).limit(1);
      if (existing.length > 0) return { created: false, artistId: existing[0]?.id ?? null };
      const [row] = await db
        .insert(schema.artists)
        .values({
          name: "White Majik",
          bio: "Founder of Majik Made Entertainment. Independent hip-hop artist — writes his own lyrics, builds his own beats, owns his own platform.",
          location: "",
          isFounder: 1,
          isHost: 1,
          freeBoostsBalance: HOST_FREE_BOOSTS,
          freeBoostsGranted: 1,
          stationName: "Majik Made Live",
        })
        .returning();
      ctx.invalidateQueries();
      return { created: true, artistId: row?.id ?? null };
    },
  }),

  createArtist: defineAction({
    description: "Adds a new artist profile to the platform — name, bio, tagline, genre, location, website link — with optional profile picture and banner picture uploads.",
    request: z.object({
      name: z.string().trim().min(1).max(80),
      bio: z.string().trim().max(600).default(""),
      location: z.string().trim().max(80).default(""),
      tagline: z.string().trim().max(120).default(""),
      genre: z.string().trim().max(40).default(""),
      website: z.string().trim().max(200).default(""),
      avatar: fileInput.optional(),
      banner: fileInput.optional(),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const user = requireAuth(ctx);
      if (user.artistId != null) {
        throw new Error("Your account already has an artist profile — edit that one from the Artists tab.");
      }
      // A listener account stays a listener account (White,
      // 2027-01-01): it never creates an artist profile — joining
      // as an artist means signing up as one.
      if (await sessionListenerProfile(db, ctx)) {
        throw new Error("This is a listener account — a listener profile can't become an artist profile. To join as an artist, sign up with a new account.");
      }
      // Artist names are unique on the platform — a second profile with an
      // existing artist's name would let someone post as that artist.
      const existingNames = await db.select().from(schema.artists);
      if (existingNames.some((a) => a.name.trim().toLowerCase() === args.name.trim().toLowerCase())) {
        throw new Error("An artist with that name already exists on the platform.");
      }
      if (args.avatar) requireUploadFile(args.avatar, "image");
      if (args.banner) requireUploadFile(args.banner, "image");
      const avatarBlobKey = args.avatar ? `avatars/${crypto.randomUUID()}` : null;
      const bannerBlobKey = args.banner ? `banners/${crypto.randomUUID()}` : null;
      await putBlobsOrRollback(ctx, [
        ...(args.avatar && avatarBlobKey ? [{ key: avatarBlobKey, file: args.avatar }] : []),
        ...(args.banner && bannerBlobKey ? [{ key: bannerBlobKey, file: args.banner }] : []),
      ]);
      const [row] = await db
        .insert(schema.artists)
        .values({
          name: args.name,
          bio: args.bio,
          location: args.location,
          tagline: args.tagline,
          genre: args.genre,
          website: args.website,
          avatarBlobKey,
          bannerBlobKey,
          isFounder: 0,
        })
        .returning();
      if (!row) {
        await deleteBlobsQuietly(ctx, [avatarBlobKey, bannerBlobKey]);
        throw new Error("createArtist: insert returned no rows");
      }
      // The new profile belongs to this account from the start.
      await db.update(schema.users).set({ artistId: row.id }).where(eq(schema.users.id, user.id));
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  claimArtistProfile: defineAction({
    description:
      "Links an existing artist profile to the logged-in account — how an artist claims a profile they already have (for example the founder profile). Only when the profile has no owner yet and its name matches the account's artist name.",
    request: z.object({
      artistId: z.number().int().positive(),
    }),
    response: z.object({ ok: z.boolean(), artistId: z.number() }),
    async handler(ctx, args): Promise<{ ok: boolean; artistId: number }> {
      const user = requireAuth(ctx);
      const db = ctx.db<typeof schema>();
      await claimArtistProfile(db, user, args.artistId);
      ctx.invalidateQueries();
      return { ok: true, artistId: args.artistId };
    },
  }),

  updateArtist: defineAction({
    description: "Edits an artist profile — name, bio, tagline, genre, location, website link, Spotify link — and optionally replaces the profile picture or banner picture.",
    request: z.object({
      id: z.number().int().positive(),
      name: z.string().trim().min(1).max(80),
      bio: z.string().trim().max(600),
      location: z.string().trim().max(80),
      tagline: z.string().trim().max(120),
      genre: z.string().trim().max(40),
      website: z.string().trim().max(200),
      spotifyUrl: z.string().trim().max(200),
      avatar: fileInput.optional(),
      banner: fileInput.optional(),
      removeAvatar: z.boolean().optional(),
      removeBanner: z.boolean().optional(),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args): Promise<{ ok: boolean }> {
      const db = ctx.db<typeof schema>();
      requireOwnArtist(ctx, args.id);
      // Renaming to another artist's name is the same as taking it.
      const others = await db.select().from(schema.artists);
      if (others.some((a) => a.id !== args.id && a.name.trim().toLowerCase() === args.name.trim().toLowerCase())) {
        throw new Error("An artist with that name already exists on the platform.");
      }
      const patch: Partial<typeof schema.artists.$inferInsert> = {
        name: args.name,
        bio: args.bio,
        location: args.location,
        tagline: args.tagline,
        genre: args.genre,
        website: args.website,
        spotifyUrl: args.spotifyUrl,
      };
      if (args.avatar) requireUploadFile(args.avatar, "image");
      if (args.banner) requireUploadFile(args.banner, "image");
      const current = others.find((a) => a.id === args.id);
      const newFiles: { key: string; file: { dataBase64: string; mimeType: string } }[] = [];
      if (args.avatar) {
        const key = `avatars/${crypto.randomUUID()}`;
        newFiles.push({ key, file: args.avatar });
        patch.avatarBlobKey = key;
      } else if (args.removeAvatar) {
        patch.avatarBlobKey = null;
      }
      if (args.banner) {
        const key = `banners/${crypto.randomUUID()}`;
        newFiles.push({ key, file: args.banner });
        patch.bannerBlobKey = key;
      } else if (args.removeBanner) {
        patch.bannerBlobKey = null;
      }
      await putBlobsOrRollback(ctx, newFiles);
      try {
        await db.update(schema.artists).set(patch).where(eq(schema.artists.id, args.id));
      } catch (err) {
        await deleteBlobsQuietly(ctx, newFiles.map((f) => f.key));
        throw err;
      }
      // Replaced or removed pictures: delete the old files so they don't
      // sit on the volume forever as orphans.
      await deleteBlobsQuietly(ctx, [
        args.avatar || args.removeAvatar ? current?.avatarBlobKey : null,
        args.banner || args.removeBanner ? current?.bannerBlobKey : null,
      ]);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  updateListenerProfile: defineAction({
    description: "Edits the signed-in listener's own listener profile (White, 2027-01-01): the bio and the profile photo. The profile is found from the session, never from a supplied id — a listener can only ever edit their own. The name never changes here: names are identities, reserved platform-wide. Artist accounts have no listener profile and are refused.",
    request: z.object({
      bio: z.string().trim().max(600),
      avatar: fileInput.optional(),
      removeAvatar: z.boolean().optional(),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args): Promise<{ ok: boolean }> {
      const db = ctx.db<typeof schema>();
      requireAuth(ctx);
      const listener = await sessionListenerProfile(db, ctx);
      if (!listener) {
        throw new Error("Your account has no listener profile — listener profiles are made with the listener sign-up on the Home page.");
      }
      if (args.avatar) requireUploadFile(args.avatar, "image");
      const patch: Partial<typeof schema.listeners.$inferInsert> = { bio: args.bio };
      const newFiles: { key: string; file: { dataBase64: string; mimeType: string } }[] = [];
      if (args.avatar) {
        const key = `avatars/${crypto.randomUUID()}`;
        newFiles.push({ key, file: args.avatar });
        patch.avatarBlobKey = key;
      } else if (args.removeAvatar) {
        patch.avatarBlobKey = null;
      }
      await putBlobsOrRollback(ctx, newFiles);
      try {
        await db.update(schema.listeners).set(patch).where(eq(schema.listeners.id, listener.id));
      } catch (err) {
        await deleteBlobsQuietly(ctx, newFiles.map((f) => f.key));
        throw err;
      }
      // A replaced or removed photo: delete the old file so it
      // doesn't sit on the volume forever as an orphan.
      await deleteBlobsQuietly(ctx, [args.avatar || args.removeAvatar ? listener.avatarBlobKey : null]);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  addArtistPhoto: defineAction({
    description: "Adds a picture to an artist's profile photo gallery (up to 12 pictures per profile), with an optional caption.",
    request: z.object({
      artistId: z.number().int().positive(),
      caption: z.string().trim().max(120).default(""),
      photo: fileInput,
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      requireOwnArtist(ctx, args.artistId);
      const artist = await db.select().from(schema.artists).where(eq(schema.artists.id, args.artistId)).limit(1);
      if (artist.length === 0) throw new Error("That artist profile doesn't exist anymore.");
      const existing = await db.select().from(schema.artistPhotos).where(eq(schema.artistPhotos.artistId, args.artistId));
      if (existing.length >= MAX_ARTIST_PHOTOS) {
        throw new Error(`A profile gallery holds up to ${MAX_ARTIST_PHOTOS} pictures — remove one first.`);
      }
      requireUploadFile(args.photo, "image");
      const blobKey = `artist-photos/${crypto.randomUUID()}`;
      await putBlobsOrRollback(ctx, [{ key: blobKey, file: args.photo }]);
      const [row] = await db
        .insert(schema.artistPhotos)
        .values({ artistId: args.artistId, blobKey, caption: args.caption, sortOrder: existing.length })
        .returning();
      if (!row) {
        await deleteBlobsQuietly(ctx, [blobKey]);
        throw new Error("addArtistPhoto: insert returned no rows");
      }
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  deleteArtistPhoto: defineAction({
    description: "Removes one picture from an artist's profile photo gallery and deletes its stored file.",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args): Promise<{ ok: boolean }> {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.artistPhotos).where(eq(schema.artistPhotos.id, args.id)).limit(1);
      const photo = rows[0];
      if (photo) requireOwnArtist(ctx, photo.artistId);
      if (photo) {
        await db.delete(schema.artistPhotos).where(eq(schema.artistPhotos.id, args.id));
        try {
          await ctx.blobs.delete(photo.blobKey);
        } catch {
          // Row is gone; a leftover blob is harmless.
        }
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  uploadTrack: defineAction({
    description: "Uploads a track's audio file (and optional cover art) for an artist and publishes it on the artist's profile and across the room. Battles are opt-in: battleOptIn defaults to false, so a new song stays out of Battle of the Songs unless the artist checks it.",
    request: z.object({
      artistId: z.number().int().positive(),
      title: z.string().trim().min(1).max(120),
      genre: z.string().trim().min(1).max(40).default("Hip-Hop / Rap"),
      description: z.string().trim().max(600).default(""),
      explicit: z.boolean().default(false),
      battleOptIn: z.boolean().default(false),
      // Measured by the uploader's browser; feeds the server Auto DJ timer.
      durationSec: z.number().int().min(1).max(3600).nullable().optional(),
      audio: fileInput,
      cover: fileInput.optional(),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      requireOwnArtist(ctx, args.artistId);
      const artist = await db.select().from(schema.artists).where(eq(schema.artists.id, args.artistId)).limit(1);
      if (artist.length === 0) throw new Error("That artist profile doesn't exist anymore.");
      // Upload gate (White, 2026-12-31): a NEW song needs a monthly
      // premium behind it — checked before any bytes are stored, so a
      // refused upload saves nothing. Existing tracks are untouched.
      if (!(await artistCanUpload(db, args.artistId))) {
        throw new Error("Uploads are free with a monthly premium — Artist Premium $10/month or Host Premium $20/month.");
      }
      requireGenre(args.genre);
      requireUploadFile(args.audio, "audio");
      if (args.cover) requireUploadFile(args.cover, "image");
      const stamp = crypto.randomUUID();
      const audioBlobKey = `tracks/${stamp}/audio`;
      const coverBlobKey = args.cover ? `tracks/${stamp}/cover` : null;
      await putBlobsOrRollback(ctx, [
        { key: audioBlobKey, file: args.audio },
        ...(args.cover && coverBlobKey ? [{ key: coverBlobKey, file: args.cover }] : []),
      ]);
      let row;
      try {
        [row] = await db
          .insert(schema.tracks)
          .values({
            artistId: args.artistId,
            title: args.title,
            genre: args.genre,
            description: args.description,
            explicit: args.explicit ? 1 : 0,
            battleOptIn: args.battleOptIn ? 1 : 0,
            durationSec: args.durationSec ?? null,
            audioBlobKey,
            audioMime: args.audio.mimeType,
            coverBlobKey,
          })
          .returning();
      } catch (err) {
        await deleteBlobsQuietly(ctx, [audioBlobKey, coverBlobKey]);
        throw err;
      }
      if (!row) {
        await deleteBlobsQuietly(ctx, [audioBlobKey, coverBlobKey]);
        throw new Error("uploadTrack: insert returned no rows");
      }
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  updateTrack: defineAction({
    description: "Edits a track's title, genre, description, and explicit flag. An optional cover replaces the track's cover picture; leaving it out keeps the current cover.",
    request: z.object({
      id: z.number().int().positive(),
      title: z.string().trim().min(1).max(120),
      genre: z.string().trim().min(1).max(40),
      description: z.string().trim().max(600),
      explicit: z.boolean(),
      cover: fileInput.optional(),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args): Promise<{ ok: boolean }> {
      const db = ctx.db<typeof schema>();
      await requireOwnTrack(ctx, args.id);
      requireGenre(args.genre);
      let coverBlobKey: string | undefined;
      let oldCoverBlobKey: string | null = null;
      if (args.cover) {
        requireUploadFile(args.cover, "image");
        const rows = await db.select().from(schema.tracks).where(eq(schema.tracks.id, args.id)).limit(1);
        oldCoverBlobKey = rows[0]?.coverBlobKey ?? null;
        coverBlobKey = `tracks/${crypto.randomUUID()}/cover`;
        await putBlobsOrRollback(ctx, [{ key: coverBlobKey, file: args.cover }]);
      }
      try {
        await db
          .update(schema.tracks)
          .set({ title: args.title, genre: args.genre, description: args.description, explicit: args.explicit ? 1 : 0, ...(coverBlobKey ? { coverBlobKey } : {}) })
          .where(eq(schema.tracks.id, args.id));
      } catch (err) {
        if (coverBlobKey) await deleteBlobsQuietly(ctx, [coverBlobKey]);
        throw err;
      }
      if (coverBlobKey && oldCoverBlobKey && oldCoverBlobKey !== coverBlobKey) {
        await deleteBlobsQuietly(ctx, [oldCoverBlobKey]);
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  setTrackVisibility: defineAction({
    description: "Flips a track between public (shows across the room in public lists) and profile-only (lives only on the artist's own profile). Only the track's owner can change it. New uploads default to public.",
    request: z.object({
      trackId: z.number().int().positive(),
      profileOnly: z.boolean(),
    }),
    response: z.object({ ok: z.boolean(), profileOnly: z.boolean() }),
    async handler(ctx, args): Promise<{ ok: boolean; profileOnly: boolean }> {
      const db = ctx.db<typeof schema>();
      await requireOwnTrack(ctx, args.trackId);
      await db
        .update(schema.tracks)
        .set({ profileOnly: args.profileOnly ? 1 : 0 })
        .where(eq(schema.tracks.id, args.trackId));
      ctx.invalidateQueries();
      return { ok: true, profileOnly: args.profileOnly };
    },
  }),

  deleteTrack: defineAction({
    description: "Removes a track and its uploaded audio and cover files from the platform.",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args): Promise<{ ok: boolean }> {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.tracks).where(eq(schema.tracks.id, args.id)).limit(1);
      const track = rows[0];
      if (track) await requireOwnTrack(ctx, args.id);
      if (track) await deleteTrackCascade(ctx, track);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  recordPlay: defineAction({
    description: "Counts one play for a track when a listener starts playing it.",
    request: z.object({ trackId: z.number().int().positive() }),
    response: z.object({ plays: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.tracks).where(eq(schema.tracks.id, args.trackId)).limit(1);
      const track = rows[0];
      if (!track) throw new Error("Track not found.");
      const plays = track.plays + 1;
      await db.update(schema.tracks).set({ plays }).where(eq(schema.tracks.id, args.trackId));
      ctx.invalidateQueries();
      return { plays };
    },
  }),

  likeTrack: defineAction({
    description: "Adds one like to a track.",
    request: z.object({ trackId: z.number().int().positive() }),
    response: z.object({ likes: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.tracks).where(eq(schema.tracks.id, args.trackId)).limit(1);
      const track = rows[0];
      if (!track) throw new Error("Track not found.");
      const likes = track.likes + 1;
      await db.update(schema.tracks).set({ likes }).where(eq(schema.tracks.id, args.trackId));
      ctx.invalidateQueries();
      return { likes };
    },
  }),

  becomeHost: defineAction({
    description: "REMOVED (White, 2026-12-30): the $2.99 Basic Host signup is gone — hosting runs through Host Premium now ($20/month, one plan with everything in it). The action stays defined so older clients get the plain refusal.",
    request: z.object({
      artistId: z.number().int().positive(),
      subscriberName: z.string().trim().min(1).max(80),
      email: z.string().trim().min(3).max(120),
      stationName: z.string().trim().min(1).max(80),
    }),
    response: z.object({ id: z.number(), status: z.string(), priceCents: z.number(), checkoutUrl: z.string().nullable().default(null), checkoutClientSecret: z.string().nullable().default(null) }),
    async handler(_ctx, _args) {
      throw new Error("Hosting runs through Host Premium now — $20 a month, one plan with everything in it.");
    },
  }),

  cancelHost: defineAction({
    description: "Cancels an artist's Host subscription and removes the host badge.",
    request: z.object({
      subscriptionId: z.number().int().positive(),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args): Promise<{ ok: boolean }> {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.hostSubscriptions).where(eq(schema.hostSubscriptions.id, args.subscriptionId)).limit(1);
      const sub = rows[0];
      if (sub) requireOwnArtist(ctx, sub.artistId);
      if (sub) {
        if (paymentsEnabled() && sub.stripeSubscriptionId) {
          await cancelStripeSubscription(sub.stripeSubscriptionId);
        }
        await db.update(schema.hostSubscriptions).set({ status: "cancelled" }).where(eq(schema.hostSubscriptions.id, args.subscriptionId));
        // Only remove the badge if no other hosting door remains —
        // another live Basic row, a live Host Premium (the room
        // rides inside it), or the founder.
        if (!(await artistKeepsHosting(db, sub.artistId))) {
          await db.update(schema.artists).set({ isHost: 0 }).where(eq(schema.artists.id, sub.artistId));
          // Losing the station ends the show: session closed, ON AIR
          // off, unplayed submissions back to waiting.
          await endLiveForArtist(db, sub.artistId);
        }
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  subscribeReelShelf: defineAction({
    description: "CLOSED (White, 2026-12-30): the Reel Shelf is not sold anymore — new purchases are refused. Existing shelf rows and their expiry keep governing which reels show, exactly as before.",
    request: z.object({
      artistId: z.number().int().positive(),
      subscriberName: z.string().trim().min(1).max(80),
      email: z.string().trim().min(3).max(120),
    }),
    response: z.object({ id: z.number(), status: z.string(), priceCents: z.number(), checkoutUrl: z.string().nullable().default(null), checkoutClientSecret: z.string().nullable().default(null) }),
    async handler(_ctx, _args) {
      throw new Error("The Reel Shelf isn't sold anymore — the reels already up stay up.");
    },
  }),

  cancelReelShelf: defineAction({
    description: "Cancels an artist's Reel Shelf subscription. Their reels come down — hidden, never deleted — and come back if they re-subscribe. Songs, profile and host status are never touched.",
    request: z.object({
      subscriptionId: z.number().int().positive(),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args): Promise<{ ok: boolean }> {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.reelSubscriptions).where(eq(schema.reelSubscriptions.id, args.subscriptionId)).limit(1);
      const sub = rows[0];
      if (sub) requireOwnArtist(ctx, sub.artistId);
      if (sub) {
        if (paymentsEnabled() && sub.stripeSubscriptionId) {
          await cancelStripeSubscription(sub.stripeSubscriptionId);
        }
        await db.update(schema.reelSubscriptions).set({ status: "cancelled" }).where(eq(schema.reelSubscriptions.id, args.subscriptionId));
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  subscribePremium: defineAction({
    description: "Signs an artist up for a Premium subscription — Artist Premium ($10.00/month, profile extras) or Host Premium ($20.00/month, station extras and the room itself — hosting runs through Host Premium now). Premiums are monthly only (White, 2026-12-30): billing: \"year\" is refused. Host Premium is a superset of the old $2.99 Basic host plan: it includes the room itself, and a Basic host upgrading pays the full premium price (the old $2.99 upgrade credit is retired) while the upgrade REPLACES the Basic subscription — never two subs, never a gap in host status. Records the subscription as pending until Stripe billing is connected; with Stripe on, the premium turns on only when the webhook confirms the subscription. The first month's drop (5 free boosts + 1 reel spot credit) lands with the first paid invoice.",
    request: z.object({
      artistId: z.number().int().positive(),
      kind: z.enum(["artist_premium", "host_premium"]),
      billing: z.enum(["month", "year"]).default("month"),
      subscriberName: z.string().trim().min(1).max(80),
      email: z.string().trim().min(3).max(120),
    }),
    response: z.object({ id: z.number(), status: z.string(), priceCents: z.number(), upgradeCreditCents: z.number().default(0), checkoutUrl: z.string().nullable().default(null), checkoutClientSecret: z.string().nullable().default(null) }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      requireOwnArtist(ctx, args.artistId);
      // Monthly only now (White, 2026-12-30): the yearly prices are
      // gone. The billing field stays in the schema so older clients
      // get this plain refusal instead of a validation dump.
      if (args.billing === "year") throw new Error("Premiums are monthly only now.");
      const artistRows = await db.select().from(schema.artists).where(eq(schema.artists.id, args.artistId)).limit(1);
      if (!artistRows[0]) throw new Error("That artist profile doesn't exist anymore.");
      if (artistRows[0].isFounder === 1) {
        // Founder comp: both premiums are already his, free — no
        // subscription, no checkout, no charge, ever.
        throw new Error("You're the founder — both Premiums are already yours, free. No signup, no charge.");
      }
      if (!args.email.includes("@")) throw new Error("Enter a valid email for billing.");
      const plan = premiumPlanFor(args.kind);
      const priceCents = plan.priceCents;
      // If there's already a live premium of this kind, return it instead of duplicating.
      const existing = await db.select().from(schema.premiumSubscriptions).where(eq(schema.premiumSubscriptions.artistId, args.artistId));
      const live = existing.find((s) => s.kind === args.kind && s.status !== "cancelled");
      // The upgrade (Host Premium only): the member already holds a
      // Basic host plan. The old $2.99 upgrade credit is retired
      // (White, 2026-12-30) — upgradeCreditCents is always 0 — but
      // the REPLACEMENT still happens: a paid Basic subscription (an
      // active row with a Stripe subscription behind it) is replaced
      // by the premium (flag rides the metadata) so the member never
      // carries two subscriptions and hosting never gaps.
      const basicRows = args.kind === "host_premium" ? await liveBasicHostRows(db, args.artistId) : [];
      const paidBasic = basicRows.find((h) => h.status === "active" && !!h.stripeSubscriptionId);
      const upgradeCreditCents = 0;
      const replacingBasic = !!paidBasic;
      if (paymentsEnabled() && (!live || live.status === "pending_stripe")) {
        // Real billing: the premium turns on only when the webhook
        // confirms the subscription — never on an unpaid checkout.
        // The upgrade flag rides the session metadata so the webhook
        // performs the swap (cancel Basic, keep hosting) in the same
        // pass that activates the premium.
        const checkout = await createCheckoutSession({
          kind: args.kind,
          amountCents: priceCents,
          interval: "month",
          upgradeCreditCents,
          productName: `The Majik Room — ${plan.name}`,
          customerEmail: args.email,
          metadata: {
            kind: args.kind,
            billing: "month",
            artistId: String(args.artistId),
            subscriberName: args.subscriberName,
            email: args.email,
            upgradeFromBasic: replacingBasic ? "1" : "0",
          },
        });
        return { id: live?.id ?? 0, status: "checkout", priceCents, upgradeCreditCents, checkoutUrl: checkout.url, checkoutClientSecret: checkout.clientSecret };
      }
      if (live) {
        return { id: live.id, status: live.status, priceCents: live.priceCents, upgradeCreditCents: 0, checkoutUrl: null, checkoutClientSecret: null };
      }
      const [row] = await db
        .insert(schema.premiumSubscriptions)
        .values({
          artistId: args.artistId,
          kind: args.kind,
          subscriberName: args.subscriberName,
          email: args.email,
          planName: plan.name,
          priceCents,
          status: "pending_stripe",
        })
        .returning();
      if (!row) throw new Error("subscribePremium: insert returned no rows");
      if (args.kind === "host_premium") {
        // Ledger mode: Host Premium includes the room, and it
        // replaces Basic on the spot — hosting never gaps because
        // the premium row is already live when Basic is cancelled.
        await db.update(schema.artists).set({ isHost: 1, acceptOfflineSubmissions: 1 }).where(eq(schema.artists.id, args.artistId));
        await ensurePrimaryStationFor(db, args.artistId);
        await cancelBasicHostRowsForUpgrade(db, args.artistId);
      }
      // Ledger mode: the row already counts as live, so the first
      // month's drop lands now, ledgered under a synthetic invoice
      // id unique to this subscription row.
      await grantPremiumDrop(db, row, `ledger:${row.id}`);
      ctx.invalidateQueries();
      return { id: row.id, status: row.status, priceCents: row.priceCents, upgradeCreditCents: 0, checkoutUrl: null, checkoutClientSecret: null };
    },
  }),

  cancelPremium: defineAction({
    description: "Cancels one of an artist's Premium subscriptions. The badge, monthly drops and pimped look for that door hide — banked boosts, spot credits and the Pimp My Room record stay, and re-subscribing restores the same setup. Cancelling Host Premium also ends hosting (the room rode inside it) unless a Basic host plan or the founder status keeps the room open.",
    request: z.object({
      subscriptionId: z.number().int().positive(),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args): Promise<{ ok: boolean }> {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.premiumSubscriptions).where(eq(schema.premiumSubscriptions.id, args.subscriptionId)).limit(1);
      const sub = rows[0];
      if (sub) requireOwnArtist(ctx, sub.artistId);
      if (sub) {
        if (paymentsEnabled() && sub.stripeSubscriptionId) {
          await cancelStripeSubscription(sub.stripeSubscriptionId);
        }
        await db.update(schema.premiumSubscriptions).set({ status: "cancelled" }).where(eq(schema.premiumSubscriptions.id, args.subscriptionId));
        if (sub.kind === "host_premium" && !(await artistKeepsHosting(db, sub.artistId))) {
          // Host Premium carried the room: with no other hosting
          // door open, hosting ends with it — same as a Basic lapse.
          await db.update(schema.artists).set({ isHost: 0 }).where(eq(schema.artists.id, sub.artistId));
          await endLiveForArtist(db, sub.artistId);
        }
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  uploadPimpAsset: defineAction({
    description: "Uploads one member-supplied Pimp My Room asset into the DRAFT setup: a background, banner or decal image, the tip photo (profile surface — shows on the artist's Tips tab and in the visitor tip dialog), the picture frame (profile surface — wraps the big profile photo), the stage frame (station surface — wraps the live room's Now Playing panel), the live-room tip/boost alert graphic, or the intro sting audio. Every asset is the member's own file — the platform provides no furniture. The draft renders publicly only after Confirm, and only while the matching premium is active.",
    request: z.object({
      artistId: z.number().int().positive(),
      slot: z.enum(["profileBackground", "profileBanner", "profileDecal", "tipPhoto", "profileFrame", "stationBackground", "stationBanner", "alertGraphic", "stingAudio", "stageFrame"]),
      file: fileInput,
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args): Promise<{ ok: boolean }> {
      const db = ctx.db<typeof schema>();
      requireOwnArtist(ctx, args.artistId);
      const isAudio = args.slot === "stingAudio";
      requireUploadFile(args.file, isAudio ? "audio" : "image");
      if (isAudio && decodedSizeBytes(args.file.dataBase64) > MAX_STING_BYTES) {
        throw new Error("That sting is over 10 MB — it's a short drop, not a song. Export a smaller copy.");
      }
      const room = await getOrCreatePimpRoom(db, args.artistId);
      const key = `pimp/${args.artistId}/${args.slot}-${crypto.randomUUID()}`;
      await putBlobsOrRollback(ctx, [{ key, file: args.file }]);
      const patch: Partial<typeof schema.pimpRooms.$inferInsert> = { updatedAt: new Date() };
      let replacedKey: string | null = null;
      switch (args.slot) {
        case "profileBackground": replacedKey = room.profileBgKey; patch.profileBgKey = key; break;
        case "profileBanner": replacedKey = room.profileBannerKey; patch.profileBannerKey = key; break;
        case "tipPhoto": replacedKey = room.profileTipPhotoKey; patch.profileTipPhotoKey = key; break;
        case "profileFrame": replacedKey = room.profileFrameKey; patch.profileFrameKey = key; break;
        case "stageFrame": replacedKey = room.stationStageFrameKey; patch.stationStageFrameKey = key; break;
        case "stationBackground": replacedKey = room.stationBgKey; patch.stationBgKey = key; break;
        case "stationBanner": replacedKey = room.stationBannerKey; patch.stationBannerKey = key; break;
        case "alertGraphic": replacedKey = room.alertGraphicKey; patch.alertGraphicKey = key; break;
        case "stingAudio": replacedKey = room.stingAudioKey; patch.stingAudioKey = key; break;
        case "profileDecal": {
          const decals = parseStringArray(room.profileDecalKeys);
          if (decals.length >= PIMP_MAX_DECALS) {
            await deleteBlobsQuietly(ctx, [key]);
            throw new Error(`That's ${PIMP_MAX_DECALS} decals up already — remove one to add another.`);
          }
          patch.profileDecalKeys = JSON.stringify([...decals, key]);
          break;
        }
      }
      await db.update(schema.pimpRooms).set(patch).where(eq(schema.pimpRooms.id, room.id));
      if (replacedKey) await deleteBlobsQuietly(ctx, [replacedKey]);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  deletePimpAsset: defineAction({
    description: "Removes one member-supplied Pimp My Room asset from the DRAFT setup (a decal is picked by its index). The confirmed live setup keeps rendering until the member re-confirms.",
    request: z.object({
      artistId: z.number().int().positive(),
      slot: z.enum(["profileBackground", "profileBanner", "profileDecal", "tipPhoto", "profileFrame", "stationBackground", "stationBanner", "alertGraphic", "stingAudio", "stageFrame"]),
      decalIndex: z.number().int().min(0).optional(),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args): Promise<{ ok: boolean }> {
      const db = ctx.db<typeof schema>();
      requireOwnArtist(ctx, args.artistId);
      const room = await getOrCreatePimpRoom(db, args.artistId);
      const patch: Partial<typeof schema.pimpRooms.$inferInsert> = { updatedAt: new Date() };
      let removedKey: string | null = null;
      switch (args.slot) {
        case "profileBackground": removedKey = room.profileBgKey; patch.profileBgKey = null; break;
        case "profileBanner": removedKey = room.profileBannerKey; patch.profileBannerKey = null; break;
        case "tipPhoto": removedKey = room.profileTipPhotoKey; patch.profileTipPhotoKey = null; break;
        case "profileFrame": removedKey = room.profileFrameKey; patch.profileFrameKey = null; break;
        case "stageFrame": removedKey = room.stationStageFrameKey; patch.stationStageFrameKey = null; break;
        case "stationBackground": removedKey = room.stationBgKey; patch.stationBgKey = null; break;
        case "stationBanner": removedKey = room.stationBannerKey; patch.stationBannerKey = null; break;
        case "alertGraphic": removedKey = room.alertGraphicKey; patch.alertGraphicKey = null; break;
        case "stingAudio": removedKey = room.stingAudioKey; patch.stingAudioKey = null; break;
        case "profileDecal": {
          const decals = parseStringArray(room.profileDecalKeys);
          const idx = args.decalIndex ?? -1;
          if (idx < 0 || idx >= decals.length) throw new Error("That decal isn't there anymore.");
          removedKey = decals[idx] ?? null;
          patch.profileDecalKeys = JSON.stringify(decals.filter((_, i) => i !== idx));
          break;
        }
      }
      await db.update(schema.pimpRooms).set(patch).where(eq(schema.pimpRooms.id, room.id));
      if (removedKey) await deleteBlobsQuietly(ctx, [removedKey]);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  savePimpSettings: defineAction({
    description: "Saves the member's own Pimp My Room choices into the DRAFT setup: profile accent color, profile section order, profile song (one of their own tracks), name style (the lettering pick for the artist's name — graffiti, chrome, fire, or none), live chat colors, and the host's pinned welcome line. Settings are the member's own picks — the platform provides no furniture, only the hooks.",
    request: z.object({
      artistId: z.number().int().positive(),
      surface: z.enum(["profile", "station"]),
      accentColor: z.string().trim().max(9).optional(),
      sectionOrder: z.array(z.string().trim().min(1).max(24)).max(12).optional(),
      profileSongTrackId: z.number().int().positive().nullable().optional(),
      nameStyle: z.string().trim().max(24).nullable().optional(),
      chatNameColor: z.string().trim().max(9).optional(),
      chatTextColor: z.string().trim().max(9).optional(),
      welcomeLine: z.string().trim().max(160).optional(),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args): Promise<{ ok: boolean }> {
      const db = ctx.db<typeof schema>();
      requireOwnArtist(ctx, args.artistId);
      const hexOk = (v: string | undefined): string | undefined => {
        if (v === undefined) return undefined;
        if (v === "") return "";
        if (!/^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(v)) throw new Error("Colors are hex picks — #fff or #ffffff.");
        return v;
      };
      const room = await getOrCreatePimpRoom(db, args.artistId);
      const patch: Partial<typeof schema.pimpRooms.$inferInsert> = { updatedAt: new Date() };
      if (args.surface === "profile") {
        const accent = hexOk(args.accentColor);
        if (accent !== undefined) patch.profileAccentColor = accent;
        if (args.sectionOrder !== undefined) {
          const allowed = new Set(["songs", "shop", "about", "photos", "trophies", "charts"]);
          patch.profileSectionOrder = JSON.stringify(args.sectionOrder.filter((s) => allowed.has(s)));
        }
        if (args.profileSongTrackId !== undefined) {
          if (args.profileSongTrackId != null) {
            const trackRows = await db.select().from(schema.tracks).where(eq(schema.tracks.id, args.profileSongTrackId)).limit(1);
            if (!trackRows[0] || trackRows[0].artistId !== args.artistId) {
              throw new Error("Your featured song has to be one of your own tracks.");
            }
          }
          patch.profileSongTrackId = args.profileSongTrackId;
        }
        if (args.nameStyle !== undefined) {
          const style = args.nameStyle ?? "";
          if (style !== "" && style !== "graffiti" && style !== "chrome" && style !== "fire") {
            throw new Error("Name styles are Graffiti, Chrome or Fire — or None to clear it.");
          }
          patch.profileNameStyle = style;
        }
      } else {
        const nameColor = hexOk(args.chatNameColor);
        if (nameColor !== undefined) patch.chatNameColor = nameColor;
        const textColor = hexOk(args.chatTextColor);
        if (textColor !== undefined) patch.chatTextColor = textColor;
        if (args.welcomeLine !== undefined) patch.welcomeLine = args.welcomeLine;
      }
      await db.update(schema.pimpRooms).set(patch).where(eq(schema.pimpRooms.id, room.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  confirmPimpRoom: defineAction({
    description: "Confirms one surface of the artist's Pimp My Room: the current DRAFT setup becomes the LIVE setup the public sees (while the matching premium is active), and the tab flips to 'Pimped Out' until the next edit. Editing after a confirm never touches the live setup — the draft and the showroom stay separate.",
    request: z.object({
      artistId: z.number().int().positive(),
      surface: z.enum(["profile", "station"]),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args): Promise<{ ok: boolean }> {
      const db = ctx.db<typeof schema>();
      requireOwnArtist(ctx, args.artistId);
      const room = await getOrCreatePimpRoom(db, args.artistId);
      if (args.surface === "profile") {
        await db
          .update(schema.pimpRooms)
          .set({ profileLiveJson: JSON.stringify(profileDraftSetup(room)), updatedAt: new Date() })
          .where(eq(schema.pimpRooms.id, room.id));
      } else {
        await db
          .update(schema.pimpRooms)
          .set({ stationLiveJson: JSON.stringify(stationDraftSetup(room)), updatedAt: new Date() })
          .where(eq(schema.pimpRooms.id, room.id));
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  uploadPremiumSpotReel: defineAction({
    description: "Uploads one reel — a video clip of 10 seconds or less — just for a premium front-page spot: no Reel Shelf required, the spot carries the reel itself. Same measure-and-transcode path as shelf reels; only the web copy is kept. Takes an active premium (either door).",
    request: z.object({
      artistId: z.number().int().positive(),
      video: videoFileInput,
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      requireOwnArtist(ctx, args.artistId);
      const artist = await db.select().from(schema.artists).where(eq(schema.artists.id, args.artistId)).limit(1);
      if (artist.length === 0) throw new Error("That artist profile doesn't exist anymore.");
      const subRows = await db.select().from(schema.premiumSubscriptions).where(eq(schema.premiumSubscriptions.artistId, args.artistId));
      const giftRows = await founderGrantsFor(db, args.artistId);
      if (premiumKindsFromRows(subRows, args.artistId, giftRows).size === 0 && artist[0]?.isFounder !== 1) {
        throw new Error("Spot reels ride a Premium — turn on Artist Premium or Host Premium from your Pimp My Room tab first.");
      }
      const mine = await db.select().from(schema.premiumSpotReels).where(eq(schema.premiumSpotReels.artistId, args.artistId));
      if (mine.length >= REEL_SLOTS) {
        throw new Error(`You have ${REEL_SLOTS} spot reels saved — remove one to upload another.`);
      }
      requireVideoFile(args.video);
      if (!(await checkFfmpeg())) {
        throw new Error("Video uploads aren't available on this server yet — try again later.");
      }
      const dir = await mkdtemp(path.join(tmpdir(), "majik-spot-reel-"));
      const inPath = path.join(dir, "original");
      const outPath = path.join(dir, "reel.mp4");
      let blobKey: string | null = null;
      try {
        await writeFile(inPath, decodeBase64(args.video.dataBase64));
        const duration = await probeVideoDurationSec(inPath);
        if (duration > REEL_DURATION_REJECT_SEC) {
          throw new Error(`That clip runs ${Math.round(duration)} seconds — reels are ${REEL_MAX_DURATION_SEC} seconds max. Trim it and upload again.`);
        }
        await transcodeReelMp4(inPath, outPath);
        const bytes = await readFile(outPath);
        blobKey = `premium-spot-reels/${crypto.randomUUID()}/video`;
        await ctx.blobs.put(blobKey, bytes, { contentType: "video/mp4" });
        let row;
        try {
          [row] = await db
            .insert(schema.premiumSpotReels)
            .values({
              artistId: args.artistId,
              videoBlobKey: blobKey,
              durationSec: Math.max(1, Math.round(duration)),
              sizeBytes: bytes.byteLength,
            })
            .returning();
        } catch (err) {
          await deleteBlobsQuietly(ctx, [blobKey]);
          throw err;
        }
        if (!row) {
          await deleteBlobsQuietly(ctx, [blobKey]);
          throw new Error("uploadPremiumSpotReel: insert returned no rows");
        }
        ctx.invalidateQueries();
        return { id: row.id };
      } finally {
        await rm(dir, { recursive: true, force: true }).catch(() => {});
      }
    },
  }),

  deletePremiumSpotReel: defineAction({
    description: "Removes one of the artist's premium spot reels for good. A claimed spot still pointing at it settles to skipped at the next read — it loses its place in the premium line. Only the reel's owner can delete it.",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args): Promise<{ ok: boolean }> {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.premiumSpotReels).where(eq(schema.premiumSpotReels.id, args.id)).limit(1);
      const reel = rows[0];
      if (reel) requireOwnArtist(ctx, reel.artistId);
      if (reel) {
        await db.delete(schema.premiumSpotReels).where(eq(schema.premiumSpotReels.id, reel.id));
        await deleteBlobsQuietly(ctx, [reel.videoBlobKey]);
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  claimPremiumSpot: defineAction({
    description: "Claims one banked premium reel spot credit: picks one of the artist's own reels (a shelf reel or an uploaded spot reel) and puts it in the premium line for its own 24 hours on the front page — a separate line from the paid Highlight, chained in claim order. Spends the artist's oldest credit from a premium they still hold.",
    request: z.object({
      reelId: z.number().int().positive().optional(),
      spotReelId: z.number().int().positive().optional(),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const artistId = requireOwnArtistId(ctx);
      if ((args.reelId == null) === (args.spotReelId == null)) {
        throw new Error("Pick one reel for the spot.");
      }
      if (args.reelId != null) {
        const rows = await db.select().from(schema.reels).where(eq(schema.reels.id, args.reelId)).limit(1);
        if (!rows[0] || rows[0].artistId !== artistId) throw new Error("That's not your reel — a spot can only crown your own reels.");
      } else {
        const rows = await db.select().from(schema.premiumSpotReels).where(eq(schema.premiumSpotReels.id, args.spotReelId!)).limit(1);
        if (!rows[0] || rows[0].artistId !== artistId) throw new Error("That's not your reel — a spot can only crown your own reels.");
      }
      const subRows = await db.select().from(schema.premiumSubscriptions).where(eq(schema.premiumSubscriptions.artistId, artistId));
      const giftRows = await founderGrantsFor(db, artistId);
      const activeKinds = premiumKindsFromRows(subRows, artistId, giftRows);
      if (activeKinds.size === 0) {
        // Founder comp: no subscription rows — both doors are his.
        const me = await db.select().from(schema.artists).where(eq(schema.artists.id, artistId)).limit(1);
        if (me[0]?.isFounder === 1) {
          activeKinds.add("artist_premium");
          activeKinds.add("host_premium");
        }
      }
      if (activeKinds.size === 0) {
        throw new Error("Your Premium is off — renew it and your banked spot credits are right here waiting.");
      }
      const credits = await db
        .select()
        .from(schema.premiumSpotCredits)
        .where(and(eq(schema.premiumSpotCredits.artistId, artistId), isNull(schema.premiumSpotCredits.usedSpotId)))
        .orderBy(asc(schema.premiumSpotCredits.id));
      const credit = credits.find((c) => activeKinds.has(c.kind === "host_premium" ? "host_premium" : "artist_premium"));
      if (!credit) {
        throw new Error("No spot credits banked right now — each Premium drops one a month.");
      }
      const [row] = await db
        .insert(schema.premiumSpots)
        .values({
          artistId,
          kind: credit.kind,
          creditId: credit.id,
          reelId: args.reelId ?? null,
          spotReelId: args.spotReelId ?? null,
          status: "queued",
        })
        .returning();
      if (!row) throw new Error("claimPremiumSpot: insert returned no rows");
      await db.update(schema.premiumSpotCredits).set({ usedSpotId: row.id }).where(eq(schema.premiumSpotCredits.id, credit.id));
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  uploadReel: defineAction({
    description: "Uploads one reel — a video clip of 10 seconds or less — to the artist's Reel Shelf: 5 slots, and the shelf must be active. The phone original is measured and transcoded to a web MP4 on the server; only the web copy is kept.",
    request: z.object({
      artistId: z.number().int().positive(),
      video: videoFileInput,
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      requireOwnArtist(ctx, args.artistId);
      const artist = await db.select().from(schema.artists).where(eq(schema.artists.id, args.artistId)).limit(1);
      if (artist.length === 0) throw new Error("That artist profile doesn't exist anymore.");
      if (!(await artistHasActiveShelf(db, args.artistId))) {
        throw new Error("Reels live on the Reel Shelf — turn on the $5/month shelf from your profile first, then post your reel.");
      }
      const mine = await db.select().from(schema.reels).where(eq(schema.reels.artistId, args.artistId));
      if (mine.length >= REEL_SLOTS) {
        throw new Error(`Your shelf is full — ${REEL_SLOTS} of ${REEL_SLOTS} reels. Remove one to post another.`);
      }
      requireVideoFile(args.video);
      if (!(await checkFfmpeg())) {
        throw new Error("Video uploads aren't available on this server yet — try again later.");
      }
      const dir = await mkdtemp(path.join(tmpdir(), "majik-reel-"));
      const inPath = path.join(dir, "original");
      const outPath = path.join(dir, "reel.mp4");
      let blobKey: string | null = null;
      try {
        await writeFile(inPath, decodeBase64(args.video.dataBase64));
        const duration = await probeVideoDurationSec(inPath);
        if (duration > REEL_DURATION_REJECT_SEC) {
          throw new Error(`That clip runs ${Math.round(duration)} seconds — reels are ${REEL_MAX_DURATION_SEC} seconds max. Trim it and upload again.`);
        }
        await transcodeReelMp4(inPath, outPath);
        const bytes = await readFile(outPath);
        blobKey = `reels/${crypto.randomUUID()}/video`;
        await ctx.blobs.put(blobKey, bytes, { contentType: "video/mp4" });
        let row;
        try {
          [row] = await db
            .insert(schema.reels)
            .values({
              artistId: args.artistId,
              videoBlobKey: blobKey,
              durationSec: Math.max(1, Math.round(duration)),
              sizeBytes: bytes.byteLength,
            })
            .returning();
        } catch (err) {
          await deleteBlobsQuietly(ctx, [blobKey]);
          throw err;
        }
        if (!row) {
          await deleteBlobsQuietly(ctx, [blobKey]);
          throw new Error("uploadReel: insert returned no rows");
        }
        ctx.invalidateQueries();
        return { id: row.id };
      } finally {
        await rm(dir, { recursive: true, force: true }).catch(() => {});
      }
    },
  }),

  deleteReel: defineAction({
    description: "Removes one reel for good — the video file goes, the slot frees up, and any Community Room post sharing the reel is removed with it. Only the reel's owner can delete it.",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args): Promise<{ ok: boolean }> {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.reels).where(eq(schema.reels.id, args.id)).limit(1);
      const reel = rows[0];
      if (reel) requireOwnArtist(ctx, reel.artistId);
      if (reel) {
        // Community posts sharing this reel are removed with it —
        // the room's usual soft-delete tombstone — and their cached
        // translations go too.
        const posts = await db.select().from(schema.communityMessages).where(eq(schema.communityMessages.reelId, reel.id));
        if (posts.length > 0) {
          await db
            .delete(schema.messageTranslations)
            .where(
              and(
                eq(schema.messageTranslations.kind, "community"),
                inArray(schema.messageTranslations.messageId, posts.map((p) => p.id)),
              ),
            );
          await db
            .update(schema.communityMessages)
            .set({ deletedAt: new Date() })
            .where(eq(schema.communityMessages.reelId, reel.id));
        }
        await db.delete(schema.reels).where(eq(schema.reels.id, reel.id));
        await deleteBlobsQuietly(ctx, [reel.videoBlobKey]);
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  postReelToCommunity: defineAction({
    description: "Shares one of the artist's own reels into the Community Room. The post points at the reel itself — no second copy of the video is stored. The Reel Shelf must be active, same as uploading.",
    request: z.object({
      reelId: z.number().int().positive(),
      body: z.string().trim().max(COMMUNITY_MAX_BODY_CHARS).default(""),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const myArtistId = requireOwnArtistId(ctx);
      const rows = await db.select().from(schema.reels).where(eq(schema.reels.id, args.reelId)).limit(1);
      const reel = rows[0];
      if (!reel || reel.artistId !== myArtistId) {
        throw new Error("That's not your reel — you can only share your own reels to the room.");
      }
      if (!(await artistHasActiveShelf(db, myArtistId))) {
        throw new Error("Your Reel Shelf is off — renew it and your reels can go back up in the room.");
      }
      // Same pacing as text posts, so reels can't flood the room either.
      const now = Date.now();
      const recent = await db
        .select()
        .from(schema.communityMessages)
        .where(
          and(
            eq(schema.communityMessages.artistId, myArtistId),
            gte(schema.communityMessages.createdAt, new Date(now - COMMUNITY_RATE_WINDOW_MS)),
          ),
        )
        .orderBy(desc(schema.communityMessages.id));
      const last = recent[0];
      if (last && now - last.createdAt.getTime() < COMMUNITY_MIN_GAP_MS) {
        throw new Error("Easy — give the room a breath between messages.");
      }
      if (recent.length >= COMMUNITY_RATE_LIMIT) {
        throw new Error("That's a lot of messages in a minute — give the room a breath.");
      }
      const [row] = await db
        .insert(schema.communityMessages)
        .values({ artistId: myArtistId, body: args.body, reelId: reel.id })
        .returning();
      if (!row) throw new Error("postReelToCommunity: insert returned no rows");
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  buyReelHighlight: defineAction({
    description: "CLOSED (White, 2026-12-30): front-page Highlights are not sold anymore — highlights run through the artist's own link now. Existing rentals already in the line are untouched.",
    request: z.object({
      reelId: z.number().int().positive(),
    }),
    response: z.object({
      id: z.number(),
      amountCents: z.number(),
      checkoutUrl: z.string().nullable().default(null),
      checkoutClientSecret: z.string().nullable().default(null),
      // Their place in line once this rental lands: 1 = the front
      // page is theirs as soon as it starts (immediately, when the
      // line is empty). With Stripe on this is the place at tap time
      // — the confirmed place is set when the payment lands.
      placeInLine: z.number(),
    }),
    async handler(_ctx, _args) {
      throw new Error("Highlights run through the artist's own link now.");
    },
  }),

  grantFreeHostMonth: defineAction({
    description: "Founder-only: gives one artist one free month of hosting — HOST badge and their own station, no $2.99 charge for that month. After the month ends the normal $2.99/mo Host plan applies. Only the platform owner can see or use this.",
    request: z.object({
      artistId: z.number().int().positive(),
      stationName: z.string().trim().min(1).max(80),
    }),
    response: z.object({ id: z.number(), endsAt: z.string() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const founder = await requireFounder(ctx);
      const artistRows = await db.select().from(schema.artists).where(eq(schema.artists.id, args.artistId)).limit(1);
      const artist = artistRows[0];
      if (!artist) throw new Error("That artist profile doesn't exist anymore.");
      if (artist.isFounder === 1) throw new Error("The founder already hosts free — no grant needed.");
      const subs = await db.select().from(schema.hostSubscriptions).where(eq(schema.hostSubscriptions.artistId, args.artistId));
      if (subs.some((h) => h.status !== "cancelled")) {
        throw new Error("That artist is already on the Host plan — cancel it first, then grant a free month.");
      }
      const grants = await db.select().from(schema.hostFreeMonths).where(eq(schema.hostFreeMonths.artistId, args.artistId));
      const now = new Date();
      if (grants.some((g) => g.status === "active" && g.endsAt > now)) {
        throw new Error("That artist already has a free month running.");
      }
      // A founder gift of hosting is a free month running, too.
      if (await hasLiveFounderGrant(db, args.artistId, "host")) {
        throw new Error("That artist already has a free month running.");
      }
      const endsAt = new Date(now.getTime() + FREE_MONTH_DAYS * 24 * 60 * 60 * 1000);
      const [row] = await db
        .insert(schema.hostFreeMonths)
        .values({
          artistId: args.artistId,
          grantedByUserId: founder.id,
          startsAt: now,
          endsAt,
          status: "active",
        })
        .returning();
      if (!row) throw new Error("grantFreeHostMonth: insert returned no rows");
      await db.update(schema.artists).set({ isHost: 1, acceptOfflineSubmissions: 1, stationName: args.stationName }).where(eq(schema.artists.id, args.artistId));
      await grantHostFreeBoosts(db, args.artistId);
      await ensurePrimaryStationFor(db, args.artistId);
      ctx.invalidateQueries();
      return { id: row.id, endsAt: row.endsAt.toISOString() };
    },
  }),

  revokeFreeHostMonth: defineAction({
    description: "Founder-only: pulls a free host month early — the artist loses the free hosting unless they have a Host plan of their own. Only the platform owner can see or use this.",
    request: z.object({
      grantId: z.number().int().positive(),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args): Promise<{ ok: boolean }> {
      const db = ctx.db<typeof schema>();
      await requireFounder(ctx);
      const rows = await db.select().from(schema.hostFreeMonths).where(eq(schema.hostFreeMonths.id, args.grantId)).limit(1);
      const grant = rows[0];
      if (!grant) throw new Error("That free month doesn't exist anymore.");
      if (grant.status !== "active") throw new Error("That free month already ended.");
      await db.update(schema.hostFreeMonths).set({ status: "revoked" }).where(eq(schema.hostFreeMonths.id, args.grantId));
      // Only take the badge off if no hosting door of their own
      // stays open — a Host plan, a Host Premium, or the founder.
      if (!(await artistKeepsHosting(db, grant.artistId))) {
        await db.update(schema.artists).set({ isHost: 0 }).where(eq(schema.artists.id, grant.artistId));
        await endLiveForArtist(db, grant.artistId);
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  grantGift: defineAction({
    description: "Founder-only: gifts one artist one free month — hosting, Artist Premium, Host Premium, or Custom Requests access. No charge, no Stripe, no subscription row: the gift folds into the same host/premium reads as a paid plan, so the plan simply reads as on for a month. Boost drops land once per premium gift, like a paid activation — a Custom Requests gift is not a premium and drops nothing; it only opens the custom-photo door while it runs. Only the platform owner can give one.",
    request: z.object({
      artistId: z.number().int().positive(),
      kind: z.enum(["host", "artist_premium", "host_premium", "custom"]),
    }),
    response: z.object({ id: z.number(), endsAt: z.string() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const founder = await requireFounder(ctx);
      const artistRows = await db.select().from(schema.artists).where(eq(schema.artists.id, args.artistId)).limit(1);
      const artist = artistRows[0];
      if (!artist) throw new Error("That artist profile doesn't exist anymore.");
      if (artist.isFounder === 1) throw new Error("You're the founder — everything is already yours, free.");
      const grants = await founderGrantsFor(db, args.artistId);
      const now = new Date();
      if (grants.some((g) => g.kind === args.kind && founderGrantIsLive(g, now))) {
        throw new Error("They already have it — that gift is still running.");
      }
      if (args.kind === "host") {
        // Any open hosting door — a paid row, a battle-prize free
        // month, a Host Premium either way — means the gift would
        // double up. Refuse it plainly.
        const freeMonths = await db.select().from(schema.hostFreeMonths).where(eq(schema.hostFreeMonths.artistId, args.artistId));
        if (freeMonths.some((g) => g.status === "active" && g.endsAt > now)) {
          throw new Error("They already have hosting — a free month is already running.");
        }
        if (await artistKeepsHosting(db, args.artistId)) {
          throw new Error("They already have hosting.");
        }
      } else if (args.kind === "custom") {
        // Custom Requests access has no paid door to double up —
        // the live-gift check above is the whole refusal. Nothing
        // else to settle: no badge, no station, no drop.
      } else {
        const subRows = await db.select().from(schema.premiumSubscriptions).where(eq(schema.premiumSubscriptions.artistId, args.artistId));
        if (premiumKindsFromRows(subRows, args.artistId, grants).has(args.kind)) {
          throw new Error(args.kind === "artist_premium" ? "They already have Artist Premium." : "They already have Host Premium.");
        }
      }
      const endsAt = new Date(now);
      endsAt.setMonth(endsAt.getMonth() + 1);
      const [row] = await db
        .insert(schema.founderGrants)
        .values({
          artistId: args.artistId,
          grantedByUserId: founder.id,
          kind: args.kind,
          startsAt: now,
          endsAt,
        })
        .returning();
      if (!row) throw new Error("grantGift: insert returned no rows");
      if (args.kind === "host") {
        // The same turn-on as every hosting door: badge, station,
        // the once-ever 5 free host boosts.
        await db.update(schema.artists).set({ isHost: 1, acceptOfflineSubmissions: 1 }).where(eq(schema.artists.id, args.artistId));
        await grantHostFreeBoosts(db, args.artistId);
        await ensurePrimaryStationFor(db, args.artistId);
      } else if (args.kind === "custom") {
        // No turn-on at all: the blessing reads live straight from
        // the grant row (customAccessLive / the payload flag), and
        // a "custom" gift NEVER drops boosts or spot credits — it
        // is not a premium.
      } else {
        // The premium monthly drop, exactly once for this gift:
        // 5 free boosts + 1 reel spot credit, ledgered under the
        // gift's own key so nothing can double it. Taking the gift
        // back later never claws the drop back.
        await grantPremiumDrop(db, { id: 0, artistId: args.artistId, kind: args.kind }, `gift:${row.id}`);
      }
      // The gratitude note lands in the recipient's bell — exactly
      // one per gift, only ever on a successful grant (every refusal
      // above throws before this point). A revoke never touches it.
      await db.insert(schema.notifications).values({
        artistId: args.artistId,
        kind: "founder_gift",
        body: founderGiftNotificationBody(args.kind, row.endsAt),
      });
      ctx.invalidateQueries();
      return { id: row.id, endsAt: row.endsAt.toISOString() };
    },
  }),

  revokeGift: defineAction({
    description: "Founder-only: takes back one live founder gift (a host month, a premium month, or Custom Requests access) from one artist. The plan turns off unless the artist holds the same door another way; drops already granted stay granted. Taking back Custom Requests access removes only that access — it never touches hosting. Only the platform owner can take one back.",
    request: z.object({
      artistId: z.number().int().positive(),
      kind: z.enum(["host", "artist_premium", "host_premium", "custom"]),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args): Promise<{ ok: boolean }> {
      const db = ctx.db<typeof schema>();
      await requireFounder(ctx);
      const grants = await founderGrantsFor(db, args.artistId);
      const now = new Date();
      const live = grants.find((g) => g.kind === args.kind && founderGrantIsLive(g, now));
      if (!live) throw new Error("There's no live gift of that kind to take back.");
      await db.update(schema.founderGrants).set({ revokedAt: now }).where(eq(schema.founderGrants.id, live.id));
      // Whatever hosting/premium kind was taken back, the badge
      // check runs the same way every hosting take-away runs it:
      // the badge only comes off if no hosting door of their own
      // stays open — a Host plan, a Host Premium (paid or gifted),
      // another gift, a free month. (A Host Premium gift revoked
      // last can strand a badge a host gift stamped on, so this is
      // not host-kind-only.) A "custom" take-back skips it: the
      // blessing never stamped a badge, so its revoke must never
      // touch hosting either.
      const freeMonths = args.kind === "custom" ? [] : await db.select().from(schema.hostFreeMonths).where(eq(schema.hostFreeMonths.artistId, args.artistId));
      const freeLive = freeMonths.some((g) => g.status === "active" && g.endsAt > now);
      if (args.kind !== "custom" && !freeLive && !(await artistKeepsHosting(db, args.artistId))) {
        const artistRows = await db.select().from(schema.artists).where(eq(schema.artists.id, args.artistId)).limit(1);
        if (artistRows[0]?.isHost === 1) {
          await db.update(schema.artists).set({ isHost: 0 }).where(eq(schema.artists.id, args.artistId));
          await endLiveForArtist(db, args.artistId);
        }
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  inviteToHost: defineAction({
    description: "Founder-only: invites one artist to become a host. The artist sees the invite on their own profile and answers it there — becoming a host still runs through the normal Host plan checkout (or a free-month grant); an invite alone never turns on a station. Only the platform owner can send one.",
    request: z.object({
      artistId: z.number().int().positive(),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const founder = await requireFounder(ctx);
      const artistRows = await db.select().from(schema.artists).where(eq(schema.artists.id, args.artistId)).limit(1);
      const artist = artistRows[0];
      if (!artist) throw new Error("That artist profile doesn't exist anymore.");
      if (artist.isFounder === 1) throw new Error("The founder already hosts — no invite needed.");
      if (artist.isHost === 1) throw new Error(`${artist.name} is already a host.`);
      const invites = await db.select().from(schema.hostInvites).where(eq(schema.hostInvites.artistId, args.artistId));
      if (invites.some((i) => i.status === "pending")) {
        throw new Error(`An invite is already waiting for ${artist.name}.`);
      }
      const [row] = await db
        .insert(schema.hostInvites)
        .values({ artistId: args.artistId, invitedByUserId: founder.id, status: "pending" })
        .returning();
      if (!row) throw new Error("inviteToHost: insert returned no rows");
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  dismissHostInvite: defineAction({
    description: "The invited artist says not now to a host invite. Only the artist the invite belongs to can dismiss it; the founder can invite them again later.",
    request: z.object({
      inviteId: z.number().int().positive(),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args): Promise<{ ok: boolean }> {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.hostInvites).where(eq(schema.hostInvites.id, args.inviteId)).limit(1);
      const invite = rows[0];
      if (!invite) throw new Error("That invite doesn't exist anymore.");
      requireOwnArtist(ctx, invite.artistId);
      if (invite.status === "pending") {
        await db.update(schema.hostInvites).set({ status: "dismissed" }).where(eq(schema.hostInvites.id, args.inviteId));
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  setSpotlight: defineAction({
    description: "Founder-only: sets the Artist Spotlight — one artist featured on the front page, picked by the founder. Only profiles with a song uploaded can be picked, and the featured track must be that artist's own. Guests see the spotlight only once startsAt has passed; until then only the founder can see the scheduled pick. Setting a new spotlight replaces the current one; past spotlights stay as history.",
    request: z.object({
      artistId: z.number().int().positive(),
      trackId: z.number().int().positive(),
      startsAt: z.string().trim().min(1).max(64),
    }),
    response: z.object({ id: z.number(), startsAt: z.string() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await requireFounder(ctx);
      const startsAt = new Date(args.startsAt);
      if (Number.isNaN(startsAt.getTime())) throw new Error("Pick a valid start date and time for the spotlight.");
      const artistRows = await db.select().from(schema.artists).where(eq(schema.artists.id, args.artistId)).limit(1);
      const artist = artistRows[0];
      if (!artist) throw new Error("That artist profile doesn't exist anymore.");
      // White's rule: only pick profiles with a song uploaded.
      const ownTracks = await db.select().from(schema.tracks).where(eq(schema.tracks.artistId, args.artistId));
      if (ownTracks.length === 0) {
        throw new Error(`${artist.name} has no songs uploaded yet — only profiles with a song uploaded can be spotlighted.`);
      }
      const track = ownTracks.find((t) => t.id === args.trackId);
      if (track && track.profileOnly === 1) {
        throw new Error("That song is profile-only — pick a public song for the spotlight, or flip it public first.");
      }
      if (!track) {
        const trackRows = await db.select().from(schema.tracks).where(eq(schema.tracks.id, args.trackId)).limit(1);
        if (!trackRows[0]) throw new Error("That track doesn't exist anymore.");
        throw new Error(`That song isn't ${artist.name}'s — pick one of their own uploaded songs to feature.`);
      }
      const now = new Date();
      // One current spotlight at a time: the old pick becomes history.
      await db
        .update(schema.artistSpotlights)
        .set({ clearedAt: now, updatedAt: now })
        .where(isNull(schema.artistSpotlights.clearedAt));
      const [row] = await db
        .insert(schema.artistSpotlights)
        .values({ artistId: args.artistId, trackId: args.trackId, startsAt, createdAt: now, updatedAt: now })
        .returning();
      if (!row) throw new Error("setSpotlight: insert returned no rows");
      ctx.invalidateQueries();
      return { id: row.id, startsAt: row.startsAt.toISOString() };
    },
  }),

  clearSpotlight: defineAction({
    description: "Founder-only: clears the current Artist Spotlight — scheduled or live, it comes off the front page and stays in history. Only the platform owner can see or use this.",
    request: z.object({}),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx): Promise<{ ok: boolean }> {
      const db = ctx.db<typeof schema>();
      await requireFounder(ctx);
      const now = new Date();
      await db
        .update(schema.artistSpotlights)
        .set({ clearedAt: now, updatedAt: now })
        .where(isNull(schema.artistSpotlights.clearedAt));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  getStorageUsage: defineAction({
    description: "Founder-only: storage meter for the Review tab — volume total/free/used, uploaded-file totals, and orphan files no profile, song, photo, or shop listing points at anymore.",
    request: z.object({}),
    response: z.object({
      volumeTotalBytes: z.number().nullable(),
      volumeFreeBytes: z.number().nullable(),
      volumeUsedBytes: z.number().nullable(),
      blobCount: z.number(),
      blobBytes: z.number(),
      orphanCount: z.number(),
      orphanBytes: z.number(),
      byKind: z.array(z.object({ kind: z.string(), count: z.number(), bytes: z.number() })),
    }),
    async handler(ctx) {
      await requireFounder(ctx);
      const usage = ctx.blobs.storageUsage ? await ctx.blobs.storageUsage() : null;
      const blobs = await ctx.blobs.list();
      const referenced = await referencedBlobKeys(ctx);
      const kinds = new Map<string, { kind: string; count: number; bytes: number }>();
      let orphanCount = 0;
      let orphanBytes = 0;
      for (const b of blobs) {
        const kind = b.key.split("/")[0] ?? "other";
        const row = kinds.get(kind) ?? { kind, count: 0, bytes: 0 };
        row.count += 1;
        row.bytes += b.sizeBytes;
        kinds.set(kind, row);
        if (!referenced.has(b.key)) {
          orphanCount += 1;
          orphanBytes += b.sizeBytes;
        }
      }
      return {
        volumeTotalBytes: usage?.totalBytes ?? null,
        volumeFreeBytes: usage?.freeBytes ?? null,
        volumeUsedBytes: usage?.usedBytes ?? null,
        blobCount: blobs.length,
        blobBytes: blobs.reduce((sum, b) => sum + b.sizeBytes, 0),
        orphanCount,
        orphanBytes,
        byKind: [...kinds.values()].sort((a, b) => b.bytes - a.bytes),
      };
    },
  }),

  cleanupOrphanBlobs: defineAction({
    description: "Founder-only: deletes uploaded files nothing points at anymore (replaced pictures, failed uploads) that are at least a day old. Referenced files are never touched.",
    request: z.object({}),
    response: z.object({ deletedCount: z.number(), freedBytes: z.number() }),
    async handler(ctx): Promise<{ deletedCount: number; freedBytes: number }> {
      await requireFounder(ctx);
      const referenced = await referencedBlobKeys(ctx);
      const blobs = await ctx.blobs.list();
      // A day of grace: a file written seconds ago may belong to an
      // upload still finishing — only settled orphans are deleted.
      const cutoff = Date.now() - 24 * 60 * 60 * 1000;
      let deletedCount = 0;
      let freedBytes = 0;
      for (const b of blobs) {
        if (referenced.has(b.key) || b.createdAtMs > cutoff) continue;
        await ctx.blobs.delete(b.key);
        deletedCount += 1;
        freedBytes += b.sizeBytes;
      }
      ctx.invalidateQueries();
      return { deletedCount, freedBytes };
    },
  }),

  sendTip: defineAction({
    description: "CLOSED (White, 2026-12-30): tips no longer run through the platform — they go through the artist's own pay link on their profile. No tip is recorded or charged here anymore.",
    request: z.object({
      artistId: z.number().int().positive(),
      trackId: z.number().int().positive().nullable().default(null),
      // Optional: a guest may tip with no name at all (White,
      // 2026-12-21 — listeners and visitors tip anyone, no account
      // needed). A blank name is recorded as "a listener" below.
      tipperName: z.string().trim().max(60).default(""),
      amountCents: z.number().int().min(50).max(100_000),
      message: z.string().trim().max(300).default(""),
      // Per-browser id (logged-out tippers only) — the tip's spend is
      // bound to it, so only this browser or the tipping account can
      // see it in their totals.
      voterKey: z.string().trim().max(80).optional(),
    }),
    response: z.object({
      id: z.number(),
      amountCents: z.number(),
      platformFeeCents: z.number(),
      artistShareCents: z.number(),
      platformPercent: z.number(),
      checkoutUrl: z.string().nullable().default(null),
      checkoutClientSecret: z.string().nullable().default(null),
    }),
    async handler(_ctx, _args) {
      throw new Error("Tips run through the artist's own link now — you'll find it on their profile.");
    },
  }),

  sendBoost: defineAction({
    description: "Boosts a track on a host's station at that host's own price: the track gets featured up top on that station, the host keeps 90% and the platform takes 10%. A signed-in host with free signup boosts left spends one first — no charge, featured the same, ledger marked free, and a free boost may land on their own station. When payments are enabled the booster pays by card through Stripe checkout, and the boost is recorded when Stripe's signed webhook confirms the payment. PAID boosts are closed (White, 2026-12-30) — they run through the artist's own link now; granted free boosts still spend exactly as before.",
    request: z.object({
      trackId: z.number().int().positive(),
      hostArtistId: z.number().int().positive(),
      // The station the boost was bought on, when bought in a room —
      // the boost lands on that station's show. Without it the
      // primary station takes it, as before stations.
      stationId: z.number().int().positive().nullable().optional(),
      boosterName: z.string().trim().min(1).max(60),
      amountCents: z.number().int().min(HOST_BOOST_MIN_CENTS).max(HOST_BOOST_MAX_CENTS),
      message: z.string().trim().max(300).default(""),
      // Per-browser id (logged-out boosters only) — same owner key as tips.
      voterKey: z.string().trim().max(80).optional(),
    }),
    response: z.object({
      id: z.number(),
      amountCents: z.number(),
      platformFeeCents: z.number(),
      hostShareCents: z.number(),
      tierName: z.string(),
      hostPercent: z.number(),
      checkoutUrl: z.string().nullable().default(null),
      checkoutClientSecret: z.string().nullable().default(null),
      // True when one of the booster's free host boosts paid for this.
      freeBoostUsed: z.boolean().default(false),
      freeBoostsLeft: z.number().default(0),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const trackRows = await db.select().from(schema.tracks).where(eq(schema.tracks.id, args.trackId)).limit(1);
      if (trackRows.length === 0) throw new Error("That track doesn't exist anymore.");
      const hostRows = await db.select().from(schema.artists).where(eq(schema.artists.id, args.hostArtistId)).limit(1);
      if (trackRows[0]!.profileOnly === 1) {
        throw new Error("That song is profile-only — it can't be boosted onto a station until it's public.");
      }
      // Free host boosts are spent first: a signed-in host with balance
      // left boosts free, and a free boost may land on their own
      // station (the paid own-station ban below still stands).
      const boosterArtistRows =
        ctx.user?.artistId != null
          ? await db.select().from(schema.artists).where(eq(schema.artists.id, ctx.user.artistId)).limit(1)
          : [];
      const boosterArtist = boosterArtistRows[0];
      const useFreeBoost =
        boosterArtist != null &&
        (boosterArtist.isHost === 1 || boosterArtist.isFounder === 1) &&
        boosterArtist.freeBoostsBalance > 0;
      if (ctx.user?.artistId === args.hostArtistId && !useFreeBoost) {
        throw new Error("That's your own station — you can't boost on your own station.");
      }
      const host = hostRows[0];
      if (!host) throw new Error("That host doesn't exist anymore.");
      if (host.isHost !== 1 && host.isFounder !== 1) throw new Error("Boosts go to a host's station — pick an artist with a HOST badge.");
      if (args.stationId != null) {
        const stRows = await db.select().from(schema.stations).where(eq(schema.stations.id, args.stationId)).limit(1);
        if (!stRows[0] || stRows[0].hostArtistId !== args.hostArtistId) {
          throw new Error("That station doesn't exist anymore.");
        }
      }

      // Host's own pricing: if the host set custom tiers, the amount must match one of them.
      const customRows = await db
        .select()
        .from(schema.hostBoostTiers)
        .where(eq(schema.hostBoostTiers.hostArtistId, args.hostArtistId))
        .orderBy(asc(schema.hostBoostTiers.sortOrder), asc(schema.hostBoostTiers.amountCents));
      const hasCustom = customRows.length > 0;
      let tierName: string;
      if (hasCustom) {
        const tiers = customRows.map((r) => ({ name: r.name, amountCents: r.amountCents, blurb: r.blurb }));
        const match = tiers.find((t) => t.amountCents === args.amountCents);
        if (!match) {
          const prices = tiers.map((t) => `$${(t.amountCents / 100).toFixed(0)}`).join(", ");
          throw new Error(`That host set their own boost prices — pick one of their tiers: ${prices}.`);
        }
        tierName = match.name;
      } else {
        // Default pricing: still $5–$50
        if (args.amountCents < BOOST_MIN_CENTS || args.amountCents > BOOST_MAX_CENTS) {
          throw new Error("Boosts on this station run $5 to $50 — pick a tier.");
        }
        tierName = tierNameForAmount(args.amountCents);
      }

      const boosterName = await resolveListenerName(ctx, args.boosterName);
      if (!useFreeBoost && boosterName.trim().toLowerCase() === host.name.trim().toLowerCase()) {
        throw new Error("That's your own station — you can't boost on your own station.");
      }
      if (useFreeBoost && boosterArtist) {
        // Spend one free boost, guarded on balance so two taps at once
        // can't spend the same one twice. No charge, no split — the
        // ledger row is marked free at $0, featured the same.
        const spent = await db
          .update(schema.artists)
          .set({ freeBoostsBalance: sql`${schema.artists.freeBoostsBalance} - 1` })
          .where(and(eq(schema.artists.id, boosterArtist.id), gt(schema.artists.freeBoostsBalance, 0)))
          .returning();
        if (spent.length === 0) {
          throw new Error("Your free boosts just ran out — try that boost again.");
        }
        const [freeRow] = await db
          .insert(schema.boosts)
          .values({
            trackId: args.trackId,
            hostArtistId: args.hostArtistId,
            boosterName,
            ownerKey: callerIdentity(ctx, args.voterKey),
            amountCents: 0,
            platformFeeCents: 0,
            hostShareCents: 0,
            tierName,
            message: args.message,
            paymentStatus: "free",
          })
          .returning();
        if (!freeRow) throw new Error("sendBoost: insert returned no rows");
        await enqueueBoostGuaranteedPlay(db, args.hostArtistId, args.trackId, boosterName, args.stationId);
        ctx.invalidateQueries();
        return {
          id: freeRow.id,
          amountCents: 0,
          platformFeeCents: 0,
          hostShareCents: 0,
          tierName: freeRow.tierName,
          hostPercent: 100 - BOOST_PLATFORM_PERCENT,
          checkoutUrl: null, checkoutClientSecret: null,
          freeBoostUsed: true,
          freeBoostsLeft: spent[0]?.freeBoostsBalance ?? 0,
        };
      }
      // Paid boosts are CLOSED (White, 2026-12-30): boosts run
      // through the artist's own link now. This refusal sits at the
      // point of charge, BELOW the free-boost path above — granted
      // free boosts charge nothing and keep working exactly as-is.
      // (The old paid paths — Stripe checkout and the ledger insert —
      // are removed, not just refused: nothing below this line could
      // ever run again. The boost webhook still settles any checkout
      // that was already in flight.)
      throw new Error("Boosts run through the artist's own link now — you'll find it on their profile.");
    },
  }),

  setHostBoostPricing: defineAction({
    description: "Lets a host set their own boost prices for their station — up to 8 custom tiers with names, prices ($1–$200), and descriptions. Replaces any previous custom pricing for that host.",
    request: z.object({
      hostArtistId: z.number().int().positive(),
      tiers: z
        .array(
          z.object({
            name: z.string().trim().min(1).max(40),
            amountCents: z.number().int().min(HOST_BOOST_MIN_CENTS).max(HOST_BOOST_MAX_CENTS),
            blurb: z.string().trim().max(160).default(""),
          }),
        )
        .min(1)
        .max(HOST_BOOST_MAX_TIERS),
    }),
    response: z.object({ ok: z.boolean(), tierCount: z.number() }),
    async handler(ctx, args): Promise<{ ok: boolean; tierCount: number }> {
      const db = ctx.db<typeof schema>();
      requireOwnArtist(ctx, args.hostArtistId);
      const hostRows = await db.select().from(schema.artists).where(eq(schema.artists.id, args.hostArtistId)).limit(1);
      const host = hostRows[0];
      if (!host) throw new Error("That host doesn't exist anymore.");
      if (host.isHost !== 1 && host.isFounder !== 1) throw new Error("Only hosts can set boost prices — become a host first.");
      // Prices must be unique and ascending makes sense for tiers
      const amounts = args.tiers.map((t) => t.amountCents);
      if (new Set(amounts).size !== amounts.length) throw new Error("Each tier needs its own price — no two tiers can cost the same.");
      const names = args.tiers.map((t) => t.name.toLowerCase());
      if (new Set(names).size !== names.length) throw new Error("Each tier needs its own name.");
      const sorted = [...args.tiers].sort((a, b) => a.amountCents - b.amountCents);
      await db.delete(schema.hostBoostTiers).where(eq(schema.hostBoostTiers.hostArtistId, args.hostArtistId));
      for (let i = 0; i < sorted.length; i++) {
        const tier = sorted[i]!;
        await db.insert(schema.hostBoostTiers).values({
          hostArtistId: args.hostArtistId,
          name: tier.name,
          amountCents: tier.amountCents,
          blurb: tier.blurb,
          sortOrder: i,
        });
      }
      ctx.invalidateQueries();
      return { ok: true, tierCount: sorted.length };
    },
  }),

  resetHostBoostPricing: defineAction({
    description: "Removes a host's custom boost prices and puts their station back on the platform default $5–$50 tiers.",
    request: z.object({ hostArtistId: z.number().int().positive() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args): Promise<{ ok: boolean }> {
      const db = ctx.db<typeof schema>();
      requireOwnArtist(ctx, args.hostArtistId);
      const hostRows = await db.select().from(schema.artists).where(eq(schema.artists.id, args.hostArtistId)).limit(1);
      if (hostRows.length === 0) throw new Error("That host doesn't exist anymore.");
      await db.delete(schema.hostBoostTiers).where(eq(schema.hostBoostTiers.hostArtistId, args.hostArtistId));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  setSubmissionPrice: defineAction({
    description: "Lets a host set what artists pay to submit a song to their station, in cents ($0–$200); 0 keeps submissions free (White, 2026-12-31). The money never runs through the site — the submitter pays through the host's own pay link and confirms in the submit panel.",
    request: z.object({
      hostArtistId: z.number().int().positive(),
      priceCents: z.number().int().min(0).max(20000),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args): Promise<{ ok: boolean }> {
      const db = ctx.db<typeof schema>();
      requireOwnArtist(ctx, args.hostArtistId);
      const hostRows = await db.select().from(schema.artists).where(eq(schema.artists.id, args.hostArtistId)).limit(1);
      const host = hostRows[0];
      if (!host) throw new Error("That host doesn't exist anymore.");
      if (host.isHost !== 1 && host.isFounder !== 1) throw new Error("Only hosts can set a submission price — become a host first.");
      await db
        .update(schema.artists)
        .set({ submissionPriceCents: args.priceCents })
        .where(eq(schema.artists.id, args.hostArtistId));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  openMyHouse: defineAction({
    description: "Opens the host's own My House after they pay the one-time $3 door fee through the founder's pay link and confirm in the tab (White, 2027-01-01). Door model: the site never touches the money and never verifies the payment — the host's confirm is the record, same as paid submissions.",
    request: z.object({
      hostArtistId: z.number().int().positive(),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args): Promise<{ ok: boolean }> {
      const db = ctx.db<typeof schema>();
      requireOwnArtist(ctx, args.hostArtistId);
      const hostRows = await db.select().from(schema.artists).where(eq(schema.artists.id, args.hostArtistId)).limit(1);
      const host = hostRows[0];
      if (!host) throw new Error("That host doesn't exist anymore.");
      if (host.isHost !== 1 && host.isFounder !== 1) throw new Error("Only hosts can open a house — become a host first.");
      if (host.houseOpen === 1) return { ok: true };
      await db
        .update(schema.artists)
        .set({ houseOpen: 1 })
        .where(eq(schema.artists.id, args.hostArtistId));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  setHousePrice: defineAction({
    description: "Lets a host set their My House membership price in cents ($0–$200); 0 keeps joining free (White, 2027-01-01). The money never runs through the site — members pay through the host's own pay link and confirm in the house tab, and the host keeps 100%.",
    request: z.object({
      hostArtistId: z.number().int().positive(),
      priceCents: z.number().int().min(0).max(HOUSE_MAX_PRICE_CENTS),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args): Promise<{ ok: boolean }> {
      const db = ctx.db<typeof schema>();
      requireOwnArtist(ctx, args.hostArtistId);
      const hostRows = await db.select().from(schema.artists).where(eq(schema.artists.id, args.hostArtistId)).limit(1);
      const host = hostRows[0];
      if (!host) throw new Error("That host doesn't exist anymore.");
      if (host.isHost !== 1 && host.isFounder !== 1) throw new Error("Only hosts can set a house price — become a host first.");
      if (host.houseOpen !== 1) throw new Error("Open your house first — the price lives behind the door.");
      await db
        .update(schema.artists)
        .set({ housePriceCents: args.priceCents })
        .where(eq(schema.artists.id, args.hostArtistId));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  updateHouse: defineAction({
    description: "Lets a host dress their My House: the pitch (what members get), the welcome line over the door, and the house accent color (White, 2027-01-01). Owner-only, and the house must be open first.",
    request: z.object({
      hostArtistId: z.number().int().positive(),
      pitch: z.string().trim().max(600),
      welcome: z.string().trim().max(160),
      accent: z.string().trim().max(20).nullable(),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args): Promise<{ ok: boolean }> {
      const db = ctx.db<typeof schema>();
      requireOwnArtist(ctx, args.hostArtistId);
      const hostRows = await db.select().from(schema.artists).where(eq(schema.artists.id, args.hostArtistId)).limit(1);
      const host = hostRows[0];
      if (!host) throw new Error("That host doesn't exist anymore.");
      if (host.isHost !== 1 && host.isFounder !== 1) throw new Error("Only hosts have a house to dress — become a host first.");
      if (host.houseOpen !== 1) throw new Error("Open your house first — then dress it.");
      const accent = args.accent && /^#[0-9a-fA-F]{6}$/.test(args.accent) ? args.accent : null;
      await db
        .update(schema.artists)
        .set({ housePitch: args.pitch, houseWelcome: args.welcome, houseAccent: accent })
        .where(eq(schema.artists.id, args.hostArtistId));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  joinHouse: defineAction({
    description: "Joins a host's My House (White, 2027-01-01). Signed-in artists join under their artist profile; listeners join under their name, same as submissions. When the house charges, the client gates the join behind the host's own pay door and the payer's confirm — the site never touches the money and the host keeps 100%. Joining twice is a no-op.",
    request: z.object({
      houseArtistId: z.number().int().positive(),
      memberName: z.string().trim().max(60).default(""),
    }),
    response: z.object({ ok: z.boolean(), alreadyMember: z.boolean() }),
    async handler(ctx, args): Promise<{ ok: boolean; alreadyMember: boolean }> {
      const db = ctx.db<typeof schema>();
      const access = await houseAccess(db, ctx, args.houseArtistId, args.memberName);
      const host = access.host;
      if (host.isHost !== 1 && host.isFounder !== 1) throw new Error("That house doesn't exist anymore.");
      if (host.houseOpen !== 1) throw new Error("That house isn't open yet.");
      if (access.isHost) throw new Error("This is your own house — you're already home.");
      if (access.isMember) return { ok: true, alreadyMember: true };
      // Who is joining: a signed-in artist joins as themselves
      // (their artist name rides the row, like everywhere else);
      // a signed-in listener joins under their profile name,
      // carried by the session; a guest listener joins under the
      // name they typed, run through the same reserved-name guard
      // as comments and submissions.
      let memberArtistId: number | null = null;
      let memberName = "";
      if (ctx.user?.artistId != null) {
        memberArtistId = ctx.user.artistId;
        const rows = await db.select().from(schema.artists).where(eq(schema.artists.id, memberArtistId)).limit(1);
        memberName = rows[0]?.name ?? ctx.user.displayName;
      } else {
        const listener = await sessionListenerProfile(db, ctx);
        if (listener) {
          memberName = listener.name;
        } else {
          memberName = await resolveListenerName(ctx, args.memberName);
          if (memberName === "") throw new Error("Tell us your name first — your membership lives under it.");
        }
      }
      // One membership per person per house on either identity leg.
      const existing = await db.select().from(schema.houseMembers).where(eq(schema.houseMembers.houseArtistId, args.houseArtistId));
      const dupe = existing.some(
        (m) =>
          (memberArtistId != null && m.memberArtistId === memberArtistId) ||
          m.memberName.trim().toLowerCase() === memberName.trim().toLowerCase(),
      );
      if (dupe) return { ok: true, alreadyMember: true };
      await db.insert(schema.houseMembers).values({
        houseArtistId: args.houseArtistId,
        memberArtistId,
        memberName,
      });
      ctx.invalidateQueries();
      return { ok: true, alreadyMember: false };
    },
  }),

  getHouse: defineAction({
    description: "Returns one host's My House detail (White, 2027-01-01). Everyone sees the public half — pitch, welcome, price, member count, the doors, and how the house blog is dressed (its title and accent). The member list, the chatroom (latest 50 messages) and the House Blog posts come back only for the host, a member, or the founder; the House Watchdog reports ride along for the founder alone.",
    request: z.object({
      houseArtistId: z.number().int().positive(),
      memberName: z.string().trim().max(60).default(""),
    }),
    response: houseOut,
    async handler(ctx, args): Promise<z.infer<typeof houseOut>> {
      const db = ctx.db<typeof schema>();
      const access = await houseAccess(db, ctx, args.houseArtistId, args.memberName);
      const host = access.host;
      const memberRows = await db
        .select()
        .from(schema.houseMembers)
        .where(eq(schema.houseMembers.houseArtistId, args.houseArtistId))
        .orderBy(asc(schema.houseMembers.id));
      const canChat = access.isHost || access.isFounder || access.isMember;
      let messages: z.infer<typeof houseMessageOut>[] = [];
      if (canChat && host.houseOpen === 1) {
        const rows = await db
          .select()
          .from(schema.houseMessages)
          .where(eq(schema.houseMessages.houseArtistId, args.houseArtistId))
          .orderBy(desc(schema.houseMessages.id))
          .limit(HOUSE_MESSAGE_LIMIT);
        messages = rows.reverse().map((m) => ({
          id: m.id,
          authorArtistId: m.authorArtistId ?? null,
          authorName: m.authorName,
          body: m.body,
          createdAt: m.createdAt.toISOString(),
        }));
      }
      // House Blog: the latest posts ride along for the same
      // viewers who can step inside (host, member, founder) —
      // never for anyone else. Each post carries its latest
      // comments, its love/dislike counts and this viewer's own
      // reaction, so the blog renders in one read.
      let posts: z.infer<typeof housePostOut>[] = [];
      if (canChat && host.houseOpen === 1) {
        const postRows = await db
          .select()
          .from(schema.housePosts)
          .where(eq(schema.housePosts.houseArtistId, args.houseArtistId))
          .orderBy(desc(schema.housePosts.id))
          .limit(HOUSE_POST_LIMIT);
        if (postRows.length > 0) {
          const postIds = postRows.map((p) => p.id);
          const commentRows = await db
            .select()
            .from(schema.housePostComments)
            .where(inArray(schema.housePostComments.postId, postIds))
            .orderBy(desc(schema.housePostComments.id));
          const reactionRows = await db
            .select()
            .from(schema.housePostReactions)
            .where(inArray(schema.housePostReactions.postId, postIds));
          // The viewer's own reaction identity: a signed-in
          // viewer matches on their artist id (and their artist
          // name); a listener member matches on the name they
          // joined under — the same two legs the reactions are
          // written with in reactHousePost.
          const viewerArtistId = ctx.user?.artistId ?? null;
          let viewerName = access.memberRow?.memberName ?? "";
          if (viewerArtistId != null) {
            const viewerRows = await db.select().from(schema.artists).where(eq(schema.artists.id, viewerArtistId)).limit(1);
            viewerName = viewerRows[0]?.name ?? ctx.user?.displayName ?? viewerName;
          }
          const isMine = (r: typeof schema.housePostReactions.$inferSelect) =>
            (viewerArtistId != null && r.reactorArtistId === viewerArtistId) ||
            (viewerName.trim() !== "" && r.reactorName.trim().toLowerCase() === viewerName.trim().toLowerCase());
          posts = postRows.map((p) => {
            const postComments = commentRows
              .filter((c) => c.postId === p.id)
              .slice(0, HOUSE_POST_COMMENT_LIMIT)
              .reverse()
              .map((c) => ({
                id: c.id,
                authorArtistId: c.authorArtistId ?? null,
                authorName: c.authorName,
                body: c.body,
                createdAt: c.createdAt.toISOString(),
              }));
            const postReactions = reactionRows.filter((r) => r.postId === p.id);
            const mine = postReactions.find(isMine);
            return {
              id: p.id,
              body: p.body,
              createdAt: p.createdAt.toISOString(),
              comments: postComments,
              loveCount: postReactions.filter((r) => r.kind === "love").length,
              dislikeCount: postReactions.filter((r) => r.kind === "dislike").length,
              myReaction: mine ? (mine.kind as "love" | "dislike") : null,
            };
          });
        }
      }
      let reports: z.infer<typeof houseReportOut>[] = [];
      if (access.isFounder) {
        // The House Watchdog covers EVERY house, not just the one
        // on screen — the founder reads all flags in one list in
        // his own My House tab, each row naming its house.
        const reportRows = await db
          .select()
          .from(schema.houseReports)
          .orderBy(desc(schema.houseReports.id))
          .limit(50);
        const messageIds = [...new Set(reportRows.map((r) => r.messageId))];
        const messageRows = messageIds.length
          ? await db.select().from(schema.houseMessages).where(inArray(schema.houseMessages.id, messageIds))
          : [];
        const messageById = new Map(messageRows.map((m) => [m.id, m]));
        const houseIds = [...new Set(reportRows.map((r) => r.houseArtistId))];
        const houseRows = houseIds.length
          ? await db.select().from(schema.artists).where(inArray(schema.artists.id, houseIds))
          : [];
        const houseNameById = new Map(houseRows.map((a) => [a.id, a.name]));
        reports = reportRows.map((r) => ({
          id: r.id,
          houseArtistId: r.houseArtistId,
          houseName: houseNameById.get(r.houseArtistId) ?? host.name,
          messageId: r.messageId,
          messageBody: messageById.get(r.messageId)?.body ?? "",
          messageAuthorName: messageById.get(r.messageId)?.authorName ?? "",
          reporterName: r.reporterName,
          createdAt: r.createdAt.toISOString(),
        }));
      }
      // The founder's pay link rides along only for the house's own
      // host — their unlock door runs through it.
      let founderPayUrl: string | null = null;
      if (access.isHost) {
        const founderRows = await db.select().from(schema.artists).where(eq(schema.artists.isFounder, 1)).limit(1);
        founderPayUrl = founderRows[0]?.payUrl ?? null;
      }
      return {
        houseArtistId: host.id,
        houseName: host.name,
        open: host.houseOpen === 1,
        doorFeeCents: HOUSE_DOOR_FEE_CENTS,
        priceCents: host.housePriceCents ?? 0,
        pitch: host.housePitch ?? "",
        welcome: host.houseWelcome ?? "",
        accent: host.houseAccent ?? null,
        blogAccent: host.blogAccent ?? null,
        blogTitle: host.blogTitle ?? "",
        posts,
        hostPayUrl: host.payUrl ?? null,
        founderPayUrl,
        memberCount: memberRows.length,
        isMember: access.isMember,
        canChat,
        members: canChat
          ? memberRows.map((m) => ({
              id: m.id,
              memberArtistId: m.memberArtistId ?? null,
              memberName: m.memberName,
              createdAt: m.createdAt.toISOString(),
            }))
          : [],
        messages,
        reports,
      };
    },
  }),

  postHouseMessage: defineAction({
    description: "Posts one message in a house's own chatroom (White, 2027-01-01). Only the host, the house's members and the founder can post — everyone else is refused server-side. Same pacing as the Community Room.",
    request: z.object({
      houseArtistId: z.number().int().positive(),
      body: z.string().trim().min(1).max(COMMUNITY_MAX_BODY_CHARS),
      memberName: z.string().trim().max(60).default(""),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args): Promise<{ id: number }> {
      const db = ctx.db<typeof schema>();
      const access = await houseAccess(db, ctx, args.houseArtistId, args.memberName);
      if (access.host.houseOpen !== 1) throw new Error("That house isn't open yet.");
      const canChat = access.isHost || access.isFounder || access.isMember;
      if (!canChat) throw new Error("That chatroom is for the house's members — join the house to step inside.");
      // The name on the message: the host and signed-in members post
      // under their artist name; a listener member posts under the
      // name they joined with.
      let authorArtistId: number | null = null;
      let authorName = "";
      if (ctx.user?.artistId != null) {
        authorArtistId = ctx.user.artistId;
        const rows = await db.select().from(schema.artists).where(eq(schema.artists.id, authorArtistId)).limit(1);
        authorName = rows[0]?.name ?? ctx.user.displayName;
      } else {
        authorName = access.memberRow?.memberName ?? "";
        if (authorName === "") throw new Error("Tell us your name first — house chat carries a name.");
      }
      // Same pacing as the Community Room, per author per house.
      const now = Date.now();
      const recent = await db
        .select()
        .from(schema.houseMessages)
        .where(
          and(
            eq(schema.houseMessages.houseArtistId, args.houseArtistId),
            eq(schema.houseMessages.authorName, authorName),
            gte(schema.houseMessages.createdAt, new Date(now - COMMUNITY_RATE_WINDOW_MS)),
          ),
        )
        .orderBy(desc(schema.houseMessages.id));
      const last = recent[0];
      if (last && now - last.createdAt.getTime() < COMMUNITY_MIN_GAP_MS) {
        throw new Error("Easy — give the room a breath between messages.");
      }
      if (recent.length >= COMMUNITY_RATE_LIMIT) {
        throw new Error("That's a lot of messages in a minute — give the room a breath.");
      }
      const [row] = await db
        .insert(schema.houseMessages)
        .values({ houseArtistId: args.houseArtistId, authorArtistId, authorName, body: args.body })
        .returning();
      if (!row) throw new Error("postHouseMessage: insert returned no rows");
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  reportHouseMessage: defineAction({
    description: "Flags one house-chat message for disrespect into the House Watchdog (White, 2027-01-01). Only chat participants (host, members, founder) can flag. A flag never hides or punishes anything on its own — the founder reads the flags in his own My House tab and decides.",
    request: z.object({
      houseArtistId: z.number().int().positive(),
      messageId: z.number().int().positive(),
      memberName: z.string().trim().max(60).default(""),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args): Promise<{ id: number }> {
      const db = ctx.db<typeof schema>();
      const access = await houseAccess(db, ctx, args.houseArtistId, args.memberName);
      const canChat = access.isHost || access.isFounder || access.isMember;
      if (!canChat) throw new Error("Only the house's own people can flag a message in its chatroom.");
      const messageRows = await db.select().from(schema.houseMessages).where(eq(schema.houseMessages.id, args.messageId)).limit(1);
      const message = messageRows[0];
      if (!message || message.houseArtistId !== args.houseArtistId) throw new Error("That message doesn't exist anymore.");
      let reporterName = "";
      if (ctx.user?.artistId != null) {
        const rows = await db.select().from(schema.artists).where(eq(schema.artists.id, ctx.user.artistId)).limit(1);
        reporterName = rows[0]?.name ?? ctx.user.displayName;
      } else {
        reporterName = access.memberRow?.memberName ?? "";
      }
      const [row] = await db
        .insert(schema.houseReports)
        .values({ houseArtistId: args.houseArtistId, messageId: args.messageId, reporterName })
        .returning();
      if (!row) throw new Error("reportHouseMessage: insert returned no rows");
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  createHousePost: defineAction({
    description: "Posts one entry on the host's own House Blog (White, 2027-01-01). Host-only — the blog is the host's wall — and the house must be open first.",
    request: z.object({
      hostArtistId: z.number().int().positive(),
      body: z.string().trim().min(1).max(HOUSE_POST_BODY_MAX_CHARS),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args): Promise<{ id: number }> {
      const db = ctx.db<typeof schema>();
      requireOwnArtist(ctx, args.hostArtistId);
      const hostRows = await db.select().from(schema.artists).where(eq(schema.artists.id, args.hostArtistId)).limit(1);
      const host = hostRows[0];
      if (!host) throw new Error("That host doesn't exist anymore.");
      if (host.isHost !== 1 && host.isFounder !== 1) throw new Error("Only hosts have a house blog — become a host first.");
      if (host.houseOpen !== 1) throw new Error("Open your house first — the blog lives inside it.");
      const [row] = await db
        .insert(schema.housePosts)
        .values({ houseArtistId: args.hostArtistId, body: args.body })
        .returning();
      if (!row) throw new Error("createHousePost: insert returned no rows");
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  deleteHousePost: defineAction({
    description: "Takes one House Blog post down, with its comments and reactions (White, 2027-01-01). Only the house's own host or the founder can take a post down.",
    request: z.object({
      postId: z.number().int().positive(),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args): Promise<{ ok: boolean }> {
      const db = ctx.db<typeof schema>();
      const postRows = await db.select().from(schema.housePosts).where(eq(schema.housePosts.id, args.postId)).limit(1);
      const post = postRows[0];
      if (!post) throw new Error("That post doesn't exist anymore.");
      const viewerArtistId = ctx.user?.artistId ?? null;
      if (viewerArtistId == null) throw new Error("Sign in first — blog posts come down by their host or the founder.");
      let allowed = viewerArtistId === post.houseArtistId;
      if (!allowed) {
        const viewerRows = await db.select().from(schema.artists).where(eq(schema.artists.id, viewerArtistId)).limit(1);
        allowed = viewerRows[0]?.isFounder === 1;
      }
      if (!allowed) throw new Error("Only the house's host or the founder can take a blog post down.");
      await db.delete(schema.housePostComments).where(eq(schema.housePostComments.postId, args.postId));
      await db.delete(schema.housePostReactions).where(eq(schema.housePostReactions.postId, args.postId));
      await db.delete(schema.housePosts).where(eq(schema.housePosts.id, args.postId));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  commentHousePost: defineAction({
    description: "Comments on one House Blog post (White, 2027-01-01). Only the house's own people can comment — the host, the house's members and the founder, the same rule as the house chatroom; everyone else is refused server-side.",
    request: z.object({
      houseArtistId: z.number().int().positive(),
      postId: z.number().int().positive(),
      body: z.string().trim().min(1).max(COMMUNITY_MAX_BODY_CHARS),
      memberName: z.string().trim().max(60).default(""),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args): Promise<{ id: number }> {
      const db = ctx.db<typeof schema>();
      const access = await houseAccess(db, ctx, args.houseArtistId, args.memberName);
      if (access.host.houseOpen !== 1) throw new Error("That house isn't open yet.");
      const canEnter = access.isHost || access.isFounder || access.isMember;
      if (!canEnter) throw new Error("The house blog is for the house's members — join the house to step inside.");
      const postRows = await db.select().from(schema.housePosts).where(eq(schema.housePosts.id, args.postId)).limit(1);
      const post = postRows[0];
      if (!post || post.houseArtistId !== args.houseArtistId) throw new Error("That post doesn't exist anymore.");
      // The name on the comment: signed-in members comment under
      // their artist name; a listener member comments under the
      // name they joined with — same as the house chatroom.
      let authorArtistId: number | null = null;
      let authorName = "";
      if (ctx.user?.artistId != null) {
        authorArtistId = ctx.user.artistId;
        const rows = await db.select().from(schema.artists).where(eq(schema.artists.id, authorArtistId)).limit(1);
        authorName = rows[0]?.name ?? ctx.user.displayName;
      } else {
        authorName = access.memberRow?.memberName ?? "";
        if (authorName === "") throw new Error("Tell us your name first — house comments carry a name.");
      }
      const [row] = await db
        .insert(schema.housePostComments)
        .values({ postId: args.postId, authorArtistId, authorName, body: args.body })
        .returning();
      if (!row) throw new Error("commentHousePost: insert returned no rows");
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  reactHousePost: defineAction({
    description: "Loves or dislikes one House Blog post (White, 2027-01-01). House members only (host, members, founder — the houseAccess rule). One reaction per person per post: tapping the same kind again takes it back, tapping the other kind switches it — the reactToTrack rule.",
    request: z.object({
      houseArtistId: z.number().int().positive(),
      postId: z.number().int().positive(),
      kind: z.enum(["love", "dislike"]),
      memberName: z.string().trim().max(60).default(""),
    }),
    response: z.object({ ok: z.boolean(), kind: z.string(), active: z.boolean() }),
    async handler(ctx, args): Promise<{ ok: boolean; kind: string; active: boolean }> {
      const db = ctx.db<typeof schema>();
      const access = await houseAccess(db, ctx, args.houseArtistId, args.memberName);
      if (access.host.houseOpen !== 1) throw new Error("That house isn't open yet.");
      const canEnter = access.isHost || access.isFounder || access.isMember;
      if (!canEnter) throw new Error("The house blog is for the house's members — join the house to step inside.");
      const postRows = await db.select().from(schema.housePosts).where(eq(schema.housePosts.id, args.postId)).limit(1);
      const post = postRows[0];
      if (!post || post.houseArtistId !== args.houseArtistId) throw new Error("That post doesn't exist anymore.");
      // Who is reacting: a signed-in member reacts as themselves
      // (artist id + artist name on the row); a listener member
      // reacts under the name they joined with.
      let reactorArtistId: number | null = null;
      let reactorName = "";
      if (ctx.user?.artistId != null) {
        reactorArtistId = ctx.user.artistId;
        const rows = await db.select().from(schema.artists).where(eq(schema.artists.id, reactorArtistId)).limit(1);
        reactorName = rows[0]?.name ?? ctx.user.displayName;
      } else {
        reactorName = access.memberRow?.memberName ?? "";
        if (reactorName === "") throw new Error("Tell us your name first — house reactions carry a name.");
      }
      const existing = await db
        .select()
        .from(schema.housePostReactions)
        .where(eq(schema.housePostReactions.postId, args.postId));
      const mine = existing.filter(
        (r) =>
          (reactorArtistId != null && r.reactorArtistId === reactorArtistId) ||
          (reactorName !== "" && r.reactorName.trim().toLowerCase() === reactorName.trim().toLowerCase()),
      );
      const sameKind = mine.some((r) => r.kind === args.kind);
      for (const r of mine) {
        await db.delete(schema.housePostReactions).where(eq(schema.housePostReactions.id, r.id));
      }
      if (!sameKind) {
        await db.insert(schema.housePostReactions).values({
          postId: args.postId,
          reactorArtistId,
          reactorName,
          kind: args.kind,
        });
      }
      ctx.invalidateQueries();
      return { ok: true, kind: args.kind, active: !sameKind };
    },
  }),

  updateBlogStyle: defineAction({
    description: "Lets a host dress their House Blog separately from the house: the heading over the blog and the blog's accent color (White, 2027-01-01). Owner-only, and the house must be open first.",
    request: z.object({
      hostArtistId: z.number().int().positive(),
      title: z.string().trim().max(80),
      accent: z.string().trim().max(20).nullable(),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args): Promise<{ ok: boolean }> {
      const db = ctx.db<typeof schema>();
      requireOwnArtist(ctx, args.hostArtistId);
      const hostRows = await db.select().from(schema.artists).where(eq(schema.artists.id, args.hostArtistId)).limit(1);
      const host = hostRows[0];
      if (!host) throw new Error("That host doesn't exist anymore.");
      if (host.isHost !== 1 && host.isFounder !== 1) throw new Error("Only hosts have a house blog to dress — become a host first.");
      if (host.houseOpen !== 1) throw new Error("Open your house first — the blog lives inside it.");
      const accent = args.accent && /^#[0-9a-fA-F]{6}$/.test(args.accent) ? args.accent : null;
      await db
        .update(schema.artists)
        .set({ blogTitle: args.title, blogAccent: accent })
        .where(eq(schema.artists.id, args.hostArtistId));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  reportTrack: defineAction({
    description: "Files a report on a track (copyright, spam, or other) into the owner's review queue.",
    request: z.object({
      trackId: z.number().int().positive(),
      reporterName: z.string().trim().min(1).max(60),
      reason: z.enum(["copyright", "spam", "other"]),
      details: z.string().trim().max(400).default(""),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const track = await db.select().from(schema.tracks).where(eq(schema.tracks.id, args.trackId)).limit(1);
      if (track.length === 0) throw new Error("That track doesn't exist anymore.");
      const reporterName = await resolveListenerName(ctx, args.reporterName);
      const [row] = await db
        .insert(schema.reports)
        .values({
          trackId: args.trackId,
          reporterName,
          reason: args.reason,
          details: args.details,
        })
        .returning();
      if (!row) throw new Error("reportTrack: insert returned no rows");
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  resolveReport: defineAction({
    description: "Resolves a report in the review queue: 'removed' deletes the reported track, 'dismissed' closes the report and leaves the track up.",
    request: z.object({
      reportId: z.number().int().positive(),
      decision: z.enum(["removed", "dismissed"]),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args): Promise<{ ok: boolean }> {
      const db = ctx.db<typeof schema>();
      await requireFounder(ctx);
      const rows = await db.select().from(schema.reports).where(eq(schema.reports.id, args.reportId)).limit(1);
      const report = rows[0];
      if (!report) throw new Error("That report doesn't exist anymore.");
      if (args.decision === "removed") {
        const trackRows = await db.select().from(schema.tracks).where(eq(schema.tracks.id, report.trackId)).limit(1);
        const track = trackRows[0];
        if (track) await deleteTrackCascade(ctx, track);
        // Close every other pending report on the same track — the track is gone.
        const siblings = await db.select().from(schema.reports).where(eq(schema.reports.trackId, report.trackId));
        for (const s of siblings) {
          if (s.status === "pending") {
            await db.update(schema.reports).set({ status: "removed" }).where(eq(schema.reports.id, s.id));
          }
        }
      }
      await db.update(schema.reports).set({ status: args.decision }).where(eq(schema.reports.id, args.reportId));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  addComment: defineAction({
    description: "Posts a comment on a track — signed-up members only (White, 2026-12-18: guests listen, vote in battles and rate FIRE/COLD free; commenting needs an account). Comments show under the track and in the Community feed.",
    request: z.object({
      trackId: z.number().int().positive(),
      authorName: z.string().trim().min(1).max(60),
      body: z.string().trim().min(1).max(500),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      // Guests read comments but never write them — a comment always
      // carries a real account's name.
      if (!ctx.user) throw new Error("Log in first — comments are for signed-up members. Listening, voting and rating stay free.");
      const db = ctx.db<typeof schema>();
      const track = await db.select().from(schema.tracks).where(eq(schema.tracks.id, args.trackId)).limit(1);
      if (track.length === 0) throw new Error("That track doesn't exist anymore.");
      const authorName = await resolveListenerName(ctx, args.authorName);
      const [row] = await db
        .insert(schema.comments)
        .values({ trackId: args.trackId, authorName, body: args.body })
        .returning();
      if (!row) throw new Error("addComment: insert returned no rows");
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  deleteComment: defineAction({
    description: "Removes one comment from a track. The person who wrote it can delete it, and so can the track's owner or the platform owner.",
    request: z.object({
      id: z.number().int().positive(),
      // The display name of the person deleting — must match the
      // comment's author, unless the caller is signed in as the track's
      // owner or the founder.
      authorName: z.string().trim().max(60).default(""),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args): Promise<{ ok: boolean }> {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.comments).where(eq(schema.comments.id, args.id)).limit(1);
      const comment = rows[0];
      if (comment) {
        // The supplied name is resolved first, so a reserved name (an
        // artist's, or an account's) only deletes when the caller owns it.
        const authorName = await resolveListenerName(ctx, args.authorName);
        let allowed =
          authorName !== "" && comment.authorName.trim().toLowerCase() === authorName.trim().toLowerCase();
        if (!allowed && ctx.user?.artistId != null) {
          const trackRows = await db.select().from(schema.tracks).where(eq(schema.tracks.id, comment.trackId)).limit(1);
          const track = trackRows[0];
          if (track && track.artistId === ctx.user.artistId) allowed = true;
          if (!allowed) {
            const artistRows = await db.select().from(schema.artists).where(eq(schema.artists.id, ctx.user.artistId)).limit(1);
            if (artistRows[0]?.isFounder === 1) allowed = true;
          }
        }
        if (!allowed) {
          throw new Error("That's not your comment to delete — only the person who wrote it, the track's owner, or the platform owner can remove it.");
        }
        await db.delete(schema.comments).where(eq(schema.comments.id, args.id));
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  reactToTrack: defineAction({
    description: "Reacts to a track — fire, love, hype, or respect. One reaction per listener per track: tapping the same one again takes it back, tapping a different one switches it.",
    request: z.object({
      trackId: z.number().int().positive(),
      reactionType: z.enum(["fire", "love", "hype", "respect"]),
      reactorName: z.string().trim().max(60).default(""),
      voterKey: z.string().trim().max(80).optional(),
    }),
    response: z.object({ ok: z.boolean(), reactionType: z.string(), active: z.boolean() }),
    async handler(ctx, args): Promise<{ ok: boolean; reactionType: string; active: boolean }> {
      const db = ctx.db<typeof schema>();
      const track = await db.select().from(schema.tracks).where(eq(schema.tracks.id, args.trackId)).limit(1);
      if (track.length === 0) throw new Error("That track doesn't exist anymore.");
      const reactorName = await resolveListenerName(ctx, args.reactorName);
      const identity =
        callerIdentity(ctx, args.voterKey) ??
        (reactorName ? `name:${reactorName.trim().toLowerCase()}` : null);
      if (!identity) throw new Error("Put your name on it first — that's how the room knows you.");
      const existing = await db
        .select()
        .from(schema.trackReactions)
        .where(eq(schema.trackReactions.trackId, args.trackId));
      const mine = existing.filter(
        (r) =>
          r.ownerKey === identity ||
          (reactorName !== "" &&
            r.reactorName.trim().toLowerCase() === reactorName.trim().toLowerCase()),
      );
      const sameType = mine.some((r) => r.reactionType === args.reactionType);
      for (const r of mine) {
        await db.delete(schema.trackReactions).where(eq(schema.trackReactions.id, r.id));
      }
      if (!sameType) {
        await db.insert(schema.trackReactions).values({
          trackId: args.trackId,
          reactionType: args.reactionType,
          reactorName,
          ownerKey: identity,
        });
      }
      ctx.invalidateQueries();
      return { ok: true, reactionType: args.reactionType, active: !sameType };
    },
  }),

  rateTrack: defineAction({
    description: "Rates a song FIRE or COLD for this week (Monday to Sunday, Central time) — while it is playing: as the current song in a live station queue, or in the listener's own player anywhere a song plays (artist profiles, artist cards, Hear the Room). One rating per listener per song per week — tapping the other side changes it, tapping the same side again takes it back. Guests rate by their browser id, signed-in listeners by their account; no name needed.",
    request: z.object({
      trackId: z.number().int().positive(),
      rating: z.enum(["fire", "cold"]),
      voterKey: z.string().trim().max(80).optional(),
    }),
    response: z.object({
      ok: z.boolean(),
      rating: z.enum(["fire", "cold"]).nullable(),
      weeklyFire: z.number(),
      weeklyCold: z.number(),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const track = await db.select().from(schema.tracks).where(eq(schema.tracks.id, args.trackId)).limit(1);
      if (track.length === 0) throw new Error("That track doesn't exist anymore.");
      const identity = callerIdentity(ctx, args.voterKey);
      if (!identity) throw new Error("Your browser didn't send its listener id — refresh and tap again.");
      // White's rule: you can't rate your own songs.
      if (ctx.user?.artistId != null && ctx.user.artistId === track[0]!.artistId) {
        throw new Error("Your song — ratings come from the room.");
      }
      // White's rule (2026-12-16, widened 2026-12-18): a rating
      // counts while the song is playing — as the current song in a
      // live station queue, or in the listener's own player anywhere
      // a song plays (artist profiles, artist cards, Hear the Room).
      // The server cannot watch a listener's own player, so — same
      // trust basis as recordPlay — the tabs are only shown while
      // that song is the one playing, and the discipline that keeps
      // counts honest lives here: one identity per listener (account,
      // or the guest browser id battles already use) and one rating
      // per listener per song per week, changeable, never stackable.
      const weekKey = chicagoWeekKey();
      const existing = await db
        .select()
        .from(schema.trackRatings)
        .where(
          and(
            eq(schema.trackRatings.trackId, args.trackId),
            eq(schema.trackRatings.ownerKey, identity),
            eq(schema.trackRatings.weekKey, weekKey),
          ),
        )
        .limit(1);
      const mine = existing[0] ?? null;
      let rating: "fire" | "cold" | null = args.rating;
      if (mine && mine.rating === args.rating) {
        await db.delete(schema.trackRatings).where(eq(schema.trackRatings.id, mine.id));
        rating = null;
      } else if (mine) {
        await db
          .update(schema.trackRatings)
          .set({ rating: args.rating, updatedAt: new Date() })
          .where(eq(schema.trackRatings.id, mine.id));
      } else {
        await db.insert(schema.trackRatings).values({
          trackId: args.trackId,
          rating: args.rating,
          ownerKey: identity,
          weekKey,
        });
      }
      const rows = await db
        .select()
        .from(schema.trackRatings)
        .where(and(eq(schema.trackRatings.trackId, args.trackId), eq(schema.trackRatings.weekKey, weekKey)));
      ctx.invalidateQueries();
      return {
        ok: true,
        rating,
        weeklyFire: rows.filter((r) => r.rating === "fire").length,
        weeklyCold: rows.filter((r) => r.rating === "cold").length,
      };
    },
  }),

  followArtist: defineAction({
    description: "Follows an artist — the follower's name is recorded and the artist's follower count goes up. Following the same artist twice with the same name does not double-count.",
    request: z.object({
      artistId: z.number().int().positive(),
      followerName: z.string().trim().min(1).max(60),
      voterKey: z.string().trim().max(80).optional(),
    }),
    response: z.object({ id: z.number(), alreadyFollowing: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const artist = await db.select().from(schema.artists).where(eq(schema.artists.id, args.artistId)).limit(1);
      if (artist.length === 0) throw new Error("That artist doesn't exist anymore.");
      // Nobody follows themselves — not the account that owns the
      // profile (under any name), and not anyone acting under the
      // artist's own name.
      if (ctx.user?.artistId === args.artistId) {
        throw new Error("That's your own profile — you can't follow yourself.");
      }
      const followerName = await resolveListenerName(ctx, args.followerName);
      if (isSelfFollowName(artist[0]!.name, followerName)) {
        throw new Error("That's your own profile — you can't follow yourself.");
      }
      const identity =
        callerIdentity(ctx, args.voterKey) ?? `name:${followerName.trim().toLowerCase()}`;
      const existing = await db.select().from(schema.follows).where(eq(schema.follows.artistId, args.artistId));
      const dupe = existing.find(
        (f) =>
          f.ownerKey === identity ||
          f.followerName.trim().toLowerCase() === followerName.trim().toLowerCase(),
      );
      if (dupe) return { id: dupe.id, alreadyFollowing: true };
      const [row] = await db
        .insert(schema.follows)
        .values({ artistId: args.artistId, followerName, ownerKey: identity })
        .returning();
      if (!row) throw new Error("followArtist: insert returned no rows");
      ctx.invalidateQueries();
      return { id: row.id, alreadyFollowing: false };
    },
  }),

  createShopProduct: defineAction({
    description: "Lists something for sale in the shop — a track download, a merch item, or a digital download (one uploaded file the buyer receives after paying). The artist sets their own price; when it sells the platform takes 10% and the artist keeps 90%.",
    request: z.object({
      artistId: z.number().int().positive(),
      trackId: z.number().int().positive().nullable().default(null),
      kind: z.enum(["track", "merch", "digital"]),
      title: z.string().trim().min(1).max(120),
      description: z.string().trim().max(600).default(""),
      priceCents: z.number().int().min(SHOP_MIN_CENTS).max(SHOP_MAX_CENTS),
      image: fileInput.optional(),
      // Digital downloads only — required for that kind, ignored else.
      file: fileInput.optional(),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      requireOwnArtist(ctx, args.artistId);
      const artist = await db.select().from(schema.artists).where(eq(schema.artists.id, args.artistId)).limit(1);
      if (artist.length === 0) throw new Error("That artist profile doesn't exist anymore.");
      if (args.kind === "digital") {
        if (!args.file) throw new Error("Pick the file buyers will download — a digital download has to carry one.");
        requireDownloadFile(args.file);
      }
      if (args.kind === "track") {
        if (args.trackId == null) throw new Error("Pick which track you're selling as a download.");
        const trackRows = await db.select().from(schema.tracks).where(eq(schema.tracks.id, args.trackId)).limit(1);
        const track = trackRows[0];
        if (!track) throw new Error("That track doesn't exist anymore.");
        if (track.artistId !== args.artistId) throw new Error("You can only sell your own tracks in the shop.");
        const existingProducts = await db
          .select()
          .from(schema.shopProducts)
          .where(eq(schema.shopProducts.artistId, args.artistId));
        if (existingProducts.some((prod) => prod.trackId === args.trackId && prod.active === 1)) {
          throw new Error("That song is already listed in your shop — pause the old listing before listing it again.");
        }
      }
      if (args.image) requireUploadFile(args.image, "image");
      const imageBlobKey = args.image ? `shop/${crypto.randomUUID()}` : null;
      const fileBlobKey = args.kind === "digital" && args.file ? `shop-files/${crypto.randomUUID()}` : null;
      const uploads: { key: string; file: { dataBase64: string; mimeType: string } }[] = [];
      if (args.image && imageBlobKey) uploads.push({ key: imageBlobKey, file: args.image });
      if (args.file && fileBlobKey) uploads.push({ key: fileBlobKey, file: args.file });
      if (uploads.length > 0) {
        await putBlobsOrRollback(ctx, uploads);
      }
      const [row] = await db
        .insert(schema.shopProducts)
        .values({
          artistId: args.artistId,
          trackId: args.kind === "track" ? args.trackId : null,
          kind: args.kind,
          title: args.title,
          description: args.description,
          priceCents: args.priceCents,
          imageBlobKey,
          fileBlobKey,
          active: 1,
        })
        .returning();
      if (!row) {
        await deleteBlobsQuietly(ctx, [imageBlobKey, fileBlobKey]);
        throw new Error("createShopProduct: insert returned no rows");
      }
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  deleteShopProduct: defineAction({
    description: "Removes a product from the shop and deletes its uploaded picture and, for a digital download, its file. Past sales stay in the orders ledger.",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args): Promise<{ ok: boolean }> {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.shopProducts).where(eq(schema.shopProducts.id, args.id)).limit(1);
      const product = rows[0];
      if (product) requireOwnArtist(ctx, product.artistId);
      if (product) {
        await db.delete(schema.shopProducts).where(eq(schema.shopProducts.id, args.id));
        if (product.imageBlobKey) {
          try { await ctx.blobs.delete(product.imageBlobKey); } catch { /* leftover blob is harmless */ }
        }
        if (product.fileBlobKey) {
          try { await ctx.blobs.delete(product.fileBlobKey); } catch { /* leftover blob is harmless */ }
        }
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  setShopProductActive: defineAction({
    description: "Pauses or relists a shop product — paused products stay saved but buyers can't buy them until they're live again.",
    request: z.object({ id: z.number().int().positive(), active: z.boolean() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args): Promise<{ ok: boolean }> {
      const db = ctx.db<typeof schema>();
      const productRows = await db.select().from(schema.shopProducts).where(eq(schema.shopProducts.id, args.id)).limit(1);
      const product = productRows[0];
      if (product) requireOwnArtist(ctx, product.artistId);
      if (product && args.active && product.trackId != null) {
        const siblings = await db
          .select()
          .from(schema.shopProducts)
          .where(eq(schema.shopProducts.artistId, product.artistId));
        if (siblings.some((prod) => prod.id !== product.id && prod.trackId === product.trackId && prod.active === 1)) {
          throw new Error("That song is already listed in your shop — pause the old listing before listing it again.");
        }
      }
      await db.update(schema.shopProducts).set({ active: args.active ? 1 : 0 }).where(eq(schema.shopProducts.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  buyShopProduct: defineAction({
    description: "Buys a shop product — a track download or merch. When payments are enabled the buyer pays by card through Stripe checkout, and the sale is recorded with the shop split (platform takes 10% of any sold music or merchandise, artist keeps 90%) when Stripe's signed webhook confirms the payment. The buyer name is optional — a blank name is recorded as \"a listener\". Since the 2026-12-30 overhaul only the founder's own products sell through here; every other artist's products are refused — they sell through the artist's own link.",
    request: z.object({
      productId: z.number().int().positive(),
      buyerName: z.string().trim().max(60).default(""),
      quantity: z.number().int().min(1).max(20).default(1),
      // Per-browser id (logged-out buyers only) — same owner key as tips.
      voterKey: z.string().trim().max(80).optional(),
    }),
    response: z.object({
      id: z.number(),
      amountCents: z.number(),
      platformFeeCents: z.number(),
      artistShareCents: z.number(),
      platformPercent: z.number(),
      artistPercent: z.number(),
      checkoutUrl: z.string().nullable().default(null),
      checkoutClientSecret: z.string().nullable().default(null),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.shopProducts).where(eq(schema.shopProducts.id, args.productId)).limit(1);
      const product = rows[0];
      if (!product) throw new Error("That product isn't in the shop anymore.");
      // Artist-money overhaul (White, 2026-12-30): only the
      // FOUNDER's own products still sell through the platform's
      // Stripe checkout. Every other artist's products are sold
      // through the artist's own link now — refused here, before
      // any ledger row or checkout session can be created.
      const ownerRows = await db.select().from(schema.artists).where(eq(schema.artists.id, product.artistId)).limit(1);
      if (ownerRows[0]?.isFounder !== 1) {
        throw new Error("This one is sold through the artist's own link now — you'll find it on their profile.");
      }
      if (product.active !== 1) throw new Error("That product is paused right now — the artist has it off sale.");
      if (product.kind === "track" && args.quantity !== 1) throw new Error("Track downloads are one per buy — you own the download after one.");
      if (product.kind === "digital" && args.quantity !== 1) throw new Error("Digital downloads are one per buy — you own the file after one.");
      if (ctx.user?.artistId === product.artistId) {
        throw new Error("That's your own listing — you can't buy your own product.");
      }
      const amountCents = product.priceCents * args.quantity;
      const { platformFeeCents, artistShareCents } = splitShop(amountCents);
      const resolvedBuyerName = await resolveListenerName(ctx, args.buyerName);
      const sellerRows = await db.select().from(schema.artists).where(eq(schema.artists.id, product.artistId)).limit(1);
      if (sellerRows[0] && resolvedBuyerName.trim().toLowerCase() === sellerRows[0].name.trim().toLowerCase()) {
        throw new Error("That's your own listing — you can't buy your own product.");
      }
      // Blank stays possible only for guests: the recorded sale (and
      // the seller's sales list) shows them as "a listener", never
      // blank. The own-listing name guard above runs on the resolved
      // name, before this fallback, so it can never misfire on it.
      const buyerName = resolvedBuyerName.trim() === "" ? "a listener" : resolvedBuyerName;
      if (paymentsEnabled()) {
        const checkout = await createCheckoutSession({
          kind: "shop",
          amountCents,
          productName: `${product.title} — The Majik Room shop`,
          metadata: {
            kind: "shop",
            productId: String(args.productId),
            buyerName,
            ownerKey: callerIdentity(ctx, args.voterKey) ?? "",
            quantity: String(args.quantity),
            amountCents: String(amountCents),
          },
        });
        return { id: 0, amountCents, platformFeeCents, artistShareCents, platformPercent: SHOP_PLATFORM_PERCENT, artistPercent: 100 - SHOP_PLATFORM_PERCENT, checkoutUrl: checkout.url, checkoutClientSecret: checkout.clientSecret };
      }
      const [row] = await db
        .insert(schema.shopOrders)
        .values({
          productId: args.productId,
          buyerName,
          ownerKey: callerIdentity(ctx, args.voterKey),
          quantity: args.quantity,
          amountCents,
          platformFeeCents,
          artistShareCents,
        })
        .returning();
      if (!row) throw new Error("buyShopProduct: insert returned no rows");
      ctx.invalidateQueries();
      return {
        id: row.id,
        amountCents: row.amountCents,
        platformFeeCents: row.platformFeeCents,
        artistShareCents: row.artistShareCents,
        platformPercent: SHOP_PLATFORM_PERCENT,
        artistPercent: 100 - SHOP_PLATFORM_PERCENT,
        checkoutUrl: null, checkoutClientSecret: null,
      };
    },
  }),

  getShopDownload: defineAction({
    description: "Hands a buyer the file behind a digital-download product — only when this caller owns an order for it that counts as paid. The file's URL exists nowhere else: not in the payload, not on the product. The seller gets no free pass here (they hold the original file already).",
    request: z.object({
      productId: z.number().int().positive(),
      // Per-browser id (logged-out buyers only) — same owner key as tips.
      voterKey: z.string().trim().max(80).optional(),
    }),
    response: z.object({
      url: z.string(),
      title: z.string(),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.shopProducts).where(eq(schema.shopProducts.id, args.productId)).limit(1);
      const product = rows[0];
      if (!product || product.kind !== "digital" || !product.fileBlobKey) {
        throw new Error("That download isn't in the shop anymore.");
      }
      // Ownership is judged exactly the way the payload judges every
      // other listener row: the caller's owner key, or — for rows
      // written before owner keys — the caller's account name.
      const identity = callerIdentity(ctx, args.voterKey);
      const legacyNames = await legacyOwnedNames(ctx);
      const orders = await db.select().from(schema.shopOrders).where(eq(schema.shopOrders.productId, product.id));
      const owned = orders.some(
        (o) =>
          (o.paymentStatus === "paid" || o.paymentStatus === "ledger") &&
          ownsListenerRow(identity, legacyNames, o.ownerKey, o.buyerName),
      );
      if (!owned) throw new Error("Buy it first — your download shows up here after payment.");
      return { url: await ctx.blobs.getUrl(product.fileBlobKey), title: product.title };
    },
  }),

  setStoreLink: defineAction({
    description: "Saves the signed-in artist's own Printify storefront link. The store door only exists while Artist Premium, Host Premium or a host plan is live for them (founder gifts count, the founder always) — anyone else is refused. An empty link clears it; the saved link hides with a lapse and returns with a renewal.",
    request: z.object({
      url: z.string().trim().max(500).default(""),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args): Promise<{ ok: boolean }> {
      const db = ctx.db<typeof schema>();
      const artistId = requireOwnArtistId(ctx);
      if (!(await storeDoorLive(db, artistId))) {
        throw new Error("The store door comes with Artist Premium or a host plan.");
      }
      const url = cleanStoreUrl(args.url);
      await db
        .update(schema.artists)
        .set({ storeUrl: url === "" ? null : url })
        .where(eq(schema.artists.id, artistId));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  setPayLink: defineAction({
    description: "Saves the signed-in artist's own pay link — the link their tips, boosts, highlights and shop sales run through now (White, 2026-12-30). EVERY artist can set one: no premium, no door gate. An empty link clears it; the saved link is served ungated on their profile.",
    request: z.object({
      url: z.string().trim().max(500).default(""),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args): Promise<{ ok: boolean }> {
      const db = ctx.db<typeof schema>();
      const artistId = requireOwnArtistId(ctx);
      const url = cleanStoreUrl(args.url);
      await db
        .update(schema.artists)
        .set({ payUrl: url === "" ? null : url })
        .where(eq(schema.artists.id, artistId));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  tapIn: defineAction({
    description: "Records a listener's tap-in for today (America/Chicago): one row per listener per day — the first tap of the day counts, later taps the same day change nothing. Callers with no identity (logged out and no browser key) don't tap in. The founder alone sees the running total, in the platform payload.",
    request: z.object({
      listenerKey: z.string().trim().min(1).max(200),
    }),
    response: z.object({ tapped: z.boolean() }),
    async handler(ctx, args): Promise<{ tapped: boolean }> {
      const db = ctx.db<typeof schema>();
      const identity = callerIdentity(ctx, args.listenerKey);
      if (identity === null) return { tapped: false };
      const parts = chicagoDateParts(new Date());
      const day = weekKeyFromParts(parts.year, parts.month, parts.day);
      // The unique (owner_key, day) index makes the insert itself
      // the check: a row comes back only when this is the day's
      // first tap for this listener.
      const inserted = await db
        .insert(schema.tapIns)
        .values({ ownerKey: identity, day })
        .onConflictDoNothing()
        .returning();
      if (inserted.length > 0) ctx.invalidateQueries();
      return { tapped: inserted.length > 0 };
    },
  }),

  sendCustomPhoto: defineAction({
    description: "Sends one photo to an artist for custom merch — open to guests and signed-in viewers alike, like a shop buy. The build-for-you custom service is the founder's alone on the platform (White, 2026-12-22), except artists he blesses with a live 'custom' founder grant: any other recipient is refused. The recipient's store must be active (store link saved, door live). The photo lands in the recipient's own inbox in their Custom Requests section; they build the piece in their own store at their own price. A bell note tells them it arrived.",
    request: z.object({
      artistId: z.number().int().positive(),
      senderName: z.string().trim().max(60).default(""),
      note: z.string().trim().max(500).default(""),
      file: fileInput,
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const artistRows = await db.select().from(schema.artists).where(eq(schema.artists.id, args.artistId)).limit(1);
      const artist = artistRows[0];
      if (!artist) throw new Error("That artist profile doesn't exist anymore.");
      if (!(await customAccessLive(db, args.artistId))) {
        throw new Error("Custom photos go to the founder — that service is his alone.");
      }
      if (!artist.storeUrl || !(await storeDoorLive(db, args.artistId))) {
        throw new Error("That artist's store isn't open right now — custom photos open while their store door is live.");
      }
      requireCustomPhotoFile(args.file);
      const blobKey = `custom-photos/${crypto.randomUUID()}`;
      await ctx.blobs.put(blobKey, decodeBase64(args.file.dataBase64), { contentType: args.file.mimeType });
      const [row] = await db
        .insert(schema.customPhotoRequests)
        .values({
          artistId: args.artistId,
          senderName: args.senderName,
          note: args.note,
          blobKey,
          mimeType: args.file.mimeType,
        })
        .returning();
      if (!row) {
        await ctx.blobs.delete(blobKey).catch(() => {});
        throw new Error("sendCustomPhoto: insert returned no rows");
      }
      // The bell note — the same stored inbox the founder gifts use.
      await db.insert(schema.notifications).values({
        artistId: args.artistId,
        kind: "custom_photo",
        body: args.senderName
          ? `${args.senderName} sent you a photo for custom merch.`
          : "Someone sent you a photo for custom merch.",
      });
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  getCustomPhotos: defineAction({
    description: "The signed-in artist's own custom-merch photo inbox: every photo a customer sent them, newest first, with the blob URL to open or download it. Only the recipient artist ever receives their rows. Since 2026-12-22 only the founder — and artists he blesses with a live 'custom' founder grant — can receive photos (sendCustomPhoto refuses everyone else).",
    request: z.object({}),
    response: z.object({
      photos: z.array(
        z.object({
          id: z.number(),
          senderName: z.string(),
          note: z.string(),
          photoUrl: z.string(),
          createdAt: z.string(),
        }),
      ),
    }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const artistId = requireOwnArtistId(ctx);
      const rows = await db
        .select()
        .from(schema.customPhotoRequests)
        .where(eq(schema.customPhotoRequests.artistId, artistId))
        .orderBy(desc(schema.customPhotoRequests.id));
      const photos: { id: number; senderName: string; note: string; photoUrl: string; createdAt: string }[] = [];
      for (const r of rows) {
        photos.push({
          id: r.id,
          senderName: r.senderName,
          note: r.note,
          photoUrl: (await ctx.blobs.getUrl(r.blobKey)) ?? "",
          createdAt: r.createdAt.toISOString(),
        });
      }
      return { photos };
    },
  }),

  deleteCustomPhoto: defineAction({
    description: "Deletes one photo from the signed-in artist's own custom-merch inbox — the row and its blob go together. Only the artist the photo was sent to can delete it.",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args): Promise<{ ok: boolean }> {
      const db = ctx.db<typeof schema>();
      const artistId = requireOwnArtistId(ctx);
      const rows = await db.select().from(schema.customPhotoRequests).where(eq(schema.customPhotoRequests.id, args.id)).limit(1);
      const photo = rows[0];
      if (photo && photo.artistId !== artistId) {
        throw new Error("That photo was sent to another artist — it's theirs to handle.");
      }
      if (photo) {
        await db.delete(schema.customPhotoRequests).where(eq(schema.customPhotoRequests.id, args.id));
        try {
          await ctx.blobs.delete(photo.blobKey);
        } catch {
          /* leftover blob is harmless */
        }
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  unfollowArtist: defineAction({
    description: "Stops following an artist for that follower name — removes the follow row and drops the artist's follower count.",
    request: z.object({
      artistId: z.number().int().positive(),
      followerName: z.string().trim().min(1).max(60),
      voterKey: z.string().trim().max(80).optional(),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args): Promise<{ ok: boolean }> {
      const db = ctx.db<typeof schema>();
      const followerName = await resolveListenerName(ctx, args.followerName);
      const identity =
        callerIdentity(ctx, args.voterKey) ?? `name:${followerName.trim().toLowerCase()}`;
      const rows = await db.select().from(schema.follows).where(eq(schema.follows.artistId, args.artistId));
      const matches = rows.filter(
        (f) =>
          f.ownerKey === identity ||
          f.followerName.trim().toLowerCase() === followerName.trim().toLowerCase(),
      );
      for (const match of matches) {
        await db.delete(schema.follows).where(eq(schema.follows.id, match.id));
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  setStreamLinks: defineAction({
    description: "Saves a host's stream links — Twitch, TikTok and YouTube — shown on their station page and on the LIVE NOW board when they go live through those platforms.",
    request: z.object({
      artistId: z.number().int().positive(),
      twitchUrl: z.string().trim().max(300).default(""),
      tiktokUrl: z.string().trim().max(300).default(""),
      youtubeUrl: z.string().trim().max(300).default(""),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args): Promise<{ ok: boolean }> {
      const db = ctx.db<typeof schema>();
      requireOwnArtist(ctx, args.artistId);
      const rows = await db.select().from(schema.artists).where(eq(schema.artists.id, args.artistId)).limit(1);
      const artist = rows[0];
      if (!artist) throw new Error("That artist profile doesn't exist anymore.");
      if (artist.isHost !== 1 && artist.isFounder !== 1) {
        throw new Error("Stream links belong to a host station — become a host first.");
      }
      await db
        .update(schema.artists)
        .set({
          twitchUrl: cleanStreamUrl(args.twitchUrl, "Twitch"),
          tiktokUrl: cleanStreamUrl(args.tiktokUrl, "TikTok"),
          youtubeUrl: cleanStreamUrl(args.youtubeUrl, "YouTube"),
        })
        .where(eq(schema.artists.id, args.artistId));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  goLive: defineAction({
    description: "Puts a host's station LIVE NOW. Mode 'onsite' starts a live session right on this platform — the host runs a queue of platform tracks and listeners tune in here. Mode 'external' marks the station live through the host's Twitch/TikTok/YouTube stream links. With stationId the show runs on that station (the second station is a Host Premium door); without it, the primary station. The host's co-host may call this for the host's stations while the host's Host Premium is live.",
    request: z.object({
      artistId: z.number().int().positive(),
      title: z.string().trim().max(120).default(""),
      mode: z.enum(["onsite", "external"]).default("onsite"),
      stationId: z.number().int().positive().nullable().optional(),
    }),
    response: z.object({ ok: z.boolean(), sessionId: z.number().nullable() }),
    async handler(ctx, args): Promise<{ ok: boolean; sessionId: number | null }> {
      const db = ctx.db<typeof schema>();
      await requireHostOrCoHost(ctx, args.artistId);
      const rows = await db.select().from(schema.artists).where(eq(schema.artists.id, args.artistId)).limit(1);
      const artist = rows[0];
      if (!artist) throw new Error("That artist profile doesn't exist anymore.");
      if (artist.isHost !== 1 && artist.isFounder !== 1) throw new Error("Only hosts can go live — become a host first, then hit Go Live.");
      // Which station this show runs on. External streams stay an
      // artist-level state (the links live on the artist), exactly as
      // before stations; an on-platform show belongs to one station.
      let station: StationRow | null = null;
      if (args.mode !== "external") {
        if (args.stationId != null) {
          const stRows = await db.select().from(schema.stations).where(eq(schema.stations.id, args.stationId)).limit(1);
          station = stRows[0] ?? null;
          if (!station || station.hostArtistId !== args.artistId) throw new Error("That station doesn't exist anymore.");
          if (station.isPrimary !== 1 && !(await artistHasHostPremium(db, args.artistId))) {
            throw new Error("Your second station is a Host Premium extra — it opens again when Host Premium is back on.");
          }
        } else {
          station = await getOrCreatePrimaryStation(db, artist);
        }
      }
      // The primary row, after any lazy creation above — a waiting
      // submission with no station stamped on it belongs to it.
      const primary = station && station.isPrimary === 1 ? station : await findPrimaryStation(db, args.artistId);
      // End the live session this show replaces: the same station's
      // running show (an external go-live still takes over the whole
      // station, as it always has). The other station's show, if one
      // is running, keeps running — two stations, two shows.
      const existing = await db.select().from(schema.liveSessions).where(eq(schema.liveSessions.hostArtistId, args.artistId));
      for (const s of existing) {
        if (s.status === "live") {
          if (station && (s.stationId ?? primary?.id ?? null) !== station.id) continue;
          await db
            .update(schema.liveSessions)
            .set({ status: "ended", endedAt: new Date(), currentQueueItemId: null, currentStartedAt: null })
            .where(eq(schema.liveSessions.id, s.id));
          // Unplayed submissions go back to waiting — for an onsite
          // restart they rejoin the new queue below as pending.
          await settleSessionSubmissions(db, s);
        }
      }
      let sessionId: number | null = null;
      if (args.mode === "external") {
        if (!artist.twitchUrl && !artist.tiktokUrl && !artist.youtubeUrl) {
          throw new Error("Add at least one stream link first — Twitch, TikTok or YouTube — so listeners have somewhere to watch.");
        }
        await db
          .update(schema.artists)
          .set({ isLive: 1, liveTitle: args.title, liveStartedAt: new Date() })
          .where(eq(schema.artists.id, args.artistId));
      } else if (station) {
        const [row] = await db
          .insert(schema.liveSessions)
          .values({ hostArtistId: args.artistId, stationId: station.id, title: args.title, status: "live" })
          .returning();
        if (!row) throw new Error("goLive: insert returned no rows");
        sessionId = row.id;
        // Submissions that came in while this station was offline join
        // the new live queue in arrival order. A submission for a track that
        // no longer exists is dropped instead of blocking the queue.
        // 'queued' rows here are stranded from an earlier show (this
        // session just started, nothing is in its queue yet) — they
        // join too, so a waiting submission can never be skipped. Only
        // this station's waiting songs join; the other station's wait
        // for their own show.
        const pendingOffline = (
          await db
            .select()
            .from(schema.offlineSubmissions)
            .where(and(eq(schema.offlineSubmissions.hostArtistId, args.artistId), inArray(schema.offlineSubmissions.status, ["pending", "queued"])))
            .orderBy(asc(schema.offlineSubmissions.createdAt), asc(schema.offlineSubmissions.id))
        ).filter((s) => (s.stationId ?? primary?.id ?? null) === station.id);
        if (pendingOffline.length > 0) {
          const existingTrackIds = new Set(
            (await db.select({ id: schema.tracks.id }).from(schema.tracks).where(inArray(schema.tracks.id, pendingOffline.map((s) => s.trackId)))).map((t) => t.id),
          );
          let order = 0;
          for (const sub of pendingOffline) {
            if (existingTrackIds.has(sub.trackId)) {
              await db
                .insert(schema.liveQueueItems)
                .values({ sessionId: row.id, trackId: sub.trackId, sortOrder: order++, played: 0, submittedBy: sub.submittedBy, isSubmission: 1, isColdestBoost: sub.isColdestBoost });
            }
            await db.update(schema.offlineSubmissions).set({ status: "queued" }).where(eq(schema.offlineSubmissions.id, sub.id));
          }
        }
        await syncArtistLiveFields(db, args.artistId);
      }
      ctx.invalidateQueries();
      return { ok: true, sessionId };
    },
  }),

  endLive: defineAction({
    description: "Ends a host's live state — closes their on-platform live session if one is running and takes the LIVE NOW badge off their station. With stationId, only that station's show ends (the other station keeps playing); without it, every show the host has running ends, as before stations. Returns the show results recap for the session that just ended (null when the host was live on an external stream, where the platform tracks no show stats). The host's co-host may call this while the host's Host Premium is live.",
    request: z.object({
      artistId: z.number().int().positive(),
      stationId: z.number().int().positive().nullable().optional(),
    }),
    response: z.object({ ok: z.boolean(), results: showResultsOut.nullable() }),
    async handler(ctx, args): Promise<{ ok: boolean; results: z.infer<typeof showResultsOut> | null }> {
      const db = ctx.db<typeof schema>();
      await requireHostOrCoHost(ctx, args.artistId);
      const endedAt = new Date();
      let station: StationRow | null = null;
      if (args.stationId != null) {
        const stRows = await db.select().from(schema.stations).where(eq(schema.stations.id, args.stationId)).limit(1);
        station = stRows[0] ?? null;
        if (!station || station.hostArtistId !== args.artistId) throw new Error("That station doesn't exist anymore.");
      }
      const primary = await findPrimaryStation(db, args.artistId);
      const existing = await db.select().from(schema.liveSessions).where(eq(schema.liveSessions.hostArtistId, args.artistId));
      const endedSessions: (typeof schema.liveSessions.$inferSelect)[] = [];
      for (const s of existing) {
        if (s.status === "live") {
          if (station && (s.stationId ?? primary?.id ?? null) !== station.id) continue;
          await db
            .update(schema.liveSessions)
            .set({ status: "ended", endedAt, currentQueueItemId: null, currentStartedAt: null })
            .where(eq(schema.liveSessions.id, s.id));
          // Unplayed submissions return to the waiting list for the
          // next show instead of stranding as
          // invisible 'queued' rows.
          await settleSessionSubmissions(db, s);
          endedSessions.push(s);
        }
      }
      // The recap belongs to the show that was asked about: the named
      // station's, else the primary station's, else the latest ended.
      const endedSession =
        endedSessions.find((s) => station != null && (s.stationId ?? primary?.id ?? null) === station.id) ??
        endedSessions.find((s) => (s.stationId ?? primary?.id ?? null) === (primary?.id ?? null)) ??
        endedSessions[endedSessions.length - 1] ??
        null;
      // Another station still on air keeps the badge and title; the
      // last show ending takes them off, exactly as before.
      if (!(await syncArtistLiveFields(db, args.artistId))) {
        await db
          .update(schema.artists)
          .set({ isLive: 0, liveTitle: "", liveStartedAt: null })
          .where(eq(schema.artists.id, args.artistId));
      }
      ctx.invalidateQueries();
      const results = endedSession ? await computeShowResults(ctx, endedSession, endedAt) : null;
      return { ok: true, results };
    },
  }),

  getShowResults: defineAction({
    description: "Returns a host's own show results — the full recap of their last ended on-platform show plus a short history of past shows. Owner-only: the money lines are private and never go to guests or other artists.",
    request: z.object({ artistId: z.number().int().positive() }),
    response: z.object({
      last: showResultsOut.nullable(),
      history: z.array(showHistoryItemOut),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      requireOwnArtist(ctx, args.artistId);
      const rows = await db
        .select()
        .from(schema.liveSessions)
        .where(eq(schema.liveSessions.hostArtistId, args.artistId))
        .orderBy(desc(schema.liveSessions.id));
      const ended = rows.filter((s) => s.status === "ended" && s.endedAt != null);
      const lastSession = ended[0] ?? null;
      const last = lastSession ? await computeShowResults(ctx, lastSession, lastSession.endedAt!) : null;
      const history = ended.slice(0, 10).map((s) => ({
        sessionId: s.id,
        title: s.title,
        startedAt: s.createdAt.toISOString(),
        endedAt: s.endedAt!.toISOString(),
        durationSec: Math.max(0, Math.round((s.endedAt!.getTime() - s.createdAt.getTime()) / 1000)),
        tunedInCount: s.tunedInCount,
        peakListeners: s.peakListeners,
      }));
      return { last, history };
    },
  }),

  addToLiveQueue: defineAction({
    description: "Adds a platform track to a host's on-platform live session queue. The host plays queued tracks live and listeners tuned in hear them in order. With stationId the pick lands on that station's show. The host's co-host may add picks while the host's Host Premium is live.",
    request: z.object({
      hostArtistId: z.number().int().positive(),
      trackId: z.number().int().positive(),
      stationId: z.number().int().positive().nullable().optional(),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await requireHostOrCoHost(ctx, args.hostArtistId);
      const session = await loadLiveSessionForHost(ctx, args.hostArtistId, args.stationId);
      if (!session) throw new Error("That host isn't live on the platform right now — go live on-site first.");
      const trackRows = await db.select().from(schema.tracks).where(eq(schema.tracks.id, args.trackId)).limit(1);
      if (trackRows.length === 0) throw new Error("That track doesn't exist anymore.");
      const existing = await db.select().from(schema.liveQueueItems).where(eq(schema.liveQueueItems.sessionId, session.id));
      const [row] = await db
        .insert(schema.liveQueueItems)
        .values({ sessionId: session.id, trackId: args.trackId, sortOrder: existing.length, played: 0 })
        .returning();
      if (!row) throw new Error("addToLiveQueue: insert returned no rows");
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  removeLiveQueueItem: defineAction({
    description: "Removes one track from a live session queue; if it was the track playing now, the station goes quiet until the host starts the next one.",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args): Promise<{ ok: boolean }> {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.liveQueueItems).where(eq(schema.liveQueueItems.id, args.id)).limit(1);
      const item = rows[0];
      if (item) {
        const sessionRows = await db.select().from(schema.liveSessions).where(eq(schema.liveSessions.id, item.sessionId)).limit(1);
        const session = sessionRows[0];
        if (session) await requireHostOrCoHost(ctx, session.hostArtistId);
        if (session && session.currentQueueItemId === item.id) {
          await db
            .update(schema.liveSessions)
            .set({ currentQueueItemId: null, currentStartedAt: null })
            .where(eq(schema.liveSessions.id, session.id));
        }
        await db.delete(schema.liveQueueItems).where(eq(schema.liveQueueItems.id, args.id));
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  playLiveQueueItem: defineAction({
    description: "Starts playing one queued track right now in a host's live session — every listener tuned in hears it from the top, together. The host's co-host may start tracks while the host's Host Premium is live.",
    request: z.object({
      hostArtistId: z.number().int().positive(),
      queueItemId: z.number().int().positive(),
      stationId: z.number().int().positive().nullable().optional(),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args): Promise<{ ok: boolean }> {
      const db = ctx.db<typeof schema>();
      await requireHostOrCoHost(ctx, args.hostArtistId);
      const session = await loadLiveSessionForHost(ctx, args.hostArtistId, args.stationId);
      if (!session) throw new Error("That host isn't live on the platform right now.");
      const itemRows = await db.select().from(schema.liveQueueItems).where(eq(schema.liveQueueItems.id, args.queueItemId)).limit(1);
      const item = itemRows[0];
      if (!item || item.sessionId !== session.id) throw new Error("That track isn't in this live queue.");
      await db.update(schema.liveQueueItems).set({ played: 0, playCount: item.playCount + 1 }).where(eq(schema.liveQueueItems.id, item.id));
      await db
        .update(schema.liveSessions)
        .set({ currentQueueItemId: item.id, currentStartedAt: new Date() })
        .where(eq(schema.liveSessions.id, session.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  advanceLiveQueue: defineAction({
    description: "Moves a host's live session to the next unplayed track in the queue — the live 'next track' button. Marks the current track played; if nothing is left, the station goes quiet. The host's co-host may advance while the host's Host Premium is live.",
    request: z.object({
      hostArtistId: z.number().int().positive(),
      stationId: z.number().int().positive().nullable().optional(),
    }),
    response: z.object({ ok: z.boolean(), hasNext: z.boolean() }),
    async handler(ctx, args): Promise<{ ok: boolean; hasNext: boolean }> {
      const db = ctx.db<typeof schema>();
      await requireHostOrCoHost(ctx, args.hostArtistId);
      const session = await loadLiveSessionForHost(ctx, args.hostArtistId, args.stationId);
      if (!session) throw new Error("That host isn't live on the platform right now.");
      if (session.currentQueueItemId != null) {
        await db.update(schema.liveQueueItems).set({ played: 1 }).where(eq(schema.liveQueueItems.id, session.currentQueueItemId));
      }
      const items = await db
        .select()
        .from(schema.liveQueueItems)
        .where(eq(schema.liveQueueItems.sessionId, session.id))
        .orderBy(asc(schema.liveQueueItems.sortOrder), asc(schema.liveQueueItems.id));
      // Manual next honors the same order as Auto DJ: boosted tracks
      // first, then submissions, then
      // the rest of the queue in order.
      const boostRows = await db.select().from(schema.boosts).where(eq(schema.boosts.hostArtistId, args.hostArtistId));
      const boostByTrack = new Map<number, number>();
      for (const b of boostRows) boostByTrack.set(b.trackId, (boostByTrack.get(b.trackId) ?? 0) + b.amountCents);
      const next = items
        .filter((i) => i.played !== 1)
        .sort(
          (a, b) =>
            (boostByTrack.get(b.trackId) ?? 0) - (boostByTrack.get(a.trackId) ?? 0) ||
            (b.isSubmission === 1 ? 1 : 0) - (a.isSubmission === 1 ? 1 : 0) ||
            a.sortOrder - b.sortOrder ||
            a.id - b.id,
        )[0];
      if (next) {
        await db
          .update(schema.liveQueueItems)
          .set({ playCount: next.playCount + 1 })
          .where(eq(schema.liveQueueItems.id, next.id));
      }
      await db
        .update(schema.liveSessions)
        .set({ currentQueueItemId: next ? next.id : null, currentStartedAt: next ? new Date() : null })
        .where(eq(schema.liveSessions.id, session.id));
      ctx.invalidateQueries();
      return { ok: true, hasNext: !!next };
    },
  }),

  setAutoDj: defineAction({
    description: "Turns Auto DJ on or off for a host's on-platform live session. On: the station keeps playing on its own — boosted tracks first, then submissions, then the queue — while the host is away. Off: the host takes the controls back; the station stays live. The host's co-host may flip it while the host's Host Premium is live.",
    request: z.object({
      hostArtistId: z.number().int().positive(),
      enabled: z.boolean(),
      stationId: z.number().int().positive().nullable().optional(),
    }),
    response: z.object({ ok: z.boolean(), autoDj: z.boolean(), playing: z.boolean() }),
    async handler(ctx, args): Promise<{ ok: boolean; autoDj: boolean; playing: boolean }> {
      const db = ctx.db<typeof schema>();
      await requireHostOrCoHost(ctx, args.hostArtistId);
      const session = await loadLiveSessionForHost(ctx, args.hostArtistId, args.stationId);
      if (!session) throw new Error("Your station isn't live on the platform right now — go live right here first, then turn on Auto DJ.");
      await db.update(schema.liveSessions).set({ autoDj: args.enabled ? 1 : 0 }).where(eq(schema.liveSessions.id, session.id));
      let playing = session.currentQueueItemId != null;
      if (args.enabled && !playing) {
        // Nothing on air yet — Auto DJ drops the first track itself.
        playing = await runAutoDjAdvance(ctx, session);
      }
      ctx.invalidateQueries();
      return { ok: true, autoDj: args.enabled, playing };
    },
  }),

  advanceAutoDj: defineAction({
    description: "Advances an Auto DJ station to its next track when the current one ends. Any tuned-in listener's room can call it — the call only lands if the track it names is still the one playing, so the room moves on exactly once no matter how many listeners call at the same time.",
    request: z.object({
      sessionId: z.number().int().positive(),
      fromQueueItemId: z.number().int().positive().nullable(),
    }),
    response: z.object({ ok: z.boolean(), advanced: z.boolean() }),
    async handler(ctx, args): Promise<{ ok: boolean; advanced: boolean }> {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.liveSessions).where(eq(schema.liveSessions.id, args.sessionId)).limit(1);
      const session = rows[0];
      if (!session || session.status !== "live" || session.autoDj !== 1) return { ok: true, advanced: false };
      if ((session.currentQueueItemId ?? null) !== args.fromQueueItemId) return { ok: true, advanced: false };
      // Grief-skip guard: only the host's own room can move the station
      // on early. A listener-driven advance must wait until the current
      // track has actually had time to play — the client retries, so a
      // track that really ended still advances once the floor passes.
      // The host's co-host counts as the host's own room while the
      // host's Host Premium keeps their keys live.
      if (session.currentQueueItemId != null && ctx.user?.artistId !== session.hostArtistId) {
        let isCoHostRoom = false;
        if (ctx.user?.artistId != null) {
          const hostRows = await db.select().from(schema.artists).where(eq(schema.artists.id, session.hostArtistId)).limit(1);
          isCoHostRoom =
            hostRows[0]?.coHostArtistId === ctx.user.artistId &&
            (await artistHasHostPremium(db, session.hostArtistId));
        }
        if (!isCoHostRoom) {
          const startedAt = session.currentStartedAt?.getTime() ?? null;
          if (startedAt == null || Date.now() - startedAt < AUTO_DJ_MIN_TRACK_AGE_MS) {
            return { ok: true, advanced: false };
          }
        }
      }
      const advanced = await runAutoDjAdvance(ctx, session);
      if (advanced) ctx.invalidateQueries();
      return { ok: true, advanced };
    },
  }),

  reportTrackDuration: defineAction({
    description: "Records a track's measured length in seconds (from the player's metadata) so the server Auto DJ timer knows when the song ends. Only fills a missing duration or corrects a clearly wrong one.",
    request: z.object({
      trackId: z.number().int().positive(),
      durationSec: z.number().int().min(1).max(3600),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args): Promise<{ ok: boolean }> {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.tracks).where(eq(schema.tracks.id, args.trackId)).limit(1);
      const track = rows[0];
      if (track && (track.durationSec == null || Math.abs(track.durationSec - args.durationSec) > 2)) {
        await db.update(schema.tracks).set({ durationSec: args.durationSec }).where(eq(schema.tracks.id, args.trackId));
      }
      return { ok: true };
    },
  }),

  setSubmissionSettings: defineAction({
    description: "Lets a host set their own submission rules for their station: whether they take submissions while offline, a max number of submissions in their queue, and a max per listener per day. Blank caps mean no limit on that one; everything is off/blank by default.",
    request: z.object({
      hostArtistId: z.number().int().positive(),
      acceptOfflineSubmissions: z.boolean(),
      maxSubmissions: z.number().int().min(1).max(MAX_SUBMISSIONS_CAP).nullable(),
      maxSubmissionsPerListenerPerDay: z.number().int().min(1).max(MAX_SUBMISSIONS_PER_LISTENER_PER_DAY_CAP).nullable(),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args): Promise<{ ok: boolean }> {
      const db = ctx.db<typeof schema>();
      requireOwnArtist(ctx, args.hostArtistId);
      const hostRows = await db.select().from(schema.artists).where(eq(schema.artists.id, args.hostArtistId)).limit(1);
      const host = hostRows[0];
      if (!host) throw new Error("That host doesn't exist anymore.");
      if (host.isHost !== 1 && host.isFounder !== 1) throw new Error("Only hosts can set submission rules — become a host first.");
      await db
        .update(schema.artists)
        .set({
          acceptOfflineSubmissions: args.acceptOfflineSubmissions ? 1 : 0,
          maxSubmissions: args.maxSubmissions,
          maxSubmissionsPerListenerPerDay: args.maxSubmissionsPerListenerPerDay,
        })
        .where(eq(schema.artists.id, args.hostArtistId));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  setAutoDjFillQueue: defineAction({
    description: "Lets a host choose whether Auto DJ refills their queue from every song on the platform when it runs dry (on), or plays only their own queue — their picks, submissions and boosts — and stops at the end (off). On by default. The founder's station always fills regardless of this setting.",
    request: z.object({
      hostArtistId: z.number().int().positive(),
      enabled: z.boolean(),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args): Promise<{ ok: boolean }> {
      const db = ctx.db<typeof schema>();
      requireOwnArtist(ctx, args.hostArtistId);
      const hostRows = await db.select().from(schema.artists).where(eq(schema.artists.id, args.hostArtistId)).limit(1);
      const host = hostRows[0];
      if (!host) throw new Error("That host doesn't exist anymore.");
      if (host.isHost !== 1 && host.isFounder !== 1) throw new Error("Only hosts run Auto DJ — become a host first.");
      await db
        .update(schema.artists)
        .set({ autoDjFillQueue: args.enabled ? 1 : 0 })
        .where(eq(schema.artists.id, args.hostArtistId));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  setStationSlug: defineAction({
    description: "Sets (or changes) the host's named station link — themajikroom.com/live/<name> — a Host Premium extra. The name lives on the primary station: small letters, numbers and dashes, 3–24 characters, one name per platform, and the site's own door names are reserved. Changing it breaks the old link right away. The name stays saved through a Host Premium lapse; the link just stops resolving until the premium is back.",
    request: z.object({
      artistId: z.number().int().positive(),
      slug: z.string().trim().max(40),
    }),
    response: z.object({ ok: z.boolean(), slug: z.string() }),
    async handler(ctx, args): Promise<{ ok: boolean; slug: string }> {
      const db = ctx.db<typeof schema>();
      requireOwnArtist(ctx, args.artistId);
      const rows = await db.select().from(schema.artists).where(eq(schema.artists.id, args.artistId)).limit(1);
      const artist = rows[0];
      if (!artist) throw new Error("That artist profile doesn't exist anymore.");
      if (artist.isHost !== 1 && artist.isFounder !== 1) throw new Error("Only hosts have a station link — become a host first.");
      if (!(await artistHasHostPremium(db, args.artistId))) {
        throw new Error("Your own station link is a Host Premium extra — turn on Host Premium and the link is yours.");
      }
      const slug = args.slug.toLowerCase();
      if (slug.length < 3 || slug.length > 24 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
        throw new Error("Pick a name with small letters, numbers and dashes only — 3 to 24 characters, like majik-made-live.");
      }
      if (STATION_SLUG_RESERVED.has(slug)) {
        throw new Error("That name is one of the site's own doors — pick another.");
      }
      const primary = await getOrCreatePrimaryStation(db, artist);
      const clash = await db.select().from(schema.stations).where(eq(schema.stations.slug, slug));
      if (clash.some((s) => s.id !== primary.id)) {
        throw new Error("That link name is taken — try another.");
      }
      await db.update(schema.stations).set({ slug }).where(eq(schema.stations.id, primary.id));
      ctx.invalidateQueries();
      return { ok: true, slug };
    },
  }),

  createStation: defineAction({
    description: "Opens a Host Premium host's SECOND station: its own name, its own live sessions and queue, listed beside the first in Host Stations. One second station per host; it is never deleted by a lapse — it just can't go live while Host Premium is off.",
    request: z.object({
      artistId: z.number().int().positive(),
      name: z.string().trim().min(1).max(60),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args): Promise<{ id: number }> {
      const db = ctx.db<typeof schema>();
      requireOwnArtist(ctx, args.artistId);
      const rows = await db.select().from(schema.artists).where(eq(schema.artists.id, args.artistId)).limit(1);
      const artist = rows[0];
      if (!artist) throw new Error("That artist profile doesn't exist anymore.");
      if (artist.isHost !== 1 && artist.isFounder !== 1) throw new Error("Only hosts run stations — become a host first.");
      if (!(await artistHasHostPremium(db, args.artistId))) {
        throw new Error("A second station is a Host Premium extra — turn on Host Premium to open it.");
      }
      await getOrCreatePrimaryStation(db, artist);
      const mine = await listStations(db, args.artistId);
      if (mine.some((s) => s.isPrimary !== 1)) {
        throw new Error("Your second station is already open — rename it from your host console.");
      }
      const [row] = await db
        .insert(schema.stations)
        .values({ hostArtistId: args.artistId, name: args.name, isPrimary: 0 })
        .returning();
      if (!row) throw new Error("createStation: insert returned no rows");
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  renameStation: defineAction({
    description: "Renames one of the host's own stations. Renaming the primary station also renames the artist's station name everywhere it already shows (the two are the same name). Host only — a co-host can't rename stations.",
    request: z.object({
      artistId: z.number().int().positive(),
      stationId: z.number().int().positive(),
      name: z.string().trim().min(1).max(60),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args): Promise<{ ok: boolean }> {
      const db = ctx.db<typeof schema>();
      requireOwnArtist(ctx, args.artistId);
      const rows = await db.select().from(schema.stations).where(eq(schema.stations.id, args.stationId)).limit(1);
      const station = rows[0];
      if (!station || station.hostArtistId !== args.artistId) throw new Error("That station doesn't exist anymore.");
      await db.update(schema.stations).set({ name: args.name }).where(eq(schema.stations.id, station.id));
      if (station.isPrimary === 1) {
        await db.update(schema.artists).set({ stationName: args.name }).where(eq(schema.artists.id, args.artistId));
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  setCoHost: defineAction({
    description: "Names (or removes) the host's ONE co-host — a Host Premium extra. The co-host can go live and run the queue on both of the host's stations while the host's Host Premium is live; they can never touch money, station names or links, the co-host pick, or any host settings. Removing the co-host takes their keys back right away; naming one needs Host Premium on.",
    request: z.object({
      artistId: z.number().int().positive(),
      coHostArtistId: z.number().int().positive().nullable(),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args): Promise<{ ok: boolean }> {
      const db = ctx.db<typeof schema>();
      requireOwnArtist(ctx, args.artistId);
      const rows = await db.select().from(schema.artists).where(eq(schema.artists.id, args.artistId)).limit(1);
      const artist = rows[0];
      if (!artist) throw new Error("That artist profile doesn't exist anymore.");
      if (artist.isHost !== 1 && artist.isFounder !== 1) throw new Error("Only hosts can name a co-host — become a host first.");
      if (args.coHostArtistId != null) {
        if (!(await artistHasHostPremium(db, args.artistId))) {
          throw new Error("Naming a co-host is a Host Premium extra — turn on Host Premium first.");
        }
        if (args.coHostArtistId === args.artistId) {
          throw new Error("You're the host — pick another artist as your co-host.");
        }
        const coRows = await db.select().from(schema.artists).where(eq(schema.artists.id, args.coHostArtistId)).limit(1);
        if (!coRows[0]) throw new Error("That artist doesn't exist anymore.");
      }
      await db.update(schema.artists).set({ coHostArtistId: args.coHostArtistId }).where(eq(schema.artists.id, args.artistId));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  startConnectOnboarding: defineAction({
    description: "Starts (or resumes) Stripe Connect onboarding for the signed-in artist's own payout account: creates their one Express account the first time, saves its id, and returns a fresh Stripe-hosted setup link. The founder never connects — his money already lands in the platform Stripe account, so he gets that in plain words and no link.",
    request: z.object({}),
    response: z.object({
      url: z.string().nullable(),
      message: z.string(),
    }),
    async handler(ctx): Promise<{ url: string | null; message: string }> {
      const db = ctx.db<typeof schema>();
      const user = requireAuth(ctx);
      if (user.artistId == null) {
        throw new Error("You need an artist profile first — create yours from your profile.");
      }
      const rows = await db.select().from(schema.artists).where(eq(schema.artists.id, user.artistId)).limit(1);
      const artist = rows[0];
      if (!artist) throw new Error("Your artist profile doesn't exist anymore.");
      if (artist.isFounder === 1) {
        return { url: null, message: "Your money is already in your Stripe — the platform account is yours, there's nothing to connect." };
      }
      if (!paymentsEnabled()) throw new Error("Payouts aren't on yet — Stripe isn't connected to the platform.");
      let accountId = artist.stripeConnectAccountId;
      if (!accountId) {
        accountId = await createConnectAccount();
        await db
          .update(schema.artists)
          .set({ stripeConnectAccountId: accountId })
          .where(eq(schema.artists.id, artist.id));
      }
      const url = await createAccountLink(accountId);
      ctx.invalidateQueries();
      return { url, message: "" };
    },
  }),

  getMyPayoutStatus: defineAction({
    description: "The signed-in artist's own payout picture: whether their Stripe Connect account exists, whether Stripe says payouts are on (refreshed live from Stripe whenever an account exists), how much of their really-paid 90% shares is still owed to them, and how much they have cashed out in total. Founder gets his own plain state — his share lands in the platform Stripe account.",
    request: z.object({}),
    response: z.object({
      founder: z.boolean(),
      connected: z.boolean(),
      payoutsEnabled: z.boolean(),
      owedCents: z.number(),
      paidOutCents: z.number(),
    }),
    async handler(ctx): Promise<{ founder: boolean; connected: boolean; payoutsEnabled: boolean; owedCents: number; paidOutCents: number }> {
      const db = ctx.db<typeof schema>();
      const user = requireAuth(ctx);
      if (user.artistId == null) {
        throw new Error("You need an artist profile first — create yours from your profile.");
      }
      const rows = await db.select().from(schema.artists).where(eq(schema.artists.id, user.artistId)).limit(1);
      const artist = rows[0];
      if (!artist) throw new Error("Your artist profile doesn't exist anymore.");
      if (artist.isFounder === 1) {
        return { founder: true, connected: false, payoutsEnabled: false, owedCents: 0, paidOutCents: 0 };
      }
      const connected = artist.stripeConnectAccountId != null;
      const payoutsEnabled = connected ? await refreshPayoutsEnabled(db, artist) : false;
      const { owedCents } = await loadOwedRows(db, artist.id);
      const paidOutCents = await loadPaidOutCents(db, artist.id);
      return { founder: false, connected, payoutsEnabled, owedCents, paidOutCents };
    },
  }),

  cashOut: defineAction({
    description: "Pays the signed-in artist everything Stripe still owes them: claims every unpaid 'paid' tip/boost/shop row that is theirs in one batch (payout_id stamped, so no row can ever be paid twice), then sends one Stripe Transfer of the claimed total to their connected account. If Stripe refuses the transfer, the payout is marked failed and every claim is released — the money stays owed, never lost. Minimum cash out is $1.00.",
    request: z.object({}),
    response: z.object({
      payoutId: z.number(),
      amountCents: z.number(),
      status: z.string(),
    }),
    async handler(ctx): Promise<{ payoutId: number; amountCents: number; status: string }> {
      const db = ctx.db<typeof schema>();
      const user = requireAuth(ctx);
      if (user.artistId == null) {
        throw new Error("You need an artist profile first — create yours from your profile.");
      }
      const rows = await db.select().from(schema.artists).where(eq(schema.artists.id, user.artistId)).limit(1);
      const artist = rows[0];
      if (!artist) throw new Error("Your artist profile doesn't exist anymore.");
      if (artist.isFounder === 1) {
        throw new Error("Your money is already in your Stripe — the platform account is yours, there's nothing to cash out.");
      }
      if (!paymentsEnabled()) throw new Error("Payouts aren't on yet — Stripe isn't connected to the platform.");
      const accountId = artist.stripeConnectAccountId;
      if (!accountId) throw new Error("Connect Stripe first — tap Connect Stripe to get paid, finish the setup, then cash out.");
      const enabled = await refreshPayoutsEnabled(db, artist);
      if (!enabled) throw new Error("Finish your Stripe setup first — payouts turn on when Stripe has everything it needs from you.");

      // A cash-out already in flight owns its rows; never start a second
      // one over the top of it.
      const pending = await db
        .select()
        .from(schema.payouts)
        .where(and(eq(schema.payouts.artistId, artist.id), eq(schema.payouts.status, "pending")))
        .limit(1);
      if (pending.length > 0) throw new Error("A cash out is already on its way — give it a moment, then check again.");

      const owed = await loadOwedRows(db, artist.id);
      if (owed.owedCents <= 0) {
        throw new Error("There's nothing to cash out yet — your paid tips, boosts and shop sales land here.");
      }
      if (owed.owedCents < PAYOUT_MIN_CENTS) {
        throw new Error("Cash out starts at $1.00 — you're just under it, and the rest stays here waiting for you.");
      }

      const inserted = await db
        .insert(schema.payouts)
        .values({ artistId: artist.id, amountCents: owed.owedCents, status: "pending" })
        .returning({ id: schema.payouts.id });
      const payoutId = inserted[0]?.id;
      if (!payoutId) throw new Error("That cash out didn't start — try again.");

      // Claim the rows in one batch: every stamp is guarded on the row
      // still being unclaimed, so a row can only ever land in one
      // payout — a second cash out finds nothing left to take.
      const claims = [
        ...owed.tipRows.map((t) =>
          db.update(schema.tips).set({ payoutId }).where(and(eq(schema.tips.id, t.id), isNull(schema.tips.payoutId))),
        ),
        ...owed.boostRows.map((b) =>
          db.update(schema.boosts).set({ payoutId }).where(and(eq(schema.boosts.id, b.id), isNull(schema.boosts.payoutId))),
        ),
        ...owed.shopRows.map((o) =>
          db.update(schema.shopOrders).set({ payoutId }).where(and(eq(schema.shopOrders.id, o.id), isNull(schema.shopOrders.payoutId))),
        ),
      ];
      if (claims.length > 0) await db.batch(claims as unknown as Parameters<typeof db.batch>[0]);

      // What this payout actually owns now is the only safe amount to
      // send — recompute it from the claimed rows themselves.
      const claimedTipRows = await db.select().from(schema.tips).where(eq(schema.tips.payoutId, payoutId));
      const claimedBoostRows = await db.select().from(schema.boosts).where(eq(schema.boosts.payoutId, payoutId));
      const claimedShopRows = await db.select().from(schema.shopOrders).where(eq(schema.shopOrders.payoutId, payoutId));
      const claimedCents =
        claimedTipRows.reduce((sum, t) => sum + tipSplitForRow(t).artistShareCents, 0) +
        claimedBoostRows.reduce((sum, b) => sum + boostSplitForRow(b).hostShareCents, 0) +
        claimedShopRows.reduce((sum, o) => sum + shopSplitForRow(o).artistShareCents, 0);
      if (claimedCents <= 0) {
        await db.update(schema.payouts).set({ status: "failed" }).where(eq(schema.payouts.id, payoutId));
        throw new Error("There's nothing to cash out yet — your paid tips, boosts and shop sales land here.");
      }
      if (claimedCents !== owed.owedCents) {
        await db.update(schema.payouts).set({ amountCents: claimedCents }).where(eq(schema.payouts.id, payoutId));
      }

      try {
        const transferId = await createTransfer({ amountCents: claimedCents, destination: accountId, payoutId });
        await db
          .update(schema.payouts)
          .set({ status: "completed", stripeTransferId: transferId, completedAt: new Date() })
          .where(eq(schema.payouts.id, payoutId));
      } catch {
        // Stripe said no: the payout fails and every claim comes off,
        // so the same rows are owed again — never lost, never doubled.
        await db.update(schema.payouts).set({ status: "failed" }).where(eq(schema.payouts.id, payoutId));
        await db.update(schema.tips).set({ payoutId: null }).where(eq(schema.tips.payoutId, payoutId));
        await db.update(schema.boosts).set({ payoutId: null }).where(eq(schema.boosts.payoutId, payoutId));
        await db.update(schema.shopOrders).set({ payoutId: null }).where(eq(schema.shopOrders.payoutId, payoutId));
        throw new Error("Stripe couldn't send that cash out — nothing was taken, your money is still here. Try again in a bit.");
      }
      ctx.invalidateQueries();
      return { payoutId, amountCents: claimedCents, status: "completed" };
    },
  }),

  submitTrackToLive: defineAction({
    description: "Submits a track to a host's queue — live on the platform, or while the host is offline when the host takes offline submissions. Live submissions land in the live session's queue; offline ones queue up and join the live queue when the host next goes live on the platform. With stationId the song goes to that station's line; without it, the host's live show or primary station, as before. Hosts run their own rooms and decide what plays. The host's own queue cap and per-listener daily cap are enforced here.",
    request: z.object({
      hostArtistId: z.number().int().positive(),
      trackId: z.number().int().positive(),
      stationId: z.number().int().positive().nullable().optional(),
      // Ignored — the submitter name comes from the signed-in artist's
      // profile, never from typed text. Kept optional for old clients.
      submitterName: z.string().trim().max(60).optional(),
    }),
    response: z.object({ id: z.number(), queuedOffline: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const hostRows = await db.select().from(schema.artists).where(eq(schema.artists.id, args.hostArtistId)).limit(1);
      const host = hostRows[0];
      if (!host) throw new Error("That station doesn't exist anymore.");
      if (host.isHost !== 1 && host.isFounder !== 1) throw new Error("That artist isn't a host — only hosts take submissions.");
      let targetStation: StationRow | null = null;
      if (args.stationId != null) {
        const stRows = await db.select().from(schema.stations).where(eq(schema.stations.id, args.stationId)).limit(1);
        targetStation = stRows[0] ?? null;
        if (!targetStation || targetStation.hostArtistId !== args.hostArtistId) {
          throw new Error("That station doesn't exist anymore.");
        }
      }
      // Submissions are an artist sending their OWN public song: login
      // required, the track must belong to the caller, and a
      // profile-only song stays on the profile.
      const user = requireAuth(ctx);
      if (user.artistId == null) {
        throw new Error("You need an artist profile to submit a track — create yours from your profile first.");
      }
      const trackRows = await db.select().from(schema.tracks).where(eq(schema.tracks.id, args.trackId)).limit(1);
      const track = trackRows[0];
      if (!track) throw new Error("That track doesn't exist anymore.");
      if (track.artistId !== user.artistId) {
        throw new Error("You can only submit your own tracks to a station.");
      }
      if (track.profileOnly === 1) {
        throw new Error("That song is profile-only — flip it public before submitting it to a station.");
      }
      const submitterRows = await db.select().from(schema.artists).where(eq(schema.artists.id, user.artistId)).limit(1);
      const submitterName = submitterRows[0]?.name ?? user.displayName;
      await checkSubmissionLimits(ctx, host, submitterName, targetStation?.id);
      const session = await loadLiveSessionForHost(ctx, args.hostArtistId, targetStation?.id);
      if (session) {
        const existing = await db.select().from(schema.liveQueueItems).where(eq(schema.liveQueueItems.sessionId, session.id));
        const [row] = await db
          .insert(schema.liveQueueItems)
          .values({ sessionId: session.id, trackId: args.trackId, sortOrder: existing.length, played: 0, submittedBy: submitterName, isSubmission: 1 })
          .returning();
        if (!row) throw new Error("submitTrackToLive: insert returned no rows");
        ctx.invalidateQueries();
        return { id: row.id, queuedOffline: false };
      }
      // No live session — only hosts who opted in take submissions offline.
      if (host.acceptOfflineSubmissions !== 1) {
        throw new Error("That station isn't live on the platform right now — and this host doesn't take submissions while offline.");
      }
      const primary = targetStation ?? (await findPrimaryStation(db, args.hostArtistId));
      const [row] = await db
        .insert(schema.offlineSubmissions)
        .values({ hostArtistId: args.hostArtistId, stationId: primary?.id ?? null, trackId: args.trackId, submittedBy: submitterName, status: "pending" })
        .returning();
      if (!row) throw new Error("submitTrackToLive: insert returned no rows");
      ctx.invalidateQueries();
      return { id: row.id, queuedOffline: true };
    },
  }),

  requestSong: defineAction({
    description: "Sends a listener song request to a live station — the listener asks the host to play a song, either a track on the platform or a song they name by title and artist. Requests land on the host's request board; unlike artist submissions they do not auto-enter the live queue — the host picks them up and plays them. With stationId the request lands on that station's running show.",
    request: z.object({
      hostArtistId: z.number().int().positive(),
      stationId: z.number().int().positive().nullable().optional(),
      trackId: z.number().int().positive().nullable().default(null),
      requestedTitle: z.string().trim().max(120).default(""),
      requestedArtist: z.string().trim().max(120).default(""),
      requesterName: z.string().trim().min(1).max(60),
      message: z.string().trim().max(300).default(""),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const hostRows = await db.select().from(schema.artists).where(eq(schema.artists.id, args.hostArtistId)).limit(1);
      const host = hostRows[0];
      if (!host) throw new Error("That station doesn't exist anymore.");
      if (host.isLive !== 1) throw new Error("That station isn't live right now — requests open while the host is on air.");
      let trackId: number | null = null;
      let title = args.requestedTitle;
      let artistName = args.requestedArtist;
      if (args.trackId != null) {
        const trackRows = await db.select().from(schema.tracks).where(eq(schema.tracks.id, args.trackId)).limit(1);
        const track = trackRows[0];
        if (!track) throw new Error("That track doesn't exist anymore.");
        trackId = track.id;
        // Snapshot the title/artist so the request still reads right if the track is later removed.
        title = track.title;
        const ownerRows = await db.select().from(schema.artists).where(eq(schema.artists.id, track.artistId)).limit(1);
        artistName = ownerRows[0]?.name ?? "";
      }
      if (!title) throw new Error("Name the song you want to hear — pick a track on the platform or type the song title.");
      const session = await loadLiveSessionForHost(ctx, args.hostArtistId, args.stationId);
      const requesterName = await resolveListenerName(ctx, args.requesterName);
      const [row] = await db
        .insert(schema.songRequests)
        .values({
          hostArtistId: args.hostArtistId,
          sessionId: session ? session.id : null,
          trackId,
          requestedTitle: title,
          requestedArtist: artistName,
          requesterName,
          message: args.message,
          status: "pending",
        })
        .returning();
      if (!row) throw new Error("requestSong: insert returned no rows");
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  resolveSongRequest: defineAction({
    description: "Resolves a listener song request on a host's request board: 'played' marks it played, 'dismissed' passes on it, 'pending' puts it back on the board.",
    request: z.object({
      id: z.number().int().positive(),
      decision: z.enum(["played", "dismissed", "pending"]),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args): Promise<{ ok: boolean }> {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.songRequests).where(eq(schema.songRequests.id, args.id)).limit(1);
      if (rows.length === 0) throw new Error("That request doesn't exist anymore.");
      await requireHostOrCoHost(ctx, rows[0]!.hostArtistId);
      await db.update(schema.songRequests).set({ status: args.decision }).where(eq(schema.songRequests.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  playSongRequest: defineAction({
    description: "Plays a listener song request on a host's on-platform live station: if the request names a platform track it is added to the live queue and started right now, and the request is marked played. For a named song with no platform track, the request is simply marked played.",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ ok: z.boolean(), queued: z.boolean() }),
    async handler(ctx, args): Promise<{ ok: boolean; queued: boolean }> {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.songRequests).where(eq(schema.songRequests.id, args.id)).limit(1);
      const req = rows[0];
      if (!req) throw new Error("That request doesn't exist anymore.");
      await requireHostOrCoHost(ctx, req.hostArtistId);
      let queued = false;
      if (req.trackId != null) {
        // The request's own show first — with two stations live, the
        // song belongs in the room it was requested in.
        let session: typeof schema.liveSessions.$inferSelect | null = null;
        if (req.sessionId != null) {
          const sRows = await db.select().from(schema.liveSessions).where(eq(schema.liveSessions.id, req.sessionId)).limit(1);
          if (sRows[0]?.status === "live") session = sRows[0];
        }
        if (!session) session = await loadLiveSessionForHost(ctx, req.hostArtistId);
        if (session) {
          const existing = await db.select().from(schema.liveQueueItems).where(eq(schema.liveQueueItems.sessionId, session.id));
          const [item] = await db
            .insert(schema.liveQueueItems)
            .values({ sessionId: session.id, trackId: req.trackId, sortOrder: existing.length, played: 0, playCount: 1, submittedBy: req.requesterName, isSubmission: 0 })
            .returning();
          if (item) {
            await db
              .update(schema.liveSessions)
              .set({ currentQueueItemId: item.id, currentStartedAt: new Date() })
              .where(eq(schema.liveSessions.id, session.id));
            queued = true;
          }
        }
      }
      await db.update(schema.songRequests).set({ status: "played" }).where(eq(schema.songRequests.id, args.id));
      ctx.invalidateQueries();
      return { ok: true, queued };
    },
  }),

  postLiveChatMessage: defineAction({
    description: "Posts one message to a live station's chat — the chat running alongside an on-platform live session, visible to everyone tuned in. Signed-up members only (White, 2026-12-18: guests listen, vote in battles and rate FIRE/COLD free; posting needs an account).",
    request: z.object({
      sessionId: z.number().int().positive(),
      authorName: z.string().trim().min(1).max(60),
      body: z.string().trim().min(1).max(500),
      voterKey: z.string().trim().max(80).optional(),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      // Guests can tune in and read the chat, never post to it.
      if (!ctx.user) throw new Error("Log in first — live chat is for signed-up members. Listening, voting and rating stay free.");
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.liveSessions).where(eq(schema.liveSessions.id, args.sessionId)).limit(1);
      const session = rows[0];
      if (!session || session.status !== "live") throw new Error("That live session is over — the chat's closed.");
      const authorName = await resolveListenerName(ctx, args.authorName);
      // Rate limit per identity in this room, mirroring Community.
      const identity =
        callerIdentity(ctx, args.voterKey) ?? `name:${authorName.trim().toLowerCase()}`;
      const rateKey = `${args.sessionId}:${identity}`;
      const now = Date.now();
      const times = (liveChatPostTimes.get(rateKey) ?? []).filter(
        (t) => now - t < LIVE_CHAT_RATE_WINDOW_MS,
      );
      const last = times[times.length - 1];
      if (
        times.length >= LIVE_CHAT_RATE_LIMIT ||
        (last != null && now - last < LIVE_CHAT_MIN_GAP_MS)
      ) {
        throw new Error("Slow down a little — give the room a second between messages.");
      }
      times.push(now);
      liveChatPostTimes.set(rateKey, times);
      if (liveChatPostTimes.size > 10_000) {
        for (const [key, stamps] of liveChatPostTimes) {
          if (stamps.every((t) => now - t >= LIVE_CHAT_RATE_WINDOW_MS)) liveChatPostTimes.delete(key);
        }
      }
      const [row] = await db
        .insert(schema.liveChatMessages)
        .values({ sessionId: args.sessionId, authorName, body: args.body })
        .returning();
      if (!row) throw new Error("postLiveChatMessage: insert returned no rows");
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  deleteLiveChatMessage: defineAction({
    description: "Deletes one message from a live station's chat. Only the host of that session or the platform owner can remove chat messages.",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args): Promise<{ ok: boolean }> {
      const db = ctx.db<typeof schema>();
      const user = requireAuth(ctx);
      const rows = await db.select().from(schema.liveChatMessages).where(eq(schema.liveChatMessages.id, args.id)).limit(1);
      const message = rows[0];
      if (message) {
        const sessionRows = await db.select().from(schema.liveSessions).where(eq(schema.liveSessions.id, message.sessionId)).limit(1);
        const session = sessionRows[0];
        let allowed = session != null && user.artistId === session.hostArtistId;
        if (!allowed && user.artistId != null) {
          const artistRows = await db.select().from(schema.artists).where(eq(schema.artists.id, user.artistId)).limit(1);
          if (artistRows[0]?.isFounder === 1) allowed = true;
        }
        if (!allowed) {
          throw new Error("Only the host of this station or the platform owner can delete chat messages.");
        }
        await db
          .delete(schema.messageTranslations)
          .where(
            and(
              eq(schema.messageTranslations.kind, "live_chat"),
              eq(schema.messageTranslations.messageId, message.id),
            ),
          );
        await db.delete(schema.liveChatMessages).where(eq(schema.liveChatMessages.id, message.id));
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  tuneInLive: defineAction({
    description: "Counts one listener tuning in to a host's on-platform live session.",
    request: z.object({ sessionId: z.number().int().positive() }),
    response: z.object({ tunedInCount: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.liveSessions).where(eq(schema.liveSessions.id, args.sessionId)).limit(1);
      const session = rows[0];
      if (!session) throw new Error("That live session is over.");
      const tunedInCount = session.tunedInCount + 1;
      await db.update(schema.liveSessions).set({ tunedInCount }).where(eq(schema.liveSessions.id, args.sessionId));
      ctx.invalidateQueries();
      return { tunedInCount };
    },
  }),

  heartbeatLiveListener: defineAction({
    description: "Marks one listener as present in a live session right now — the room heartbeats this while tuned in, and it returns how many people are listening to that station at this moment.",
    request: z.object({
      sessionId: z.number().int().positive(),
      listenerKey: z.string().trim().min(1).max(80),
    }),
    response: z.object({ listeningNow: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.liveSessions).where(eq(schema.liveSessions.id, args.sessionId)).limit(1);
      const session = rows[0];
      if (!session || session.status !== "live") throw new Error("That live session is over.");
      const now = new Date();
      // Drop long-stale presence rows so the table stays the size of the room.
      await db.delete(schema.liveListeners).where(lt(schema.liveListeners.lastSeenAt, new Date(now.getTime() - LIVE_LISTENER_WINDOW_MS * 4)));
      const existing = await db
        .select()
        .from(schema.liveListeners)
        .where(and(eq(schema.liveListeners.sessionId, args.sessionId), eq(schema.liveListeners.listenerKey, args.listenerKey)))
        .limit(1);
      if (existing[0]) {
        await db.update(schema.liveListeners).set({ lastSeenAt: now }).where(eq(schema.liveListeners.id, existing[0].id));
      } else {
        await db.insert(schema.liveListeners).values({ sessionId: args.sessionId, listenerKey: args.listenerKey, lastSeenAt: now });
      }
      const present = await db
        .select()
        .from(schema.liveListeners)
        .where(and(eq(schema.liveListeners.sessionId, args.sessionId), gte(schema.liveListeners.lastSeenAt, new Date(now.getTime() - LIVE_LISTENER_WINDOW_MS))));
      // Track the show's peak simultaneous listeners for the results recap.
      if (present.length > session.peakListeners) {
        await db
          .update(schema.liveSessions)
          .set({ peakListeners: present.length })
          .where(eq(schema.liveSessions.id, args.sessionId));
      }
      return { listeningNow: present.length };
    },
  }),

  leaveLiveListener: defineAction({
    description: "Removes one listener's presence from a live session the moment they leave the room, so the listening-now count drops right away.",
    request: z.object({
      sessionId: z.number().int().positive(),
      listenerKey: z.string().trim().min(1).max(80),
    }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args): Promise<{ ok: true }> {
      const db = ctx.db<typeof schema>();
      await db
        .delete(schema.liveListeners)
        .where(and(eq(schema.liveListeners.sessionId, args.sessionId), eq(schema.liveListeners.listenerKey, args.listenerKey)));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  createPlaylist: defineAction({
    description: "Creates a personal playlist for a listener — their own collection of tracks they can build, play in order, and come back to.",
    request: z.object({
      ownerName: z.string().trim().min(1).max(60),
      title: z.string().trim().min(1).max(80),
      description: z.string().trim().max(300).default(""),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const ownerName = await resolveListenerName(ctx, args.ownerName);
      const [row] = await db
        .insert(schema.playlists)
        .values({ ownerName, title: args.title, description: args.description })
        .returning();
      if (!row) throw new Error("createPlaylist: insert returned no rows");
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  updatePlaylist: defineAction({
    description: "Renames a playlist or edits its description.",
    request: z.object({
      id: z.number().int().positive(),
      title: z.string().trim().min(1).max(80),
      description: z.string().trim().max(300).default(""),
      ownerName: z.string().trim().min(1).max(60),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args): Promise<{ ok: boolean }> {
      const db = ctx.db<typeof schema>();
      const ownerName = await resolveListenerName(ctx, args.ownerName);
      await requirePlaylistOwner(ctx, args.id, ownerName);
      await db.update(schema.playlists).set({ title: args.title, description: args.description }).where(eq(schema.playlists.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  deletePlaylist: defineAction({
    description: "Deletes a listener's playlist and removes all its track entries. The tracks themselves stay on the platform.",
    request: z.object({ id: z.number().int().positive(), ownerName: z.string().trim().min(1).max(60) }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args): Promise<{ ok: boolean }> {
      const db = ctx.db<typeof schema>();
      const ownerName = await resolveListenerName(ctx, args.ownerName);
      await requirePlaylistOwner(ctx, args.id, ownerName);
      await db.delete(schema.playlistTracks).where(eq(schema.playlistTracks.playlistId, args.id));
      await db.delete(schema.playlists).where(eq(schema.playlists.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  addTrackToPlaylist: defineAction({
    description: "Adds a track to a listener's playlist. Adding the same track twice does not duplicate it.",
    request: z.object({
      playlistId: z.number().int().positive(),
      trackId: z.number().int().positive(),
      ownerName: z.string().trim().min(1).max(60),
    }),
    response: z.object({ id: z.number(), alreadyIn: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const ownerName = await resolveListenerName(ctx, args.ownerName);
      await requirePlaylistOwner(ctx, args.playlistId, ownerName);
      const plRows = await db.select().from(schema.playlists).where(eq(schema.playlists.id, args.playlistId)).limit(1);
      if (plRows.length === 0) throw new Error("That playlist doesn't exist anymore.");
      const trackRows = await db.select().from(schema.tracks).where(eq(schema.tracks.id, args.trackId)).limit(1);
      if (trackRows.length === 0) throw new Error("That track doesn't exist anymore.");
      const existing = await db.select().from(schema.playlistTracks).where(eq(schema.playlistTracks.playlistId, args.playlistId));
      const dupe = existing.find((r) => r.trackId === args.trackId);
      if (dupe) return { id: dupe.id, alreadyIn: true };
      const [row] = await db
        .insert(schema.playlistTracks)
        .values({ playlistId: args.playlistId, trackId: args.trackId, sortOrder: existing.length })
        .returning();
      if (!row) throw new Error("addTrackToPlaylist: insert returned no rows");
      ctx.invalidateQueries();
      return { id: row.id, alreadyIn: false };
    },
  }),

  removeTrackFromPlaylist: defineAction({
    description: "Removes one track entry from a playlist by its playlist-track id.",
    request: z.object({ id: z.number().int().positive(), ownerName: z.string().trim().min(1).max(60) }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args): Promise<{ ok: boolean }> {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.playlistTracks).where(eq(schema.playlistTracks.id, args.id)).limit(1);
      const item = rows[0];
      if (item) {
        const ownerName = await resolveListenerName(ctx, args.ownerName);
        await requirePlaylistOwner(ctx, item.playlistId, ownerName);
      }
      await db.delete(schema.playlistTracks).where(eq(schema.playlistTracks.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  saveToLibrary: defineAction({
    description: "Saves a track to a listener's personal library — their saved songs collection. Saving the same track twice with the same name does not duplicate it.",
    request: z.object({
      listenerName: z.string().trim().min(1).max(60),
      trackId: z.number().int().positive(),
      // Per-browser id (logged-out savers only) — the save is bound to
      // it, so only this browser or the saving account can read it back.
      voterKey: z.string().trim().max(80).optional(),
    }),
    response: z.object({ id: z.number(), alreadySaved: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const trackRows = await db.select().from(schema.tracks).where(eq(schema.tracks.id, args.trackId)).limit(1);
      if (trackRows.length === 0) throw new Error("That track doesn't exist anymore.");
      const listenerName = await resolveListenerName(ctx, args.listenerName);
      const identity = callerIdentity(ctx, args.voterKey);
      const legacyNames = await legacyOwnedNames(ctx);
      const existing = await db.select().from(schema.librarySaves).where(eq(schema.librarySaves.trackId, args.trackId));
      const dupe = existing.find((r) => ownsListenerRow(identity, legacyNames, r.ownerKey, r.listenerName));
      if (dupe) return { id: dupe.id, alreadySaved: true };
      const [row] = await db
        .insert(schema.librarySaves)
        .values({ listenerName, ownerKey: identity, trackId: args.trackId })
        .returning();
      if (!row) throw new Error("saveToLibrary: insert returned no rows");
      ctx.invalidateQueries();
      return { id: row.id, alreadySaved: false };
    },
  }),

  removeFromLibrary: defineAction({
    description: "Removes a track from a listener's saved library.",
    request: z.object({
      listenerName: z.string().trim().min(1).max(60),
      trackId: z.number().int().positive(),
      voterKey: z.string().trim().max(80).optional(),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args): Promise<{ ok: boolean }> {
      const db = ctx.db<typeof schema>();
      await resolveListenerName(ctx, args.listenerName);
      const identity = callerIdentity(ctx, args.voterKey);
      const legacyNames = await legacyOwnedNames(ctx);
      const rows = await db.select().from(schema.librarySaves).where(eq(schema.librarySaves.trackId, args.trackId));
      const match = rows.find((r) => ownsListenerRow(identity, legacyNames, r.ownerKey, r.listenerName));
      if (match) await db.delete(schema.librarySaves).where(eq(schema.librarySaves.id, match.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  addToQueue: defineAction({
    description: "Adds a track to a listener's personal Up Next queue — what plays next for them. The queue is per listener name and plays in order.",
    request: z.object({
      listenerName: z.string().trim().min(1).max(60),
      trackId: z.number().int().positive(),
      // Per-browser id (logged-out listeners only) — the queue entry is
      // bound to it, so only this browser or the queueing account can
      // read it back.
      voterKey: z.string().trim().max(80).optional(),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const trackRows = await db.select().from(schema.tracks).where(eq(schema.tracks.id, args.trackId)).limit(1);
      if (trackRows.length === 0) throw new Error("That track doesn't exist anymore.");
      const listenerName = await resolveListenerName(ctx, args.listenerName);
      const identity = callerIdentity(ctx, args.voterKey);
      const legacyNames = await legacyOwnedNames(ctx);
      const existing = (await db.select().from(schema.listenerQueue)).filter((r) =>
        ownsListenerRow(identity, legacyNames, r.ownerKey, r.listenerName),
      );
      // Use max sortOrder + 1 so order stays stable even after removals
      const maxOrder = existing.reduce((m, r) => Math.max(m, r.sortOrder), -1);
      const [row] = await db
        .insert(schema.listenerQueue)
        .values({ listenerName, ownerKey: identity, trackId: args.trackId, sortOrder: maxOrder + 1 })
        .returning();
      if (!row) throw new Error("addToQueue: insert returned no rows");
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  removeFromQueue: defineAction({
    description: "Removes one item from a listener's Up Next queue by its queue id.",
    request: z.object({ id: z.number().int().positive(), listenerName: z.string().trim().min(1).max(60), voterKey: z.string().trim().max(80).optional() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args): Promise<{ ok: boolean }> {
      const db = ctx.db<typeof schema>();
      await resolveListenerName(ctx, args.listenerName);
      const identity = callerIdentity(ctx, args.voterKey);
      const legacyNames = await legacyOwnedNames(ctx);
      await requireQueueItemOwner(ctx, args.id, identity, legacyNames);
      await db.delete(schema.listenerQueue).where(eq(schema.listenerQueue.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  clearQueue: defineAction({
    description: "Clears a listener's whole Up Next queue.",
    request: z.object({ listenerName: z.string().trim().min(1).max(60), voterKey: z.string().trim().max(80).optional() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args): Promise<{ ok: boolean }> {
      const db = ctx.db<typeof schema>();
      await resolveListenerName(ctx, args.listenerName);
      const identity = callerIdentity(ctx, args.voterKey);
      const legacyNames = await legacyOwnedNames(ctx);
      const rows = await db.select().from(schema.listenerQueue);
      const mine = rows.filter((r) => ownsListenerRow(identity, legacyNames, r.ownerKey, r.listenerName));
      for (const r of mine) {
        await db.delete(schema.listenerQueue).where(eq(schema.listenerQueue.id, r.id));
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  moveQueueItem: defineAction({
    description: "Moves a queue item up or down one spot in a listener's Up Next queue.",
    request: z.object({
      id: z.number().int().positive(),
      direction: z.enum(["up", "down"]),
      listenerName: z.string().trim().min(1).max(60),
      voterKey: z.string().trim().max(80).optional(),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args): Promise<{ ok: boolean }> {
      const db = ctx.db<typeof schema>();
      await resolveListenerName(ctx, args.listenerName);
      const identity = callerIdentity(ctx, args.voterKey);
      const legacyNames = await legacyOwnedNames(ctx);
      const all = await db.select().from(schema.listenerQueue).orderBy(asc(schema.listenerQueue.sortOrder), asc(schema.listenerQueue.id));
      const mine = all.filter((r) => ownsListenerRow(identity, legacyNames, r.ownerKey, r.listenerName));
      const idx = mine.findIndex((r) => r.id === args.id);
      if (idx < 0) return { ok: true };
      const swapIdx = args.direction === "up" ? idx - 1 : idx + 1;
      if (swapIdx < 0 || swapIdx >= mine.length) return { ok: true };
      const a = mine[idx]!;
      const b = mine[swapIdx]!;
      await db.update(schema.listenerQueue).set({ sortOrder: b.sortOrder }).where(eq(schema.listenerQueue.id, a.id));
      await db.update(schema.listenerQueue).set({ sortOrder: a.sortOrder }).where(eq(schema.listenerQueue.id, b.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  queuePlaylist: defineAction({
    description: "Loads a whole playlist into a listener's Up Next queue — replaces the current queue with the playlist's tracks in order, so Play All works in one tap.",
    request: z.object({
      listenerName: z.string().trim().min(1).max(60),
      playlistId: z.number().int().positive(),
      voterKey: z.string().trim().max(80).optional(),
    }),
    response: z.object({ ok: z.boolean(), count: z.number() }),
    async handler(ctx, args): Promise<{ ok: boolean; count: number }> {
      const db = ctx.db<typeof schema>();
      const listenerName = await resolveListenerName(ctx, args.listenerName);
      const identity = callerIdentity(ctx, args.voterKey);
      const legacyNames = await legacyOwnedNames(ctx);
      const plRows = await db.select().from(schema.playlists).where(eq(schema.playlists.id, args.playlistId)).limit(1);
      if (plRows.length === 0) throw new Error("That playlist doesn't exist anymore.");
      const items = await db
        .select()
        .from(schema.playlistTracks)
        .where(eq(schema.playlistTracks.playlistId, args.playlistId))
        .orderBy(asc(schema.playlistTracks.sortOrder), asc(schema.playlistTracks.id));
      if (items.length === 0) throw new Error("That playlist is empty — add some tracks first.");
      // Clear existing queue for this listener
      const existingQueue = await db.select().from(schema.listenerQueue);
      const mine = existingQueue.filter((r) => ownsListenerRow(identity, legacyNames, r.ownerKey, r.listenerName));
      for (const r of mine) {
        await db.delete(schema.listenerQueue).where(eq(schema.listenerQueue.id, r.id));
      }
      for (let i = 0; i < items.length; i++) {
        const item = items[i]!;
        await db.insert(schema.listenerQueue).values({ listenerName, ownerKey: identity, trackId: item.trackId, sortOrder: i });
      }
      ctx.invalidateQueries();
      return { ok: true, count: items.length };
    },
  }),

  voteBattle: defineAction({
    description: "Casts a listener's vote in a Battle of the Songs matchup — tap the champion or the challenger, no name needed. Every voter — host, artist, listener or guest — must tick the human box first, and gets exactly ONE vote per matchup: the vote is tied to the account when logged in AND to the browser either way, so signing out or in can't buy a second vote. First side to 10 votes wins: the result and the crown are recorded (with the signed-in winner-backers named as Called It), the winner stays champion, and the next song in that category steps up as challenger in the same pass — a battle always runs.",
    request: z.object({
      battleId: z.number().int().positive(),
      trackId: z.number().int().positive(),
      // Per-browser id the client keeps in localStorage (logged-out voters
      // only — logged-in voters are tied to their account instead).
      voterKey: z.string().trim().min(1).max(80),
      // The human box (White, 2026-12-28): the client only sends the
      // vote after the voter ticks "I'm human"; the server refuses any
      // vote that arrives without it, from anyone.
      humanCheck: z.boolean(),
    }),
    response: z.object({
      ok: z.boolean(),
      alreadyVoted: z.boolean(),
      decided: z.boolean(),
      championVotes: z.number(),
      challengerVotes: z.number(),
      winnerTrackId: z.number().nullable(),
      winnerTitle: z.string(),
    }),
    async handler(ctx, args): Promise<{ ok: boolean; alreadyVoted: boolean; decided: boolean; championVotes: number; challengerVotes: number; winnerTrackId: number | null; winnerTitle: string }> {
      const db = ctx.db<typeof schema>();
      // Sync first so a vote never lands on a stale matchup (e.g. a song was
      // uploaded or removed since the page loaded).
      const allTracks = await db.select().from(schema.tracks);
      const allResultRows = await db.select().from(schema.battleResults);
      await syncBattles(db, allTracks, allResultRows);
      const battleRows = await db.select().from(schema.battles).where(eq(schema.battles.id, args.battleId)).limit(1);
      const battle = battleRows[0];
      if (!battle) throw new Error("That battle doesn't exist anymore.");
      if (battle.status !== "active" || battle.championTrackId == null || battle.challengerTrackId == null) {
        throw new Error("This category is waiting on another song before the next battle starts.");
      }
      const isChampion = args.trackId === battle.championTrackId;
      const isChallenger = args.trackId === battle.challengerTrackId;
      if (!isChampion && !isChallenger) throw new Error("That song isn't in this battle.");
      const trackRows = await db.select().from(schema.tracks);
      const championTrack = trackRows.find((t) => t.id === battle.championTrackId);
      const challengerTrack = trackRows.find((t) => t.id === battle.challengerTrackId);
      if (!championTrack || !challengerTrack) throw new Error("One of these songs was removed — reload to see the new matchup.");

      // One vote per person per matchup — host, artist, listener or
      // guest (White, 2026-12-28). The vote is tied to the account when
      // logged in, and to the browser either way — the browser key is
      // recorded on every vote so signing out (or in) on the same
      // browser can't buy a second vote. No name is asked for. The
      // display name is only recorded for logged-in voters, so their
      // votes still count toward their listener badges; anonymous
      // votes carry none.
      const identity = callerIdentity(ctx, args.voterKey);
      if (!identity) throw new Error("Vote again — your browser didn't send an id with it.");
      const browserKey = `anon:${args.voterKey.trim()}`;
      // The human box: no tick, no vote, whoever you are. A vote that
      // arrives unticked never came through the page — the watchdog
      // hears about it before the vote is refused.
      if (!args.humanCheck) {
        await flagBattleWatchdog(db, { battleId: battle.id, round: battle.round, kind: "no_human_box", voterKey: identity, browserKey });
        throw new Error("Tick the box that proves you're human, then vote.");
      }
      // White's rule: nobody votes on their own song. Signed-in identity is
      // authoritative — a guest voterKey can't bypass it. (A truly signed-out
      // browser carries no artist identity to check against.)
      const chosenTrack = isChampion ? championTrack : challengerTrack;
      if (ctx.user?.artistId != null && chosenTrack.artistId === ctx.user.artistId) {
        throw new Error("Your song — votes come from the room.");
      }
      const displayName = ctx.user ? ctx.user.displayName : "";
      const roundVotes = await db.select().from(schema.battleVotes).where(eq(schema.battleVotes.battleId, battle.id));
      const dupe = roundVotes.find((v) => {
        if (v.round !== battle.round) return false;
        if (v.voterKey === identity) return true;
        // Same browser, any sign-in state: the vote this browser already
        // cast counts, whichever identity it carried.
        if (v.browserKey !== "" && v.browserKey === browserKey) return true;
        // Votes cast before names came off still count: a logged-in voter
        // can't vote twice in a round they already voted in under their name.
        return (
          displayName !== "" &&
          v.voterName.trim().toLowerCase() === displayName.trim().toLowerCase()
        );
      });
      if (dupe) {
        // The vote itself is refused quietly, as always — but the
        // watchdog hears about the attempt (once per browser per
        // matchup per stretch, never a flood of rows).
        await flagBattleWatchdog(db, { battleId: battle.id, round: battle.round, kind: "repeat_vote", voterKey: identity, browserKey });
        return {
          ok: true,
          alreadyVoted: true,
          decided: false,
          championVotes: battle.championVotes,
          challengerVotes: battle.challengerVotes,
          winnerTrackId: null,
          winnerTitle: "",
        };
      }

      await db.insert(schema.battleVotes).values({
        battleId: battle.id,
        round: battle.round,
        trackId: args.trackId,
        voterName: displayName,
        voterKey: identity,
        browserKey,
      });
      const championVotes = battle.championVotes + (isChampion ? 1 : 0);
      const challengerVotes = battle.challengerVotes + (isChallenger ? 1 : 0);
      const myVotes = isChampion ? championVotes : challengerVotes;

      if (myVotes < BATTLE_VOTE_GOAL) {
        await db
          .update(schema.battles)
          .set(isChampion ? { championVotes } : { challengerVotes })
          .where(eq(schema.battles.id, battle.id));
        ctx.invalidateQueries();
        return { ok: true, alreadyVoted: false, decided: false, championVotes, challengerVotes, winnerTrackId: null, winnerTitle: "" };
      }

      // Decided — first to the goal wins. Record it (Battle History +
      // Crown Board, with the winner's "Called it" names snapshotted),
      // crown the winner, and bring in the next song in the category
      // as the new challenger — the next battle starts in this same
      // pass, so a category with songs to fight never sits idle.
      const winnerTrack = isChampion ? championTrack : challengerTrack;
      const loserTrack = isChampion ? challengerTrack : championTrack;
      const artistRows = await db.select().from(schema.artists);
      const artistNameOf = (artistId: number) => artistRows.find((a) => a.id === artistId)?.name ?? "Unknown artist";
      await recordBattleCrown(db, battle, winnerTrack, loserTrack, myVotes, isChampion ? challengerVotes : championVotes, artistNameOf);
      const allResults = await db.select().from(schema.battleResults);
      const genreTracks = trackRows.filter((t) => (t.genre || "Other") === battle.genre && t.battleOptIn === 1);
      const nextChallenger = pickBattleChallenger(genreTracks, winnerTrack.id, allResults.filter((r) => r.genre === battle.genre));
      await db
        .update(schema.battles)
        .set({
          championTrackId: winnerTrack.id,
          challengerTrackId: nextChallenger ? nextChallenger.id : null,
          championVotes: 0,
          challengerVotes: 0,
          round: battle.round + 1,
          status: nextChallenger ? "active" : "waiting",
        })
        .where(eq(schema.battles.id, battle.id));
      ctx.invalidateQueries();
      return {
        ok: true,
        alreadyVoted: false,
        decided: true,
        championVotes,
        challengerVotes,
        winnerTrackId: winnerTrack.id,
        winnerTitle: winnerTrack.title,
      };
    },
  }),

  removeFromBattle: defineAction({
    description:
      "Pulls a song out of its Battle of the Songs matchup. The song is marked out of battles so it never steps up as champion or challenger again, the matchup ends and is recorded in Battle History as ended (never a win), and the track itself stays on the platform. Challenger removed: the champion keeps the crown and the next song in the category steps up (or the matchup waits if none is left). Champion removed: the challenger does NOT auto-promote — both sides clear and the category has no champion until the next load re-forms the battle from the remaining songs, top song taking the crown by the normal rule.",
    request: z.object({
      battleId: z.number().int().positive(),
      trackId: z.number().int().positive(),
    }),
    response: z.object({
      ok: z.boolean(),
      role: z.enum(["champion", "challenger"]),
      removedTitle: z.string(),
    }),
    async handler(ctx, args): Promise<{ ok: boolean; role: "champion" | "challenger"; removedTitle: string }> {
      const db = ctx.db<typeof schema>();
      await requireOwnTrack(ctx, args.trackId);
      // Sync first so the removal lands on the current matchup (e.g. a song
      // was uploaded or removed since the page loaded).
      const allTracks = await db.select().from(schema.tracks);
      const allResultRows = await db.select().from(schema.battleResults);
      await syncBattles(db, allTracks, allResultRows);
      const battleRows = await db.select().from(schema.battles).where(eq(schema.battles.id, args.battleId)).limit(1);
      const battle = battleRows[0];
      if (!battle) throw new Error("That battle doesn't exist anymore.");
      const isChampion = args.trackId === battle.championTrackId;
      const isChallenger = args.trackId === battle.challengerTrackId;
      if (!isChampion && !isChallenger) throw new Error("That song isn't in this battle.");
      const trackRows = await db.select().from(schema.tracks);
      const removedTrack = trackRows.find((t) => t.id === args.trackId);
      if (!removedTrack) throw new Error("That song isn't on the platform anymore.");
      const otherTrack = isChampion
        ? trackRows.find((t) => t.id === battle.challengerTrackId)
        : trackRows.find((t) => t.id === battle.championTrackId);
      const artistRows = await db.select().from(schema.artists);
      const artistNameOf = (artistId: number) => artistRows.find((a) => a.id === artistId)?.name ?? "Unknown artist";

      // Mark the song out of battles, record the ended matchup, and end
      // it — shared with the Battles toggle (see withdrawTrackFromBattle).
      await withdrawTrackFromBattle(db, battle, removedTrack, otherTrack, artistNameOf, isChampion);
      ctx.invalidateQueries();
      return { ok: true, role: isChampion ? "champion" : "challenger", removedTitle: removedTrack.title };
    },
  }),

  setTrackBattleOptIn: defineAction({
    description: "Turns battles on or off for one song. Only the track's owner can change it. On: the song becomes battle-eligible and can step up as champion or challenger. Off: the song is pulled out of any matchup it is in, exactly like Remove from battle — the matchup ends, it is recorded as ended (never a win), and nobody auto-promotes.",
    request: z.object({
      trackId: z.number().int().positive(),
      battleOptIn: z.boolean(),
    }),
    response: z.object({
      ok: z.boolean(),
      battleOptIn: z.boolean(),
      removedFromBattle: z.boolean(),
    }),
    async handler(ctx, args): Promise<{ ok: boolean; battleOptIn: boolean; removedFromBattle: boolean }> {
      const db = ctx.db<typeof schema>();
      await requireOwnTrack(ctx, args.trackId);
      const trackRows = await db.select().from(schema.tracks);
      const track = trackRows.find((t) => t.id === args.trackId);
      if (!track) throw new Error("That song isn't on the platform anymore.");
      if (!args.battleOptIn) {
        // Sync first so the toggle lands on the current matchup, then pull
        // the song out of it if it is fighting — same ending as Remove
        // from battle. Not in a battle: just flip the flags.
        const allResultRows = await db.select().from(schema.battleResults);
        await syncBattles(db, trackRows, allResultRows);
        const battleRows = await db.select().from(schema.battles);
        const battle = battleRows.find((b) => b.championTrackId === args.trackId || b.challengerTrackId === args.trackId) ?? null;
        if (battle) {
          const isChampion = battle.championTrackId === args.trackId;
          const otherTrack = isChampion
            ? trackRows.find((t) => t.id === battle.challengerTrackId)
            : trackRows.find((t) => t.id === battle.championTrackId);
          const artistRows = await db.select().from(schema.artists);
          const artistNameOf = (artistId: number) => artistRows.find((a) => a.id === artistId)?.name ?? "Unknown artist";
          await withdrawTrackFromBattle(db, battle, track, otherTrack, artistNameOf, isChampion);
          ctx.invalidateQueries();
          return { ok: true, battleOptIn: false, removedFromBattle: true };
        }
        await db.update(schema.tracks).set({ battleOptIn: 0, battleOptOut: 1 }).where(eq(schema.tracks.id, args.trackId));
        ctx.invalidateQueries();
        return { ok: true, battleOptIn: false, removedFromBattle: false };
      }
      await db.update(schema.tracks).set({ battleOptIn: 1, battleOptOut: 0 }).where(eq(schema.tracks.id, args.trackId));
      ctx.invalidateQueries();
      return { ok: true, battleOptIn: true, removedFromBattle: false };
    },
  }),

  // Artist-to-artist direct messages. Private one-on-one talk between two
  // artist profiles: only the two participants can ever read a thread —
  // the founder gets no special access — and nothing here rides
  // getPlatform, charts, badges or any public payload. The sender is
  // always the caller's own artist, taken from the session.
  sendDirectMessage: defineAction({
    description: "Sends a private direct message from the caller's own artist profile to another artist. The sender always comes from the logged-in account — it can never be spoofed. Only the two artists in the conversation can read it.",
    request: z.object({
      recipientArtistId: z.number().int().positive(),
      body: z.string().trim().min(1).max(DM_MAX_BODY_CHARS),
    }),
    response: z.object({ message: directMessageOut }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const senderArtistId = requireOwnArtistId(ctx);
      if (args.recipientArtistId === senderArtistId) {
        throw new Error("You can't message yourself — pick another artist.");
      }
      const recipientRows = await db.select().from(schema.artists).where(eq(schema.artists.id, args.recipientArtistId)).limit(1);
      if (!recipientRows[0]) throw new Error("That artist doesn't exist anymore.");
      // Rate limit: one artist can only send so many messages a minute,
      // so nobody can flood another artist's inbox.
      const windowStart = new Date(Date.now() - DM_RATE_WINDOW_MS);
      const recent = await db
        .select({ id: schema.directMessages.id })
        .from(schema.directMessages)
        .where(and(eq(schema.directMessages.senderArtistId, senderArtistId), gte(schema.directMessages.createdAt, windowStart)));
      if (recent.length >= DM_RATE_LIMIT) {
        throw new Error("You're sending messages too fast — give it a minute and try again.");
      }
      const [row] = await db
        .insert(schema.directMessages)
        .values({ senderArtistId, recipientArtistId: args.recipientArtistId, body: args.body })
        .returning();
      if (!row) throw new Error("sendDirectMessage: insert returned no rows");
      return {
        message: {
          id: row.id,
          senderArtistId: row.senderArtistId,
          recipientArtistId: row.recipientArtistId,
          body: row.body,
          createdAt: row.createdAt.toISOString(),
          readAt: row.readAt ? row.readAt.toISOString() : null,
        },
      };
    },
  }),

  getDirectMessages: defineAction({
    description: "Lists the caller's own direct-message conversations — one row per artist they've talked with, newest first, with the last message and how many are unread — plus their total unread count. Only ever the caller's own inbox.",
    request: z.object({}),
    response: z.object({
      conversations: z.array(directMessageConversationOut),
      totalUnread: z.number(),
    }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const myArtistId = requireOwnArtistId(ctx);
      const rows = await db
        .select()
        .from(schema.directMessages)
        .where(or(eq(schema.directMessages.senderArtistId, myArtistId), eq(schema.directMessages.recipientArtistId, myArtistId)))
        .orderBy(desc(schema.directMessages.id));
      const byCounterpart = new Map<number, { last: (typeof rows)[number]; unreadCount: number }>();
      let totalUnread = 0;
      for (const row of rows) {
        const counterpartId = row.senderArtistId === myArtistId ? row.recipientArtistId : row.senderArtistId;
        let entry = byCounterpart.get(counterpartId);
        if (!entry) {
          // Rows come back newest first, so the first row seen for a
          // counterpart is that conversation's last message.
          entry = { last: row, unreadCount: 0 };
          byCounterpart.set(counterpartId, entry);
        }
        if (row.recipientArtistId === myArtistId && row.readAt == null) {
          entry.unreadCount += 1;
          totalUnread += 1;
        }
      }
      const counterpartIds = [...byCounterpart.keys()];
      const artistRows = counterpartIds.length > 0
        ? await db.select().from(schema.artists).where(inArray(schema.artists.id, counterpartIds))
        : [];
      const conversations = [];
      for (const [artistId, entry] of byCounterpart) {
        const artist = artistRows.find((a) => a.id === artistId);
        conversations.push({
          artistId,
          artistName: artist?.name ?? "Unknown artist",
          avatarUrl: artist?.avatarBlobKey ? await ctx.blobs.getUrl(artist.avatarBlobKey) : null,
          lastMessageBody: entry.last.body,
          lastMessageAt: entry.last.createdAt.toISOString(),
          lastMessageFromMe: entry.last.senderArtistId === myArtistId,
          unreadCount: entry.unreadCount,
        });
      }
      conversations.sort((a, b) => b.lastMessageAt.localeCompare(a.lastMessageAt));
      return { conversations, totalUnread };
    },
  }),

  getDirectMessageThread: defineAction({
    description: "Returns the private thread between the caller's artist and one other artist — the latest messages, oldest first — and marks the messages they sent the caller as read. Only the two participants can read it; anyone else gets their own (empty) thread with that artist, never this one.",
    request: z.object({
      artistId: z.number().int().positive(),
    }),
    response: z.object({
      artistId: z.number(),
      artistName: z.string(),
      avatarUrl: z.string().nullable(),
      messages: z.array(directMessageOut),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const myArtistId = requireOwnArtistId(ctx);
      const artistRows = await db.select().from(schema.artists).where(eq(schema.artists.id, args.artistId)).limit(1);
      const artist = artistRows[0];
      if (!artist) throw new Error("That artist doesn't exist anymore.");
      // Opening the thread reads it: everything they sent me that I
      // hadn't seen is seen now.
      await db
        .update(schema.directMessages)
        .set({ readAt: new Date() })
        .where(
          and(
            eq(schema.directMessages.senderArtistId, args.artistId),
            eq(schema.directMessages.recipientArtistId, myArtistId),
            isNull(schema.directMessages.readAt),
          ),
        );
      const rows = await db
        .select()
        .from(schema.directMessages)
        .where(
          or(
            and(eq(schema.directMessages.senderArtistId, myArtistId), eq(schema.directMessages.recipientArtistId, args.artistId)),
            and(eq(schema.directMessages.senderArtistId, args.artistId), eq(schema.directMessages.recipientArtistId, myArtistId)),
          ),
        )
        .orderBy(desc(schema.directMessages.id))
        .limit(DM_THREAD_LIMIT);
      const messages = rows
        .reverse()
        .map((row) => ({
          id: row.id,
          senderArtistId: row.senderArtistId,
          recipientArtistId: row.recipientArtistId,
          body: row.body,
          createdAt: row.createdAt.toISOString(),
          readAt: row.readAt ? row.readAt.toISOString() : null,
        }));
      return {
        artistId: artist.id,
        artistName: artist.name,
        avatarUrl: artist.avatarBlobKey ? await ctx.blobs.getUrl(artist.avatarBlobKey) : null,
        messages,
      };
    },
  }),

  // Auto-translate for live chat, DMs and comments. The client sends only
  // message ids — bodies are loaded server-side, so this can never be
  // used as a free translation proxy for arbitrary text. A null
  // translatedBody means "show the original untouched": already in the
  // reader's language, nothing to translate, provider unavailable, rate
  // limited, or (for DMs) not the caller's conversation. One entry per
  // requested item, same order; a single bad item never fails the batch.
  translateMessages: defineAction({
    description: "Translates live-chat messages, direct messages, comments and community-room messages into the reader's language (en/es/pt/fr/de) by message id. Bodies are loaded server-side; results are cached per message and language. A null translatedBody means show the original. DM translations are only returned to the two artists in that conversation.",
    request: z.object({
      targetLang: z.enum(["en", "es", "pt", "fr", "de"]),
      items: z
        .array(
          z.object({
            kind: z.enum(["live_chat", "dm", "comment", "community"]),
            id: z.number().int().positive(),
          }),
        )
        .min(1)
        .max(80),
    }),
    response: z.object({
      translations: z.array(
        z.object({
          kind: z.string(),
          id: z.number(),
          sourceLang: z.string().nullable(),
          translatedBody: z.string().nullable(),
        }),
      ),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const target = args.targetLang;
      type Kind = (typeof args.items)[number]["kind"];
      type Entry = { kind: Kind; id: number; sourceLang: string | null; translatedBody: string | null };
      const keyOf = (kind: Kind, id: number) => `${kind}:${id}`;
      const results = new Map<string, Entry>();
      const blank = (kind: Kind, id: number): Entry => ({ kind, id, sourceLang: null, translatedBody: null });

      // Dedupe for the work; the response still mirrors the request 1:1.
      const uniqueItems = [...new Map(args.items.map((item) => [keyOf(item.kind, item.id), item])).values()];
      const idsOf = (kind: Kind) => uniqueItems.filter((i) => i.kind === kind).map((i) => i.id);

      // Load bodies server-side. Chat and comments are public; a DM is
      // only translatable for its sender or recipient — anyone else gets
      // the same blank entry as a nonexistent message, so this endpoint
      // is never an oracle for private threads.
      const bodies = new Map<string, string>();
      const chatIds = idsOf("live_chat");
      if (chatIds.length > 0) {
        const rows = await db
          .select({ id: schema.liveChatMessages.id, body: schema.liveChatMessages.body })
          .from(schema.liveChatMessages)
          .where(inArray(schema.liveChatMessages.id, chatIds));
        for (const row of rows) bodies.set(keyOf("live_chat", row.id), row.body);
      }
      const commentIds = idsOf("comment");
      if (commentIds.length > 0) {
        const rows = await db
          .select({ id: schema.comments.id, body: schema.comments.body })
          .from(schema.comments)
          .where(inArray(schema.comments.id, commentIds));
        for (const row of rows) bodies.set(keyOf("comment", row.id), row.body);
      }
      const communityIds = idsOf("community");
      if (communityIds.length > 0) {
        // Community messages are public — but a deleted message's words
        // never translate or leak again.
        const rows = await db
          .select({ id: schema.communityMessages.id, body: schema.communityMessages.body })
          .from(schema.communityMessages)
          .where(and(inArray(schema.communityMessages.id, communityIds), isNull(schema.communityMessages.deletedAt)));
        for (const row of rows) bodies.set(keyOf("community", row.id), row.body);
      }
      const dmIds = idsOf("dm");
      if (dmIds.length > 0) {
        const myArtistId = ctx.user?.artistId ?? null;
        const rows = await db.select().from(schema.directMessages).where(inArray(schema.directMessages.id, dmIds));
        for (const row of rows) {
          if (myArtistId != null && (row.senderArtistId === myArtistId || row.recipientArtistId === myArtistId)) {
            bodies.set(keyOf("dm", row.id), row.body);
          }
        }
      }

      // Missing or not permitted: blank entry, never cached, never leaked.
      const permitted = uniqueItems.filter((item) => bodies.has(keyOf(item.kind, item.id)));
      for (const item of uniqueItems) {
        if (!bodies.has(keyOf(item.kind, item.id))) results.set(keyOf(item.kind, item.id), blank(item.kind, item.id));
      }

      // Cache first: one query for every permitted item at this language.
      const misses: typeof permitted = [];
      if (permitted.length > 0) {
        const cached = await db
          .select()
          .from(schema.messageTranslations)
          .where(
            and(
              eq(schema.messageTranslations.targetLang, target),
              inArray(
                schema.messageTranslations.messageId,
                permitted.map((i) => i.id),
              ),
            ),
          );
        const cachedByKey = new Map(cached.map((row) => [keyOf(row.kind, row.messageId), row]));
        for (const item of permitted) {
          const row = cachedByKey.get(keyOf(item.kind, item.id));
          if (row) {
            results.set(keyOf(item.kind, item.id), {
              kind: item.kind,
              id: item.id,
              sourceLang: row.sourceLang,
              translatedBody: row.translatedBody,
            });
          } else {
            misses.push(item);
          }
        }
      }

      // Cache misses: detect, translate through the provider chain, store.
      // Negative rows (already in the reader's language / nothing to
      // translate) are stored too so polling never re-detects them.
      // Provider failures and rate-limit refusals are NOT stored — the
      // original shows now and a later poll can succeed.
      const identity = ctx.user?.id != null ? `user:${ctx.user.id}` : "guest";
      const rowsToStore: Array<{
        kind: Kind;
        messageId: number;
        targetLang: string;
        sourceLang: string | null;
        translatedBody: string | null;
      }> = [];

      const processMiss = async (item: (typeof misses)[number]): Promise<void> => {
        const key = keyOf(item.kind, item.id);
        const body = bodies.get(key) ?? "";
        try {
          if (!hasLetters(body)) {
            rowsToStore.push({ kind: item.kind, messageId: item.id, targetLang: target, sourceLang: target, translatedBody: null });
            results.set(key, { kind: item.kind, id: item.id, sourceLang: target, translatedBody: null });
            return;
          }
          const detected = detectLang(body);
          if (detected === target) {
            rowsToStore.push({ kind: item.kind, messageId: item.id, targetLang: target, sourceLang: target, translatedBody: null });
            results.set(key, { kind: item.kind, id: item.id, sourceLang: target, translatedBody: null });
            return;
          }
          const failureKey = `${key}:${target}`;
          if ((translateFailureUntil.get(failureKey) ?? 0) > Date.now()) {
            results.set(key, { kind: item.kind, id: item.id, sourceLang: detected, translatedBody: null });
            return;
          }
          if (!takeTranslateSlot(identity)) {
            results.set(key, { kind: item.kind, id: item.id, sourceLang: detected, translatedBody: null });
            return;
          }
          const translated = await translateText(body, detected, target);
          if (!translated) {
            translateFailureUntil.set(failureKey, Date.now() + TRANSLATE_FAILURE_TTL_MS);
            if (translateFailureUntil.size > 1000) {
              const now = Date.now();
              for (const [k, until] of translateFailureUntil) {
                if (until <= now) translateFailureUntil.delete(k);
              }
            }
            results.set(key, { kind: item.kind, id: item.id, sourceLang: detected, translatedBody: null });
            return;
          }
          // Provider says it was already in the reader's language.
          if (translated.translated === body && translated.sourceLang === target) {
            rowsToStore.push({ kind: item.kind, messageId: item.id, targetLang: target, sourceLang: target, translatedBody: null });
            results.set(key, { kind: item.kind, id: item.id, sourceLang: target, translatedBody: null });
            return;
          }
          rowsToStore.push({
            kind: item.kind,
            messageId: item.id,
            targetLang: target,
            sourceLang: translated.sourceLang,
            translatedBody: translated.translated,
          });
          results.set(key, {
            kind: item.kind,
            id: item.id,
            sourceLang: translated.sourceLang,
            translatedBody: translated.translated,
          });
        } catch {
          results.set(key, blank(item.kind, item.id));
        }
      };

      const queue = [...misses];
      await Promise.all(
        Array.from({ length: Math.min(TRANSLATE_CONCURRENCY, queue.length) }, async () => {
          for (let item = queue.shift(); item; item = queue.shift()) {
            await processMiss(item);
          }
        }),
      );

      if (rowsToStore.length > 0) {
        try {
          await db.insert(schema.messageTranslations).values(rowsToStore).onConflictDoNothing();
        } catch {
          // A racing poll may have stored some of these first; the
          // translations in this response are still good either way.
        }
      }

      return {
        translations: args.items.map(
          (item) => results.get(keyOf(item.kind, item.id)) ?? blank(item.kind, item.id),
        ),
      };
    },
  }),

  // The Community Room (White's order, 2026-12-15): one open chatroom
  // for the whole platform at the top of the Community tab. Guests read;
  // signed-in artists post under their artist name. History persists,
  // auto-translate rides the same system as live chat, reports land in
  // the founder's Review queue. This is NOT the shelved talk-rooms
  // blueprint — one room, everybody in.
  getCommunityRoom: defineAction({
    description: "Loads the Community Room: the founder's pinned welcome, the latest messages (or an older page with beforeId), how many people are in the room right now, and the signed-in artist's unread count. Guests can read; posting needs an artist account. Passing presenceKey heartbeats this browser as present.",
    request: z.object({
      beforeId: z.number().int().positive().optional(),
      presenceKey: z.string().trim().min(1).max(80).optional(),
    }),
    response: z.object({
      pin: z.object({ body: z.string(), isDefault: z.boolean() }),
      messages: z.array(communityMessageOut),
      hasOlder: z.boolean(),
      presenceCount: z.number(),
      unreadCount: z.number(),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const now = new Date();
      if (args.presenceKey) {
        await db
          .delete(schema.communityPresence)
          .where(lt(schema.communityPresence.lastSeenAt, new Date(now.getTime() - COMMUNITY_PRESENCE_WINDOW_MS * 4)));
        const existing = await db
          .select()
          .from(schema.communityPresence)
          .where(eq(schema.communityPresence.presenceKey, args.presenceKey))
          .limit(1);
        if (existing[0]) {
          await db
            .update(schema.communityPresence)
            .set({ lastSeenAt: now })
            .where(eq(schema.communityPresence.id, existing[0].id));
        } else {
          await db.insert(schema.communityPresence).values({ presenceKey: args.presenceKey, lastSeenAt: now });
        }
      }
      const present = await db
        .select({ id: schema.communityPresence.id })
        .from(schema.communityPresence)
        .where(gte(schema.communityPresence.lastSeenAt, new Date(now.getTime() - COMMUNITY_PRESENCE_WINDOW_MS)));

      const pinRows = await db.select().from(schema.communityPin).limit(1);
      const pin = pinRows[0]
        ? { body: pinRows[0].body, isDefault: false }
        : { body: COMMUNITY_DEFAULT_PIN, isDefault: true };

      const rows = await db
        .select()
        .from(schema.communityMessages)
        .where(args.beforeId ? lt(schema.communityMessages.id, args.beforeId) : undefined)
        .orderBy(desc(schema.communityMessages.id))
        .limit(COMMUNITY_PAGE_SIZE + 1);
      const hasOlder = rows.length > COMMUNITY_PAGE_SIZE;
      const page = rows.slice(0, COMMUNITY_PAGE_SIZE).reverse();

      const artistIds = [...new Set(page.map((m) => m.artistId))];
      const artistRows = artistIds.length
        ? await db.select().from(schema.artists).where(inArray(schema.artists.id, artistIds))
        : [];
      const artistById = new Map(artistRows.map((a) => [a.id, a]));
      const premiumRows = artistIds.length
        ? await db.select().from(schema.premiumSubscriptions).where(inArray(schema.premiumSubscriptions.artistId, artistIds))
        : [];
      const giftRows = artistIds.length
        ? await db.select().from(schema.founderGrants).where(inArray(schema.founderGrants.artistId, artistIds))
        : [];
      const premiumByArtist = premiumKindsByArtist(premiumRows, giftRows);
      // Reel posts: the video is the reel's own blob, served only
      // while the owner's shelf is active. A lapsed shelf (or a reel
      // that no longer exists) reads as a removed post — and comes
      // back on its own when the shelf renews, since nothing here is
      // written to the message row.
      const pageReelIds = [...new Set(page.map((m) => m.reelId).filter((id): id is number => id != null))];
      const pageReels = pageReelIds.length
        ? await db.select().from(schema.reels).where(inArray(schema.reels.id, pageReelIds))
        : [];
      const reelById = new Map(pageReels.map((r) => [r.id, r]));
      const shelfLiveIds = pageReels.length ? await activeShelfArtistIds(db) : new Set<number>();
      const messages = [];
      for (const m of page) {
        const artist = artistById.get(m.artistId);
        const reelRow = m.reelId != null ? reelById.get(m.reelId) : undefined;
        const reelVisible = reelRow != null && shelfLiveIds.has(reelRow.artistId);
        const deleted = m.deletedAt != null || (m.reelId != null && !reelVisible);
        messages.push({
          id: m.id,
          artistId: m.artistId,
          artistName: artist?.name ?? "Unknown artist",
          avatarUrl: artist?.avatarBlobKey ? await ctx.blobs.getUrl(artist.avatarBlobKey) : null,
          isFounder: artist?.isFounder === 1,
          isHost: artist?.isHost === 1 || artist?.isFounder === 1,
          isVerified: (premiumByArtist.get(m.artistId)?.size ?? 0) > 0,
          body: deleted ? "" : m.body,
          reel: reelVisible && reelRow
            ? {
                id: reelRow.id,
                videoUrl: (await ctx.blobs.getUrl(reelRow.videoBlobKey)) ?? "",
                durationSec: reelRow.durationSec,
              }
            : null,
          deleted,
          createdAt: m.createdAt.toISOString(),
        });
      }

      let unreadCount = 0;
      const myArtistId = ctx.user?.artistId ?? null;
      if (myArtistId != null) {
        const readRows = await db
          .select()
          .from(schema.communityReads)
          .where(eq(schema.communityReads.artistId, myArtistId))
          .limit(1);
        if (readRows[0]) {
          const unreadRows = await db
            .select({ id: schema.communityMessages.id })
            .from(schema.communityMessages)
            .where(
              and(
                gt(schema.communityMessages.id, readRows[0].lastReadMessageId),
                ne(schema.communityMessages.artistId, myArtistId),
                isNull(schema.communityMessages.deletedAt),
              ),
            );
          unreadCount = unreadRows.length;
        }
      }

      return { pin, messages, hasOlder, presenceCount: present.length, unreadCount };
    },
  }),

  postCommunityMessage: defineAction({
    description: "Posts one message to the Community Room under the signed-in artist's name. Guests read only — posting needs an artist account, so every word has a name on it.",
    request: z.object({ body: z.string().trim().min(1).max(COMMUNITY_MAX_BODY_CHARS) }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const myArtistId = requireOwnArtistId(ctx);
      const now = Date.now();
      const recent = await db
        .select()
        .from(schema.communityMessages)
        .where(
          and(
            eq(schema.communityMessages.artistId, myArtistId),
            gte(schema.communityMessages.createdAt, new Date(now - COMMUNITY_RATE_WINDOW_MS)),
          ),
        )
        .orderBy(desc(schema.communityMessages.id));
      const last = recent[0];
      if (last && now - last.createdAt.getTime() < COMMUNITY_MIN_GAP_MS) {
        throw new Error("Easy — give the room a breath between messages.");
      }
      if (recent.length >= COMMUNITY_RATE_LIMIT) {
        throw new Error("That's a lot of messages in a minute — give the room a breath.");
      }
      const [row] = await db
        .insert(schema.communityMessages)
        .values({ artistId: myArtistId, body: args.body })
        .returning();
      if (!row) throw new Error("postCommunityMessage: insert returned no rows");
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  deleteCommunityMessage: defineAction({
    description: "Removes one Community Room message. The artist who wrote it can delete it, and so can the founder. The words are gone for good; a tombstone stays in the thread.",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args): Promise<{ ok: boolean }> {
      const db = ctx.db<typeof schema>();
      const myArtistId = requireOwnArtistId(ctx);
      const rows = await db
        .select()
        .from(schema.communityMessages)
        .where(eq(schema.communityMessages.id, args.id))
        .limit(1);
      const message = rows[0];
      if (!message || message.deletedAt) return { ok: true };
      let allowed = message.artistId === myArtistId;
      if (!allowed) {
        const me = await db.select().from(schema.artists).where(eq(schema.artists.id, myArtistId)).limit(1);
        if (me[0]?.isFounder === 1) allowed = true;
      }
      if (!allowed) {
        throw new Error("That's not your message to delete — only the artist who wrote it or the founder can remove it.");
      }
      await db
        .update(schema.communityMessages)
        .set({ deletedAt: new Date() })
        .where(eq(schema.communityMessages.id, args.id));
      await db
        .delete(schema.messageTranslations)
        .where(
          and(
            eq(schema.messageTranslations.kind, "community"),
            eq(schema.messageTranslations.messageId, args.id),
          ),
        );
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  reportCommunityMessage: defineAction({
    description: "Files a report on a Community Room message into the founder's Review queue. Signed-in artists only, and never on your own message.",
    request: z.object({
      messageId: z.number().int().positive(),
      reason: z.enum(["harassment", "spam", "other"]),
      details: z.string().trim().max(400).default(""),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const myArtistId = requireOwnArtistId(ctx);
      const rows = await db
        .select()
        .from(schema.communityMessages)
        .where(eq(schema.communityMessages.id, args.messageId))
        .limit(1);
      const message = rows[0];
      if (!message || message.deletedAt) throw new Error("That message doesn't exist anymore.");
      if (message.artistId === myArtistId) {
        throw new Error("That's your own message — you can delete it instead.");
      }
      const existing = await db
        .select()
        .from(schema.communityReports)
        .where(
          and(
            eq(schema.communityReports.messageId, args.messageId),
            eq(schema.communityReports.reporterArtistId, myArtistId),
            eq(schema.communityReports.status, "pending"),
          ),
        )
        .limit(1);
      if (existing[0]) return { id: existing[0].id };
      const me = await db.select().from(schema.artists).where(eq(schema.artists.id, myArtistId)).limit(1);
      const [row] = await db
        .insert(schema.communityReports)
        .values({
          messageId: args.messageId,
          reporterArtistId: myArtistId,
          reporterName: me[0]?.name ?? ctx.user?.displayName ?? "",
          reason: args.reason,
          details: args.details,
        })
        .returning();
      if (!row) throw new Error("reportCommunityMessage: insert returned no rows");
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  resolveCommunityReport: defineAction({
    description: "Resolves a community-message report in the founder's Review queue: 'removed' deletes the message for good, 'dismissed' closes the report and leaves the message up.",
    request: z.object({
      reportId: z.number().int().positive(),
      decision: z.enum(["removed", "dismissed"]),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args): Promise<{ ok: boolean }> {
      const db = ctx.db<typeof schema>();
      await requireFounder(ctx);
      const rows = await db
        .select()
        .from(schema.communityReports)
        .where(eq(schema.communityReports.id, args.reportId))
        .limit(1);
      const report = rows[0];
      if (!report) throw new Error("That report doesn't exist anymore.");
      if (args.decision === "removed") {
        await db
          .update(schema.communityMessages)
          .set({ deletedAt: new Date() })
          .where(eq(schema.communityMessages.id, report.messageId));
        await db
          .delete(schema.messageTranslations)
          .where(
            and(
              eq(schema.messageTranslations.kind, "community"),
              eq(schema.messageTranslations.messageId, report.messageId),
            ),
          );
        const siblings = await db
          .select()
          .from(schema.communityReports)
          .where(eq(schema.communityReports.messageId, report.messageId));
        for (const s of siblings) {
          if (s.status === "pending") {
            await db.update(schema.communityReports).set({ status: "removed" }).where(eq(schema.communityReports.id, s.id));
          }
        }
      }
      await db.update(schema.communityReports).set({ status: args.decision }).where(eq(schema.communityReports.id, args.reportId));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  markCommunityRead: defineAction({
    description: "Marks the Community Room read up to a message for the signed-in artist, clearing their Community tab unread badge.",
    request: z.object({ upToId: z.number().int().nonnegative() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args): Promise<{ ok: boolean }> {
      const db = ctx.db<typeof schema>();
      const myArtistId = requireOwnArtistId(ctx);
      const existing = await db
        .select()
        .from(schema.communityReads)
        .where(eq(schema.communityReads.artistId, myArtistId))
        .limit(1);
      if (existing[0]) {
        if (args.upToId > existing[0].lastReadMessageId) {
          await db
            .update(schema.communityReads)
            .set({ lastReadMessageId: args.upToId, updatedAt: new Date() })
            .where(eq(schema.communityReads.id, existing[0].id));
        }
      } else {
        await db
          .insert(schema.communityReads)
          .values({ artistId: myArtistId, lastReadMessageId: args.upToId, updatedAt: new Date() });
      }
      return { ok: true };
    },
  }),

  markNotificationsRead: defineAction({
    description: "Marks the signed-in artist's own notifications read up to an id, clearing their bell unread badge. Called when the bell panel opens — the same view-marks-read shape as markCommunityRead.",
    request: z.object({ upToId: z.number().int().nonnegative() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args): Promise<{ ok: boolean }> {
      const db = ctx.db<typeof schema>();
      const myArtistId = requireOwnArtistId(ctx);
      await db
        .update(schema.notifications)
        .set({ readAt: new Date() })
        .where(
          and(
            eq(schema.notifications.artistId, myArtistId),
            lte(schema.notifications.id, args.upToId),
            isNull(schema.notifications.readAt),
          ),
        );
      return { ok: true };
    },
  }),

  setCommunityPin: defineAction({
    description: "Founder-only: sets the pinned welcome at the top of the Community Room.",
    request: z.object({ body: z.string().trim().min(1).max(300) }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args): Promise<{ ok: boolean }> {
      const db = ctx.db<typeof schema>();
      await requireFounder(ctx);
      const existing = await db.select().from(schema.communityPin).limit(1);
      if (existing[0]) {
        await db
          .update(schema.communityPin)
          .set({ body: args.body, updatedAt: new Date() })
          .where(eq(schema.communityPin.id, existing[0].id));
      } else {
        await db.insert(schema.communityPin).values({ id: 1, body: args.body, updatedAt: new Date() });
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  // Ownership rule, made real (White's order, 2026-12-15): an artist is
  // welcome to delete their profile at any time, and when they do, every
  // song, photo, and file they uploaded is automatically and permanently
  // deleted from the platform — nothing of theirs stays behind. This
  // deletes the account, the artist profile, all tracks and their audio
  // and cover files, photos, avatar and banner, shop items and images,
  // host station and live sessions, DMs, comments, follows, submissions,
  // battle entries and history, and the ledger rows that reference them.
  // Only the signed-in owner can do it, confirmed by typing their artist
  // name; the founder's profile can never be deleted through here.
  deleteMyProfile: defineAction({
    description: "Permanently deletes the signed-in artist's account and profile and everything they uploaded — songs, photos, and files are automatically deleted from the platform. Confirmed by typing the artist name. The founder cannot delete their profile.",
    request: z.object({ confirmName: z.string().trim().min(1).max(80) }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args): Promise<{ ok: boolean }> {
      const db = ctx.db<typeof schema>();
      const user = requireAuth(ctx);
      const artistRows = user.artistId != null
        ? await db.select().from(schema.artists).where(eq(schema.artists.id, user.artistId)).limit(1)
        : [];
      const artist = artistRows[0] ?? null;
      if (artist?.isFounder === 1) {
        throw new Error("The founder's profile can't be deleted — the house needs its founder.");
      }
      const expectedName = (artist?.name ?? user.displayName).trim().toLowerCase();
      const now = Date.now();
      const attempts = (deleteProfileAttempts.get(user.id) ?? []).filter(
        (t) => now - t < DELETE_PROFILE_WINDOW_MS,
      );
      if (attempts.length >= DELETE_PROFILE_MAX_ATTEMPTS) {
        throw new Error("Too many tries — wait a few minutes, then try again.");
      }
      if (args.confirmName.trim().toLowerCase() !== expectedName) {
        attempts.push(now);
        deleteProfileAttempts.set(user.id, attempts);
        throw new Error("That name doesn't match — type your artist name exactly to confirm.");
      }
      deleteProfileAttempts.delete(user.id);

      const artistId = artist?.id ?? null;
      const ownerKey = `user:${user.id}`;
      const myNames = new Set(
        [artist?.name, user.displayName]
          .filter((n): n is string => n != null)
          .map((n) => n.trim().toLowerCase()),
      );
      const isMine = (name: string) => myNames.has(name.trim().toLowerCase());

      // Collect everything first, so blob keys and dependent ids are
      // known before any row disappears.
      const trackRows = artistId != null
        ? await db.select().from(schema.tracks).where(eq(schema.tracks.artistId, artistId))
        : [];
      const trackIds = trackRows.map((t) => t.id);
      const photoRows = artistId != null
        ? await db.select().from(schema.artistPhotos).where(eq(schema.artistPhotos.artistId, artistId))
        : [];
      const productRows = artistId != null
        ? await db.select().from(schema.shopProducts).where(eq(schema.shopProducts.artistId, artistId))
        : [];
      const productIds = productRows.map((p) => p.id);
      const sessionRows = artistId != null
        ? await db.select().from(schema.liveSessions).where(eq(schema.liveSessions.hostArtistId, artistId))
        : [];
      const sessionIds = sessionRows.map((s) => s.id);
      const dmRows = artistId != null
        ? await db
            .select()
            .from(schema.directMessages)
            .where(
              or(
                eq(schema.directMessages.senderArtistId, artistId),
                eq(schema.directMessages.recipientArtistId, artistId),
              ),
            )
        : [];
      const allComments = await db.select().from(schema.comments);
      const commentIds = allComments
        .filter((c) => trackIds.includes(c.trackId) || isMine(c.authorName))
        .map((c) => c.id);
      const allChat = await db.select().from(schema.liveChatMessages);
      const chatIds = allChat
        .filter((m) => sessionIds.includes(m.sessionId) || isMine(m.authorName))
        .map((m) => m.id);
      const playlistRows = (await db.select().from(schema.playlists)).filter((p) => isMine(p.ownerName));
      const playlistIds = playlistRows.map((p) => p.id);

      const blobKeys = new Set<string>();
      for (const t of trackRows) {
        blobKeys.add(t.audioBlobKey);
        if (t.coverBlobKey) blobKeys.add(t.coverBlobKey);
      }
      for (const p of photoRows) blobKeys.add(p.blobKey);
      for (const p of productRows) if (p.imageBlobKey) blobKeys.add(p.imageBlobKey);
      if (artist?.avatarBlobKey) blobKeys.add(artist.avatarBlobKey);
      if (artist?.bannerBlobKey) blobKeys.add(artist.bannerBlobKey);
      if (artistId != null) {
        // Premium files go too: spot reel videos and every Pimp My
        // Room upload (draft and confirmed snapshots alike).
        const spotReelRows = await db.select().from(schema.premiumSpotReels).where(eq(schema.premiumSpotReels.artistId, artistId));
        for (const r of spotReelRows) blobKeys.add(r.videoBlobKey);
        const pimpRows = await db.select().from(schema.pimpRooms).where(eq(schema.pimpRooms.artistId, artistId));
        for (const room of pimpRows) {
          const draft = profileDraftSetup(room);
          const sDraft = stationDraftSetup(room);
          for (const k of [draft.bgKey, draft.bannerKey, ...draft.decalKeys, draft.tipPhotoKey, draft.frameKey, sDraft.bgKey, sDraft.bannerKey, sDraft.alertGraphicKey, sDraft.stingKey, sDraft.stageFrameKey]) {
            if (k) blobKeys.add(k);
          }
        }
      }

      // Battles: clear this artist's songs out of any matchup and wipe
      // their battle history, then re-form battles from what remains.
      if (trackIds.length > 0) {
        const battleRows = await db.select().from(schema.battles);
        for (const b of battleRows) {
          const championGone = b.championTrackId != null && trackIds.includes(b.championTrackId);
          const challengerGone = b.challengerTrackId != null && trackIds.includes(b.challengerTrackId);
          if (!championGone && !challengerGone) continue;
          await db
            .update(schema.battles)
            .set({
              championTrackId: championGone ? null : b.championTrackId,
              challengerTrackId: challengerGone ? null : b.challengerTrackId,
              championVotes: 0,
              challengerVotes: 0,
              round: b.round + 1,
              status: "waiting",
            })
            .where(eq(schema.battles.id, b.id));
        }
        await db
          .delete(schema.battleResults)
          .where(
            or(
              inArray(schema.battleResults.winnerTrackId, trackIds),
              inArray(schema.battleResults.loserTrackId, trackIds),
            ),
          );
        await db.delete(schema.battleVotes).where(inArray(schema.battleVotes.trackId, trackIds));
      }
      await db.delete(schema.battleVotes).where(eq(schema.battleVotes.voterKey, ownerKey));

      // Songs and everything hanging off them.
      if (commentIds.length > 0) {
        await db
          .delete(schema.messageTranslations)
          .where(
            and(
              eq(schema.messageTranslations.kind, "comment"),
              inArray(schema.messageTranslations.messageId, commentIds),
            ),
          );
        await db.delete(schema.comments).where(inArray(schema.comments.id, commentIds));
      }
      if (trackIds.length > 0) {
        await db.delete(schema.trackReactions).where(inArray(schema.trackReactions.trackId, trackIds));
        await db.delete(schema.trackRatings).where(inArray(schema.trackRatings.trackId, trackIds));
        await db.delete(schema.playlistTracks).where(inArray(schema.playlistTracks.trackId, trackIds));
        await db.delete(schema.librarySaves).where(inArray(schema.librarySaves.trackId, trackIds));
        await db.delete(schema.listenerQueue).where(inArray(schema.listenerQueue.trackId, trackIds));
        await db.delete(schema.liveQueueItems).where(inArray(schema.liveQueueItems.trackId, trackIds));
        await db.delete(schema.offlineSubmissions).where(inArray(schema.offlineSubmissions.trackId, trackIds));
        await db.delete(schema.songRequests).where(inArray(schema.songRequests.trackId, trackIds));
        await db.delete(schema.reports).where(inArray(schema.reports.trackId, trackIds));
        await db.delete(schema.artistSpotlights).where(inArray(schema.artistSpotlights.trackId, trackIds));
        await db.delete(schema.boosts).where(inArray(schema.boosts.trackId, trackIds));
        await db.delete(schema.tips).where(inArray(schema.tips.trackId, trackIds));
      }

      // Shop, tips, boosts — the ledger rows that reference them go too.
      if (productIds.length > 0) {
        await db.delete(schema.shopOrders).where(inArray(schema.shopOrders.productId, productIds));
      }
      await db.delete(schema.shopOrders).where(eq(schema.shopOrders.ownerKey, ownerKey));
      await db.delete(schema.tips).where(eq(schema.tips.ownerKey, ownerKey));
      await db.delete(schema.boosts).where(eq(schema.boosts.ownerKey, ownerKey));
      if (artistId != null) {
        await db.delete(schema.tips).where(eq(schema.tips.artistId, artistId));
        await db.delete(schema.boosts).where(eq(schema.boosts.hostArtistId, artistId));
        await db.delete(schema.shopProducts).where(eq(schema.shopProducts.artistId, artistId));
        await db.delete(schema.hostBoostTiers).where(eq(schema.hostBoostTiers.hostArtistId, artistId));
        await db.delete(schema.hostSubscriptions).where(eq(schema.hostSubscriptions.artistId, artistId));
        await db.delete(schema.reelSubscriptions).where(eq(schema.reelSubscriptions.artistId, artistId));
        await db.delete(schema.reels).where(eq(schema.reels.artistId, artistId));
        await db.delete(schema.reelHighlights).where(eq(schema.reelHighlights.artistId, artistId));
        await db.delete(schema.premiumSubscriptions).where(eq(schema.premiumSubscriptions.artistId, artistId));
        await db.delete(schema.premiumGrants).where(eq(schema.premiumGrants.artistId, artistId));
        await db.delete(schema.premiumSpotCredits).where(eq(schema.premiumSpotCredits.artistId, artistId));
        await db.delete(schema.premiumSpots).where(eq(schema.premiumSpots.artistId, artistId));
        await db.delete(schema.premiumSpotReels).where(eq(schema.premiumSpotReels.artistId, artistId));
        await db.delete(schema.pimpRooms).where(eq(schema.pimpRooms.artistId, artistId));
        // Stations go with the profile — both of them, named link and
        // all — and any host who named this artist as co-host just
        // loses the name from their slot.
        await db.delete(schema.stations).where(eq(schema.stations.hostArtistId, artistId));
        await db.update(schema.artists).set({ coHostArtistId: null }).where(eq(schema.artists.coHostArtistId, artistId));
        await db.delete(schema.hostFreeMonths).where(eq(schema.hostFreeMonths.artistId, artistId));
        await db.delete(schema.founderGrants).where(eq(schema.founderGrants.artistId, artistId));
        await db.delete(schema.notifications).where(eq(schema.notifications.artistId, artistId));
        await db.delete(schema.hostInvites).where(eq(schema.hostInvites.artistId, artistId));
        await db.delete(schema.follows).where(eq(schema.follows.artistId, artistId));
        await db.delete(schema.artistSpotlights).where(eq(schema.artistSpotlights.artistId, artistId));
        await db.delete(schema.offlineSubmissions).where(eq(schema.offlineSubmissions.hostArtistId, artistId));
        await db.delete(schema.songRequests).where(eq(schema.songRequests.hostArtistId, artistId));
        await db.delete(schema.artistPhotos).where(eq(schema.artistPhotos.artistId, artistId));
      }
      await db.delete(schema.hostFreeMonths).where(eq(schema.hostFreeMonths.grantedByUserId, user.id));
      await db.delete(schema.founderGrants).where(eq(schema.founderGrants.grantedByUserId, user.id));
      await db.delete(schema.hostInvites).where(eq(schema.hostInvites.invitedByUserId, user.id));

      // Host station: sessions, queue, chat, listeners, requests.
      if (chatIds.length > 0) {
        await db
          .delete(schema.messageTranslations)
          .where(
            and(
              eq(schema.messageTranslations.kind, "live_chat"),
              inArray(schema.messageTranslations.messageId, chatIds),
            ),
          );
        await db.delete(schema.liveChatMessages).where(inArray(schema.liveChatMessages.id, chatIds));
      }
      if (sessionIds.length > 0) {
        await db.delete(schema.liveQueueItems).where(inArray(schema.liveQueueItems.sessionId, sessionIds));
        await db.delete(schema.liveListeners).where(inArray(schema.liveListeners.sessionId, sessionIds));
        await db.delete(schema.songRequests).where(inArray(schema.songRequests.sessionId, sessionIds));
        await db.delete(schema.liveSessions).where(inArray(schema.liveSessions.id, sessionIds));
      }

      // DMs and their cached translations.
      if (dmRows.length > 0) {
        await db
          .delete(schema.messageTranslations)
          .where(
            and(
              eq(schema.messageTranslations.kind, "dm"),
              inArray(
                schema.messageTranslations.messageId,
                dmRows.map((m) => m.id),
              ),
            ),
          );
        await db
          .delete(schema.directMessages)
          .where(
            inArray(
              schema.directMessages.id,
              dmRows.map((m) => m.id),
            ),
          );
      }

      // Listener-side rows under their name or account identity.
      const followRows = (await db.select().from(schema.follows)).filter((f) => isMine(f.followerName));
      if (followRows.length > 0) {
        await db
          .delete(schema.follows)
          .where(
            inArray(
              schema.follows.id,
              followRows.map((f) => f.id),
            ),
          );
      }
      if (playlistIds.length > 0) {
        await db.delete(schema.playlistTracks).where(inArray(schema.playlistTracks.playlistId, playlistIds));
        await db.delete(schema.playlists).where(inArray(schema.playlists.id, playlistIds));
      }
      await db.delete(schema.librarySaves).where(eq(schema.librarySaves.ownerKey, ownerKey));
      await db.delete(schema.listenerQueue).where(eq(schema.listenerQueue.ownerKey, ownerKey));
      const saveRows = (await db.select().from(schema.librarySaves)).filter((s) => isMine(s.listenerName));
      if (saveRows.length > 0) {
        await db
          .delete(schema.librarySaves)
          .where(
            inArray(
              schema.librarySaves.id,
              saveRows.map((s) => s.id),
            ),
          );
      }
      const queueRows = (await db.select().from(schema.listenerQueue)).filter((q) => isMine(q.listenerName));
      if (queueRows.length > 0) {
        await db
          .delete(schema.listenerQueue)
          .where(
            inArray(
              schema.listenerQueue.id,
              queueRows.map((q) => q.id),
            ),
          );
      }

      // Community Room: their messages go with them (ownership promise),
      // plus their cached translations, reports they filed or that were
      // filed on their messages, their read marker and presence.
      if (artistId != null) {
        const myCommunity = await db
          .select({ id: schema.communityMessages.id })
          .from(schema.communityMessages)
          .where(eq(schema.communityMessages.artistId, artistId));
        const myCommunityIds = myCommunity.map((m) => m.id);
        if (myCommunityIds.length > 0) {
          await db
            .delete(schema.messageTranslations)
            .where(
              and(
                eq(schema.messageTranslations.kind, "community"),
                inArray(schema.messageTranslations.messageId, myCommunityIds),
              ),
            );
          await db.delete(schema.communityReports).where(inArray(schema.communityReports.messageId, myCommunityIds));
          await db.delete(schema.communityMessages).where(inArray(schema.communityMessages.id, myCommunityIds));
        }
        await db.delete(schema.communityReports).where(eq(schema.communityReports.reporterArtistId, artistId));
        await db.delete(schema.communityReads).where(eq(schema.communityReads.artistId, artistId));
      }

      // The songs, the profile, then the account and its sessions.
      if (trackIds.length > 0) {
        await db.delete(schema.tracks).where(inArray(schema.tracks.id, trackIds));
      }
      if (artistId != null) {
        await db.delete(schema.artists).where(eq(schema.artists.id, artistId));
      }
      await db.delete(schema.sessions).where(eq(schema.sessions.userId, user.id));
      await db.delete(schema.passwordResetTokens).where(eq(schema.passwordResetTokens.userId, user.id));
      await db.delete(schema.users).where(eq(schema.users.id, user.id));

      // Battles re-form from the songs that remain.
      const remainingTracks = await db.select().from(schema.tracks);
      const remainingResults = await db.select().from(schema.battleResults);
      await syncBattles(db, remainingTracks, remainingResults);

      // Files last: rows are gone, now the bytes go too.
      for (const key of blobKeys) {
        try {
          await ctx.blobs.delete(key);
        } catch {
          // A leftover blob is unreachable once its rows are gone.
        }
      }

      console.log(
        `[majik-room] profile deleted: user ${user.id}, artist ${artistId ?? "none"}, ${trackIds.length} tracks, ${blobKeys.size} files`,
      );
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  listMediaComments: defineAction({
    description: "Reads the comment thread on one reel or uploaded photo (media viewer). Public — guests read comments everywhere on this site; only signed-in artists write them. Oldest first. The target is validated: a thread only exists on media that exists.",
    request: z.object({
      targetType: z.enum(["reel", "photo"]),
      targetKey: z.string().trim().min(1).max(80),
    }),
    response: z.object({
      comments: z.array(mediaCommentOut),
      count: z.number(),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await resolveMediaTarget(db, args.targetType, args.targetKey);
      const rows = await db
        .select()
        .from(schema.mediaComments)
        .where(
          and(
            eq(schema.mediaComments.targetType, args.targetType),
            eq(schema.mediaComments.targetKey, args.targetKey),
          ),
        )
        .orderBy(asc(schema.mediaComments.id));
      const authorIds = [...new Set(rows.map((r) => r.authorArtistId))];
      const authorRows = authorIds.length
        ? await db.select().from(schema.artists).where(inArray(schema.artists.id, authorIds))
        : [];
      const authorById = new Map(authorRows.map((a) => [a.id, a]));
      const comments: z.infer<typeof mediaCommentOut>[] = [];
      for (const r of rows) {
        const author = authorById.get(r.authorArtistId);
        if (!author) continue;
        comments.push({
          id: r.id,
          authorArtistId: r.authorArtistId,
          authorName: author.name,
          authorAvatarUrl: author.avatarBlobKey ? await ctx.blobs.getUrl(author.avatarBlobKey) : null,
          body: r.body,
          createdAt: r.createdAt.toISOString(),
        });
      }
      return { comments, count: comments.length };
    },
  }),

  addMediaComment: defineAction({
    description: "Posts a comment on one reel or uploaded photo (media viewer). Signed-in artists only — guests never comment anywhere on this site. 1–500 characters, the Community Room cap. The target is validated against the real media before anything is written.",
    request: z.object({
      targetType: z.enum(["reel", "photo"]),
      targetKey: z.string().trim().min(1).max(80),
      body: z.string().trim().min(1).max(COMMUNITY_MAX_BODY_CHARS),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const myArtistId = requireOwnArtistId(ctx);
      await resolveMediaTarget(db, args.targetType, args.targetKey);
      const [row] = await db
        .insert(schema.mediaComments)
        .values({
          targetType: args.targetType,
          targetKey: args.targetKey,
          authorArtistId: myArtistId,
          body: args.body,
        })
        .returning();
      if (!row) throw new Error("addMediaComment: insert returned no rows");
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  deleteMediaComment: defineAction({
    description: "Deletes one media comment for good. Allowed for the comment's author, the artist who owns the media it hangs on, and the founder — nobody else. Deleting a comment that is already gone is a no-op success.",
    request: z.object({ commentId: z.number().int().positive() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args): Promise<{ ok: boolean }> {
      const db = ctx.db<typeof schema>();
      const myArtistId = requireOwnArtistId(ctx);
      const rows = await db
        .select()
        .from(schema.mediaComments)
        .where(eq(schema.mediaComments.id, args.commentId))
        .limit(1);
      const comment = rows[0];
      if (!comment) return { ok: true };
      let allowed = comment.authorArtistId === myArtistId;
      if (!allowed) {
        const target = await resolveMediaTarget(db, comment.targetType, comment.targetKey).catch(() => null);
        if (target && target.ownerArtistId === myArtistId) allowed = true;
      }
      if (!allowed) {
        const me = await db.select().from(schema.artists).where(eq(schema.artists.id, myArtistId)).limit(1);
        if (me[0]?.isFounder === 1) allowed = true;
      }
      if (!allowed) {
        throw new Error("That's not yours to delete — only the artist who wrote it, the artist whose media it's on, or the founder can remove it.");
      }
      await db.delete(schema.mediaComments).where(eq(schema.mediaComments.id, args.commentId));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),
} satisfies ActionsModule;
