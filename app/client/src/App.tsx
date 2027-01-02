import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type FormEvent, type ReactNode, type RefObject } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SafeAreaTopScrim } from "./sdk/safeArea";
import { fileToBase64 } from "./sdk/fileEncoding";
import { FIELDS } from "./sdk/fields.generated";
import {
ArrowDown,
ArrowUp,
Award,
BadgeCheck,
BadgeDollarSign,
BarChart3,
Bell,
Bookmark,
BookmarkCheck,
Bot,
Camera,
Check,
ChevronDown,
ChevronLeft,
ChevronRight,
Copy,
Crown,
Disc3,
DoorOpen,
ExternalLink,
Eye,
EyeOff,
Flag,
Flame,
Gift,
Globe,
Headphones,
Heart,
Home,
ImagePlus,
KeyRound,
Library,
ListMusic,
ListOrdered,
ListPlus,
LogIn,
LogOut,
Medal,
Menu,
MessageCircle,
Mic2,
Music2,
Pause,
Pencil,
Play,
Plus,
Radio,
RadioTower,
Search,
Send,
Share2,
ShieldAlert,
Snowflake,
ShoppingBag,
Shirt,
SkipBack,
SkipForward,
Sparkles,
Square,
Star,

Swords,
Download,
Package,
ThumbsUp,
ThumbsDown,
Trash2,
TrendingUp,
Trophy,
Upload,
User,
UserCheck,
UserPlus,
Users,
Video,
X,
Zap,
} from "lucide-react";
import { api, type ApiResponse } from "./api";
import { useEmbeddedCheckout, setStripePublishableKey } from "./embeddedCheckout";
import { t as tr, LANGUAGES, getLang, setLang, initLang, subscribeLang, langVersion, currentLocale, type Lang } from "./i18n";
import { getAutoTranslate, setAutoTranslate, subscribeAutoTranslate, autoTranslateVersion, useMessageTranslation, type MessageKind } from "./translate";
import { artistPath, foldText, forgotPasswordPath, parseRoute, resolveArtistRef, stationPath, tabPath, trackPath, type AppTab, type Route } from "./routing";
import { defaultStationHost } from "./stationDefault";
import burningSkyline from "./assets/burning-skyline.webp";
import aiSignSkyline from "./assets/ai-sign-skyline.webp";
import wmLogoMini from "./assets/wm-logo-mini.jpg";
import defaultCover from "./assets/default-cover.webp";
import defaultAvatar from "./assets/default-avatar.webp";

type Platform = ApiResponse<typeof api, "getPlatform">;
type Viewer = NonNullable<Platform["viewer"]>;
type Artist = Platform["artists"][number];
type Track = Platform["tracks"][number];
type Tip = Platform["tips"][number];
type Report = Platform["reports"][number];
type CommunityReport = Platform["communityReports"][number];
type HostSub = Platform["hostSubscriptions"][number];
type ReelSub = Platform["reelSubscriptions"][number];
type Reel = Platform["reels"][number];
type PremiumSub = Platform["premiumSubscriptions"][number];
type PremiumSpotReel = Platform["premiumSpotReels"][number];

/** Verified check shown by a member's name while either premium is active
 * (server-driven from the payload — never guessed on the client). */
function VerifiedMark({ artist, size = 16 }: { artist: { isVerified?: boolean }; size?: number }) {
  if (!artist?.isVerified) return null;
  return <BadgeCheck size={size} color="#38bdf8" fill="#0b0b0f" aria-label="Verified premium member" style={{ verticalAlign: "-2px", marginLeft: 4, flexShrink: 0 }} />;
}
type FrontHighlight = NonNullable<Platform["frontHighlight"]>;
type FrontPremiumSpot = NonNullable<Platform["frontPremiumSpot"]>;
type MyHighlight = Platform["myHighlights"][number];
type FreeHostMonth = Platform["freeHostMonths"][number];
type FounderGrant = Platform["founderGrants"][number];
type HostInvite = Platform["hostInvites"][number];
type HostWatchdogItem = Platform["hostWatchdog"][number];
type BattleWatchdogItem = Platform["battleWatchdog"][number];
type Spotlight = NonNullable<Platform["spotlight"]>;
type TrackComment = Platform["comments"][number];
type Follow = Platform["follows"][number];
type ShopProduct = Platform["shopProducts"][number];
type ShopOrder = Platform["shopOrders"][number];
type LiveSession = Platform["liveSessions"][number];
type Station = Platform["stations"][number];
type ShowResults = NonNullable<ApiResponse<typeof api, "getShowResults">["last"]>;
type ShowHistoryItem = ApiResponse<typeof api, "getShowResults">["history"][number];
type OfflineSubmission = Platform["offlineSubmissions"][number];
type SongRequest = Platform["songRequests"][number];
type Battle = Platform["battles"][number];
type BattleSide = NonNullable<Battle["champion"]>;
type BattleResult = Platform["battleResults"][number];
type Crown = Platform["battleCrowns"][number];
type LatestCrown = NonNullable<Platform["latestCrown"]>;
type Playlist = Platform["playlists"][number];
type LibrarySave = Platform["librarySaves"][number];
type QueueItem = Platform["queueItems"][number];
type Charts = Platform["charts"];
type WeeklyCharts = Platform["weeklyCharts"];
type TrackChart = Charts["topTracksByPlays"][number];
type ArtistChart = Charts["topArtistsByPlays"][number];
type HostChart = Charts["topHostsByBoostEarnings"][number];
type Badge = Artist["badges"][number];
type ListenerProfile = Platform["listenerProfiles"][number];
type ListenerAccount = Platform["listenerAccounts"][number];
type ReactionType = "fire" | "love" | "hype" | "respect";
type DirectMessages = ApiResponse<typeof api, "getDirectMessages">;
type DmConversation = DirectMessages["conversations"][number];
type DmThread = ApiResponse<typeof api, "getDirectMessageThread">;
type DmMessage = DmThread["messages"][number];

// Whether a listener can submit a track to a host right now, and why not
// when they can't. Mirrors the server's submission limits exactly: a host
// is accepting when they're live on the platform or take submissions
// while offline; the queue cap counts their outstanding submissions
// (pending offline ones plus unplayed submission items in the live
// session) and the daily cap counts this listener's submissions to the
// host today (UTC).
type SubmissionStatus = {
  accepting: boolean;
  queueCount: number;
  myToday: number;
  limitReached: boolean;
  limitReason: string | null;
};

// iOS Safari grays out real MP3s in the file picker when the input
// carries accept="audio/*" (files from iCloud/Files often have no
// recognized type), so the song input has NO accept restriction and
// we validate here instead: a known audio extension counts even when
// the phone reports no type at all. The server re-checks type + size.
const AUDIO_EXTENSIONS = new Set(["mp3", "m4a", "m4b", "aac", "wav", "wave", "ogg", "oga", "opus", "flac", "aif", "aiff", "caf", "amr"]);
const IMAGE_EXTENSIONS = new Set(["jpg", "jpeg", "png", "gif", "webp", "heic", "heif", "avif", "bmp"]);
function fileExtension(file: File): string {
  return file.name.split(".").pop()?.toLowerCase() ?? "";
}
function isAudioFile(file: File): boolean {
  return file.type.toLowerCase().startsWith("audio/") || AUDIO_EXTENSIONS.has(fileExtension(file));
}
function isImageFile(file: File): boolean {
  return file.type.toLowerCase().startsWith("image/") || IMAGE_EXTENSIONS.has(fileExtension(file));
}

function startOfTodayUtc(): Date {
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  return d;
}

// ONE source of truth for "this station takes submissions": live on the
// platform, or the host accepts them while offline. Guest lists, the
// signed-in submit picker and every badge all read this, so they can
// never disagree (2026-12-16 detailed check).
function stationAcceptsSubmissions(host: Artist, sessions: LiveSession[]): boolean {
  return sessions.some((sess) => sess.hostArtistId === host.id) || host.acceptOfflineSubmissions;
}

// A station always reads as a station, even when the host never named
// it apart from themselves: "White Majik station", never bare name
// repeated as its own host (2026-12-16 detailed check).
function stationLabelFor(host: { name: string; stationName?: string | null }): string {
  const station = (host.stationName ?? "").trim();
  return station && station.toLowerCase() !== host.name.trim().toLowerCase() ? station : tr("{a} station", { a: host.name });
}

// Avatar with the artist's initials rendered UNDER the photo: the
// initials are on screen immediately, the photo covers them when it
// loads, and if the photo is missing or fails the initials stay. The
// old rows showed a bare <img> — on first load (and for the dark
// default avatar) that read as a blank circle (2026-12-16 detailed
// check, Messages list).
function AvatarImg({ src, name, className }: { src: string | null | undefined; name: string; className: string }) {
  const [failed, setFailed] = useState(false);
  const initials = name.trim().split(/\s+/).slice(0, 2).map((w) => w.charAt(0).toUpperCase()).join("") || "?";
  return (
    <span className={`relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-[var(--surface2)] ${className}`}>
      <span aria-hidden="true" className="text-sm font-bold text-[var(--dim)]">{initials}</span>
      {src && !failed && <img src={src} alt="" onError={() => setFailed(true)} className="absolute inset-0 h-full w-full object-cover" />}
    </span>
  );
}

// End-of-tab clearance: one player height plus a margin (and nothing
// when no track is loaded — --player-h publishes 0px then), so the
// last content on a tab can always scroll fully clear of the fixed
// bottom player. Battles got this spacer in b9898eb after hit-testing
// proved the player eats taps in its band; every other tab gets the
// same floor here (2026-12-16 detailed check generalization).
function PlayerClearance() {
  return <div aria-hidden="true" className="h-[calc(var(--player-h,0px)+2rem)]" />;
}

function submissionStatusFor(
  host: Artist,
  sessions: LiveSession[],
  offlineSubmissions: OfflineSubmission[],
  listenerName: string,
): SubmissionStatus {
  const session = sessions.find((s) => s.hostArtistId === host.id) ?? null;
  const pendingOffline = offlineSubmissions.filter((s) => s.hostArtistId === host.id && s.status === "pending");
  const liveSubs = session ? session.queue.filter((q) => q.isSubmission && !q.played) : [];
  const queueCount = pendingOffline.length + liveSubs.length;
  const todayStart = startOfTodayUtc();
  const myToday =
    offlineSubmissions.filter((s) => s.hostArtistId === host.id && s.submittedBy === listenerName && new Date(s.createdAt) >= todayStart).length +
    (session
      ? session.queue.filter((q) => q.isSubmission && q.submittedBy === listenerName && q.createdAt && new Date(q.createdAt) >= todayStart).length
      : 0);
  const accepting = stationAcceptsSubmissions(host, sessions);
  let limitReached = false;
  let limitReason: string | null = null;
  if (host.maxSubmissions != null && queueCount >= host.maxSubmissions) {
    limitReached = true;
    limitReason = tr(host.maxSubmissions === 1 ? "This station's submission queue is full — the host caps it at {a} submission." : "This station's submission queue is full — the host caps it at {a} submissions.", { a: host.maxSubmissions });
  } else if (host.maxSubmissionsPerListenerPerDay != null && myToday >= host.maxSubmissionsPerListenerPerDay) {
    limitReached = true;
    limitReason = tr(host.maxSubmissionsPerListenerPerDay === 1 ? "You've already sent {a} submission to this station today — try again tomorrow." : "You've already sent {a} submissions to this station today — try again tomorrow.", { a: host.maxSubmissionsPerListenerPerDay });
  }
  return { accepting, queueCount, myToday, limitReached, limitReason };
}

const REACTIONS: { type: ReactionType; label: string; icon: typeof Flame }[] = [
  { type: "fire", label: "Fire", icon: Flame },
  { type: "love", label: "Love", icon: Heart },
  { type: "hype", label: "Hype", icon: Zap },
  { type: "respect", label: "Respect", icon: ThumbsUp },
];

{/* reactions defined above */}

const REPORT_REASONS: { value: "copyright" | "spam" | "other"; label: string }[] = [
  { value: "copyright", label: "Copyright — it's not the uploader's music" },
  { value: "spam", label: "Spam or fake" },
  { value: "other", label: "Something else" },
];

function reportReasonLabel(reason: string): string {
  const found = REPORT_REASONS.find((r) => r.value === reason);
  return found ? tr(found.label) : reason;
}

// Deterministic ember field for the burning skyline background — fixed positions so
// the room looks the same on every render, drifting up on CSS animation.
const EMBERS = Array.from({ length: 22 }, (_, i) => ({
  left: (i * 37.7 + 4) % 100,
  size: 3 + ((i * 13) % 5),
  delay: -((i * 1.37) % 14),
  duration: 10 + ((i * 7) % 11),
  opacity: 0.4 + ((i * 17) % 50) / 100,
}));

const GENRES = ["Hip-Hop / Rap", "R&B", "Rock", "Pop", "Country", "Electronic", "Gospel", "Holiday", "Kids & Family", "Metal", "Jazz", "Blues", "Latin", "Reggae", "Dance", "Soul / Funk", "Punk", "Folk", "Instrumental", "Spoken Word / Poetry", "Comedy", "Other"];

// Battle category picker (White, 2026-12-15: "I cant see even a list of
// nothing") — the category IS the battle category, so all 22 show as a
// visible tappable plain-text list, never a buried dropdown. No boxes
// around words: selected = orange, bold, underlined.
function CategoryPicker({ value, onChange }: { value: string; onChange: (g: string) => void }) {
  return (
    <div>
      <p className="text-sm font-bold">{tr("Category / Genre — this is your battle category")}</p>
      <p className="mt-0.5 text-xs text-[var(--dim)]">{tr("Tap the category this song fights in. It also puts the song on that category's chart.")}</p>
      <div role="radiogroup" aria-label={tr("Category / Genre — this is your battle category")} className="mt-2 grid grid-cols-2 gap-x-4">
        {GENRES.map((g) => (
          <button
            key={g}
            type="button"
            role="radio"
            aria-checked={value === g}
            onClick={() => onChange(g)}
            className={`min-h-11 break-words py-2 text-left text-sm ${value === g ? "font-bold text-[var(--accent)] underline decoration-2 underline-offset-4" : "text-[var(--dim)]"}`}
          >
            {value === g ? `● ${tr(g)} — ${tr("selected")}` : `○ ${tr(g)}`}
          </button>
        ))}
      </div>
      <p className="mt-1 text-sm">{tr("This song's category:")} {value ? <span className="font-bold text-[var(--accent)]">{tr(value)}</span> : <span className="font-bold text-[#ff5a6e]">{tr("not picked yet — tap one above")}</span>}</p>
    </div>
  );
}

function money(cents: number): string {
  return (cents / 100).toLocaleString(currentLocale(), { style: "currency", currency: "USD" });
}

// Dollar string for price INPUTS: always exactly 2 decimals ("1.99").
// Price fields are text inputs (inputMode decimal), never type=number —
// a number input's underlying value can surface as a raw float
// (1.9900000095367432) in the DOM/accessibility tree even when it
// displays 1.99 (2026-12-16 detailed check). Values are normalized
// through this helper whenever they are seeded from cents or on blur.
// Money door (White, 2026-12-30): tips, paid boosts, highlights and
// artist shop sales run through the artist's OWN money link — the
// site is just the door. A set link opens in a new tab on one tap;
// no link renders plain "Not set up yet" text, never a dead button.
function PayDoor({ payUrl, label, className }: { payUrl: string | null | undefined; label: ReactNode; className?: string }) {
  if (!payUrl) {
    // No link yet: render as plain muted text, never dressed like a
    // link — the caller's className carries link styling (accent
    // color, underline), so override those three traits inline while
    // keeping the caller's sizing/layout classes.
    return (
      <span className={className} style={{ color: "var(--dim)", textDecoration: "none", cursor: "default" }}>
        {tr("Not set up yet")}
      </span>
    );
  }
  return (
    <button type="button" onClick={() => window.open(payUrl, "_blank", "noopener")} className={className}>
      {label}
    </button>
  );
}

// Paid submission gate (White, 2026-12-31): when a host charges for
// submissions, the submit panel shows the price, the host's own pay
// door, and a paid-confirm checkbox — the submit only fires once the
// box is checked. The site never touches the money; the host's pay
// link is the door, same as tips, boosts and spotlights. A host with
// no pay link saved gets PayDoor's plain "Not set up yet" text.
function SubmissionChargeGate({
  priceCents,
  payUrl,
  paidConfirmed,
  onPaidChange,
}: {
  priceCents: number;
  payUrl: string | null | undefined;
  paidConfirmed: boolean;
  onPaidChange: (v: boolean) => void;
}) {
  return (
    <div className="space-y-3">
      <p className="text-sm font-semibold">{tr("This host charges {a} to submit a song.", { a: money(priceCents) })}</p>
      <PayDoor payUrl={payUrl} label={<><BadgeDollarSign size={16} /> {tr("Pay the host")}</>} className="inline-flex min-h-11 items-center gap-1.5 px-3 py-2 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2" />
      <label className="flex cursor-pointer items-start gap-3 text-sm">
        <input
          type="checkbox"
          checked={paidConfirmed}
          onChange={(e) => onPaidChange(e.target.checked)}
          className="mt-0.5 h-4 w-4 accent-[var(--accent)]"
        />
        <span>{tr("I paid through the host's link — submit my song")}</span>
      </label>
    </div>
  );
}

// Tap In (White, 2026-12-30): one free tap a day per listener, no
// account needed, no count ever shown to listeners. The server is
// the real enforcer (one per identity per America/Chicago day); the
// localStorage day flag only keeps the tapped state across reloads.
function TapInButton() {
  const storageKey = "mp-tap-in-day";
  const todayChicago = () => {
    try {
      return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago" }).format(new Date());
    } catch {
      return new Date().toISOString().slice(0, 10);
    }
  };
  const [tapped, setTapped] = useState<boolean>(() => {
    try { return localStorage.getItem(storageKey) === todayChicago(); } catch { return false; }
  });
  const [busy, setBusy] = useState(false);
  const tap = async () => {
    if (tapped || busy) return;
    setBusy(true);
    try {
      await api.tapIn({ listenerKey: getListenerKey() });
      // Counted or already counted today — either way this browser
      // shows the tapped state for the rest of the Chicago day.
      try { localStorage.setItem(storageKey, todayChicago()); } catch { /* private mode */ }
      setTapped(true);
    } catch {
      // Leave it untapped so they can try again.
    } finally {
      setBusy(false);
    }
  };
  if (tapped) {
    return <p className="py-2 text-sm font-bold text-[var(--accent)]">{tr("Tapped in ✓")}</p>;
  }
  return (
    <button type="button" onClick={() => void tap()} disabled={busy} className="inline-flex min-h-11 items-center px-3 py-2 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2 disabled:opacity-50">
      {busy ? tr("Tapping in…") : tr("Tap In")}
    </button>
  );
}

function dollarsInput(cents: number): string {
  return (cents / 100).toFixed(2);
}

function normalizePriceInput(raw: string): string {
  const n = Number(raw);
  return Number.isFinite(n) && raw.trim() !== "" ? n.toFixed(2) : raw;
}

// Singular/plural for every count the room renders ("1 follower", never
// "1 followers" — 2026-12-15 detailed check). countLabel picks the
// template by the raw count and fills {a} with the count (or a
// pre-formatted display value); pluralNoun picks the bare noun for
// "{count} {noun}" rows. Both forms are dictionary keys, translated in
// all five languages.
function countLabel(
  count: number,
  one: string,
  many: string,
  vars?: Record<string, string | number | null | undefined>,
): string {
  return tr(count === 1 ? one : many, vars ?? { a: count });
}
function pluralNoun(count: number, one: string, many: string): string {
  return tr(count === 1 ? one : many);
}

function fmtTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return "0:00";
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}

// Share a deep link: the phone's share sheet when there is one, the
// clipboard otherwise. "cancelled" means the person closed the share
// sheet themselves — never fall through to copying behind their back.
async function shareOrCopyLink(
  path: string,
  title: string,
  text: string,
): Promise<"shared" | "copied" | "cancelled" | "failed"> {
  const url = new URL(path, window.location.origin).href;
  if (typeof navigator !== "undefined" && "share" in navigator) {
    try {
      await navigator.share({ title, text, url });
      return "shared";
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") return "cancelled";
      // Share sheet unavailable after all — fall through to copying.
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    return "copied";
  } catch {
    try {
      const ta = document.createElement("textarea");
      ta.value = url;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand("copy");
      ta.remove();
      if (ok) return "copied";
    } catch {
      // fall through to the prompt below
    }
  }
  window.prompt(tr("Copy this link:"), url);
  return "failed";
}

// Labeled share button (profile header). Confirms with "Link copied"
// when the clipboard route was used.
function ShareLinkButton({ path, title, text, label }: { path: string; title: string; text: string; label: string }) {
  const [copied, setCopied] = useState(false);
  const share = async () => {
    const result = await shareOrCopyLink(path, title, text);
    if (result === "copied") {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    }
  };
  return (
    <button
      type="button"
      onClick={() => void share()}
      className="inline-flex min-h-11 shrink-0 items-center gap-1 whitespace-nowrap px-3 py-2 text-sm font-semibold"
    >
      {copied ? <Check size={16} className="text-[var(--accent)]" /> : <Share2 size={16} className="text-[var(--accent)]" />}
      {copied ? tr("Link copied") : label}
    </button>
  );
}

// Short lead + "How it works" expander: tabs open simple, the full
// explanation (ownership and trust wording included) stays one tap away
// instead of a wall of text up front.
function HowItWorks({
  lead,
  className = "mt-2",
  leadClassName = "max-w-2xl text-sm text-[#cfcfd4]",
  children,
}: {
  lead: ReactNode;
  className?: string;
  leadClassName?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className={className}>
      <p className={leadClassName}>{lead}</p>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="mt-1 inline-flex min-h-10 scroll-mt-[calc(var(--app-header-h,8.625rem)+0.75rem)] scroll-mb-[calc(var(--player-h,10rem)+2rem+env(safe-area-inset-bottom))] items-center gap-1 py-1 text-sm font-bold text-[var(--accent)]"
      >
        {open ? tr("Show less") : tr("How it works")}
        <ChevronDown size={15} className={`shrink-0 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && <div className="mt-1">{children}</div>}
    </div>
  );
}

// Plain tap-to-open section — keeps big lists (winners, charts, history)
 // off the screen until asked for. No boxes, heading in words (White,
 // 2026-12-16: charts thinned only, rest of site untouched).
function ThinSection({ title, icon, id, children }: { title: string; icon?: ReactNode; id?: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div id={id} className="relative z-20 mt-8 scroll-mt-[calc(var(--app-header-h,8.625rem)+0.75rem)] scroll-mb-[calc(var(--player-h,10rem)+2rem+env(safe-area-inset-bottom))]">
      {/* Scroll margins live on the BUTTON too, not just the wrapper:
          a tap/scroll targets the button itself, and without its own
          scroll-mt the heading lands flush at the top of the scroller,
          underneath the sticky header — the tap then hits the header
          and the section looks dead (2026-12-16 artist check).
          The scroll-mb fallback is a full player height (10rem, the
          same floor <main> uses), never 0px: hit-testing at 540px
          proved the fixed bottom player is the only element that ever
          intercepts these headings' taps, so the bottom margin must
          never collapse below a whole player, even before the
          --player-h measurement publishes (2026-12-16 bottom-sections
          check).
          Stacking (2026-12-17): the live device browser STILL refused
          taps on CATEGORY CHARTS / BATTLE HISTORY as covered — mid-
          screen, player playing — while local Chromium at live scale
          (12 artists, 33 tracks, 12 battles, real track playing) could
          NOT reproduce any cover: elementFromPoint at the button's
          center, text, icon and chevron always returns the button and
          touch taps always flip it. So the heading is hardened
          instead: the section rides at z-20 (above every in-flow
          sibling layer in <main>, below only the header/player chrome
          at z-30) and the button carries its OWN stacking context
          (relative z-10 + touch-manipulation), so no ancestor,
          sibling, or decorative layer can paint or hit-test over it. */}
      <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="relative z-10 flex min-h-11 w-full touch-manipulation scroll-mt-[calc(var(--app-header-h,8.625rem)+0.75rem)] scroll-mb-[calc(var(--player-h,10rem)+2rem+env(safe-area-inset-bottom))] items-center gap-2 py-1 text-left">
        {icon}
        <span className="font-display text-base">{title}</span>
        <ChevronDown size={16} className={`shrink-0 text-[var(--accent)] transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && <div className="mt-2">{children}</div>}
    </div>
  );
}

// One inline display-name prompt, shown the first time a guest (no
// listener name set yet) taps save / playlist / queue / follow / comment.
// Saving remembers the name (the existing listenerName storage, via the
// caller's onSave) and the caller then completes the original action.
function DisplayNamePrompt({
  onSave,
  onCancel,
  busy,
}: {
  onSave: (name: string) => void;
  onCancel?: () => void;
  busy?: boolean;
}) {
  const [value, setValue] = useState("");
  const [error, setError] = useState("");
  const inputId = useRef(`display-name-${Math.random().toString(36).slice(2, 8)}`).current;
  const save = () => {
    if (!value.trim()) { setError(tr("Put your name in first.")); return; }
    setError("");
    onSave(value.trim());
  };
  // A div, not a form: the prompt can sit inside another form (comments).
  return (
    <div className="mt-2 p-3">
      <label htmlFor={inputId} className="text-sm font-bold">{tr("One quick thing — what name should we put on it?")}</label>
      <p className="mt-0.5 text-xs text-[var(--dim)]">{tr("No account needed for this — your saves, playlists, queue, follows and comments live under this name. Sign up free anytime to keep it everywhere.")}</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <input
          id={inputId}
          autoFocus
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder={tr("Your name")}
          maxLength={60}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); save(); } }}
          className="min-h-11 min-w-0 flex-1 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]"
        />
        <button type="button" onClick={save} disabled={busy} className="inline-flex min-h-11 items-center px-4 py-2 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2 disabled:opacity-50">
          {tr("Save name")}
        </button>
        {onCancel && (
          <button type="button" onClick={onCancel} className="inline-flex min-h-11 items-center px-3 py-2 text-sm font-semibold">
            {tr("Cancel")}
          </button>
        )}
      </div>
      {error && <p role="alert" className="mt-2 text-sm text-[var(--accent)]">{error}</p>}
    </div>
  );
}

// One stable anonymous key per browser, so a listener tuned in to a live
// station counts once in the "listening now" presence count.
function getListenerKey(): string {
  try {
    const existing = localStorage.getItem("mp-listener-key");
    if (existing) return existing;
    const key = typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `lk-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e9).toString(36)}`;
    localStorage.setItem("mp-listener-key", key);
    return key;
  } catch {
    return "listener";
  }
}

// Log in for artists and hosts. Listening stays free — an account
// is only for running a profile, uploads, shop, and a station. The session
// lives in an HttpOnly cookie set by /auth/*, so the client just calls those
// endpoints and refreshes the platform data to pick up the viewer.
// (Sign-up lives on the front page — see HomeSignupSection.)
// Log-in only — sign-up lives on the front page (HomeSignupSection).
// Returning artists and hosts come back here; new ones join from Home.
function LoginModal({ onClose, onGoSignup, onForgotPassword, notice, onLoggedIn }: {
  onClose: () => void;
  onGoSignup: () => void;
  onForgotPassword: () => void;
  // One line shown at the top when login was opened right after a
  // password reset, so they know to use the new password.
  notice?: string;
  // Called with the account's artist profile id (null for a legacy account
  // that never made one) so the app can land them on their profile.
  onLoggedIn: (artistId: number | null) => void;
}) {
  const queryClient = useQueryClient();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!email.trim() || !email.includes("@")) { setError(tr("Enter a valid email address.")); return; }
    if (password.length < 8) { setError(tr("Password needs at least 8 characters.")); return; }
    setError("");
    setBusy(true);
    try {
      const res = await fetch("/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: email.trim(), password }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: unknown; user?: { artistId?: number | null } };
      if (!res.ok) throw new Error(typeof body.error === "string" ? body.error : "That didn't go through — try again.");
      await queryClient.invalidateQueries({ queryKey: ["platform"] });
      onLoggedIn(body.user?.artistId ?? null);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? tr(e.message) : tr("That didn't go through — try again."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-[#08050e]/95 sm:items-center" role="dialog" aria-modal="true" aria-label={tr("Log in")}>
      <div className="w-full max-w-md bg-[#1d1029] p-5 pb-safe">
        <div className="flex items-start justify-between">
          <div>
            <h3 className="font-display text-lg">{tr("LOG IN")}</h3>
            <p className="text-sm text-[var(--dim)]">{tr("Welcome back — your profile, uploads, and station are waiting.")}</p>
          </div>
          <button type="button" aria-label={tr("Close")} onClick={onClose} className="p-2 text-[var(--dim)]">
            <X size={20} /> {tr("Close")}
          </button>
        </div>
        {notice && <p role="status" className="mt-3 px-3 py-2 text-sm font-semibold">{notice}</p>}
        <form onSubmit={submit} className="mt-4 space-y-3">
          <div>
            <label htmlFor="login-email" className="text-sm font-medium">{tr("Email")}</label>
            <input id="login-email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder={tr("you@email.com")} className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]" />
          </div>
          <div>
            <label htmlFor="login-password" className="text-sm font-medium">{tr("Password")}</label>
            <div className="relative mt-1">
              <input id="login-password" type={showPassword ? "text" : "password"} autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder={tr("At least 8 characters")} className="w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 pr-20 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]" />
              <button type="button" onClick={() => setShowPassword((v) => !v)} aria-label={showPassword ? tr("Hide password") : tr("Show password")} aria-pressed={showPassword} className="absolute right-1 top-1/2 inline-flex -translate-y-1/2 items-center gap-1 p-2 text-[var(--dim)] hover:text-[var(--text)]">
                {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}<span className="text-[11px] font-bold">{showPassword ? tr("Hide") : tr("Show")}</span>
              </button>
            </div>
          </div>
          {error && <p role="alert" className="text-sm text-[var(--accent)]">{error}</p>}
          <button type="submit" disabled={busy} className="inline-flex w-full items-center justify-center gap-2 px-4 py-2.5 font-bold text-[var(--accent)] underline underline-offset-4 decoration-2 disabled:opacity-50">
            <LogIn size={17} /> {busy ? tr("Hold on…") : tr("Log in")}
          </button>
          <p className="text-center">
            <button type="button" onClick={onForgotPassword} className="text-sm font-semibold text-[var(--accent)]">{tr("Forgot password?")}</button>
          </p>
        </form>
        <p className="mt-3 text-center text-sm text-[var(--dim)]">
          {tr("New here?")} <button type="button" onClick={onGoSignup} className="font-bold text-[var(--accent)]">{tr("Sign up on the Home page")}</button>
        </p>
      </div>
    </div>
  );
}

// Forgot password: ask for a reset link by email. The answer is the same
// whether the email has an account or not, and it never claims an email
// was sent — delivery is by email once a mail service is configured, and
// by the founder by hand until then (see server/src/mail.ts).
function ForgotPasswordPage({ onBackToLogin }: { onBackToLogin: () => void }) {
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!email.trim() || !email.includes("@")) { setError(tr("Enter a valid email address.")); return; }
    setError("");
    setBusy(true);
    try {
      const res = await fetch("/auth/forgot-password", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: email.trim() }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: unknown };
      if (!res.ok) throw new Error(typeof body.error === "string" ? body.error : "That didn't go through — try again.");
      setSent(true);
    } catch (e) {
      setError(e instanceof Error ? tr(e.message) : tr("That didn't go through — try again."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-label={tr("Forgot password?")} className="mx-auto w-full max-w-md py-8">
      <h2 className="font-display text-lg">{tr("FORGOT PASSWORD?")}</h2>
      <p className="mt-1 text-sm text-[var(--dim)]">{tr("Enter the email on your account. If that email has an account, a reset link is on its way.")}</p>
      {sent ? (
        <div role="status" className="mt-4 px-3 py-3">
          <p className="text-sm font-semibold">{tr("If that email has an account, a reset link is on its way.")}</p>
          <p className="mt-1 text-sm text-[var(--dim)]">{tr("The link works once and expires in 1 hour. Check your spam folder too — and if no email arrives, contact the founder for help getting back in.")}</p>
        </div>
      ) : (
        <form onSubmit={submit} className="mt-4 space-y-3">
          <div>
            <label htmlFor="forgot-email" className="text-sm font-medium">{tr("Email")}</label>
            <input id="forgot-email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder={tr("you@email.com")} className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]" />
          </div>
          {error && <p role="alert" className="text-sm text-[var(--accent)]">{error}</p>}
          <button type="submit" disabled={busy} className="inline-flex w-full items-center justify-center gap-2 px-4 py-2.5 font-bold text-[var(--accent)] underline underline-offset-4 decoration-2 disabled:opacity-50">
            <KeyRound size={17} /> {busy ? tr("Hold on…") : tr("Send reset link")}
          </button>
        </form>
      )}
      <p className="mt-4 text-center text-sm text-[var(--dim)]">
        <button type="button" onClick={onBackToLogin} className="font-bold text-[var(--accent)]">{tr("Back to log in")}</button>
      </p>
    </section>
  );
}

// Set a new password from the reset link (/reset-password?token=… —
// works pasted cold). A link that is missing, expired, or already used
// gets one plain answer and the way to ask for a fresh one. Success
// signs out every old session server-side and lands on log in.
function ResetPasswordPage({ token, onRequestNew, onDone }: {
  token: string | null;
  onRequestNew: () => void;
  onDone: () => void;
}) {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [linkDead, setLinkDead] = useState(false);
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!token) return;
    if (password.length < 8) { setError(tr("Password needs at least 8 characters.")); return; }
    if (password !== confirm) { setError(tr("Those passwords don't match — try again.")); return; }
    setError("");
    setBusy(true);
    try {
      const res = await fetch("/auth/reset-password", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token, password }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: unknown };
      if (!res.ok) {
        const message = typeof body.error === "string" ? body.error : "That didn't go through — try again.";
        if (message.startsWith("That reset link")) setLinkDead(true);
        throw new Error(message);
      }
      onDone();
    } catch (e) {
      setError(e instanceof Error ? tr(e.message) : tr("That didn't go through — try again."));
    } finally {
      setBusy(false);
    }
  };

  const passwordField = (
    id: string,
    label: string,
    value: string,
    setValue: (v: string) => void,
  ) => (
    <div>
      <label htmlFor={id} className="text-sm font-medium">{label}</label>
      <div className="relative mt-1">
        <input id={id} type={showPassword ? "text" : "password"} autoComplete="new-password" value={value} onChange={(e) => setValue(e.target.value)} placeholder={tr("At least 8 characters")} className="w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 pr-20 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]" />
        <button type="button" onClick={() => setShowPassword((v) => !v)} aria-label={showPassword ? tr("Hide password") : tr("Show password")} aria-pressed={showPassword} className="absolute right-1 top-1/2 inline-flex -translate-y-1/2 items-center gap-1 p-2 text-[var(--dim)] hover:text-[var(--text)]">
          {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}<span className="text-[11px] font-bold">{showPassword ? tr("Hide") : tr("Show")}</span>
        </button>
      </div>
    </div>
  );

  return (
    <section aria-label={tr("Set a new password")} className="mx-auto w-full max-w-md py-8">
      <h2 className="font-display text-lg">{tr("SET A NEW PASSWORD")}</h2>
      {!token ? (
        <>
          <p role="alert" className="mt-2 text-sm text-[var(--accent)]">{tr("This reset link is missing its code, so it can't be used.")}</p>
          <p className="mt-4 text-center text-sm">
            <button type="button" onClick={onRequestNew} className="font-bold text-[var(--accent)]">{tr("Request a new reset link")}</button>
          </p>
        </>
      ) : (
        <>
          <p className="mt-1 text-sm text-[var(--dim)]">{tr("Pick a new password for your account. This signs you out everywhere else.")}</p>
          <form onSubmit={submit} className="mt-4 space-y-3">
            {passwordField("reset-password", tr("New password"), password, setPassword)}
            {passwordField("reset-password-confirm", tr("Confirm new password"), confirm, setConfirm)}
            {error && <p role="alert" className="text-sm text-[var(--accent)]">{error}</p>}
            {linkDead ? (
              <p className="text-center text-sm">
                <button type="button" onClick={onRequestNew} className="font-bold text-[var(--accent)]">{tr("Request a new reset link")}</button>
              </p>
            ) : (
              <button type="submit" disabled={busy} className="inline-flex w-full items-center justify-center gap-2 px-4 py-2.5 font-bold text-[var(--accent)] underline underline-offset-4 decoration-2 disabled:opacity-50">
                <KeyRound size={17} /> {busy ? tr("Hold on…") : tr("Reset password")}
              </button>
            )}
          </form>
        </>
      )}
    </section>
  );
}

// Front-page sign-up for Hosts, Artists & Listeners — the only place
// to sign up. Email, password and a name, plus the choice to join as
// an Artist (free), as a Host (Host Premium, $20/mo), or as a
// Listener (free — a name, a photo and a bio, no artist profile).
// Signing up creates (or claims) their artist profile server-side
// and Hosts get the host plan straight away — then they land right
// on their profile, no extra tap. A listener lands back on Home
// with their profile live in the payload.
function HomeSignupSection({ onOpenProfile, onSignedUpListener, onGoLogin, onForgotPassword, initialRole = "artist" }: {
  onOpenProfile: (artistId: number | null, welcome: string) => void;
  onSignedUpListener: (welcome: string) => void;
  onGoLogin: () => void;
  onForgotPassword: () => void;
  initialRole?: "artist" | "host" | "listener";
}) {
  const queryClient = useQueryClient();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [displayName, setDisplayName] = useState("");
  const [role, setRole] = useState<"artist" | "host" | "listener">(initialRole);
  const [bio, setBio] = useState("");
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  // Host-role signups continue into the Host plan checkout. Embedded
  // mode mounts the payment form right in this section; if the buyer
  // closes it unpaid, we still take them to their profile with the
  // finish-it-there line (the plan only activates on the webhook).
  const pendingProfileRef = useRef<{ artistId: number | null } | null>(null);
  const checkout = useEmbeddedCheckout({
    onEmbeddedClose: () => {
      const pending = pendingProfileRef.current;
      if (pending) {
        pendingProfileRef.current = null;
        onOpenProfile(pending.artistId, tr("You're in — welcome to The Majik Room. Your host plan didn't start — finish it from the Host section on your profile."));
      }
    },
  });

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!email.trim() || !email.includes("@")) { setError(tr("Enter a valid email address.")); return; }
    if (password.length < 8) { setError(tr("Password needs at least 8 characters.")); return; }
    if (!displayName.trim()) { setError(role === "listener" ? tr("Enter your listener name — that's the name on your profile.") : tr("Enter your artist name — that's the name on your profile.")); return; }
    setError("");
    setBusy(true);
    try {
      if (role === "listener") {
        const res = await fetch("/auth/signup-listener", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ email: email.trim(), password, displayName: displayName.trim(), bio: bio.trim() }),
        });
        const body = (await res.json().catch(() => ({}))) as { error?: unknown };
        if (!res.ok) throw new Error(typeof body.error === "string" ? body.error : "That didn't go through — try again.");
        // The profile photo rides the profile-edit action, the
        // same door artist photos use. The account already exists
        // at this point, so a photo that fails never costs the
        // signup — it can be set later from the profile card.
        if (photoFile) {
          try {
            const avatar = await fileToBase64(photoFile);
            await api.updateListenerProfile({ bio: bio.trim(), avatar });
          } catch { /* the photo can be set from the listener profile card */ }
        }
        await queryClient.invalidateQueries({ queryKey: ["platform"] });
        onSignedUpListener(tr("You're in — welcome to The Majik Room. Your listener profile is live: your name, your photo, your bio. Listening stays free."));
        return;
      }
      const res = await fetch("/auth/signup", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: email.trim(), password, displayName: displayName.trim() }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: unknown; user?: { artistId?: number | null } };
      if (!res.ok) throw new Error(typeof body.error === "string" ? body.error : "That didn't go through — try again.");
      // The account comes back owning its artist profile — claimed when an
      // unowned profile already carried the name, created fresh otherwise.
      const artistId: number | null = body.user?.artistId ?? null;
      let welcome = tr("You're in — welcome to The Majik Room. This is your profile.");
      if (role === "host" && artistId != null) {
        try {
          const hostResult = await api.subscribePremium({ artistId, kind: "host_premium", billing: "month", subscriberName: displayName.trim(), email: email.trim() });
          if (hostResult.checkoutClientSecret) pendingProfileRef.current = { artistId };
          if (checkout.startCheckout(hostResult)) return;
          welcome = tr("You're in — welcome to The Majik Room. Your Host Premium is on — $20/mo, your station is ready.");
        } catch {
          welcome = tr("You're in — welcome to The Majik Room. Your host plan didn't start — finish it from the Host section on your profile.");
        }
      }
      await queryClient.invalidateQueries({ queryKey: ["platform"] });
      onOpenProfile(artistId, welcome);
    } catch (e) {
      setError(e instanceof Error ? tr(e.message) : tr("That didn't go through — try again."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section id="home-signup" aria-label={tr("Sign up")} className="scroll-mt-40 pt-3">
      <div className="p-3 sm:p-4">
        <h2 className="font-display text-lg">{tr("JOIN THE MAJIK ROOM")}</h2>
        <p className="mt-0.5 text-[13px] text-[var(--dim)]">{tr("Sign up as an Artist, a Host, or a Listener. Listening stays free for everybody — an account is for running your profile, uploads, shop, and station, or for holding your listener name, photo and bio.")}</p>
        <form onSubmit={submit} className="mt-3 space-y-2.5">
          <div>
            <span className="text-[13px] font-medium">{tr("Sign up as")}</span>
            <div role="radiogroup" aria-label={tr("Sign up as")} className="mt-1 grid grid-cols-3 gap-2">
              <button
                type="button"
                role="radio"
                aria-checked={role === "artist"}
                onClick={() => setRole("artist")}
                className={`min-h-11 px-2.5 py-2 text-left ${role === "artist" ? "text-[var(--accent)] underline underline-offset-4 decoration-2" : "text-[var(--dim)]"}`}
              >
                <span className="block text-[13px] font-bold">{tr("Artist — Free")}</span>
                <span className="mt-0.5 block text-[11px] text-[var(--dim)]">{tr("Upload, sell, get tipped")}</span>
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={role === "host"}
                onClick={() => setRole("host")}
                className={`min-h-11 px-2.5 py-2 text-left ${role === "host" ? "text-[var(--accent)] underline underline-offset-4 decoration-2" : "text-[var(--dim)]"}`}
              >
                <span className="block text-[13px] font-bold">{tr("Host — $20/mo")}</span>
                <span className="mt-0.5 block text-[11px] text-[var(--dim)]">{tr("Host Premium — your own station, go live, take submissions")}</span>
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={role === "listener"}
                onClick={() => setRole("listener")}
                className={`min-h-11 px-2.5 py-2 text-left ${role === "listener" ? "text-[var(--accent)] underline underline-offset-4 decoration-2" : "text-[var(--dim)]"}`}
              >
                <span className="block text-[13px] font-bold">{tr("Listener — Free")}</span>
                <span className="mt-0.5 block text-[11px] text-[var(--dim)]">{tr("A name, a photo, a bio — listening stays free")}</span>
              </button>
            </div>
          </div>
          {role === "host" && (
            <p className="text-[12px] leading-relaxed text-[#cfcfd4]">{tr("Hosting runs through Host Premium — $20/month: your own station, go live, artists submit songs to you. Uploads are free with your premium. Billing runs through Stripe's secure checkout when you sign up. Cancel anytime and you keep your free artist account and all your tracks.")}{" "}{tr("Access to go live is granted upon successful payment of the host subscription.")}</p>
          )}
          <div>
            <label htmlFor="home-signup-email" className="text-[13px] font-medium">{tr("Email")}</label>
            <input id="home-signup-email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder={tr("you@email.com")} className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-[13px] outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]" />
          </div>
          <div>
            <label htmlFor="home-signup-name" className="text-[13px] font-medium">{role === "listener" ? tr("Listener name") : tr("Artist name")}</label>
            <input id="home-signup-name" type="text" autoComplete="off" value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder={role === "listener" ? tr("Your listener name") : tr("Your artist name")} maxLength={80} className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-[13px] outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]" />
            <p className="mt-1 text-[11px] text-[var(--dim)]">{role === "listener" ? tr("This is the name on your listener profile — it's yours everywhere you join a house, comment and chat.") : tr("This is the name on your artist profile — use the same name if you already have a profile here.")}</p>
          </div>
          {role === "listener" && (
            <>
              <div>
                <label htmlFor="home-signup-bio" className="text-[13px] font-medium">{tr("Bio")}</label>
                <textarea id="home-signup-bio" value={bio} onChange={(e) => setBio(e.target.value)} placeholder={tr("A line or two about you")} maxLength={600} rows={3} className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-[13px] outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]" />
              </div>
              <div>
                <label htmlFor="home-signup-photo" className="text-[13px] font-medium">{tr("Profile photo")}</label>
                <input id="home-signup-photo" type="file" accept="image/*" onChange={(e) => setPhotoFile(e.target.files?.[0] ?? null)} className="mt-1 block w-full text-[13px] text-[var(--dim)]" />
                <p className="mt-1 text-[11px] text-[var(--dim)]">{tr("Optional — you can add or change it anytime from your profile.")}</p>
              </div>
            </>
          )}
          <div>
            <label htmlFor="home-signup-password" className="text-[13px] font-medium">{tr("Password")}</label>
            <div className="relative mt-1">
              <input id="home-signup-password" type={showPassword ? "text" : "password"} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder={tr("At least 8 characters")} className="w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 pr-20 text-[13px] outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]" />
              <button type="button" onClick={() => setShowPassword((v) => !v)} aria-label={showPassword ? tr("Hide password") : tr("Show password")} aria-pressed={showPassword} className="absolute right-1 top-1/2 inline-flex -translate-y-1/2 items-center gap-1 p-1.5 text-[var(--dim)] hover:text-[var(--text)]">
                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}<span className="text-[11px] font-bold">{showPassword ? tr("Hide") : tr("Show")}</span>
              </button>
            </div>
          </div>
          {error && <p role="alert" className="text-[13px] text-[var(--accent)]">{error}</p>}
          {checkout.checkoutNode}
          <button type="submit" disabled={busy} className="inline-flex w-full items-center justify-center gap-2 px-3 py-2 text-[13px] font-bold text-[var(--accent)] underline underline-offset-4 decoration-2 disabled:opacity-50">
            <UserPlus size={15} /> {busy ? tr("Hold on…") : role === "host" ? tr("Create my account & start hosting") : role === "listener" ? tr("Create my listener profile") : tr("Create my account")}
          </button>
          <p className="text-[11px] text-[var(--dim)]">{role === "listener" ? tr("A listener profile is a name, a photo and a bio — no uploads, no premium, and listening stays free.") : tr("One account per artist. Uploads are free with a premium — Host Premium is $20/month for your own station.")}</p>
          <p className="text-center text-[13px] text-[var(--dim)]">
            {tr("Already have an account?")} <button type="button" onClick={onGoLogin} className="font-bold text-[var(--accent)]">{tr("Log in")}</button>
            {" · "}
            <button type="button" onClick={onForgotPassword} className="font-bold text-[var(--accent)]">{tr("Forgot password?")}</button>
          </p>
        </form>
      </div>
    </section>
  );
}

// Signed-in Home (item: no sign-up form for people already in): a slim
// welcome strip with the four doors they actually use. Signed-out Home
// keeps the sign-up form exactly as it was.
function HomeWelcomeStrip({ name, unread, isHost, isLive, onProfile, onMessages, onGoLive, onBecomeHost }: {
  name: string;
  unread: number;
  isHost: boolean;
  isLive: boolean;
  onProfile: () => void;
  onMessages: () => void;
  onGoLive: () => void;
  onBecomeHost: () => void;
}) {
  const shortcut = "inline-flex min-h-11 items-center gap-1.5 px-2 py-2 text-[13px] font-bold text-[var(--accent)] underline underline-offset-4";
  return (
    <section aria-label={tr("Welcome back, {a}", { a: name })} className="pt-3">
      <div className="flex flex-wrap items-center gap-2 px-1 py-2">
        <p className="font-display min-w-0 truncate text-base">{tr("Welcome back, {a}", { a: name })}</p>
        <div className="flex flex-wrap items-center gap-1.5">
          <button type="button" onClick={onProfile} className={shortcut}>
            <User size={15} className="text-[var(--accent)]" /> {tr("My profile")}
          </button>
          <button type="button" onClick={onMessages} className={`${shortcut} relative`}>
            <MessageCircle size={15} className="text-[var(--accent)]" /> {tr("Messages")}
            {unread > 0 && (
              <span className="flex h-5 min-w-5 items-center justify-center px-1 text-[11px] font-bold text-[#ff5a6e]" aria-label={countLabel(unread, "{a} unread message", "{a} unread messages")}>{unread}</span>
            )}
          </button>
          {isHost ? (
            <button type="button" onClick={onGoLive} className={shortcut}>
              <RadioTower size={15} className="text-[var(--accent)]" /> {isLive ? tr("Your station") : tr("Go live")}
            </button>
          ) : (
            <button type="button" onClick={onBecomeHost} className={shortcut}>
              <RadioTower size={15} className="text-[var(--accent)]" /> {tr("Become a Host — $20/mo")}
            </button>
          )}
        </div>
      </div>
    </section>
  );
}

// One slim line under the hero so a visitor hears music in one tap:
// the featured spotlight track when one is live, otherwise the most
// played public track (newest wins a tie). One line — the front page
// stays simple, artists stay on the Artists tab.
function HearRoomStrip({ track, isCurrent, playing, onPlay, onOpenArtist }: {
  track: Track | null;
  isCurrent: boolean;
  playing: boolean;
  onPlay: (t: Track) => void;
  onOpenArtist: (artistId: number) => void;
}) {
  const isPlayingThis = !!track && isCurrent && playing;
  return (
    <div className="relative z-10 mx-auto max-w-5xl px-4 sm:px-6">
      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 py-1.5">
        <span className="font-display shrink-0 text-[13px] uppercase tracking-wide text-[var(--accent)]">{tr("Hear the room")}</span>
        {track ? (
          <>
            <button
              type="button"
              onClick={() => onPlay(track)}
              aria-label={isPlayingThis ? tr("Pause {a}", { a: track.title }) : tr("Play {a} by {b}", { a: track.title, b: track.artistName })}
              className="flex min-h-11 shrink-0 items-center gap-1.5 whitespace-nowrap px-1 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2"
            >
              {isPlayingThis ? <Pause size={17} /> : <Play size={17} className="ml-0.5" />}
              {isPlayingThis ? tr("Pause") : tr("Play")}
            </button>
            <button
              type="button"
              onClick={() => onOpenArtist(track.artistId)}
              aria-label={tr("Open {a}'s profile", { a: track.artistName })}
              className="min-w-[10rem] flex-1 text-left text-sm leading-snug"
            >
              <span className="font-semibold break-words">{track.title}</span>
              <span className="text-[var(--dim)] break-words"> — {track.artistName}</span>
            </button>
          </>
        ) : (
          <p className="min-w-0 flex-1 text-sm text-[var(--dim)]">{tr("No songs yet")}</p>
        )}
      </div>
    </div>
  );
}

// Stripe sends people back to /?payment=success&kind=… (hosted Checkout)
// or /?connect=done (Connect onboarding). The first-load effect rewrites
// the address bar without those params, so the confirmation line has to
// be read from the URL during initial state setup — before any effect
// can strip it — and shown through the usual welcome banner.
function stripeReturnMessage(): string {
  if (typeof window === "undefined") return "";
  const params = new URLSearchParams(window.location.search);
  if (params.get("connect") === "done") {
    return tr("Stripe connected — you're set to get paid from Your Money on your profile.");
  }
  const payment = params.get("payment");
  if (payment === "cancelled") {
    return tr("Payment cancelled — nothing was charged.");
  }
  if (payment === "success") {
    switch (params.get("kind")) {
      case "host":
        return tr("Payment received — your Host plan is active. Your station is ready.");
      case "shelf":
        return tr("Payment received — your Reel Shelf is on. Your reel slots are open.");
      case "highlight":
        return tr("Payment received — your reel is in line for the front page. Watch your profile for its turn.");
      case "artist_premium":
        return tr("Payment received — Artist Premium is on. Your badge, monthly boosts and reel spot are live, and your profile is yours to pimp from the Pimp My Room tab.");
      case "host_premium":
        return tr("Payment received — Host Premium is on. Your room, badge, monthly boosts and reel spot are live — pimp your station from the Pimp My Room tab.");
      case "tip":
        return tr("Payment received — thank you for the tip!");
      case "boost":
        return tr("Payment received — your boost is on!");
      case "shop":
        return tr("Payment received — thank you for your order!");
    }
  }
  return "";
}

// One sound at a time, house-wide: the sticky player and a live room's
// broadcast are separate <audio> elements that used to play over each
// other. Every audible song player registers here; when one starts, it
// claims the bus and every other registered element pauses. An element
// paused BY the bus is marked, so the room's station sync won't
// auto-resume a broadcast the listener replaced with another song —
// the mark clears when that element next plays (its own 'play' event
// claims the bus), which is exactly the room's own play control path.
const audioBus = new Set<HTMLMediaElement>();
const busPausedEls = new WeakSet<HTMLMediaElement>();
function registerAudio(el: HTMLMediaElement) {
  audioBus.add(el);
}
function unregisterAudio(el: HTMLMediaElement) {
  audioBus.delete(el);
  busPausedEls.delete(el);
}
function claimAudio(el: HTMLMediaElement) {
  busPausedEls.delete(el);
  for (const other of audioBus) {
    if (other !== el && !other.paused) {
      busPausedEls.add(other);
      other.pause();
    }
  }
}
function wasBusPaused(el: HTMLMediaElement) {
  return busPausedEls.has(el);
}

// Media Session (locked-screen playback): Android Chrome throttles a
// hidden/locked tab hard, and an <audio> element the OS doesn't know
// is a media player can be paused or left behind when a track ends.
// Registering the playing element with the Media Session API tells the
// OS this tab is a music player: the song keeps rolling with the
// screen off, the lock screen shows the track and offers play/pause
// (and, for the sticky player, next/previous), and the browser keeps
// delivering the element's events in the background. Two players share
// the one session, so ownership is claimed by whichever player
// currently has a track: it installs its handlers and metadata, and
// only the owner clears them again. Everything is guarded — browsers
// without the API simply skip it.
type MediaSessionInfo = { title: string; artist: string; coverUrl?: string | null } | null;
type MediaSessionHandlers = {
  onPlay: () => void;
  onPause: () => void;
  onNext?: () => void;
  onPrev?: () => void;
};
let mediaSessionOwner: object | null = null;
function useMediaSession(
  audioRef: RefObject<HTMLAudioElement | null>,
  info: MediaSessionInfo,
  handlers: MediaSessionHandlers,
) {
  const tokenRef = useRef<object | null>(null);
  if (tokenRef.current === null) tokenRef.current = {};
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;
  const infoRef = useRef(info);
  infoRef.current = info;
  const hasInfo = info != null;
  const infoKey = info ? `${info.title}\0${info.artist}\0${info.coverUrl ?? ""}` : "";

  // Claim the session (handlers + playback state) while this player
  // has a track; release it on unmount if we still own it.
  useEffect(() => {
    if (!hasInfo) return;
    if (!("mediaSession" in navigator)) return;
    const audio = audioRef.current;
    if (!audio) return;
    const token = tokenRef.current!;
    mediaSessionOwner = token;
    const ms = navigator.mediaSession;
    const setHandler = (action: MediaSessionAction, fn: MediaSessionActionHandler | null) => {
      try { ms.setActionHandler(action, fn); } catch { /* unsupported action */ }
    };
    setHandler("play", () => handlersRef.current.onPlay());
    setHandler("pause", () => handlersRef.current.onPause());
    setHandler("nexttrack", handlersRef.current.onNext ? () => handlersRef.current.onNext!() : null);
    setHandler("previoustrack", handlersRef.current.onPrev ? () => handlersRef.current.onPrev!() : null);
    const onPlay = () => { try { ms.playbackState = "playing"; } catch { /* no-op */ } };
    const onPause = () => { try { ms.playbackState = "paused"; } catch { /* no-op */ } };
    audio.addEventListener("play", onPlay);
    audio.addEventListener("pause", onPause);
    audio.addEventListener("ended", onPause);
    try { ms.playbackState = audio.paused ? "paused" : "playing"; } catch { /* no-op */ }
    return () => {
      audio.removeEventListener("play", onPlay);
      audio.removeEventListener("pause", onPause);
      audio.removeEventListener("ended", onPause);
      if (mediaSessionOwner === token) {
        mediaSessionOwner = null;
        setHandler("play", null);
        setHandler("pause", null);
        setHandler("nexttrack", null);
        setHandler("previoustrack", null);
        try { ms.metadata = null; ms.playbackState = "none"; } catch { /* no-op */ }
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasInfo]);

  // Metadata follows the current track, but only the owner's writes
  // land — a player with no track never wipes the other's lock screen.
  useEffect(() => {
    if (!("mediaSession" in navigator)) return;
    const token = tokenRef.current!;
    if (!infoRef.current) {
      if (mediaSessionOwner === token) {
        try { navigator.mediaSession.metadata = null; } catch { /* no-op */ }
      }
      return;
    }
    mediaSessionOwner = token;
    const infoNow = infoRef.current;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: infoNow.title,
        artist: infoNow.artist,
        album: "The Majik Room",
        artwork: infoNow.coverUrl ? [{ src: infoNow.coverUrl }] : [],
      });
    } catch { /* no-op */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [infoKey]);
}

// The media viewer (White, 2026-12-21): ONE tap-to-expand viewer for
// every uploaded photo and reel on the site — "tap them and they
// expand to actually see the photos and watch the reels." Any surface
// hands it a set of items (a profile's Reel Shelf, a Photos gallery,
// a single banner…) via openMedia(); MediaViewerHost renders the one
// overlay. Photos show full, uncropped. Reels play in the viewer with
// sound and native controls, and the viewer's <video> rides the audio
// bus like every other player, so a reel never layers over a song or
// a broadcast. Comments live in the viewer too (media_comments on the
// server): the thread for the item on screen, a count said once, a
// write box for signed-in artists, the join door for guests.
type MediaItem = {
  kind: "image" | "video";
  src: string;
  label: string;
  // The comment thread this item carries (server key scheme — see
  // resolveMediaTarget in server/src/actions.ts). Items without a
  // target simply show no comments section.
  targetType?: "reel" | "photo";
  targetKey?: string;
  // The artist the media belongs to — drives the "media owner can
  // delete comments on their own media" rule in the thread.
  ownerArtistId?: number;
};

let mediaViewerState: { items: MediaItem[]; index: number; nonce: number } | null = null;
const mediaViewerListeners = new Set<() => void>();
function emitMediaViewer() {
  for (const fn of mediaViewerListeners) fn();
}
function subscribeMediaViewer(fn: () => void): () => void {
  mediaViewerListeners.add(fn);
  return () => {
    mediaViewerListeners.delete(fn);
  };
}
function openMedia(items: MediaItem[], index = 0) {
  if (items.length === 0) return;
  mediaViewerState = {
    items,
    index: Math.min(Math.max(index, 0), items.length - 1),
    nonce: Date.now(),
  };
  emitMediaViewer();
}
function closeMedia() {
  mediaViewerState = null;
  emitMediaViewer();
}

function MediaViewerHost({
  viewerArtistId,
  viewerIsFounder,
  artists,
  onGoSignup,
}: {
  viewerArtistId: number | null;
  viewerIsFounder: boolean;
  artists: Artist[];
  onGoSignup: () => void;
}) {
  const state = useSyncExternalStore(subscribeMediaViewer, () => mediaViewerState);
  const [index, setIndex] = useState(0);
  useEffect(() => {
    if (state) setIndex(state.index);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state?.nonce]);
  const items = state?.items ?? [];
  const item = items.length > 0 ? items[Math.min(index, items.length - 1)] : undefined;
  const step = (dir: 1 | -1) => {
    if (items.length < 2) return;
    setIndex((i) => (i + dir + items.length) % items.length);
  };

  // Escape closes the viewer — capture phase + stopPropagation, so a
  // dialog underneath (the viewer can open over the Buy dialog) does
  // not close with it. Arrows step the set.
  useEffect(() => {
    if (!state) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        closeMedia();
      } else if (e.key === "ArrowLeft") {
        step(-1);
      } else if (e.key === "ArrowRight") {
        step(1);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, items.length, index]);

  if (!state || !item) return null;
  const many = items.length > 1;
  return (
    <div
      className="fixed inset-0 z-[80] flex flex-col bg-black/95"
      role="dialog"
      aria-modal="true"
      aria-label={item.label}
      onClick={(e) => {
        if (e.target === e.currentTarget) closeMedia();
      }}
    >
      <div className="flex items-center gap-3 px-4 pb-2 pt-safe">
        <p className="min-w-0 flex-1 truncate pt-2 text-sm font-semibold text-white">{item.label}</p>
        <button
          type="button"
          onClick={closeMedia}
          className="inline-flex min-h-11 shrink-0 items-center gap-1.5 px-3 py-2 text-sm font-bold text-white"
        >
          <X size={18} /> {tr("Close")}
        </button>
      </div>
      <div
        className="flex min-h-0 flex-1 items-center justify-center px-3"
        onClick={(e) => {
          if (e.target === e.currentTarget) closeMedia();
        }}
      >
        {item.kind === "image" ? (
          <img
            key={item.src}
            src={item.src}
            alt={item.label}
            className="max-h-full max-w-full object-contain"
          />
        ) : (
          <video
            key={item.src}
            src={item.src}
            controls
            autoPlay
            playsInline
            aria-label={item.label}
            className="max-h-full max-w-full bg-black object-contain"
            ref={(el) => {
              if (!el) return;
              registerAudio(el);
              return () => unregisterAudio(el);
            }}
            onPlay={(e) => claimAudio(e.currentTarget)}
          />
        )}
      </div>
      {many && (
        <div className="flex items-center justify-center gap-4 px-4 py-2">
          <button
            type="button"
            onClick={() => step(-1)}
            className="inline-flex min-h-11 items-center gap-1 px-3 py-2 text-sm font-bold text-white"
          >
            <ChevronLeft size={17} /> {tr("Prev")}
          </button>
          <span className="text-xs font-semibold text-[#cfcfd4]">
            {Math.min(index, items.length - 1) + 1} {tr("of")} {items.length}
          </span>
          <button
            type="button"
            onClick={() => step(1)}
            className="inline-flex min-h-11 items-center gap-1 px-3 py-2 text-sm font-bold text-white"
          >
            {tr("Next")} <ChevronRight size={17} />
          </button>
        </div>
      )}
      {item.targetType && item.targetKey && (
        <MediaViewerComments
          key={`${item.targetType}:${item.targetKey}`}
          item={item}
          viewerArtistId={viewerArtistId}
          viewerIsFounder={viewerIsFounder}
          artists={artists}
          onGoSignup={onGoSignup}
        />
      )}
      <div className="pb-safe" />
    </div>
  );
}

// The comment thread inside the media viewer: the words on the reel
// or photo on screen. Guests read; signed-in artists write (the house
// rule everywhere). Delete wears the house two-tap confirm and is
// offered to the comment's author, the media's owner, and the founder
// — the server enforces the same three.
function MediaViewerComments({
  item,
  viewerArtistId,
  viewerIsFounder,
  artists,
  onGoSignup,
}: {
  item: MediaItem;
  viewerArtistId: number | null;
  viewerIsFounder: boolean;
  artists: Artist[];
  onGoSignup: () => void;
}) {
  const queryClient = useQueryClient();
  const [body, setBody] = useState("");
  const [error, setError] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const targetType = item.targetType as "reel" | "photo";
  const targetKey = item.targetKey as string;
  const thread = useQuery({
    queryKey: ["mediaComments", targetType, targetKey],
    queryFn: () => api.listMediaComments({ targetType, targetKey }),
  });
  const invalidate = () =>
    void queryClient.invalidateQueries({ queryKey: ["mediaComments", targetType, targetKey] });
  const post = useMutation({
    mutationFn: () => api.addMediaComment({ targetType, targetKey, body: body.trim() }),
    onSuccess: () => {
      setBody("");
      setError("");
      invalidate();
    },
    onError: (e) => setError(e instanceof Error ? tr(e.message) : tr("That comment didn't go through.")),
  });
  const remove = useMutation({
    mutationFn: (commentId: number) => api.deleteMediaComment({ commentId }),
    onSuccess: () => {
      setConfirmDeleteId(null);
      invalidate();
    },
    onError: (e) => setError(e instanceof Error ? tr(e.message) : tr("That delete didn't go through.")),
  });
  const comments = thread.data?.comments ?? [];
  const canDelete = (c: { authorArtistId: number }) =>
    viewerArtistId != null &&
    (viewerIsFounder || c.authorArtistId === viewerArtistId || item.ownerArtistId === viewerArtistId);
  return (
    <section aria-label={tr("Comments on {a}", { a: item.label })} className="flex min-h-0 flex-col px-4">
      <h4 className="text-xs font-bold tracking-wide text-[#cfcfd4]">
        {tr("Comments ({a})", { a: thread.data?.count ?? 0 })}
      </h4>
      <div className="mt-2 min-h-0 overflow-y-auto" style={{ maxHeight: "26vh" }}>
        {thread.isLoading ? (
          <p className="text-sm text-[#cfcfd4]">{tr("Loading comments…")}</p>
        ) : comments.length === 0 ? (
          <p className="text-sm text-[#cfcfd4]">{tr("No comments yet — say the first word.")}</p>
        ) : (
          <ul className="space-y-3 pr-1">
            {comments.map((c) => {
              const author = artists.find((a) => a.id === c.authorArtistId);
              return (
                <li key={c.id}>
                  <div className="flex items-baseline gap-2">
                    <img src={c.authorAvatarUrl ?? defaultAvatar} alt="" className="h-6 w-6 shrink-0 translate-y-1 rounded-full object-cover" />
                    <span className="min-w-0 break-words text-sm font-bold text-white" style={pimpNameStyleProps(author?.pimpProfile?.nameStyle)}>
                      {c.authorName}
                    </span>
                    <span className="shrink-0 text-[11px] text-[#9a9aa2]">
                      {new Date(c.createdAt).toLocaleDateString(currentLocale(), { month: "short", day: "numeric" })} ·{" "}
                      {new Date(c.createdAt).toLocaleTimeString(currentLocale(), { hour: "numeric", minute: "2-digit" })}
                    </span>
                    {canDelete(c) &&
                      (confirmDeleteId === c.id ? (
                        <button
                          type="button"
                          disabled={remove.isPending}
                          onClick={() => remove.mutate(c.id)}
                          className="ml-auto inline-flex min-h-11 shrink-0 items-center px-2 text-xs font-bold text-[#ff5a6e] underline underline-offset-4 decoration-2 disabled:opacity-50"
                        >
                          {tr("Delete?")}
                        </button>
                      ) : (
                        <button
                          type="button"
                          aria-label={tr("Delete comment by {a}", { a: c.authorName })}
                          onClick={() => setConfirmDeleteId(c.id)}
                          className="ml-auto inline-flex min-h-11 shrink-0 items-center gap-1 px-1 text-xs font-bold text-[#ff5a6e]"
                        >
                          <Trash2 size={14} /> {tr("Delete")}
                        </button>
                      ))}
                  </div>
                  <p className="ml-8 whitespace-pre-wrap break-words text-sm text-[#e6e6e9]">{c.body}</p>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      {viewerArtistId == null ? (
        <button
          type="button"
          onClick={onGoSignup}
          className="min-h-11 w-full px-3 py-2 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2"
        >
          {tr("Join free to comment")}
        </button>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!body.trim()) {
              setError(tr("Write a comment first."));
              return;
            }
            setError("");
            post.mutate();
          }}
          className="py-2"
        >
          <div className="flex items-end gap-2">
            <div className="min-w-0 flex-1">
              <label htmlFor={`media-comment-${targetType}-${targetKey}`} className="sr-only">
                {tr("Comment on {a}", { a: item.label })}
              </label>
              <input
                id={`media-comment-${targetType}-${targetKey}`}
                {...FIELDS.addMediaComment.body}
                value={body}
                onChange={(e) => setBody(e.target.value)}
                placeholder={tr("Say something…")}
                className="w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-white outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]"
              />
            </div>
            <button
              type="submit"
              disabled={post.isPending}
              className="inline-flex min-h-11 shrink-0 items-center px-3 py-2 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2 disabled:opacity-50"
            >
              {post.isPending ? tr("Posting…") : tr("Post comment")}
            </button>
          </div>
          {error && (
            <p role="alert" className="mt-1.5 text-sm text-[#ff8f9d]">
              {error}
            </p>
          )}
        </form>
      )}
    </section>
  );
}

export function App() {
  const queryClient = useQueryClient();

  // Deep links: the URL the page was opened with decides the first view
  // (/artist/<slug>, /track/<id>, /?tab=… — see routing.ts). Artist and
  // track links resolve once the platform data lands.
  const [initialRoute] = useState<Route>(() =>
    typeof window === "undefined"
      ? { kind: "tab", tab: "listen", sessionId: null }
      : parseRoute(window.location.pathname, window.location.search),
  );
  const [tab, setTab] = useState<AppTab>(
    initialRoute.kind === "tab" ? initialRoute.tab
    : initialRoute.kind === "artist" || initialRoute.kind === "track" ? "profile"
    : initialRoute.kind === "station" ? "live"
    : "listen",
  );
  // Forgot/reset password pages live over the tabs: a cold
  // /reset-password?token=… link (or the Forgot password? link) shows
  // the form instead of a tab; any tab/profile move clears it.
  const [authView, setAuthView] = useState<{ kind: "forgot" } | { kind: "reset"; token: string | null } | null>(
    initialRoute.kind === "forgot-password" ? { kind: "forgot" }
    : initialRoute.kind === "reset-password" ? { kind: "reset", token: initialRoute.token }
    : null,
  );
  const [profileArtistId, setProfileArtistId] = useState<number | null>(null);
  // Every tab starts at the top — never carry the old tab's scroll depth
  // into the next one. Layout effect so it lands before paint. The page
  // does not scroll on the window: sdk-base.css pins the generated-space
  // root fixed to the viewport with overflow:auto, so that element is the
  // scroller and window.scrollTo() is a no-op here. (A highlighted track
  // from a /track/<id> link scrolls itself into view after this.)
  useLayoutEffect(() => {
    const scroller = document.querySelector<HTMLElement>("[data-generated-space-root]");
    if (scroller) scroller.scrollTop = 0;
    else window.scrollTo(0, 0);
  }, [tab, profileArtistId, authView]);
  const [profileTabRequest, setProfileTabRequest] = useState<{ tab: ProfileTab | null; n: number }>({
    tab: initialRoute.kind === "track" ? "songs" : null,
    n: 0,
  });
  const [profileReturnTab, setProfileReturnTab] = useState<Exclude<AppTab, "profile">>(
    initialRoute.kind === "tab" && initialRoute.tab !== "profile" ? initialRoute.tab : "artists",
  );
  const [tunedSessionId, setTunedSessionId] = useState<number | null>(
    initialRoute.kind === "tab" ? initialRoute.sessionId : null,
  );
  // The track a /track/<id> link (or a search result) pointed at —
  // highlighted on the artist's Songs list, never auto-played.
  const [highlightTrackId, setHighlightTrackId] = useState<number | null>(
    initialRoute.kind === "track" ? initialRoute.trackId : null,
  );
  // History bookkeeping: idx is this entry's position in the stack we
  // pushed (0 = the entry the page loaded on, so Back would leave the
  // site); navCount stops a slow deep-link resolution from yanking
  // someone who already tapped somewhere else.
  const historyIdxRef = useRef(0);
  const navCountRef = useRef(0);
  const pendingDeepLinkRef = useRef<Route | null>(
    initialRoute.kind === "artist" || initialRoute.kind === "track" || initialRoute.kind === "station" ? initialRoute : null,
  );
  // A named station link (/live/<slug>) that landed on an off-air
  // station: the Live tab scrolls this station's directory card into
  // view so the link never looks dead.
  const [focusStationId, setFocusStationId] = useState<number | null>(null);
  const dataRef = useRef<Platform | undefined>(undefined);
  const [listenerName, setListenerName] = useState<string>(() => {
    try { return localStorage.getItem("mp-listener-name") ?? ""; } catch { return ""; }
  });
  // Battle votes never ask for a name: logged-out voters are tied to this
  // per-browser id (kept in localStorage); logged-in voters are tied to
  // their account instead.
  const [voterKey] = useState<string>(() => {
    try {
      const existing = localStorage.getItem("mp-voter-id");
      if (existing) return existing;
      const fresh =
        typeof crypto !== "undefined" && "randomUUID" in crypto
          ? crypto.randomUUID()
          : `v-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
      localStorage.setItem("mp-voter-id", fresh);
      return fresh;
    } catch {
      return "v-anon";
    }
  });
  // The platform query is keyed by the listener's browser id: the server
  // scopes private listener data (saved songs, queue, spend totals) to
  // that browser (or the account when logged in), so knowing someone's
  // display name is never enough to read their rows.
  const platform = useQuery({
    queryKey: ["platform", voterKey],
    queryFn: () => api.getPlatform({ voterKey }),
  });
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["platform"] });
  // Publish Stripe's public key for embedded checkouts (null = hosted
  // fallback). Any purchase surface can then mount the payment form
  // in place instead of sending the buyer to Stripe's page.
  useEffect(() => {
    setStripePublishableKey(platform.data?.stripePublishableKey ?? null);
  }, [platform.data?.stripePublishableKey]);
  const [menuOpen, setMenuOpen] = useState(false);
  // Publish the sticky header's real height as a CSS var so sticky
  // sub-bars and scroll offsets sit exactly below it at every width
  // (the three-row header changes height with viewport/language).
  const headerRef = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    const el = headerRef.current;
    if (!el) return;
    const publish = () =>
      document.documentElement.style.setProperty("--app-header-h", `${el.offsetHeight}px`);
    publish();
    const ro = new ResizeObserver(publish);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // Publish fixed player height so content clearance matches wrap height.
  useLayoutEffect(() => {
    const publish = () => {
      const el = document.querySelector<HTMLElement>("[data-player-bar]");
      document.documentElement.style.setProperty("--player-h", el ? `${el.offsetHeight}px` : "0px");
    };
    publish();
    const ro = new ResizeObserver(publish);
    const el = document.querySelector<HTMLElement>("[data-player-bar]");
    if (el) ro.observe(el);
    const t = window.setTimeout(publish, 300);
    return () => { ro.disconnect(); window.clearTimeout(t); };
  });
  // Language: re-render the whole tree when the dictionary loads/changes.
  useSyncExternalStore(subscribeLang, langVersion);
  // Auto-translate preference: re-render (menu toggle, message bodies)
  // when it flips. Translation results notify only the message
  // components themselves, not the whole tree.
  useSyncExternalStore(subscribeAutoTranslate, autoTranslateVersion);
  useEffect(() => { initLang(); }, []);
  const [bellOpen, setBellOpen] = useState(false);
  const saveListenerName = (name: string) => {
    setListenerName(name);
    try { localStorage.setItem("mp-listener-name", name); } catch { /* private mode */ }
  };
  // Signing out forgets the name too: it was prefilled from the account,
  // and leaving it behind made the guest view keep showing the signed-in
  // person's name and their Following state (2026-12-15 detailed check).
  const clearListenerName = () => {
    setListenerName("");
    try { localStorage.removeItem("mp-listener-name"); } catch { /* private mode */ }
  };

  const [currentId, setCurrentId] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const [playbackError, setPlaybackError] = useState("");
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const countedRef = useRef<number | null>(null);

  const [boostTarget, setBoostTarget] = useState<{ track: Track; hostArtistId?: number; stationId?: number | null } | null>(null);
  const [reportTarget, setReportTarget] = useState<Track | null>(null);
  const [buyTarget, setBuyTarget] = useState<ShopProduct | null>(null);
  const [playlistTarget, setPlaylistTarget] = useState<Track | null>(null);
  // The listener profile card on screen (a registered listener's
  // id) — opened by tapping a listener's name in a house.
  const [listenerCardId, setListenerCardId] = useState<number | null>(null);
  const recordPlay = useMutation({ mutationFn: (trackId: number) => api.recordPlay({ trackId }), onError: () => {}, onSettled: invalidate });

  const data = platform.data;
  const tracks = useMemo(() => data?.tracks ?? [], [data]);

  // The logged-in artist/host account, or null when browsing logged out.
  // Listening stays free — this only gates artist/host actions.
  const viewer = data?.viewer ?? null;

  // Direct messages: private artist-to-artist talk, fetched on its own —
  // never part of the platform payload. The inbox query runs only for a
  // logged-in artist and refreshes on the same 20s cadence as the rest
  // of the page, so the unread badge stays current; the Messages view
  // polls faster while it's open.
  const [dmThreadArtistId, setDmThreadArtistId] = useState<number | null>(null);
  const directMessages = useQuery({
    queryKey: ["directMessages", viewer?.artistId ?? null],
    queryFn: () => api.getDirectMessages({}),
    enabled: viewer?.artistId != null,
    refetchInterval: 20000,
  });
  const dmUnread = viewer?.artistId != null ? (directMessages.data?.totalUnread ?? 0) : 0;

  // --- Navigation + browser history -------------------------------------
  // Every move (tab, profile, track link, live room) pushes a history
  // entry whose URL is the shareable deep link for that view, so the
  // address bar always copies right and Android/browser Back walks back
  // through the room instead of leaving the site. The entry's state
  // carries the extras a URL can't (profile section, DM thread).
  type NavExtras = { section: ProfileTab | null; dmThreadArtistId: number | null };
  const pushHistory = (path: string, route: Route, extras: NavExtras, replace = false) => {
    if (typeof extras.section !== "string") extras = { ...extras, section: null };
    navCountRef.current += 1;
    const here = window.location.pathname + window.location.search;
    if (replace || path === here) {
      window.history.replaceState(
        { majik: { route, ...extras, idx: historyIdxRef.current } },
        "",
        path,
      );
    } else {
      historyIdxRef.current += 1;
      window.history.pushState(
        { majik: { route, ...extras, idx: historyIdxRef.current } },
        "",
        path,
      );
    }
  };

  // Show a route without touching history (Back/Forward, first load).
  const applyRoute = (route: Route, extras?: Partial<NavExtras>) => {
    const section = extras?.section ?? null;
    if (route.kind === "forgot-password") {
      setAuthView({ kind: "forgot" });
      return;
    }
    if (route.kind === "reset-password") {
      setAuthView({ kind: "reset", token: route.token });
      return;
    }
    setAuthView(null);
    if (route.kind === "tab") {
      // Tuning survives tab switches (the Live tab returns you to your
      // room); only a live route itself sets or clears the session.
      if (route.tab === "live") setTunedSessionId(route.sessionId);
      if (route.tab === "profile") {
        setProfileArtistId(null);
        setHighlightTrackId(null);
        setProfileTabRequest((r) => ({ tab: section, n: r.n + 1 }));
      } else {
        setProfileReturnTab(route.tab);
      }
      if (route.tab === "messages") setDmThreadArtistId(extras?.dmThreadArtistId ?? null);
      setTab(route.tab);
      return;
    }
    const loaded = dataRef.current;
    if (route.kind === "station") {
      if (!loaded) {
        // Data hasn't landed yet — resolve when it does.
        pendingDeepLinkRef.current = route;
        setTab("live");
        return;
      }
      // The payload only carries a station's public slug while its
      // host holds Host Premium, so a match here is a live link.
      const station = loaded.stations.find((s) => s.slug != null && s.slug === route.slug) ?? null;
      if (station) {
        setTab("live");
        if (station.liveSessionId != null) {
          setTunedSessionId(station.liveSessionId);
          setFocusStationId(null);
        } else {
          // Off air: land on the station's directory card instead of
          // a dead end — the link still arrives somewhere real.
          setTunedSessionId(null);
          setFocusStationId(station.id);
        }
        return;
      }
      // Unknown or lapsed name: the plain site, no error page — and
      // fix the address bar so Back doesn't loop on the dead link.
      setTab("listen");
      window.history.replaceState(
        {
          majik: {
            route: { kind: "tab", tab: "listen", sessionId: null } as Route,
            section: null,
            dmThreadArtistId: null,
            idx: historyIdxRef.current,
          },
        },
        "",
        tabPath("listen"),
      );
      return;
    }
    if (route.kind === "artist") {
      const artist = loaded ? resolveArtistRef(route.ref, loaded.artists) : null;
      if (artist && loaded) {
        setProfileArtistId(artist.id);
        setHighlightTrackId(null);
        setProfileTabRequest((r) => ({ tab: section, n: r.n + 1 }));
        setTab("profile");
        // Canonicalize /artist/<id> (or a stale slug) to the slug link
        // in place — same history entry, copyable address bar.
        const canonical = artistPath(artist, loaded.artists);
        if (window.location.pathname !== canonical) {
          window.history.replaceState(
            {
              majik: {
                route: { kind: "artist", ref: String(artist.id) } as Route,
                section,
                dmThreadArtistId: null,
                idx: historyIdxRef.current,
              },
            },
            "",
            canonical,
          );
        }
        return;
      }
    } else {
      const track = loaded?.tracks.find((t) => t.id === route.trackId) ?? null;
      if (track) {
        setProfileArtistId(track.artistId);
        setHighlightTrackId(track.id);
        setProfileTabRequest((r) => ({ tab: "songs", n: r.n + 1 }));
        setTab("profile");
        return;
      }
    }
    if (!loaded) {
      // Data hasn't landed yet — resolve when it does.
      pendingDeepLinkRef.current = route;
      setTab("profile");
      return;
    }
    // A link that matches nobody/nothing: land on the artists, say so,
    // and fix the address bar so Back doesn't loop on the dead link.
    setProfileArtistId(null);
    setHighlightTrackId(null);
    setTab("artists");
    setProfileReturnTab("artists");
    setWelcome(tr("That link didn't match anything in the room — here are the artists."));
    window.history.replaceState(
      {
        majik: {
          route: { kind: "tab", tab: "artists", sessionId: null } as Route,
          section: null,
          dmThreadArtistId: null,
          idx: historyIdxRef.current,
        },
      },
      "",
      tabPath("artists"),
    );
  };
  const applyRouteRef = useRef(applyRoute);
  applyRouteRef.current = applyRoute;

  // First load: stamp the entry we arrived on (idx 0) so Back from here
  // is known to leave the site, then listen for Back/Forward.
  useEffect(() => {
    const route = initialRoute;
    const path =
      route.kind === "tab"
        ? tabPath(route.tab, route.sessionId)
        : window.location.pathname + window.location.search;
    window.history.replaceState(
      {
        majik: {
          route,
          section: route.kind === "track" ? ("songs" as ProfileTab) : null,
          dmThreadArtistId: null,
          idx: 0,
        },
      },
      "",
      path,
    );
    const onPopState = (event: PopStateEvent) => {
      const saved = (event.state as { majik?: { route: Route; idx?: number } & Partial<NavExtras> } | null)?.majik;
      historyIdxRef.current = saved?.idx ?? 0;
      navCountRef.current += 1;
      applyRouteRef.current(
        saved?.route ?? parseRoute(window.location.pathname, window.location.search),
        saved,
      );
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    dataRef.current = data;
  }, [data]);

  // A cold /artist/… or /track/… link resolves as soon as the platform
  // data arrives — unless the person already tapped somewhere else.
  useEffect(() => {
    if (!data) return;
    const pending = pendingDeepLinkRef.current;
    if (!pending) return;
    pendingDeepLinkRef.current = null;
    if (navCountRef.current > 0) return;
    applyRoute(pending, { section: pending.kind === "track" ? "songs" : null });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  const goTab = (
    next: AppTab,
    opts?: { replace?: boolean; section?: ProfileTab | null; dmThreadArtistId?: number | null },
  ) => {
    const route: Route = {
      kind: "tab",
      tab: next,
      sessionId: next === "live" ? tunedSessionId : null,
    };
    pushHistory(
      tabPath(next, route.sessionId),
      route,
      { section: opts?.section ?? null, dmThreadArtistId: opts?.dmThreadArtistId ?? null },
      opts?.replace ?? false,
    );
    applyRoute(route, { section: opts?.section ?? null, dmThreadArtistId: opts?.dmThreadArtistId ?? null });
  };

  const tuneIn = (sessionId: number) => {
    const route: Route = { kind: "tab", tab: "live", sessionId };
    pushHistory(tabPath("live", sessionId), route, { section: null, dmThreadArtistId: null });
    setAuthView(null);
    setTunedSessionId(sessionId);
    setTab("live");
  };
  const leaveLive = () => {
    const route: Route = { kind: "tab", tab: "live", sessionId: null };
    pushHistory(tabPath("live"), route, { section: null, dmThreadArtistId: null });
    setAuthView(null);
    setTunedSessionId(null);
    setTab("live");
  };

  const openMessages = (artistId: number | null = null) => {
    if (!viewer) {
      openLogin("messages");
      return;
    }
    setMenuOpen(false);
    setBellOpen(false);
    goTab("messages", { dmThreadArtistId: artistId });
  };

  // Profiles are the home for artist/host tools: opening a profile shows
  // that artist's page, and the artist's own uploads, shop, host controls
  // and stats all live there — behind their buttons. A caller can ask for
  // a section up front (menu shortcuts); otherwise Songs opens.
  const openProfile = (artistId: number, section: ProfileTab | null = null) => {
    // A stray click event passed as `section` once killed navigation:
    // pushState cannot clone it and threw before the view changed.
    if (typeof section !== "string") section = null;
    setAuthView(null);
    setProfileReturnTab(tab === "profile" ? profileReturnTab : tab);
    setProfileArtistId(artistId);
    setHighlightTrackId(null);
    setProfileTabRequest((r) => ({ tab: section, n: r.n + 1 }));
    setTab("profile");
    const artist = data?.artists.find((a) => a.id === artistId);
    pushHistory(
      artist && data ? artistPath(artist, data.artists) : `/artist/${artistId}`,
      { kind: "artist", ref: String(artistId) },
      { section, dmThreadArtistId: null },
    );
  };
  // A track link / search hit: the artist's profile, Songs open, the
  // track highlighted and scrolled to — playing stays one tap away.
  const openTrack = (trackId: number) => {
    const track = data?.tracks.find((t) => t.id === trackId);
    if (!track) return;
    setAuthView(null);
    setProfileReturnTab(tab === "profile" ? profileReturnTab : tab);
    setProfileArtistId(track.artistId);
    setHighlightTrackId(track.id);
    setProfileTabRequest((r) => ({ tab: "songs", n: r.n + 1 }));
    setTab("profile");
    pushHistory(trackPath(track.id), { kind: "track", trackId: track.id }, { section: "songs", dmThreadArtistId: null });
  };
  const openMyProfile = (section: ProfileTab | null = null) => {
    if (typeof section !== "string") section = null;
    if (viewer?.artistId != null) openProfile(viewer.artistId, section);
    else {
      setProfileReturnTab(tab === "profile" ? profileReturnTab : tab);
      goTab("profile", { section });
    }
  };
  // In-app Back walks the same history the browser Back button does;
  // on a cold deep link there is nowhere in-site to go back to, so it
  // lands on the tab this profile was opened from (Artists cold).
  const closeProfile = () => {
    if (historyIdxRef.current > 0) window.history.back();
    else goTab(profileReturnTab);
  };
  const [loginOpen, setLoginOpen] = useState(false);
  // Where a successful login lands: on their own profile (the default —
  // menu and Home sign-up section), right where they already are (the
  // Message button and other in-context prompts, so they can carry on
  // with what they were doing), or in Messages (the menu's Messages item).
  const [loginLanding, setLoginLanding] = useState<"profile" | "stay" | "messages">("profile");
  const [loginNotice, setLoginNotice] = useState("");
  const openLogin = (landing: "profile" | "stay" | "messages", notice = "") => {
    setLoginLanding(landing);
    setLoginNotice(notice);
    setLoginOpen(true);
  };
  const openForgotPassword = () => {
    setLoginOpen(false);
    setMenuOpen(false);
    pushHistory(forgotPasswordPath(), { kind: "forgot-password" }, { section: null, dmThreadArtistId: null });
    setAuthView({ kind: "forgot" });
  };
  // Reset done: the token leaves the address bar, and log in opens with
  // a plain confirmation so they use the new password.
  const handlePasswordReset = () => {
    goTab("listen", { replace: true });
    void queryClient.invalidateQueries({ queryKey: ["platform"] });
    openLogin("profile", tr("Your password has been reset. Log in with your new password."));
  };
  const handleLoggedIn = (artistId: number | null) => {
    if (loginLanding === "messages") goTab("messages", { dmThreadArtistId });
    else if (loginLanding === "profile") {
      // Own profile when the account has one; a legacy account without
      // one lands on the Profile tab, where profile creation lives.
      if (artistId != null) openProfile(artistId);
      else openMyProfile();
    }
  };
  // One-line confirmation shown on arrival after sign-up, so a new member
  // landing on their profile knows it worked (and their host status). A
  // Stripe return (payment / Connect) seeds it from the URL instead.
  const [welcome, setWelcome] = useState(() => stripeReturnMessage());
  useEffect(() => {
    if (!welcome) return;
    const t = window.setTimeout(() => setWelcome(""), 12000);
    return () => window.clearTimeout(t);
  }, [welcome]);
  const [signupRole, setSignupRole] = useState<"artist" | "host" | "listener">("artist");
  const goToSignup = (role: "artist" | "host" | "listener" = "artist") => {
    setSignupRole(role === "host" ? "host" : "artist");
    setLoginOpen(false);
    setMenuOpen(false);
    goTab("listen");
    // Let Home render first, then drop down to the sign-up section.
    window.setTimeout(() => { document.getElementById("home-signup")?.scrollIntoView({ behavior: "smooth", block: "start" }); }, 150);
  };
  // Everything tied to the signed-in account leaves with it, so whoever
  // uses this browser next gets a clean guest view: no prefilled name,
  // no Following state, no owner controls hanging around while the
  // platform data refetches (2026-12-15 detailed check). The cached
  // platform payload is patched to its logged-out shape on the spot —
  // viewer and every private slice emptied — then invalidated so the
  // server's guest payload replaces it.
  const clearUserScopedState = () => {
    queryClient.removeQueries({ queryKey: ["directMessages"] });
    queryClient.removeQueries({ queryKey: ["directMessageThread"] });
    queryClient.removeQueries({ queryKey: ["show-results"] });
    queryClient.removeQueries({ queryKey: ["communityRoom"] });
    queryClient.setQueryData<Platform>(["platform", voterKey], (old) =>
      old
        ? {
            ...old,
            viewer: null,
            boosts: [],
            tips: [],
            reports: [],
            communityReports: [],
            communityUnreadCount: 0,
            shopOrders: [],
            hostSubscriptions: [],
            reelSubscriptions: [],
            myHighlights: [],
            freeHostMonths: [],
            hostInvites: [],
            hostWatchdog: [],
            battleWatchdog: [],
            founderSpotlight: null,
            artists: old.artists.map((a) => ({
              ...a,
              tipsCents: 0,
              tipsGrossCents: 0,
              platformCutFromTipsCents: 0,
              boostEarningsCents: 0,
              boostsGrossCents: 0,
              platformCutFromBoostsCents: 0,
              shopSalesCount: 0,
              shopGrossCents: 0,
              shopEarningsCents: 0,
              platformCutFromShopCents: 0,
            })),
            stats: {
              ...old.stats,
              tipsCents: 0,
              tipsGrossCents: 0,
              platformCutCents: 0,
              artistTipsCents: 0,
              hostMrrCents: 0,
              pendingReports: 0,
              boostsGrossCents: 0,
              boostPlatformCutCents: 0,
              hostBoostEarningsCents: 0,
              shopGrossCents: 0,
              shopPlatformCutCents: 0,
              shopArtistEarningsCents: 0,
            },
          }
        : old,
    );
    setDmThreadArtistId(null);
    setMenuOpen(false);
    setBellOpen(false);
    setBoostTarget(null);
    setReportTarget(null);
    setBuyTarget(null);
    setPlaylistTarget(null);
    setWelcome("");
    clearListenerName();
  };

  const logOut = async () => {
    try { await fetch("/auth/logout", { method: "POST" }); } catch { /* already out */ }
    clearUserScopedState();
    setProfileArtistId(null);
    setHighlightTrackId(null);
    // Land on the front page as a guest — sign-up pitch up top, nothing
    // of the account left on screen.
    goTab("listen", { replace: true });
    void queryClient.invalidateQueries({ queryKey: ["platform"] });
  };

  // Profile deleted: the account and everything uploaded are gone
  // server-side. Clear the cookie and cached private data, land on the
  // front page, and say plainly that it's done.
  const handleProfileDeleted = async () => {
    try { await fetch("/auth/logout", { method: "POST" }); } catch { /* account already gone */ }
    clearUserScopedState();
    setProfileArtistId(null);
    setHighlightTrackId(null);
    goTab("listen", { replace: true });
    setWelcome(tr("Your profile and everything you uploaded have been deleted. Thank you for being part of The Majik Room — the door stays open."));
    void queryClient.invalidateQueries({ queryKey: ["platform"] });
  };

  // While any station is on air, keep the whole page breathing — the
  // listening-now counts and the live boards refresh on their own.
  const liveNowCount = data?.stats.liveNowCount ?? 0;
  useEffect(() => {
    if (liveNowCount === 0) return;
    const t = setInterval(() => { void queryClient.invalidateQueries({ queryKey: ["platform"] }); }, 20000);
    return () => clearInterval(t);
  }, [liveNowCount, queryClient]);

  // Notifications: the founder's pending review queue is the closest thing
  // this platform has to an inbox — the bell badge counts it, and the bell
  // panel lists the stations live right now.
  const founderPending = useMemo(() => {
    if (!data || !viewer) return 0;
    const me = data.artists.find((a) => a.id === viewer.artistId);
    if (!me?.isFounder) return 0;
    return data.reports.filter((r) => r.status === "pending").length + data.communityReports.filter((r) => r.status === "pending").length;
  }, [data, viewer]);
  // The viewer's own stored notifications ride the same bell: the badge
  // adds their unread count, the panel lists the notes (newest first),
  // and opening the panel marks them read — view-marks-read, the same
  // shape as the Community tab. (The founder's count is always 0 here:
  // gifts are never granted to the founder.)
  const myNotifications = viewer ? (data?.notifications ?? []) : [];
  const notifUnread = viewer ? (data?.notificationUnreadCount ?? 0) : 0;
  const bellCount = founderPending + notifUnread;
  const markNotifsRead = useMutation({
    mutationFn: (upToId: number) => api.markNotificationsRead({ upToId }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["platform"] }),
  });
  const notifMarkedRef = useRef(0);
  useEffect(() => {
    if (!bellOpen) return;
    const newest = myNotifications[0]?.id ?? 0;
    if (newest > notifMarkedRef.current) {
      notifMarkedRef.current = newest;
      markNotifsRead.mutate(newest);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bellOpen, myNotifications]);
  const viewerAvatar = viewer ? (data?.artists.find((a) => a.id === viewer.artistId)?.avatarUrl ?? viewer.listener?.avatarUrl ?? defaultAvatar) : defaultAvatar;
  const liveArtists = useMemo(() => (data?.artists ?? []).filter((a) => a.isLive), [data]);

  // The big header button is the upload door: a signed-in artist lands
  // straight on their Studio upload form, an account without a profile
  // lands on profile creation, and a guest lands on sign-up. (It used to
  // send everyone to the Live tab, so new artists tapping it to post a
  // song kept landing in the live stream — Milko Meda, 2026-12-15.)
  // Submitting a song to a station lives on the station itself.
  const goUploadSong = () => {
    if (viewer?.artistId != null) openMyProfile("studio");
    else if (viewer) openMyProfile();
    else goToSignup();
  };

  // The player walks public tracks for Next/Previous. Songs live on
  // profiles — profile-only songs play from their artist's profile.
  const visibleTracks = useMemo(() => tracks.filter((t) => !t.profileOnly), [tracks]);

  // "Hear the room" strip pick: the live spotlight track when there is
  // one, else the most played public track with audio (newest on a tie,
  // so a fresh room with no plays yet still leads with its latest song).
  const hearTrack = useMemo(() => {
    const playable = visibleTracks.filter((t) => t.audioUrl);
    const spotlightTrack = data?.spotlight
      ? playable.find((t) => t.id === data.spotlight!.trackId) ?? null
      : null;
    if (spotlightTrack) return spotlightTrack;
    return [...playable].sort(
      (a, b) => b.plays - a.plays || b.createdAt.localeCompare(a.createdAt) || b.id - a.id,
    )[0] ?? null;
  }, [visibleTracks, data?.spotlight]);
  const viewerName = viewer
    ? (data?.artists.find((a) => a.id === viewer.artistId)?.name ?? viewer.displayName)
    : "";
  // Signed in, your name is known — prefill the listener name (Community
  // composer, comments, follows) instead of asking again. Only fills a
  // blank name; a name the person typed themselves is never overwritten.
  // One exception: when the account itself changes without a sign-out
  // (session replaced, different person logs in on this browser), a name
  // that was the previous account's is replaced with the new account's —
  // nobody inherits the last person's identity.
  const prevViewerNameRef = useRef("");
  useEffect(() => {
    const prev = prevViewerNameRef.current;
    if (viewerName) {
      const current = listenerName.trim().toLowerCase();
      if (!current || (prev && prev !== viewerName && current === prev.toLowerCase())) {
        saveListenerName(viewerName);
      }
      prevViewerNameRef.current = viewerName;
    } else {
      prevViewerNameRef.current = "";
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewerName]);

  const currentTrack = tracks.find((t) => t.id === currentId) ?? null;

  const myNameKey = listenerName.trim().toLowerCase();
  const myPlaylists = useMemo(() => (data?.playlists ?? []).filter((p) => p.ownerName.trim().toLowerCase() === myNameKey && myNameKey.length > 0), [data, myNameKey]);
  const mySaves = useMemo(() => (data?.librarySaves ?? []).filter((s) => s.listenerName.trim().toLowerCase() === myNameKey && myNameKey.length > 0), [data, myNameKey]);
  const mySavedTrackIds = useMemo(() => new Set(mySaves.map((s) => s.trackId)), [mySaves]);
  const myQueue = useMemo(() => (data?.queueItems ?? []).filter((q) => q.listenerName.trim().toLowerCase() === myNameKey && myNameKey.length > 0).sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id), [data, myNameKey]);

  const removeQueueItemMut = useMutation({ mutationFn: (id: number) => api.removeFromQueue({ id, listenerName: listenerName.trim(), voterKey }), onError: () => {}, onSettled: invalidate });

  const playTrack = (track: Track) => {
    // Tuned into a live room: the sticky player stays silent — no Play
    // button anywhere can start a song over (or under) a broadcast.
    if (tunedSessionId != null) return;
    const audio = audioRef.current;
    if (!audio) return;
    if (currentId === track.id) {
      if (playing) {
        audio.pause();
      } else if (track.audioUrl) {
        setPlaybackError("");
        audio.play().catch(() => setPlaybackError(tr("That song couldn't play — check your connection and try again.")));
      } else {
        setPlaybackError(tr("That song has no audio to play yet."));
      }
      return;
    }
    if (!track.audioUrl) {
      setPlaybackError(tr("That song has no audio to play yet."));
      return;
    }
    setPlaybackError("");
    setCurrentId(track.id);
    setCurrentTime(0);
    setDuration(track.durationSec ?? 0);
    audio.src = track.audioUrl;
    audio.load();
    // A play only counts once playback actually starts — a failed or
    // blocked start must not inflate the count.
    audio.play().then(() => {
      if (countedRef.current !== track.id) {
        countedRef.current = track.id;
        recordPlay.mutate(track.id);
      }
    }).catch(() => {
      setPlaying(false);
      setPlaybackError(tr("That song couldn't play — check your connection and try again."));
    });
  };

  const step = (dir: 1 | -1) => {
    // Up Next queue wins on Next: play the first queued track that has
    // audio and take it out of the queue. Entries ahead of it that are
    // the current track, missing, or have no audio are consumed too —
    // the queue head never sits there replaying or blocking Next.
    if (dir === 1 && myQueue.length > 0) {
      for (const item of myQueue) {
        const queuedTrack = tracks.find((t) => t.id === item.trackId);
        removeQueueItemMut.mutate(item.id);
        if (queuedTrack && queuedTrack.id !== currentId && queuedTrack.audioUrl) {
          countedRef.current = null;
          playTrack(queuedTrack);
          return;
        }
      }
    }
    // Next/Prev walk only tracks that can actually play.
    const playable = visibleTracks.filter((t) => t.audioUrl);
    if (playable.length === 0) return;
    const idx = playable.findIndex((t) => t.id === currentId);
    const next = idx === -1
      ? (dir === 1 ? playable[0] : playable[playable.length - 1])
      : playable[(idx + dir + playable.length) % playable.length];
    if (next) {
      countedRef.current = null;
      playTrack(next);
    }
  };

  // Register the sticky player on the one-sound-at-a-time bus.
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    registerAudio(audio);
    return () => unregisterAudio(audio);
  }, []);

  // Lock-screen controls for the sticky player: the OS media session
  // follows the current track, and next/previous ride the same step()
  // the player's own buttons use.
  useMediaSession(
    audioRef,
    currentTrack ? { title: currentTrack.title, artist: currentTrack.artistName, coverUrl: currentTrack.coverUrl } : null,
    {
      onPlay: () => { void audioRef.current?.play().catch(() => {}); },
      onPause: () => { audioRef.current?.pause(); },
      onNext: () => step(1),
      onPrev: () => step(-1),
    },
  );

  // Tuned into a live room: empty the sticky player at the source and
  // clear its state, so a profile song can never sound over (or under)
  // a broadcast — live music exists only inside the room. The element
  // itself stays mounted (the bus registration and listeners above keep
  // working); only its src is removed, so it physically cannot play.
  // Leaving the room never auto-plays anything: the bar stays gone
  // until a song is tapped again.
  useEffect(() => {
    if (tunedSessionId == null) return;
    const audio = audioRef.current;
    if (audio) {
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
    }
    countedRef.current = null;
    setPlaying(false);
    setCurrentId(null);
    setCurrentTime(0);
    setDuration(0);
    setPlaybackError("");
  }, [tunedSessionId]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    const onPlay = () => { claimAudio(audio); setPlaying(true); };
    const onPause = () => setPlaying(false);
    const onTime = () => setCurrentTime(audio.currentTime);
    const onMeta = () => { if (Number.isFinite(audio.duration) && audio.duration > 0) setDuration(audio.duration); };
    const onEnd = () => step(1);
    const onError = () => {
      if (!audio.src) return;
      setPlaying(false);
      setPlaybackError(tr("That song couldn't play — check your connection and try again."));
    };
    audio.addEventListener("error", onError);
    audio.addEventListener("play", onPlay);
    audio.addEventListener("pause", onPause);
    audio.addEventListener("timeupdate", onTime);
    audio.addEventListener("loadedmetadata", onMeta);
    audio.addEventListener("durationchange", onMeta);
    audio.addEventListener("ended", onEnd);
    return () => {
      audio.removeEventListener("play", onPlay);
      audio.removeEventListener("pause", onPause);
      audio.removeEventListener("timeupdate", onTime);
      audio.removeEventListener("loadedmetadata", onMeta);
      audio.removeEventListener("durationchange", onMeta);
      audio.removeEventListener("ended", onEnd);
      audio.removeEventListener("error", onError);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visibleTracks, currentId, myQueue, tracks]);

  return (
    <div className="min-h-screen font-[family-name:var(--font-body)] text-[var(--text)]">
      <SafeAreaTopScrim backgroundColor="var(--bg)" />
      <audio ref={audioRef} preload="metadata" className="absolute h-px w-px opacity-0 pointer-events-none" />

      {/* Burning skyline — the living background behind the whole room:
          night sky, horizon fire glow, two skyline silhouettes, rising
          embers, columns of firelight. */}
      <div aria-hidden="true" className="skyline-bg">
        <div className="fire-column column-left" />
        <div className="fire-column column-right" />
        {EMBERS.map((e, i) => (
          <span
            key={i}
            className="ember"
            style={{
              left: `${e.left}%`,
              width: e.size,
              height: e.size,
              animationDelay: `${e.delay}s`,
              animationDuration: `${e.duration}s`,
              "--ember-opacity": e.opacity,
            } as CSSProperties}
          />
        ))}
        <div className="skyline-glow" />
        <div className="skyline-far" />
        <div className="skyline-near" />
      </div>

      {/* Sticky app header — Loudman-style three rows: brand + live + bell +
          avatar, a wide Upload-a-song pill, then the segmented tab bar. */}
      <div ref={headerRef} className="sticky top-0 z-30 border-b border-[var(--border)] bg-[#140a20f5] shadow-[0_10px_36px_rgba(185,103,255,0.16)] backdrop-blur">
        {/* Row 1: logo, wordmark, live now, notifications, menu */}
        <div className="mx-auto flex max-w-5xl items-center gap-1 px-2 pt-2 min-[420px]:gap-1.5 min-[420px]:px-3 sm:px-6">
          <button type="button" onClick={() => goTab("listen")} aria-label={tr("The Majik Room — home")} className="flex shrink-0 items-center gap-1.5">
            <img src={wmLogoMini} alt="" className="h-7 w-7 shrink-0 rounded-full object-cover ring-2 ring-[var(--accent)] min-[420px]:h-8 min-[420px]:w-8" />
            <span className="font-display whitespace-nowrap text-[11px] leading-none tracking-tight min-[380px]:text-xs min-[480px]:text-sm">{tr("THE MAJIK ROOM")}</span>
          </button>
          <div className="ml-auto flex shrink-0 items-center gap-1 min-[420px]:gap-1.5">
            {data && data.stats.liveNowCount > 0 && (
              <button type="button" onClick={() => goTab("live")} className="inline-flex items-center gap-1 px-2 py-1.5 text-[11px] font-bold text-[#ff5a6e] min-[480px]:px-2.5">
                <span className="relative flex h-2 w-2">
                  <span className="absolute inline-flex h-full w-full animate-ping bg-emerald-300 opacity-75" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-400" />
                </span>
                 <span className="hidden min-[520px]:inline">{tr("LIVE NOW")}</span> <span className="text-[11px] font-bold">{data.stats.liveNowCount}</span>
              </button>
            )}
            {viewer && (
            <div className="relative">
              <button type="button" onClick={() => { setMenuOpen(false); if (founderPending > 0) { setBellOpen(false); openMyProfile("review"); } else setBellOpen((v) => !v); }} aria-label={founderPending > 0 ? tr("Open Review — reports waiting") : tr("Notifications")} className="relative flex h-9 items-center justify-center gap-1 px-1.5">
                <Bell size={16} /><span className="hidden text-[11px] font-bold min-[520px]:inline">{tr("Alerts")}</span>
                {bellCount > 0 && (
                  <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center px-1 text-[11px] font-bold text-[#ff5a6e]">{bellCount}</span>
                )}
              </button>
              {bellOpen && (
                <div className="absolute right-0 top-full z-40 mt-2 w-80 max-w-[85vw] rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-3 shadow-2xl">
                  <p className="font-display text-sm">{tr("NOTIFICATIONS")}</p>
                  {myNotifications.length > 0 && (
                    <ul className="mt-2 space-y-2">
                      {myNotifications.map((n) => (
                        <li key={n.id} className="flex items-start gap-2">
                          <Gift size={14} className="mt-0.5 shrink-0 text-[var(--accent)]" />
                          <span className="min-w-0 flex-1">
                            <span className={`block text-sm ${n.readAt ? "" : "font-semibold"}`}>{n.body}</span>
                            <span className="block text-xs text-[var(--dim)]">{new Date(n.createdAt).toLocaleDateString(currentLocale(), { month: "long", day: "numeric", year: "numeric" })}</span>
                          </span>
                          {!n.readAt && <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-[#ff5a6e]" />}
                        </li>
                      ))}
                    </ul>
                  )}
                  {liveArtists.length > 0 ? (
                    <ul className="mt-2 space-y-2">
                      {liveArtists.map((a) => {
                        const session = data?.liveSessions.find((s) => s.hostArtistId === a.id);
                        return (
                          <li key={a.id} className="flex items-center gap-2">
                            <img src={a.avatarUrl ?? defaultAvatar} alt="" className="h-8 w-8 shrink-0 rounded-full object-cover" />
                            <span className="min-w-0 flex-1 truncate text-sm font-semibold">{a.stationName || a.name} {tr("· live now")}</span>
                            {session && (
                              <button type="button" onClick={() => { setBellOpen(false); tuneIn(session.id); }} className="shrink-0 px-3 py-1.5 text-xs font-bold text-[#ff5a6e]">
                                {tr("Tune in")}</button>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  ) : myNotifications.length === 0 ? (
                    <p className="mt-2 text-sm text-[var(--dim)]">{tr("No stations live right now.")}</p>
                  ) : null}
                  {founderPending > 0 && (
                    <button type="button" onClick={() => { setBellOpen(false); openMyProfile("review"); }} className="mt-3 flex min-h-11 w-full items-center px-3 py-2 text-left text-sm font-semibold">
                      <Flag size={14} className="mr-1 inline shrink-0 text-[var(--accent)]" /> {countLabel(founderPending, "{a} report waiting for review — open Review", "{a} reports waiting for review — open Review")}</button>
                  )}
                </div>
              )}
            </div>
            )}
            {viewer && (
            <button type="button" onClick={() => openMessages()} aria-label={dmUnread > 0 ? tr(dmUnread === 1 ? "Open messages — {a} unread message" : "Open messages — {a} unread messages", { a: dmUnread }) : tr("Open messages")} className="relative flex h-9 shrink-0 items-center justify-center gap-1 px-1.5">
              <MessageCircle size={16} /><span className="hidden text-[11px] font-bold min-[520px]:inline">{tr("Messages")}</span>
              {dmUnread > 0 && (
                <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center px-1 text-[11px] font-bold text-[#ff5a6e]">{dmUnread}</span>
              )}
            </button>
            )}
            <button type="button" onClick={() => { setMenuOpen((v) => !v); setBellOpen(false); }} aria-label={tr("Open menu")} className="flex h-9 shrink-0 items-center gap-1.5 py-1 pl-1 pr-2.5">
              {viewer ? (
                <><img src={viewerAvatar} alt="" className="h-7 w-7 shrink-0 rounded-full object-cover" /><span className="hidden max-w-28 truncate text-xs font-bold min-[640px]:inline">{viewer.displayName}</span></>
              ) : (
                <span aria-hidden="true" className="flex h-7 w-7 items-center justify-center text-[var(--dim)]"><User size={15} /></span>
              )}
              <Menu size={16} aria-hidden="true" />
              <span className="text-xs font-bold">{tr("Menu")}</span>
            </button>
          </div>
        </div>
        {/* Row 2: upload a song */}
        <div className="mx-auto max-w-5xl px-3 pt-1.5 sm:px-6">
          <button type="button" onClick={goUploadSong} aria-label={viewer ? tr("Upload a song") : tr("Upload a song — sign up first")} className="flex w-full items-center justify-center gap-2 px-4 py-2 text-[13px] font-bold text-[var(--accent)] underline underline-offset-4 decoration-2">
            <Upload size={15} />  {tr("Upload a song")}</button>
        </div>
        {/* Row 3: segmented pill tab bar */}
        <nav aria-label={tr("Platform sections")} className="mx-auto max-w-5xl px-2 py-1.5 sm:px-6">
          <div className={viewer?.artistId != null ? "grid grid-cols-7 [grid-template-columns:repeat(7,minmax(0,1fr))] gap-0.5 p-0.5" : "grid grid-cols-6 [grid-template-columns:repeat(6,minmax(0,1fr))] gap-0.5 p-0.5"}>
            <TabButton compact active={!authView && tab === "listen"} onClick={() => goTab("listen")} icon={<ListMusic size={14} />} label={tr("Home")} />
            <TabButton compact active={!authView && tab === "artists"} onClick={() => goTab("artists")} icon={<Users size={14} />} label={tr("Artists")} />
            <TabButton compact active={!authView && tab === "profile" && (profileArtistId == null || profileArtistId === viewer?.artistId)} onClick={() => openMyProfile()} icon={<User size={14} />} label={tr("Profile")} />
            <TabButton compact active={!authView && tab === "live"} onClick={() => goTab("live")} icon={<RadioTower size={14} />} label={tr("Live")} badge={data?.stats.liveNowCount ?? 0} badgeLabel={(data?.stats.liveNowCount ?? 0) === 1 ? tr("{a} station live now", { a: 1 }) : tr("{a} stations live now", { a: data?.stats.liveNowCount ?? 0 })} />
            <TabButton compact active={!authView && tab === "community"} onClick={() => goTab("community")} icon={<MessageCircle size={14} />} label={tr("Community")} badge={tab === "community" ? 0 : (data?.communityUnreadCount ?? 0)} badgeLabel={countLabel(data?.communityUnreadCount ?? 0, "{a} new community message", "{a} new community messages")} />
            <TabButton compact active={!authView && tab === "battles"} onClick={() => goTab("battles")} icon={<Swords size={14} />} label={tr("Battles")} badge={data?.stats.activeBattleCount ?? 0} badgeLabel={(data?.stats.activeBattleCount ?? 0) === 1 ? tr("{a} battle in progress", { a: 1 }) : tr("{a} battles in progress", { a: data?.stats.activeBattleCount ?? 0 })} />
            {/* Print Shop is an EXTERNAL door, not an in-app tab: it opens
                the artist side of Printify (sign up free / log in to your
                own Printify account and build your own store) in a new
                browser tab — NOT the buy-side storefront. It wears
                the compact TabButton's inactive styling so it sits in the
                row like its neighbors, but it never touches the active tab
                state and never renders as active. ARTISTS ONLY: it renders
                solely for a signed-in artist viewer (viewer?.artistId !=
                null, the same signal used across this file); guests and
                non-artist viewers get the plain six-tab row above. */}
            {viewer?.artistId != null && (
              <a
                href="https://printify.com/app/auth/register"
                target="_blank"
                rel="noopener"
                className="relative inline-flex items-center justify-center whitespace-nowrap font-semibold min-w-0 flex-[1_1_auto] flex-col gap-0 px-0.5 py-1 text-[9px] leading-tight tracking-[-0.02em] min-[360px]:text-[10px] min-[400px]:text-[11px] min-[480px]:text-[11px] md:flex-row md:gap-1.5 md:px-3 md:py-1.5 md:text-[13px] text-[var(--dim)]"
              >
                <Shirt size={14} />
                <span className="flex min-w-0 items-center gap-0.5">
                  <span className="whitespace-nowrap">{tr("Print Shop")}</span>
                </span>
              </a>
            )}
          </div>
        </nav>
      </div>


      {!authView && tab === "listen" && viewer && (
        <div className="relative z-10 mx-auto max-w-5xl px-4 sm:px-6">
          <HomeWelcomeStrip
            name={viewerName}
            unread={dmUnread}
            isHost={!!data?.artists.find((a) => a.id === viewer.artistId)?.isHost}
            isLive={!!data?.artists.find((a) => a.id === viewer.artistId)?.isLive}
            onProfile={() => { if (viewer.listener) setListenerCardId(viewer.listener.id); else openMyProfile(); }}
            onMessages={() => openMessages()}
            onGoLive={() => goTab("live")}
            onBecomeHost={() => openMyProfile("host")}
          />
        </div>
      )}
      {/* Sign-up opens the front page, at the very top, so nobody has
          to hunt for it (White, 2026-12-31 — supersedes the
          2026-12-21 placement under the hero). Visitors only:
          signed-in viewers never see the form. */}
      {!authView && tab === "listen" && !viewer && (data || platform.error) && (
        <div className="relative z-10 mx-auto max-w-5xl px-4 sm:px-6">
          <HomeSignupSection key={signupRole} initialRole={signupRole} onOpenProfile={(artistId, welcomeMessage) => { setWelcome(welcomeMessage); if (artistId != null) openProfile(artistId); else openMyProfile(); }} onSignedUpListener={(welcomeMessage) => setWelcome(welcomeMessage)} onGoLogin={() => openLogin("profile")} onForgotPassword={openForgotPassword} />
        </div>
      )}

      {!authView && tab === "listen" && (
        <section aria-label={tr("Welcome to The Majik Room")} className="relative overflow-hidden border-b-2 ">
          <img src={burningSkyline} alt="" className="absolute inset-0 h-full w-full object-cover" />
          <div className="absolute inset-0 bg-gradient-to-t from-[#08050e] via-[#08050e59] to-[#08050e26]" />
          <div className="absolute inset-0 bg-gradient-to-r from-[#08050eb8] via-transparent to-[#08050e8c]" />
          <div className="hero-copy-shadow relative mx-auto flex max-w-5xl flex-col items-center justify-center px-4 py-6 text-center">
            <p className="text-[11px] font-bold uppercase tracking-[0.25em] text-[var(--gold)]">{tr("Majik Made Entertainment")}</p>
            <h1 className="font-display fire-title mt-2 text-xl leading-[0.95] min-[420px]:text-2xl sm:text-3xl">
              {tr("YOUR MUSIC.")} <br />
              <span className="fire-gradient-text">{tr("YOUR PLATFORM.")}</span>
            </h1>
            <span className="mt-4 inline-block -rotate-2 text-[11px] font-bold uppercase tracking-widest text-[var(--gold)]">{tr("★ The City Is Burning ★")}</span>
            {platform.isPending ? (
              /* Hold the hero CTA until auth resolves — no "Become a
                 Host" flash for a signed-in host on reload. */
              <span aria-hidden="true" className="mt-4 inline-block h-9 w-48 animate-pulse rounded-full bg-black/40" />
            ) : viewer && data?.artists.find((a) => a.id === viewer.artistId)?.isHost ? null : (
              <button type="button" onClick={() => { if (viewer) openMyProfile("host"); else goToSignup("host"); }} className="mt-4 inline-flex items-center gap-2 px-3 py-2 text-[13px] font-bold text-[var(--accent)] underline underline-offset-4 decoration-2">
                <Radio size={14} />  {tr("Become a Host — $20/mo")}</button>
            )}
          </div>
        </section>
      )}

      {!authView && tab === "listen" && (
        <div className="relative z-10 mx-auto max-w-5xl px-4 sm:px-6">
          <TapInButton />
        </div>
      )}

      {!authView && tab === "listen" && (
        <div className="relative z-10 mx-auto max-w-5xl px-4 sm:px-6">
          <p className="mt-6 text-center text-xs font-bold uppercase leading-relaxed tracking-wide">
            {"THE PLATFORM DOESN'T MAKE YOUR MONEY. YOU PUT THE WORK IN. INVEST IN YOURSELF. BUILD YOUR EMPIRE. WE ARE THE HOUSE. WE ARE THE DOORWAY. WANT TO MAKE MONEY? MAKE YOUR OWN MAGIC."}
          </p>
        </div>
      )}

      {!authView && tab === "listen" && !platform.isPending && (
        <HearRoomStrip track={hearTrack} isCurrent={!!hearTrack && currentId === hearTrack.id} playing={playing} onPlay={playTrack} onOpenArtist={(artistId) => openProfile(artistId)} />
      )}

      <main className={`relative z-10 mx-auto max-w-5xl px-4 sm:px-6 ${currentTrack ? "pb-[calc(var(--player-h,10rem)+env(safe-area-inset-bottom)+6rem)]" : "pb-24"}`}>
        {authView?.kind === "forgot" && (
          <ForgotPasswordPage onBackToLogin={() => { goTab("listen"); openLogin("profile"); }} />
        )}
        {authView?.kind === "reset" && (
          <ResetPasswordPage token={authView.token} onRequestNew={openForgotPassword} onDone={handlePasswordReset} />
        )}
        {!authView && welcome && (
          <div role="status" className="pointer-events-none relative z-0 mt-3 flex items-start justify-between gap-3 px-3 py-2.5">
            <p className="text-[13px] font-semibold text-[var(--text)]">{welcome}</p>
            <button type="button" aria-label={tr("Dismiss")} onClick={() => setWelcome("")} className="pointer-events-auto min-h-11 shrink-0 p-0.5 text-[var(--dim)]">
              <X size={16} /> {tr("Dismiss")}
            </button>
          </div>
        )}
        {!authView && playbackError && !currentTrack && <p role="alert" className="mt-3 text-sm font-semibold text-[#ff5a6e]">{playbackError}</p>}
        {!authView && platform.isPending && <p className="py-10 text-sm text-[var(--dim)]">{tr("Loading the platform…")}</p>}
        {!authView && platform.error && (
          <div className="py-10">
            <p className="text-sm text-[var(--dim)]">{tr("The platform couldn't load.")}</p>
            <button type="button" className="mt-3 px-4 py-2 font-semibold text-[var(--accent)] underline underline-offset-4 decoration-2" onClick={() => void platform.refetch()}>
              {tr("Try again")}</button>
          </div>
        )}

        {!authView && tab === "listen" && data?.spotlight && (
          <ArtistSpotlightSection
            spotlight={data.spotlight}
            track={tracks.find((t) => t.id === data.spotlight!.trackId) ?? null}
            isCurrent={currentId === data.spotlight.trackId}
            playing={playing}
            onPlay={playTrack}
            onSeeArtist={(artistId) => openProfile(artistId)}
          />
        )}

        {!authView && tab === "listen" && data?.frontHighlight && (
          <FrontHighlightSection
            highlight={data.frontHighlight}
            lineCount={data.highlightLineCount}
            onSeeArtist={(artistId) => openProfile(artistId)}
          />
        )}

        {!authView && tab === "listen" && data?.frontPremiumSpot && (
          <PremiumSpotSection
            spot={data.frontPremiumSpot}
            lineCount={data.premiumSpotLineCount}
            onSeeArtist={(artistId) => openProfile(artistId)}
          />
        )}

        {!authView && tab === "listen" && data && (
          <FeaturedReelShelfSection
            reels={data.reels}
            artists={data.artists}
            onSeeArtist={(artistId) => openProfile(artistId)}
          />
        )}

        {!authView && tab === "listen" && <AiMusicSign />}

        {!authView && tab === "listen" && <PlatformRules />}

        {!authView && data && tab === "artists" && (
          <ArtistsTab artists={data.artists} tracks={tracks} shopProducts={data.shopProducts} viewerArtistId={viewer?.artistId ?? null} voterKey={voterKey} onBuy={(p) => setBuyTarget(p)} onSeeArtist={(artistId) => openProfile(artistId)} onOpenTrack={openTrack} onPlay={playTrack} currentId={currentId} playing={playing} />
        )}

        {!authView && data && tab === "profile" && (
          <ProfileView
            data={data}
            focusArtistId={profileArtistId}
            highlightTrackId={highlightTrackId}
            viewer={viewer}
            onNeedLogin={() => openLogin("stay", tr("Sign up free first to message artists — or log in if you already have an account."))}
            onGoSignup={goToSignup}
            listenerName={listenerName}
            voterKey={voterKey}
            onListenerNameChange={saveListenerName}
            onPlay={playTrack}
            currentId={currentId}
            playing={playing}
           
            onBoost={(track) => setBoostTarget({ track })}
            onReport={(track) => setReportTarget(track)}
            onBuy={(p) => setBuyTarget(p)}
            onPlayTrack={(trackId) => {
              const t = tracks.find((x) => x.id === trackId);
              if (t) playTrack(t);
            }}
            savedTrackIds={mySavedTrackIds}
            queuedTrackIds={new Set(myQueue.map((q) => q.trackId))}
            onOpenPlaylists={(track) => setPlaylistTarget(track)}
            onOpenArtist={(artistId) => openProfile(artistId)}
            onMessage={(artistId) => openMessages(artistId)}
            onGoLive={() => goTab("live")}
            onGoUpload={() => { if (viewer?.artistId != null) openMyProfile("studio"); else if (viewer) openMyProfile(); else goToSignup(); }}
            onBack={closeProfile}
            onProfileDeleted={() => void handleProfileDeleted()}
            onOpenListenerProfile={(l) => setListenerCardId(l.id)}
            initialTab={profileTabRequest.tab}
            initialTabNonce={profileTabRequest.n}
          />
        )}

        {!authView && data && tab === "battles" && (
          <BattlesTab
            signedIn={viewer != null}
            viewerArtistId={viewer?.artistId ?? null}
            viewerIsFounder={viewer?.artistId != null && data.artists.some((a) => a.id === viewer.artistId && a.isFounder)}
            battleWatchdog={data.battleWatchdog}
            battles={data.battles}
            battleOfTheDay={data.battleOfTheDay}
            latestCrown={data.latestCrown}
            weeklyCharts={data.weeklyCharts}
            artists={data.artists}
            listenerName={listenerName}
            onListenerNameChange={saveListenerName}
            onOpenTrack={openTrack}
            results={data.battleResults}
            crowns={data.battleCrowns}
            voteGoal={data.battleVoteGoal}
            stats={data.stats}
            tracks={tracks}
            voterKey={voterKey}
            onPlay={playTrack}
            currentId={currentId}
            playing={playing}
            onGoListen={() => goTab("listen")}
            onOpenArtist={(artistId) => openProfile(artistId)}
            onGoSignup={goToSignup}
            onNeedLogin={() => openLogin("stay", tr("Sign up free first so your follows stay with you — or log in if you already have an account."))}
          />
        )}

        {!authView && data && tab === "community" && (
          <CommunityTab
            viewer={viewer}
            voterKey={voterKey}
            onGoSignup={goToSignup}
            onNeedLogin={() => openLogin("stay", tr("Sign up free first so your follows stay with you — or log in if you already have an account."))}
            onNeedProfile={() => openMyProfile()}
            viewerArtistId={viewer?.artistId ?? null}
            artists={data.artists}
            tracks={tracks}
            reels={data.reels}
            comments={data.comments}
            follows={data.follows}
            stats={data.stats}
            listenerProfiles={data.listenerProfiles}
            listenerName={listenerName}
            onListenerNameChange={saveListenerName}
            onPlay={playTrack}
            onGoListen={(trackId) => {
              const t = tracks.find((x) => x.id === trackId);
              if (t) openProfile(t.artistId);
            }}
            onSeeArtist={(artistId) => {
              openProfile(artistId);
            }}
          />
        )}





        {!authView && data && tab === "live" && (
          <LiveTab
            viewerArtistId={viewer?.artistId ?? null}
            viewerIsFounder={viewer?.artistId != null && data.artists.some((a) => a.id === viewer.artistId && a.isFounder)}
            hostInvites={data.hostInvites}
            hostWatchdog={data.hostWatchdog}
            freeBoostsBalance={viewer?.freeBoostsBalance ?? 0}
            artists={data.artists}
            stations={data.stations}
            focusStationId={focusStationId}
            sessions={data.liveSessions}
            offlineSubmissions={data.offlineSubmissions}
            songRequests={data.songRequests}
            tracks={tracks}
            listenerName={listenerName}
            voterKey={voterKey}
            onListenerNameChange={saveListenerName}
            tunedSessionId={tunedSessionId}
            onTuneIn={tuneIn}
            onLeave={leaveLive}
            onNeedLogin={() => openLogin("stay")}
            onGoSignup={() => goToSignup()}
            onBecomeHost={() => { if (viewer) openMyProfile("host"); else goToSignup("host"); }}
            onUpload={goUploadSong}
           
            onBoost={(track, hostArtistId, stationId) => setBoostTarget({ track, hostArtistId, stationId })}
            onOpenArtist={(artistId) => openProfile(artistId)}
          />
        )}


        {!authView && data && tab === "messages" && (
          <MessagesView
            viewer={viewer}
            artists={data.artists}
            threadArtistId={dmThreadArtistId}
            onSelectThread={setDmThreadArtistId}
            onOpenProfile={(artistId) => openProfile(artistId)}
            onGoMyProfile={() => openMyProfile()}
            onNeedLogin={() => openLogin("stay")}
          />
        )}

        {!authView && data && tab === "library" && (
          <LibraryTab
            playlists={data.playlists}
            librarySaves={data.librarySaves}
            queueItems={data.queueItems}
            tracks={tracks}
            listenerProfiles={data.listenerProfiles}
            listenerName={listenerName}
            voterKey={voterKey}
            onListenerNameChange={saveListenerName}
            onPlay={playTrack}
            currentId={currentId}
            playing={playing}
            onOpenPlaylists={(track) => setPlaylistTarget(track)}
            onGoListen={() => goTab("listen")}
          />
        )}


      </main>

      {loginOpen && (
        <LoginModal onClose={() => setLoginOpen(false)} onGoSignup={goToSignup} onForgotPassword={openForgotPassword} notice={loginNotice} onLoggedIn={handleLoggedIn} />
      )}

      {/* The one media viewer — every photo and reel on the site
          expands here (openMedia). Mounted once, above every dialog. */}
      <MediaViewerHost
        viewerArtistId={viewer?.artistId ?? null}
        viewerIsFounder={!!(viewer?.artistId != null && data?.artists.some((a) => a.id === viewer.artistId && a.isFounder))}
        artists={data?.artists ?? []}
        onGoSignup={goToSignup}
      />

      {reportTarget && (
        <ReportPanel track={reportTarget} onClose={() => setReportTarget(null)} />
      )}

      {boostTarget && data && (
        <BoostPanel
          ownStationName={data.artists.find((a) => a.id === viewer?.artistId && a.isHost)?.stationName || data.artists.find((a) => a.id === viewer?.artistId && a.isHost)?.name || null}
          paymentsEnabled={data.paymentsEnabled}
          track={boostTarget.track}
          initialHostId={boostTarget.hostArtistId}
          initialStationId={boostTarget.stationId}
          hosts={data.artists.filter((a) => a.isHost && (a.id !== viewer?.artistId || (viewer?.freeBoostsBalance ?? 0) > 0))}
          ownArtistId={viewer?.artistId ?? null}
          freeBoostsBalance={viewer?.freeBoostsBalance ?? 0}
          boostTiers={data.boostTiers}
          hostPercent={data.boostSplit.hostPercent}
          platformPercent={data.boostSplit.platformPercent}
          voterKey={voterKey}
          defaultName={listenerName}
          onClose={() => setBoostTarget(null)}
        />
      )}

      {buyTarget && data && (
        <BuyPanel
          paymentsEnabled={data.paymentsEnabled}
          artist={data.artists.find((a) => a.id === buyTarget.artistId) ?? null}
          product={buyTarget}
          platformPercent={data.shopSplit.platformPercent}
          artistPercent={data.shopSplit.artistPercent}
          defaultBuyerName={listenerName}
          voterKey={voterKey}
          onClose={() => setBuyTarget(null)}
        />
      )}

      {playlistTarget && data && (
        <PlaylistPanel
          track={playlistTarget}
          playlists={myPlaylists}
          allPlaylists={data.playlists}
          listenerName={listenerName}
          onListenerNameChange={saveListenerName}
          onClose={() => setPlaylistTarget(null)}
          onGoLibrary={() => { setPlaylistTarget(null); goTab("library"); }}
        />
      )}

      {listenerCardId != null && data && (() => {
        const card = data.listenerAccounts.find((l) => l.id === listenerCardId) ?? null;
        return card ? (
          <ListenerProfileCard
            listener={card}
            isOwn={viewer?.listener?.id === card.id}
            onClose={() => setListenerCardId(null)}
          />
        ) : null;
      })()}

      {menuOpen && (
        <div className="fixed inset-x-0 bottom-0 top-[var(--app-header-h,8.625rem)] z-50">
          <button type="button" aria-label={tr("Close menu")} onClick={() => setMenuOpen(false)} className="absolute inset-0 bg-black/60" />
          <aside className="absolute right-0 top-0 flex h-full w-72 max-w-[85vw] flex-col overflow-y-auto border-l border-[var(--border)] bg-[var(--surface)] p-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
            <div className="flex items-center justify-between">
              <span className="font-display text-base">{tr("MENU")}</span>
              <button type="button" onClick={() => setMenuOpen(false)} aria-label={tr("Close menu")} className="inline-flex min-h-11 items-center gap-1 p-1 text-sm font-bold text-[var(--dim)]">
                <X size={20} /> {tr("Close")}
              </button>
            </div>
            <div className="mt-4 flex items-center gap-3">
              {viewer ? (
                <img src={viewerAvatar} alt="" className="h-12 w-12 rounded-full object-cover ring-2 ring-[var(--accent)]" />
              ) : (
                <span aria-hidden="true" className="flex h-12 w-12 shrink-0 items-center justify-center text-[var(--dim)]"><User size={22} /></span>
              )}
              <div className="min-w-0">
                <p className="truncate font-bold">{viewer ? viewer.displayName : tr("Browsing")}</p>
                <p className="text-xs text-[var(--dim)]">{viewer ? (viewer.listener ? tr("Listener account") : tr("Artist account")) : tr("Log in to run a station")}</p>
              </div>
            </div>
            <div className="mt-4 border-b pb-3">
              <p className="flex items-center gap-2 px-3 text-xs font-bold uppercase tracking-wide text-[var(--dim)]">
                <Globe size={15} /> {tr("Language")}
              </p>
              <div className="mt-2 flex flex-col gap-1" role="radiogroup" aria-label={tr("Language")}>
                {LANGUAGES.map((l) => (
                  <button
                    key={l.code}
                    type="button"
                    role="radio"
                    aria-checked={getLang() === l.code}
                    onClick={() => void setLang(l.code as Lang)}
                    className={`flex items-center gap-2 px-3 py-2.5 text-left text-sm font-semibold ${getLang() === l.code ? " text-[var(--accent)]" : ""}`}
                  >
                    {l.label}
                    {getLang() === l.code && <Check size={16} className="ml-auto" />}
                  </button>
                ))}
              </div>
              <button
                type="button"
                aria-pressed={getAutoTranslate()}
                onClick={() => setAutoTranslate(!getAutoTranslate())}
                className="mt-2 flex min-h-[44px] w-full items-center gap-3 px-3 py-2.5 text-left "
              >
                <span className="min-w-0 flex-1">
                  <span className="block break-words text-sm font-semibold">{tr("Auto-translate messages")}</span>
                  <span className="block break-words text-xs leading-snug text-[var(--dim)]">{tr("Chat and messages in your language, automatically.")}</span>
                </span>
                <span aria-hidden="true" className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${getAutoTranslate() ? "bg-[var(--accent)]" : "bg-[var(--surface2)] ring-1 ring-[var(--border)]"}`}>
                  <span className={`absolute left-0.5 top-0.5 h-5 w-5 rounded-full transition-transform ${getAutoTranslate() ? "translate-x-5 bg-[var(--on-accent)]" : "translate-x-0 bg-[var(--dim)]"}`} />
                </span>
              </button>
            </div>
            <nav className="mt-3 flex flex-col gap-1" aria-label={tr("Account menu")}>
              {viewer ? (
                <>
                  <button type="button" onClick={() => { setMenuOpen(false); goTab("library"); }} className="flex items-center gap-2 px-3 py-2.5 text-left text-sm font-semibold ">
                    <Library size={17} />  {tr("My Library")} {myQueue.length > 0 && (
                      <span className="ml-auto shrink-0  text-[11px] font-bold text-[var(--accent)] underline underline-offset-4 decoration-2" aria-label={countLabel(myQueue.length, "{a} track in your queue", "{a} tracks in your queue")}>{myQueue.length}</span>
                    )}
                  </button>
                  <button type="button" onClick={() => openMessages()} className="flex items-center gap-2 px-3 py-2.5 text-left text-sm font-semibold ">
                    <MessageCircle size={17} />  {tr("Messages")} {dmUnread > 0 && (
                      <span className="ml-auto shrink-0  text-[11px] font-bold text-[#ff5a6e]" aria-label={countLabel(dmUnread, "{a} unread message", "{a} unread messages")}>{dmUnread}</span>
                    )}
                  </button>
                  <button type="button" onClick={() => { setMenuOpen(false); if (viewer.listener) setListenerCardId(viewer.listener.id); else openMyProfile(); }} className="flex items-center gap-2 px-3 py-2.5 text-left text-sm font-semibold ">
                    <User size={17} />  {tr("Profile")}</button>
                  <button type="button" onClick={() => { setMenuOpen(false); if (viewer.artistId != null) openMyProfile("studio"); else openMyProfile(); }} className="flex items-center gap-2 px-3 py-2.5 text-left text-sm font-semibold ">
                    <Upload size={17} />  {tr("Upload a song")}</button>
                  <button type="button" onClick={() => { setMenuOpen(false); openMyProfile("stats"); }} className="flex items-center gap-2 px-3 py-2.5 text-left text-sm font-semibold ">
                    <BarChart3 size={17} />  {tr("My Stats")}</button>
                  <button type="button" onClick={() => { setMenuOpen(false); openMyProfile("shop"); }} className="flex items-center gap-2 px-3 py-2.5 text-left text-sm font-semibold ">
                    <ShoppingBag size={17} />  {tr("My Shop")}</button>
                  <button type="button" onClick={() => { setMenuOpen(false); if (data?.artists.find((a) => a.id === viewer.artistId)?.isHost) { goTab("live"); window.setTimeout(() => document.getElementById("live-host-console")?.scrollIntoView({ behavior: "smooth", block: "start" }), 150); } else openMyProfile("host"); }} className="flex min-h-11 items-center gap-2 px-3 py-2.5 text-left text-sm font-semibold ">
                    <RadioTower size={17} />  {data?.artists.find((a) => a.id === viewer.artistId)?.isHost ? tr("Host controls") : tr("Become a Host — $20/mo")}</button>
                  {viewer.artistId != null && !data?.artists.find((a) => a.id === viewer.artistId)?.isFounder && (
                    <button type="button" onClick={() => { setMenuOpen(false); openMyProfile("about"); window.setTimeout(() => document.getElementById("delete-my-profile")?.scrollIntoView({ behavior: "smooth", block: "start" }), 400); }} className="flex items-center gap-2 px-3 py-2.5 text-left text-sm font-semibold text-[#ff5a6e]">
                      <Trash2 size={17} />  {tr("Delete my profile")}</button>
                  )}
                  <button type="button" onClick={() => { setMenuOpen(false); void logOut(); }} className="flex items-center gap-2 px-3 py-2.5 text-left text-sm font-semibold ">
                    <LogOut size={17} />  {tr("Sign out")}</button>
                </>
              ) : (
                <>
                  <button type="button" onClick={() => { setMenuOpen(false); openLogin("profile"); }} className="flex items-center gap-2 px-3 py-2.5 text-left text-sm font-semibold ">
                    <LogIn size={17} />  {tr("Log in")}</button>
                  <button type="button" onClick={() => { setMenuOpen(false); goToSignup("artist"); }} className="flex items-center gap-2 px-3 py-2.5 text-left text-sm font-semibold text-[var(--accent)]">
                    <UserPlus size={17} />  {tr("Sign up")}</button>
                </>
              )}
            </nav>
          </aside>
        </div>
      )}

      {currentTrack && tunedSessionId == null && (
        <PlayerBar
          track={currentTrack}
          playing={playing}
          currentTime={currentTime}
          duration={duration}
          queueCount={myQueue.length}
          nextTitle={myQueue[0]?.trackTitle ?? null}
          onToggle={() => playTrack(currentTrack)}
          onPrev={() => step(-1)}
          onNext={() => step(1)}
          error={playbackError}
          onSeek={(value) => {
            const audio = audioRef.current;
            if (audio) audio.currentTime = value;
            setCurrentTime(value);
          }}
          rateBar={<FireColdBar track={currentTrack} voterKey={voterKey} viewerArtistId={viewer?.artistId ?? null} />}
        />
      )}
    </div>
  );
}

function TabButton({ active, onClick, icon, label, badge, badgeLabel, compact }: { active: boolean; onClick: () => void; icon: ReactNode; label: string; badge?: number; badgeLabel?: string; compact?: boolean }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`relative inline-flex items-center justify-center whitespace-nowrap font-semibold ${compact ? "min-w-0 flex-[1_1_auto] flex-col gap-0 px-0.5 py-1 text-[9px] leading-tight tracking-[-0.02em] min-[360px]:text-[10px] min-[400px]:text-[11px] min-[480px]:text-[11px] md:flex-row md:gap-1.5 md:px-3 md:py-1.5 md:text-[13px]" : "shrink-0 gap-1 px-2 py-1.5 text-xs sm:gap-1.5 sm:px-3 sm:text-[13px]"} ${active ? " text-[var(--accent)] underline underline-offset-4 decoration-2" : "text-[var(--dim)]"}`}
    >
      {icon}
      <span className="flex min-w-0 items-center gap-0.5">
        <span className="whitespace-nowrap">{label}</span>
        {/* Badge sits inline right after the label — never floated to a
            corner where it reads as outside the tab (2026-12-15 check).
            Kept slim (no min-width floor, smaller type) so the longest
            label + badge — Battles — stays whole inside its column at
            phone width instead of clipping its last letter
            (2026-12-16 artist check). */}
        {badge != null && badge > 0 && (
          <span aria-label={badgeLabel ?? tr("{a} waiting", { a: badge })} className="flex h-4 shrink-0 items-center justify-center text-[9px] font-bold leading-none text-[var(--accent)]">
            {badge}
          </span>
        )}
      </span>
    </button>
  );
}

function LiveBadge() {
  // Plain red words + dot — NO box around the words (White's rule,
  // 2026-12-15 screenshot: ON AIR sat in a red box and wrapped).
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-[11px] font-bold tracking-wide text-[#ff5a6e]">
      <span className="h-2 w-2 shrink-0 rounded-full bg-[#ff5a6e]" />
      {tr("ON AIR")}
    </span>
  );
}

// One source of truth for live-queue counts, used by the station card,
// the room queue header, the host console and Your Station so the
// numbers can never disagree: upNext excludes the track playing now
// and everything already played; waitingSubmissions are the unplayed,
// not-yet-playing submissions waiting in the queue.
function liveQueueCounts(queue: { isCurrent: boolean; played: boolean; isSubmission: boolean }[]) {
  return {
    upNext: queue.filter((q) => !q.isCurrent && !q.played).length,
    waitingSubmissions: queue.filter((q) => q.isSubmission && !q.isCurrent && !q.played).length,
  };
}

// ONE derived live state for every indicator — station card, Live
// list, host console, badges. The server already derives artist.isLive
// as flag-OR-session; deriving the same way here means a cached
// payload can never show ON AIR in one place and offer Go Live in
// another (2026-12-15 detailed check). 'onsite' = live session here,
// 'external' = flag set, streaming on their own channel, 'off'.
type WaitingSubmission = {
  key: string;
  trackTitle: string | null;
  trackArtistName: string | null;
  submittedBy: string;
  isColdestBoost: boolean;
  createdAt: string | null;
  live: boolean;
};

// One waiting-submissions list everywhere: unplayed submissions already
// in the live queue plus offline submissions still pending, deduped by
// host + track + submitter so a queued offline row is never counted
// twice and direct-live submissions are never invisible.
function waitingSubmissionsFor(hostId: number, sessions: LiveSession[], offlineSubmissions: OfflineSubmission[]): WaitingSubmission[] {
  const session = sessions.find((x) => x.hostArtistId === hostId) ?? null;
  const live = (session?.queue ?? [])
    .filter((q) => q.isSubmission && !q.isCurrent && !q.played)
    .map((q) => ({
      key: `live-${session!.id}-${q.id}`,
      trackTitle: q.trackTitle,
      trackArtistName: q.trackArtistName,
      submittedBy: q.submittedBy,
      isColdestBoost: !!q.isColdestBoost,
      createdAt: q.createdAt ?? null,
      live: true,
      dedupe: `${hostId}|${q.trackId}|${q.submittedBy.trim().toLowerCase()}`,
    }));
  const seen = new Set(live.map((x) => x.dedupe));
  const offline = offlineSubmissions
    .filter((sub) => sub.hostArtistId === hostId && sub.status === "pending")
    .filter((sub) => !seen.has(`${hostId}|${sub.trackId}|${sub.submittedBy.trim().toLowerCase()}`))
    .map((sub) => ({
      key: `offline-${sub.id}`,
      trackTitle: sub.trackTitle,
      trackArtistName: sub.trackArtistName,
      submittedBy: sub.submittedBy,
      isColdestBoost: sub.isColdestBoost,
      createdAt: sub.createdAt,
      live: false,
    }));
  return [...live.map(({ dedupe: _dedupe, ...rest }) => rest), ...offline];
}

// How long a watchdog row has been waiting: "3 days", "1 day",
// "5 hours". The watchdog only lists rows past 24 hours, so minutes
// never show.
function watchdogWaitLabel(waitingSinceIso: string): string {
  const ms = Date.now() - new Date(waitingSinceIso).getTime();
  const days = Math.floor(ms / 86_400_000);
  if (days >= 1) return `${days} ${tr(days === 1 ? "day" : "days")}`;
  const hours = Math.max(1, Math.floor(ms / 3_600_000));
  return `${hours} ${tr(hours === 1 ? "hour" : "hours")}`;
}

function stationLiveState(artist: { isLive: boolean }, session: unknown): "onsite" | "external" | "off" {
  if (session) return "onsite";
  return artist.isLive ? "external" : "off";
}

// One clear state per queue item, never contradictory badges:
// waiting submission = WAITING, playing = PLAYING NOW,
// done = PLAYED ✓ only.
function QueueStateBadges({ q }: { q: { isCurrent: boolean; played: boolean; isSubmission: boolean; isColdestBoost?: boolean; submittedBy: string; boostTotalCents: number } }) {
  return (
    <>
      {q.isCurrent && <span className="max-w-full break-words  text-[11px] font-bold text-[#ff5a6e]">{tr("PLAYING NOW")}</span>}
      {!q.isCurrent && q.played && <span className="max-w-full break-words  text-[11px] font-bold text-[var(--dim)]">{tr("PLAYED ✓")}</span>}
      {!q.isCurrent && !q.played && q.isSubmission && (
        <span className="max-w-full break-words  text-[11px] font-bold leading-snug text-[var(--accent)]">
          {tr("WAITING")}{q.submittedBy ? ` · ${q.submittedBy}` : ""}
        </span>
      )}
      {(q.isCurrent || q.played) && q.isSubmission && (
        <span className="max-w-full break-words  text-[11px] font-bold leading-snug text-[var(--accent)]">
          {tr("SUBMISSION")}{q.submittedBy ? ` · ${q.submittedBy}` : ""}
        </span>
      )}
      {q.isColdestBoost && <span className="word-gaps max-w-full break-words  text-[11px] font-bold leading-snug text-[#8fd0ff]"><Snowflake size={11} className="mr-1 inline" />{tr("COLDEST OF THE WEEK — SHOW LOVE")}</span>}
      {q.boostTotalCents > 0 && <span className="max-w-full break-words  text-[11px] font-bold text-[var(--accent)] underline underline-offset-4 decoration-2">{tr("BOOSTED")} {money(q.boostTotalCents)}</span>}
    </>
  );
}

// Home tab, per White's order (2026-12-14): sign-up/login up top, then the
// rules of the platform — simple n sweet. No artist directory on the front
// page; everything an artist does lives on their profile, and discovery
// happens through the Artists tab, Live, Community, Battles and profile links.
// The AI music welcome sign on the front page, by White's order: big,
// known, no hate, no discrimination, a respected area. Unboxed like the
// rest of the front page (box frame removed at White's order, 2026-12-14).
// The burning-skyline emblem on the sign (White's order, 2026-12-14):
// a realistic city skyline on fire like the site background — generated
// banner art, dark towers with lit windows, real flames and smoke behind
// the rooftops. Decorative; the headline carries the meaning.
function BurningSkylineEmblem() {
  return (
    <img
      src={aiSignSkyline}
      alt=""
      aria-hidden="true"
      className="mx-auto mb-5 w-full object-cover "
    />
  );
}

function AiMusicSign() {
  return (
    <section aria-label={tr("AI music has a home with us")} className="pt-8">
      <div className="mx-auto max-w-3xl text-center">
        <BurningSkylineEmblem />
        <h2 className="font-display fire-title text-4xl leading-[0.95] min-[420px]:text-5xl sm:text-6xl">
          <span className="block">{tr("AI MUSIC")}</span>
          <span className="fire-gradient-text block">{tr("HAS A HOME")}</span>
          <span className="fire-gradient-text block">{tr("WITH US")}</span>
        </h2>
        <p className="mt-3 text-xs font-bold uppercase tracking-[0.25em] text-[var(--gold)] sm:text-sm">
          {tr("No hate. No discrimination.")}</p>
        <p className="mx-auto mt-3 max-w-xl text-sm leading-relaxed text-[#e8d9cf] sm:text-[15px]">
          {tr("The Majik Room is a respected space for AI artists. Your music is welcome here, your work is honored, and every artist is treated fairly.")}</p>
      </div>
    </section>
  );
}

function PlatformRules() {
  // Shrink toggle (White, 2026-12-24): the rules take the whole front
  // page, so the heading carries a word-labeled shrink/show control.
  // Open by default; the choice rides the same session map the live
  // console sections use, so it stays how the viewer left it.
  const [rulesOpen, setRulesOpen] = useState(() => liveSectionOpenState.get("platform-rules") ?? true);
  const toggleRules = () =>
    setRulesOpen((v) => {
      liveSectionOpenState.set("platform-rules", !v);
      return !v;
    });
  const rules: { icon: ReactNode; title: string; body: string | string[] }[] = [
    {
      icon: <Headphones size={20} />,
      title: tr("Everyone can listen — free"),
      body: tr("Anyone can listen, browse, vote, rate songs and check the charts. No account needed. Listeners and visitors can also tip any artist, submit a song to a station, and buy a submission. Artists and hosts log in with email."),
    },
    {
      icon: <Upload size={20} />,
      title: tr("Uploads are free with Premium"),
      body: tr("Uploads are free and unlimited with Artist Premium or Host Premium. Pick your plan, build your page and put your songs up."),
    },
    {
      // Every money door in ONE entry, each named once with its
      // price and one line of what it gets (White, 2026-12-21 — the
      // grid used to stack five overlapping money rules).
      icon: <BadgeDollarSign size={20} />,
      title: tr("What things cost — every door, once"),
      // One door per line (White, 2026-12-21 — this body used to be
      // one giant paragraph). Same words, same prices, nothing
      // added or dropped; each line renders as its own line below.
      body: [
        tr("Uploads are free and unlimited with a monthly premium."),
        tr("Artist Premium — $10/month: unlimited song uploads."),
        tr("Host Premium — $20/month: unlimited song uploads — hosting runs through Host Premium — your own station, go live, take submissions, plus the extras: a verified badge by your name, 5 free boosts and a 24-hour front-page reel spot every month, and Pimp My Room, your own uploaded look (your profile on Artist Premium; your station and live room on Host Premium, with top billing in Host Stations)."),
        tr("Host Premium also brings your own station link — themajikroom.com/live/your-name, opening the site right at your station — a second station under your name with its own shows and queue, and one co-host who can go live and run your queues on both stations but never touches your money, your station names or links, or your settings."),
        tr("If Host Premium lapses, the link, the second station and your co-host's keys pause — everything stays saved and comes back when you resubscribe."),
        tr("Access to go live is granted upon successful payment of the host subscription."),
        tr("Premiums are monthly only."),
        tr("Premium lives on your profile, in the Pimp My Room tab."),
        tr("Tips, boosts, highlights and shop run through each artist's own link — the site is just the door."),
        tr("Spotlight runs through White Majik's own link — the site is just the door."),
        tr("Listeners tap in free, no account needed."),
      ],
    },
    {
      // White's order, 2026-12-22: the Room is only the gateway
      // door to the print store — no store support questions are
      // answered here.
      icon: <Shirt size={20} />,
      title: tr("Print Shop — we're just the door"),
      body: tr("The Majik Room is only the gateway to the print store. The store on the other side runs itself, and its pages are easy to follow — once you go through, you're on your own, and we don't answer questions about the store here."),
    },
    {
      icon: <Users size={20} />,
      title: tr("Hosts run their own rooms"),
      body: [
        tr("Hosts run their own rooms — their own rules, their own prices, full control."),
        tr("Hosts set their own submission price — or keep submissions free."),
      ],
    },
    {
      icon: <Home size={20} />,
      title: tr("My House"),
      body: tr("A host can open their own house with a one-time $3 door fee paid through White Majik's own link. Members join through the host's own link at the host's price — the host keeps 100%. Every house has its own chatroom for its members, and disrespect in a house gets reported to the founder."),
    },
    {
      icon: <Headphones size={20} />,
      title: tr("Listener profiles"),
      body: tr("Listeners can sign up for a listener profile — a name, a photo, and a bio. Listening stays free, and a listener profile carries no uploads and no premium."),
    },
    {
      icon: <ShieldAlert size={20} />,
      title: tr("No copyrighted music"),
      body: tr("Only upload music you own or have the rights to. You confirm your rights on every upload — that's the rule that keeps this platform clean."),
    },
    {
      icon: <KeyRound size={20} />,
      title: tr("Your music stays yours"),
      body: tr("Uploading gives The Majik Room no ownership and no permanent license — only permission to play it here while it's up. Delete your song and that permission ends."),
    },
    {
      icon: <DoorOpen size={20} />,
      title: tr("Leave anytime — everything goes with you"),
      body: tr("You are welcome to delete your profile at any time. When you do, every song, photo, and file you uploaded is automatically and permanently deleted from the platform. Nothing of yours stays behind."),
    },
    {
      icon: <Flame size={20} />,
      title: tr("Boosts feature a track up top"),
      body: tr("Boost a track on a host's station and it's featured up top on that station."),
    },
    {
      icon: <Swords size={20} />,
      title: tr("Battle of the Songs"),
      body: tr("First song to 10 votes wins and stays champion — and the next battle starts right away, so a battle is always running. The day's most-voted fight runs as Battle of the Day in the Battles tab. The winner takes the Crown Board, a day in the Latest Crown line and Auto DJ priority, and the fans who called it get named. Win 5 battles in a row and you get a free host month, granted by the founder. The founder can gift a free host month or a premium to any artist, by hand — his call."),
    },
    {
      icon: <User size={20} />,
      title: tr("Everything lives on your profile"),
      body: tr("Your songs, your shop, your photos, your trophies, your messages — it all lives on your profile. That's your page, your house."),
    },
  ];
  return (
    <section aria-label={tr("The rules of the platform")} className="pt-8">
      <h2 className="font-display text-center text-xl sm:text-2xl">{tr("THE RULES OF THE PLATFORM")}</h2>
      <p className="mx-auto mt-1 max-w-md text-center text-[13px] text-[var(--dim)]">{tr("Simple n sweet. This is how The Majik Room runs.")}</p>
      <div className="mt-2 text-center">
        <button
          type="button"
          aria-expanded={rulesOpen}
          onClick={toggleRules}
          className="inline-flex min-h-11 items-center gap-1.5 px-3 py-2 text-sm font-semibold text-[var(--accent)] underline underline-offset-4 decoration-2"
        >
          {rulesOpen ? tr("Shrink the rules") : tr("Show the rules")}
          <ChevronDown size={16} className={`shrink-0 transition-transform ${rulesOpen ? "rotate-180" : ""}`} />
        </button>
      </div>
      <div className={rulesOpen ? "mx-auto mt-8 grid max-w-3xl gap-x-10 gap-y-8 sm:grid-cols-2" : "hidden"}>
        {rules.map((rule) => (
          <div key={rule.title}>
            <p className="flex items-center gap-2 text-[var(--accent)]">
              {rule.icon}
              <span className="font-display text-base text-[var(--text)]">{rule.title}</span>
            </p>
            {Array.isArray(rule.body) ? (
              <div className="mt-1.5 space-y-1.5">
                {rule.body.map((line, i) => (
                  <p key={i} className="text-sm leading-relaxed text-[#e8d9cf]">{line}</p>
                ))}
              </div>
            ) : (
              <p className="mt-1.5 text-sm leading-relaxed text-[#e8d9cf]">{rule.body}</p>
            )}
          </div>
        ))}
      </div>
      <div className={rulesOpen ? "mt-8 text-center" : "hidden"}>
        <a
          href="/privacy.html"
          className="inline-flex min-h-11 items-center px-3 py-2 text-sm font-semibold text-[var(--accent)] underline underline-offset-4 decoration-2"
        >
          {tr("Privacy Policy")}
        </a>
      </div>
    </section>
  );
}

// Front-Page Highlight: one artist's rented 24 hours at the top of
// the front page — their reel playing on a muted loop, their name, a
// tap through to their profile. Only renders while a rental is live
// (the server sends nothing when the line is empty), so the front
// page gains no empty furniture.
function FrontHighlightSection({
  highlight,
  lineCount,
  onSeeArtist,
}: {
  highlight: FrontHighlight;
  lineCount: number;
  onSeeArtist: (artistId: number) => void;
}) {
  const ends = new Date(highlight.endsAt);
  return (
    <section aria-label={tr("Front-page highlight")} className="pt-6">
      <LiveSection
        id="front-page-highlight"
        title={tr("FRONT-PAGE HIGHLIGHT")}
        icon={<Crown size={20} className="shrink-0 text-[var(--accent)]" />}
        titleClassName="font-display text-xl sm:text-2xl"
      >
        <div className="mx-auto mt-2 max-w-[240px]">
          <button
            type="button"
            aria-label={tr("Watch the highlighted reel by {a}", { a: highlight.artistName })}
            onClick={() =>
              openMedia([
                {
                  kind: "video",
                  src: highlight.videoUrl,
                  label: tr("Highlighted reel by {a}", { a: highlight.artistName }),
                  targetType: "reel",
                  targetKey: String(highlight.reelId),
                  ownerArtistId: highlight.artistId,
                },
              ])
            }
            className="block w-full cursor-pointer"
          >
            <video
              src={highlight.videoUrl}
              autoPlay
              muted
              loop
              playsInline
              aria-hidden="true"
              className="pointer-events-none aspect-[3/4] w-full rounded bg-black object-contain"
            />
          </button>
        </div>
        <div className="mt-3 flex min-w-0 flex-wrap items-center justify-center gap-3 px-1">
          <img src={highlight.avatarUrl ?? defaultAvatar} alt="" className="h-10 w-10 shrink-0 rounded-full object-cover ring-2 ring-[var(--accent)]" />
          <span className="min-w-0">
            <span className="block break-words text-base font-bold">{highlight.artistName}</span>
            <span className="block text-xs text-[var(--dim)]">
              {tr("On the front page until {a} · {b}", {
                a: ends.toLocaleDateString(currentLocale(), { month: "short", day: "numeric" }),
                b: ends.toLocaleTimeString(currentLocale(), { hour: "numeric", minute: "2-digit" }),
              })}
            </span>
          </span>
          <button
            type="button"
            onClick={() => onSeeArtist(highlight.artistId)}
            aria-label={tr("Open {a}'s profile", { a: highlight.artistName })}
            className="inline-flex min-h-11 shrink-0 items-center px-2.5 py-2 text-sm font-semibold"
          >
            {tr("View profile")}</button>
        </div>
        {lineCount > 0 && (
          <p className="mt-2 text-center text-xs text-[var(--dim)]">
            {tr("{a} in line after this one", { a: lineCount })}
          </p>
        )}
      </LiveSection>
    </section>
  );
}

// The Premium Spot: a premium member's claimed 24 hours on the
// front page — its OWN line, separate from the paid Highlight line
// above. Only renders while a claimed spot is live.
function PremiumSpotSection({
  spot,
  lineCount,
  onSeeArtist,
}: {
  spot: FrontPremiumSpot;
  lineCount: number;
  onSeeArtist: (artistId: number) => void;
}) {
  const ends = new Date(spot.endsAt);
  return (
    <section aria-label={tr("Premium spot")} className="pt-6">
      <LiveSection
        id="front-page-premium-spot"
        title={tr("PREMIUM SPOT")}
        icon={<BadgeCheck size={20} className="shrink-0 text-[var(--accent)]" />}
        titleClassName="font-display text-xl sm:text-2xl"
      >
        <div className="mx-auto mt-2 max-w-[240px]">
          <button
            type="button"
            aria-label={tr("Watch the premium spot reel by {a}", { a: spot.artistName })}
            onClick={() =>
              openMedia([
                {
                  kind: "video",
                  src: spot.videoUrl,
                  label: tr("Premium spot reel by {a}", { a: spot.artistName }),
                  targetType: "reel",
                  targetKey: spot.reelId != null ? String(spot.reelId) : `spot:${spot.spotReelId}`,
                  ownerArtistId: spot.artistId,
                },
              ])
            }
            className="block w-full cursor-pointer"
          >
            <video
              src={spot.videoUrl}
              autoPlay
              muted
              loop
              playsInline
              aria-hidden="true"
              className="pointer-events-none aspect-[3/4] w-full rounded bg-black object-contain"
            />
          </button>
        </div>
        <div className="mt-3 flex min-w-0 flex-wrap items-center justify-center gap-3 px-1">
          <img src={spot.avatarUrl ?? defaultAvatar} alt="" className="h-10 w-10 shrink-0 rounded-full object-cover ring-2 ring-[var(--accent)]" />
          <span className="min-w-0">
            <span className="block break-words text-base font-bold">{spot.artistName}<VerifiedMark artist={{ isVerified: true }} /></span>
            <span className="block text-xs text-[var(--dim)]">
              {tr("Premium spot until {a} · {b}", {
                a: ends.toLocaleDateString(currentLocale(), { month: "short", day: "numeric" }),
                b: ends.toLocaleTimeString(currentLocale(), { hour: "numeric", minute: "2-digit" }),
              })}
            </span>
          </span>
          <button
            type="button"
            onClick={() => onSeeArtist(spot.artistId)}
            aria-label={tr("Open {a}'s profile", { a: spot.artistName })}
            className="inline-flex min-h-11 shrink-0 items-center px-2.5 py-2 text-sm font-semibold"
          >
            {tr("View profile")}</button>
        </div>
        {lineCount > 0 && (
          <p className="mt-2 text-center text-xs text-[var(--dim)]">
            {tr("{a} in line after this one", { a: lineCount })}
          </p>
        )}
      </LiveSection>
    </section>
  );
}

// Latest crown: for 24 hours after a battle crowns a winner, the
// Battles tab names the winning song and artist here, right by the
// Crown Board (the server only sends it inside that window). One
// line — the full record lives on the Crown Board below it.
function LatestCrownLine({
  crown,
  track,
  isCurrent,
  playing,
  onPlay,
  onSeeArtist,
}: {
  crown: LatestCrown;
  track: Track | null;
  isCurrent: boolean;
  playing: boolean;
  onPlay: (t: Track) => void;
  onSeeArtist: (artistId: number) => void;
}) {
  return (
    <section aria-label={tr("Latest crown")} className="pt-6">
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
        <Crown size={16} className="shrink-0 text-[var(--accent)]" />
        <span className="word-gaps font-bold text-[var(--accent)]">{tr("LATEST CROWN")}</span>
        <span className="font-bold">{crown.title}</span>
        <span className="text-[var(--dim)]">{tr("by")}</span>
        <button type="button" onClick={() => onSeeArtist(crown.artistId)} className="min-h-11 py-1 text-left font-semibold text-[var(--accent)]">{crown.artistName}</button>
        <span className="text-[var(--dim)]">{tr("took the {a} crown — Auto DJ priority for 24 hours.", { a: tr(crown.genre) })}</span>
        {track && (
          <button type="button" onClick={() => onPlay(track)} aria-label={isCurrent && playing ? tr("Pause {a}", { a: crown.title }) : tr("Play {a} by {b}", { a: crown.title, b: crown.artistName })} className="inline-flex min-h-11 items-center gap-1 py-1 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2">
            {isCurrent && playing ? <Pause size={15} /> : <Play size={15} className="ml-0.5" />} {isCurrent && playing ? tr("Pause") : tr("Play")}
          </button>
        )}
      </p>
    </section>
  );
}

// Battle of the Day: ONE crown fight showcased at the top of the
// Battles tab — the active battle with the most votes cast today
// (the server picks it, one pick per calendar day). Battles used to
// sit on the front page; White moved them home to the Battles tab
// (2026-12-21). Voting here is the same vote as any matchup below,
// same rules. Only renders while a battle is active; with songs
// opted in across the platform that is effectively always.
function BattleOfTheDaySection({
  battle,
  voteGoal,
  tracks,
  voterKey,
  viewerArtistId,
  signedIn,
  currentId,
  playing,
  onPlay,
}: {
  battle: Battle;
  voteGoal: number;
  tracks: Track[];
  voterKey: string;
  viewerArtistId: number | null;
  signedIn: boolean;
  currentId: number | null;
  playing: boolean;
  onPlay: (t: Track) => void;
}) {
  return (
    <section aria-label={tr("Battle of the day")} className="pt-8">
      <h2 className="font-display flex items-center gap-2 text-xl sm:text-2xl">
        <Swords size={20} className="shrink-0 text-[var(--accent)]" /> {tr("BATTLE OF THE DAY")}
      </h2>
      <p className="mt-1 text-sm text-[var(--dim)]">{tr("The day's most-voted crown fight — one showcase, right here in Battles.")}</p>
      <BattleMatchup
        viewerArtistId={viewerArtistId}
        guest={!signedIn}
        battle={battle}
        voteGoal={voteGoal}
        tracks={tracks}
        voterKey={voterKey}
        currentId={currentId}
        playing={playing}
        onPlay={onPlay}
      />
    </section>
  );
}

// Featured Reel Shelf (White, 2026-12-21): the front page carries
// the reels that are up on live shelves right now. The payload only
// ever sends reels whose owner's shelf is live, so this shelf is
// exactly what's on the artists' shelves — and while no artist has
// a reel up anywhere, it says so plainly instead of vanishing, so
// the door is always findable.
function FeaturedReelShelfSection({
  reels,
  artists,
  onSeeArtist,
}: {
  reels: Reel[];
  artists: Artist[];
  onSeeArtist: (artistId: number) => void;
}) {
  const artistById = new Map(artists.map((a) => [a.id, a]));
  const nameOf = (artistId: number) => artistById.get(artistId)?.name ?? tr("Unknown artist");
  return (
    <section aria-label={tr("Featured reel shelf")} className="pt-6">
      <LiveSection
        id="featured-reel-shelf"
        title={tr("FEATURED REEL SHELF")}
        icon={<Video size={20} className="shrink-0 text-[var(--accent)]" />}
        titleClassName="font-display text-xl sm:text-2xl"
      >
        {reels.length === 0 ? (
          <p className="mt-2 text-sm text-[var(--dim)]">{tr("No reels up yet — the first reel an artist puts on their Reel Shelf shows up right here.")}</p>
        ) : (
          <ul className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-4">
            {reels.map((reel, reelIndex) => (
              <li key={reel.id} className="relative">
                <button
                  type="button"
                  aria-label={tr("Watch reel by {a}, {b}", { a: nameOf(reel.artistId), b: fmtTime(reel.durationSec) })}
                  onClick={() =>
                    openMedia(
                      reels.map((r) => ({
                        kind: "video" as const,
                        src: r.videoUrl,
                        label: tr("Reel by {a}", { a: nameOf(r.artistId) }),
                        targetType: "reel" as const,
                        targetKey: String(r.id),
                        ownerArtistId: r.artistId,
                      })),
                      reelIndex,
                    )
                  }
                  className="block w-full cursor-pointer"
                >
                  <video
                    src={reel.videoUrl}
                    muted
                    playsInline
                    preload="metadata"
                    aria-hidden="true"
                    className="pointer-events-none aspect-[3/4] w-full rounded bg-black object-contain"
                  />
                </button>
                <button
                  type="button"
                  onClick={() => onSeeArtist(reel.artistId)}
                  aria-label={tr("Open {a}'s profile", { a: nameOf(reel.artistId) })}
                  className="mt-1 block min-h-11 break-words py-1 text-left text-xs font-semibold text-[var(--accent)]"
                >
                  {nameOf(reel.artistId)}
                </button>
                <p className="text-xs text-[var(--dim)]">{fmtTime(reel.durationSec)}</p>
              </li>
            ))}
          </ul>
        )}
      </LiveSection>
    </section>
  );
}

// Front-page reel REMOVED at White's order (2026-12-31): the 26-second
// "how it works" video no longer sits at the top of the front page.
// The file still lives in client/public/how-it-works-reel-v3.mp4 if he
// ever wants it back.

// Artist Spotlight Fridays: the founder's weekly pick, featured at
// the very top of the front page (White, 2026-12-24). Only renders when a spotlight is live
// (the server withholds scheduled picks from guests). Same shrinking
// chevron header as the live console — consistency everywhere.
function ArtistSpotlightSection({
  spotlight,
  track,
  isCurrent,
  playing,
  onPlay,
  onSeeArtist,
}: {
  spotlight: Spotlight;
  track: Track | null;
  isCurrent: boolean;
  playing: boolean;
  onPlay: (t: Track) => void;
  onSeeArtist: (artistId: number) => void;
}) {
  return (
    <section aria-label={tr("Artist spotlight")} className="pt-10">
      <LiveSection
        id="artist-spotlight"
        title={tr("ARTIST SPOTLIGHT")}
        icon={<Flame size={20} className="shrink-0 text-[var(--accent)]" />}
        titleClassName="font-display text-xl sm:text-2xl"
      >
        <p className="text-[13px] text-[var(--dim)]">{tr("Picked by White Majik — one artist, every Friday.")}</p>
        {/* Stacked, not squeezed (White, 2026-12-21): the words used
            to share one flex row with the avatar and both buttons,
            so the name/track/genre crushed beside the circle and the
            genre orphaned onto its own line. Now: avatar + name on
            one row, featured track and genre on their own full-width
            lines under it, buttons on their own row. */}
        <div className="mt-4 grid grid-cols-1">
          <div className="min-w-0 px-1 py-3">
            <div className="flex min-w-0 items-center gap-3">
              <img src={spotlight.avatarUrl ?? defaultAvatar} alt="" className="h-16 w-16 shrink-0 rounded-full object-cover ring-2 ring-[var(--accent)]" />
              <span className="flex min-w-0 flex-wrap items-center gap-1.5">
                <span className="min-w-0 break-words text-lg font-bold">{spotlight.artistName}</span>
                {spotlight.isHost && <span className="shrink-0  text-[11px] font-bold text-[var(--accent)]">{tr("HOST")}</span>}
              </span>
            </div>
            <span className="mt-2 block break-words text-sm text-[#e8d9cf]">
              {tr("Featured track:")} <span className="font-semibold text-[var(--text)]">{spotlight.trackTitle}</span>
            </span>
            {spotlight.genre && <span className="mt-0.5 block break-words text-xs leading-relaxed text-[var(--dim)]">{tr(spotlight.genre)}</span>}
            <div className="mt-1 flex flex-wrap items-center gap-2">
              {track && (
                <button
                  type="button"
                  aria-label={isCurrent && playing ? tr("Pause {a}", { a: spotlight.trackTitle }) : tr("Play {a}", { a: spotlight.trackTitle })}
                  onClick={() => onPlay(track)}
                  className="inline-flex min-h-11 shrink-0 items-center gap-1 px-1 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2"
                >
                  {isCurrent && playing ? <Pause size={18} /> : <Play size={18} className="ml-0.5" />} {isCurrent && playing ? tr("Pause") : tr("Play")}
                </button>
              )}
              <button
                type="button"
                onClick={() => onSeeArtist(spotlight.artistId)}
                aria-label={tr("Open {a}'s profile", { a: spotlight.artistName })}
                className="inline-flex min-h-11 shrink-0 items-center break-words px-2.5 py-2 text-sm font-semibold"
              >
                {tr("View profile")}</button>
            </div>
          </div>
        </div>
      </LiveSection>
    </section>
  );
}

function streamHref(raw: string): string {
  const v = raw.trim();
  if (!v) return "";
  return /^https?:\/\//i.test(v) ? v : `https://${v}`;
}

function StreamLinkButtons({ artist, showWatchLabel }: { artist: Artist; showWatchLabel?: boolean }) {
  const links: { label: string; url: string }[] = [];
  if (artist.twitchUrl) links.push({ label: tr("Twitch"), url: streamHref(artist.twitchUrl) });
  if (artist.tiktokUrl) links.push({ label: tr("TikTok"), url: streamHref(artist.tiktokUrl) });
  if (artist.youtubeUrl) links.push({ label: tr("YouTube"), url: streamHref(artist.youtubeUrl) });
  if (links.length === 0) return null;
  return (
    <span className="inline-flex flex-wrap gap-1.5">
      {links.map((l) => (
        <a
          key={l.label}
          href={l.url}
          target="_blank"
          rel="noreferrer"
          aria-label={tr("{a} {b} on {c}", { a: showWatchLabel ? "Watch" : "Open", b: artist.name, c: l.label })}
          className="inline-flex min-h-11 items-center gap-1.5 break-words px-3 py-2 text-sm font-bold text-[var(--text)]"
        >
          <Video size={16} className="shrink-0 text-[var(--accent)]" /> {showWatchLabel ? tr("Watch on {a}", { a: l.label }) : l.label} <ExternalLink size={14} className="shrink-0 text-[var(--dim)]" />
        </a>
      ))}
    </span>
  );
}

function ReactionBar({ track, listenerName, voterKey, onListenerNameChange }: { track: Track; listenerName: string; voterKey: string; onListenerNameChange: (n: string) => void }) {
  const queryClient = useQueryClient();
  const [error, setError] = useState("");
  const [pendingType, setPendingType] = useState<ReactionType | null>(null);
  // The platform payload carries counts only, so "your reaction" is
  // remembered on this device per track — the selected state the
  // listener sees is the last one they tapped here.
  const storageKey = `mp-reaction-${track.id}`;
  const [mine, setMine] = useState<ReactionType | null>(() => {
    try {
      const v = localStorage.getItem(storageKey);
      return v === "fire" || v === "love" || v === "hype" || v === "respect" ? v : null;
    } catch { return null; }
  });
  const react = useMutation({
    mutationFn: (args: { reactionType: ReactionType; reactorName: string }) =>
      api.reactToTrack({ trackId: track.id, reactionType: args.reactionType, reactorName: args.reactorName, voterKey }),
    onSuccess: (_data, args) => {
      setMine(args.reactionType);
      setError("");
      try { localStorage.setItem(storageKey, args.reactionType); } catch { /* private mode */ }
    },
    onError: (e) => setError(e instanceof Error ? tr(e.message) : tr("That reaction didn't go through — try again.")),
    onSettled: () => void queryClient.invalidateQueries({ queryKey: ["platform"] }),
  });
  const tap = (type: ReactionType) => {
    const name = listenerName.trim();
    if (!name) { setError(""); setPendingType(type); return; }
    react.mutate({ reactionType: type, reactorName: name });
  };
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <span className="inline-flex flex-wrap items-center gap-1.5" role="group" aria-label={tr("Reactions for {a}", { a: track.title })}>
        {REACTIONS.map(({ type, label, icon: Icon }) => {
          const count = track.reactions[type];
          const selected = mine === type;
          return (
            <button
              key={type}
              type="button"
              aria-label={tr("React {a} to {b}", { a: tr(label), b: track.title })}
              aria-pressed={selected}
              onClick={() => tap(type)}
              disabled={react.isPending}
              className={`inline-flex min-h-11 shrink-0 items-center justify-center gap-1 px-2 text-xs font-semibold disabled:opacity-50 ${selected ? "text-[var(--accent)] underline underline-offset-4 decoration-2" : "text-[var(--text)]"}`}
            >
              <Icon size={16} className="text-[var(--accent)]" /> {tr(label)}{count > 0 ? ` ${count}` : ""}{selected ? ` · ${tr("you")}` : ""}
            </button>
          );
        })}
      </span>
      {pendingType && (
        <DisplayNamePrompt
          busy={react.isPending}
          onCancel={() => setPendingType(null)}
          onSave={(saved) => {
            const type = pendingType;
            setPendingType(null);
            onListenerNameChange(saved);
            react.mutate({ reactionType: type, reactorName: saved });
          }}
        />
      )}
      {error && <span role="alert" className="text-xs font-semibold text-[#ff5a6e]">{error}</span>}
    </span>
  );
}

// FIRE / COLD weekly rating tabs — while the song is playing: in a
// live station queue's Now Playing, or in the listener's own player
// bar anywhere a song plays (White's rules, 2026-12-16, widened
// 2026-12-18 so guests can rate anywhere they can listen). Guests
// rate by browser id, members by account; the server holds the
// one-rating-per-listener-per-song-per-week discipline. Counts come
// from the payload so every screen agrees. Plain words, no boxes.
function FireColdBar({ track, voterKey, viewerArtistId }: { track: Track; voterKey: string; viewerArtistId: number | null }) {
  const queryClient = useQueryClient();
  const [error, setError] = useState("");
  const rate = useMutation({
    mutationFn: (rating: "fire" | "cold") => api.rateTrack({ trackId: track.id, rating, voterKey }),
    onSuccess: () => setError(""),
    onError: (e) => setError(e instanceof Error ? tr(e.message) : tr("That rating didn't go through — try again.")),
    onSettled: () => void queryClient.invalidateQueries({ queryKey: ["platform"] }),
  });
  const mine = track.myWeeklyRating;
  // White's rule: you can't rate your own songs.
  if (viewerArtistId != null && viewerArtistId === track.artistId) {
    return <p className="mt-3 text-sm text-[var(--dim)]">{tr("Your song — ratings come from the room.")} {tr("FIRE")} {track.weeklyFire} · {tr("COLD")} {track.weeklyCold}</p>;
  }
  return (
    <div className="mt-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1" role="group" aria-label={tr("Rate {a} fire or cold this week", { a: track.title })}>
        <span className="text-sm font-bold">{tr("Rate this song:")}</span>
        <button
          type="button"
          aria-label={tr("Rate {a} fire this week", { a: track.title })}
          aria-pressed={mine === "fire"}
          onClick={() => rate.mutate("fire")}
          disabled={rate.isPending}
          className={`inline-flex min-h-11 shrink-0 items-center gap-1 px-1 text-sm font-bold disabled:opacity-50 ${mine === "fire" ? "text-[var(--accent)] underline underline-offset-4 decoration-2" : "text-[var(--text)]"}`}
        >
          <Flame size={18} className="text-[var(--accent)]" /> {tr("FIRE")} {track.weeklyFire}{mine === "fire" ? ` · ${tr("you")}` : ""}
        </button>
        <button
          type="button"
          aria-label={tr("Rate {a} cold this week", { a: track.title })}
          aria-pressed={mine === "cold"}
          onClick={() => rate.mutate("cold")}
          disabled={rate.isPending}
          className={`inline-flex min-h-11 shrink-0 items-center gap-1 px-1 text-sm font-bold disabled:opacity-50 ${mine === "cold" ? "text-[#8fd0ff] underline underline-offset-4 decoration-2" : "text-[var(--text)]"}`}
        >
          <Snowflake size={18} className="text-[#8fd0ff]" /> {tr("COLD")} {track.weeklyCold}{mine === "cold" ? ` · ${tr("you")}` : ""}
        </button>
      </div>
      {error && <p role="alert" className="mt-1 text-xs font-semibold text-[#ff5a6e]">{error}</p>}
    </div>
  );
}

function TrackComments({ track, comments, listenerName, onListenerNameChange, canModerate, signedIn, onGoSignup }: { track: Track; comments: TrackComment[]; listenerName: string; onListenerNameChange: (n: string) => void; canModerate?: boolean; signedIn?: boolean; onGoSignup?: () => void }) {
  const queryClient = useQueryClient();
  const [name, setName] = useState(listenerName);
  // Signing out clears the listener name — never leave the signed-in
  // person's name prefilled for the next guest (2026-12-15 check).
  useEffect(() => { if (!listenerName) setName(""); }, [listenerName]);
  const [body, setBody] = useState("");
  const [error, setError] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [showNamePrompt, setShowNamePrompt] = useState(false);
  useEffect(() => { if (listenerName && !name) setName(listenerName); }, [listenerName]); // eslint-disable-line react-hooks/exhaustive-deps

  const add = useMutation({
    mutationFn: (authorName: string) => api.addComment({ trackId: track.id, authorName, body: body.trim() }),
    onSuccess: (_data, authorName) => {
      onListenerNameChange(authorName);
      setName(authorName);
      setBody("");
      setError("");
      setShowNamePrompt(false);
      void queryClient.invalidateQueries({ queryKey: ["platform"] });
    },
    onError: (e) => setError(e instanceof Error ? tr(e.message) : tr("That comment didn't post.")),
  });
  const remove = useMutation({
    mutationFn: (id: number) => api.deleteComment({ id, authorName: name.trim() }),
    onSuccess: () => { setConfirmDeleteId(null); void queryClient.invalidateQueries({ queryKey: ["platform"] }); },
    onError: (e) => setError(e instanceof Error ? tr(e.message) : tr("Couldn't delete that comment.")),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!body.trim()) { setError(tr("Write the comment first.")); return; }
    // First comment with no name set: one inline prompt, then the
    // comment posts under the saved name — no re-tap needed.
    if (!name.trim()) { setError(""); setShowNamePrompt(true); return; }
    setError("");
    add.mutate(name.trim());
  };

  return (
    <div className="p-3">
      <p className="text-xs font-bold uppercase tracking-wider text-[var(--dim)]">{tr("Comments on “")}{track.title}” · {track.commentCount}</p>
      {comments.length === 0 ? (
        <p className="mt-2 text-sm text-[var(--dim)]">{tr("No comments yet — be the first to say something about this track.")}</p>
      ) : (
        <ul className="mt-2 space-y-2">
          {comments.map((c) => (
            <li key={c.id} className="px-3 py-2">
              <div className="flex items-baseline justify-between gap-2">
                <p className="text-sm"><span className="font-bold">{c.authorName}</span> <span className="text-xs text-[var(--dim)]">{new Date(c.createdAt).toLocaleDateString(currentLocale(), { month: "short", day: "numeric" })} · {new Date(c.createdAt).toLocaleTimeString(currentLocale(), { hour: "numeric", minute: "2-digit" })}</span></p>
                {/* Delete is offered only to the comment's author (by the name typed above), the track's owner, or the platform owner — the server enforces the same rule. */}
                {(canModerate || (name.trim() !== "" && name.trim().toLowerCase() === c.authorName.trim().toLowerCase())) && (confirmDeleteId === c.id ? (
                  <button type="button" onClick={() => remove.mutate(c.id)} disabled={remove.isPending} className="shrink-0 px-2 py-1 text-[11px] font-bold text-[var(--accent)] underline underline-offset-4 decoration-2 disabled:opacity-50">{tr("Delete?")}</button>
                ) : (
                  <button type="button" aria-label={tr("Delete comment by {a} on {b}", { a: c.authorName, b: track.title })} onClick={() => setConfirmDeleteId(c.id)} className="inline-flex min-h-11 shrink-0 items-center gap-1 px-1 text-xs font-bold text-[#ff5a6e]"><Trash2 size={14} /> {tr("Delete")}</button>
                ))}
              </div>
              <TranslatedBody kind="comment" id={c.id} body={c.body} className="mt-0.5 block whitespace-pre-wrap break-words text-sm text-[#e6e6e9]" />
            </li>
          ))}
        </ul>
      )}
      {/* Guests read comments but never write them (White, 2026-12-18):
          the composer is for signed-up members; a guest gets the door. */}
      {!signedIn ? (
        <button type="button" onClick={onGoSignup} className="mt-3 min-h-11 w-full px-3 py-2 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2">
          {tr("Join free to comment")}
        </button>
      ) : (
      <form onSubmit={submit} className="mt-3 space-y-2">
        <div className="grid gap-2 sm:grid-cols-[180px_1fr]">
          <div>
            <label htmlFor={`comment-name-${track.id}`} className="sr-only">{tr("Your name for comment on")} {track.title}</label>
            <input id={`comment-name-${track.id}`} {...FIELDS.addComment.authorName} value={name} onChange={(e) => setName(e.target.value)} placeholder={tr("Your name")} className="w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]" />
          </div>
          <div>
            <label htmlFor={`comment-body-${track.id}`} className="sr-only">{tr("Comment on")} {track.title}</label>
            <input id={`comment-body-${track.id}`} {...FIELDS.addComment.body} value={body} onChange={(e) => setBody(e.target.value)} placeholder={tr("Say something about this track…")} className="w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]" />
          </div>
        </div>
        {showNamePrompt && (
          <DisplayNamePrompt
            busy={add.isPending}
            onCancel={() => setShowNamePrompt(false)}
            onSave={(saved) => { onListenerNameChange(saved); setName(saved); add.mutate(saved); }}
          />
        )}
        {error && <p role="alert" className="text-sm text-[var(--accent)]">{error}</p>}
        <button type="submit" disabled={add.isPending} className="inline-flex items-center gap-1.5 px-3 py-2 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2 disabled:opacity-50">
          <Send size={14} /> {add.isPending ? tr("Posting…") : tr("Post comment")}
        </button>
      </form>
      )}
    </div>
  );
}

function FollowButton({ artist, listenerName, voterKey, onListenerNameChange, compact, signedIn, onGoSignup, onNeedLogin }: { artist: Artist; listenerName: string; voterKey: string; onListenerNameChange: (n: string) => void; compact?: boolean; signedIn?: boolean; onGoSignup?: () => void; onNeedLogin?: () => void }) {
  const queryClient = useQueryClient();
  const [showNameForm, setShowNameForm] = useState(false);
  const [showGuestPrompt, setShowGuestPrompt] = useState(false);
  const [error, setError] = useState("");
  const myName = listenerName.trim();
  const isFollowing = myName.length > 0 && artist.followers.some((f) => f.trim().toLowerCase() === myName.toLowerCase());

  const follow = useMutation({
    mutationFn: (followerName: string) => api.followArtist({ artistId: artist.id, followerName, voterKey }),
    onSuccess: (_data, followerName) => { onListenerNameChange(followerName.trim()); setShowNameForm(false); setError(""); void queryClient.invalidateQueries({ queryKey: ["platform"] }); },
    onError: (e) => setError(e instanceof Error ? tr(e.message) : tr("Couldn't follow that artist.")),
  });
  const unfollow = useMutation({
    mutationFn: () => api.unfollowArtist({ artistId: artist.id, followerName: myName, voterKey }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["platform"] }),
    onError: (e) => setError(e instanceof Error ? tr(e.message) : tr("Couldn't unfollow.")),
  });

  // Nobody follows themselves: when the name in use is this artist's own
  // name, no Follow/Following control renders at all (the server also
  // rejects a self-follow outright).
  if (myName.length > 0 && myName.toLowerCase() === artist.name.trim().toLowerCase()) return null;

  if (isFollowing) {
    return (
      <span className="inline-flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => unfollow.mutate()} disabled={unfollow.isPending} aria-label={tr("Unfollow {a}", { a: artist.name })} className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap font-bold text-[var(--accent)] underline underline-offset-4 decoration-2 disabled:opacity-50 ${compact ? "px-2.5 py-1.5 text-xs" : "min-h-11 px-3 py-2 text-sm"}`}>
          <UserCheck size={15} />  {tr("Following ·")} {artist.followerCount}
        </button>
        <span className="text-xs text-[var(--dim)]">{tr("Tap to unfollow")}</span>
        {error && <span role="alert" className="text-xs text-[var(--accent)]">{error}</span>}
      </span>
    );
  }

  return (
    <span className="inline-flex flex-col gap-2">
      <span className="inline-flex flex-wrap items-center gap-2">
        <button
          type="button"
          aria-label={tr("Follow {a}", { a: artist.name })}
          onClick={() => {
            if (!signedIn && onGoSignup) { setShowGuestPrompt((v) => !v); setShowNameForm(false); }
            else if (myName) { follow.mutate(myName); } else { setShowNameForm((v) => !v); }
          }}
          disabled={follow.isPending}
          className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap font-bold text-[var(--accent)] disabled:opacity-50 ${compact ? "px-2.5 py-1.5 text-xs" : "min-h-11 px-3 py-2 text-sm"}`}
        >
          <UserPlus size={15} />  {tr("Follow ·")} {artist.followerCount}
        </button>
      </span>
      {showGuestPrompt && !signedIn && onGoSignup && (
        <span className="block max-w-xs p-3 text-left">
          <span className="block text-sm font-bold">{tr("Sign up free first so your follows stay with you.")}</span>
          <span className="mt-2 flex flex-wrap gap-2">
            <button type="button" onClick={onGoSignup} className="inline-flex min-h-11 items-center px-3 py-2 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2">{tr("Create my free profile")}</button>
            {onNeedLogin && <button type="button" onClick={onNeedLogin} className="inline-flex min-h-11 items-center px-3 py-2 text-sm font-semibold">{tr("Log in")}</button>}
            <button type="button" onClick={() => { setShowGuestPrompt(false); if (myName) follow.mutate(myName); else setShowNameForm(true); }} className="inline-flex min-h-11 items-center px-3 py-2 text-sm font-semibold">{myName ? tr("Follow as {a}", { a: myName }) : tr("Continue as guest")}</button>
          </span>
        </span>
      )}
      {showNameForm && (
        <DisplayNamePrompt
          busy={follow.isPending}
          onCancel={() => setShowNameForm(false)}
          onSave={(saved) => { setError(""); onListenerNameChange(saved); follow.mutate(saved); }}
        />
      )}
      {error && <span role="alert" className="text-xs text-[var(--accent)]">{error}</span>}
    </span>
  );
}

function TrackRow({
  track,
  comments,
  listenerName,
  voterKey,
  onListenerNameChange,
  expanded,
  onToggleComments,
  isCurrent,
  playing,
  isSaved,
  isQueued,
  onPlay,
  tipPayUrl,
  spotlightPayUrl,
  onBoost,
  onReport,
  onOpenPlaylists,
  onArtist,
  championGenre,
  canModerate,
  highlighted,
  isOwnTrack,
  onChangeCategory,
  signedIn,
  onGoSignup,
}: {
  track: Track;
  championGenre?: string;
  comments: TrackComment[];
  listenerName: string;
  voterKey: string;
  onListenerNameChange: (n: string) => void;
  expanded: boolean;
  onToggleComments: () => void;
  isCurrent: boolean;
  playing: boolean;
  isSaved: boolean;
  isQueued?: boolean;
  onPlay: () => void;
  tipPayUrl?: string | null;
  // Spotlight door (White, 2026-12-30): anyone can buy a spotlight
  // for any song, and that money goes to the FOUNDER through his own
  // money link — so this door takes the founder's payUrl, never the
  // song artist's. White puts the song up top by hand afterward; the
  // site applies nothing and takes no payment.
  spotlightPayUrl?: string | null;
  onBoost: () => void;
  onReport: () => void;
  onOpenPlaylists: () => void;
  onArtist: () => void;
  // True when the signed-in viewer owns this track or is the founder —
  // they can moderate (delete) any comment on it.
  canModerate?: boolean;
  // True when a /track/<id> link (or search hit) pointed at this row.
  highlighted?: boolean;
  // Owner viewing their own track — no tipping/boosting yourself.
  isOwnTrack?: boolean;
  // Signed-up members get the comment composer; guests get the
  // sign-up door instead (White, 2026-12-18).
  signedIn?: boolean;
  onGoSignup?: () => void;
  // Owner only: jump to Studio edit for this song's battle category.
  onChangeCategory?: () => void;
}) {
  const queryClient = useQueryClient();
  const [libHint, setLibHint] = useState("");
  const [queueAdded, setQueueAdded] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);
  const shareTrack = async () => {
    const result = await shareOrCopyLink(
      trackPath(track.id),
      track.title,
      tr("{a} by {b} on The Majik Room", { a: track.title, b: track.artistName }),
    );
    if (result === "copied") {
      setLinkCopied(true);
      window.setTimeout(() => setLinkCopied(false), 2500);
    }
  };
  const [confirmDelete, setConfirmDelete] = useState(false);
  const deleteMut = useMutation({
    mutationFn: () => api.deleteTrack({ id: track.id }),
    onSuccess: () => { setConfirmDelete(false); void queryClient.invalidateQueries({ queryKey: ["platform"] }); },
    onError: (e) => setLibHint(e instanceof Error ? tr(e.message) : tr("Couldn't delete that track.")),
  });
  const [pendingNameAction, setPendingNameAction] = useState<"save" | "playlist" | "queue" | null>(null);
  const saveMut = useMutation({
    mutationFn: (name: string) => api.saveToLibrary({ listenerName: name, trackId: track.id, voterKey }),
    onSuccess: () => { setLibHint(""); void queryClient.invalidateQueries({ queryKey: ["platform"] }); },
    onError: (e) => setLibHint(e instanceof Error ? tr(e.message) : tr("Couldn't save that track.")),
  });
  const unsaveMut = useMutation({
    mutationFn: (name: string) => api.removeFromLibrary({ listenerName: name, trackId: track.id, voterKey }),
    onSuccess: () => { setLibHint(""); void queryClient.invalidateQueries({ queryKey: ["platform"] }); },
    onError: (e) => setLibHint(e instanceof Error ? tr(e.message) : tr("Couldn't remove that save.")),
  });
  const queueMut = useMutation({
    mutationFn: (name: string) => api.addToQueue({ listenerName: name, trackId: track.id, voterKey }),
    onSuccess: () => { setLibHint(""); setQueueAdded(true); window.setTimeout(() => setQueueAdded(false), 1800); void queryClient.invalidateQueries({ queryKey: ["platform"] }); },
    onError: (e) => setLibHint(e instanceof Error ? tr(e.message) : tr("Couldn't add that to your queue.")),
  });
  // Save / playlist / queue live under the listener's display name. A
  // guest with no name set gets one inline prompt, then the tapped
  // action completes under the saved name.
  const runWithName = (action: "save" | "playlist" | "queue", name: string) => {
    if (action === "save") { if (isSaved) unsaveMut.mutate(name); else saveMut.mutate(name); }
    else if (action === "playlist") onOpenPlaylists();
    else queueMut.mutate(name);
  };
  const requireName = (action: "save" | "playlist" | "queue") => {
    const name = listenerName.trim();
    if (!name) { setPendingNameAction(action); return; }
    runWithName(action, name);
  };
  return (
    <li
      id={`majik-track-${track.id}`}
      className={`scroll-mt-[calc(var(--app-header-h,8.625rem)+var(--profile-tabs-h,3.75rem)+0.75rem)] py-2 ${isCurrent || highlighted ? " -mx-2 px-2 " : ""} ${highlighted ? " " : ""}`}
    >
      <div className="flex items-center gap-2">
        <img src={track.coverUrl ?? defaultCover} alt="" className="h-10 w-10 shrink-0 rounded-md object-cover" />
        <div className="min-w-0 flex-1">
          <p className="break-words text-sm font-semibold leading-tight">
            {track.title}
            {track.explicit === true && (
              <span className="ml-2 px-1 align-middle text-[11px] font-bold text-[var(--dim)]">E</span>
            )}
            {track.boostTotalCents > 0 && (
              <span className="ml-2  align-middle text-[11px] font-bold text-[var(--accent)] underline underline-offset-4 decoration-2">{tr("BOOSTED")} {money(track.boostTotalCents)}</span>
            )}
            {track.profileOnly && (
              <span className="ml-2  align-middle text-[11px] font-bold text-[var(--accent)]">{tr("PROFILE ONLY")}</span>
            )}
            {championGenre && (<> {" "}<span className="word-gaps ml-2 inline-flex items-center gap-1  align-middle text-[11px] font-bold text-[#ffb38a]"><Crown size={10} /> {tr("{a} CHAMPION", { a: tr(championGenre).toUpperCase() })}</span></>
            )}
            {track.isHottestOfWeek && (<> {" "}<span className="word-gaps ml-2 inline-flex items-center gap-1  align-middle text-[11px] font-bold text-[var(--accent)]"><Flame size={10} /> {tr("HOTTEST OF THE WEEK")}</span></>
            )}
          </p>
          <button type="button" onClick={onArtist} className="block break-words text-left text-xs text-[var(--accent)]">
            {track.artistName}
          </button>
          <p className="text-[11px] text-[var(--dim)]">
            {isOwnTrack ? <>{tr("Category:")} <span className="font-bold text-[var(--accent)]">{tr(track.genre || "Other")}</span></> : tr(track.genre)} · {track.plays.toLocaleString(currentLocale())} {pluralNoun(track.plays, "play ·", "plays ·")} {track.likes.toLocaleString(currentLocale())} {pluralNoun(track.likes, "like ·", "likes ·")} {track.commentCount} {pluralNoun(track.commentCount, "comment ·", "comments ·")} {track.reactions.total} {pluralNoun(track.reactions.total, "reaction", "reactions")}</p>
        </div>
        <button
          type="button"
          aria-label={playing ? tr("Pause {a}", { a: track.title }) : tr("Play {a}", { a: track.title })}
          onClick={onPlay}
          className="flex min-h-11 shrink-0 items-center gap-1 px-1 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2"
        >
          {playing ? <Pause size={18} /> : <Play size={18} className="ml-0.5" />} {playing ? tr("Pause") : tr("Play")}
        </button>
      </div>
      {/* Every control says what it does in plain words — no mystery
          icons (2026-12-15 detailed check). No boxes around words. */}
      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5">
        <button
          type="button"
          aria-label={isSaved ? tr("Remove {a} from your library", { a: track.title }) : tr("Save {a} to your library", { a: track.title })}
          aria-pressed={isSaved}
          onClick={() => requireName("save")}
          disabled={saveMut.isPending || unsaveMut.isPending}
          className={`inline-flex min-h-11 shrink-0 items-center gap-1 px-1 text-xs font-bold disabled:opacity-50 ${isSaved ? "text-[var(--accent)] underline underline-offset-4 decoration-2" : "text-[var(--text)]"}`}
        >
          {isSaved ? <BookmarkCheck size={16} /> : <Bookmark size={16} className="text-[var(--accent)]" />} {isSaved ? tr("Saved") : tr("Save")}
        </button>
        <button type="button" aria-label={tr("Add {a} to a playlist", { a: track.title })} onClick={() => requireName("playlist")} className="inline-flex min-h-11 shrink-0 items-center gap-1 px-1 text-xs font-bold text-[var(--text)]">
          <ListPlus size={16} className="text-[var(--accent)]" /> {tr("Playlist")}
        </button>
        <button type="button" aria-label={isQueued || queueAdded ? tr("{a} is already in your queue", { a: track.title }) : tr("Add {a} to your queue", { a: track.title })} aria-pressed={!!isQueued || queueAdded} onClick={() => { if (!isQueued && !queueAdded) requireName("queue"); }} disabled={queueMut.isPending || !!isQueued || queueAdded} className={`inline-flex min-h-11 shrink-0 items-center gap-1 px-1 text-xs font-bold disabled:opacity-70 ${isQueued || queueAdded ? "text-[var(--accent)] underline underline-offset-4 decoration-2" : "text-[var(--text)]"}`}>
          <ListOrdered size={16} className="text-[var(--accent)]" /> {isQueued || queueAdded ? tr("In queue") : tr("Queue")}
        </button>
        {!isOwnTrack && (
          <>
            <PayDoor payUrl={tipPayUrl} label={<><BadgeDollarSign size={16} /> {tr("Tip")}</>} className="inline-flex min-h-11 shrink-0 items-center gap-1 px-1 text-xs font-bold text-[var(--accent)]" />
            <button type="button" aria-label={tr("Boost {a} onto a host station", { a: track.title })} onClick={() => { setPendingNameAction(null); onBoost(); }} className="inline-flex min-h-11 shrink-0 items-center gap-1 px-1 text-xs font-bold text-[var(--accent)]">
              <Zap size={16} /> {tr("Boost")}
            </button>
            <PayDoor payUrl={spotlightPayUrl} label={<><Star size={16} /> {tr("Spotlight")}</>} className="inline-flex min-h-11 shrink-0 items-center gap-1 px-1 text-xs font-bold text-[var(--accent)]" />
            <button type="button" aria-label={tr("Report {a}", { a: track.title })} onClick={onReport} className="inline-flex min-h-11 shrink-0 items-center gap-1 px-1 text-xs font-bold text-[var(--text)]">
              <Flag size={16} className="text-[var(--accent)]" /> {tr("Report")}
            </button>
          </>
        )}
        <button
          type="button"
          aria-label={tr("Share {a}", { a: track.title })}
          onClick={() => void shareTrack()}
          className={`inline-flex min-h-11 shrink-0 items-center gap-1 px-1 text-xs font-bold ${linkCopied ? "text-[var(--accent)] underline underline-offset-4 decoration-2" : "text-[var(--text)]"}`}
        >
          {linkCopied ? <Check size={16} /> : <Share2 size={16} className="text-[var(--accent)]" />}
          {linkCopied ? tr("Link copied") : tr("Share")}
        </button>
        <button
          type="button"
          aria-expanded={expanded}
          aria-label={expanded ? tr("Hide comments for {a}", { a: track.title }) : tr("Show comments for {a}", { a: track.title })}
          onClick={onToggleComments}
          className={`inline-flex min-h-11 shrink-0 items-center gap-1 px-1 text-xs font-bold ${expanded ? "text-[var(--accent)] underline underline-offset-4 decoration-2" : "text-[var(--text)]"}`}
        >
          <MessageCircle size={16} className="text-[var(--accent)]" /> {tr("Comments ({a})", { a: track.commentCount })}
        </button>
        {isOwnTrack && onChangeCategory && (
          <button type="button" onClick={onChangeCategory} className="inline-flex min-h-11 shrink-0 items-center px-1 text-xs font-bold text-[var(--accent)] underline underline-offset-4">
            {tr("Change category")}
          </button>
        )}
        {isOwnTrack && (
          confirmDelete ? (
            <>
              <span className="text-xs font-bold text-[#ff5a6e]">{tr("Delete “{a}” permanently? This can't be undone.", { a: track.title })}</span>
              <button type="button" disabled={deleteMut.isPending} onClick={() => deleteMut.mutate()} className="inline-flex min-h-11 shrink-0 items-center px-1 text-xs font-bold text-[#ff5a6e] underline underline-offset-4 disabled:opacity-50">
                {deleteMut.isPending ? tr("Deleting…") : tr("Yes, delete permanently")}
              </button>
              <button type="button" disabled={deleteMut.isPending} onClick={() => setConfirmDelete(false)} className="inline-flex min-h-11 shrink-0 items-center px-1 text-xs font-bold text-[var(--text)]">
                {tr("Cancel")}
              </button>
            </>
          ) : (
            <button type="button" aria-label={tr("Delete {a}", { a: track.title })} onClick={() => setConfirmDelete(true)} className="inline-flex min-h-11 shrink-0 items-center gap-1 px-1 text-xs font-bold text-[#ff5a6e]">
              <Trash2 size={16} /> {tr("Delete")}
            </button>
          )
        )}
        <ReactionBar track={track} listenerName={listenerName} voterKey={voterKey} onListenerNameChange={onListenerNameChange} />
      </div>
      {pendingNameAction && (
        <DisplayNamePrompt
          onCancel={() => setPendingNameAction(null)}
          onSave={(saved) => {
            const action = pendingNameAction;
            setPendingNameAction(null);
            onListenerNameChange(saved);
            runWithName(action, saved);
          }}
        />
      )}
      {libHint && <p role="alert" className="mt-1 text-xs text-[var(--accent)]">{libHint}</p>}
      {expanded && (
        <div className="mt-1.5">
          <TrackComments track={track} comments={comments} listenerName={listenerName} onListenerNameChange={onListenerNameChange} canModerate={canModerate} signedIn={signedIn} onGoSignup={onGoSignup} />
        </div>
      )}
    </li>
  );
}

function PlaylistPanel({ track, playlists, allPlaylists, listenerName, onListenerNameChange, onClose, onGoLibrary }: { track: Track; playlists: Playlist[]; allPlaylists: Playlist[]; listenerName: string; onListenerNameChange: (n: string) => void; onClose: () => void; onGoLibrary: () => void }) {
  const queryClient = useQueryClient();
  const [newTitle, setNewTitle] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [error, setError] = useState("");
  const [addedId, setAddedId] = useState<number | null>(null);
  const myName = listenerName.trim();
  const addMut = useMutation({
    mutationFn: (playlistId: number) => api.addTrackToPlaylist({ playlistId, trackId: track.id, ownerName: myName }),
    onSuccess: (_d, playlistId) => { setAddedId(playlistId); setError(""); void queryClient.invalidateQueries({ queryKey: ["platform"] }); },
    onError: (e) => setError(e instanceof Error ? tr(e.message) : tr("Couldn't add that track.")),
  });
  const createMut = useMutation({
    mutationFn: async () => {
      const created = await api.createPlaylist({ ownerName: myName, title: newTitle.trim(), description: newDesc.trim() });
      await api.addTrackToPlaylist({ playlistId: created.id, trackId: track.id, ownerName: myName });
      return created;
    },
    onSuccess: (created) => { setAddedId(created.id); setNewTitle(""); setNewDesc(""); setError(""); void queryClient.invalidateQueries({ queryKey: ["platform"] }); },
    onError: (e) => setError(e instanceof Error ? tr(e.message) : tr("Couldn't create that playlist.")),
  });
  const inPlaylist = (pl: Playlist) => pl.items.some((i) => i.trackId === track.id);
  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-[#08050e]/95 sm:items-center" role="dialog" aria-modal="true" aria-label={tr("Add {a} to a playlist", { a: track.title })}>
      <div className="max-h-[88vh] w-full max-w-md overflow-y-auto rounded-t-2xl bg-[var(--surface)] p-5 pb-safe sm:rounded-2xl">
        <div className="flex items-start justify-between">
          <div>
            <h3 className="font-display text-lg">{tr("ADD TO PLAYLIST")}</h3>
            <p className="text-sm text-[var(--dim)]">{tr("“{a}” by {b}", { a: track.title, b: track.artistName })}</p>
          </div>
          <button type="button" aria-label={tr("Close playlist panel")} onClick={onClose} className="p-2 text-[var(--dim)]"><X size={20} /> {tr("Close")}</button>
        </div>
        {!myName ? (
          <div className="mt-4">
            <p className="text-sm text-[#cfcfd4]">{tr("Playlists are yours — they save under your name. Set your name first, then pick a playlist.")}</p>
            <label htmlFor="playlist-panel-name" className="mt-3 block text-sm font-medium">{tr("Your name")}</label>
            <input id="playlist-panel-name" {...FIELDS.createPlaylist.ownerName} value={listenerName} onChange={(e) => onListenerNameChange(e.target.value)} placeholder={tr("Your name")} className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]" />
          </div>
        ) : (
          <>
            <p className="mt-2 text-xs text-[var(--dim)]">{tr("Saving as")} <span className="font-bold text-[var(--text)]">{myName}</span> · {playlists.length} {tr(playlists.length === 1 ? "playlist" : "playlists")} · {allPlaylists.length} {tr("on the platform")}</p>
            {playlists.length === 0 ? (
              <p className="mt-4 px-3 py-4 text-center text-sm text-[var(--dim)]">{tr("No playlists yet — create your first one below and this track goes right in.")}</p>
            ) : (
              <ul className="mt-3 space-y-2">
                {playlists.map((pl) => {
                  const already = inPlaylist(pl);
                  const justAdded = addedId === pl.id;
                  return (
                    <li key={pl.id} className="flex items-center gap-3 px-3 py-2.5">
                      <ListMusic size={18} className="shrink-0 text-[var(--accent)]" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-bold">{pl.title}</p>
                        <p className="truncate text-xs text-[var(--dim)]">{pl.trackCount} {tr(pl.trackCount === 1 ? "track" : "tracks")}{pl.description ? ` · ${pl.description}` : ""}</p>
                      </div>
                      {already || justAdded ? (
                        <span className="inline-flex shrink-0 items-center gap-1 .5 text-xs font-bold text-[var(--accent)] underline underline-offset-4 decoration-2"><Check size={13} /> {tr("In it")}</span>
                      ) : (
                        <button type="button" aria-label={tr("Add {a} to playlist {b}", { a: track.title, b: pl.title })} onClick={() => addMut.mutate(pl.id)} disabled={addMut.isPending} className="shrink-0 px-3 py-1.5 text-xs font-bold text-[var(--accent)] disabled:opacity-50">{tr("Add")}</button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
            <form onSubmit={(e) => { e.preventDefault(); if (!newTitle.trim()) { setError(tr("Give the new playlist a name first.")); return; } setError(""); createMut.mutate(); }} className="mt-4 p-3">
              <p className="text-sm font-bold">{tr("Create a new playlist with this track")}</p>
              <label htmlFor="new-playlist-title" className="sr-only">{tr("New playlist name")}</label>
              <input id="new-playlist-title" {...FIELDS.createPlaylist.title} value={newTitle} onChange={(e) => setNewTitle(e.target.value)} placeholder={tr("e.g. Late Night Drive, Gym, My Favorites")} className="mt-2 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]" />
              <label htmlFor="new-playlist-desc" className="sr-only">{tr("New playlist description")}</label>
              <input id="new-playlist-desc" {...FIELDS.createPlaylist.description} value={newDesc} onChange={(e) => setNewDesc(e.target.value)} placeholder={tr("What is this playlist for? (optional)")} className="mt-2 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]" />
              <button type="submit" disabled={createMut.isPending} className="mt-3 w-full px-4 py-2 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2 disabled:opacity-50">{createMut.isPending ? tr("Creating…") : tr("Create playlist + add track")}</button>
            </form>
            {error && <p role="alert" className="mt-3 text-sm text-[var(--accent)]">{error}</p>}
            <div className="mt-4 flex gap-2">
              <button type="button" onClick={onGoLibrary} className="flex-1 px-4 py-2 text-sm font-semibold">{tr("Open my Library")}</button>
              <button type="button" onClick={onClose} className="flex-1 px-4 py-2 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2">{tr("Done")}</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function LibraryTab({ playlists, librarySaves, queueItems, tracks, listenerProfiles, listenerName, voterKey, onListenerNameChange, onPlay, currentId, playing, onOpenPlaylists, onGoListen }: { playlists: Playlist[]; librarySaves: LibrarySave[]; queueItems: QueueItem[]; tracks: Track[]; listenerProfiles: ListenerProfile[]; listenerName: string; voterKey: string; onListenerNameChange: (n: string) => void; onPlay: (t: Track) => void; currentId: number | null; playing: boolean; onOpenPlaylists: (t: Track) => void; onGoListen: () => void }) {
  const queryClient = useQueryClient();
  const invalidate = () => void queryClient.invalidateQueries({ queryKey: ["platform"] });
  const myKey = listenerName.trim().toLowerCase();
  const hasName = myKey.length > 0;
  const myProfile = hasName ? listenerProfiles.find((p) => p.name === myKey) ?? null : null;
  const myRank = hasName && myProfile ? listenerProfiles.findIndex((p) => p.name === myKey) + 1 : 0;
  const profileByName = new Map(listenerProfiles.map((p) => [p.name, p]));
  const myPlaylists = playlists.filter((p) => p.ownerName.trim().toLowerCase() === myKey);
  const mySaves = librarySaves.filter((s) => s.listenerName.trim().toLowerCase() === myKey);
  const myQueue = queueItems.filter((q) => q.listenerName.trim().toLowerCase() === myKey).sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id);
  const otherPlaylists = playlists.filter((p) => p.ownerName.trim().toLowerCase() !== myKey);
  const [plTitle, setPlTitle] = useState("");
  const [plDesc, setPlDesc] = useState("");
  const [plError, setPlError] = useState("");
  const [expandedPlaylistId, setExpandedPlaylistId] = useState<number | null>(null);
  const [editingPlaylistId, setEditingPlaylistId] = useState<number | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editDesc, setEditDesc] = useState("");
  const [confirmDeletePlaylistId, setConfirmDeletePlaylistId] = useState<number | null>(null);
  const [libError, setLibError] = useState("");

  const createPl = useMutation({ mutationFn: () => api.createPlaylist({ ownerName: listenerName.trim(), title: plTitle.trim(), description: plDesc.trim() }), onSuccess: () => { setPlTitle(""); setPlDesc(""); setPlError(""); invalidate(); }, onError: (e) => setPlError(e instanceof Error ? tr(e.message) : tr("Couldn't create that playlist.")) });
  const updatePl = useMutation({ mutationFn: (id: number) => api.updatePlaylist({ id, title: editTitle.trim(), description: editDesc.trim(), ownerName: listenerName.trim() }), onSuccess: () => { setEditingPlaylistId(null); invalidate(); }, onError: (e) => setLibError(e instanceof Error ? tr(e.message) : tr("Couldn't save that playlist.")) });
  const deletePl = useMutation({ mutationFn: (id: number) => api.deletePlaylist({ id, ownerName: listenerName.trim() }), onSuccess: () => { setConfirmDeletePlaylistId(null); invalidate(); }, onError: (e) => setLibError(e instanceof Error ? tr(e.message) : tr("Couldn't delete that playlist.")) });
  const removeFromPl = useMutation({ mutationFn: (id: number) => api.removeTrackFromPlaylist({ id, ownerName: listenerName.trim() }), onSuccess: invalidate, onError: (e) => setLibError(e instanceof Error ? tr(e.message) : tr("Couldn't remove that track.")) });
  const unsave = useMutation({ mutationFn: (trackId: number) => api.removeFromLibrary({ listenerName: listenerName.trim(), trackId, voterKey }), onSuccess: invalidate, onError: (e) => setLibError(e instanceof Error ? tr(e.message) : tr("Couldn't unsave that track.")) });
  const queuedIds = new Set(myQueue.map((q) => q.trackId));
  const addQueue = useMutation({ mutationFn: (trackId: number) => api.addToQueue({ listenerName: listenerName.trim(), trackId, voterKey }), onSuccess: invalidate, onError: (e) => setLibError(e instanceof Error ? tr(e.message) : tr("Couldn't add that to your queue.")) });
  const queueOnce = (trackId: number) => { if (!queuedIds.has(trackId) && !addQueue.isPending) addQueue.mutate(trackId); };
  const removeQueue = useMutation({ mutationFn: (id: number) => api.removeFromQueue({ id, listenerName: listenerName.trim(), voterKey }), onSuccess: invalidate, onError: (e) => setLibError(e instanceof Error ? tr(e.message) : tr("Couldn't remove that from your queue.")) });
  const clearQueueMut = useMutation({ mutationFn: () => api.clearQueue({ listenerName: listenerName.trim(), voterKey }), onSuccess: () => { invalidate(); }, onError: (e) => setLibError(e instanceof Error ? tr(e.message) : tr("Couldn't clear your queue.")) });
  const moveQueue = useMutation({ mutationFn: (args: { id: number; direction: "up" | "down" }) => api.moveQueueItem({ id: args.id, direction: args.direction, listenerName: listenerName.trim(), voterKey }), onSuccess: invalidate, onError: (e) => setLibError(e instanceof Error ? tr(e.message) : tr("Couldn't move that track.")) });
  const queuePlaylistMut = useMutation({ mutationFn: (playlistId: number) => api.queuePlaylist({ listenerName: listenerName.trim(), playlistId, voterKey }), onSuccess: (_d, playlistId) => { invalidate(); const pl = playlists.find((p) => p.id === playlistId); const firstId = pl?.items[0]?.trackId; const firstTrack = firstId != null ? tracks.find((t) => t.id === firstId) : undefined; if (firstTrack) onPlay(firstTrack); }, onError: (e) => setLibError(e instanceof Error ? tr(e.message) : tr("Couldn't play that playlist.")) });

  const playQueueItem = (q: QueueItem) => { const t = tracks.find((x) => x.id === q.trackId); if (t) { removeQueue.mutate(q.id); onPlay(t); } };
  const playSaved = (s: LibrarySave) => { const t = tracks.find((x) => x.id === s.trackId); if (t) onPlay(t); };

  return (
    <section aria-label={tr("Your library, playlists and queue")} className="pt-4">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="font-display text-xl">{tr("YOUR LIBRARY")}</h2>
        <span className=" text-xs font-bold text-[var(--accent)] underline underline-offset-4 decoration-2">{tr("PLAYLISTS · SAVED · QUEUE — LISTENER ONLY")}</span>
      </div>
      <p className="mt-2 max-w-2xl text-sm text-[#cfcfd4]">{tr("This is the part that's just for listeners. Save the tracks you love, build your own playlists in your own order, and line up what's next in your queue. No waiting for a host to play it — you pick it, you play it, you replay it. Loudman doesn't give listeners any of this.")}</p>

      <div className="mt-4 flex flex-col gap-2 px-3 py-3 sm:flex-row sm:items-center">
        <label htmlFor="library-listener-name" className="inline-flex shrink-0 items-center gap-1.5 text-sm font-semibold"><Library size={15} className="text-[var(--accent)]" /> {tr("Your name — this library is yours")}</label>
        <input id="library-listener-name" {...FIELDS.createPlaylist.ownerName} value={listenerName} onChange={(e) => onListenerNameChange(e.target.value)} placeholder={tr("Your name")} className="min-w-0 flex-1 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]" />
        {hasName && <span className="text-xs text-[var(--dim)]">{mySaves.length} {tr("saved ·")} {myPlaylists.length} {pluralNoun(myPlaylists.length, "playlist ·", "playlists ·")} {myQueue.length} {tr("queued")}</span>}
      </div>

      {!hasName ? (
        <div className="mt-6 px-4 py-10 text-center">
          <Library size={32} className="mx-auto text-[var(--dim)]" />
          <p className="mt-3 font-semibold">{tr("Set your name to start your library")}</p>
          <p className="mx-auto mt-1 max-w-sm text-sm text-[var(--dim)]">{tr("Your saved tracks, playlists and queue are kept under your name — same name you use for comments and follows. Type it above, then hit Save on any track on an artist's profile.")}</p>
          <button type="button" onClick={onGoListen} className="mt-4 px-4 py-2 font-semibold text-[var(--accent)] underline underline-offset-4 decoration-2">{tr("Go to Home")}</button>
        </div>
      ) : (
        <>
          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            <div className="p-4"><p className="text-sm text-[var(--dim)]">{tr("Saved in your library")}</p><p className="font-display mt-1 text-3xl">{mySaves.length}</p><p className="mt-1 text-xs text-[var(--dim)]">{tr("Tracks you hit Save on")}</p></div>
            <div className="p-4"><p className="text-sm text-[var(--dim)]">{tr("Your playlists")}</p><p className="font-display mt-1 text-3xl">{myPlaylists.length}</p><p className="mt-1 text-xs text-[var(--dim)]">{playlists.length} {pluralNoun(playlists.length, "playlist on the platform total", "playlists on the platform total")}</p></div>
            <div className="p-4"><p className="text-sm text-[#e8d9cf]">{tr("Up Next — your queue")}</p><p className="font-display mt-1 text-3xl text-white">{myQueue.length}</p><p className="mt-1 text-xs text-[#e8d9cf]">{tr("Plays next when you hit Next or a track ends")}</p></div>
          </div>

          {/* Your badges — the listener trophy shelf */}
          <div className="mt-4 p-4">
            <div className="flex flex-wrap items-center gap-2">
              <Medal size={19} className="text-[var(--accent)]" />
              <h3 className="font-display text-base">{tr("YOUR BADGES —")} {listenerName.trim().toUpperCase()}</h3>
              {myProfile && myRank > 0 && <span className=" text-[11px] font-bold text-[var(--accent)] underline underline-offset-4 decoration-2">#{myRank} {tr("LISTENER ·")} {myProfile.score} {tr("PTS")}</span>}
              {myProfile && <span className=" text-[11px] font-bold text-[var(--dim)]">{myProfile.badges.length} {tr("EARNED")}</span>}
            </div>
            <p className="mt-1 text-sm text-[var(--dim)]">{tr("This is your listener profile. Every badge here was earned from real activity under your name — tipping, boosting, buying, commenting, reacting, following, saving, playlists, requests and battle votes. Battle champions get the crown, hosts get the trophies — listeners get the badges, and the top listener takes the Top Listener trophy.")}</p>
            {myProfile ? (
              <ListenerBadgeShelf badges={myProfile.badges} />
            ) : (
              <p className="mt-2 text-sm text-[var(--dim)]">{tr("No activity under this name yet — tip an artist, comment on a track, react, follow someone, save a track or vote in a battle and your first badge lands here.")}</p>
            )}
            {myProfile && myProfile.badges.length > 0 && (
              <p className="mt-2 text-xs text-[var(--dim)]">{myProfile.totalActions} {pluralNoun(myProfile.totalActions, "action so far ·", "actions so far ·")} {money(myProfile.totalSpendCents)} {tr("total support —")} {myProfile.tipsCount} {pluralNoun(myProfile.tipsCount, "tip ·", "tips ·")} {myProfile.boostsCount} {pluralNoun(myProfile.boostsCount, "boost ·", "boosts ·")} {myProfile.commentsCount} {pluralNoun(myProfile.commentsCount, "comment ·", "comments ·")} {myProfile.reactionsCount} {pluralNoun(myProfile.reactionsCount, "reaction ·", "reactions ·")} {myProfile.followsCount} {pluralNoun(myProfile.followsCount, "follow ·", "follows ·")} {myProfile.savesCount} {tr("saved ·")} {myProfile.playlistsCount} {pluralNoun(myProfile.playlistsCount, "playlist ·", "playlists ·")} {myProfile.requestsCount} {pluralNoun(myProfile.requestsCount, "request ·", "requests ·")} {myProfile.battleVotesCount} {pluralNoun(myProfile.battleVotesCount, "battle vote", "battle votes")}</p>
            )}
          </div>
          {libError && <p role="alert" className="mt-3 text-sm text-[var(--accent)]">{libError}</p>}

          {/* Up Next Queue */}
          <div className="mt-6 p-4">
            <div className="flex flex-wrap items-center gap-2">
              <ListOrdered size={18} className="text-[var(--accent)]" />
              <h3 className="font-display text-base">{tr("UP NEXT — YOUR QUEUE")}</h3>
              <span className="text-xs text-[var(--dim)]">{tr("In order · Next button and track-end play from here first")}</span>
              {myQueue.length > 0 && <button type="button" onClick={() => clearQueueMut.mutate()} disabled={clearQueueMut.isPending} className="ml-auto min-h-11 px-3 py-1.5 text-xs font-semibold disabled:opacity-50">{tr("Clear queue")}</button>}
            </div>
            {myQueue.length === 0 ? <p className="mt-3 text-sm text-[var(--dim)]">{tr("Your queue is empty. Hit")} <span className="font-semibold text-[var(--text)]">{tr("Queue")}</span> {tr("on any track on an artist's profile, or Play All on a playlist, and it lines up here.")}</p> : (
              <ul className="mt-3 space-y-2">
                {myQueue.map((q, idx) => (
                  <li key={q.id} className="flex items-center gap-3 px-3 py-2">
                    <span className="font-display w-6 shrink-0 text-center text-[var(--accent)]">{idx + 1}</span>
                    <img src={q.coverUrl ?? defaultCover} alt="" className="h-10 w-10 shrink-0 rounded object-cover" />
                    <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold">{q.trackTitle ?? tr("Track removed")}</p><p className="truncate text-xs text-[var(--dim)]">{q.trackArtistName ?? ""}</p></div>
                    <button type="button" aria-label={tr("Move {a} up in queue", { a: q.trackTitle ?? "track" })} onClick={() => moveQueue.mutate({ id: q.id, direction: "up" })} disabled={idx === 0 || moveQueue.isPending} className="p-1.5 text-[var(--dim)] disabled:opacity-30"><ArrowUp size={15} /></button>
                    <button type="button" aria-label={tr("Move {a} down in queue", { a: q.trackTitle ?? "track" })} onClick={() => moveQueue.mutate({ id: q.id, direction: "down" })} disabled={idx === myQueue.length - 1 || moveQueue.isPending} className="p-1.5 text-[var(--dim)] disabled:opacity-30"><ArrowDown size={15} /></button>
                    <button type="button" aria-label={tr("Play {a} now from queue", { a: q.trackTitle ?? "track" })} onClick={() => playQueueItem(q)} className="flex h-11 w-11 shrink-0 items-center justify-center text-[var(--accent)] underline underline-offset-4 decoration-2">{playing && currentId === q.trackId ? <Pause size={15} /> : <Play size={15} className="ml-0.5" />}</button>
                    <button type="button" aria-label={tr("Remove {a} from queue", { a: q.trackTitle ?? "track" })} onClick={() => removeQueue.mutate(q.id)} className="p-1.5 text-[var(--dim)]"><Trash2 size={15} /></button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Saved / Library */}
          <h3 className="font-display mt-8 text-base">{tr("SAVED TRACKS — YOUR LIBRARY")}</h3>
          <p className="mt-1 text-sm text-[var(--dim)]">{tr("Every track you saved. Play it anytime, add it to a playlist, or line it up next.")}</p>
          {mySaves.length === 0 ? (
            <div className="mt-3 px-4 py-8 text-center"><Bookmark size={28} className="mx-auto text-[var(--dim)]" /><p className="mt-2 font-semibold">{tr("Nothing saved yet")}</p><p className="mx-auto mt-1 max-w-xs text-sm text-[var(--dim)]">{tr("Hit Save on any track on an artist's profile and it lands here, ready whenever you are.")}</p><button type="button" onClick={onGoListen} className="mt-3 px-4 py-2 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2">{tr("Browse artists")}</button></div>
          ) : (
            <ul className="mt-3 space-y-2">
              {mySaves.map((s) => { const t = tracks.find((x) => x.id === s.trackId); return (
                <li key={s.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2.5">
                  <img src={s.coverUrl ?? defaultCover} alt="" className="h-11 w-11 shrink-0 rounded object-cover" />
                  <div className="min-w-0 flex-1"><p className="truncate text-sm font-bold">{s.trackTitle ?? tr("Track removed")}</p><p className="truncate text-xs text-[var(--dim)]">{s.trackArtistName ?? ""} {tr("· saved")} {new Date(s.createdAt).toLocaleDateString(currentLocale(), { month: "short", day: "numeric" })}</p></div>
                  {t && <button type="button" aria-label={tr("Add {a} to a playlist from library", { a: s.trackTitle })} onClick={() => onOpenPlaylists(t)} className="inline-flex min-h-11 shrink-0 items-center px-1 text-xs font-bold"><ListPlus size={15} className="mr-1 text-[var(--accent)]" /> {tr("Playlist")}</button>}
                  {t && <button type="button" aria-label={queuedIds.has(s.trackId) ? tr("{a} is already in your queue", { a: s.trackTitle }) : tr("Add {a} to queue from library", { a: s.trackTitle })} aria-pressed={queuedIds.has(s.trackId)} onClick={() => queueOnce(s.trackId)} disabled={addQueue.isPending || queuedIds.has(s.trackId)} className={`inline-flex min-h-11 shrink-0 items-center px-1 text-xs font-bold disabled:opacity-70 ${queuedIds.has(s.trackId) ? "text-[var(--accent)] underline underline-offset-4 decoration-2" : ""}`}><ListOrdered size={15} className="mr-1 text-[var(--accent)]" /> {queuedIds.has(s.trackId) ? tr("In queue") : tr("Queue")}</button>}
                  <button type="button" aria-label={tr("Remove {a} from your library", { a: s.trackTitle })} onClick={() => unsave.mutate(s.trackId)} className="inline-flex min-h-11 shrink-0 items-center gap-1 px-1 text-xs font-bold"><BookmarkCheck size={15} className="text-[var(--accent)]" /> {tr("Saved")}</button>
                  <button type="button" aria-label={tr("Play saved track {a}", { a: s.trackTitle })} onClick={() => playSaved(s)} disabled={!t} className="inline-flex min-h-11 shrink-0 items-center gap-1 px-1 text-xs font-bold text-[var(--accent)] underline underline-offset-4 decoration-2 disabled:opacity-40">{playing && currentId === s.trackId ? <Pause size={15} /> : <Play size={15} className="ml-0.5" />} {playing && currentId === s.trackId ? tr("Pause") : tr("Play")}</button>
                </li> ); })}
            </ul>
          )}

          {/* Create playlist */}
          <form onSubmit={(e) => { e.preventDefault(); if (!plTitle.trim()) { setPlError(tr("Give your playlist a name first.")); return; } setPlError(""); createPl.mutate(); }} className="mt-8 p-4">
            <h3 className="font-display text-base">{tr("CREATE A PLAYLIST")}</h3>
            <p className="mt-1 text-sm text-[var(--dim)]">{tr("Your collection, your order. Name it for a mood, a drive, a workout — whatever it's for.")}</p>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <div><label htmlFor="library-new-playlist-title" className="text-sm font-medium">{tr("Playlist name")}</label><input id="library-new-playlist-title" {...FIELDS.createPlaylist.title} value={plTitle} onChange={(e) => setPlTitle(e.target.value)} placeholder={tr("e.g. My Favorites, Late Night, Gym")} className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]" /></div>
              <div><label htmlFor="library-new-playlist-desc" className="text-sm font-medium">{tr("Description (optional)")}</label><input id="library-new-playlist-desc" {...FIELDS.createPlaylist.description} value={plDesc} onChange={(e) => setPlDesc(e.target.value)} placeholder={tr("What is this one for?")} className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]" /></div>
            </div>
            {plError && <p role="alert" className="mt-2 text-sm text-[var(--accent)]">{plError}</p>}
            <button type="submit" disabled={createPl.isPending} className="mt-3 inline-flex items-center gap-1.5 px-4 py-2 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2 disabled:opacity-50"><Plus size={15} /> {createPl.isPending ? tr("Creating…") : tr("Create playlist")}</button>
          </form>

          {/* My playlists */}
          <h3 className="font-display mt-8 text-base">{tr("YOUR PLAYLISTS")}</h3>
          {myPlaylists.length === 0 ? <p className="mt-2 text-sm text-[var(--dim)]">{tr("No playlists yet — create one above, or hit Playlist on any track and create it right there with the track inside.")}</p> : (
            <div className="mt-3 space-y-3">
              {myPlaylists.map((pl) => {
                const expanded = expandedPlaylistId === pl.id;
                const editing = editingPlaylistId === pl.id;
                return (
                  <article key={pl.id} className="p-4">
                    <div className="flex flex-wrap items-start gap-3">
                      <span className="flex h-11 w-11 shrink-0 items-center justify-center "><ListMusic size={20} className="text-[var(--accent)]" /></span>
                      <div className="min-w-0 flex-1">
                        <h4 className="truncate font-bold">{pl.title}</h4>
                        <p className="text-xs text-[var(--dim)]">{pl.trackCount} {tr(pl.trackCount === 1 ? "track" : "tracks")} {tr("· by")} {pl.ownerName} · {new Date(pl.createdAt).toLocaleDateString(currentLocale(), { month: "short", day: "numeric", year: "numeric" })}</p>
                        {pl.description && <p className="mt-0.5 text-sm text-[#cfcfd4]">{pl.description}</p>}
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        <button type="button" aria-label={tr("Play all of playlist {a}", { a: pl.title })} onClick={() => queuePlaylistMut.mutate(pl.id)} disabled={pl.trackCount === 0 || queuePlaylistMut.isPending} className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-bold text-[var(--accent)] underline underline-offset-4 decoration-2 disabled:opacity-40"><Play size={13} /> {tr("Play All")}</button>
                        <button type="button" aria-expanded={expanded} aria-label={expanded ? tr("Hide tracks in {a}", { a: pl.title }) : tr("Show tracks in {a}", { a: pl.title })} onClick={() => setExpandedPlaylistId(expanded ? null : pl.id)} className="px-3 py-1.5 text-xs font-semibold">{expanded ? tr("Hide") : tr("Show")} {tr("tracks")}</button>
                        <button type="button" aria-label={tr("Edit playlist {a}", { a: pl.title })} onClick={() => { if (editing) { setEditingPlaylistId(null); } else { setEditingPlaylistId(pl.id); setEditTitle(pl.title); setEditDesc(pl.description); } }} className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold"><Pencil size={12} /> {tr("Edit")}</button>
                        {confirmDeletePlaylistId === pl.id ? <button type="button" onClick={() => deletePl.mutate(pl.id)} disabled={deletePl.isPending} className="px-3 py-1.5 text-xs font-bold text-[var(--accent)] underline underline-offset-4 decoration-2 disabled:opacity-50">{tr("Delete?")}</button> : <button type="button" aria-label={tr("Delete playlist {a}", { a: pl.title })} onClick={() => setConfirmDeletePlaylistId(pl.id)} className="p-1.5 text-[var(--dim)]"><Trash2 size={15} /></button>}
                      </div>
                    </div>
                    {editing && (
                      <form onSubmit={(e) => { e.preventDefault(); if (!editTitle.trim()) { setLibError(tr("The playlist name can't be empty.")); return; } updatePl.mutate(pl.id); }} className="mt-3 flex flex-col gap-2 p-3 sm:flex-row">
                        <label htmlFor={`edit-playlist-title-${pl.id}`} className="sr-only">{tr("Playlist name for")} {pl.title}</label>
                        <input id={`edit-playlist-title-${pl.id}`} {...FIELDS.updatePlaylist.title} value={editTitle} onChange={(e) => setEditTitle(e.target.value)} className="flex-1 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm outline-none focus:border-[var(--accent)]" />
                        <label htmlFor={`edit-playlist-desc-${pl.id}`} className="sr-only">{tr("Playlist description for")} {pl.title}</label>
                        <input id={`edit-playlist-desc-${pl.id}`} {...FIELDS.updatePlaylist.description} value={editDesc} onChange={(e) => setEditDesc(e.target.value)} placeholder={tr("Description")} className="flex-1 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm outline-none focus:border-[var(--accent)]" />
                        <button type="submit" disabled={updatePl.isPending} className="px-4 py-2 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2 disabled:opacity-50">{tr("Save")}</button>
                      </form>
                    )}
                    {expanded && (
                      pl.items.length === 0 ? <p className="mt-3 text-sm text-[var(--dim)]">{tr("This playlist is empty — hit Playlist on any track on an artist's profile to add to it.")}</p> : (
                        <ul className="mt-3 divide-y divide-[var(--border)] border-t ">
                          {pl.items.map((item, idx) => { const t = tracks.find((x) => x.id === item.trackId); return (
                            <li key={item.id} className="flex items-center gap-3 py-2">
                              <span className="w-5 shrink-0 text-center text-xs font-bold text-[var(--dim)]">{idx + 1}</span>
                              <img src={item.coverUrl ?? defaultCover} alt="" className="h-9 w-9 shrink-0 rounded object-cover" />
                              <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold">{item.trackTitle ?? tr("Track removed")}</p><p className="truncate text-xs text-[var(--dim)]">{item.trackArtistName ?? ""} · {tr(item.genre)}</p></div>
                              {t && <button type="button" aria-label={tr("Queue {a} from playlist {b}", { a: item.trackTitle, b: pl.title })} onClick={() => queueOnce(item.trackId)} className="p-1.5 text-[var(--dim)]"><ListOrdered size={15} /></button>}
                              <button type="button" aria-label={tr("Remove {a} from playlist {b}", { a: item.trackTitle, b: pl.title })} onClick={() => removeFromPl.mutate(item.id)} className="p-1.5 text-[var(--dim)]"><Trash2 size={14} /></button>
                              <button type="button" aria-label={tr("Play {a} from playlist {b}", { a: item.trackTitle, b: pl.title })} onClick={() => { if (t) onPlay(t); }} disabled={!t} className="flex h-9 w-9 shrink-0 items-center justify-center disabled:opacity-40">{playing && currentId === item.trackId ? <Pause size={14} /> : <Play size={14} className="ml-0.5" />}</button>
                            </li> ); })}
                        </ul>
                      )
                    )}
                  </article>
                );
              })}
            </div>
          )}

          {otherPlaylists.length > 0 && (
            <>
              <h3 className="font-display mt-8 text-base">{tr("PLAYLISTS FROM OTHER LISTENERS")}</h3>
              <p className="mt-1 text-sm text-[var(--dim)]">{tr("See what other people are putting together. Play All loads their order into your queue.")}</p>
              <div className="mt-3 space-y-2">
                {otherPlaylists.slice(0, 10).map((pl) => { const ownerProfile = profileByName.get(pl.ownerName.trim().toLowerCase()); return (
                  <div key={pl.id} className="flex items-center gap-3 px-3 py-2.5">
                    <ListMusic size={17} className="shrink-0 text-[var(--accent)]" />
                    <div className="min-w-0 flex-1"><p className="truncate text-sm font-bold">{pl.title}</p><p className="truncate text-xs text-[var(--dim)]">{tr("by")} {pl.ownerName} · {pl.trackCount} {pluralNoun(pl.trackCount, "track", "tracks")}{pl.description ? ` · ${pl.description}` : ""}</p>{ownerProfile && ownerProfile.badges.length > 0 && <div className="mt-1"><BadgeRow badges={ownerProfile.badges} limit={3} /></div>}</div>
                    <button type="button" aria-label={tr("Play playlist {a} by {b}", { a: pl.title, b: pl.ownerName })} onClick={() => queuePlaylistMut.mutate(pl.id)} disabled={pl.trackCount === 0 || queuePlaylistMut.isPending} className="inline-flex shrink-0 items-center gap-1 px-3 py-1.5 text-xs font-bold text-[var(--accent)] underline underline-offset-4 decoration-2 disabled:opacity-40"><Play size={12} /> {tr("Play All")}</button>
                  </div> ); })}
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
}


function BadgeIcon({ icon, size = 12 }: { icon: string; size?: number }) {
  switch (icon) {
    case "crown": return <Crown size={size} />;
    case "trophy": return <Trophy size={size} />;
    case "medal": return <Medal size={size} />;
    case "flame": return <Flame size={size} />;
    case "star": return <Star size={size} />;
    case "zap": return <Zap size={size} />;
    case "heart": return <Heart size={size} />;
    case "users": return <Users size={size} />;
    case "play": return <Play size={size} />;
    case "dollar": return <BadgeDollarSign size={size} />;
    case "bag": return <ShoppingBag size={size} />;
    case "radio": return <Radio size={size} />;
    case "mic": return <Mic2 size={size} />;
    case "message": return <MessageCircle size={size} />;
    case "list": return <ListMusic size={size} />;
    case "bookmark": return <Bookmark size={size} />;
    case "swords": return <Swords size={size} />;
    case "trending": return <TrendingUp size={size} />;
    case "sparkles": return <Sparkles size={size} />;
    default: return <Award size={size} />;
  }
}

function BadgePill({ badge }: { badge: Badge }) {
  if (badge.kind === "crown") {
    return (
      <span title={tr(badge.detail)} className="word-gaps inline-flex items-center gap-1 whitespace-nowrap px-2 py-0.5 text-[11px] font-bold text-[var(--accent)]">
        <BadgeIcon icon={badge.icon} size={11} /> {tr(badge.label).toUpperCase()}
      </span>
    );
  }
  if (badge.kind === "trophy") {
    return (
      <span title={tr(badge.detail)} className="inline-flex items-center gap-1 whitespace-nowrap px-2 py-0.5 text-[11px] font-bold text-[#ffb38a]">
        <BadgeIcon icon={badge.icon} size={11} /> {tr(badge.label)}
      </span>
    );
  }
  return (
    <span title={tr(badge.detail)} className="inline-flex items-center gap-1 whitespace-nowrap px-2 py-0.5 text-[11px] font-semibold text-[var(--text)]">
      <span className="text-[var(--accent)]"><BadgeIcon icon={badge.icon} size={11} /></span> {tr(badge.label)}
    </span>
  );
}

function BadgeRow({ badges, limit = 4 }: { badges: Badge[]; limit?: number }) {
  if (badges.length === 0) return null;
  const shown = badges.slice(0, limit);
  const extra = badges.length - shown.length;
  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
      {shown.map((b) => <BadgePill key={b.key} badge={b} />)}
      {extra > 0 && <span className="whitespace-nowrap  text-[11px] font-semibold text-[var(--dim)]">+{extra} {tr("more")}</span>}
    </span>
  );
}

// The full shelf on a profile: every crown, trophy and badge with what it
// was earned for. Crowns get their own banner — holding a battle crown is
// the biggest flex on the platform.
function TrophyCase({ artist }: { artist: Artist }) {
  if (artist.badges.length === 0 && artist.crowns.length === 0) {
    return (
      <div className="mt-3 px-3 py-2.5">
        <p className="flex items-center gap-1.5 text-xs font-bold text-[var(--dim)]"><Trophy size={13} /> {tr("TROPHY CASE — EMPTY FOR NOW")}</p>
        <p className="mt-1 text-xs text-[var(--dim)]">{tr("Badges and trophies land here from real activity — plays, followers, tips, shop sales")}{artist.isHost ? tr(", boosts and tune-ins on the station") : ""}{tr(", and winning a Battle of the Songs puts a crown right on this profile.")}</p>
      </div>
    );
  }
  return (
    <div className="mt-3">
      {artist.crowns.map((c) => (
        <div key={c.genre} className="mb-2 flex items-center gap-3 px-3 py-2.5">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center text-[var(--accent)] underline underline-offset-4 decoration-2"><Crown size={20} /></span>
          <div className="min-w-0 flex-1">
            <p className="font-display text-sm text-white">{tr("{a} BATTLE CHAMPION", { a: tr(c.genre).toUpperCase() })}</p>
            <p className="break-words text-xs text-[#e8d9cf]">“{c.trackTitle}{tr("” holds the crown")}{c.streak >= 2 ? tr(" — {a} straight wins", { a: c.streak }) : ""} {tr("· crown sits on this profile while they defend it")}</p>
          </div>
          <Trophy size={18} className="shrink-0 text-[var(--accent)]" />
        </div>
      ))}
      <div className="px-3 py-2.5">
        <p className="flex flex-wrap items-center gap-2 text-xs font-bold text-[var(--dim)]">
          <Trophy size={13} className="text-[var(--accent)]" /> {tr("TROPHY CASE — {a} EARNED", { a: artist.badges.length + artist.crowns.length })} {artist.battleWins > 0 && <span className="font-semibold normal-case text-[var(--dim)]">· {artist.battleWins} {tr(artist.battleWins === 1 ? "battle win" : "battle wins")}</span>}
        </p>
        <ul className="mt-2 grid gap-1.5 sm:grid-cols-2">
          {/* Crowns are listed rows too, so rows in the case = the count. */}
          {artist.crowns.map((c) => (
            <li key={`crown-${c.genre}`} className="flex items-start gap-2 px-2 py-1.5">
              <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center text-[var(--accent)] underline underline-offset-4 decoration-2">
                <Crown size={13} />
              </span>
              <span className="min-w-0">
                <span className="block break-words text-xs font-bold">{tr("{a} BATTLE CHAMPION", { a: tr(c.genre) })}</span>
                <span className="block text-[11px] leading-snug text-[var(--dim)]">“{c.trackTitle}{tr("” holds the crown")}{c.streak >= 2 ? tr(" — {a} straight wins", { a: c.streak }) : ""}</span>
              </span>
            </li>
          ))}
          {artist.badges.map((b) => (
            <li key={b.key} className="flex items-start gap-2 px-2 py-1.5">
              <span className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center ${b.kind === "crown" ? " text-[var(--accent)] underline underline-offset-4 decoration-2" : b.kind === "trophy" ? " text-[#ffb38a] " : " text-[var(--accent)]"}`}>
                <BadgeIcon icon={b.icon} size={13} />
              </span>
              <span className="min-w-0">
                <span className="block truncate text-xs font-bold">{tr(b.label)}</span>
                <span className="block text-[11px] leading-snug text-[var(--dim)]">{tr(b.detail)}</span>
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

// A listener's earned badges, full shelf with details — used in the Library
// (your own badges) and anywhere a listener profile shows.
function ListenerBadgeShelf({ badges, emptyText }: { badges: Badge[]; emptyText?: string }) {
  if (badges.length === 0) {
    return <p className="mt-2 text-sm text-[var(--dim)]">{emptyText ?? tr("No badges yet — tip, boost, comment, react, follow, save, build a playlist, request a song or vote in a battle and the first badge lands here.")}</p>;
  }
  return (
    <ul className="mt-2 grid gap-1.5 sm:grid-cols-2">
      {badges.map((b) => (
        <li key={b.key} className="flex items-start gap-2 px-2.5 py-2">
          <span className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center ${b.kind === "trophy" ? " text-[#ffb38a] " : " text-[var(--accent)]"}`}>
            <BadgeIcon icon={b.icon} size={13} />
          </span>
          <span className="min-w-0">
            <span className="block truncate text-xs font-bold">{tr(b.label)}</span>
            <span className="block text-[11px] leading-snug text-[var(--dim)]">{tr(b.detail)}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

// Artists tab, per White's order (2026-12-14): tap Artists to bring up the
// other artists' profiles. The front page stays sign-up + rules; this is the
// directory. Hosts first, then most followed. Guests browse freely — profiles
// are public, and the Message button on a profile still asks guests to log in.
function ArtistsTab({
  artists,
  tracks,
  shopProducts,
  viewerArtistId,
  voterKey,
  onBuy,
  onSeeArtist,
  onOpenTrack,
  onPlay,
  currentId,
  playing,
}: {
  artists: Artist[];
  tracks: Track[];
  shopProducts: ShopProduct[];
  viewerArtistId: number | null;
  voterKey: string;
  onBuy: (p: ShopProduct) => void;
  onSeeArtist: (artistId: number) => void;
  onOpenTrack: (trackId: number) => void;
  onPlay: (t: Track) => void;
  currentId: number | null;
  playing: boolean;
}) {
  // Each card's one-tap play: the artist's most played public song
  // (newest on a tie). Profile-only songs stay on the profile, so an
  // artist with no public song gets no play button.
  const topTrackFor = (artistId: number): Track | null =>
    tracks
      .filter((t) => t.artistId === artistId && !t.profileOnly && t.audioUrl)
      .sort((a, b) => b.plays - a.plays || b.createdAt.localeCompare(a.createdAt) || b.id - a.id)[0] ?? null;
  const [query, setQuery] = useState("");
  const sorted = [...artists].sort((a, b) =>
    Number(b.isHost) - Number(a.isHost) ||
    b.followerCount - a.followerCount ||
    b.trackCount - a.trackCount ||
    a.name.localeCompare(b.name),
  );
  // Search matches artist (and station) names and song titles alike,
  // accent- and case-insensitively. Name matches list first; an artist
  // found only through a song shows that song under their name.
  const needle = foldText(query.trim());
  const results = needle
    ? sorted
        .map((a) => ({
          artist: a,
          nameMatch:
            foldText(a.name).includes(needle) ||
            foldText(a.stationName ?? "").includes(needle),
          matchedTracks: tracks.filter(
            (t) => t.artistId === a.id && !t.profileOnly && foldText(t.title).includes(needle),
          ),
        }))
        .filter((r) => r.nameMatch || r.matchedTracks.length > 0)
        .sort((x, y) => Number(y.nameMatch) - Number(x.nameMatch))
    : sorted.map((a) => ({ artist: a, nameMatch: true, matchedTracks: [] as Track[] }));
  return (
    <section aria-label={tr("Artists")} className="pt-4">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="font-display text-lg">{tr("THE ARTISTS")}</h2>{" "}
        <span className="word-gaps  text-xs font-bold text-[var(--accent)]">{needle ? countLabel(results.length, "{a} ARTIST MATCH", "{a} ARTIST MATCHES") : countLabel(sorted.length, "{a} ARTIST IN THE ROOM", "{a} ARTISTS IN THE ROOM")}</span>
      </div>
      <p className="mt-2 max-w-2xl text-sm text-[#cfcfd4]">{tr("Every artist on the platform — tap a name to open their profile, hear their songs, and send them a message.")}</p>
      <p className="mt-1">
        <button type="button" onClick={() => document.getElementById("artists-shop")?.scrollIntoView({ behavior: "smooth", block: "start" })} className="inline-flex min-h-11 items-center gap-1.5 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2">
          <ShoppingBag size={15} /> {tr("Shop")}
        </button>
      </p>

      <div className="relative mt-3 max-w-md">
        <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--dim)]" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={tr("Search artists or songs")}
          aria-label={tr("Search artists or songs")}
          className="w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] py-2.5 pl-9 pr-24 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)] [&::-webkit-search-cancel-button]:hidden"
        />
        {query && (
          <button
            type="button"
            onClick={() => setQuery("")}
            aria-label={tr("Clear search")}
            className="absolute right-2 top-1/2 flex min-h-11 -translate-y-1/2 items-center gap-1 px-2 text-sm font-semibold text-[var(--dim)] hover:text-[var(--text)]"
          >
            <X size={16} /> {tr("Clear")}
          </button>
        )}
      </div>

      {sorted.length === 0 && <p className="mt-4 text-sm text-[var(--dim)]">{tr("No artists yet — be the first to join the room.")}</p>}
      {sorted.length > 0 && results.length === 0 && (
        <div className="mt-4">
          <p className="text-sm text-[var(--dim)]">{tr("No artists or songs match \"{a}\" — try another name or title.", { a: query.trim() })}</p>
          <button type="button" onClick={() => setQuery("")} className="mt-2 px-3 py-1.5 text-xs font-semibold">
            {tr("Clear search")}
          </button>
        </div>
      )}
      <ul className="mt-2 grid grid-cols-1 sm:grid-cols-2 sm:gap-x-8">
        {results.map(({ artist: a, matchedTracks }) => {
          const topTrack = topTrackFor(a.id);
          const isPlayingTop = topTrack != null && currentId === topTrack.id && playing;
          return (
          <li key={a.id} className="min-w-0 border-b ">
            <div className="flex w-full items-center gap-2 px-1 py-3">
            <button
              type="button"
              onClick={() => onSeeArtist(a.id)}
              aria-label={tr("Open {a}'s profile", { a: a.name })}
              className="flex min-w-0 flex-1 items-center gap-3 text-left"
            >
              <img src={a.avatarUrl ?? defaultAvatar} alt="" className={`h-14 w-14 shrink-0 rounded-full object-cover ${a.isHost ? "ring-2 ring-[var(--accent)]" : ""}`} />
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-1.5">
                  <span className="min-w-0 truncate text-base font-bold" style={pimpNameStyleProps(a.pimpProfile?.nameStyle)}>{a.name}<VerifiedMark artist={a} /></span>
                  {a.isHost && <>{" "}<span className="shrink-0  text-[11px] font-bold text-[var(--accent)]">{tr("HOST")}</span></>}
                  {a.crowns.length > 0 && <>{" "}<span className="word-gaps inline-flex shrink-0 items-center gap-0.5  text-[10px] font-bold text-[var(--accent)]"><Crown size={9} /> {tr("CHAMPION")}</span></>}
                </span>
                {a.isHost && a.stationName && (
                  <span className="mt-0.5 flex items-center gap-1 text-xs font-semibold text-[var(--accent)]"><Radio size={12} className="shrink-0" /> <span className="min-w-0 truncate">{a.stationName}</span></span>
                )}
                <span className="mt-0.5 block break-words text-xs leading-relaxed text-[var(--dim)]">
                  {(() => { const gs = [...new Set(tracks.filter((t) => t.artistId === a.id && !t.profileOnly && t.genre).map((t) => t.genre))]; const g = gs.length === 1 ? gs[0] : a.genre && a.genre !== "Other" ? a.genre : gs[0] ?? ""; return [countLabel(a.trackCount, "{a} track", "{a} tracks"), countLabel(a.followerCount, "{a} follower", "{a} followers"), countLabel(a.totalPlays, "{a} play", "{a} plays", { a: a.totalPlays.toLocaleString(currentLocale()) }), g ? tr(g) : ""].filter(Boolean).join(" · "); })()}
                </span>
              </span>
              <span className="hidden shrink-0 whitespace-nowrap .5 text-xs font-semibold min-[480px]:inline">{tr("View profile")}</span>
            </button>
            {topTrack && (
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); onPlay(topTrack); }}
                aria-label={isPlayingTop ? tr("Pause {a}", { a: topTrack.title }) : tr("Play {a} by {b}", { a: topTrack.title, b: a.name })}
                className="inline-flex min-h-11 shrink-0 items-center gap-1 px-1 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2"
              >
                {isPlayingTop ? <Pause size={16} /> : <Play size={16} className="ml-0.5" />} {isPlayingTop ? tr("Pause") : tr("Play")}
              </button>
            )}
            {viewerArtistId !== a.id && (
              <PayDoor payUrl={a.payUrl} label={<><BadgeDollarSign size={16} /> {tr("Tip")}</>} className="inline-flex min-h-11 shrink-0 items-center gap-1 px-1 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2" />
            )}
            </div>
            {needle && matchedTracks.length > 0 && (
              <ul className="pb-3 pl-[4.25rem] pr-1">
                {matchedTracks.slice(0, 3).map((t) => (
                  <li key={t.id} className="flex flex-wrap items-center gap-x-2">
                    <button
                      type="button"
                      onClick={() => onOpenTrack(t.id)}
                      aria-label={tr("Open {a} on {b}'s profile", { a: t.title, b: a.name })}
                      className="flex min-h-11 min-w-0 items-center gap-1.5 py-1 text-left text-sm font-semibold text-[var(--accent)]"
                    >
                      <Music2 size={14} className="shrink-0" />
                      <span className="min-w-0 break-words">{t.title}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onPlay(t)}
                      aria-label={currentId === t.id && playing ? tr("Pause {a}", { a: t.title }) : tr("Play {a} by {b}", { a: t.title, b: a.name })}
                      className="inline-flex min-h-11 shrink-0 items-center gap-1 px-1 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2"
                    >
                      {currentId === t.id && playing ? <Pause size={15} /> : <Play size={15} className="ml-0.5" />} {currentId === t.id && playing ? tr("Pause") : tr("Play")}
                    </button>
                  </li>
                ))}
                {matchedTracks.length > 3 && (
                  <li>
                    <button type="button" onClick={() => onSeeArtist(a.id)} className="inline-flex min-h-11 items-center py-1 text-sm font-bold text-[var(--accent)] underline underline-offset-4">
                      {tr("+{a} more on {b}'s profile", { a: matchedTracks.length - 3, b: a.name })}
                    </button>
                  </li>
                )}
              </ul>
            )}
          </li>
          );
        })}
      </ul>

      <h3 id="artists-shop" className="font-display mt-10 flex scroll-mt-[calc(var(--app-header-h,8.625rem)+1rem)] scroll-mb-[calc(var(--player-h,0px)+1rem)] items-center gap-2 text-base"><ShoppingBag size={18} className="text-[var(--accent)]" /> {tr("SHOP")}</h3>
      <p className="mt-1 text-sm text-[var(--dim)]">{tr("Music downloads and merch from every artist — each item carries the artist's own price. Checkout runs through Stripe — your card is charged when you confirm there.")}</p>
      {shopProducts.filter((p) => p.active).length === 0 ? (
        <p className="mt-3 text-sm text-[var(--dim)]">{tr("Nothing in the shop yet.")}</p>
      ) : (
        <ul className="mt-4 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3 xl:grid-cols-4">
          {shopProducts.filter((p) => p.active).map((p) => (
            <ShopProductCard
              key={p.id}
              product={p}
              voterKey={voterKey}
              isOwner={viewerArtistId != null && p.artistId === viewerArtistId}
              onBuy={() => onBuy(p)}
              onPlayTrack={(trackId) => { const t = tracks.find((x) => x.id === trackId); if (t) onPlay(t); }}
            />
          ))}
        </ul>
      )}
      <PlayerClearance />
    </section>
  );
}

// The Community Room (White's order, 2026-12-15): one open chatroom for
// the whole platform at the top of the Community tab. Guests read;
// signed-in artists post under their artist name. History persists,
// messages auto-translate into the reader's language, every message can
// be reported into the founder's Review queue.
type CommunityRoomData = ApiResponse<typeof api, "getCommunityRoom">;
type CommunityMessage = CommunityRoomData["messages"][number];

const COMMUNITY_REPORT_REASONS: { value: "harassment" | "spam" | "other"; label: string }[] = [
  { value: "harassment", label: "Hate or harassment" },
  { value: "spam", label: "Spam or fake" },
  { value: "other", label: "Something else" },
];

function communityReportReasonLabel(reason: string): string {
  const found = COMMUNITY_REPORT_REASONS.find((r) => r.value === reason);
  return found ? tr(found.label) : reason;
}

function CommunityRoom({
  viewer,
  viewerIsFounder,
  voterKey,
  myReels,
  onSeeArtist,
  onGoSignup,
  onNeedProfile,
}: {
  viewer: Viewer | null;
  viewerIsFounder: boolean;
  voterKey: string;
  myReels: Reel[];
  onSeeArtist: (artistId: number) => void;
  onGoSignup: () => void;
  onNeedProfile: () => void;
}) {
  const queryClient = useQueryClient();
  const [body, setBody] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [older, setOlder] = useState<CommunityMessage[]>([]);
  const [olderHasMore, setOlderHasMore] = useState<boolean | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [reportForId, setReportForId] = useState<number | null>(null);
  const [reportReason, setReportReason] = useState<"harassment" | "spam" | "other">("harassment");
  const [reportDetails, setReportDetails] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [editingPin, setEditingPin] = useState(false);
  const [pinDraft, setPinDraft] = useState("");
  const [newBelow, setNewBelow] = useState(0);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const atBottomRef = useRef(true);
  const firstLoadRef = useRef(true);
  const lastSeenIdRef = useRef(0);

  const room = useQuery({
    queryKey: ["communityRoom"],
    queryFn: () => api.getCommunityRoom({ presenceKey: voterKey }),
    refetchInterval: 5000,
  });
  const data = room.data;
  const myArtistId = viewer?.artistId ?? null;

  const messages = useMemo(() => {
    const byId = new Map<number, CommunityMessage>();
    for (const m of older) byId.set(m.id, m);
    for (const m of data?.messages ?? []) byId.set(m.id, m);
    return [...byId.values()].sort((a, b) => a.id - b.id);
  }, [older, data?.messages]);
  const latestId = messages.length ? messages[messages.length - 1]!.id : 0;
  const hasOlder = olderHasMore ?? data?.hasOlder ?? false;

  const scrollToBottom = () => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
    atBottomRef.current = true;
    setNewBelow(0);
  };

  // Auto-scroll when new messages land and the reader is at the bottom;
  // when they've scrolled up to read history, count what's new below.
  useEffect(() => {
    if (!data) return;
    if (firstLoadRef.current) {
      firstLoadRef.current = false;
      lastSeenIdRef.current = latestId;
      requestAnimationFrame(scrollToBottom);
      return;
    }
    if (latestId > lastSeenIdRef.current) {
      const fresh = messages.filter((m) => m.id > lastSeenIdRef.current).length;
      lastSeenIdRef.current = latestId;
      if (atBottomRef.current) requestAnimationFrame(scrollToBottom);
      else setNewBelow((n) => n + fresh);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [latestId, data]);

  // Viewing the room marks it read — the Community tab badge clears.
  const markRead = useMutation({
    mutationFn: (upToId: number) => api.markCommunityRead({ upToId }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["platform"] }),
  });
  const markedRef = useRef(0);
  useEffect(() => {
    if (myArtistId != null && latestId > markedRef.current) {
      markedRef.current = latestId;
      markRead.mutate(latestId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [myArtistId, latestId]);

  const invalidateRoom = () => {
    void queryClient.invalidateQueries({ queryKey: ["communityRoom"] });
    void queryClient.invalidateQueries({ queryKey: ["platform"] });
  };

  const post = useMutation({
    mutationFn: () => api.postCommunityMessage({ body: body.trim() }),
    onSuccess: () => {
      setBody("");
      setError("");
      atBottomRef.current = true;
      invalidateRoom();
    },
    onError: (e) => setError(e instanceof Error ? tr(e.message) : tr("That message didn't post.")),
  });

  const [reelPick, setReelPick] = useState(0);
  const pickedReelId = myReels.some((r) => r.id === reelPick) ? reelPick : (myReels[0]?.id ?? 0);
  const shareReel = useMutation({
    mutationFn: (reelId: number) => api.postReelToCommunity({ reelId, body: "" }),
    onSuccess: () => {
      setError("");
      setNotice(tr("Reel shared to the room."));
      atBottomRef.current = true;
      invalidateRoom();
    },
    onError: (e) => setError(e instanceof Error ? tr(e.message) : tr("Couldn't share that reel.")),
  });

  const remove = useMutation({
    mutationFn: (id: number) => api.deleteCommunityMessage({ id }),
    onSuccess: () => {
      setConfirmDeleteId(null);
      setOlder((prev) => prev.map((m) => (m.id === confirmDeleteId ? { ...m, deleted: true, body: "" } : m)));
      invalidateRoom();
    },
    onError: (e) => setError(e instanceof Error ? tr(e.message) : tr("Couldn't delete that message.")),
  });

  const report = useMutation({
    mutationFn: (messageId: number) =>
      api.reportCommunityMessage({ messageId, reason: reportReason, details: reportDetails.trim() }),
    onSuccess: () => {
      setReportForId(null);
      setReportDetails("");
      setNotice(tr("Reported — White Majik reviews every report himself."));
      invalidateRoom();
    },
    onError: (e) => setError(e instanceof Error ? tr(e.message) : tr("Couldn't send that report.")),
  });

  const savePin = useMutation({
    mutationFn: () => api.setCommunityPin({ body: pinDraft.trim() }),
    onSuccess: () => {
      setEditingPin(false);
      invalidateRoom();
    },
    onError: (e) => setError(e instanceof Error ? tr(e.message) : tr("Couldn't save the pinned welcome.")),
  });

  const loadOlder = async () => {
    const first = messages[0];
    if (!first || loadingOlder) return;
    setLoadingOlder(true);
    const el = scrollRef.current;
    const prevHeight = el?.scrollHeight ?? 0;
    try {
      const page = await api.getCommunityRoom({ beforeId: first.id, presenceKey: voterKey });
      setOlder((prev) => {
        const byId = new Map(prev.map((m) => [m.id, m]));
        for (const m of page.messages) byId.set(m.id, m);
        return [...byId.values()].sort((a, b) => a.id - b.id);
      });
      setOlderHasMore(page.hasOlder);
      requestAnimationFrame(() => {
        if (el) el.scrollTop += el.scrollHeight - prevHeight;
      });
    } catch {
      setError(tr("Couldn't load older messages."));
    } finally {
      setLoadingOlder(false);
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!body.trim()) { setError(tr("Write something first.")); return; }
    setError("");
    setNotice("");
    post.mutate();
  };

  const presenceCount = data?.presenceCount ?? 0;

  return (
    <LiveSection
      id="community-room"
      className="mt-4 scroll-mt-[calc(var(--app-header-h,8.625rem)+1rem)] p-3"
      icon={<Users size={15} className="shrink-0 text-[var(--accent)]" />}
      title={<span className="font-display tracking-wide">{tr("THE COMMUNITY ROOM")}</span>}
      badge={
        presenceCount > 0 ? (
          <span className="shrink-0  text-[11px] font-bold text-[var(--dim)]">
            {tr("{a} in the room", { a: presenceCount })}
          </span>
        ) : undefined
      }
    >
      {/* Rules on the door */}
      <p className="flex items-start gap-2 text-xs font-semibold text-[var(--dim)]">
        <ShieldAlert size={14} className="mt-0.5 shrink-0 text-[var(--accent)]" />
        <span>{tr("No hate. No discrimination. Respect each other — this is home.")}</span>
      </p>

      {/* Pinned founder welcome */}
      <div className="mt-2 py-2.5">
        <p className="text-[11px] font-bold uppercase tracking-widest text-[var(--gold)]">📌 {tr("Pinned")}</p>
        {editingPin ? (
          <form
            onSubmit={(e) => { e.preventDefault(); if (pinDraft.trim()) savePin.mutate(); }}
            className="mt-1.5 space-y-2"
          >
            <textarea
              aria-label={tr("Pinned welcome")}
              {...FIELDS.setCommunityPin.body}
              value={pinDraft}
              onChange={(e) => setPinDraft(e.target.value)}
              rows={2}
              className="w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none focus:border-[var(--accent)]"
            />
            <div className="flex gap-2">
              <button type="submit" disabled={savePin.isPending} className="px-3 py-1.5 text-xs font-bold text-[var(--accent)] underline underline-offset-4 decoration-2 disabled:opacity-50">{tr("Save pin")}</button>
              <button type="button" onClick={() => setEditingPin(false)} className="px-3 py-1.5 text-xs font-semibold">{tr("Cancel")}</button>
            </div>
          </form>
        ) : (
          <p className="mt-0.5 text-sm font-semibold text-[var(--text)]">
            {data ? (data.pin.isDefault ? tr(data.pin.body) : data.pin.body) : tr("Welcome home — AI music has a home with us. — White Majik, founder")}
            {viewerIsFounder && data && (
              <button
                type="button"
                aria-label={tr("Edit pinned welcome")}
                onClick={() => { setPinDraft(data.pin.body); setEditingPin(true); }}
                className="ml-2 inline-flex min-h-11 items-center gap-1 align-middle px-1 text-xs font-bold text-[var(--accent)]"
              >
                <Pencil size={13} /> {tr("Edit")}
              </button>
            )}
          </p>
        )}
      </div>

      {/* Messages */}
      <div className="relative mt-2">
        <div
          ref={scrollRef}
          onScroll={() => {
            const el = scrollRef.current;
            if (!el) return;
            atBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
            if (atBottomRef.current) setNewBelow(0);
          }}
          className={`max-h-[26rem] space-y-3 overflow-y-auto pb-2 pr-1 ${newBelow > 0 ? "pb-12" : ""}`}
          aria-live="polite"
          aria-label={tr("Community room messages")}
        >
          {hasOlder && (
            <div className="text-center">
              <button
                type="button"
                disabled={loadingOlder}
                onClick={() => void loadOlder()}
                className="px-3 py-1.5 text-xs font-semibold disabled:opacity-50"
              >
                {loadingOlder ? tr("Loading…") : tr("Load older messages")}
              </button>
            </div>
          )}
          {room.isPending && <p className="py-6 text-center text-sm text-[var(--dim)]">{tr("Opening the room…")}</p>}
          {room.error && (
            <div className="py-6 text-center">
              <p role="alert" className="text-sm font-semibold text-[#ff5a6e]">{tr("The room couldn't load.")}</p>
              <button type="button" onClick={() => void room.refetch()} className="mt-2 inline-flex min-h-11 items-center px-3 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2">{tr("Try again")}</button>
            </div>
          )}
          {data && messages.length === 0 && (
            <p className="py-6 text-center text-sm text-[var(--dim)]">{tr("No messages yet — say the first word in the room.")}</p>
          )}
          {messages.map((m) => {
            const mine = myArtistId != null && m.artistId === myArtistId;
            return (
              <div key={m.id} className="flex items-start gap-2.5">
                <button type="button" onClick={() => onSeeArtist(m.artistId)} aria-label={m.artistName} className="shrink-0">
                  <img src={m.avatarUrl ?? defaultAvatar} alt="" className="h-9 w-9 rounded-full object-cover" />
                </button>
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-sm leading-snug">
                    <button type="button" onClick={() => onSeeArtist(m.artistId)} className="font-bold text-[var(--text)]">
                      {m.artistName}<VerifiedMark artist={m} size={14} />
                    </button>
                    {m.isFounder && (
                      <span className=" text-[10px] font-bold text-[var(--gold)] underline underline-offset-4 decoration-2">{tr("FOUNDER")}</span>
                    )}
                    {!m.isFounder && m.isHost && (
                      <span className=" text-[10px] font-bold text-[var(--accent)] underline underline-offset-4 decoration-2">{tr("HOST")}</span>
                    )}
                    <span className="text-[11px] text-[var(--dim)]">
                      {new Date(m.createdAt).toLocaleDateString(currentLocale(), { month: "short", day: "numeric" })} ·{" "}
                      {new Date(m.createdAt).toLocaleTimeString(currentLocale(), { hour: "numeric", minute: "2-digit" })}
                    </span>
                    {!m.deleted && myArtistId != null && !mine && (
                      <button
                        type="button"
                        aria-label={tr("Report this message")}
                        onClick={() => { setReportForId(reportForId === m.id ? null : m.id); setNotice(""); }}
                        className="ml-auto inline-flex min-h-11 shrink-0 items-center gap-1 px-1 text-xs font-bold text-[var(--dim)]"
                      >
                        <Flag size={14} /> {tr("Report")}
                      </button>
                    )}
                    {!m.deleted && (mine || viewerIsFounder) && (
                      confirmDeleteId === m.id ? (
                        <button
                          type="button"
                          disabled={remove.isPending}
                          onClick={() => remove.mutate(m.id)}
                          className="ml-auto inline-flex min-h-11 shrink-0 items-center px-2 text-xs font-bold text-[#ff5a6e] underline underline-offset-4 decoration-2 disabled:opacity-50"
                        >
                          {tr("Delete for good?")}
                        </button>
                      ) : (
                        <button
                          type="button"
                          aria-label={tr("Delete this message")}
                          onClick={() => setConfirmDeleteId(m.id)}
                          className="ml-auto inline-flex min-h-11 shrink-0 items-center gap-1 px-1 text-xs font-bold text-[#ff5a6e]"
                        >
                          <Trash2 size={14} /> {tr("Delete")}
                        </button>
                      )
                    )}
                  </p>
                  {m.deleted ? (
                    <p className="text-sm italic text-[var(--dim)]">{tr("Message removed")}</p>
                  ) : (
                    <>
                      {m.body && <TranslatedBody kind="community" id={m.id} body={m.body} className="block whitespace-pre-wrap break-words text-sm leading-snug text-[#e6e6e9]" />}
                      {m.reel && (
                        <button
                          type="button"
                          aria-label={tr("Watch reel by {a}", { a: m.artistName })}
                          onClick={() =>
                            openMedia([
                              {
                                kind: "video",
                                src: m.reel!.videoUrl,
                                label: tr("Reel by {a}", { a: m.artistName }),
                                targetType: "reel",
                                targetKey: String(m.reel!.id),
                                ownerArtistId: m.artistId,
                              },
                            ])
                          }
                          className="mt-1.5 block w-full max-w-sm cursor-pointer"
                        >
                          <video
                            src={m.reel.videoUrl}
                            muted
                            playsInline
                            preload="metadata"
                            aria-hidden="true"
                            className="pointer-events-none max-h-80 w-full rounded bg-black"
                          />
                        </button>
                      )}
                    </>
                  )}
                  {reportForId === m.id && (
                    <form
                      onSubmit={(e) => { e.preventDefault(); report.mutate(m.id); }}
                      className="mt-2 space-y-2 p-2.5"
                    >
                      <label className="block text-xs font-semibold" htmlFor={`community-report-reason-${m.id}`}>{tr("Why are you reporting this message?")}</label>
                      <select
                        id={`community-report-reason-${m.id}`}
                        value={reportReason}
                        onChange={(e) => setReportReason(e.target.value as "harassment" | "spam" | "other")}
                        className="w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5 text-sm outline-none focus:border-[var(--accent)]"
                      >
                        {COMMUNITY_REPORT_REASONS.map((r) => (
                          <option key={r.value} value={r.value}>{tr(r.label)}</option>
                        ))}
                      </select>
                      <input
                        aria-label={tr("Report details")}
                        {...FIELDS.reportCommunityMessage.details}
                        value={reportDetails}
                        onChange={(e) => setReportDetails(e.target.value)}
                        placeholder={tr("Anything that helps the review (optional)")}
                        className="w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]"
                      />
                      <div className="flex gap-2">
                        <button type="submit" disabled={report.isPending} className="px-3 py-1.5 text-xs font-bold text-[var(--accent)] underline underline-offset-4 decoration-2 disabled:opacity-50">{tr("Send report")}</button>
                        <button type="button" onClick={() => setReportForId(null)} className="px-3 py-1.5 text-xs font-semibold">{tr("Cancel")}</button>
                      </div>
                    </form>
                  )}
                </div>
              </div>
            );
          })}
        </div>
        {newBelow > 0 && (
          <button
            type="button"
            onClick={scrollToBottom}
            className="absolute bottom-2 left-1/2 -translate-x-1/2 px-3 py-1.5 text-xs font-bold text-[var(--accent)] underline underline-offset-4 decoration-2 "
          >
            {newBelow === 1 ? tr("{a} new message ↓", { a: newBelow }) : tr("{a} new messages ↓", { a: newBelow })}
          </button>
        )}
      </div>

      {notice && <p role="status" className="mt-2 text-sm font-semibold text-[var(--accent)]">{notice}</p>}
      {error && <p role="alert" className="mt-2 text-sm text-[var(--accent)]">{error}</p>}

      {/* Composer: artists post, guests get the door */}
      {myArtistId != null ? (
        <form onSubmit={submit} className="mt-3 flex scroll-mb-44 gap-2 pb-1 pt-2">
          <input
            aria-label={tr("Community room message")}
            {...FIELDS.postCommunityMessage.body}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder={tr("Talk to the room…")}
            className="min-w-0 flex-1 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2.5 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]"
          />
          <button type="submit" disabled={post.isPending} className="inline-flex shrink-0 items-center gap-1 px-3 py-2.5 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2 disabled:opacity-50">
            <Send size={15} /> {tr("Send")}
          </button>
        </form>
      ) : viewer ? (
        <button type="button" onClick={onNeedProfile} className="mt-3 min-h-11 w-full scroll-mb-44 px-3 py-2.5 text-sm font-semibold">
          {tr("Create your artist profile to talk in the room")}
        </button>
      ) : (
        <button type="button" onClick={onGoSignup} className="mt-3 min-h-11 w-full scroll-mb-44 px-3 py-2.5 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2">
          {tr("Join free to talk in the room")}
        </button>
      )}

      {/* Share one of your own reels into the room (Reel Shelf artists) */}
      {myArtistId != null && myReels.length > 0 && (
        <div className="mt-2 flex items-center gap-2 pb-1">
          <label htmlFor="community-reel-pick" className="shrink-0 text-sm font-semibold">{tr("Your reels")}</label>
          <select
            id="community-reel-pick"
            value={pickedReelId}
            onChange={(e) => setReelPick(Number(e.target.value))}
            className="min-w-0 flex-1 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-2 py-2 text-sm outline-none focus:border-[var(--accent)]"
          >
            {myReels.map((r) => (
              <option key={r.id} value={r.id}>
                {tr("Reel · {a}", { a: fmtTime(r.durationSec) })} · {new Date(r.createdAt).toLocaleDateString(currentLocale(), { month: "short", day: "numeric" })}
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={shareReel.isPending || pickedReelId === 0}
            onClick={() => shareReel.mutate(pickedReelId)}
            className="inline-flex shrink-0 items-center gap-1 px-3 py-2.5 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2 disabled:opacity-50"
          >
            <Video size={15} /> {shareReel.isPending ? tr("Sharing…") : tr("Share reel")}
          </button>
        </div>
      )}
    </LiveSection>
  );
}

function CommunityTab({
  viewer,
  voterKey,
  onGoSignup,
  onNeedLogin,
  onNeedProfile,
  viewerArtistId,
  artists,
  tracks,
  reels,
  comments,
  follows,
  stats,
  listenerProfiles,
  listenerName,
  onListenerNameChange,
  onPlay,
  onGoListen,
  onSeeArtist,
}: {
  viewer: Viewer | null;
  voterKey: string;
  onGoSignup: () => void;
  onNeedLogin: () => void;
  onNeedProfile: () => void;
  viewerArtistId: number | null;
  artists: Artist[];
  tracks: Track[];
  reels: Reel[];
  comments: TrackComment[];
  follows: Follow[];
  stats: Platform["stats"];
  listenerProfiles: ListenerProfile[];
  listenerName: string;
  onListenerNameChange: (n: string) => void;
  onPlay: (t: Track) => void;
  onGoListen: (trackId: number) => void;
  onSeeArtist: (artistId: number) => void;
}) {
  const profileByName = new Map(listenerProfiles.map((p) => [p.name, p]));
  const topFollowed = [...artists].sort((a, b) => b.followerCount - a.followerCount);
  const mostReacted = [...tracks].sort((a, b) => b.reactions.total - a.reactions.total);
  const mostCommented = [...tracks].sort((a, b) => b.commentCount - a.commentCount);
  return (
    <section aria-label={tr("Community")} className="pt-4">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="font-display text-lg">{tr("COMMUNITY")}</h2>
        <span className=" text-xs font-bold text-[var(--accent)] underline underline-offset-4 decoration-2">{tr("COMMENTS · REACTIONS · FOLLOWS")}</span>
      </div>
      <HowItWorks lead={tr("Comment, react, and follow the artists you ride for.")}>
      <p className="max-w-2xl text-sm text-[#cfcfd4]">{tr("This is where listeners talk. Comment on any track, hit it with a reaction — Fire, Love, Hype or Respect — and follow the artists you want to hear more from. Artists see the love in their counts.")}</p>
      </HowItWorks>

      <CommunityRoom
        viewer={viewer}
        viewerIsFounder={viewerArtistId != null && artists.some((a) => a.id === viewerArtistId && a.isFounder)}
        voterKey={voterKey}
        myReels={reels.filter((r) => r.artistId === viewerArtistId)}
        onSeeArtist={onSeeArtist}
        onGoSignup={onGoSignup}
        onNeedProfile={onNeedProfile}
      />

      {viewer && (
      <div className="mt-4 flex flex-col gap-2 px-3 py-3 sm:flex-row sm:items-center">
        <label htmlFor="community-listener-name" className="shrink-0 text-sm font-semibold">{tr("Your name")}</label>
        <span className="min-w-0 w-full flex-1">
          <input id="community-listener-name" value={listenerName} onChange={(e) => onListenerNameChange(e.target.value)} placeholder={tr("Your name")} maxLength={60} className="w-full min-w-0 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]" />
          <span className="mt-1 block break-words text-xs text-[var(--dim)]">{tr("Your name — used for comments, reactions and follows")}</span>
        </span>
      </div>
      )}

      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        <div className="p-4"><p className="text-sm text-[var(--dim)]">{tr("Comments")}</p><p className="font-display mt-1 text-3xl">{stats.commentCount}</p><p className="mt-1 text-xs text-[var(--dim)]">{tr("Said on tracks across the platform")}</p></div>
        <div className="p-4"><p className="text-sm text-[var(--dim)]">{tr("Reactions")}</p><p className="font-display mt-1 text-3xl">{stats.reactionCount}</p><p className="mt-1 text-xs text-[var(--dim)]">{tr("Fire · Love · Hype · Respect")}</p></div>
        <div className="p-4"><p className="text-sm text-[var(--dim)]">{tr("Follows")}</p><p className="font-display mt-1 text-3xl">{stats.followCount}</p><p className="mt-1 text-xs text-[var(--dim)]">{tr("Listeners following an artist")}</p></div>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <div>
          <h3 className="font-display text-base">{tr("MOST FOLLOWED ARTISTS")}</h3>
          {topFollowed.length === 0 && <p className="mt-2 text-sm text-[var(--dim)]">{tr("No artists yet.")}</p>}
          <ul className="mt-3 space-y-2">
            {topFollowed.map((a) => (
              <li key={a.id} className="flex items-center gap-3 px-3 py-2.5">
                <img src={a.avatarUrl ?? defaultAvatar} alt="" className="h-10 w-10 rounded-full object-cover" />
                <div className="min-w-0 flex-1">
                  <button type="button" onClick={() => onSeeArtist(a.id)} className="truncate font-semibold text-[var(--accent)]">{a.name}</button>
                  {a.crowns.length > 0 && <span className="word-gaps ml-1.5 inline-flex items-center gap-0.5 align-middle  text-[10px] font-bold text-[var(--accent)]"><Crown size={9} /> {tr("CHAMPION")}</span>}
                  <p className="text-xs text-[var(--dim)]">{a.followerCount} {pluralNoun(a.followerCount, "follower", "followers")}{a.followers.length > 0 ? ` · ${a.followers.slice(0, 3).join(", ")}${a.followers.length > 3 ? "…" : ""}` : ""}</p>
                  {a.badges.length > 0 && <div className="mt-1"><BadgeRow badges={a.badges} limit={3} /></div>}
                </div>
                {a.id !== viewerArtistId && <FollowButton artist={a} listenerName={listenerName} voterKey={voterKey} onListenerNameChange={onListenerNameChange} compact signedIn={viewer != null} onGoSignup={onGoSignup} onNeedLogin={onNeedLogin} />}
              </li>
            ))}
          </ul>

          <h3 className="font-display mt-6 text-base">{tr("MOST REACTED TRACKS")}</h3>
          {mostReacted.length === 0 && <p className="mt-2 text-sm text-[var(--dim)]">{tr("No tracks yet — reactions land here.")}</p>}
          <ul className="mt-3 space-y-2">
            {mostReacted.slice(0, 5).map((t) => (
              <li key={t.id} className="flex items-center gap-3 px-3 py-2.5">
                <img src={t.coverUrl ?? defaultCover} alt="" className="h-10 w-10 rounded object-cover" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold">{t.title}</p>
                  <p className="truncate text-xs text-[var(--dim)]">{t.artistName} {tr("· Fire")} {t.reactions.fire} {tr("· Love")} {t.reactions.love} {tr("· Hype")} {t.reactions.hype} {tr("· Respect")} {t.reactions.respect}</p>
                </div>
                <span className="font-display shrink-0 text-[var(--accent)]">{t.reactions.total}</span>
                <button type="button" aria-label={tr("Play {a} from community", { a: t.title })} onClick={() => onPlay(t)} className="flex h-9 w-9 shrink-0 items-center justify-center "><Play size={15} className="ml-0.5" /></button>
              </li>
            ))}
          </ul>

          <h3 className="font-display mt-6 text-base">{tr("MOST TALKED ABOUT")}</h3>
          <ul className="mt-3 space-y-2">
            {mostCommented.slice(0, 5).map((t) => (
              <li key={t.id} className="flex items-center gap-3 px-3 py-2.5">
                <img src={t.coverUrl ?? defaultCover} alt="" className="h-10 w-10 rounded object-cover" />
                <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold">{t.title}</p><p className="text-xs text-[var(--dim)]">{t.artistName}</p></div>
                <button type="button" onClick={() => onGoListen(t.id)} className="inline-flex shrink-0 items-center gap-1 px-2.5 py-1.5 text-xs font-semibold"><MessageCircle size={13} /> {t.commentCount} {pluralNoun(t.commentCount, "comment", "comments")}</button>
              </li>
            ))}
            {mostCommented.length === 0 && <li className="text-sm text-[var(--dim)]">{tr("No tracks yet.")}</li>}
          </ul>
        </div>

        <div>
          <h3 className="font-display text-base">{tr("LATEST COMMENTS")}</h3>
          {comments.length === 0 && <p className="mt-2 text-sm text-[var(--dim)]">{tr("No comments yet. Open any track on an artist's profile and start the conversation.")}</p>}
          <ul className="mt-3 space-y-2">
            {comments.slice(0, 30).map((c) => { const authorProfile = profileByName.get(c.authorName.trim().toLowerCase()); const topBadge = authorProfile?.badges[0]; return (
              <li key={c.id} className="px-3 py-2.5">
                <p className="text-sm"><span className="font-bold">{c.authorName}</span>{topBadge && <span className="ml-1.5 align-middle"><BadgePill badge={topBadge} /></span>}{" "}<span className="text-[var(--dim)]">{tr("on")}</span>{" "}<button type="button" onClick={() => onGoListen(c.trackId)} className="font-semibold text-[var(--accent)]">{c.trackTitle ?? tr("a track")}</button>{c.trackArtistName && <span className="text-[var(--dim)]"> · {c.trackArtistName}</span>}</p>
                <TranslatedBody kind="comment" id={c.id} body={c.body} className="mt-0.5 block whitespace-pre-wrap break-words text-sm text-[#e6e6e9]" />
                <p className="mt-1 text-xs text-[var(--dim)]">{new Date(c.createdAt).toLocaleDateString(currentLocale(), { month: "short", day: "numeric", year: "numeric" })} · {new Date(c.createdAt).toLocaleTimeString(currentLocale(), { hour: "numeric", minute: "2-digit" })}</p>
              </li>
            ); })}
          </ul>

          <h3 className="font-display mt-6 text-base">{tr("LATEST FOLLOWS")}</h3>
          {follows.length === 0 && <p className="mt-2 text-sm text-[var(--dim)]">{tr("No follows yet — follow an artist from their profile or the list here.")}</p>}
          <ul className="mt-3 space-y-2">
            {follows.slice(0, 20).map((f) => (
              <li key={f.id} className="flex items-center gap-2 px-3 py-2 text-sm">
                <UserPlus size={15} className="shrink-0 text-[var(--accent)]" />
                <p className="min-w-0 break-words leading-snug">{tr("{a} now follows {b}", { a: f.followerName, b: f.artistName })} <span className="whitespace-nowrap text-xs text-[var(--dim)]">· {new Date(f.createdAt).toLocaleDateString(currentLocale(), { month: "short", day: "numeric" })}</span></p>
              </li>
            ))}
          </ul>
          <p className="mt-4 flex items-start gap-2 text-xs text-[var(--dim)]"><Star size={14} className="mt-0.5 shrink-0 text-[var(--accent)]" /><span>{tr("Reactions are Fire, Love, Hype and Respect — tap one on any track on an artist's profile and the count moves right away. Follows use your name above, so an artist can see exactly who is riding for them.")}</span></p>
        </div>
      </div>
      <PlayerClearance />
    </section>
  );
}

function PlayerBar({
  track,
  playing,
  currentTime,
  duration,
  queueCount,
  nextTitle,
  onToggle,
  onPrev,
  onNext,
  onSeek,
  error,
  rateBar,
}: {
  track: Track;
  playing: boolean;
  currentTime: number;
  duration: number;
  queueCount?: number;
  nextTitle?: string | null;
  onToggle: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeek: (value: number) => void;
  error?: string;
  // FIRE / COLD tabs for the song in this bar — the same bar the live
  // room shows, so a listener can rate anywhere a song plays.
  rateBar?: ReactNode;
}) {
  const shownDuration = Number.isFinite(duration) && duration > 0 ? duration : (track.durationSec ?? 0);
  return (
    <div className="fixed inset-x-0 bottom-0 z-30 border-t-2 border-[var(--accent)]/60 bg-[#101012f7] pb-safe shadow-[0_-12px_36px_rgba(201,209,217,0.10)] backdrop-blur" data-player-bar="true">
      <div className="mx-auto max-w-5xl px-4 pt-2 sm:px-6">
        {error && <p role="alert" className="pb-1 text-sm font-semibold text-[#ff5a6e]">{error}</p>}
        <div className="flex items-center gap-2 text-[11px] text-[var(--dim)]">
          <span className="w-9 shrink-0 text-right">{fmtTime(currentTime)}</span>
          <input
            type="range"
            aria-label={tr("Seek through the track")}
            className="seek flex-1"
            min={0}
            max={shownDuration || 0}
            step={0.1}
            value={Math.min(currentTime, shownDuration || 0)}
            onChange={(e) => onSeek(Number(e.target.value))}
          />
          <span className="w-9 shrink-0">{fmtTime(shownDuration)}</span>
        </div>
        <div className="flex items-center gap-x-2 gap-y-1 pb-3 pt-1">
          <img src={track.coverUrl ?? defaultCover} alt="" className="h-11 w-11 shrink-0 rounded-md object-cover" />
          <div className="min-w-0 flex-1 basis-24">
            <p className="truncate text-sm font-bold leading-tight">{track.title}</p>
            <p className="truncate text-xs text-[var(--dim)]">{track.artistName}{queueCount != null && queueCount > 0 ? tr(" · Up next: {a} ({b} in queue)", { a: nextTitle ?? "queued track", b: queueCount }) : ""}</p>
          </div>
          <button type="button" aria-label={tr("Previous track")} onClick={onPrev} className="flex min-h-11 shrink-0 items-center gap-1 whitespace-nowrap px-1 text-xs font-bold text-[var(--text)]">
            <SkipBack size={20} /> {tr("Prev")}
          </button>
          <button
            type="button"
            aria-label={playing ? tr("Pause") : tr("Play")}
            onClick={onToggle}
            className="flex min-h-11 shrink-0 items-center gap-1 whitespace-nowrap px-1 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2"
          >
            {playing ? <Pause size={22} /> : <Play size={22} className="ml-0.5" />} {playing ? tr("Pause") : tr("Play")}
          </button>
          <button type="button" aria-label={tr("Next track")} onClick={onNext} className="flex min-h-11 shrink-0 items-center gap-1 whitespace-nowrap px-1 text-xs font-bold text-[var(--text)]">
            {tr("Next")} <SkipForward size={20} />
          </button>
        </div>
        {rateBar && <div className="pb-3">{rateBar}</div>}
      </div>
    </div>
  );
}

function websiteHref(raw: string): string {
  const v = raw.trim();
  if (!v) return "";
  return /^https?:\/\//i.test(v) ? v : `https://${v}`;
}

function websiteLabel(raw: string): string {
  return raw.trim().replace(/^https?:\/\//i, "").replace(/\/$/, "");
}

// File picker with a live preview: shows the newly picked picture, or the
// profile's current picture when nothing new has been picked yet.
function ImagePicker({
  id,
  label,
  file,
  currentUrl,
  onPick,
  round,
  removed,
  onRemoveCurrent,
  removeLabel,
}: {
  id: string;
  label: string;
  file: File | null;
  currentUrl?: string | null;
  onPick: (f: File | null) => void;
  round?: boolean;
  removed?: boolean;
  onRemoveCurrent?: () => void;
  removeLabel?: string;
}) {
  const [pickedUrl, setPickedUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!file) {
      setPickedUrl(null);
      return;
    }
    const u = URL.createObjectURL(file);
    setPickedUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);
  const shown = pickedUrl ?? (removed ? null : currentUrl) ?? null;
  return (
    <div>
      <label htmlFor={id} className="text-sm font-medium">{label}</label>
      <div className="mt-1 flex items-center gap-3">
        {shown ? (
          <img src={shown} alt="" className={round ? "h-14 w-14 shrink-0 rounded-full object-cover" : "h-14 w-24 shrink-0 rounded object-cover"} />
        ) : (
          <span className={`flex shrink-0 items-center justify-center text-[var(--dim)] ${round ? "h-14 w-14 " : "h-14 w-24 "}`}>
            <Camera size={18} />
          </span>
        )}
        <input
          id={id}
          type="file"
          accept="image/*"
          onChange={(e) => onPick(e.target.files?.[0] ?? null)}
          className="block min-w-0 flex-1 text-sm text-[var(--dim)]"
        />
      </div>
      {file && <p className="mt-1 text-xs text-[var(--dim)]">{file.name} {tr("— uploads when you save.")}</p>}
      {removed && !file && <p className="mt-1 text-xs font-semibold text-[#ff5a6e]">{tr("Will be removed when you save.")}</p>}
      {currentUrl && onRemoveCurrent && (
        <button type="button" onClick={onRemoveCurrent} className="mt-1 inline-flex min-h-11 items-center gap-1 px-1 text-xs font-bold text-[#ff5a6e]">
          <Trash2 size={14} /> {removed ? tr("Undo remove") : (removeLabel ?? tr("Remove picture"))}
        </button>
      )}
    </div>
  );
}

// One section at a time behind buttons on a profile — Songs open by
// default, never a long stacked list.
type ProfileTab = "songs" | "shop" | "about" | "photos" | "trophies" | "charts" | "submit" | "printshop" | "custom" | "tips" | "stats" | "shelf" | "host" | "house" | "shows" | "studio" | "editsongs" | "review" | "pimp" | "printstore";

// This artist's chart positions, from the public charts the platform
// already computes — top 20 in each category, all-time. Nothing here is
// private: charts are public, so every visitor sees the same positions.
function ArtistChartsSection({ artist, charts, ownTracks, onOpenSongs, isOwner }: {
  artist: Artist;
  charts: Charts;
  ownTracks: Track[];
  onOpenSongs: () => void;
  // True when the viewer owns this profile — only they see the
  // money-backed chart rows (tips, earnings, boost earnings). Visitors
  // still see the rank rows and the public counts.
  isOwner: boolean;
}) {
  const findRank = <T extends { id: number }>(list: T[], id: number): { rank: number; entry: T } | null => {
    const i = list.findIndex((x) => x.id === id);
    if (i < 0) return null;
    const entry = list[i];
    return entry ? { rank: i + 1, entry } : null;
  };
  const artistRanks: { label: string; rank: number; metric: string }[] = [];
  const pushArtistRank = (label: string, list: ArtistChart[], metric: (a: ArtistChart) => string) => {
    const found = findRank(list, artist.id);
    if (found) artistRanks.push({ label, rank: found.rank, metric: metric(found.entry) });
  };
  pushArtistRank(tr("Top artists by plays"), charts.topArtistsByPlays, (a) => countLabel(a.totalPlays, "{a} play", "{a} plays", { a: a.totalPlays.toLocaleString(currentLocale()) }));
  pushArtistRank(tr("Most followed artists"), charts.topArtistsByFollowers, (a) => countLabel(a.followerCount, "{a} follower", "{a} followers"));
  // Money rows are the owner's eyes only — the server already zeroes
  // these fields for everyone else, and the rows are skipped here so a
  // visitor never sees a $0 line either.
  if (isOwner) {
    pushArtistRank(tr("Top artists by tips"), charts.topArtistsByTips, (a) => tr("{a} tipped", { a: money(a.tipsGrossCents) }));
    pushArtistRank(tr("Top artists by earnings"), charts.topArtistsByEarnings, (a) => tr("{a} earned", { a: money(a.totalEarningsCents) }));
  }
  pushArtistRank(tr("Top artists by reactions"), charts.topArtistsByReactions, (a) => countLabel(a.totalReactions, "{a} reaction", "{a} reactions"));
  const hostRanks: { label: string; rank: number; metric: string }[] = [];
  if (artist.isHost) {
    const pushHostRank = (label: string, list: HostChart[], metric: (h: HostChart) => string) => {
      const found = findRank(list, artist.id);
      if (found) hostRanks.push({ label, rank: found.rank, metric: metric(found.entry) });
    };
    pushHostRank(tr("Most followed hosts"), charts.topHostsByFollowers, (h) => countLabel(h.followerCount, "{a} follower", "{a} followers"));
    pushHostRank(tr("Most played hosts"), charts.topHostsByPlays, (h) => countLabel(h.totalPlays, "{a} play", "{a} plays", { a: h.totalPlays.toLocaleString(currentLocale()) }));
    pushHostRank(tr("Most tune-ins"), charts.topHostsByTuneIns, (h) => countLabel(h.tunedInCount, "{a} tune-in", "{a} tune-ins"));
    if (isOwner) pushHostRank(tr("Top hosts by boost earnings"), charts.topHostsByBoostEarnings, (h) => `${money(h.boostEarningsCents)} kept from boosts`);
  }
  const trackRanks: { track: Track; label: string; rank: number; metric: string }[] = [];
  const trackCats: { label: string; list: TrackChart[]; metric: (c: TrackChart) => string }[] = [
    { label: tr("Top tracks by plays"), list: charts.topTracksByPlays, metric: (c) => countLabel(c.plays, "{a} play", "{a} plays", { a: c.plays.toLocaleString(currentLocale()) }) },
    { label: tr("Top tracks by likes"), list: charts.topTracksByLikes, metric: (c) => countLabel(c.likes, "{a} like", "{a} likes") },
    { label: tr("Top tracks by reactions"), list: charts.topTracksByReactions, metric: (c) => countLabel(c.reactionsTotal, "{a} reaction", "{a} reactions") },
    { label: tr("Most talked about tracks"), list: charts.topTracksByComments, metric: (c) => countLabel(c.commentCount, "{a} comment", "{a} comments") },
    { label: tr("Top tracks by boosts"), list: charts.topTracksByBoosts, metric: (c) => tr("{a} boosted", { a: money(c.boostTotalCents) }) },
  ];
  for (const t of ownTracks) {
    for (const cat of trackCats) {
      const found = findRank(cat.list, t.id);
      if (found) trackRanks.push({ track: t, label: cat.label, rank: found.rank, metric: cat.metric(found.entry) });
    }
  }
  const hasAny = artistRanks.length > 0 || hostRanks.length > 0 || trackRanks.length > 0;
  return (
    <div className="mt-4">
      <h3 className="font-display text-lg">{tr("CHARTS")}</h3>
      <p className="mt-1 text-sm text-[var(--dim)]">{artist.name}{tr("'s chart positions — public, all-time, top 20 in each category.")}</p>
      {!hasAny ? (
        <p className="mt-3 text-sm text-[var(--dim)]">{tr("Not on the charts yet — plays, likes, tips, follows and boosts move an artist up the charts.")}</p>
      ) : (
        <>
          {artistRanks.length > 0 && (
            <div className="mt-3">
              <h4 className="text-xs font-bold uppercase tracking-wider text-[var(--dim)]">{tr("Artist")}</h4>
              <ul className="mt-2 space-y-2">
                {artistRanks.map((r) => (
                  <li key={r.label} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 px-3 py-2 text-sm">
                    <span className="font-display text-base text-[var(--accent)]">#{r.rank}</span>
                    <span className="font-semibold">{r.label}</span>
                    <span className="text-xs text-[var(--dim)]">{r.metric}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {hostRanks.length > 0 && (
            <div className="mt-4">
              <h4 className="text-xs font-bold uppercase tracking-wider text-[var(--dim)]">{tr("Station")}</h4>
              <ul className="mt-2 space-y-2">
                {hostRanks.map((r) => (
                  <li key={r.label} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 px-3 py-2 text-sm">
                    <span className="font-display text-base text-[var(--accent)]">#{r.rank}</span>
                    <span className="font-semibold">{r.label}</span>
                    <span className="text-xs text-[var(--dim)]">{r.metric}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {trackRanks.length > 0 && (
            <div className="mt-4">
              <h4 className="text-xs font-bold uppercase tracking-wider text-[var(--dim)]">{tr("Tracks")}</h4>
              <ul className="mt-2 space-y-2">
                {trackRanks.map((r) => (
                  <li key={`${r.track.id}-${r.label}`} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 px-3 py-2 text-sm">
                    <span className="font-display text-base text-[var(--accent)]">#{r.rank}</span>
                    <button type="button" onClick={onOpenSongs} className="min-w-0 break-words text-left font-semibold text-[var(--accent)]">{r.track.title}</button>
                    <span className="text-xs text-[var(--dim)]">{r.label} · {r.metric}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </div>
  );
}

// Founder gift door (White, 2026-12-21): on any artist's profile the
// founder can hand that artist a free month — hosting, Artist
// Premium, or Host Premium — and take it back from the same door.
// A fourth gift (White, 2026-12-22) blesses the artist with Custom
// Requests access for a month: not a premium, no drops — it only
// opens the custom-photo door while it runs.
// One tap each way: giving is reversible, and taking back just
// reverses the gift, so neither side needs a confirm. Only the
// founder ever sees this section, and never on his own profile.
function FounderGiftSection({ data, artist }: { data: Platform; artist: Artist }) {
  const queryClient = useQueryClient();
  const [error, setError] = useState("");
  const invalidate = () => void queryClient.invalidateQueries({ queryKey: ["platform"] });
  const give = useMutation({
    mutationFn: (kind: "host" | "artist_premium" | "host_premium" | "custom") => api.grantGift({ artistId: artist.id, kind }),
    onSuccess: () => { setError(""); invalidate(); },
    onError: (e) => setError(e instanceof Error ? tr(e.message) : tr("Couldn't give that gift.")),
  });
  const takeBack = useMutation({
    mutationFn: (kind: "host" | "artist_premium" | "host_premium" | "custom") => api.revokeGift({ artistId: artist.id, kind }),
    onSuccess: () => { setError(""); invalidate(); },
    onError: (e) => setError(e instanceof Error ? tr(e.message) : tr("Couldn't take that gift back.")),
  });
  const gifts = data.founderGrants.filter((g) => g.artistId === artist.id);
  const rows: { kind: "host" | "artist_premium" | "host_premium" | "custom"; giveLabel: string; held: boolean }[] = [
    { kind: "host", giveLabel: tr("Give a free host month"), held: artist.isHost },
    { kind: "artist_premium", giveLabel: tr("Give Artist Premium — free month"), held: artist.isArtistPremium },
    { kind: "host_premium", giveLabel: tr("Give Host Premium — free month"), held: artist.isHostPremium },
    // Custom Requests access has no paid door to already hold —
    // "held" is only ever the live gift itself, which the row's
    // gift lookup renders as Gifted-until / Take back.
    { kind: "custom", giveLabel: tr("Give Custom Requests access — free month"), held: false },
  ];
  return (
    <div className="mt-4 p-4">
      <h3 className="font-display text-base">{tr("FOUNDER — GIVE A GIFT")}</h3>
      <p className="mt-1 max-w-2xl text-sm text-[#cfcfd4]">{tr("A free month, on you — no charge, no Stripe. It runs one month from the tap, and you can take it back anytime. Only you see this door.")}</p>
      <ul className="mt-3 space-y-2">
        {rows.map((row) => {
          const gift = gifts.find((g) => g.kind === row.kind && g.live) ?? null;
          return (
            <li key={row.kind} className="flex flex-wrap items-center gap-2">
              {gift ? (
                <>
                  <span className="text-sm font-semibold">{tr("Gifted until {a}", { a: new Date(gift.endsAt).toLocaleDateString(currentLocale(), { month: "long", day: "numeric", year: "numeric" }) })}</span>
                  <button
                    type="button"
                    disabled={takeBack.isPending}
                    onClick={() => takeBack.mutate(row.kind)}
                    className="inline-flex min-h-11 items-center px-3 py-2 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2 disabled:opacity-50"
                  >
                    {takeBack.isPending ? tr("Taking back…") : tr("Take back")}
                  </button>
                </>
              ) : row.held ? (
                <span className="inline-flex min-h-11 items-center text-sm text-[var(--dim)]">{tr("They already have it")}</span>
              ) : (
                <button
                  type="button"
                  disabled={give.isPending}
                  onClick={() => give.mutate(row.kind)}
                  className="inline-flex min-h-11 items-center gap-1 px-3 py-2 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2 disabled:opacity-50"
                >
                  <Gift size={16} /> {give.isPending ? tr("Giving…") : row.giveLabel}
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {error && <p role="alert" className="mt-2 text-sm text-[var(--accent)]">{error}</p>}
    </div>
  );
}

// The profile's Print Shop section (White, 2026-12-22): shown only
// while the profile owner's store is active (the payload serves
// storeUrl only then). It carries ONE thing: the artist's own print
// store door. The custom-photo option is NOT here — it lives on the
// Custom Requests section (see below), which exists only on the
// founder's profile and on profiles he blessed with a "custom"
// founder grant.
function ArtistPrintShopSection({ artist }: { artist: Artist }) {
  return (
    <div className="mt-4">
      <h3 className="font-display text-lg">{tr("PRINT SHOP")}</h3>
      <p className="mt-3">
        <a href={artist.storeUrl ?? undefined} target="_blank" rel="noopener" className="inline-flex min-h-11 items-center gap-2 px-1 py-2 font-bold text-[var(--accent)] underline underline-offset-4 decoration-2">
          <Shirt size={16} /> {tr("Visit {a}'s Print Store", { a: artist.name })}
        </a>
      </p>
    </div>
  );
}

// The Custom Requests section (White, 2026-12-22): the standing
// service door — a public profile section that exists on the
// founder's profile, and on any artist's profile he blessed with
// a live "custom" founder grant (ProfileView only adds the tab
// when artist.customRequests, and this render is gated the same
// way). Two faces: visitors and guests get YOUR MERCH, YOUR
// PHOTO — send the artist a photo and they build it on merch in
// their own store at their price — while the artist's own view of
// the section is the inbox of photos that arrived. The send form
// only opens while the artist's store is active (door live + link
// saved — the payload serves storeUrl only then, and
// sendCustomPhoto enforces the same server-side); until then the
// section says so in one plain line.
function CustomRequestsSection({ artist, isOwner }: { artist: Artist; isOwner: boolean }) {
  const [senderName, setSenderName] = useState("");
  const [note, setNote] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");
  const send = useMutation({
    mutationFn: async () => {
      if (!file) throw new Error(tr("Pick a photo first."));
      const encoded = await fileToBase64(file);
      return api.sendCustomPhoto({ artistId: artist.id, senderName: senderName.trim(), note: note.trim(), file: encoded });
    },
    onSuccess: () => {
      setSent(true);
      setError("");
      setFile(null);
      setNote("");
    },
    onError: (e) => setError(e instanceof Error ? tr(e.message) : tr("That photo didn't send — try again.")),
  });
  const inputCls = "w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]";
  return (
    <div className="mt-4">
      <h3 className="font-display text-lg">{tr("CUSTOM REQUESTS")}</h3>
      {isOwner ? (
        <CustomPhotoInbox artist={artist} />
      ) : artist.storeUrl ? (
        <>
          <h4 className="font-display mt-6 text-base">{tr("YOUR MERCH, YOUR PHOTO")}</h4>
          <p className="mt-1 max-w-2xl text-sm text-[#cfcfd4]">{tr("Send {a} a photo and they'll build it on merch in their own store, at their price.", { a: artist.name })}</p>
          {sent ? (
            <p role="status" className="mt-3 text-sm font-semibold text-[#e8d9cf]">{tr("Sent — {a} has your photo now. They'll take it from here.", { a: artist.name })}</p>
          ) : (
            <div className="mt-3 max-w-xl space-y-3">
              <label className="inline-flex min-h-11 cursor-pointer items-center px-1 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2">
                {file ? tr("Photo picked: {a}", { a: file.name }) : tr("Pick a photo")}
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  className="sr-only"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = "";
                    if (f) setFile(f);
                  }}
                />
              </label>
              <input {...FIELDS.sendCustomPhoto.senderName} value={senderName} onChange={(e) => setSenderName(e.target.value)} placeholder={tr("Your name (optional)")} className={inputCls} />
              <input {...FIELDS.sendCustomPhoto.note} value={note} onChange={(e) => setNote(e.target.value)} placeholder={tr("Short note (optional)")} className={inputCls} />
              {error && <p role="alert" className="text-sm text-[var(--accent)]">{error}</p>}
              <button
                type="button"
                disabled={!file || send.isPending}
                onClick={() => send.mutate()}
                className="inline-flex min-h-11 items-center px-4 py-2 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2 disabled:opacity-50"
              >
                {send.isPending ? tr("Sending…") : tr("Send photo")}
              </button>
            </div>
          )}
        </>
      ) : (
        <p className="mt-3 text-sm text-[var(--dim)]">{tr("Custom requests open when {a}'s store is live.", { a: artist.name })}</p>
      )}
    </div>
  );
}

function ProfileView({
  data,
  focusArtistId,
  highlightTrackId,
  viewer,
  onNeedLogin,
  onGoSignup,
  listenerName,
  voterKey,
  onListenerNameChange,
  onPlay,
  currentId,
  playing,
  onBoost,
  onReport,
  onBuy,
  onPlayTrack,
  savedTrackIds,
  queuedTrackIds,
  onOpenPlaylists,
  onOpenArtist,
  onMessage,
  onGoLive,
  onGoUpload,
  onBack,
  onProfileDeleted,
  onOpenListenerProfile,
  initialTab,
  initialTabNonce,
}: {
  data: Platform;
  focusArtistId: number | null;
  highlightTrackId: number | null;
  viewer: Viewer | null;
  onNeedLogin: () => void;
  onGoSignup: () => void;
  listenerName: string;
  voterKey: string;
  onListenerNameChange: (n: string) => void;
  onPlay: (track: Track) => void;
  currentId: number | null;
  playing: boolean;
  onBoost: (track: Track) => void;
  onReport: (track: Track) => void;
  onBuy: (p: ShopProduct) => void;
  onPlayTrack: (trackId: number) => void;
  savedTrackIds: Set<number>;
  queuedTrackIds: Set<number>;
  onOpenPlaylists: (track: Track) => void;
  onOpenArtist: (artistId: number) => void;
  onMessage: (artistId: number) => void;
  onGoLive: () => void;
  onGoUpload: () => void;
  onBack: () => void;
  onProfileDeleted: () => void;
  onOpenListenerProfile: (listener: ListenerAccount) => void;
  initialTab?: ProfileTab | null;
  initialTabNonce?: number;
}) {
  const queryClient = useQueryClient();
  const artists = data.artists;
  const tracks = data.tracks;
  const liveSessions = data.liveSessions;
  const [editingId, setEditingId] = useState<number | null>(null);
  const [expandedTrackId, setExpandedTrackId] = useState<number | null>(null);
  // Songs open by default — the music shows the moment a profile does.
  // A caller can still ask for another section up front (menu shortcuts).
  const [activeTab, setActiveTab] = useState<ProfileTab | null>(initialTab ?? "songs");
  // Banner collapse (White, 2026-12-21): a banner URL whose image
  // cannot load must not leave a big empty banner block on the
  // profile — the header falls back to its natural height. Keyed by
  // URL, so a replacement banner gets its own chance to load.
  const [deadBannerUrl, setDeadBannerUrl] = useState<string | null>(null);
  const openProfileTab = (t: ProfileTab) => { setEditingId(null); setActiveTab(t); };
  const [studioEditTrackId, setStudioEditTrackId] = useState<number | null>(null);
  const [claimError, setClaimError] = useState("");
  const claim = useMutation({
    mutationFn: (artistId: number) => api.claimArtistProfile({ artistId }),
    onSuccess: () => {
      setClaimError("");
      void queryClient.invalidateQueries({ queryKey: ["platform"] });
    },
    onError: (e) => setClaimError(e instanceof Error ? tr(e.message) : tr("Couldn't claim that profile.")),
  });
  const [inviteError, setInviteError] = useState("");
  const inviteToHost = useMutation({
    mutationFn: (artistId: number) => api.inviteToHost({ artistId }),
    onSuccess: () => {
      setInviteError("");
      void queryClient.invalidateQueries({ queryKey: ["platform"] });
    },
    onError: (e) => setInviteError(e instanceof Error ? tr(e.message) : tr("Couldn't send that invite.")),
  });
  const dismissInvite = useMutation({
    mutationFn: (inviteId: number) => api.dismissHostInvite({ inviteId }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["platform"] }),
  });

  // Which profile this page shows: the one asked for, or the logged-in
  // artist's own when they open "My profile" without one yet. A stale id
  // (profile removed meanwhile) falls back to the viewer's own profile.
  const effectiveId = focusArtistId ?? viewer?.artistId ?? null;
  let artist = effectiveId != null ? artists.find((a) => a.id === effectiveId) ?? null : null;
  if (!artist && viewer?.artistId != null) artist = artists.find((a) => a.id === viewer.artistId) ?? null;

  // A different profile — or a menu shortcut asking for a section —
  // starts on Songs unless a tab was requested.
  useEffect(() => { setActiveTab(initialTab ?? "songs"); }, [effectiveId, initialTab, initialTabNonce]);

  // A /track/<id> link lands here with that track highlighted; bring it
  // into view once Songs is showing. Playback stays a tap away — a
  // pasted link never starts sound on its own.
  useEffect(() => {
    if (highlightTrackId == null || activeTab !== "songs") return;
    const t = window.setTimeout(() => {
      document
        .getElementById(`majik-track-${highlightTrackId}`)
        ?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 80);
    return () => window.clearTimeout(t);
  }, [highlightTrackId, activeTab, effectiveId]);

  // Opening a section (Studio/Upload, Stats, …) brings it into view
  // below the sticky header + sub-tab bar instead of leaving it below
  // the fold. The default Songs landing stays at the profile top; a
  // specifically requested section scrolls on arrival too.
  // Publish the sticky sub-tab bar's height (it wraps to 2-3 rows for
  // owners) so section scroll offsets clear it exactly.
  useLayoutEffect(() => {
    const el = document.getElementById("profile-subtabs");
    if (!el) return;
    const publish = () =>
      document.documentElement.style.setProperty("--profile-tabs-h", `${el.offsetHeight}px`);
    publish();
    const ro = new ResizeObserver(publish);
    ro.observe(el);
    return () => { ro.disconnect(); };
  }, []);
  useEffect(() => () => { document.documentElement.style.removeProperty("--profile-tabs-h"); }, []);
  const sectionScrollInitRef = useRef(true);
  const sectionScrollProfileRef = useRef<number | null>(null);
  useEffect(() => {
    if (activeTab == null) return;
    const first = sectionScrollInitRef.current;
    sectionScrollInitRef.current = false;
    const profileChanged = sectionScrollProfileRef.current !== effectiveId;
    sectionScrollProfileRef.current = effectiveId;
    // Landing on a profile (first mount or a different artist) stays at
    // the top unless a specific section was asked for.
    if ((first || profileChanged) && (initialTab == null || initialTab === "songs")) return;
    if (highlightTrackId != null && activeTab === "songs") return;
    // Studio lands ON the upload form itself, not the profile top with
    // the form below the fold (2026-12-16 detailed check). Retry once
    // after layout settles (banner/avatar images can shift the page).
    const targetId = activeTab === "studio" && studioEditTrackId != null ? `track-edit-${studioEditTrackId}` : activeTab === "studio" ? "upload-track-form" : "profile-section";
    const scroll = () => document.getElementById(targetId)?.scrollIntoView({ behavior: "auto", block: "start" });
    const t = window.setTimeout(scroll, 60);
    const t2 = window.setTimeout(scroll, 350);
    return () => { window.clearTimeout(t); window.clearTimeout(t2); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, effectiveId, initialTabNonce]);

  if (!artist) {
    if (!viewer) {
      // A guest tapping Profile gets the invitation, not a login wall:
      // joining creates their profile on the spot.
      return (
        <section aria-label={tr("Your profile")} className="pt-4">
          <h2 className="font-display text-xl">{tr("YOUR PROFILE")}</h2>
          <p className="mt-2 max-w-2xl text-sm text-[#cfcfd4]">{tr("Joining is free, and your profile is created the moment you sign up — your songs, your shop and your station all live on it. Uploads are free with a premium, and your music stays yours: leave anytime and everything goes with you.")}</p>
          <p className="mt-2 max-w-2xl text-sm text-[#cfcfd4]">{tr("Just here to listen? Listening stays free for everybody — no account needed.")}</p>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <button type="button" onClick={onGoSignup} className="inline-flex items-center gap-2 px-4 py-2.5 font-bold text-[var(--accent)] underline underline-offset-4 decoration-2">
              <UserPlus size={17} />  {tr("Create my free profile")}</button>
            <button type="button" onClick={onNeedLogin} className="inline-flex items-center gap-2 px-4 py-2.5 font-semibold">
              <LogIn size={17} />  {tr("Log in")}</button>
          </div>
          <p className="mt-3 text-[13px] text-[var(--dim)]">{tr("Already have an account?")} {tr("Log in and your profile is right here.")}</p>
        </section>
      );
    }
    return (
      <section aria-label={tr("Create your profile")} className="pt-4">
        <button type="button" onClick={onBack} className="inline-flex items-center gap-1 whitespace-nowrap px-3 py-1.5 text-xs font-bold text-[var(--dim)]">
          {tr("← Back")}</button>
        <h2 className="font-display mt-3 text-xl">{tr("CREATE YOUR PROFILE")}</h2>
        <p className="mt-2 max-w-2xl text-sm text-[#cfcfd4]">{tr("You need an artist profile before you can upload, sell, or host — create yours here and everything lives on it.")}</p>
        <ArtistCreateForm onDone={() => {}} />
      </section>
    );
  }

  const isOwnProfile = viewer?.artistId === artist.id;
  // Host invites: the founder's payload carries every invite, an
  // artist's carries only their own — so this one lookup serves both
  // the founder's button state and the invited artist's card.
  const viewerIsFounder = viewer?.artistId != null && artists.some((a) => a.id === viewer.artistId && a.isFounder);
  const pendingInvite = data.hostInvites.find((i) => i.artistId === artist.id && i.status === "pending") ?? null;
  const founderName = artists.find((a) => a.isFounder)?.name ?? "White Majik";
  const pendingReports =
    data.reports.filter((r) => r.status === "pending").length +
    data.communityReports.filter((r) => r.status === "pending").length;
  const ownTracks = tracks.filter((t) => t.artistId === artist.id);
  // Pimp My Room Featured Song: a confirmed setup (served only while
  // Artist Premium is active) can pin one of the artist's own tracks
  // at the top of Songs. It never starts on its own — it plays only
  // when a visitor taps play, through the standard player.
  const featuredTrack =
    artist.pimpProfile?.profileSongTrackId != null
      ? ownTracks.find((t) => t.id === artist.pimpProfile!.profileSongTrackId) ?? null
      : null;
  const viewerTracks = tracks.filter((t) => t.artistId === viewer?.artistId);
  // Every host is listed in Submit, including hosts who are offline and
  // not taking submissions. Only accepting stations can be picked; the
  // rest stay visible with their status instead of disappearing and
  // leaving the viewer's own station looking like the only host.
  const allHosts = data.artists.filter((a) => a.isHost);
  // Buttons for the sections on this profile — owner-only buttons only
  // exist for the owner; visitors get Songs, Shop, About, Photos,
  // Trophies and Charts, plus Submit a track when this host takes
  // submissions. Songs is the section that shows first.
  const profileTabs: { id: ProfileTab; label: string; icon: ReactNode; badge?: number; badgeLabel?: string; owner?: boolean }[] = [
    { id: "songs", label: tr("Songs"), icon: <ListMusic size={16} /> },
    { id: "shop", label: tr("Shop"), icon: <ShoppingBag size={16} /> },
    { id: "about", label: tr("About"), icon: <User size={16} /> },
    { id: "photos", label: tr("Photos"), icon: <Camera size={16} />, badge: artist.photos.length, badgeLabel: countLabel(artist.photos.length, "{a} picture", "{a} pictures") },
    // Reel Shelf (moved here by White, 2027-01-01): an artist's
    // reels live under their own Reel Shelf tab, never under
    // Photos. The tab stands for every viewer — the shelf is a
    // display surface; the owner's plan tools ride inside it.
    { id: "shelf", label: tr("Reel Shelf"), icon: <Video size={16} /> },
    { id: "trophies", label: tr("Trophies"), icon: <Trophy size={16} />, badge: artist.badges.length + artist.crowns.length, badgeLabel: tr("{a} earned", { a: artist.badges.length + artist.crowns.length }) },
    { id: "charts", label: tr("Charts"), icon: <TrendingUp size={16} /> },
  ];
  // A confirmed Pimp My Room profile setup can reorder the visitor
  // sections — the member's own pick, served only while their
  // Artist Premium is active. Sections they didn't rank keep the
  // house order, after the ranked ones.
  if (artist.pimpProfile && artist.pimpProfile.sectionOrder.length > 0) {
    const rank = new Map(artist.pimpProfile.sectionOrder.map((id, i) => [id, i]));
    profileTabs.sort((a, b) => (rank.get(a.id) ?? 100) - (rank.get(b.id) ?? 100));
  }
  // Submit is always on the tab row — when no station is taking
  // submissions the tab says so plainly instead of disappearing.
  profileTabs.push({ id: "submit", label: tr("Submit"), icon: <ListPlus size={16} /> });
  // My House (White, 2027-01-01): every host's profile carries the
  // house tab — visitors need it to read the pitch and join, the
  // host needs it to run the house. Non-hosts never grow the tab.
  if (artist.isHost || artist.isFounder) {
    profileTabs.push({ id: "house", label: tr("My House"), icon: <Home size={16} /> });
  }
  // Custom Requests (White, 2026-12-22): the founder's standing
  // service door — a public section where visitors send the artist
  // a photo for custom merch and the artist reads the inbox of what
  // arrived. The build-for-you custom service is the founder's
  // alone on the platform, except artists he blesses with a
  // "custom" founder grant: the payload's customRequests flag is
  // true for exactly those profiles (founder, or a live blessing),
  // and the tab shows whether or not the artist's store is active
  // yet.
  if (artist.customRequests) {
    profileTabs.push({ id: "custom", label: tr("Custom Requests"), icon: <ImagePlus size={16} /> });
  }
  // The Pimp My Room tab label is the confirm flip (White's touch):
  // "Pimped Out" only while a confirmed live setup stands, holds at
  // least one set piece, and has no unconfirmed edits waiting. An
  // empty room — nothing confirmed, or a confirmed-but-empty setup —
  // is still "Pimp My Room", and any edit brings "Pimp My Room" back
  // until the member confirms again. Server-computed from the draft
  // vs the live snapshots in myPimpRoom.
  const pimpRoomState = data.myPimpRoom;
  const pimpAnyDirty = !!pimpRoomState && (pimpRoomState.profile.dirty || pimpRoomState.station.dirty);
  const pimpAnyConfirmedClean =
    !!pimpRoomState &&
    ((pimpRoomState.profile.confirmed && !pimpRoomState.profile.dirty && pimpRoomState.profile.liveHasContent) ||
      (pimpRoomState.station.confirmed && !pimpRoomState.station.dirty && pimpRoomState.station.liveHasContent));
  const pimpTabLabel = pimpAnyConfirmedClean && !pimpAnyDirty ? tr("Pimped Out") : tr("Pimp My Room");
  // Custom merch store door (White, 2026-12-22): the owner's Print
  // Store tool tab exists only while the door is live for them —
  // the same legs the server gate in setStoreLink reads: either
  // premium, a Basic host plan, a live founder host gift, or the
  // founder himself (whose premiums are comped). Free artists never
  // see the tab; the server refuses them regardless.
  const storeDoorLive =
    data.myPremium?.founderComp === true ||
    data.myPremium?.artistPremiumActive === true ||
    data.myPremium?.hostPremiumActive === true ||
    data.hostSubscriptions.some((s) => s.status !== "cancelled") ||
    data.founderGrants.some((g) => g.artistId === artist.id && g.kind === "host" && g.live);
  if (isOwnProfile) {
    profileTabs.push(
      { id: "studio", label: tr("Studio"), icon: <Upload size={16} />, owner: true },
      { id: "editsongs", label: tr("Edit Songs"), icon: <Pencil size={16} />, owner: true },
      { id: "tips", label: tr("Tips"), icon: <BadgeDollarSign size={16} />, owner: true },
      { id: "stats", label: tr("Stats"), icon: <BarChart3 size={16} />, owner: true },
      { id: "host", label: tr("Host"), icon: <RadioTower size={16} />, owner: true },
      { id: "pimp", label: pimpTabLabel, icon: <Sparkles size={16} />, owner: true },
    );
    if (storeDoorLive) {
      profileTabs.push({ id: "printstore", label: tr("Print Store"), icon: <Shirt size={16} />, owner: true });
    }
    if (artist.isHost || artist.isFounder) {
      profileTabs.push({ id: "shows", label: tr("Shows"), icon: <ListOrdered size={16} />, owner: true });
    }
  }
  if (isOwnProfile && artist.isFounder) {
    profileTabs.push({ id: "review", label: tr("Review"), icon: <Flag size={16} />, badge: pendingReports, badgeLabel: countLabel(pendingReports, "{a} report waiting", "{a} reports waiting"), owner: true });
  }

  // "Finish your profile" checklist — owner only, gone once all three
  // are done. Photo and bio open the edit form; the song row goes to
  // the Studio upload form.
  const openEditProfile = () => {
    setEditingId(artist.id);
    window.setTimeout(() => {
      document.getElementById("edit-profile-form")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 80);
  };
  const checklist = [
    { key: "photo", label: tr("Add a profile photo"), done: !!artist.avatarUrl, onTap: openEditProfile },
    { key: "bio", label: tr("Add a bio"), done: artist.bio.trim().length > 0, onTap: openEditProfile },
    { key: "song", label: tr("Upload your first song"), done: ownTracks.length > 0, onTap: () => setActiveTab("studio") },
  ];
  const checklistDone = checklist.filter((c) => c.done).length;
  const showChecklist = isOwnProfile && checklistDone < checklist.length;

  // Pimp My Room dresses the WHOLE profile view, not just the header
  // card (White, 2026-12-21: his Songs section stayed platform orange
  // because the loud build scoped everything to the header article).
  // The confirmed setup's backdrop (light readability wash, 0.45 →
  // 0.72) and accent (scoped as --accent) ride THIS section — the
  // root that wraps the header article, the profile tab bar, the
  // tools row and every section below — so every var(--accent)
  // consumer in the view wears the member's color and the sections
  // sit on their art. Containment is structural: the style lives on
  // this section's inline style only, ProfileView renders only while
  // a profile is on screen, and the site header, the player bar and
  // the dialogs all render OUTSIDE ProfileView in the App root, so
  // none of them can inherit it. No setup = no style = the standard
  // look, byte-identical to before.
  const pimpViewStyle = (artist.pimpProfile && (artist.pimpProfile.backgroundUrl || artist.pimpProfile.accentColor)
    ? {
        ...(artist.pimpProfile.backgroundUrl
          ? { backgroundImage: `linear-gradient(rgba(10,6,18,0.45), rgba(10,6,18,0.72)), url(${JSON.stringify(artist.pimpProfile.backgroundUrl)})`, backgroundSize: "cover", backgroundPosition: "center" }
          : {}),
        ...(artist.pimpProfile.accentColor ? { "--accent": artist.pimpProfile.accentColor } : {}),
      }
    : undefined) as CSSProperties | undefined;

  return (
    <section aria-label={tr("{a} — profile", { a: artist.name })} className="pt-4" style={pimpViewStyle}>
      <button type="button" onClick={onBack} className="inline-flex items-center gap-1 whitespace-nowrap px-3 py-1.5 text-xs font-bold text-[var(--dim)]">
        {tr("← Back")}</button>

      <div className="mt-4 space-y-4">
        {[artist].map((artist) => {
          // Stats are private: only the logged-in account that owns this
          // profile sees them. Everyone else sees the profile without the
          // stats line — the numbers never even reach their browser.
          const isOwnProfile = viewer?.artistId === artist.id;
          const canClaim = viewer != null && viewer.artistId == null && viewer.displayName.trim().toLowerCase() === artist.name.trim().toLowerCase();
          // Pimp My Room: a confirmed profile setup (served only
          // while Artist Premium is active) dresses this header —
          // their banner art up top, their accent on their name,
          // their decals under the header. The backdrop and the
          // --accent scope itself ride the profile VIEW root above
          // (pimpViewStyle on the section), so the whole page wears
          // the setup; this article carries NO background or accent
          // of its own — a second wash here would re-bury the art
          // the section already paints behind it.
          const pimpP = artist.pimpProfile;
          const headerBannerUrl = pimpP?.bannerUrl ?? artist.bannerUrl;
          // No banner art (or a banner image that fails to load) =
          // no banner block at all; the header sits at natural height.
          const showBanner = headerBannerUrl != null && deadBannerUrl !== headerBannerUrl;
          return (
            <article
              key={artist.id}
              className="scroll-mt-[calc(var(--app-header-h,8.625rem)+var(--profile-tabs-h,3.75rem)+1rem)] overflow-hidden pt-2"
            >
              {showBanner && (
                <div className={`relative w-full overflow-hidden ${pimpP?.bannerUrl ? "h-32 sm:h-44" : "h-20 sm:h-24"}`}>
                  <img src={headerBannerUrl} alt="" aria-hidden="true" className="absolute inset-0 h-full w-full scale-110 object-cover blur-xl brightness-50" onError={() => setDeadBannerUrl(headerBannerUrl)} />
                  <img src={headerBannerUrl} alt="" className="relative h-full w-full object-cover object-[50%_35%]" onError={() => setDeadBannerUrl(headerBannerUrl)} />
                  <button
                    type="button"
                    aria-label={tr("See {a}'s banner full size", { a: artist.name })}
                    onClick={() => openMedia([{ kind: "image", src: headerBannerUrl, label: tr("{a}'s banner", { a: artist.name }), targetType: "photo", targetKey: `artist:${artist.id}:banner`, ownerArtistId: artist.id }])}
                    className="absolute inset-0 z-10 h-full w-full cursor-pointer"
                  />
                </div>
              )}
              <div className="p-4">
              <div className="flex items-start gap-3">
                <button
                  type="button"
                  aria-label={tr("See {a}'s profile photo full size", { a: artist.name })}
                  onClick={() => {
                    if (artist.avatarUrl) {
                      openMedia([{ kind: "image", src: artist.avatarUrl, label: tr("{a}'s profile photo", { a: artist.name }), targetType: "photo", targetKey: `artist:${artist.id}:profile`, ownerArtistId: artist.id }]);
                    }
                  }}
                  className={`relative z-10 block shrink-0 ${showBanner ? "-mt-12 h-20 w-20" : "h-16 w-16"} ${artist.avatarUrl ? "cursor-pointer" : "cursor-default"}`}
                >
                  <img src={artist.avatarUrl ?? defaultAvatar} alt="" className={pimpP?.profileFrameUrl ? "absolute inset-0 m-auto h-[76%] w-[76%] rounded-full object-cover" : "h-full w-full rounded-full object-cover"} />
                  {pimpP?.profileFrameUrl && (
                    <img src={pimpP.profileFrameUrl} alt="" aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full object-fill" />
                  )}
                </button>
                <div className="min-w-0 flex-1">
                  <h3 className="font-display scroll-mt-[calc(var(--app-header-h,8.625rem)+var(--profile-tabs-h,3.75rem)+1.5rem)] break-words pt-2 text-lg leading-tight" style={pimpNameStyleProps(pimpP?.nameStyle) ?? (pimpP?.accentColor ? { color: pimpP.accentColor } : undefined)}>{artist.name}<VerifiedMark artist={artist} size={18} /></h3>
                  {(artist.crowns.length > 0 || artist.isFounder || artist.isHost || artist.hottestOfWeek) && (
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1.5">
                      {artist.hottestOfWeek && <><span className="word-gaps inline-flex items-center gap-1 break-words  text-[11px] font-bold leading-4 text-[var(--accent)]"><Flame size={11} className="shrink-0" /> {tr("HOTTEST OF THE WEEK")}</span>{" "}</>}
                      {artist.crowns.length > 0 && <><span className="word-gaps inline-flex items-center gap-1 break-words  text-[11px] font-bold leading-4 text-[var(--accent)]"><Crown size={11} className="shrink-0" /> {tr("{a} CHAMPION", { a: artist.crowns.map((c) => tr(c.genre).toUpperCase()).join(" · ") })}</span>{" "}</>}
                      {artist.isFounder && <>{" "}<span className="inline-flex items-center whitespace-nowrap  text-[11px] font-bold leading-4 text-[var(--accent)]">{tr("FOUNDER")}</span></>}
                      {artist.isHost && <>{" "}<span className="inline-flex items-center whitespace-nowrap  text-[11px] font-bold leading-4 text-[var(--accent)]">{tr("HOST")}</span></>}
                    </div>
                  )}
                  {artist.tagline && <p className="mt-0.5 text-sm font-semibold text-[var(--text)]">{artist.tagline}</p>}
                </div>
              </div>
              {pimpP && pimpP.decalUrls.length > 0 && (
                <div className="mt-3 flex flex-wrap items-center gap-2" aria-label={tr("{a}'s graphics", { a: artist.name })}>
                  {pimpP.decalUrls.map((url, i) => (
                    <button
                      key={i}
                      type="button"
                      aria-label={tr("See {a}'s graphic {b} full size", { a: artist.name, b: i + 1 })}
                      onClick={() =>
                        openMedia(
                          pimpP.decalUrls.map((u, j) => ({
                            kind: "image" as const,
                            src: u,
                            label: tr("{a}'s graphic {b}", { a: artist.name, b: j + 1 }),
                            targetType: "photo" as const,
                            targetKey: `artist:${artist.id}:decal:${j}`,
                            ownerArtistId: artist.id,
                          })),
                          i,
                        )
                      }
                      className={`${pimpP.decalUrls.length === 1 ? "max-w-full" : "max-w-[45%]"} cursor-pointer`}
                    >
                      <img src={url} alt="" className="max-h-32 w-auto object-contain" />
                    </button>
                  ))}
                </div>
              )}
              <div className="mt-3 flex flex-wrap items-start gap-2">
                {!isOwnProfile && <FollowButton artist={artist} listenerName={listenerName} voterKey={voterKey} onListenerNameChange={onListenerNameChange} signedIn={viewer != null} onGoSignup={onGoSignup} onNeedLogin={onNeedLogin} />}
                <ShareLinkButton
                  path={artistPath(artist, artists)}
                  title={artist.name}
                  text={tr("{a} on The Majik Room", { a: artist.name })}
                  label={tr("Share profile")}
                />
                {!isOwnProfile && (
                  <PayDoor payUrl={artist.payUrl} label={<><BadgeDollarSign size={16} className="shrink-0" /> <span className="break-words">{tr("Tip {a}", { a: artist.name })}</span></>} className="inline-flex min-h-11 max-w-full items-center gap-1 break-words px-3 py-2 text-left text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2" />
                )}
                {!isOwnProfile && (
                  <button
                    type="button"
                    onClick={() => { if (viewer) onMessage(artist.id); else onNeedLogin(); }}
                    className="inline-flex min-h-11 shrink-0 items-center gap-1 whitespace-nowrap px-3 py-2 text-sm font-semibold"
                  >
                    <MessageCircle size={16} className="text-[var(--accent)]" /> {tr("Message")}</button>
                )}
                {viewerIsFounder && !isOwnProfile && !artist.isHost && (
                  pendingInvite ? (
                    <span className="inline-flex min-h-11 items-center gap-1 px-3 py-2 text-sm font-semibold text-[var(--dim)]">
                      <RadioTower size={16} /> {tr("Invite sent")}
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => inviteToHost.mutate(artist.id)}
                      disabled={inviteToHost.isPending}
                      className="inline-flex min-h-11 items-center gap-1 px-3 py-2 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2 disabled:opacity-50"
                    >
                      <RadioTower size={16} /> {inviteToHost.isPending ? tr("Sending…") : tr("Invite to host")}
                    </button>
                  )
                )}
                {artist.spotifyUrl && (
                  <a href={streamHref(artist.spotifyUrl)} target="_blank" rel="noreferrer" aria-label={tr("Listen to {a} on Spotify", { a: artist.name })} className="inline-flex items-center gap-1 px-3 py-2 text-sm font-semibold">
                    <Music2 size={16} className="text-[var(--accent)]" /> {tr("Spotify")}</a>
                )}
                {/* Print Shop is an EXTERNAL door in the profile header
                    action row, not a profile section: it opens the
                    artist side of Printify (sign up free / log in to your
                    own Printify account and build your own store) in a
                    new browser tab — NOT the buy-side storefront. It
                    lives in this wrapping row (never in the scrolling
                    subtab row) so it is visible on every artist's profile
                    with no swiping. ARTISTS ONLY: it renders solely for a
                    signed-in artist viewer (viewer?.artistId != null,
                    the same signal used across this file); guests and
                    non-artist viewers never see it. */}
                {viewer?.artistId != null && (
                  <a href="https://printify.com/app/auth/register" target="_blank" rel="noopener" className="inline-flex min-h-11 shrink-0 items-center gap-1 whitespace-nowrap px-3 py-2 text-sm font-semibold">
                    <Shirt size={16} className="text-[var(--accent)]" /> {tr("Print Shop")}</a>
                )}
                {canClaim && (
                  <button
                    type="button"
                    onClick={() => claim.mutate(artist.id)}
                    disabled={claim.isPending}
                    className="inline-flex items-center gap-1 px-3 py-2 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2 disabled:opacity-50"
                  >
                    <UserCheck size={14} /> {claim.isPending ? tr("Claiming…") : tr("Claim this profile")}
                  </button>
                )}
                {isOwnProfile && !artist.isFounder && (
                  <button
                    type="button"
                    onClick={() => { setActiveTab("about"); window.setTimeout(() => document.getElementById("delete-my-profile")?.scrollIntoView({ behavior: "smooth", block: "start" }), 120); }}
                    className="inline-flex min-h-11 items-center gap-1 px-2 py-2 text-sm font-bold text-[#ff5a6e] underline underline-offset-4"
                  >
                    <Trash2 size={14} />  {tr("Delete my profile")}</button>
                )}
                {isOwnProfile && (
                  <button
                    type="button"
                    onClick={() => setEditingId(editingId === artist.id ? null : artist.id)}
                    className="inline-flex items-center gap-1 px-3 py-2 text-sm font-semibold"
                  >
                    <Pencil size={14} />  {tr("Edit profile")}</button>
                )}
              </div>
              {claimError && <p role="alert" className="mt-2 text-sm text-[var(--accent)]">{claimError}</p>}
              {inviteError && <p role="alert" className="mt-2 text-sm text-[var(--accent)]">{inviteError}</p>}
              {editingId === artist.id && (
                <div id="edit-profile-form" className="scroll-mt-[calc(var(--app-header-h,8.625rem)+var(--profile-tabs-h,3.75rem)+0.75rem)]">
                  <ArtistEditForm artist={artist} onDone={() => setEditingId(null)} />
                </div>
              )}
              </div>
            </article>
          );
        })}
      </div>

      {viewerIsFounder && !isOwnProfile && (
        <FounderGiftSection data={data} artist={artist} />
      )}

      {isOwnProfile && pendingInvite && !artist.isHost && (
        <div className="mt-4 p-4">
          <h3 className="font-display text-base">{tr("{a} invited you to become a host", { a: founderName })}</h3>
          <p className="mt-1 max-w-2xl text-sm text-[#cfcfd4]">{tr("Run your own station with Host Premium — $20/month — go live, take submissions, set your own boost prices. Access to go live is granted upon successful payment of the host subscription.")}</p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => openProfileTab("host")}
              className="inline-flex min-h-11 items-center gap-2 px-3 py-2 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2"
            >
              <RadioTower size={16} /> {tr("Become a host")}
            </button>
            <button
              type="button"
              onClick={() => dismissInvite.mutate(pendingInvite.id)}
              disabled={dismissInvite.isPending}
              className="inline-flex min-h-11 items-center gap-2 px-3 py-2 text-sm font-semibold disabled:opacity-50"
            >
              {tr("Not now")}
            </button>
          </div>
        </div>
      )}

      {showChecklist && (
        <div className="mt-4 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-base">{tr("Finish your profile")}</h3>
            <span className="text-xs font-bold text-[var(--dim)]">{tr("{a} of {b} done", { a: checklistDone, b: checklist.length })}</span>
          </div>
          <ul className="mt-2 divide-y divide-[var(--border)]/60">
            {checklist.map((item) => (
              <li key={item.key}>
                <button
                  type="button"
                  onClick={item.onTap}
                  aria-label={item.done ? tr("{a} — done", { a: item.label }) : item.label}
                  className="flex w-full items-center gap-3 py-2.5 text-left"
                >
                  <span className={`flex h-6 w-6 shrink-0 items-center justify-center ${item.done ? " text-[var(--accent)] underline underline-offset-4 decoration-2" : " text-[var(--dim)]"}`}>
                    {item.done ? <Check size={14} /> : <Plus size={14} />}
                  </span>
                  <span className={`min-w-0 flex-1 text-sm font-semibold ${item.done ? "text-[var(--dim)]" : ""}`}>{item.label}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div id="profile-subtabs" role="tablist" aria-label={tr("Profile sections")} className="sticky top-[var(--app-header-h,8.625rem)] z-20 -mx-4 mt-4 border-b border-[var(--border)] bg-[#0d0716] px-4 py-1 sm:-mx-6 sm:px-6">
        {[profileTabs.filter((t) => !t.owner), profileTabs.filter((t) => t.owner)].map((group, gi) =>
          group.length === 0 ? null : (
            <div key={gi} className="flex flex-wrap items-center gap-x-3">
              {gi === 1 && <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--dim)]">{tr("Your tools:")}</span>}
              {group.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  aria-pressed={activeTab === t.id}
                  onClick={() => openProfileTab(t.id)}
                  className={`relative inline-flex min-h-11 shrink-0 items-center gap-1 whitespace-nowrap px-0.5 text-[13px] font-bold ${activeTab === t.id ? "text-[var(--accent)]" : "text-[var(--dim)]"}`}
                >
                  {t.icon}
                  {t.label}
                  {t.badge != null && t.badge > 0 && (
                    <span aria-label={t.badgeLabel ?? tr("{a} waiting", { a: t.badge })} className="text-[11px] font-bold text-[var(--accent)]">{t.badge}</span>
                  )}
                  {activeTab === t.id && <span aria-hidden="true" className="absolute inset-x-0 -bottom-0.5 h-0.5 bg-[var(--accent)]" />}
                </button>
              ))}
              {/* Print Shop is an EXTERNAL door in the visitor sections
                  row, not a profile section: it opens the artist side of
                  Printify (sign up free / log in to your own Printify
                  account and build your own store) in a new browser
                  tab — NOT the buy-side storefront. It wears the subtab
                  buttons' styling in their inactive color and never
                  touches the active profile tab. ARTISTS ONLY: on top of
                  the gi === 0 sections-row guard it renders solely for a
                  signed-in artist viewer (viewer?.artistId != null, the
                  same signal used across this file); guests and
                  non-artist viewers never see it. */}
              {/* When the PROFILE OWNER's store is active (door live +
                  link saved — the payload serves storeUrl only then),
                  this entry is the profile's own Print Shop SECTION
                  instead: a real tab, open to every viewer including
                  guests, carrying the store door. (The custom-photo
                  upload lives on the founder's own Custom Requests
                  section, never here.) It wears the subtab buttons'
                  own styling. */}
              {gi === 0 && artist.storeUrl && (
                <button
                  type="button"
                  aria-pressed={activeTab === "printshop"}
                  onClick={() => openProfileTab("printshop")}
                  className={`relative inline-flex min-h-11 shrink-0 items-center gap-1 whitespace-nowrap px-0.5 text-[13px] font-bold ${activeTab === "printshop" ? "text-[var(--accent)]" : "text-[var(--dim)]"}`}
                >
                  <Shirt size={16} />
                  {tr("Print Shop")}
                  {activeTab === "printshop" && <span aria-hidden="true" className="absolute inset-x-0 -bottom-0.5 h-0.5 bg-[var(--accent)]" />}
                </button>
              )}
              {gi === 0 && !artist.storeUrl && viewer?.artistId != null && (
                <a
                  href="https://printify.com/app/auth/register"
                  target="_blank"
                  rel="noopener"
                  className="relative inline-flex min-h-11 shrink-0 items-center gap-1 whitespace-nowrap px-0.5 text-[13px] font-bold text-[var(--dim)]"
                >
                  <Shirt size={16} />
                  {tr("Print Shop")}
                </a>
              )}
            </div>
          ),
        )}
      </div>
      <div id="profile-section" className="scroll-mt-[calc(var(--app-header-h,8.625rem)+var(--profile-tabs-h,3.75rem)+0.5rem)]" />

      {activeTab === "about" && (
        <div className="mt-4">
          <h3 className="font-display text-lg">{tr("ABOUT")}</h3>
          {artist.isHost && artist.stationName && <p className="mt-2 inline-flex items-center gap-1 text-sm font-semibold text-[var(--accent)]"><Radio size={14} /> {artist.stationName}{artist.usesCustomBoostPricing ? tr(" · host's own boost prices") : ""}</p>}
          {artist.isLive && (
            <p className="mt-2 flex flex-wrap items-center gap-2 text-sm">
              <LiveBadge />
              {artist.liveTitle && <span className="font-semibold text-[var(--text)]">{artist.liveTitle}</span>}
              {liveSessions.some((s) => s.hostArtistId === artist.id) ? <span className="text-[var(--dim)]">{tr("Live right here on the platform — tune in from the Live tab")}</span> : <span className="text-[var(--dim)]">{tr("Streaming now — watch on their channel")}</span>}
            </p>
          )}
          {artist.isHost && (artist.twitchUrl || artist.tiktokUrl || artist.youtubeUrl) && (
            <p className="mt-2 flex flex-wrap items-center gap-2 text-sm text-[var(--dim)]">
              <span className="font-semibold">{tr("Streams:")}</span>
              <StreamLinkButtons artist={artist} showWatchLabel={artist.isLive} />
            </p>
          )}
          {artist.isHost && (
            <p className="mt-2 text-sm text-[var(--dim)]">
              {tr("Boosts on this station:")} {artist.boostTiers.map((t) => `${t.name} ${money(t.amountCents)}`).join(" · ")}
              {artist.usesCustomBoostPricing ? tr(" — set by the host") : tr(" — platform defaults")}
            </p>
          )}
          <p className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-[var(--dim)]">
            {artist.genre && <span className=" font-semibold text-[var(--text)]">{tr(artist.genre)}</span>}
            {artist.location && <span>{artist.location}</span>}
            {artist.website && (
              <a href={websiteHref(artist.website)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold text-[var(--accent)]">
                <Globe size={12} /> {websiteLabel(artist.website)}
              </a>
            )}
          </p>
          {artist.bio ? (
            <p className="mt-3 whitespace-pre-wrap break-words text-sm text-[#cfcfd4]">{artist.bio}</p>
          ) : isOwnProfile ? (
            <p className="mt-3 text-sm text-[var(--dim)]">{tr("No bio yet — hit Edit profile and tell people who you are.")}</p>
          ) : null}
          {artist.followers.length > 0 && <p className="mt-2 break-words text-sm text-[var(--dim)]">{tr("Followed by")} {artist.followers.slice(0, 6).join(", ")}{artist.followerCount > 6 ? tr(" and {a} more", { a: artist.followerCount - 6 }) : ""}</p>}
          {isOwnProfile && !artist.isFounder && (
            <DeleteProfileSection artist={artist} onDeleted={onProfileDeleted} />
          )}
        </div>
      )}

      {activeTab === "photos" && (
        <div className="mt-4">
          <h3 className="font-display text-lg">{tr("PHOTOS")}</h3>
          <ArtistGallery artist={artist} isOwner={isOwnProfile} />
        </div>
      )}

      {activeTab === "trophies" && (
        <div className="mt-4">
          <h3 className="font-display text-lg">{tr("TROPHIES")}</h3>
          <p className="mt-2 max-w-2xl text-sm text-[#cfcfd4]">{tr("Every profile carries its")} <span className="font-bold text-white">{tr("trophy case")}</span> {tr("— earned, never given. Win a Battle of the Songs and the")} <Crown size={14} className="inline align-[-2px] text-[var(--accent)]" /> <span className="font-bold text-white">{tr("crown sits on your profile")}</span> {tr("while you defend it. Hosts earn station trophies from boosts, tune-ins and live sessions. Artists earn trophies and badges from plays, followers, tips, reactions and shop sales — all counted from real platform activity.")}</p>
          <TrophyCase artist={artist} />
        </div>
      )}

      {activeTab === "charts" && (
        <ArtistChartsSection artist={artist} charts={data.charts} ownTracks={ownTracks} onOpenSongs={() => setActiveTab("songs")} isOwner={isOwnProfile} />
      )}

      {activeTab === "printshop" && artist.storeUrl && (
        <ArtistPrintShopSection artist={artist} />
      )}

      {activeTab === "custom" && artist.customRequests && (
        <CustomRequestsSection artist={artist} isOwner={isOwnProfile} />
      )}

      {activeTab === "songs" && (
        <div className="mt-4">
          <h3 className="font-display scroll-mt-[calc(var(--app-header-h,8.625rem)+var(--profile-tabs-h,3.75rem)+1.5rem)] pt-2 text-lg">{tr("SONGS")}</h3>
          {isOwnProfile && (
            <p className="mt-1 text-sm font-semibold text-[#e8d9cf]">
              <Flame size={15} className="mr-1 inline text-[var(--accent)]" />
              {ownTracks.some((t) => !t.profileOnly)
                ? tr("Artist Spotlight Fridays: You're eligible — picked Fridays")
                : tr("Artist Spotlight Fridays: Upload a song to qualify")}
            </p>
          )}
          {featuredTrack && (
            <div className="mt-4">
              <p className="font-display text-sm text-[var(--accent)]">
                <Star size={14} className="mr-1 inline align-[-2px]" />
                {tr("FEATURED SONG")}
              </p>
              <ul className="mt-1 divide-y divide-[var(--border)] border-y border-[var(--border)]">
                <TrackRow
                  track={featuredTrack}
                  comments={data.comments.filter((c) => c.trackId === featuredTrack.id)}
                  listenerName={listenerName}
                  voterKey={voterKey}
                  onListenerNameChange={onListenerNameChange}
                  expanded={expandedTrackId === featuredTrack.id}
                  onToggleComments={() => setExpandedTrackId(expandedTrackId === featuredTrack.id ? null : featuredTrack.id)}
                  isCurrent={featuredTrack.id === currentId}
                  playing={playing && featuredTrack.id === currentId}
                  isSaved={savedTrackIds.has(featuredTrack.id)}
                  isQueued={queuedTrackIds.has(featuredTrack.id)}
                  onPlay={() => onPlay(featuredTrack)}
                  tipPayUrl={artist.payUrl}
                  spotlightPayUrl={data.artists.find((a) => a.isFounder)?.payUrl ?? null}
                  onBoost={() => onBoost(featuredTrack)}
                  onReport={() => onReport(featuredTrack)}
                  onOpenPlaylists={() => onOpenPlaylists(featuredTrack)}
                  onArtist={() => onOpenArtist(featuredTrack.artistId)}
                  highlighted={featuredTrack.id === highlightTrackId}
                  championGenre={data.battles.find((b) => b.champion?.trackId === featuredTrack.id)?.genre}
                  isOwnTrack={isOwnProfile}
                  onChangeCategory={isOwnProfile ? () => { setStudioEditTrackId(featuredTrack.id); openProfileTab("studio"); } : undefined}
                  canModerate={viewer?.artistId === artist.id || (viewer?.artistId != null && data.artists.some((a) => a.id === viewer.artistId && a.isFounder))}
                  signedIn={viewer != null}
                  onGoSignup={onGoSignup}
                />
              </ul>
            </div>
          )}
          {ownTracks.length === 0 ? (
            <>
              <p className="mt-2 text-sm text-[var(--dim)]">{tr("No songs on this profile yet.")}</p>
              {isOwnProfile && (
                <button type="button" onClick={() => setActiveTab("studio")} className="mt-3 inline-flex items-center gap-2 px-4 py-2.5 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2">
                  <Upload size={16} />  {tr("Upload your first song")}</button>
              )}
            </>
          ) : (
            <ul className="mt-3 divide-y divide-[var(--border)]">
              {ownTracks.map((track) => (
                <TrackRow
                  key={track.id}
                  track={track}
                  comments={data.comments.filter((c) => c.trackId === track.id)}
                  listenerName={listenerName}
                  voterKey={voterKey}
                  onListenerNameChange={onListenerNameChange}
                  expanded={expandedTrackId === track.id}
                  onToggleComments={() => setExpandedTrackId(expandedTrackId === track.id ? null : track.id)}
                  isCurrent={track.id === currentId}
                  playing={playing && track.id === currentId}
                  isSaved={savedTrackIds.has(track.id)}
                  isQueued={queuedTrackIds.has(track.id)}
                  onPlay={() => onPlay(track)}
                  tipPayUrl={artist.payUrl}
                  spotlightPayUrl={data.artists.find((a) => a.isFounder)?.payUrl ?? null}
                  onBoost={() => onBoost(track)}
                  onReport={() => onReport(track)}
                  onOpenPlaylists={() => onOpenPlaylists(track)}
                  onArtist={() => onOpenArtist(track.artistId)}
                  highlighted={track.id === highlightTrackId}
                  championGenre={data.battles.find((b) => b.champion?.trackId === track.id)?.genre}
                  isOwnTrack={isOwnProfile}
                  onChangeCategory={isOwnProfile ? () => { setStudioEditTrackId(track.id); openProfileTab("studio"); } : undefined}
                  canModerate={viewer?.artistId === artist.id || (viewer?.artistId != null && data.artists.some((a) => a.id === viewer.artistId && a.isFounder))}
                  signedIn={viewer != null}
                  onGoSignup={onGoSignup}
                />
              ))}
            </ul>
          )}
        </div>
      )}

      {activeTab === "shop" && (
        <ShopManagerSection artist={artist} products={data.shopProducts} orders={data.shopOrders} tracks={data.tracks} shopSplit={data.shopSplit} onBuy={onBuy} onPlayTrack={onPlayTrack} isOwner={isOwnProfile} voterKey={voterKey} />
      )}

      {activeTab === "submit" && isOwnProfile && (
        <>
          <SubmitToHostPanel hosts={allHosts} ownTracks={ownTracks} submitterName={viewer?.displayName ?? ""} sessions={liveSessions} offlineSubmissions={data.offlineSubmissions} viewer={viewer} onNeedLogin={onNeedLogin} onGoSignup={onGoSignup} onUpload={() => setActiveTab("studio")} />
          {(() => {
            const myNames = new Set([viewer?.displayName.trim().toLowerCase(), artist.name.trim().toLowerCase()].filter(Boolean));
            const mineLive = liveSessions.flatMap((session) =>
              session.queue
                .filter((q) => q.isSubmission && myNames.has(q.submittedBy.trim().toLowerCase()))
                .map((q) => ({ key: `live-${session.id}-${q.id}`, hostArtistId: session.hostArtistId, trackId: q.trackId, title: q.trackTitle ?? tr("a track"), station: session.stationName || session.hostName, status: q.isCurrent ? tr("Playing now") : q.played ? tr("Played") : tr("Waiting in the live queue") })),
            );
            // One line per submission: a queued/played offline row is the
            // same submission as its live-queue item above — never list
            // it twice with two different states.
            const mineOffline = data.offlineSubmissions.filter(
              (sub) => myNames.has(sub.submittedBy.trim().toLowerCase()) && !(sub.status !== "pending" && mineLive.some((m) => m.hostArtistId === sub.hostArtistId && m.trackId === sub.trackId)),
            );
            if (mineOffline.length === 0 && mineLive.length === 0) return null;
            return (
              <div className="mt-6">
                <h4 className="font-display text-base">{tr("YOUR SUBMISSIONS")}</h4>
                <ul className="mt-2 space-y-2">
                  {mineLive.map((m) => (
                    <li key={m.key} className="break-words text-sm">
                      <span className="font-semibold">{m.title}</span> <span className="text-[var(--dim)]">→ {m.station} · {m.status}</span>
                    </li>
                  ))}
                  {mineOffline.map((sub) => {
                    const hostArtist = data.artists.find((a) => a.id === sub.hostArtistId);
                    return (
                      <li key={`offline-${sub.id}`} className="break-words text-sm">
                        <span className="font-semibold">{sub.trackTitle ?? tr("a track")}</span>{" "}
                        <span className="text-[var(--dim)]">→ {hostArtist?.stationName || hostArtist?.name || tr("a station")} · {sub.status === "pending" ? tr("Waiting for the host's next live") : sub.status === "queued" ? tr("In the live queue") : sub.status === "played" ? tr("Played") : sub.status}</span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })()}
        </>
      )}

      {activeTab === "submit" && !isOwnProfile && (
        <SubmitToHostPanel hosts={allHosts} initialHostId={artist.id} ownTracks={viewerTracks} submitterName={viewer?.displayName ?? ""} sessions={liveSessions} offlineSubmissions={data.offlineSubmissions} viewer={viewer} onNeedLogin={onNeedLogin} onGoSignup={onGoSignup} onUpload={onGoUpload} />
      )}

      {activeTab === "studio" && isOwnProfile && (
        <UploadTrackForm artist={artist} tracks={ownTracks} battles={data.battles} onPlay={onPlay} currentId={currentId} playing={playing} onViewSongs={() => setActiveTab("songs")} initialEditingTrackId={studioEditTrackId} onEditConsumed={() => setStudioEditTrackId(null)} onGoPremium={() => openProfileTab("pimp")} />
      )}

      {activeTab === "editsongs" && isOwnProfile && (
        <EditSongsSection tracks={ownTracks} />
      )}

      {activeTab === "tips" && isOwnProfile && (
        <>
          <MyMoneyLinkField artist={artist} />
          <TipsReceivedSection artist={artist} tips={data.tips} tipSplit={data.tipSplit} />
        </>
      )}

      {activeTab === "stats" && isOwnProfile && (
        <div className="mt-8">
          <h3 className="font-display text-lg">{tr("YOUR STATS")}</h3>
          <p className="mt-1 text-sm text-[var(--dim)]">{tr("Your money figures below are yours alone. Plays and followers are public on your profile, same as every artist.")}</p>
          <MoneySummary artist={artist} data={data} onOpenTab={setActiveTab} />
          <p className="mt-3 text-sm text-[#cfcfd4]">
            {countLabel(artist.trackCount, "Your {a} song is hosted here — uploads are free with your premium.", "All {a} of your songs are hosted here — uploads are free with your premium.")}{" "}
            {tr("Host Premium ($20/month) is separate: it only pays for running your own live station, never for putting songs up.")}
          </p>
          <p className="mt-3 text-sm text-[#cfcfd4]">
            <span className="font-bold text-white">{tr("Your stats:")}</span>{" "}
            {(() => {
              const parts = [
                countLabel(artist.trackCount, "{a} track", "{a} tracks"),
                countLabel(artist.totalPlays, "{a} play", "{a} plays", { a: artist.totalPlays.toLocaleString(currentLocale()) }),
                countLabel(artist.followerCount, "{a} follower", "{a} followers"),
                `${money(artist.tipsCents)} ${tr("kept from tips")}${artist.tipsGrossCents > 0 ? ` (${money(artist.tipsGrossCents)} ${tr("tipped · platform 10%")} ${money(artist.platformCutFromTipsCents)})` : ""}`,
              ];
              if (artist.isHost && artist.boostCount > 0) {
                parts.push(`${money(artist.boostEarningsCents)} ${tr("kept from")} ${artist.boostCount} ${tr(artist.boostCount === 1 ? "boost" : "boosts")} ${tr("on their station (")}${money(artist.boostsGrossCents)} ${tr("boosted · platform 10%")} ${money(artist.platformCutFromBoostsCents)})`);
              }
              if (artist.shopProductCount > 0) {
                parts.push(`${artist.shopProductCount} ${tr(artist.shopProductCount === 1 ? "shop item" : "shop items")}${artist.shopSalesCount > 0 ? tr(" · {a} kept from shop sales ({b} sold · platform 10% {c})", { a: money(artist.shopEarningsCents), b: money(artist.shopGrossCents), c: money(artist.platformCutFromShopCents) }) : ""}`);
              }
              return parts.join(" · ");
            })()}
          </p>
        </div>
      )}

      {activeTab === "shelf" && (
        <div className="mt-4">
          <h3 className="font-display text-lg">{tr("REEL SHELF")}</h3>
          {/* The owner's shelf plan tools stay owner-only; the
              reels themselves are the shelf's display, open to
              every viewer (White, 2027-01-01: reels live here,
              not under Photos). */}
          {isOwnProfile && (
            <ReelShelfForm artist={artist} shelfPlan={data.reelShelfPlan} subscriptions={data.reelSubscriptions} viewerEmail={viewer?.email} />
          )}
          <ArtistReels artist={artist} data={data} isOwner={isOwnProfile} />
        </div>
      )}

      {activeTab === "host" && isOwnProfile && (
        <HostSection data={data} artist={artist} onGoLive={onGoLive} viewerEmail={viewer?.email} />
      )}

      {activeTab === "house" && (artist.isHost || artist.isFounder) && (
        <MyHouseSection
          artist={artist}
          artists={artists}
          viewer={viewer}
          listenerName={listenerName}
          onListenerNameChange={onListenerNameChange}
          founderName={founderName}
          listenerAccounts={data.listenerAccounts}
          onOpenListenerProfile={onOpenListenerProfile}
        />
      )}

      {activeTab === "pimp" && isOwnProfile && (
        <PimpMyRoomForm
          artist={artist}
          plans={data.premiumPlans}
          subscriptions={data.premiumSubscriptions}
          hostSubscriptions={data.hostSubscriptions}
          myPremium={data.myPremium}
          founderGrants={data.founderGrants}
          myPimpRoom={data.myPimpRoom}
          shelfReels={data.reels.filter((r) => r.artistId === artist.id)}
          spotReels={data.premiumSpotReels}
          mySpots={data.myPremiumSpots}
          ownTracks={ownTracks}
          viewerEmail={viewer?.email}
        />
      )}

      {activeTab === "printstore" && isOwnProfile && storeDoorLive && (
        <PrintStoreTab artist={artist} />
      )}

      {activeTab === "shows" && isOwnProfile && (artist.isHost || artist.isFounder) && (
        <ShowResultsSection artist={artist} />
      )}

      {activeTab === "review" && isOwnProfile && artist.isFounder && (
        <div className="mt-8">
          <ReviewTab reports={data.reports} communityReports={data.communityReports} artists={data.artists} tracks={data.tracks} freeHostMonths={data.freeHostMonths} founderSpotlight={data.founderSpotlight} onPlayTrack={onPlayTrack} tapInTotal={data.tapInTotal} />
        </div>
      )}

      <PlayerClearance />
    </section>
  );
}

// Ownership rule, made real: leave anytime, and everything uploaded is
// automatically and permanently deleted with the profile. Two steps —
// tap Delete, then type the artist name — so nobody loses their house
// to a stray tap. The founder never sees this; the server refuses too.
function DeleteProfileSection({ artist, onDeleted }: { artist: Artist; onDeleted: () => void }) {
  const [confirming, setConfirming] = useState(false);
  const [confirmName, setConfirmName] = useState("");
  const [error, setError] = useState("");
  const remove = useMutation({
    mutationFn: () => api.deleteMyProfile({ confirmName: confirmName.trim() }),
    onSuccess: () => onDeleted(),
    onError: (e) => setError(e instanceof Error ? tr(e.message) : tr("Couldn't delete your profile — try again.")),
  });
  const nameMatches = confirmName.trim().toLowerCase() === artist.name.trim().toLowerCase();
  return (
    <div id="delete-my-profile" className="mt-10 scroll-mt-[calc(var(--app-header-h,8.625rem)+var(--profile-tabs-h,3.75rem)+0.75rem)] border-t border-[var(--border)] pt-5">
      <h3 className="font-display flex items-center gap-2 text-lg">
        <DoorOpen size={18} className="text-[var(--accent)]" /> {tr("YOUR PROFILE, YOUR CALL")}
      </h3>
      <p className="mt-2 text-sm leading-relaxed text-[#e8d9cf]">
        {tr("Leave anytime. Deleting your profile permanently deletes your account and everything you uploaded — every song, photo, and file is automatically deleted from the platform. Nothing of yours stays behind, and it cannot be undone.")}
      </p>
      {!confirming ? (
        <button
          type="button"
          onClick={() => { setConfirming(true); setError(""); }}
          className="mt-3 inline-flex items-center gap-2 px-4 py-2.5 text-sm font-bold text-[var(--accent)]"
        >
          <Trash2 size={16} /> {tr("Delete my profile")}
        </button>
      ) : (
        <div className="mt-3">
          <label htmlFor="delete-profile-confirm" className="text-sm font-semibold">
            {tr("Type your artist name to confirm")}
          </label>
          <input
            id="delete-profile-confirm"
            {...FIELDS.deleteMyProfile.confirmName}
            value={confirmName}
            onChange={(e) => setConfirmName(e.target.value)}
            placeholder={artist.name}
            autoComplete="off"
            className="mt-1.5 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2.5 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]"
          />
          {error && <p role="alert" className="mt-2 text-sm text-[var(--accent)]">{error}</p>}
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={!nameMatches || remove.isPending}
              onClick={() => remove.mutate()}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2 disabled:opacity-50"
            >
              <Trash2 size={16} /> {remove.isPending ? tr("Deleting…") : tr("Permanently delete my profile")}
            </button>
            <button
              type="button"
              disabled={remove.isPending}
              onClick={() => { setConfirming(false); setConfirmName(""); setError(""); }}
              className="px-4 py-2.5 text-sm font-semibold disabled:opacity-50"
            >
              {tr("Keep my profile")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// Show results recap (White's order, 2026-12-15): when a host ends
// live, they see how the show did — real counted numbers only. The same
// card lives on their own profile (Shows tab) with a short history.
// Owner-only end to end: the server refuses anyone else, so the money
// lines never reach a guest's or another artist's browser.
function fmtShowDuration(durationSec: number): string {
  const h = Math.floor(durationSec / 3600);
  const m = Math.floor((durationSec % 3600) / 60);
  if (h > 0) return tr("{a}h {b}m", { a: h, b: m });
  if (m > 0) return tr("{a} min", { a: m });
  return tr("{a} sec", { a: durationSec });
}

function showResultsShareText(results: ShowResults, hostName: string): string {
  const title = results.title.trim();
  const lines = [
    (title
      ? tr("🔥 {a} on The Majik Room — {b} live,", { a: title, b: fmtShowDuration(results.durationSec) })
      : tr("🔥 Live on The Majik Room — {a} live,", { a: fmtShowDuration(results.durationSec) })) +
      " " + countLabel(results.tunedInCount, "{a} tune-in", "{a} tune-ins") +
      ", " + countLabel(results.requestCount, "{a} request", "{a} requests") + ".",
    tr("Thank you to everyone who came home. themajikroom.com"),
    tr("— {a}", { a: hostName }),
  ];
  return lines.join("\n");
}

function ShareResultsButton({ results, hostName }: { results: ShowResults; hostName: string }) {
  const [copied, setCopied] = useState(false);
  const share = async () => {
    const text = showResultsShareText(results, hostName);
    try {
      if (typeof navigator !== "undefined" && "share" in navigator) {
        await navigator.share({ text });
        return;
      }
      throw new Error("no share sheet");
    } catch {
      try {
        await navigator.clipboard.writeText(text);
        setCopied(true);
        window.setTimeout(() => setCopied(false), 2500);
      } catch {
        // Clipboard unavailable — the card itself still shows the numbers.
      }
    }
  };
  return (
    <button
      type="button"
      onClick={() => void share()}
      className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2"
    >
      {copied ? <Check size={16} /> : <Share2 size={16} />}
      {copied ? tr("Copied — paste it anywhere") : tr("Share results")}
    </button>
  );
}

function ShowResultsCard({ results, hostName }: { results: ShowResults; hostName: string }) {
  const keptCents = results.tipsKeptCents + results.boostsKeptCents;
  const stats: { label: string; value: string }[] = [
    { label: tr("Time on air"), value: fmtShowDuration(results.durationSec) },
    // Peak tracking began 2026-12-15; older shows carry 0 = "not
    // tracked", not "nobody listened" — omit rather than show a false 0.
    ...(results.peakListeners > 0
      ? [{ label: tr("Peak listeners"), value: String(results.peakListeners) }]
      : []),
    { label: tr("Tune-ins"), value: String(results.tunedInCount) },
    { label: tr("Chat messages"), value: String(results.chatCount) },
    { label: tr("Song requests"), value: String(results.requestCount) },
    {
      label: tr("Submissions played"),
      value: tr("{a} of {b}", { a: results.submissionsPlayed, b: results.submissionsReceived }),
    },
    { label: tr("Tracks played"), value: String(results.tracksPlayed) },
  ];
  if (results.tipsCount > 0) {
    stats.push({
      label: tr("Tips — you keep 100%"),
      value: tr("{a} kept of {b}", { a: money(results.tipsKeptCents), b: money(results.tipsGrossCents) }),
    });
  }
  if (results.boostsCount > 0) {
    stats.push({
      label: tr("Boosts — you keep 100%"),
      value: tr("{a} kept of {b}", { a: money(results.boostsKeptCents), b: money(results.boostsGrossCents) }),
    });
  }
  return (
    <div>
      <p className="text-sm text-[var(--dim)]">
        {results.title.trim()
          ? tr("“{a}” — {b}", {
              a: results.title.trim(),
              b: new Date(results.startedAt).toLocaleDateString(currentLocale(), { month: "short", day: "numeric", year: "numeric" }),
            })
          : new Date(results.startedAt).toLocaleDateString(currentLocale(), { month: "short", day: "numeric", year: "numeric" })}
      </p>
      <div className="mt-3 grid grid-cols-2 gap-2">
        {stats.map((s) => (
          <div key={s.label} className="px-3 py-2.5">
            <p className="font-display text-lg leading-tight">{s.value}</p>
            <p className="mt-0.5 text-xs font-semibold text-[var(--dim)]">{s.label}</p>
          </div>
        ))}
        {keptCents > 0 && (
          <div className="px-3 py-2.5">
            <p className="font-display text-lg leading-tight text-[var(--accent)]">{money(keptCents)}</p>
            <p className="mt-0.5 text-xs font-semibold text-[var(--dim)]">{tr("You kept from this show")}</p>
          </div>
        )}
      </div>
      {results.mostPlayed && (
        <p className="mt-3 text-sm text-[#cfcfd4]">
          <span className="font-bold text-white">{tr("Most played:")}</span>{" "}
          {countLabel(results.mostPlayed.count, "{a} by {b} ({c} play)", "{a} by {b} ({c} plays)", { a: results.mostPlayed.title, b: results.mostPlayed.artistName, c: results.mostPlayed.count })}
        </p>
      )}
      {results.mostReacted && (
        <p className="mt-1 text-sm text-[#cfcfd4]">
          <span className="font-bold text-white">{tr("Most reacted:")}</span>{" "}
          {countLabel(results.mostReacted.count, "{a} by {b} ({c} reaction)", "{a} by {b} ({c} reactions)", { a: results.mostReacted.title, b: results.mostReacted.artistName, c: results.mostReacted.count })}
        </p>
      )}
      <div className="mt-4">
        <ShareResultsButton results={results} hostName={hostName} />
      </div>
    </div>
  );
}

function ShowResultsModal({ results, hostName, onClose }: { results: ShowResults; hostName: string; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-[#08050e]/95 sm:items-center" role="dialog" aria-modal="true" aria-label={tr("Show results")}>
      <div className="max-h-[92dvh] w-full max-w-md overflow-y-auto bg-[#1d1029] p-4">
        <div className="flex items-start justify-between gap-3">
          <h3 className="font-display flex items-center gap-2 text-lg">
            <RadioTower size={18} className="text-[var(--accent)]" /> {tr("SHOW RESULTS")}
          </h3>
          <button type="button" onClick={onClose} aria-label={tr("Close")} className="p-1.5 text-[var(--dim)]">
            <X size={16} /> {tr("Close")}
          </button>
        </div>
        <p className="mt-1 text-sm text-[var(--dim)]">{tr("That's a wrap — here's how your show did. Private to you unless you share it.")}</p>
        <div className="mt-3">
          <ShowResultsCard results={results} hostName={hostName} />
        </div>
        <button
          type="button"
          onClick={onClose}
          className="mt-4 w-full px-4 py-2.5 text-sm font-semibold"
        >
          {tr("Done")}
        </button>
      </div>
    </div>
  );
}

function ShowResultsSection({ artist }: { artist: Artist }) {
  const query = useQuery({
    queryKey: ["show-results", artist.id],
    queryFn: () => api.getShowResults({ artistId: artist.id }),
  });
  const last = query.data?.last ?? null;
  const history = query.data?.history ?? [];
  return (
    <div className="relative z-10 mt-8 scroll-mb-40 pb-2">
      <h3 className="font-display text-lg">{tr("YOUR SHOWS")}</h3>
      <p className="mt-1 text-sm text-[var(--dim)]">{tr("Private to you — nobody else sees these numbers unless you share them.")}</p>
      {artist.isLive && <p className="mt-1 text-sm font-semibold text-[#ff8fa0]">{tr("You're live now — this show's results land here when you end it.")}</p>}
      {query.isPending ? (
        <p className="mt-3 text-sm text-[var(--dim)]">{tr("Loading your show results…")}</p>
      ) : query.isError ? (
        <div className="mt-3">
          <p role="alert" className="text-sm font-semibold text-[#ff5a6e]">{tr("Your show results couldn't load — they are not empty, this check just failed.")}</p>
          <button type="button" onClick={() => void query.refetch()} disabled={query.isFetching} className="mt-2 inline-flex min-h-11 items-center px-3 py-2 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2 disabled:opacity-50">{query.isFetching ? tr("Trying again…") : tr("Try again")}</button>
        </div>
      ) : !last ? (
        <p className="mt-3 text-sm text-[#cfcfd4]">{tr("No finished shows yet. Go live on the platform, and your results will land here when you end the show.")} {tr("Streams on Twitch, TikTok or YouTube get no stats here — no stats for external streams.")}</p>
      ) : (
        <>
          <LiveSection
            id="profile-last-show-results"
            className="mt-4 p-3"
            icon={<RadioTower size={15} className="shrink-0 text-[var(--accent)]" />}
            title={artist.isLive ? tr("PREVIOUS SHOW RESULTS") : tr("LAST SHOW RESULTS")}
          >
            <ShowResultsCard results={last} hostName={artist.name} />
          </LiveSection>
          {history.length > 1 && (
            <LiveSection
              id="profile-show-history"
              defaultOpen={false}
              className="mt-3 p-3"
              icon={<ListOrdered size={15} className="shrink-0 text-[var(--accent)]" />}
              title={tr("SHOW HISTORY")}
            >
              <ul className="divide-y divide-[var(--border)]">
                {history.map((h: ShowHistoryItem) => (
                  <li key={h.sessionId} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 py-2 text-sm">
                    <span className="min-w-0 font-semibold">
                      {h.title.trim() || tr("Untitled show")}
                      <span className="ml-2 font-normal text-[var(--dim)]">
                        {new Date(h.startedAt).toLocaleDateString(currentLocale(), { month: "short", day: "numeric", year: "numeric" })}
                      </span>
                    </span>
                    <span className="text-[var(--dim)]">
                      {fmtShowDuration(h.durationSec)} · {countLabel(h.tunedInCount, "{a} tune-in", "{a} tune-ins")}{h.peakListeners > 0 ? <> · {tr("peak {a}", { a: h.peakListeners })}</> : null}
                    </span>
                  </li>
                ))}
              </ul>
            </LiveSection>
          )}
        </>
      )}
    </div>
  );
}

// Profile tool sections — inserted by stage2a.py into App.tsx.
// These live on an artist's own profile (login + ownership gated):
// uploads + track management, submit to host, shop, tips, host controls.

function UploadTrackForm({ artist, tracks, battles, onPlay, currentId, playing, onViewSongs, initialEditingTrackId, onEditConsumed, onGoPremium }: {
  artist: Artist;
  tracks: Track[];
  battles: Battle[];
  onPlay: (t: Track) => void;
  currentId: number | null;
  playing: boolean;
  onViewSongs: () => void;
  initialEditingTrackId?: number | null;
  onEditConsumed?: () => void;
  onGoPremium: () => void;
}) {
  const queryClient = useQueryClient();
  const [formKey, setFormKey] = useState(0);
  const [title, setTitle] = useState("");
  // Category starts unselected on purpose — the artist taps their
  // battle category themselves, never a silent default.
  const [genre, setGenre] = useState("");
  const [description, setDescription] = useState("");
  const [explicit, setExplicit] = useState(false);
  const [battleOptIn, setBattleOptIn] = useState(false);
  const [rightsConfirmed, setRightsConfirmed] = useState(false);
  const [audioFile, setAudioFile] = useState<File | null>(null);
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [error, setError] = useState("");
  const [fieldErrors, setFieldErrors] = useState<{ title?: string; genre?: string; audio?: string; cover?: string; rights?: string }>({});
  const [manageError, setManageError] = useState("");
  const errorRef = useRef<HTMLParagraphElement | null>(null);
  const [published, setPublished] = useState<{ id: number; title: string } | null>(null);
  const [editingTrack, setEditingTrack] = useState<Track | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);

  // "Change category" on a song deep-opens that song's editor here.
  useEffect(() => {
    if (initialEditingTrackId == null) return;
    const t = tracks.find((x) => x.id === initialEditingTrackId);
    if (t) {
      setEditingTrack(t);
      onEditConsumed?.();
      window.setTimeout(() => document.getElementById(`track-edit-${t.id}`)?.scrollIntoView({ behavior: "auto", block: "start" }), 80);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialEditingTrackId]);

  // Any upload error scrolls into view — never a silent failure below
  // the fold.
  useEffect(() => {
    if (error || Object.keys(fieldErrors).length > 0) {
      errorRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, [error, fieldErrors]);

  // Songs fighting in Battle of the Songs right now — turning battles off
  // for one of these ends its matchup, so that flip asks twice.
  const inBattleTrackIds = useMemo(() => {
    const ids = new Set<number>();
    for (const b of battles) {
      if (b.champion) ids.add(b.champion.trackId);
      if (b.challenger) ids.add(b.challenger.trackId);
    }
    return ids;
  }, [battles]);

  const upload = useMutation({
    mutationFn: async () => {
      if (!audioFile) throw new Error(tr("Pick the audio file first."));
      const audio = await fileToBase64(audioFile);
      const cover = coverFile ? await fileToBase64(coverFile) : undefined;
      const durationSec = await new Promise<number | null>((resolve) => {
        const url = URL.createObjectURL(audioFile);
        const probe = new Audio();
        probe.preload = "metadata";
        probe.onloadedmetadata = () => { URL.revokeObjectURL(url); resolve(Number.isFinite(probe.duration) && probe.duration > 0 ? Math.round(probe.duration) : null); };
        probe.onerror = () => { URL.revokeObjectURL(url); resolve(null); };
        probe.src = url;
      });
      return api.uploadTrack({ artistId: artist.id, title: title.trim(), genre, description: description.trim(), explicit, battleOptIn, durationSec, audio, cover });
    },
    onSuccess: async (result) => {
      const publishedTitle = title.trim();
      await queryClient.invalidateQueries({ queryKey: ["platform"] });
      setPublished({ id: result.id, title: publishedTitle });
      setTitle("");
      setGenre("");
      setFieldErrors({});
      setDescription("");
      setExplicit(false);
      setBattleOptIn(false);
      setRightsConfirmed(false);
      setAudioFile(null);
      setCoverFile(null);
      setFormKey((k) => k + 1);
    },
    onError: (e) => setError(e instanceof Error ? tr(e.message) : tr("That upload didn't go through.")),
  });

  const remove = useMutation({
    mutationFn: (id: number) => api.deleteTrack({ id }),
    onError: (e) => setManageError(e instanceof Error ? tr(e.message) : tr("Couldn't delete that track.")),
    onSettled: () => {
      setConfirmDeleteId(null);
      void queryClient.invalidateQueries({ queryKey: ["platform"] });
    },
  });

  // Public vs profile-only: public tracks show across the room (Artists,
  // Community, Battles, search), profile-only tracks live on this
  // profile alone. Flip it here, any time.
  const setVisibility = useMutation({
    mutationFn: (args: { trackId: number; profileOnly: boolean }) => api.setTrackVisibility(args),
    onError: (e) => setManageError(e instanceof Error ? tr(e.message) : tr("Couldn't change that track's visibility.")),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ["platform"] });
    },
  });

  const battleToggle = useMutation({
    mutationFn: (args: { trackId: number; battleOptIn: boolean }) => api.setTrackBattleOptIn(args),
    onError: (e) => setManageError(e instanceof Error ? tr(e.message) : tr("Couldn't change that track's battles setting.")),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ["platform"] });
    },
  });

  // Upload gate (White, 2026-12-31): the form only opens while a
  // monthly premium is live — the same flags the payload already
  // carries (paid, trial, gift or free pass all fold into them).
  // The server refuses the upload either way; this just shows the
  // door instead of a form that can't go through. Managing and
  // editing the songs already up is never gated.
  const canUpload = artist.isFounder || artist.isArtistPremium || artist.isHostPremium;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const errs: typeof fieldErrors = {};
    if (!title.trim()) errs.title = tr("Give the track a title first.");
    if (!genre) errs.genre = tr("Tap a category — every song needs one, it's your battle category.");
    if (!audioFile) errs.audio = tr("Pick the audio file first.");
    else if (!isAudioFile(audioFile)) errs.audio = tr("That file isn't audio — upload a song file (MP3, WAV, M4A…).");
    else if (audioFile.size > 60_000_000) errs.audio = tr("This song file is {a} MB — the limit is 60 MB. Export a smaller copy and upload that.", { a: (audioFile.size / 1_000_000).toFixed(1) });
    if (coverFile && !isImageFile(coverFile)) errs.cover = tr("That file isn't a picture — upload an image file (JPG, PNG…).");
    else if (coverFile && coverFile.size > 8_000_000) errs.cover = tr("This picture is {a} MB — the limit is 8 MB. Export a smaller JPG or PNG copy and upload that.", { a: (coverFile.size / 1_000_000).toFixed(1) });
    if (!rightsConfirmed) errs.rights = tr("Confirm you own this music or have the rights to upload it — no copyrighted music allowed.");
    setFieldErrors(errs);
    if (Object.keys(errs).length > 0) {
      setError(tr("A few things to fix above — they're marked by each field."));
      return;
    }
    setError("");
    setPublished(null);
    upload.mutate();
  };

  return (
    <div id="upload-track-form" className="mt-4 scroll-mt-[calc(var(--app-header-h,8.625rem)+var(--profile-tabs-h,3.75rem)+0.75rem)]">
      <div className="flex flex-wrap items-center gap-3">
        <Upload size={18} className="text-[var(--accent)]" />
        <h3 className="font-display text-lg">{tr("UPLOAD A TRACK")}</h3>
        <span className=" text-xs font-bold text-[var(--accent)]">{tr("FREE WITH A PREMIUM — uploads come with the monthly plans")}</span>
      </div>
      <p className="mt-2 text-sm text-[var(--dim)]">{tr("Uploads are free and unlimited with Artist Premium or Host Premium — the plan is what unlocks uploading.")}</p>
      {tracks.length > 0 && (
        <p className="mt-1">
          <button type="button" onClick={() => document.getElementById("manage-tracks")?.scrollIntoView({ behavior: "smooth", block: "start" })} className="inline-flex min-h-11 items-center gap-1.5 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2">
            <ListMusic size={15} /> {tr("Jump to Manage Tracks")}
          </button>
        </p>
      )}

      {editingTrack ? (
        <p className="mt-2 text-sm text-[var(--dim)]">{tr("Editing below — close the editor to upload a new track.")}</p>
      ) : !canUpload ? (
        <div className="mt-4 p-4">
          <h4 className="font-display text-base">{tr("Uploads are free with Premium")}</h4>
          <p className="mt-1 text-sm text-[#cfcfd4]">{tr("Uploads are free and unlimited with Artist Premium ($10/month) or Host Premium ($20/month).")}</p>
          <button type="button" onClick={onGoPremium} className="mt-2 inline-flex min-h-11 items-center px-3 py-2 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2">{tr("Get Premium — it lives in Pimp My Room")}</button>
        </div>
      ) : (
      <form key={formKey} onSubmit={submit} className="mt-4 p-4">
        <div className="space-y-3">
          <div>
            <span className="text-sm font-medium">{tr("Artist")}</span>
            <p className="mt-1 px-3 py-2 text-sm font-semibold">{artist.name}</p>
          </div>
          <div>
            <label htmlFor="upload-title" className="text-sm font-medium">{tr("Track title")}</label>
            <input id="upload-title" {...FIELDS.uploadTrack.title} value={title} onChange={(e) => setTitle(e.target.value)} placeholder={tr("e.g. Im The Man")} className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]" />
            {fieldErrors.title && <p role="alert" className="mt-1 text-sm font-semibold text-[#ff5a6e]">{fieldErrors.title}</p>}
          </div>
          <div>
            <CategoryPicker value={genre} onChange={(g) => { setGenre(g); setFieldErrors((prev) => ({ ...prev, genre: undefined })); }} />
            {fieldErrors.genre && <p role="alert" className="mt-1 text-sm font-semibold text-[#ff5a6e]">{fieldErrors.genre}</p>}
          </div>
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" checked={battleOptIn} onChange={(e) => setBattleOptIn(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-[#c9d1d9]" />
            <span><span className="font-bold">{genre ? tr("Enter this song in {a} battles", { a: tr(genre) }) : tr("Enter this song in battles")}</span> <span className="text-[var(--dim)]">{tr("Battle of the Songs is opt-in — leave this off and the song never fights for a crown. You can turn it on later from Manage Tracks.")}</span></span>
          </label>
          <div>
            <label htmlFor="upload-description" className="text-sm font-medium">{tr("Description (optional)")}</label>
            <textarea id="upload-description" {...FIELDS.uploadTrack.description} value={description} onChange={(e) => setDescription(e.target.value)} rows={2} className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none focus:border-[var(--accent)]" />
          </div>
          <div>
            <label htmlFor="upload-audio" className="text-sm font-medium">{tr("Audio file")}</label>
            <p className="mt-0.5 text-xs text-[var(--dim)]">{tr("Song file — MP3, WAV, M4A and other audio, up to 60 MB. WAV welcome.")}</p>
            {/* No accept attribute on purpose: accept="audio/*" makes
                iOS gray out real MP3s from iCloud/Files. Validation
                happens on pick + submit (isAudioFile) and server-side. */}
            <input id="upload-audio" type="file" onChange={(e) => { const f = e.target.files?.[0] ?? null; setAudioFile(f); setFieldErrors((prev) => ({ ...prev, audio: f && !isAudioFile(f) ? tr("That file isn't audio — upload a song file (MP3, WAV, M4A…).") : f && f.size > 60_000_000 ? tr("This song file is {a} MB — the limit is 60 MB. Export a smaller copy and upload that.", { a: (f.size / 1_000_000).toFixed(1) }) : undefined })); }} className="mt-1 block w-full text-sm text-[var(--dim)]" />
            {audioFile && <p className="mt-1 text-xs text-[var(--dim)]">{audioFile.name} · {(audioFile.size / 1_000_000).toFixed(1)} {tr("MB")}</p>}
            {fieldErrors.audio && <p role="alert" className="mt-1 text-sm font-semibold text-[#ff5a6e]">{fieldErrors.audio}</p>}
          </div>
          <div>
            <label htmlFor="upload-cover" className="text-sm font-medium">{tr("Cover art (optional)")}</label>
            <p className="mt-0.5 text-xs text-[var(--dim)]">{tr("Picture file — JPG, PNG and other images, up to 8 MB.")}</p>
            <input id="upload-cover" type="file" accept="image/*" onChange={(e) => { const f = e.target.files?.[0] ?? null; setCoverFile(f); setFieldErrors((prev) => ({ ...prev, cover: f && !isImageFile(f) ? tr("That file isn't a picture — upload an image file (JPG, PNG…).") : f && f.size > 8_000_000 ? tr("This picture is {a} MB — the limit is 8 MB. Export a smaller JPG or PNG copy and upload that.", { a: (f.size / 1_000_000).toFixed(1) }) : undefined })); }} className="mt-1 block w-full text-sm text-[var(--dim)]" />
            {coverFile && <p className="mt-1 text-xs text-[var(--dim)]">{coverFile.name} · {(coverFile.size / 1_000_000).toFixed(1)} {tr("MB")}</p>}
            {fieldErrors.cover && <p role="alert" className="mt-1 text-sm font-semibold text-[#ff5a6e]">{fieldErrors.cover}</p>}
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={explicit} onChange={(e) => setExplicit(e.target.checked)} className="h-5 w-5 accent-[#c9d1d9]" />
             {tr("Explicit lyrics")}</label>
          <label className="flex items-start gap-2 p-3 text-sm">
            <input type="checkbox" aria-label={tr("I confirm I own this music or have the rights to upload it")} checked={rightsConfirmed} onChange={(e) => setRightsConfirmed(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-[#c9d1d9]" />
            <span><span className="font-bold">{tr("I own this music or have the rights to upload it.")}</span> <span className="text-[var(--dim)]">{tr("No copyrighted music — I understand uploads that aren't mine will be removed. You must check this to publish.")}</span></span>
          </label>
          {fieldErrors.rights && <p role="alert" className="text-sm font-semibold text-[#ff5a6e]">{fieldErrors.rights}</p>}
          <p className="text-xs text-[var(--dim)]">{tr("Your music stays yours — uploading gives us no ownership.")}</p>
        </div>
        {error && <p ref={errorRef} role="alert" className="mt-3 scroll-mt-[calc(var(--app-header-h,8.625rem)+var(--profile-tabs-h,3.75rem)+0.75rem)] text-sm font-semibold text-[#ff5a6e]">{error}</p>}
        <button type="submit" disabled={upload.isPending} className="mt-4 inline-flex w-full items-center justify-center gap-2 px-4 py-2.5 font-bold text-[var(--accent)] underline underline-offset-4 decoration-2 disabled:opacity-50">
          <Mic2 size={17} /> {upload.isPending ? tr("Uploading…") : tr("Publish track")}
        </button>
      </form>
      )}
      {published && (
        <div role="status" className="mt-3 p-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-bold text-[var(--accent)]">{tr("Track published — it's live on your profile now.")}</p>
              <p className="mt-0.5 truncate text-sm font-semibold">{published.title}</p>
            </div>
            <button type="button" aria-label={tr("Dismiss")} onClick={() => setPublished(null)} className="shrink-0 p-0.5 text-[var(--dim)]">
              <X size={16} /> {tr("Dismiss")}
            </button>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {(() => {
              const publishedTrack = tracks.find((t) => t.id === published.id) ?? null;
              const isPlayingThis = publishedTrack != null && currentId === publishedTrack.id && playing;
              return (
                <button
                  type="button"
                  disabled={!publishedTrack}
                  onClick={() => { if (publishedTrack) onPlay(publishedTrack); }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2 disabled:opacity-50"
                >
                  {isPlayingThis ? <Pause size={15} /> : <Play size={15} className="ml-0.5" />}
                  {isPlayingThis ? tr("Pause") : tr("Play")}
                </button>
              );
            })()}
            <button type="button" onClick={onViewSongs} className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold">
              <ListMusic size={15} className="text-[var(--accent)]" /> {tr("View on my profile")}
            </button>
            <ShareLinkButton
              path={trackPath(published.id)}
              title={published.title}
              text={tr("{a} by {b} on The Majik Room", { a: published.title, b: artist.name })}
              label={tr("Share")}
            />
          </div>
        </div>
      )}

      <h3 id="manage-tracks" className="font-display mt-8 scroll-mt-[calc(var(--app-header-h,8.625rem)+var(--profile-tabs-h,3.75rem)+0.75rem)] text-lg">{tr("MANAGE TRACKS")}</h3>
      {manageError && <p role="alert" className="mt-2 text-sm font-semibold text-[#ff5a6e]">{manageError}</p>}
      {tracks.length === 0 && <p className="mt-2 text-sm text-[var(--dim)]">{tr("Nothing uploaded yet.")}</p>}
      <ul className="mt-3 divide-y divide-[var(--border)] px-4">
        {tracks.map((track) => (
          <li key={track.id} id={`manage-track-${track.id}`} className="scroll-mt-[calc(var(--app-header-h,8.625rem)+var(--profile-tabs-h,3.75rem)+0.75rem)] py-3">
            <div className="flex items-start gap-3">
              <img src={track.coverUrl ?? defaultCover} alt="" className="h-10 w-10 shrink-0 rounded object-cover" />
              <div className="min-w-0 flex-1">
                <p className="break-words text-sm font-semibold leading-snug">{track.title}</p>
                <p className="break-words text-xs leading-snug text-[var(--dim)]">{track.artistName} · {tr("Category:")} <span className="font-bold text-[var(--accent)]">{tr(track.genre || "Other")}</span> · {track.plays.toLocaleString(currentLocale())} {pluralNoun(track.plays, "play", "plays")}</p>
              </div>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-0.5 pl-[52px]">
              <button type="button" aria-label={tr("Edit {a} — title, category and more", { a: track.title })} aria-expanded={editingTrack?.id === track.id} onClick={() => { const opening = editingTrack?.id !== track.id; setEditingTrack(opening ? track : null); if (opening) window.setTimeout(() => document.getElementById(`track-edit-${track.id}`)?.scrollIntoView({ behavior: "auto", block: "start" }), 80); }} className="inline-flex min-h-11 items-center gap-1 py-2 text-xs font-bold text-[var(--accent)]">
                <Pencil size={14} /> {tr("Edit")}
              </button>
              <button
                type="button"
                aria-label={track.profileOnly ? tr("Show {a} across The Majik Room", { a: track.title }) : tr("Keep {a} on your profile only", { a: track.title })}
                aria-pressed={track.profileOnly}
                title={track.profileOnly ? tr("Profile only — tap to make it public") : tr("Public — tap to keep on your profile only")}
                onClick={() => setVisibility.mutate({ trackId: track.id, profileOnly: !track.profileOnly })}
                disabled={setVisibility.isPending}
                className="inline-flex min-h-11 items-center gap-1 whitespace-nowrap py-2 text-xs font-bold text-[var(--dim)] disabled:opacity-50"
              >
                {track.profileOnly ? <EyeOff size={14} /> : <Eye size={14} />}
                {track.profileOnly ? tr("Profile only") : tr("Public")}
              </button>
              {confirmDeleteId === track.id ? (
                <span className="inline-flex flex-wrap items-center gap-x-3">
                  <span className="text-xs font-bold text-[#ff5a6e]">{tr("Delete “{a}” permanently? This can't be undone.", { a: track.title })}</span>
                  <button type="button" disabled={remove.isPending} onClick={() => remove.mutate(track.id)} className="min-h-11 py-2 text-xs font-bold text-[#ff5a6e] underline underline-offset-4 disabled:opacity-50">
                    {remove.isPending ? tr("Deleting…") : tr("Yes, delete permanently")}</button>
                  <button type="button" disabled={remove.isPending} onClick={() => setConfirmDeleteId(null)} className="min-h-11 py-2 text-xs font-bold">
                    {tr("Cancel")}</button>
                </span>
              ) : (
                <button type="button" aria-label={tr("Delete {a}", { a: track.title })} onClick={() => setConfirmDeleteId(track.id)} className="inline-flex min-h-11 items-center gap-1 py-2 text-xs font-semibold text-[var(--dim)]">
                  <Trash2 size={14} /> {tr("Delete")}
                </button>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 pl-[52px]">
              <span className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wide text-[var(--dim)]"><Swords size={12} /> {tr("Battles")}</span>
                <button
                  type="button"
                  aria-label={track.battleOptIn ? tr("Pull {a} out of battles", { a: track.title }) : tr("Enter {a} in battles", { a: track.title })}
                  aria-pressed={track.battleOptIn}
                  title={track.battleOptIn ? tr("In battles — tap to pull this song out") : tr("Not in battles — tap to enter this song")}
                  onClick={() => battleToggle.mutate({ trackId: track.id, battleOptIn: !track.battleOptIn })}
                  disabled={battleToggle.isPending}
                  className="inline-flex min-h-11 items-center gap-1 whitespace-nowrap py-2 text-xs font-bold text-[var(--dim)] disabled:opacity-50"
                >
                  <Swords size={14} />
                  {track.battleOptIn ? tr("In battles") : tr("Not in battles")}
                </button>
              {inBattleTrackIds.has(track.id) && (
                <span className="text-[11px] font-semibold text-[var(--accent)]">{tr("Fighting now — turning this off ends the matchup")}</span>
              )}
            </div>
            {editingTrack?.id === track.id && <TrackEditForm track={track} onDone={() => setEditingTrack(null)} />}
          </li>
        ))}
      </ul>
    </div>
  );
}

function BecomeHostForm({ artist, hostPlan, subscriptions, freeGrant, giftGrant, viewerEmail, freeBoostsBalance = 0, hostPremiumPriceCents }: { artist: Artist; hostPlan: Platform["hostPlan"]; subscriptions: HostSub[]; freeGrant?: FreeHostMonth | null; giftGrant?: FounderGrant | null; viewerEmail?: string; freeBoostsBalance?: number; hostPremiumPriceCents?: number }) {
  const queryClient = useQueryClient();
  const [subscriberName, setSubscriberName] = useState(artist.name);
  const [email, setEmail] = useState(viewerEmail ?? "");
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const [confirmCancelId, setConfirmCancelId] = useState<number | null>(null);
  const checkout = useEmbeddedCheckout();

  // Hosting runs through Host Premium now (White, 2026-12-30) — the
  // old Basic Host signup is gone, and becomeHost refuses
  // server-side. Host Premium turns hosting on when it activates.
  const premiumPrice = money(hostPremiumPriceCents ?? 2000); // $20.00
  const price = money(hostPlan.priceCents); // legacy Basic plan price, live subs only
  const liveSub = subscriptions.find((s) => s.artistId === artist.id && s.status !== "cancelled") ?? null;
  const freeBoostsLine = artist.isHost ? (
    <p className="mt-2 text-sm font-bold text-[var(--accent)]">{tr("Free boosts left: {a}", { a: freeBoostsBalance })}</p>
  ) : null;

  const become = useMutation({
    mutationFn: async () =>
      api.subscribePremium({
        artistId: artist.id,
        kind: "host_premium",
        billing: "month",
        subscriberName: subscriberName.trim(),
        email: email.trim(),
      }),
    onSuccess: (result) => {
      if (checkout.startCheckout(result)) return;
      setDone(true);
      void queryClient.invalidateQueries({ queryKey: ["platform"] });
    },
    onError: (e) => setError(e instanceof Error ? tr(e.message) : tr("That signup didn't go through.")),
  });

  const cancel = useMutation({
    mutationFn: (id: number) => api.cancelHost({ subscriptionId: id }),
    onError: (e) => setError(e instanceof Error ? tr(e.message) : tr("Couldn't cancel that host plan.")),
    onSettled: () => {
      setConfirmCancelId(null);
      void queryClient.invalidateQueries({ queryKey: ["platform"] });
    },
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!subscriberName.trim()) { setError(tr("Put the name that goes on the host account.")); return; }
    if (!email.trim() || !email.includes("@")) { setError(tr("Enter a valid email — that's where billing goes.")); return; }
    setError("");
    setDone(false);
    become.mutate();
  };

  if (freeGrant) {
    const freeEnds = new Date(freeGrant.endsAt).toLocaleDateString(currentLocale(), { month: "long", day: "numeric", year: "numeric" });
    return (
      <div className="mt-4 p-4">
        <h3 className="font-display text-base">{tr("FREE HOST MONTH")}</h3>
        {freeBoostsLine}
        <p className="mt-2 text-sm text-[#cfcfd4]">{tr("Your station “")}{artist.stationName || artist.name}{tr("” is free this month — a gift from the founder. Free until")} {freeEnds}{tr(". After that, Host Premium applies at")} {premiumPrice}/month — billing runs through Stripe.</p>
        <p className="mt-2 text-sm text-[#cfcfd4]">{tr("There is no paid plan to cancel yet, so there is nothing to cancel here. On {a} this rolls onto Host Premium ({b}/month, billing runs through Stripe) and a Cancel host plan button appears right here. Want hosting ended before then? Ask the founder to revoke the free month.", { a: freeEnds, b: premiumPrice })}</p>
        {error && <p role="alert" className="mt-2 text-sm text-[var(--accent)]">{error}</p>}
        {liveSub && (confirmCancelId === liveSub.id ? (
          <span className="mt-3 flex flex-wrap gap-2">
            <button type="button" disabled={cancel.isPending} onClick={() => cancel.mutate(liveSub.id)} className="inline-flex min-h-11 items-center px-3 py-2 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2 disabled:opacity-50">{cancel.isPending ? tr("Cancelling…") : tr("Tap again to cancel this host plan")}</button>
            <button type="button" disabled={cancel.isPending} onClick={() => setConfirmCancelId(null)} className="inline-flex min-h-11 items-center px-3 py-2 text-sm font-semibold disabled:opacity-50">{tr("Keep hosting")}</button>
          </span>
        ) : (
          <button type="button" disabled={cancel.isPending} onClick={() => setConfirmCancelId(liveSub.id)} className="mt-3 inline-flex min-h-11 items-center px-3 py-2 text-sm font-semibold disabled:opacity-50">{tr("Cancel host plan")}</button>
        ))}
      </div>
    );
  }

  if (giftGrant && !freeGrant) {
    const giftEnds = new Date(giftGrant.endsAt).toLocaleDateString(currentLocale(), { month: "long", day: "numeric", year: "numeric" });
    return (
      <div className="mt-4 p-4">
        <h3 className="font-display text-base">{tr("FREE HOST MONTH")}</h3>
        {freeBoostsLine}
        <p className="mt-2 text-sm text-[#cfcfd4]">{tr("Gifted by the founder until")} {giftEnds}{tr(" — your station is on, no charge. When the month ends, hosting turns off unless you start Host Premium at")} {premiumPrice}/month. {tr("There is no paid plan to cancel here — only the founder can take the gift back early.")}</p>
        {error && <p role="alert" className="mt-2 text-sm text-[var(--accent)]">{error}</p>}
      </div>
    );
  }

  if (done) {
    return (
      <div className="mt-8 p-4 text-center" role="status">
        <Radio size={32} className="mx-auto text-[var(--accent)]" />
        <p className="mt-2 font-semibold">{tr("You're in — host badge is on.")}</p>
        <p className="mt-1 text-sm font-bold text-[var(--accent)]">{tr("5 free boosts are on your account.")}</p>
        <p className="mx-auto mt-1 max-w-md text-sm text-[var(--dim)]">{tr("Your Host Premium is recorded at")} {premiumPrice}/month, status pending. {tr("Hosting turns on when billing confirms, using the email you gave.")}</p>
        <button type="button" onClick={() => setDone(false)} className="mt-3 inline-flex min-h-11 items-center px-4 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2">{tr("See my host plan")}</button>
      </div>
    );
  }

  if (liveSub) {
    return (
      <div className="mt-4 p-4">
        <h3 className="font-display text-base">{tr("YOUR HOST PLAN —")} {price}/MO</h3>
        {freeBoostsLine}
        <p className="mt-2 text-sm text-[#cfcfd4]">{tr("Your station “")}{liveSub.stationName}{tr("” is on the")} {price}/month plan — {liveSub.status === "pending_stripe" ? tr("pending, starts charging when Stripe connects") : liveSub.status}{tr(". Cancel anytime — you keep your free artist account, your profile, and all your tracks.")}</p>
        {error && <p role="alert" className="mt-2 text-sm text-[var(--accent)]">{error}</p>}
        {confirmCancelId === liveSub.id ? (
          <span className="mt-3 flex flex-wrap gap-2">
            <button type="button" disabled={cancel.isPending} onClick={() => cancel.mutate(liveSub.id)} className="inline-flex min-h-11 items-center px-3 py-2 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2 disabled:opacity-50">{cancel.isPending ? tr("Cancelling…") : tr("Tap again to cancel this host plan")}</button>
            <button type="button" disabled={cancel.isPending} onClick={() => setConfirmCancelId(null)} className="inline-flex min-h-11 items-center px-3 py-2 text-sm font-semibold disabled:opacity-50">{tr("Keep hosting")}</button>
          </span>
        ) : (
          <button type="button" disabled={cancel.isPending} onClick={() => setConfirmCancelId(liveSub.id)} className="mt-3 inline-flex min-h-11 items-center px-3 py-2 text-sm font-semibold disabled:opacity-50">{tr("Cancel host plan")}</button>
        )}
      </div>
    );
  }

  if (artist.isHost) {
    // Already a host (e.g. the founder's station, no subscription row):
    // never pitch host sign-up to a host.
    return (
      <div className="mt-4 p-4">
        <p className="text-sm text-[#cfcfd4]">{tr("Your station is set up as a host station — no host sign-up needed, and no paid host plan to cancel. Run it from the Live tab host console.")}</p>
        {freeBoostsLine}
      </div>
    );
  }

  return (
    <div className="mt-8 p-4">
      <h3 className="font-display text-base">{tr("BECOME A HOST — HOST PREMIUM")} {premiumPrice}/MO</h3>
      <p className="mt-2 text-sm text-[#cfcfd4]">{tr("Hosting runs through Host Premium now: your own station page and station name, a queue you curate, your own boost prices — boosts run through your own money link. You run your room your way — your own rules, your own prices. The one rule for every host here:")} <span className="font-bold text-white">{tr("you must respect others")}</span>{tr(". Cancel anytime — you keep your free artist account, your profile, and all your tracks.")}</p>
      <p className="mt-2 text-sm leading-relaxed text-[#cfcfd4]">{tr("As a host you go live on your own station and artists submit songs to your queue. Uploading your own songs is free with your premium.")}{" "}{tr("Plus 5 free boosts when you sign up as a host.")}{" "}{tr("Access to go live is granted upon successful payment of the host subscription.")}</p>
      <form onSubmit={submit} className="mt-4 space-y-3">
        <div>
          <label htmlFor="host-name" className="text-sm font-medium">{tr("Your name")}</label>
          <input id="host-name" {...FIELDS.subscribePremium.subscriberName} value={subscriberName} onChange={(e) => setSubscriberName(e.target.value)} className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]" />
        </div>
        <div>
          <label htmlFor="host-email" className="text-sm font-medium">{tr("Billing email")}</label>
          <input id="host-email" {...FIELDS.subscribePremium.email} value={email} onChange={(e) => setEmail(e.target.value)} placeholder={tr("you@example.com")} className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]" />
        </div>
        {error && <p role="alert" className="text-sm text-[var(--accent)]">{error}</p>}
        <button type="submit" disabled={become.isPending} className="inline-flex w-full items-center justify-center gap-2 px-4 py-2.5 font-bold text-[var(--accent)] underline underline-offset-4 decoration-2 disabled:opacity-50">
          <Radio size={17} /> {become.isPending ? tr("Signing up…") : tr("Become a Host — Host Premium {a}/month", { a: premiumPrice })}
        </button>
        <p className="text-xs text-[var(--dim)]">{tr("Premiums are monthly only. Billing runs through Stripe's secure checkout. Cancel anytime.")}</p>
      </form>
      {checkout.checkoutNode}
    </div>
  );
}

// Pimp My Room name styles: the member's lettering pick for how
// their name renders wherever the platform prints it (profile
// header, Artists directory, live room, station rows). Inline
// styles only, so any surface can wear a pick without global CSS.
// Gradient picks use a drop-shadow filter for their outline/glow —
// a text-shadow would paint over the transparent gradient fill.
type PimpNameStyle = "graffiti" | "chrome" | "fire";
function pimpNameStyleProps(style: PimpNameStyle | null | undefined): CSSProperties | undefined {
  switch (style) {
    case "graffiti":
      return {
        display: "inline-block",
        fontWeight: 900,
        letterSpacing: "-0.02em",
        transform: "rotate(-2deg)",
        textShadow: "2px 2px 0 rgba(0,0,0,0.85), -1px -1px 0 rgba(0,0,0,0.55)",
      };
    case "chrome":
      return {
        backgroundImage: "linear-gradient(180deg, #fdfdfd 0%, #8a8f98 48%, #e8e8e8 52%, #5f646b 100%)",
        WebkitBackgroundClip: "text",
        backgroundClip: "text",
        color: "transparent",
        filter: "drop-shadow(0 1px 1px rgba(0,0,0,0.55))",
      };
    case "fire":
      return {
        backgroundImage: "linear-gradient(180deg, #ffe259 0%, #ffa751 55%, #ff512f 100%)",
        WebkitBackgroundClip: "text",
        backgroundClip: "text",
        color: "transparent",
        filter: "drop-shadow(0 0 6px rgba(255,110,40,0.65)) drop-shadow(0 2px 2px rgba(0,0,0,0.45))",
      };
    default:
      return undefined;
  }
}

// One Pimp My Room asset row: the member's own uploaded file (or the
// empty hook), a picker to add/replace it, and a remove control.
// The platform provides no furniture — every preview here is a file
// the member uploaded themselves.
function PimpAssetRow({
  label,
  url,
  isAudio = false,
  accept,
  busy,
  onPick,
  onRemove,
}: {
  label: string;
  url: string | null;
  isAudio?: boolean;
  accept: string;
  busy: boolean;
  onPick: (file: File) => void;
  onRemove?: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-3 py-2">
      <span className="min-w-32 flex-1 text-sm font-semibold">{label}</span>
      {url ? (
        isAudio ? (
          <audio
            src={url}
            controls
            className="h-9 max-w-full"
            ref={(el) => {
              if (!el) return;
              registerAudio(el);
              return () => unregisterAudio(el);
            }}
            onPlay={(e) => claimAudio(e.currentTarget)}
          />
        ) : (
          <img src={url} alt="" className="max-h-14 w-auto max-w-[40%] object-contain" />
        )
      ) : (
        <span className="text-xs text-[var(--dim)]">{tr("Nothing here yet — the hook is empty.")}</span>
      )}
      <label className="inline-flex min-h-11 cursor-pointer items-center px-2 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2">
        {url ? tr("Replace") : tr("Upload")}
        <input
          type="file"
          accept={accept}
          className="sr-only"
          disabled={busy}
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) onPick(f);
          }}
        />
      </label>
      {url && onRemove && (
        <button type="button" disabled={busy} onClick={onRemove} className="inline-flex min-h-11 items-center px-2 text-sm font-semibold text-[#ff5a6e] disabled:opacity-50">
          {tr("Remove")}
        </button>
      )}
    </div>
  );
}

// The built-in color palette for the Pimp My Room color rows. A
// color VALUE is a setting, not furniture — the member taps one and
// the preview repaints on the spot, or dials in their own hex below.
// The row always says what the color PAINTS, in plain words, so
// nobody has to guess what a picker is for.
// Every preset wears its plain color word next to its hex
// (White, 2026-12-21) — nobody should have to read "#c9d1d9" to
// know they're picking chrome.
const PIMP_COLOR_SWATCHES: { hex: string; name: string }[] = [
  { hex: "#c9d1d9", name: "Majik chrome" },
  { hex: "#ff3b30", name: "Red" },
  { hex: "#ffcc00", name: "Gold" },
  { hex: "#34c759", name: "Green" },
  { hex: "#22d3ee", name: "Cyan" },
  { hex: "#3b82f6", name: "Blue" },
  { hex: "#a855f7", name: "Purple" },
  { hex: "#ec4899", name: "Pink" },
  { hex: "#ffffff", name: "White" },
  { hex: "#c9c9d1", name: "Silver" },
];

function PimpColorRow({
  id,
  label,
  hint,
  value,
  onChange,
}: {
  id: string;
  label: string;
  hint?: string;
  value: string;
  onChange: (next: string) => void;
}) {
  const current = value.trim().toLowerCase();
  return (
    <div className="py-2">
      <p className="text-sm font-semibold"><label htmlFor={id}>{label}</label></p>
      {hint && <p className="mt-0.5 text-xs text-[var(--dim)]">{hint}</p>}
      <div className="mt-2 flex flex-wrap items-center gap-2" role="group" aria-label={label}>
        {PIMP_COLOR_SWATCHES.map((c) => {
          const picked = current === c.hex;
          return (
            <button
              key={c.hex}
              type="button"
              aria-label={tr("Paint it {a} {b}", { a: tr(c.name), b: c.hex })}
              aria-pressed={picked}
              onClick={() => onChange(c.hex)}
              className="flex w-14 shrink-0 flex-col items-center gap-1 py-1"
            >
              <span
                aria-hidden="true"
                className="h-10 w-10 shrink-0 rounded-full border border-black/50"
                style={{ backgroundColor: c.hex, boxShadow: picked ? `0 0 0 2px var(--bg), 0 0 0 4.5px ${c.hex}` : undefined }}
              />
              <span className={`break-words text-center text-[10px] font-semibold leading-tight ${picked ? "text-[var(--accent)]" : "text-[var(--dim)]"}`}>{tr(c.name)}</span>
            </button>
          );
        })}
        <button
          type="button"
          aria-pressed={current === ""}
          onClick={() => onChange("")}
          className={`inline-flex min-h-10 items-center px-2 text-sm font-semibold ${current === "" ? "text-[var(--accent)] underline underline-offset-4 decoration-2" : ""}`}
        >
          {tr("No color")}
        </button>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <span className="text-xs text-[var(--dim)]">{tr("Or your own color:")}</span>
        <input id={id} type="color" value={/^#[0-9a-fA-F]{6}$/.test(value.trim()) ? value.trim() : "#c9d1d9"} onChange={(e) => onChange(e.target.value)} className="h-10 w-12 shrink-0 cursor-pointer rounded border border-[var(--border)] bg-[var(--bg)]" />
        <input aria-label={tr("{a} hex", { a: label })} value={value} onChange={(e) => onChange(e.target.value)} placeholder="#c9d1d9" className="min-w-0 flex-1 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]" />
      </div>
    </div>
  );
}

const PIMP_SECTION_LABELS: { id: string; label: string }[] = [
  { id: "songs", label: "Songs" },
  { id: "shop", label: "Shop" },
  { id: "about", label: "About" },
  { id: "photos", label: "Photos" },
  { id: "trophies", label: "Trophies" },
  { id: "charts", label: "Charts" },
];

// My Print Store (White, 2026-12-22): the artist's own storefront
// link, managed in their own Print Store tool tab (it sat in Pimp
// My Room for its first hours; White moved it out the same night —
// the store gets its own tab on paid profiles). The tab only
// renders while the artist's store door is live (see storeDoorLive
// in ProfileView) — the server gate in setStoreLink is the real
// lock. Clearing the field clears the link; the profile's Print
// Shop section follows the saved link.
function MyPrintStoreField({ artist }: { artist: Artist }) {
  const queryClient = useQueryClient();
  const [url, setUrl] = useState(artist.storeUrl ?? "");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  useEffect(() => {
    setUrl(artist.storeUrl ?? "");
  }, [artist.storeUrl]);
  const save = useMutation({
    mutationFn: () => api.setStoreLink({ url: url.trim() }),
    onSuccess: () => {
      setError("");
      setNotice(tr("Saved."));
      void queryClient.invalidateQueries({ queryKey: ["platform"] });
    },
    onError: (e) => setError(e instanceof Error ? tr(e.message) : tr("Couldn't save that link.")),
  });
  return (
    <div className="mt-4 p-4">
      <h4 className="font-display text-base">{tr("MY PRINT STORE")}</h4>
      <label htmlFor="my-store-link" className="mt-2 block text-sm font-semibold">{tr("Your store link")}</label>
      <input
        id="my-store-link"
        {...FIELDS.setStoreLink.url}
        value={url}
        onChange={(e) => setUrl(e.target.value)}
        placeholder="https://your-store.printify.me"
        className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]"
      />
      <p className="mt-1 text-sm text-[var(--dim)]">{tr("Your store shows on your profile while your Premium or host plan is live.")}</p>
      {notice && <p role="status" className="mt-2 text-sm font-semibold text-[#e8d9cf]">{notice}</p>}
      {error && <p role="alert" className="mt-2 text-sm text-[var(--accent)]">{error}</p>}
      <button
        type="button"
        disabled={save.isPending}
        onClick={() => save.mutate()}
        className="mt-2 inline-flex min-h-11 items-center px-3 py-2 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2 disabled:opacity-50"
      >
        {save.isPending ? tr("Saving…") : tr("Save store link")}
      </button>
    </div>
  );
}

// Your money link (White, 2026-12-30): the artist's own pay link —
// tips, boosts, highlights and shop sales run through it, and the
// site is just the door. Saved with setPayLink; empty clears it.
// Lives in the Print Store tab next to the store link field, and at
// the top of the owner's Tips tab so every artist can reach it.
function MyMoneyLinkField({ artist }: { artist: Artist }) {
  const queryClient = useQueryClient();
  const [url, setUrl] = useState(artist.payUrl ?? "");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  useEffect(() => {
    setUrl(artist.payUrl ?? "");
  }, [artist.payUrl]);
  const save = useMutation({
    mutationFn: () => api.setPayLink({ url: url.trim() }),
    onSuccess: () => {
      setError("");
      setNotice(tr("Saved."));
      void queryClient.invalidateQueries({ queryKey: ["platform"] });
    },
    onError: (e) => setError(e instanceof Error ? tr(e.message) : tr("Couldn't save that link.")),
  });
  return (
    <div className="mt-4 p-4">
      <h4 className="font-display text-base">{tr("YOUR MONEY LINK")}</h4>
      <label htmlFor="my-pay-link" className="mt-2 block text-sm font-semibold">{tr("Your money link — Cash App, PayPal, Ko-fi, your store")}</label>
      <input
        id="my-pay-link"
        {...FIELDS.setPayLink.url}
        value={url}
        onChange={(e) => setUrl(e.target.value)}
        placeholder="https://cash.app/$you"
        className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]"
      />
      <p className="mt-1 text-sm text-[var(--dim)]">{tr("Tips, boosts, highlights and shop buttons on your profile open this link — the money goes straight to you.")}</p>
      {notice && <p role="status" className="mt-2 text-sm font-semibold text-[#e8d9cf]">{notice}</p>}
      {error && <p role="alert" className="mt-2 text-sm text-[var(--accent)]">{error}</p>}
      <button
        type="button"
        disabled={save.isPending}
        onClick={() => save.mutate()}
        className="mt-2 inline-flex min-h-11 items-center px-3 py-2 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2 disabled:opacity-50"
      >
        {save.isPending ? tr("Saving…") : tr("Save money link")}
      </button>
    </div>
  );
}

// The custom-merch inbox: every photo a customer sent the artist
// for custom merch, newest first. Recipient-only by construction
// — it renders only inside the artist's own view of their Custom
// Requests profile section (a section that exists only for the
// founder and artists he blessed with a "custom" grant, White
// 2026-12-22) and getCustomPhotos only ever serves the signed-in
// artist's own rows.
function CustomPhotoInbox({ artist }: { artist: Artist }) {
  const queryClient = useQueryClient();
  const [error, setError] = useState("");
  const inbox = useQuery({
    queryKey: ["customPhotos", artist.id],
    queryFn: () => api.getCustomPhotos({}),
  });
  const remove = useMutation({
    mutationFn: (id: number) => api.deleteCustomPhoto({ id }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["customPhotos", artist.id] }),
    onError: (e) => setError(e instanceof Error ? tr(e.message) : tr("Couldn't delete that photo.")),
  });
  return (
    <div className="mt-8 p-4">
      <h4 className="font-display text-base">{tr("PHOTOS SENT TO YOU")}</h4>
      {error && <p role="alert" className="mt-2 text-sm text-[var(--accent)]">{error}</p>}
      {inbox.isLoading ? (
        <p className="mt-2 text-sm text-[var(--dim)]">{tr("Loading…")}</p>
      ) : inbox.data && inbox.data.photos.length > 0 ? (
        <ul className="mt-3 space-y-4">
          {inbox.data.photos.map((p) => (
            <li key={p.id} className="flex flex-wrap items-start gap-3">
              <img src={p.photoUrl} alt="" className="h-20 w-20 shrink-0 rounded object-cover" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold">{p.senderName || tr("No name given")}</p>
                {p.note && <p className="mt-0.5 break-words text-sm text-[#cfcfd4]">{p.note}</p>}
                <p className="mt-0.5 text-xs text-[var(--dim)]">{new Date(p.createdAt).toLocaleString()}</p>
                <span className="mt-1 flex flex-wrap gap-2">
                  <a href={p.photoUrl} target="_blank" rel="noopener" download className="inline-flex min-h-11 items-center px-2 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2">
                    {tr("Open / Download")}
                  </a>
                  <button type="button" disabled={remove.isPending} onClick={() => remove.mutate(p.id)} className="inline-flex min-h-11 items-center px-2 text-sm font-semibold text-[#ff5a6e] disabled:opacity-50">
                    {tr("Delete")}
                  </button>
                </span>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-sm text-[var(--dim)]">{tr("No photos yet — when a customer sends you one for custom merch, it lands here.")}</p>
      )}
    </div>
  );
}

// The Print Store tool tab (White, 2026-12-22): the store's own
// home on a paid profile — the store link field, nothing else.
// (The founder's custom-merch photo inbox is NOT here; it lives
// in his public Custom Requests profile section.) ProfileView
// only renders it for an owner whose store door is live.
function PrintStoreTab({ artist }: { artist: Artist }) {
  return (
    <div className="mt-4">
      <h3 className="font-display text-lg">{tr("PRINT STORE")}</h3>
      <MyPrintStoreField artist={artist} />
      <MyMoneyLinkField artist={artist} />
    </div>
  );
}

// Pimp My Room (White, 2026-12-20): the member's own profile tab
// holding both Premium subscriptions AND the customization workshop.
// The house provides the empty room and the hooks — every asset is
// uploaded by the member; there are no stock themes, frames or
// decals. A setup renders publicly only after Confirm, and only
// while the matching premium is active.
function PimpMyRoomForm({
  artist,
  plans,
  subscriptions,
  hostSubscriptions,
  myPremium,
  founderGrants,
  myPimpRoom,
  shelfReels,
  spotReels,
  mySpots,
  ownTracks,
  viewerEmail,
}: {
  artist: Artist;
  plans: Platform["premiumPlans"];
  subscriptions: PremiumSub[];
  hostSubscriptions: HostSub[];
  myPremium: Platform["myPremium"];
  founderGrants: FounderGrant[];
  myPimpRoom: Platform["myPimpRoom"];
  shelfReels: Reel[];
  spotReels: PremiumSpotReel[];
  mySpots: Platform["myPremiumSpots"];
  ownTracks: Track[];
  viewerEmail?: string;
}) {
  const queryClient = useQueryClient();
  const invalidate = () => void queryClient.invalidateQueries({ queryKey: ["platform"] });
  const [subscriberName, setSubscriberName] = useState(artist.name);
  const [email, setEmail] = useState(viewerEmail ?? "");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [confirmCancelId, setConfirmCancelId] = useState<number | null>(null);
  const checkout = useEmbeddedCheckout();

  const room = myPimpRoom ?? {
    profile: { backgroundUrl: null, bannerUrl: null, decalUrls: [], accentColor: "", sectionOrder: [] as string[], profileSongTrackId: null, tipPhotoUrl: null, profileFrameUrl: null, nameStyle: null, confirmed: false, dirty: false, liveHasContent: false },
    station: { backgroundUrl: null, bannerUrl: null, alertGraphicUrl: null, stingUrl: null, stageFrameUrl: null, chatNameColor: "", chatTextColor: "", welcomeLine: "", confirmed: false, dirty: false, liveHasContent: false },
  };

  // Workshop settings start from the saved draft; saving writes the
  // draft back, so what the member sees is what Confirm will show.
  const [accentColor, setAccentColor] = useState(room.profile.accentColor);
  const [sectionOrder, setSectionOrder] = useState<string[]>(
    room.profile.sectionOrder.length > 0 ? room.profile.sectionOrder : PIMP_SECTION_LABELS.map((s) => s.id),
  );
  const [profileSongTrackId, setProfileSongTrackId] = useState<number | null>(room.profile.profileSongTrackId);
  const [nameStyle, setNameStyle] = useState<PimpNameStyle | null>(room.profile.nameStyle);
  const [chatNameColor, setChatNameColor] = useState(room.station.chatNameColor);
  const [chatTextColor, setChatTextColor] = useState(room.station.chatTextColor);
  const [welcomeLine, setWelcomeLine] = useState(room.station.welcomeLine);
  const [spotPick, setSpotPick] = useState<string>("");

  const artistSub = subscriptions.find((s) => s.kind === "artist_premium" && s.status !== "cancelled") ?? null;
  const hostSub = subscriptions.find((s) => s.kind === "host_premium" && s.status !== "cancelled") ?? null;
  const artistActive = myPremium?.artistPremiumActive === true;
  const hostActive = myPremium?.hostPremiumActive === true;
  const spotCredits = myPremium?.spotCredits ?? 0;
  // Founder comp (White, 2026-12-20): the founder holds both
  // premiums free — his tab shows them as founder-held, never a
  // price, a subscribe prompt or a cancel.
  const founderComp = myPremium?.founderComp === true;

  const subscribe = useMutation({
    mutationFn: ({ kind }: { kind: "artist_premium" | "host_premium" }) =>
      api.subscribePremium({ artistId: artist.id, kind, billing: "month", subscriberName: subscriberName.trim(), email: email.trim() }),
    onSuccess: (result) => {
      if (checkout.startCheckout(result)) return;
      setNotice(tr("You're in — your Premium is recorded. It turns all the way on the moment billing confirms."));
      invalidate();
    },
    onError: (e) => setError(e instanceof Error ? tr(e.message) : tr("That signup didn't go through.")),
  });

  const cancel = useMutation({
    mutationFn: (id: number) => api.cancelPremium({ subscriptionId: id }),
    onError: (e) => setError(e instanceof Error ? tr(e.message) : tr("Couldn't cancel that Premium.")),
    onSettled: () => {
      setConfirmCancelId(null);
      invalidate();
    },
  });

  const uploadAsset = useMutation({
    mutationFn: async ({ slot, file }: { slot: "profileBackground" | "profileBanner" | "profileDecal" | "tipPhoto" | "profileFrame" | "stationBackground" | "stationBanner" | "alertGraphic" | "stingAudio" | "stageFrame"; file: File }) => {
      const encoded = await fileToBase64(file);
      return api.uploadPimpAsset({ artistId: artist.id, slot, file: encoded });
    },
    onSuccess: () => { setError(""); invalidate(); },
    onError: (e) => setError(e instanceof Error ? tr(e.message) : tr("That upload didn't go through.")),
  });

  const deleteAsset = useMutation({
    mutationFn: (args: { slot: "profileBackground" | "profileBanner" | "profileDecal" | "tipPhoto" | "profileFrame" | "stationBackground" | "stationBanner" | "alertGraphic" | "stingAudio" | "stageFrame"; decalIndex?: number }) =>
      api.deletePimpAsset({ artistId: artist.id, slot: args.slot, decalIndex: args.decalIndex }),
    onSuccess: () => { setError(""); invalidate(); },
    onError: (e) => setError(e instanceof Error ? tr(e.message) : tr("Couldn't remove that.")),
  });

  const saveSettings = useMutation({
    mutationFn: (args: Parameters<typeof api.savePimpSettings>[0]) => api.savePimpSettings(args),
    onSuccess: () => { setError(""); invalidate(); },
    onError: (e) => setError(e instanceof Error ? tr(e.message) : tr("Couldn't save those settings.")),
  });

  const confirmSurface = useMutation({
    mutationFn: (surface: "profile" | "station") => api.confirmPimpRoom({ artistId: artist.id, surface }),
    onSuccess: () => { setError(""); setNotice(tr("Pimped Out — your setup is live.")); invalidate(); },
    onError: (e) => setError(e instanceof Error ? tr(e.message) : tr("Couldn't confirm that setup.")),
  });

  const uploadSpotReel = useMutation({
    mutationFn: async (file: File) => {
      const video = await fileToBase64(file);
      return api.uploadPremiumSpotReel({ artistId: artist.id, video });
    },
    onSuccess: () => { setError(""); invalidate(); },
    onError: (e) => setError(e instanceof Error ? tr(e.message) : tr("That reel didn't upload.")),
  });

  const deleteSpotReel = useMutation({
    mutationFn: (id: number) => api.deletePremiumSpotReel({ id }),
    onSuccess: () => invalidate(),
    onError: (e) => setError(e instanceof Error ? tr(e.message) : tr("Couldn't remove that reel.")),
  });

  const claimSpot = useMutation({
    mutationFn: (pick: string) => {
      const [kind, idRaw] = pick.split(":");
      const id = Number(idRaw);
      return kind === "spot" ? api.claimPremiumSpot({ spotReelId: id }) : api.claimPremiumSpot({ reelId: id });
    },
    onSuccess: () => { setError(""); setNotice(tr("Your spot is claimed — it's in the premium line for its 24 hours.")); setSpotPick(""); invalidate(); },
    onError: (e) => setError(e instanceof Error ? tr(e.message) : tr("Couldn't claim that spot.")),
  });

  const startSubscribe = (kind: "artist_premium" | "host_premium") => {
    if (!subscriberName.trim()) { setError(tr("Put the name that goes on the account.")); return; }
    if (!email.trim() || !email.includes("@")) { setError(tr("Enter a valid email — that's where billing goes.")); return; }
    setError("");
    setNotice("");
    subscribe.mutate({ kind });
  };

  const moveSection = (idx: number, dir: -1 | 1) => {
    setSectionOrder((prev) => {
      const next = [...prev];
      const j = idx + dir;
      if (j < 0 || j >= next.length) return prev;
      const tmp = next[idx]!;
      next[idx] = next[j]!;
      next[j] = tmp;
      return next;
    });
  };

  const planBlock = (kind: "artist_premium" | "host_premium") => {
    const isArtist = kind === "artist_premium";
    const plan = isArtist ? plans.artistPremium : plans.hostPremium;
    const sub = isArtist ? artistSub : hostSub;
    const active = isArtist ? artistActive : hostActive;
    const price = money(plan.priceCents);
    // A founder gift of this kind: the premium is on with no
    // subscription row behind it — the card says who it's from and
    // when it ends instead of pitching a subscribe.
    const gift = founderGrants.find((g) => g.artistId === artist.id && g.kind === kind && g.live) ?? null;
    return (
      <div className="mt-4 p-4">
        <h4 className="font-display text-base">{isArtist ? tr("ARTIST PREMIUM") : tr("HOST PREMIUM")} — {founderComp ? tr("FOUNDER — FREE") : `${price}/MO`}</h4>
        <p className="mt-1 text-sm text-[#cfcfd4]">
          {isArtist
            ? tr("The verified badge, 5 free boosts a month, a 24-hour front-page reel spot a month, and your profile, pimped your way.")
            : tr("The verified badge, 5 free boosts a month, a 24-hour front-page reel spot a month, top billing in Host Stations, a pinned welcome line in your live chat — and your station and live room, pimped your way. Plus your own station link (themajikroom.com/live/your-name), a second station, and a co-host who can run your shows.")}
        </p>
        {!isArtist && (
          <p className="mt-1 text-sm text-[#cfcfd4]">{tr("Host Premium includes the room itself — hosting comes with it.")}</p>
        )}
        {founderComp ? (
          <p className="mt-2 text-sm font-semibold" role="status">{tr("Founder — free. This Premium is yours: no subscription, no charge, ever. Your monthly boosts and reel spot credits land on their own.")}</p>
        ) : sub ? (
          <>
            <p className="mt-2 text-sm font-semibold" role="status">
              {active ? tr("On — your extras are live.") : tr("Recorded — status: {a}.", { a: sub.status })}
            </p>
            {error && <p role="alert" className="mt-2 text-sm text-[var(--accent)]">{error}</p>}
            {confirmCancelId === sub.id ? (
              <span className="mt-2 flex flex-wrap gap-2">
                <button type="button" disabled={cancel.isPending} onClick={() => cancel.mutate(sub.id)} className="inline-flex min-h-11 items-center px-3 py-2 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2 disabled:opacity-50">{cancel.isPending ? tr("Cancelling…") : tr("Tap again to cancel")}</button>
                <button type="button" disabled={cancel.isPending} onClick={() => setConfirmCancelId(null)} className="inline-flex min-h-11 items-center px-3 py-2 text-sm font-semibold disabled:opacity-50">{tr("Keep it")}</button>
              </span>
            ) : (
              <button type="button" disabled={cancel.isPending} onClick={() => setConfirmCancelId(sub.id)} className="mt-2 inline-flex min-h-11 items-center px-3 py-2 text-sm font-semibold disabled:opacity-50">{isArtist ? tr("Cancel Artist Premium") : tr("Cancel Host Premium")}</button>
            )}
            {!isArtist && (
              <p className="mt-1 text-xs text-[var(--dim)]">{tr("Cancelling Host Premium ends hosting with it — the room rides inside it. Your setup, banked boosts and spot credits stay saved either way.")}</p>
            )}
            {isArtist && (
              <p className="mt-1 text-xs text-[var(--dim)]">{tr("Your setup, banked boosts and spot credits stay saved — renew and everything comes right back.")}</p>
            )}
          </>
        ) : gift ? (
          <>
            <p className="mt-2 text-sm font-semibold" role="status">
              {tr("Gifted by the founder until {a} — on, no charge.", { a: new Date(gift.endsAt).toLocaleDateString(currentLocale(), { month: "long", day: "numeric", year: "numeric" }) })}
            </p>
            <p className="mt-1 text-xs text-[var(--dim)]">{tr("When the month ends it turns off unless you start it yourself — your setup, banked boosts and spot credits stay saved either way.")}</p>
          </>
        ) : (
          <>
            {!isArtist && hostSubscriptions.some((sub) => sub.status !== "cancelled") && (
              <p className="mt-2 text-sm font-semibold text-[#e8d9cf]">{tr("Already hosting on the old Basic plan? Host Premium costs the full {a}/month and replaces Basic — never doubled, and your room never closes.", { a: price })}</p>
            )}
            <button
              type="button"
              disabled={subscribe.isPending}
              onClick={() => startSubscribe(kind)}
              className="mt-3 inline-flex min-h-11 items-center px-3 py-2 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2 disabled:opacity-50"
            >
              {subscribe.isPending
                ? tr("Starting…")
                : tr("Turn on {a} — {b}/month", { a: plan.name, b: price })}
            </button>
          </>
        )}
      </div>
    );
  };

  // One Confirm for the whole room (White, 2026-12-21: make the tab
  // easier). Setting picks live in local state until Confirm; uploads
  // already sit in the server draft. Confirm saves any changed
  // settings first, then publishes every waiting surface — it is the
  // only publishing step, and it never locks: a confirmed room stays
  // fully editable, and Confirm lights up again on the next change.
  const draftSectionOrder = room.profile.sectionOrder.length > 0 ? room.profile.sectionOrder : PIMP_SECTION_LABELS.map((s) => s.id);
  const profileSettingsChanged =
    accentColor.trim() !== room.profile.accentColor ||
    profileSongTrackId !== room.profile.profileSongTrackId ||
    nameStyle !== room.profile.nameStyle ||
    JSON.stringify(sectionOrder) !== JSON.stringify(draftSectionOrder);
  const stationSettingsChanged =
    chatNameColor.trim() !== room.station.chatNameColor ||
    chatTextColor.trim() !== room.station.chatTextColor ||
    welcomeLine.trim() !== room.station.welcomeLine;
  const anythingToConfirm = room.profile.dirty || room.station.dirty || profileSettingsChanged || stationSettingsChanged;
  const roomLiveOut =
    !room.profile.dirty &&
    !room.station.dirty &&
    ((room.profile.confirmed && room.profile.liveHasContent) || (room.station.confirmed && room.station.liveHasContent));
  const confirmStatusLine = anythingToConfirm
    ? tr("You have changes that aren't live yet — Confirm saves them and puts them live.")
    : roomLiveOut
      ? tr("Pimped Out — your confirmed setup is live. Nothing is locked: change anything above, watch the preview, and Confirm again whenever you like.")
      : tr("Nothing to confirm yet — add a piece above and Confirm will be ready.");
  const confirmBusy = saveSettings.isPending || confirmSurface.isPending;
  const confirmAll = async () => {
    setError("");
    try {
      if (profileSettingsChanged) {
        await saveSettings.mutateAsync({ artistId: artist.id, surface: "profile", accentColor: accentColor.trim(), sectionOrder, profileSongTrackId, nameStyle });
      }
      if (stationSettingsChanged) {
        await saveSettings.mutateAsync({ artistId: artist.id, surface: "station", chatNameColor: chatNameColor.trim(), chatTextColor: chatTextColor.trim(), welcomeLine: welcomeLine.trim() });
      }
      if (room.profile.dirty || profileSettingsChanged) await confirmSurface.mutateAsync("profile");
      if (room.station.dirty || stationSettingsChanged) await confirmSurface.mutateAsync("station");
    } catch {
      // The failing mutation's onError already set the error line.
    }
  };
  const featuredSongTitle = profileSongTrackId != null ? ownTracks.find((t) => t.id === profileSongTrackId)?.title ?? null : null;
  // Preview captions: the preview renders the working draft, and the
  // caption says plainly what visitors see right now.
  const previewCaption = (surface: "profile" | "station") => {
    const state = surface === "profile" ? room.profile : room.station;
    if (state.confirmed && !state.dirty) return tr("This is exactly what visitors see right now.");
    if (state.confirmed) return tr("You're seeing your draft — visitors still see your last confirmed setup until you Confirm.");
    return tr("You're seeing your draft — visitors see the plain standard look until you Confirm.");
  };

  return (
    <div className="mt-4">
      <h3 className="font-display text-lg">{tr("PIMP MY ROOM")}</h3>
      <p className="mt-1 max-w-2xl text-sm text-[var(--dim)]">{tr("The house gives you the empty room and the hooks — every piece of furniture is yours. Work down each list, watch the preview change as you go, then hit the one Confirm at the bottom to make it live. Nothing shows until you confirm, confirming never locks you out — change anything and Confirm again — and a setup only renders while its Premium is on.")}</p>

      {notice && <p role="status" className="mt-3 text-sm font-semibold text-[#e8d9cf]">{notice}</p>}
      {error && <p role="alert" className="mt-3 text-sm text-[var(--accent)]">{error}</p>}

      {/* Profile workshop — Artist Premium's surface. The preview
          heads the half and renders the working draft, so every
          upload and pick below shows up in it as the member works. */}
      <div className="mt-4 p-4">
        <h4 className="font-display text-base">{tr("YOUR PROFILE")} — {artistActive ? tr("ARTIST PREMIUM ON") : tr("RIDES ARTIST PREMIUM")}</h4>
        {!artistActive && <p className="mt-1 text-sm text-[var(--dim)]">{tr("Build your draft now — it goes live when Artist Premium is on and you Confirm.")}</p>}
        <div className="mt-3 overflow-hidden rounded-[var(--radius)] border border-[var(--border)]">
          <div
            className="p-3"
            style={(room.profile.backgroundUrl || accentColor.trim()
              ? {
                  ...(room.profile.backgroundUrl
                    ? { backgroundImage: `linear-gradient(rgba(10,6,18,0.45), rgba(10,6,18,0.72)), url(${JSON.stringify(room.profile.backgroundUrl)})`, backgroundSize: "cover", backgroundPosition: "center" }
                    : {}),
                  ...(accentColor.trim() ? { "--accent": accentColor.trim() } : {}),
                }
              : undefined) as CSSProperties | undefined}
          >
            {room.profile.bannerUrl && <img src={room.profile.bannerUrl} alt="" className="mb-2 h-16 w-full rounded object-cover object-[50%_35%]" />}
            <div className="flex items-center gap-2">
              <img src={artist.avatarUrl ?? defaultAvatar} alt="" className="h-10 w-10 shrink-0 rounded-full object-cover" />
              <span className="font-display min-w-0 break-words text-base" style={pimpNameStyleProps(nameStyle) ?? (accentColor.trim() ? { color: accentColor.trim() } : undefined)}>{artist.name}</span>
              <span className="ml-auto inline-flex shrink-0 items-center rounded-full border px-3 py-1 text-xs font-bold" style={accentColor.trim() ? { color: accentColor.trim(), borderColor: accentColor.trim() } : undefined}>{tr("TIP")}</span>
            </div>
            {room.profile.decalUrls.length > 0 && (
              <div className="mt-2 flex flex-wrap items-center gap-2">
                {room.profile.decalUrls.map((url, i) => (
                  <img key={i} src={url} alt="" className="max-h-10 w-auto object-contain" />
                ))}
              </div>
            )}
            {featuredSongTitle && (
              <p className="mt-2 text-sm">
                <Star size={13} className="mr-1 inline align-[-2px] text-[var(--accent)]" />
                {tr("Featured song:")} <span className="font-semibold">{featuredSongTitle}</span>
              </p>
            )}
            {room.profile.tipPhotoUrl && (
              <p className="mt-2 flex items-center gap-2">
                <img src={room.profile.tipPhotoUrl} alt="" className="max-h-10 w-auto rounded object-contain" />
                <span className="text-xs text-[var(--dim)]">{tr("Your tip photo — it shows when someone opens tips on your profile.")}</span>
              </p>
            )}
            {!room.profile.backgroundUrl && !room.profile.bannerUrl && room.profile.decalUrls.length === 0 && !featuredSongTitle && !room.profile.tipPhotoUrl && !room.profile.profileFrameUrl && !nameStyle && (
              <p className="mt-2 text-sm text-[var(--dim)]">{tr("The plain standard look — no pieces set yet.")}</p>
            )}
          </div>
          <p className="bg-[var(--bg)] px-3 py-2 text-xs text-[var(--dim)]">{tr("PREVIEW — YOUR PROFILE.")} {previewCaption("profile")}</p>
        </div>
        <div className="mt-2 divide-y divide-[var(--border)]/60">
          <PimpAssetRow label={tr("Banner art")} url={room.profile.bannerUrl} accept="image/*" busy={uploadAsset.isPending} onPick={(f) => uploadAsset.mutate({ slot: "profileBanner", file: f })} onRemove={() => deleteAsset.mutate({ slot: "profileBanner" })} />
          <PimpAssetRow label={tr("Background picture")} url={room.profile.backgroundUrl} accept="image/*" busy={uploadAsset.isPending} onPick={(f) => uploadAsset.mutate({ slot: "profileBackground", file: f })} onRemove={() => deleteAsset.mutate({ slot: "profileBackground" })} />
          <PimpAssetRow label={tr("Tip photo — shows when someone opens tips on your profile")} url={room.profile.tipPhotoUrl} accept="image/*" busy={uploadAsset.isPending} onPick={(f) => uploadAsset.mutate({ slot: "tipPhoto", file: f })} onRemove={() => deleteAsset.mutate({ slot: "tipPhoto" })} />
          <PimpAssetRow label={tr("Picture frame — wraps your big profile photo")} url={room.profile.profileFrameUrl} accept="image/*" busy={uploadAsset.isPending} onPick={(f) => uploadAsset.mutate({ slot: "profileFrame", file: f })} onRemove={() => deleteAsset.mutate({ slot: "profileFrame" })} />
          <PimpAssetRow label={tr("Add a decal / graphic")} url={null} accept="image/*" busy={uploadAsset.isPending} onPick={(f) => uploadAsset.mutate({ slot: "profileDecal", file: f })} />
        </div>
        {room.profile.decalUrls.length > 0 && (
          <ul className="mt-1 space-y-1">
            {room.profile.decalUrls.map((url, i) => (
              <li key={i} className="flex items-center gap-3">
                <img src={url} alt="" className="max-h-12 w-auto max-w-[40%] object-contain" />
                <span className="text-xs text-[var(--dim)]">{tr("Decal {a}", { a: i + 1 })}</span>
                <button type="button" disabled={deleteAsset.isPending} onClick={() => deleteAsset.mutate({ slot: "profileDecal", decalIndex: i })} className="inline-flex min-h-11 items-center px-2 text-sm font-semibold text-[#ff5a6e] disabled:opacity-50">{tr("Remove")}</button>
              </li>
            ))}
          </ul>
        )}
        <div className="divide-y divide-[var(--border)]/60">
          <div className="py-2">
            <div className="flex flex-wrap items-center gap-3">
              <span className="min-w-32 flex-1 text-sm font-semibold"><label htmlFor="pimp-song">{tr("Featured song")}</label></span>
              <select id="pimp-song" value={profileSongTrackId ?? ""} onChange={(e) => setProfileSongTrackId(e.target.value ? Number(e.target.value) : null)} className="min-h-11 min-w-44 flex-1 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-2 py-2 text-sm">
                <option value="">{tr("None")}</option>
                {ownTracks.map((t) => (
                  <option key={t.id} value={t.id}>{t.title}</option>
                ))}
              </select>
            </div>
            <p className="mt-1 text-xs text-[var(--dim)]">{tr("Your featured song sits at the top of your Songs with its own play button — visitors tap play; nothing ever starts on its own.")}</p>
          </div>
          <PimpColorRow
            id="pimp-accent"
            label={tr("Accent color — paints your name and your buttons")}
            hint={tr("Tap a color and watch your name and the TIP button in the preview above repaint. Nothing goes public until you Confirm.")}
            value={accentColor}
            onChange={setAccentColor}
          />
          <div className="py-2">
            <p className="text-sm font-semibold">{tr("Name style — the lettering your name wears")}</p>
            <p className="mt-0.5 text-xs text-[var(--dim)]">{tr("Tap a style and watch your name in the preview above change. It shows on your profile, in the Artists list, in your live room and on your station row. Nothing goes public until you Confirm.")}</p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              {([
                { id: "graffiti", word: "Graffiti" },
                { id: "chrome", word: "Chrome" },
                { id: "fire", word: "Fire" },
              ] as { id: PimpNameStyle; word: string }[]).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={nameStyle === opt.id}
                  onClick={() => setNameStyle(nameStyle === opt.id ? null : opt.id)}
                  className={`inline-flex min-h-11 items-center rounded-[var(--radius)] border px-4 py-2 text-base ${nameStyle === opt.id ? "border-[var(--accent)] bg-[var(--surface)]" : "border-[var(--border)]"}`}
                >
                  <span style={pimpNameStyleProps(opt.id)}>{tr(opt.word)}</span>
                </button>
              ))}
              <button
                type="button"
                aria-pressed={nameStyle === null}
                onClick={() => setNameStyle(null)}
                className={`inline-flex min-h-11 items-center rounded-[var(--radius)] border px-4 py-2 text-sm font-semibold ${nameStyle === null ? "border-[var(--accent)] bg-[var(--surface)]" : "border-[var(--border)]"}`}
              >
                {tr("None")}
              </button>
            </div>
          </div>
          <div className="py-2">
            <p className="text-sm font-semibold">{tr("Section order on your profile")}</p>
            <ul className="mt-1 space-y-1">
              {sectionOrder.map((id, idx) => {
                const label = PIMP_SECTION_LABELS.find((s) => s.id === id)?.label ?? id;
                return (
                  <li key={id} className="flex items-center gap-2 text-sm">
                    <span className="min-w-24 flex-1 font-semibold">{tr(label)}</span>
                    <button type="button" disabled={idx === 0} onClick={() => moveSection(idx, -1)} aria-label={tr("Move {a} up", { a: tr(label) })} className="inline-flex min-h-11 items-center px-2 font-bold text-[var(--accent)] disabled:opacity-40"><ArrowUp size={15} /></button>
                    <button type="button" disabled={idx === sectionOrder.length - 1} onClick={() => moveSection(idx, 1)} aria-label={tr("Move {a} down", { a: tr(label) })} className="inline-flex min-h-11 items-center px-2 font-bold text-[var(--accent)] disabled:opacity-40"><ArrowDown size={15} /></button>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      </div>

      {/* Station workshop — Host Premium's surface, same shape as
          the profile half: preview at the head, then the staircase. */}
      <div className="mt-4 p-4">
        <h4 className="font-display text-base">{tr("YOUR LIVE ROOM")} — {hostActive ? tr("HOST PREMIUM ON") : tr("RIDES HOST PREMIUM")}</h4>
        {!hostActive && <p className="mt-1 text-sm text-[var(--dim)]">{tr("Build your draft now — it goes live when Host Premium is on and you Confirm.")}</p>}
        <div className="mt-3 overflow-hidden rounded-[var(--radius)] border border-[var(--border)]">
          <div
            className="p-3"
            style={room.station.backgroundUrl ? { backgroundImage: `linear-gradient(rgba(10,6,18,0.45), rgba(10,6,18,0.72)), url(${JSON.stringify(room.station.backgroundUrl)})`, backgroundSize: "cover", backgroundPosition: "center" } : undefined}
          >
            {room.station.bannerUrl && <img src={room.station.bannerUrl} alt="" className="mb-2 h-14 w-full rounded object-cover object-[50%_35%]" />}
            <p className="text-sm">
              <span className="font-bold" style={chatNameColor.trim() ? { color: chatNameColor.trim() } : undefined}>{artist.name}: </span>
              <span style={chatTextColor.trim() ? { color: chatTextColor.trim() } : undefined}>{welcomeLine.trim() || tr("Your welcome line pins at the top of your live chat — write it below.")}</span>
            </p>
            {room.station.alertGraphicUrl && <img src={room.station.alertGraphicUrl} alt="" className="mt-2 max-h-12 w-auto object-contain" />}
            {!room.station.backgroundUrl && !room.station.bannerUrl && !room.station.alertGraphicUrl && !room.station.stageFrameUrl && !welcomeLine.trim() && (
              <p className="mt-2 text-sm text-[var(--dim)]">{tr("The plain standard look — no pieces set yet.")}</p>
            )}
          </div>
          <p className="bg-[var(--bg)] px-3 py-2 text-xs text-[var(--dim)]">{tr("PREVIEW — YOUR LIVE ROOM.")} {previewCaption("station")}</p>
        </div>
        <div className="mt-2 divide-y divide-[var(--border)]/60">
          <PimpAssetRow label={tr("Live-room backdrop")} url={room.station.backgroundUrl} accept="image/*" busy={uploadAsset.isPending} onPick={(f) => uploadAsset.mutate({ slot: "stationBackground", file: f })} onRemove={() => deleteAsset.mutate({ slot: "stationBackground" })} />
          <PimpAssetRow label={tr("Station banner art")} url={room.station.bannerUrl} accept="image/*" busy={uploadAsset.isPending} onPick={(f) => uploadAsset.mutate({ slot: "stationBanner", file: f })} onRemove={() => deleteAsset.mutate({ slot: "stationBanner" })} />
          <PimpAssetRow label={tr("Tip / boost alert graphic")} url={room.station.alertGraphicUrl} accept="image/*" busy={uploadAsset.isPending} onPick={(f) => uploadAsset.mutate({ slot: "alertGraphic", file: f })} onRemove={() => deleteAsset.mutate({ slot: "alertGraphic" })} />
          <PimpAssetRow label={tr("Stage frame — wraps your whole station in your live room")} url={room.station.stageFrameUrl} accept="image/*" busy={uploadAsset.isPending} onPick={(f) => uploadAsset.mutate({ slot: "stageFrame", file: f })} onRemove={() => deleteAsset.mutate({ slot: "stageFrame" })} />

        </div>
        <div className="divide-y divide-[var(--border)]/60">
          <div className="py-2">
            <label htmlFor="pimp-welcome" className="text-sm font-semibold">{tr("Welcome line (pinned at the top of your live chat)")}</label>
            <input id="pimp-welcome" {...FIELDS.savePimpSettings.welcomeLine} value={welcomeLine} onChange={(e) => setWelcomeLine(e.target.value)} placeholder={tr("Welcome to my station…")} className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]" />
          </div>
          <div className="py-2">
            <p className="text-sm font-semibold">{tr("Chat colors — paint your name and your messages in your live room")}</p>
            <p className="mt-0.5 text-xs text-[var(--dim)]">{tr("Tap a color and watch the preview line above repaint — your name in the first color, your words in the second. Nothing goes public until you Confirm.")}</p>
            <div className="mt-1 grid gap-3 sm:grid-cols-2">
              <PimpColorRow
                id="pimp-chat-name-color"
                label={tr("Your name")}
                value={chatNameColor}
                onChange={setChatNameColor}
              />
              <PimpColorRow
                id="pimp-chat-text-color"
                label={tr("Your messages")}
                value={chatTextColor}
                onChange={setChatTextColor}
              />
            </div>
          </div>
        </div>
      </div>

      {/* One big Confirm at the bottom of the workshop — the only
          publishing step for the whole room. */}
      <div className="mt-6 border-t border-[var(--border)] px-4 pt-4">
        <p className="text-sm" role="status">{confirmStatusLine}</p>
        <button
          type="button"
          disabled={!anythingToConfirm || confirmBusy}
          onClick={() => void confirmAll()}
          className="mt-2 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-[var(--radius)] border-2 border-[var(--accent)] px-4 py-3 text-base font-bold text-[var(--accent)] disabled:opacity-40"
        >
          <Sparkles size={17} /> {confirmBusy ? tr("Confirming…") : tr("Confirm — make it live")}
        </button>
      </div>

      <h4 className="font-display mt-6 px-4 text-base">{tr("PREMIUM")}</h4>

      {!founderComp && (
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="pimp-name" className="text-sm font-medium">{tr("Your name")}</label>
          <input id="pimp-name" {...FIELDS.subscribePremium.subscriberName} value={subscriberName} onChange={(e) => setSubscriberName(e.target.value)} className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]" />
        </div>
        <div>
          <label htmlFor="pimp-email" className="text-sm font-medium">{tr("Billing email")}</label>
          <input id="pimp-email" {...FIELDS.subscribePremium.email} value={email} onChange={(e) => setEmail(e.target.value)} placeholder={tr("you@example.com")} className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]" />
        </div>
      </div>
      )}

      {planBlock("artist_premium")}
      {planBlock("host_premium")}
      {checkout.checkoutNode}

      {/* The monthly front-page reel spot: one credit per premium per
          cycle, banked until claimed. The spot carries the reel
          itself — no Reel Shelf required. */}
      <div className="mt-4 p-4">
        <h4 className="font-display text-base">{tr("FRONT-PAGE REEL SPOT")}</h4>
        <p className="mt-1 text-sm text-[#cfcfd4]">{tr("Every Premium drops one spot credit a month — a full 24 hours on the front page, in the premium line (separate from the paid Highlight line). Credits bank until you claim one.")}</p>
        <p className="mt-2 text-sm font-semibold" role="status">{tr("Spot credits banked: {a}", { a: spotCredits })}</p>
        {(artistActive || hostActive) && (
          <div className="mt-3">
            <p className="text-sm font-semibold">{tr("Spot reels — uploaded just for a spot")}</p>
            {spotReels.length === 0 && <p className="mt-1 text-xs text-[var(--dim)]">{tr("No spot reels yet. Upload one below, or claim a spot with a reel from your Reel Shelf.")}</p>}
            <ul className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-5">
              {spotReels.map((r) => (
                <li key={r.id} className="relative">
                  <video src={r.videoUrl} muted playsInline preload="metadata" className="aspect-[3/4] w-full rounded bg-black object-contain" />
                  <button type="button" disabled={deleteSpotReel.isPending} onClick={() => deleteSpotReel.mutate(r.id)} aria-label={tr("Remove this spot reel")} className="mt-1 inline-flex min-h-11 w-full items-center justify-center px-1 text-xs font-bold text-[#ff5a6e] disabled:opacity-50">{tr("Remove")}</button>
                </li>
              ))}
            </ul>
            <label className="mt-2 inline-flex min-h-11 cursor-pointer items-center px-2 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2">
              {tr("Upload a spot reel (10 seconds max)")}
              <input
                type="file"
                accept="video/*"
                className="sr-only"
                disabled={uploadSpotReel.isPending}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (f) uploadSpotReel.mutate(f);
                }}
              />
            </label>
          </div>
        )}
        {spotCredits > 0 && (shelfReels.length > 0 || spotReels.length > 0) ? (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <label htmlFor="pimp-spot-pick" className="text-sm font-medium">{tr("Claim a spot with")}</label>
            <select id="pimp-spot-pick" value={spotPick} onChange={(e) => setSpotPick(e.target.value)} className="min-h-11 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-2 py-2 text-sm">
              <option value="">{tr("Pick a reel…")}</option>
              {spotReels.map((r, i) => (
                <option key={`spot-${r.id}`} value={`spot:${r.id}`}>{tr("Spot reel {a}", { a: i + 1 })}</option>
              ))}
              {shelfReels.map((r, i) => (
                <option key={`shelf-${r.id}`} value={`shelf:${r.id}`}>{tr("Shelf reel {a}", { a: i + 1 })}</option>
              ))}
            </select>
            <button type="button" disabled={!spotPick || claimSpot.isPending} onClick={() => spotPick && claimSpot.mutate(spotPick)} className="inline-flex min-h-11 items-center px-3 py-2 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2 disabled:opacity-50">
              {claimSpot.isPending ? tr("Claiming…") : tr("Claim my 24 hours")}
            </button>
          </div>
        ) : spotCredits > 0 ? (
          <p className="mt-2 text-xs text-[var(--dim)]">{tr("Upload a spot reel above (or post one to your Reel Shelf) and you can claim your 24 hours.")}</p>
        ) : null}
        {mySpots.length > 0 && (
          <ul className="mt-3 space-y-1 text-sm">
            {mySpots.map((s) => (
              <li key={s.id} className="flex flex-wrap items-baseline gap-x-2">
                <span className="font-semibold">{s.status === "active" ? tr("On the front page now") : s.status === "queued" ? tr("In line — #{a}", { a: s.position }) : s.status === "done" ? tr("Ran its 24 hours") : tr("Skipped — the premium was off")}</span>
                {s.startsAt && s.endsAt && (
                  <span className="text-xs text-[var(--dim)]">
                    {new Date(s.startsAt).toLocaleDateString(currentLocale(), { month: "short", day: "numeric" })} → {new Date(s.endsAt).toLocaleDateString(currentLocale(), { month: "short", day: "numeric" })}
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function ReelShelfForm({ artist, shelfPlan, subscriptions }: { artist: Artist; shelfPlan: Platform["reelShelfPlan"]; subscriptions: ReelSub[]; viewerEmail?: string }) {
  const queryClient = useQueryClient();
  const [error, setError] = useState("");
  const [confirmCancelId, setConfirmCancelId] = useState<number | null>(null);

  const price = money(shelfPlan.priceCents); // $5.00
  const liveSub = subscriptions.find((s) => s.artistId === artist.id && s.status !== "cancelled") ?? null;

  // The shelf purchase door is gone (White, 2026-12-30): the shelf is
  // no longer sold. The display below — a live shelf, its reels and
  // the founder's comped shelf — stays exactly as it was.
  const cancel = useMutation({
    mutationFn: (id: number) => api.cancelReelShelf({ subscriptionId: id }),
    onError: (e) => setError(e instanceof Error ? tr(e.message) : tr("Couldn't cancel the Reel Shelf.")),
    onSettled: () => {
      setConfirmCancelId(null);
      void queryClient.invalidateQueries({ queryKey: ["platform"] });
    },
  });

  if (artist.isFounder) {
    // Founder comp (White, 2026-12-21): the shelf is already his,
    // free — no subscription row, no checkout, nothing to cancel.
    return (
      <div className="mt-4 p-4">
        <h3 className="font-display text-base">{tr("YOUR REEL SHELF — YOURS, FREE")}</h3>
        <p className="mt-2 text-sm text-[#cfcfd4]">{tr("Your shelf is on — free for the founder, no signup and no charge, ever. Your {a} reel slots are open: post reels right here on your Reel Shelf tab.", { a: shelfPlan.slots })}</p>
      </div>
    );
  }

  if (liveSub) {
    return (
      <div className="mt-4 p-4">
        <h3 className="font-display text-base">{tr("YOUR REEL SHELF —")} {price}/MO</h3>
        <p className="mt-2 text-sm text-[#cfcfd4]">{tr("Your shelf is on the")} {price}/month plan — {liveSub.status === "pending_stripe" ? tr("pending, starts charging when Stripe connects") : liveSub.status}{tr(".")} {liveSub.reelCount > 0 ? tr("{a} of {b} reel slots filled.", { a: liveSub.reelCount, b: shelfPlan.slots }) : tr("No reels up yet — post them right here on your Reel Shelf tab.")}</p>
        <p className="mt-2 text-sm text-[#cfcfd4]">{tr("Cancel anytime — your reels come down while the shelf is off and come back when you renew. Your songs, your profile and any host plan are never touched.")}</p>
        {error && <p role="alert" className="mt-2 text-sm text-[var(--accent)]">{error}</p>}
        {confirmCancelId === liveSub.id ? (
          <span className="mt-3 flex flex-wrap gap-2">
            <button type="button" disabled={cancel.isPending} onClick={() => cancel.mutate(liveSub.id)} className="inline-flex min-h-11 items-center px-3 py-2 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2 disabled:opacity-50">{cancel.isPending ? tr("Cancelling…") : tr("Tap again to cancel the Reel Shelf")}</button>
            <button type="button" disabled={cancel.isPending} onClick={() => setConfirmCancelId(null)} className="inline-flex min-h-11 items-center px-3 py-2 text-sm font-semibold disabled:opacity-50">{tr("Keep my shelf")}</button>
          </span>
        ) : (
          <button type="button" disabled={cancel.isPending} onClick={() => setConfirmCancelId(liveSub.id)} className="mt-3 inline-flex min-h-11 items-center px-3 py-2 text-sm font-semibold disabled:opacity-50">{tr("Cancel Reel Shelf")}</button>
        )}
      </div>
    );
  }

  return (
    <div className="mt-4 p-4">
      <h3 className="font-display text-base">{tr("REEL SHELF")}</h3>
      <p className="mt-2 text-sm text-[#cfcfd4]">{tr("The Reel Shelf isn't sold here anymore.")}</p>
    </div>
  );
}

function SubmitToHostPanel({
  hosts,
  initialHostId,
  ownTracks,
  submitterName,
  sessions,
  offlineSubmissions,
  viewer,
  onNeedLogin,
  onGoSignup,
  onUpload,
}: {
  hosts: Artist[];
  initialHostId?: number;
  ownTracks: Track[];
  submitterName: string;
  sessions: LiveSession[];
  offlineSubmissions: OfflineSubmission[];
  viewer: Viewer | null;
  onNeedLogin?: () => void;
  onGoSignup?: () => void;
  onUpload?: () => void;
}) {
  const queryClient = useQueryClient();
  // A station takes submissions when it's live on the platform, or when
  // the host takes them while offline.
  const submittableHosts = hosts.filter((h) => stationAcceptsSubmissions(h, sessions));
  // Only your own public songs can be submitted — profile-only songs
  // stay on your profile.
  const publicOwnTracks = ownTracks.filter((t) => !t.profileOnly);
  // Default station (White, 2026-12-21): the station THIS page
  // implies — the profile artist's own station when they host (on
  // your own profile, yours), otherwise the founder's station. The
  // old fallback ("first host who isn't you") landed everyone on
  // CRYPYO QUEEN no matter whose profile they were on. Your own
  // station stays in the list, labeled as yours.
  const contextArtistId = initialHostId ?? viewer?.artistId ?? null;
  const preferredHost = defaultStationHost(submittableHosts, contextArtistId);
  const [hostId, setHostId] = useState<number>(preferredHost?.id ?? 0);
  // The panel stays mounted while the viewer walks from profile to
  // profile — when the page context changes, the default follows it
  // (a station the viewer picked by hand on THIS page is left alone).
  const lastContextRef = useRef(contextArtistId);
  useEffect(() => {
    if (lastContextRef.current !== contextArtistId) {
      lastContextRef.current = contextArtistId;
      setHostId(preferredHost?.id ?? 0);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contextArtistId, preferredHost?.id]);
  const [trackId, setTrackId] = useState<number>(publicOwnTracks[0]?.id ?? 0);
  const submittableIds = submittableHosts.map((h) => h.id).join(",");
  const publicTrackIds = publicOwnTracks.map((t) => t.id).join(",");
  // Keep the picked station/track in step with the lists on screen, so
  // the station shown is always the station submitted to.
  useEffect(() => {
    if (!submittableHosts.some((h) => h.id === hostId)) setHostId(preferredHost?.id ?? 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [submittableIds]);
  useEffect(() => {
    if (!publicOwnTracks.some((t) => t.id === trackId)) setTrackId(publicOwnTracks[0]?.id ?? 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [publicTrackIds]);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const [submittedOffline, setSubmittedOffline] = useState(false);
  const [paidConfirmed, setPaidConfirmed] = useState(false);
  const host = submittableHosts.find((h) => h.id === hostId) ?? preferredHost;
  const selectedTrack = publicOwnTracks.find((t) => t.id === trackId) ?? publicOwnTracks[0] ?? null;
  const hostIsLive = host ? sessions.some((s) => s.hostArtistId === host.id) : false;
  const status = host ? submissionStatusFor(host, sessions, offlineSubmissions, submitterName) : null;
  // Paid submissions (White, 2026-12-31): a host who charges gates the
  // submit behind their pay door + the paid-confirm box. Free hosts
  // (price 0) keep the exact old flow.
  const submissionPrice = host?.submissionPriceCents ?? 0;

  const submitMut = useMutation({
    mutationFn: async () => api.submitTrackToLive({ hostArtistId: host?.id ?? 0, trackId: selectedTrack?.id ?? 0, submitterName: submitterName.trim() }),
    onSuccess: () => {
      setDone(true);
      setPaidConfirmed(false);
      void queryClient.invalidateQueries({ queryKey: ["platform"] });
    },
    onError: (e) => setError(e instanceof Error ? tr(e.message) : tr("That submission didn't go through.")),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!host) { setError(tr("No station is taking submissions right now — submissions open while a host is on air here, or when a host accepts them while offline.")); return; }
    if (!selectedTrack) { setError(tr("Pick one of your tracks to submit.")); return; }
    if (!submitterName.trim()) { setError(tr("Log in so the host knows whose track this is.")); return; }
    if (status?.limitReached) { setError(status.limitReason ?? "This station isn't taking submissions right now."); return; }
    if (submissionPrice > 0 && !paidConfirmed) { setError(tr("Pay through the host's link and check the box first.")); return; }
    setError("");
    setSubmittedOffline(!hostIsLive);
    submitMut.mutate();
  };

  if (!viewer) {
    return (
      <div className="mt-8 p-4">
        <h3 className="font-display text-base">{tr("SUBMIT A TRACK TO A HOST STATION")}</h3>
        <p className="mt-1 text-sm text-[var(--dim)]">{tr("Log in as an artist to send one of your tracks to this station's queue.")}</p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {onGoSignup && (
            <button type="button" onClick={onGoSignup} className="inline-flex items-center gap-2 px-4 py-2 font-bold text-[var(--accent)] underline underline-offset-4 decoration-2">
              <UserPlus size={16} />  {tr("Create my free profile")}</button>
          )}
          {onNeedLogin && (
            <button type="button" onClick={onNeedLogin} className="inline-flex items-center gap-2 px-4 py-2 font-semibold">
              <LogIn size={16} />  {tr("Log in")}</button>
          )}
        </div>
      </div>
    );
  }

  if (publicOwnTracks.length === 0) {
    return (
      <div className="mt-8 p-4">
        <h3 className="font-display text-base">{tr("SUBMIT A TRACK TO A HOST STATION")}</h3>
        <p className="mt-1 text-sm text-[var(--dim)]">{tr("Upload a track first — submissions send one of your own tracks to a host's live queue.")}</p>
        {onUpload && (
          <button type="button" onClick={onUpload} className="mt-3 inline-flex items-center gap-2 px-4 py-2.5 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2">
            <Upload size={16} />  {tr("Upload your first song")}</button>
        )}
      </div>
    );
  }

  if (submittableHosts.length === 0) {
    return (
      <div className="mt-8 p-4">
        <h3 className="font-display text-base">{tr("SUBMIT A TRACK TO A HOST STATION")}</h3>
        <p className="mt-1 text-sm text-[var(--dim)]">{tr("No station is taking submissions right now — submissions open while a host is on air here, or when a host accepts them while offline.")}</p>
        {hosts.length > 0 && (
          <ul className="mt-3 space-y-1 text-sm text-[var(--dim)]">
            {hosts.map((h) => (
              <li key={h.id}>{stationLabelFor(h)} — {h.name} · {tr("Not taking submissions while offline")}</li>
            ))}
          </ul>
        )}
      </div>
    );
  }

  if (done) {
    return (
      <div className="mt-8 p-4 text-center">
        <Check size={26} className="mx-auto text-[var(--accent)]" />
        <p className="mt-1 font-semibold">{tr("Submitted to")} {host?.stationName || host?.name}.</p>
        <p className="mx-auto mt-1 max-w-md text-sm text-[var(--dim)]">{submittedOffline ? tr("It's queued for the host's next live show. Tune in when they go live and listen for it.") : tr("It's in the live queue now. Tune in and listen for it.")}</p>
        <button type="button" onClick={() => setDone(false)} className="mt-3 px-4 py-2 text-sm font-semibold">{tr("Submit another")}</button>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="mt-8 space-y-3 p-4">
      <h3 className="font-display text-base">{tr("SUBMIT A TRACK TO A HOST STATION")}</h3>
      {hosts.length === 1 && hosts[0]?.id === viewer?.artistId && (
        <p className="text-sm font-semibold text-[#e8d9cf]">{tr("You're the only host right now, so your station is the only one listed. Other stations show here as soon as another host joins.")}</p>
      )}
      <div>
        <label htmlFor="submit-host" className="text-sm font-medium">{tr("Station")}</label>
        <select id="submit-host" value={host?.id ?? 0} onChange={(e) => { setHostId(Number(e.target.value)); setPaidConfirmed(false); }} className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none focus:border-[var(--accent)]">
          {hosts.map((h) => {
            const live = sessions.some((s) => s.hostArtistId === h.id);
            const accepting = stationAcceptsSubmissions(h, sessions);
            return (<option key={h.id} value={h.id} disabled={!accepting}>{stationLabelFor(h)} — {h.name}{h.id === viewer?.artistId ? tr(" · your station") : ""}{live ? tr(" · live now") : accepting ? tr(" · offline — plays when they go live") : tr(" · not taking submissions while offline")}</option>);
          })}
        </select>
      </div>
      <div>
        <label htmlFor="submit-track" className="text-sm font-medium">{tr("Your track")}</label>
        <select id="submit-track" value={selectedTrack?.id ?? 0} onChange={(e) => setTrackId(Number(e.target.value))} className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none focus:border-[var(--accent)]">
          {publicOwnTracks.map((t) => (<option key={t.id} value={t.id}>{t.title}</option>))}
        </select>
      </div>
      {submittableHosts.length === 1 && submittableHosts[0]?.id === viewer?.artistId && hosts.length > 1 && (
        <p className="text-sm text-[var(--dim)]">{tr("Only your station is taking submissions right now — the other hosts above are not taking submissions while offline.")}</p>
      )}
      <p className="text-sm text-[var(--dim)]">{tr("Submitting as")} <span className="font-semibold text-[var(--text)]">{submitterName}</span> {tr("to")} {host?.stationName || host?.name}{hostIsLive ? tr(" — live now.") : tr(" — offline, plays when they go live.")}</p>
      {submissionPrice > 0 && host && (
        <SubmissionChargeGate priceCents={submissionPrice} payUrl={host.payUrl} paidConfirmed={paidConfirmed} onPaidChange={setPaidConfirmed} />
      )}
      {status?.limitReached && <p role="alert" className="text-sm text-[var(--accent)]">{status.limitReason}</p>}
      {error && <p role="alert" className="text-sm text-[var(--accent)]">{error}</p>}
      <button type="submit" disabled={submitMut.isPending || !!status?.limitReached || (submissionPrice > 0 && !paidConfirmed)} className="inline-flex w-full items-center justify-center gap-2 px-4 py-2.5 font-bold text-[var(--accent)] underline underline-offset-4 decoration-2 disabled:opacity-50">
        <ListPlus size={16} /> {submitMut.isPending ? tr("Submitting…") : hostIsLive ? tr("Submit to the live queue") : tr("Submit — plays when they go live")}
      </button>
      <p className="text-xs text-[var(--dim)]">{tr("Submissions land in the host's queue in order")}{hostIsLive ? tr(" — live now") : tr(" — offline ones join the live queue when the host goes live")}{tr(".")}</p>
    </form>
  );
}

// Money summary at the top of the owner's Stats tab. Every figure is
// summed from the ledger rows already in the payload — tips where this
// artist is the tipped artist (artistShareCents), boosts on this host's
// station (hostShareCents), shop orders for this artist's products
// (artistShareCents). Those shares are the stored 90% kept amounts
// (legacy rows are split-normalized server-side), matching exactly how
// the Tips tab, Host tab and Shop sales list compute what was kept.
// Owner-only: rendered solely inside the isOwnProfile Stats tab, and the
// ledger rows themselves only ever reach the owner's browser.
function MoneySummary({ artist, data, onOpenTab }: { artist: Artist; data: Platform; onOpenTab: (tab: ProfileTab) => void }) {
  const keptFromTips = data.tips.filter((t) => t.artistId === artist.id).reduce((sum, t) => sum + t.artistShareCents, 0);
  const keptFromBoosts = data.boosts.filter((b) => b.hostArtistId === artist.id).reduce((sum, b) => sum + b.hostShareCents, 0);
  const keptFromShop = data.shopOrders.filter((o) => o.artistId === artist.id).reduce((sum, o) => sum + o.artistShareCents, 0);
  const totalKept = keptFromTips + keptFromBoosts + keptFromShop;
  const rows: { label: string; cents: number; tab: ProfileTab }[] = [
    { label: tr("Kept from tips"), cents: keptFromTips, tab: "tips" },
    ...(artist.isHost ? [{ label: tr("Kept from boosts"), cents: keptFromBoosts, tab: "host" as ProfileTab }] : []),
    { label: tr("Kept from shop sales"), cents: keptFromShop, tab: "shop" },
  ];
  return (
    <div className="mt-4 p-4">
      <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--dim)]">{tr("YOUR MONEY")}</p>
      <p className="mt-1 flex flex-wrap items-baseline gap-x-2">
        <span className="font-display text-3xl text-[var(--accent)]">{money(totalKept)}</span>
        <span className="text-sm font-semibold">{tr("Total kept")}</span>
      </p>
      <p className="mt-1 text-xs text-[var(--dim)]">{tr("Tips, boosts and shop sales run through your own link — you keep 100% of each.")}</p>
      <div className="mt-3 grid gap-2 sm:grid-cols-3">
        {rows.map((row) => (
          <button
            key={row.tab}
            type="button"
            onClick={() => onOpenTab(row.tab)}
            aria-label={tr("{a}: {b}", { a: row.label, b: money(row.cents) })}
            className="min-h-11 px-3 py-2.5 text-left"
          >
            <span className="block text-xs font-semibold text-[var(--dim)]">{row.label}</span>
            <span className="font-display mt-0.5 block text-lg">{money(row.cents)}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function TipsReceivedSection({ artist, tips, tipSplit }: { artist: Artist; tips: Tip[]; tipSplit: Platform["tipSplit"] }) {
  const mine = tips.filter((t) => t.artistId === artist.id);
  const gross = mine.reduce((s, t) => s + t.amountCents, 0);
  const kept = mine.reduce((s, t) => s + t.artistShareCents, 0);
  return (
    <div className="mt-8">
      <h3 className="font-display text-lg">{tr("TIPS YOU'VE RECEIVED")}</h3>
      <p className="mt-1 text-sm text-[var(--dim)]">{tr("You keep")} {tipSplit.artistPercent}{tr("% of every tip. Only you see this.")}</p>
      {artist.pimpProfile?.tipPhotoUrl && (
        <button
          type="button"
          aria-label={tr("See {a}'s tip photo full size", { a: artist.name })}
          onClick={() => openMedia([{ kind: "image", src: artist.pimpProfile!.tipPhotoUrl!, label: tr("{a}'s tip photo", { a: artist.name }), targetType: "photo", targetKey: `artist:${artist.id}:tip`, ownerArtistId: artist.id }])}
          className="mt-3 block w-full cursor-pointer"
        >
          <img src={artist.pimpProfile.tipPhotoUrl} alt="" className="max-h-32 w-full rounded-[var(--radius)] object-cover" />
        </button>
      )}
      <div className="mt-3 flex flex-wrap gap-x-6 gap-y-2 px-4 py-3 text-sm">
        <span><span className="font-display text-base">{money(gross)}</span> <span className="text-xs uppercase tracking-wider text-[var(--dim)]">{tr("Tipped total")}</span></span>
        <span><span className="font-display text-base text-[var(--accent)]">{money(kept)}</span> <span className="text-xs uppercase tracking-wider text-[var(--dim)]">{tr("You keep (")}{tipSplit.artistPercent}%)</span></span>
        <span><span className="font-display text-base">{mine.length}</span> <span className="text-xs uppercase tracking-wider text-[var(--dim)]">{pluralNoun(mine.length, "Tip", "Tips")}</span></span>
      </div>
      {mine.length === 0 ? (
        <p className="mt-3 text-sm text-[var(--dim)]">{tr("No tips yet. When a listener tips you or one of your tracks, it shows up here with its split.")}</p>
      ) : (
        <ul className="mt-3 space-y-2">
          {mine.map((tip) => (
            <li key={tip.id} className="px-4 py-3">
              <div className="flex items-baseline justify-between gap-3">
                <p className="text-sm"><span className="font-bold">{tip.tipperName}</span> {tr("tipped you")}{tip.trackTitle && <span className="text-[var(--dim)]"> · {tip.trackTitle}</span>}</p>
                <span className="font-display text-sm text-[var(--accent)]">{money(tip.amountCents)}</span>
              </div>
              <p className="mt-1 text-xs text-[var(--dim)]">{tr("You get")} {money(tip.artistShareCents)}</p>
              {tip.message && <p className="mt-1 text-sm text-[#cfcfd4]">“{tip.message}”</p>}
              <p className="mt-1 text-xs text-[var(--dim)]">{new Date(tip.createdAt).toLocaleDateString(currentLocale(), { month: "short", day: "numeric", year: "numeric" })}</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// The shop on a profile: visitors see the artist's products to buy,
// the owner sees the same grid plus listing and sales management.
function ShopManagerSection({ artist, products, orders, tracks, shopSplit, onBuy, onPlayTrack, isOwner, voterKey = "" }: {
  artist: Artist;
  products: ShopProduct[];
  orders: ShopOrder[];
  tracks: Track[];
  shopSplit: Platform["shopSplit"];
  onBuy: (p: ShopProduct) => void;
  onPlayTrack: (trackId: number) => void;
  isOwner: boolean;
  voterKey?: string;
}) {
  const queryClient = useQueryClient();
  const [showSell, setShowSell] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [manageError, setManageError] = useState("");
  const ownTracks = tracks.filter((t) => t.artistId === artist.id);
  const ownProducts = products.filter((p) => p.artistId === artist.id);
  const visibleProducts = isOwner ? ownProducts : ownProducts.filter((p) => p.active);
  const ownOrders = orders.filter((o) => o.artistId === artist.id);

  const remove = useMutation({
    mutationFn: (id: number) => api.deleteShopProduct({ id }),
    onSuccess: () => { setConfirmDeleteId(null); void queryClient.invalidateQueries({ queryKey: ["platform"] }); },
    onError: (e) => setManageError(e instanceof Error ? tr(e.message) : tr("Couldn't remove that product.")),
  });
  const toggleActive = useMutation({
    mutationFn: (args: { id: number; active: boolean }) => api.setShopProductActive(args),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["platform"] }),
    onError: (e) => setManageError(e instanceof Error ? tr(e.message) : tr("Couldn't update that product.")),
  });

  return (
    <div className="mt-8">
      <div className="flex flex-wrap items-center gap-3">
        <h3 className="font-display text-lg">{isOwner ? tr("YOUR SHOP") : tr("SHOP")}</h3>
        {isOwner && (
          <button type="button" onClick={() => setShowSell((v) => !v)} className="inline-flex items-center gap-1 px-4 py-2 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2">
            <Plus size={16} />  {tr("Price a song")}</button>
        )}
      </div>
      {isOwner ? (
        <p className="mt-2 max-w-2xl text-sm text-[#cfcfd4]">{tr("You set your own price on every item — each track and each merch item carries its own price that you pick. When it sells you keep")} {shopSplit.artistPercent}%.</p>
      ) : (
        <p className="mt-2 max-w-2xl text-sm text-[#cfcfd4]">{tr("Tracks and merch from {a} — every item carries a price they picked. The artist keeps {b}%.", { a: artist.name, b: shopSplit.artistPercent })}</p>
      )}
      {showSell && <ShopSellForm artists={[artist]} tracks={ownTracks} artistPercent={shopSplit.artistPercent} platformPercent={shopSplit.platformPercent} onDone={() => setShowSell(false)} />}
      {manageError && <p role="alert" className="mt-3 text-sm text-[var(--accent)]">{manageError}</p>}
      {visibleProducts.length === 0 && !showSell && <p className="mt-3 text-sm text-[var(--dim)]">{isOwner ? tr("Nothing listed yet — tap Price a song, pick your song, set your price.") : tr("Nothing in the shop yet.")}</p>}
      {visibleProducts.length > 0 && (
        <ul className="mt-4 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3 xl:grid-cols-4">
          {visibleProducts.map((p) => (
            <ShopProductCard key={p.id} product={p} voterKey={voterKey} onBuy={() => onBuy(p)} onPlayTrack={onPlayTrack} showManage={isOwner} isOwner={isOwner} onToggleActive={() => toggleActive.mutate({ id: p.id, active: !p.active })} onDelete={() => remove.mutate(p.id)} confirmDelete={confirmDeleteId === p.id} onAskDelete={() => setConfirmDeleteId(p.id)} onCancelDelete={() => setConfirmDeleteId(null)} busy={remove.isPending || toggleActive.isPending} />
          ))}
        </ul>
      )}
      {isOwner && (
        <>
          <h4 className="mt-6 text-sm font-bold uppercase tracking-wider text-[var(--dim)]">{tr("Your sales")}</h4>
          {ownOrders.length === 0 ? (
            <p className="mt-3 text-sm text-[var(--dim)]">{tr("No sales yet. When someone buys one of your items, it shows up here with its split.")}</p>
          ) : (
            <ul className="mt-3 space-y-2">
              {ownOrders.map((o) => (
                <li key={o.id} className="px-4 py-3">
                  <div className="flex items-baseline justify-between gap-3">
                    <p className="text-sm"><span className="font-bold">{o.buyerName}</span> {tr("bought")} <span className="font-semibold">{o.productTitle ?? tr("a shop item")}</span>{o.quantity > 1 ? <span className="text-[var(--dim)]"> × {o.quantity}</span> : null}</p>
                    <span className="font-display shrink-0 text-[var(--accent)]">{money(o.amountCents)}</span>
                  </div>
                  <p className="mt-1 text-xs text-[var(--dim)]">{o.productKind === "track" ? tr("Music download") : o.productKind === "digital" ? tr("Digital download") : o.productKind === "merch" ? tr("Merch") : tr("Shop")} {tr("· You get")} {money(o.artistShareCents)}</p>
                  <p className="mt-1 text-xs text-[var(--dim)]">{new Date(o.createdAt).toLocaleDateString(currentLocale(), { month: "short", day: "numeric", year: "numeric" })}</p>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}

function SubmissionSettingsSection({ artist, offlineSubmissions, sessions }: { artist: Artist; offlineSubmissions: OfflineSubmission[]; sessions: LiveSession[] }) {
  const queryClient = useQueryClient();
  const [acceptOffline, setAcceptOffline] = useState(artist.acceptOfflineSubmissions);
  const [maxQueue, setMaxQueue] = useState(artist.maxSubmissions != null ? String(artist.maxSubmissions) : "");
  const [maxPerDay, setMaxPerDay] = useState(artist.maxSubmissionsPerListenerPerDay != null ? String(artist.maxSubmissionsPerListenerPerDay) : "");
  const [priceDollars, setPriceDollars] = useState(dollarsInput(artist.submissionPriceCents));
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [priceError, setPriceError] = useState("");
  const [priceSaved, setPriceSaved] = useState(false);

  // Keep the form in step with the saved settings after a save refreshes them.
  useEffect(() => {
    setAcceptOffline(artist.acceptOfflineSubmissions);
    setMaxQueue(artist.maxSubmissions != null ? String(artist.maxSubmissions) : "");
    setMaxPerDay(artist.maxSubmissionsPerListenerPerDay != null ? String(artist.maxSubmissionsPerListenerPerDay) : "");
    setPriceDollars(dollarsInput(artist.submissionPriceCents));
  }, [artist.id, artist.acceptOfflineSubmissions, artist.maxSubmissions, artist.maxSubmissionsPerListenerPerDay, artist.submissionPriceCents]);

  const priceMut = useMutation({
    mutationFn: async () => {
      const raw = priceDollars.trim();
      const cents = raw === "" ? 0 : Math.round(Number(raw) * 100);
      if (!Number.isFinite(cents) || cents < 0 || cents > 20000) throw new Error(tr("Submission price must be between $0 and $200."));
      return api.setSubmissionPrice({ hostArtistId: artist.id, priceCents: cents });
    },
    onSuccess: () => {
      setPriceError("");
      setPriceSaved(true);
      void queryClient.invalidateQueries({ queryKey: ["platform"] });
    },
    onError: (e) => setPriceError(e instanceof Error ? tr(e.message) : tr("That price didn't save.")),
  });

  const pricePreviewCents = priceDollars.trim() === "" ? 0 : Math.round(Number(priceDollars) * 100);

  const saveMut = useMutation({
    mutationFn: async () => {
      const parseCap = (raw: string, label: string, max: number): number | null => {
        const v = raw.trim();
        if (v === "") return null;
        const n = Number(v);
        if (!Number.isInteger(n) || n < 1 || n > max) throw new Error(tr("{a} must be a whole number from 1 to {b}, or leave it blank for no limit.", { a: label, b: max }));
        return n;
      };
      return api.setSubmissionSettings({
        hostArtistId: artist.id,
        acceptOfflineSubmissions: acceptOffline,
        maxSubmissions: parseCap(maxQueue, "Max submissions in queue", 500),
        maxSubmissionsPerListenerPerDay: parseCap(maxPerDay, "Max per listener per day", 100),
      });
    },
    onSuccess: () => {
      setError("");
      setSaved(true);
      void queryClient.invalidateQueries({ queryKey: ["platform"] });
    },
    onError: (e) => setError(e instanceof Error ? tr(e.message) : tr("Those settings didn't save.")),
  });

  const pending = waitingSubmissionsFor(artist.id, sessions, offlineSubmissions);

  return (
    <div className="mt-8">
      <h4 className="font-display text-lg">{tr("SUBMISSION RULES")}</h4>
      <p className="mt-1 max-w-2xl text-sm text-[#cfcfd4]">
        {tr("You decide how submissions reach your station. Turn on offline submissions and listeners can send tracks even when you're not live — they queue up and join your live queue when you go live on the platform.")}</p>
      <div className="mt-3 space-y-3 p-4">
        <label className="flex cursor-pointer items-start gap-3 text-sm">
          <input
            type="checkbox"
            checked={acceptOffline}
            onChange={(e) => { setAcceptOffline(e.target.checked); setSaved(false); }}
            className="mt-0.5 h-4 w-4 accent-[var(--accent)]"
          />
          <span>
            <span className="font-semibold">{tr("Accept submissions while offline")}</span>
            <span className="mt-0.5 block text-xs text-[var(--dim)]">{tr("On for every host — turn it off anytime. While it's on, your station shows ACCEPTING SUBMISSIONS on the Live tab even when you're not on air.")}</span>
          </span>
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="sub-max-queue" className="text-sm font-medium">{tr("Max submissions in queue")}</label>
            <input
              id="sub-max-queue"
              {...FIELDS.setSubmissionSettings.maxSubmissions}
              value={maxQueue}
              onChange={(e) => { setMaxQueue(e.target.value); setSaved(false); }}
              placeholder={tr("No limit")}
              inputMode="numeric"
              className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]"
            />
            <p className="mt-1 text-xs text-[var(--dim)]">{tr("Blank means no limit. Counts your outstanding submissions — waiting offline ones plus unplayed ones in the live queue.")}</p>
          </div>
          <div>
            <label htmlFor="sub-max-per-day" className="text-sm font-medium">{tr("Max per listener per day")}</label>
            <input
              id="sub-max-per-day"
              {...FIELDS.setSubmissionSettings.maxSubmissionsPerListenerPerDay}
              value={maxPerDay}
              onChange={(e) => { setMaxPerDay(e.target.value); setSaved(false); }}
              placeholder={tr("No limit")}
              inputMode="numeric"
              className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]"
            />
            <p className="mt-1 text-xs text-[var(--dim)]">{tr("Blank means no limit. One listener can only send this many tracks to your station each day.")}</p>
          </div>
        </div>
        <div>
          <label htmlFor="sub-price" className="text-sm font-medium">{tr("Submission price")}</label>
          <input
            id="sub-price"
            type="text"
            inputMode="decimal"
            value={priceDollars}
            onChange={(e) => { setPriceDollars(e.target.value); setPriceSaved(false); }}
            onBlur={(e) => setPriceDollars(normalizePriceInput(e.target.value))}
            placeholder="0.00"
            className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]"
          />
          <p className="mt-1 text-xs text-[var(--dim)]">{tr("What artists pay to submit a song to your station. 0 = free.")}</p>
          {Number.isFinite(pricePreviewCents) && pricePreviewCents === 0 && (
            <p className="mt-1 text-xs font-semibold text-[var(--accent)]">{tr("Free — submissions to your station cost nothing.")}</p>
          )}
          {Number.isFinite(pricePreviewCents) && pricePreviewCents > 0 && (
            <p className="mt-1 text-xs text-[var(--dim)]">{tr("Artists pay through your own pay link and confirm in the submit panel — the site never touches the money.")}</p>
          )}
          {priceError && <p role="alert" className="mt-1 text-sm text-[var(--accent)]">{priceError}</p>}
          {priceSaved && <p className="mt-1 text-sm font-semibold text-[var(--accent)]">{tr("Saved — your submission price is live.")}</p>}
          <button
            type="button"
            onClick={() => priceMut.mutate()}
            disabled={priceMut.isPending}
            className="mt-2 inline-flex items-center gap-2 px-4 py-2.5 font-bold text-[var(--accent)] underline underline-offset-4 decoration-2 disabled:opacity-50"
          >
            <Check size={16} /> {priceMut.isPending ? tr("Saving…") : tr("Save submission price")}
          </button>
        </div>
        {error && <p role="alert" className="text-sm text-[var(--accent)]">{error}</p>}
        {saved && <p className="text-sm font-semibold text-[var(--accent)]">{tr("Saved — your submission rules are live.")}</p>}
        <button
          type="button"
          onClick={() => saveMut.mutate()}
          disabled={saveMut.isPending}
          className="inline-flex items-center gap-2 px-4 py-2.5 font-bold text-[var(--accent)] underline underline-offset-4 decoration-2 disabled:opacity-50"
        >
          <Check size={16} /> {saveMut.isPending ? tr("Saving…") : tr("Save submission rules")}
        </button>
      </div>
      <div className="mt-4">
          <h5 className="text-sm font-bold uppercase tracking-wider text-[var(--dim)]">{tr("Submissions waiting (")}{pending.length})</h5>
          {pending.length === 0 && <p className="mt-1 text-sm text-[var(--dim)]">{tr("No submissions waiting right now.")}</p>}
          <ul className="mt-2 space-y-2">
            {pending.map((s) => (
              <li key={s.key} className="px-4 py-3">
                <p className="flex flex-wrap items-center gap-2 text-sm"><span className="min-w-0 break-words"><span className="font-semibold">{s.trackTitle ?? tr("Untitled track")}</span> <span className="text-[var(--dim)]">· {s.trackArtistName ?? ""}</span></span> <span className="max-w-full break-words  text-[11px] font-bold leading-snug text-[var(--accent)]">{tr("WAITING")}</span>{s.isColdestBoost && <span className="word-gaps max-w-full break-words  text-[11px] font-bold leading-snug text-[#8fd0ff]">{tr("COLDEST OF THE WEEK — SHOW LOVE")}</span>}</p>
                <p className="mt-1 text-xs text-[var(--dim)]">{tr("Sent by")} {s.submittedBy || tr("a listener")}{s.createdAt ? ` · ${new Date(s.createdAt).toLocaleDateString(currentLocale(), { month: "short", day: "numeric" })}` : ""}{s.live ? tr(" · in your live queue now") : ""}</p>
              </li>
            ))}
          </ul>
          {pending.length > 0 && <p className="mt-2 text-xs text-[var(--dim)]">{pending.some((s) => s.live) ? tr("Live ones are in your queue now. Offline ones join the queue when you go live.") : tr("They join your live queue in order the next time you go live on the platform.")}</p>}
        </div>
    </div>
  );
}

// My House (White, 2027-01-01): a host's own membership house on
// their profile. Locked until the host pays the one-time $3 door
// fee through the founder's own pay link and confirms here — the
// door model, the site never touches the money. Once open, members
// join through the HOST's own pay link at the host's own price and
// the host keeps 100%. The house detail (members, chat, watchdog)
// comes from getHouse, never the platform payload — the server
// only sends the chat to the host, members and the founder.
type House = ApiResponse<typeof api, "getHouse">;

// A listener's public profile card (White, 2027-01-01): a name,
// a photo and a bio — the whole profile. It opens when a
// listener's name is tapped where it appears (a house member
// list, a house chat line, a blog comment). The owner gets the
// edit form right on the card — a new photo and a new bio, saved
// through the listener profile-edit action. No tabs, no follows:
// the card is the profile.
function ListenerProfileCard({ listener, isOwn, onClose }: {
  listener: ListenerAccount;
  isOwn: boolean;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [bio, setBio] = useState(listener.bio);
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [removePhoto, setRemovePhoto] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const save = useMutation({
    mutationFn: async () => {
      const avatar = photoFile ? await fileToBase64(photoFile) : undefined;
      return api.updateListenerProfile({
        bio: bio.trim(),
        avatar,
        removeAvatar: !photoFile && removePhoto ? true : undefined,
      });
    },
    onSuccess: () => {
      setSaved(true);
      setError("");
      setPhotoFile(null);
      setRemovePhoto(false);
      void queryClient.invalidateQueries({ queryKey: ["platform"] });
    },
    onError: (e) => setError(e instanceof Error ? tr(e.message) : tr("That didn't save — try again.")),
  });

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-[#08050e]/95 sm:items-center" role="dialog" aria-modal="true" aria-label={tr("{a}'s listener profile", { a: listener.name })} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="w-full max-w-md bg-[#1d1029] p-5 pb-safe">
        <div className="flex items-start justify-between">
          <h3 className="font-display text-lg">{tr("LISTENER PROFILE")}</h3>
          <button type="button" aria-label={tr("Close")} onClick={onClose} className="p-2 text-[var(--dim)]">
            <X size={20} /> {tr("Close")}
          </button>
        </div>
        <div className="mt-4 flex items-center gap-3">
          <img src={listener.avatarUrl ?? defaultAvatar} alt="" className="h-16 w-16 shrink-0 rounded-full object-cover" />
          <div className="min-w-0">
            <p className="truncate text-base font-bold">{listener.name}</p>
            <p className="text-xs font-bold uppercase tracking-wide text-[var(--dim)]">{tr("Listener")}</p>
          </div>
        </div>
        {listener.bio.trim() !== "" ? (
          <p className="mt-3 whitespace-pre-wrap break-words text-sm leading-relaxed text-[#e8d9cf]">{listener.bio}</p>
        ) : (
          <p className="mt-3 text-sm text-[var(--dim)]">{tr("No bio yet.")}</p>
        )}
        {isOwn && (
          <form className="mt-5 space-y-3" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
            <div>
              <label htmlFor="listener-card-bio" className="text-sm font-medium">{tr("Your bio")}</label>
              <textarea
                id="listener-card-bio"
                {...FIELDS.updateListenerProfile.bio}
                value={bio}
                onChange={(e) => { setBio(e.target.value); setSaved(false); }}
                rows={3}
                placeholder={tr("A line or two about you")}
                className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]"
              />
            </div>
            <div>
              <label htmlFor="listener-card-photo" className="text-sm font-medium">{tr("Profile photo")}</label>
              <input id="listener-card-photo" type="file" accept="image/*" onChange={(e) => { setPhotoFile(e.target.files?.[0] ?? null); setSaved(false); }} className="mt-1 block w-full text-sm text-[var(--dim)]" />
            </div>
            {listener.avatarUrl && !photoFile && (
              <label className="flex cursor-pointer items-start gap-3 text-sm">
                <input
                  type="checkbox"
                  checked={removePhoto}
                  onChange={(e) => { setRemovePhoto(e.target.checked); setSaved(false); }}
                  className="mt-0.5 h-4 w-4 accent-[var(--accent)]"
                />
                <span>{tr("Remove my photo")}</span>
              </label>
            )}
            {error && <p role="alert" className="text-sm text-[var(--accent)]">{error}</p>}
            {saved && <p className="text-sm font-semibold text-[var(--accent)]">{tr("Saved — your profile is updated.")}</p>}
            <button
              type="submit"
              disabled={save.isPending}
              className="inline-flex items-center gap-2 px-4 py-2.5 font-bold text-[var(--accent)] underline underline-offset-4 decoration-2 disabled:opacity-50"
            >
              <Check size={16} /> {save.isPending ? tr("Saving…") : tr("Save your profile")}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}

function MyHouseSection({
  artist,
  artists,
  viewer,
  listenerName,
  onListenerNameChange,
  founderName,
  listenerAccounts,
  onOpenListenerProfile,
}: {
  artist: Artist;
  artists: Artist[];
  viewer: Viewer | null;
  listenerName: string;
  onListenerNameChange: (n: string) => void;
  founderName: string;
  listenerAccounts: ListenerAccount[];
  onOpenListenerProfile: (listener: ListenerAccount) => void;
}) {
  const queryClient = useQueryClient();
  const isOwner = viewer?.artistId === artist.id;
  const viewerIsFounder =
    viewer?.artistId != null && artists.some((a) => a.id === viewer.artistId && a.isFounder);
  // A guest's membership lives under their typed name. The name
  // only reaches the query when they leave the field or join, so
  // typing doesn't refetch the house on every key.
  const [guestName, setGuestName] = useState(listenerName);
  const [nameCheck, setNameCheck] = useState(listenerName);
  const memberNameArg = viewer ? "" : nameCheck;
  const houseQuery = useQuery({
    queryKey: ["house", artist.id, viewer?.artistId ?? null, memberNameArg],
    queryFn: () => api.getHouse({ houseArtistId: artist.id, memberName: memberNameArg }),
    refetchInterval: 5000,
  });
  const house: House | undefined = houseQuery.data;
  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ["house", artist.id] });
    void queryClient.invalidateQueries({ queryKey: ["platform"] });
  };

  const [doorPaid, setDoorPaid] = useState(false);
  const [doorError, setDoorError] = useState("");
  const openMut = useMutation({
    mutationFn: () => api.openMyHouse({ hostArtistId: artist.id }),
    onSuccess: () => { setDoorError(""); invalidate(); },
    onError: (e) => setDoorError(e instanceof Error ? tr(e.message) : tr("Your house didn't open.")),
  });

  const [priceDollars, setPriceDollars] = useState("0.00");
  const [priceError, setPriceError] = useState("");
  const [priceSaved, setPriceSaved] = useState(false);
  const priceMut = useMutation({
    mutationFn: async () => {
      const raw = priceDollars.trim();
      const cents = raw === "" ? 0 : Math.round(Number(raw) * 100);
      if (!Number.isFinite(cents) || cents < 0 || cents > 20000) throw new Error(tr("Membership price must be between $0 and $200."));
      return api.setHousePrice({ hostArtistId: artist.id, priceCents: cents });
    },
    onSuccess: () => { setPriceError(""); setPriceSaved(true); invalidate(); },
    onError: (e) => setPriceError(e instanceof Error ? tr(e.message) : tr("That price didn't save.")),
  });

  const [pitch, setPitch] = useState("");
  const [welcome, setWelcome] = useState("");
  const [accent, setAccent] = useState("");
  const [dressError, setDressError] = useState("");
  const [dressSaved, setDressSaved] = useState(false);
  const seededFor = useRef<number | null>(null);
  useEffect(() => {
    if (!house || !house.open) return;
    if (seededFor.current === artist.id) return;
    seededFor.current = artist.id;
    setPriceDollars(dollarsInput(house.priceCents));
    setPitch(house.pitch);
    setWelcome(house.welcome);
    setAccent(house.accent ?? "");
    setBlogTitle(house.blogTitle);
    setBlogAccent(house.blogAccent ?? "");
  }, [house, artist.id]);
  const dressMut = useMutation({
    mutationFn: () =>
      api.updateHouse({
        hostArtistId: artist.id,
        pitch: pitch.trim(),
        welcome: welcome.trim(),
        accent: accent.trim() === "" ? null : accent.trim(),
      }),
    onSuccess: () => { setDressError(""); setDressSaved(true); invalidate(); },
    onError: (e) => setDressError(e instanceof Error ? tr(e.message) : tr("Your house didn't save.")),
  });

  const [joinPaid, setJoinPaid] = useState(false);
  const [joinError, setJoinError] = useState("");
  const joinMut = useMutation({
    mutationFn: () => api.joinHouse({ houseArtistId: artist.id, memberName: viewer ? "" : guestName.trim() }),
    onSuccess: () => {
      setJoinError("");
      if (!viewer) { onListenerNameChange(guestName.trim()); setNameCheck(guestName.trim()); }
      invalidate();
    },
    onError: (e) => setJoinError(e instanceof Error ? tr(e.message) : tr("That join didn't go through.")),
  });

  const [chatBody, setChatBody] = useState("");
  const [chatError, setChatError] = useState("");
  const postMut = useMutation({
    mutationFn: () => api.postHouseMessage({ houseArtistId: artist.id, body: chatBody.trim(), memberName: viewer ? "" : guestName.trim() }),
    onSuccess: () => { setChatBody(""); setChatError(""); invalidate(); },
    onError: (e) => setChatError(e instanceof Error ? tr(e.message) : tr("That message didn't go through.")),
  });
  const [reportedIds, setReportedIds] = useState<Set<number>>(new Set());
  const reportMut = useMutation({
    mutationFn: (messageId: number) => api.reportHouseMessage({ houseArtistId: artist.id, messageId, memberName: viewer ? "" : guestName.trim() }),
    onSuccess: (_data, messageId) => {
      setReportedIds((prev) => new Set(prev).add(messageId));
      setChatError("");
      invalidate();
    },
    onError: (e) => setChatError(e instanceof Error ? tr(e.message) : tr("That report didn't go through.")),
  });

  // House Blog: the host's composer, the per-post comment drafts,
  // and the blog's own dressing (heading + accent), seeded from
  // the house payload like the house dressing above. The blog
  // wears its own accent, scoped to the blog area — the house
  // keeps its color, the blog wears its own.
  const [blogBody, setBlogBody] = useState("");
  const [blogError, setBlogError] = useState("");
  const blogPostMut = useMutation({
    mutationFn: () => api.createHousePost({ hostArtistId: artist.id, body: blogBody.trim() }),
    onSuccess: () => { setBlogBody(""); setBlogError(""); invalidate(); },
    onError: (e) => setBlogError(e instanceof Error ? tr(e.message) : tr("That post didn't go through.")),
  });
  const [confirmDeletePostId, setConfirmDeletePostId] = useState<number | null>(null);
  const deletePostMut = useMutation({
    mutationFn: (postId: number) => api.deleteHousePost({ postId }),
    onSuccess: () => { setConfirmDeletePostId(null); setBlogError(""); invalidate(); },
    onError: (e) => setBlogError(e instanceof Error ? tr(e.message) : tr("That post didn't come down.")),
  });
  const [commentDrafts, setCommentDrafts] = useState<Record<number, string>>({});
  const commentMut = useMutation({
    mutationFn: (postId: number) =>
      api.commentHousePost({ houseArtistId: artist.id, postId, body: (commentDrafts[postId] ?? "").trim(), memberName: viewer ? "" : guestName.trim() }),
    onSuccess: (_data, postId) => {
      setCommentDrafts((prev) => ({ ...prev, [postId]: "" }));
      setBlogError("");
      invalidate();
    },
    onError: (e) => setBlogError(e instanceof Error ? tr(e.message) : tr("That comment didn't go through.")),
  });
  const reactMut = useMutation({
    mutationFn: (args: { postId: number; kind: "love" | "dislike" }) =>
      api.reactHousePost({ houseArtistId: artist.id, postId: args.postId, kind: args.kind, memberName: viewer ? "" : guestName.trim() }),
    onSuccess: () => { setBlogError(""); invalidate(); },
    onError: (e) => setBlogError(e instanceof Error ? tr(e.message) : tr("That reaction didn't land.")),
  });
  const [blogTitle, setBlogTitle] = useState("");
  const [blogAccent, setBlogAccent] = useState("");
  const [blogStyleError, setBlogStyleError] = useState("");
  const [blogStyleSaved, setBlogStyleSaved] = useState(false);
  const blogStyleMut = useMutation({
    mutationFn: () =>
      api.updateBlogStyle({
        hostArtistId: artist.id,
        title: blogTitle.trim(),
        accent: blogAccent.trim() === "" ? null : blogAccent.trim(),
      }),
    onSuccess: () => { setBlogStyleError(""); setBlogStyleSaved(true); invalidate(); },
    onError: (e) => setBlogStyleError(e instanceof Error ? tr(e.message) : tr("Your blog didn't save.")),
  });

  const myName = viewer
    ? artists.find((a) => a.id === viewer.artistId)?.name ?? viewer.displayName
    : guestName.trim();
  // A name that belongs to a signed-up listener (and carries no
  // artist id) opens their listener profile card on tap — in the
  // member list, the house chat and the blog comments alike.
  const listenerFor = (name: string) =>
    listenerAccounts.find((l) => l.name.trim().toLowerCase() === name.trim().toLowerCase()) ?? null;
  const listenerNameButton = (name: string, artistId: number | null, className: string) => {
    const account = artistId == null ? listenerFor(name) : null;
    if (!account) return <span className={className}>{name}</span>;
    return (
      <button
        type="button"
        onClick={() => onOpenListenerProfile(account)}
        aria-label={tr("Open {a}'s listener profile", { a: name })}
        className={`${className} text-left underline decoration-2 underline-offset-4`}
      >
        {name}
      </button>
    );
  };
  const houseStyle = (house?.accent
    ? { "--accent": house.accent }
    : undefined) as CSSProperties | undefined;
  const blogStyle = (house?.blogAccent
    ? { "--accent": house.blogAccent }
    : undefined) as CSSProperties | undefined;

  return (
    <div className="mt-8" style={houseStyle}>
      <h3 className="font-display text-lg">{tr("MY HOUSE")}</h3>
      {houseQuery.isLoading || !house ? (
        <p className="mt-2 text-sm text-[var(--dim)]">{tr("Loading the house…")}</p>
      ) : (
        <>
          {house.welcome.trim() !== "" && (
            <p className="mt-1 max-w-2xl text-sm font-semibold text-[#cfcfd4]">{house.welcome}</p>
          )}

          {!house.open && isOwner && (
            <div className="mt-3 max-w-2xl space-y-3">
              <p className="text-sm text-[#cfcfd4]">
                {tr("Your house is locked. A one-time {a} door fee through {b}'s own link opens it — after that the house is yours: your membership price, your members, your own chatroom, and you keep 100% of every membership. The site never touches the money.", { a: money(house.doorFeeCents), b: founderName })}
              </p>
              <PayDoor payUrl={house.founderPayUrl} label={<><BadgeDollarSign size={16} /> {tr("Pay the {a} door fee", { a: money(house.doorFeeCents) })}</>} className="inline-flex min-h-11 items-center gap-1.5 px-3 py-2 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2" />
              <label className="flex cursor-pointer items-start gap-3 text-sm">
                <input
                  type="checkbox"
                  checked={doorPaid}
                  onChange={(e) => setDoorPaid(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-[var(--accent)]"
                />
                <span>{tr("I paid through {a}'s link — open my house", { a: founderName })}</span>
              </label>
              {doorError && <p role="alert" className="text-sm text-[var(--accent)]">{doorError}</p>}
              <button
                type="button"
                onClick={() => openMut.mutate()}
                disabled={!doorPaid || openMut.isPending}
                className="inline-flex items-center gap-2 px-4 py-2.5 font-bold text-[var(--accent)] underline underline-offset-4 decoration-2 disabled:opacity-50"
              >
                <DoorOpen size={16} /> {openMut.isPending ? tr("Opening…") : tr("Open my house")}
              </button>
            </div>
          )}

          {!house.open && !isOwner && (
            <p className="mt-2 max-w-2xl text-sm text-[#cfcfd4]">{tr("{a}'s house isn't open yet.", { a: artist.name })}</p>
          )}

          {house.open && (
            <>
              <div className="mt-3 max-w-2xl">
                <h4 className="text-sm font-bold uppercase tracking-wider text-[var(--dim)]">{tr("What members get")}</h4>
                {house.pitch.trim() !== "" ? (
                  <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-[#e8d9cf]">{house.pitch}</p>
                ) : (
                  <p className="mt-1 text-sm text-[var(--dim)]">{tr("The host hasn't written what members get yet — members get whatever the host offers, including one-on-one time in the house chatroom.")}</p>
                )}
                <p className="mt-2 text-sm">
                  {house.priceCents === 0
                    ? <span className="font-semibold text-[var(--accent)]">{tr("Joining is free.")}</span>
                    : <span>{tr("Membership:")} <span className="font-semibold text-[var(--accent)]">{money(house.priceCents)}</span></span>}
                  {" · "}
                  {countLabel(house.memberCount, "{a} member", "{a} members")}
                </p>
              </div>

              {isOwner && (
                <div className="mt-6 max-w-2xl space-y-6">
                  <div>
                    <label htmlFor="house-price" className="text-sm font-medium">{tr("Membership price")}</label>
                    <input
                      id="house-price"
                      type="text"
                      inputMode="decimal"
                      value={priceDollars}
                      onChange={(e) => { setPriceDollars(e.target.value); setPriceSaved(false); }}
                      onBlur={(e) => setPriceDollars(normalizePriceInput(e.target.value))}
                      placeholder="0.00"
                      className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]"
                    />
                    <p className="mt-1 text-xs text-[var(--dim)]">{tr("What members pay to join your house, through your own pay link. 0 = free. You keep 100% — the site never touches membership money.")}</p>
                    {priceError && <p role="alert" className="mt-1 text-sm text-[var(--accent)]">{priceError}</p>}
                    {priceSaved && <p className="mt-1 text-sm font-semibold text-[var(--accent)]">{tr("Saved — your membership price is live.")}</p>}
                    <button
                      type="button"
                      onClick={() => priceMut.mutate()}
                      disabled={priceMut.isPending}
                      className="mt-2 inline-flex items-center gap-2 px-4 py-2.5 font-bold text-[var(--accent)] underline underline-offset-4 decoration-2 disabled:opacity-50"
                    >
                      <Check size={16} /> {priceMut.isPending ? tr("Saving…") : tr("Save membership price")}
                    </button>
                  </div>

                  <div>
                    <h4 className="font-display text-base">{tr("PIMP YOUR HOUSE")}</h4>
                    <div className="mt-2">
                      <label htmlFor="house-welcome" className="text-sm font-medium">{tr("Welcome line")}</label>
                      <input
                        id="house-welcome"
                        {...FIELDS.updateHouse.welcome}
                        value={welcome}
                        onChange={(e) => { setWelcome(e.target.value); setDressSaved(false); }}
                        placeholder={tr("The line over your door")}
                        className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]"
                      />
                    </div>
                    <div className="mt-3">
                      <label htmlFor="house-pitch" className="text-sm font-medium">{tr("What members get")}</label>
                      <textarea
                        id="house-pitch"
                        {...FIELDS.updateHouse.pitch}
                        value={pitch}
                        onChange={(e) => { setPitch(e.target.value); setDressSaved(false); }}
                        placeholder={tr("Tell members what this house gives them — your words, your offer.")}
                        rows={4}
                        className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]"
                      />
                    </div>
                    <PimpColorRow
                      id="house-accent"
                      label={tr("House accent color")}
                      hint={tr("Paints the buttons and headings inside your house.")}
                      value={accent}
                      onChange={(next) => { setAccent(next); setDressSaved(false); }}
                    />
                    {dressError && <p role="alert" className="mt-1 text-sm text-[var(--accent)]">{dressError}</p>}
                    {dressSaved && <p className="mt-1 text-sm font-semibold text-[var(--accent)]">{tr("Saved — your house is dressed.")}</p>}
                    <button
                      type="button"
                      onClick={() => dressMut.mutate()}
                      disabled={dressMut.isPending}
                      className="mt-2 inline-flex items-center gap-2 px-4 py-2.5 font-bold text-[var(--accent)] underline underline-offset-4 decoration-2 disabled:opacity-50"
                    >
                      <Check size={16} /> {dressMut.isPending ? tr("Saving…") : tr("Save your house")}
                    </button>
                  </div>

                  <div>
                    <h4 className="text-sm font-bold uppercase tracking-wider text-[var(--dim)]">{tr("Members")} ({house.members.length})</h4>
                    {house.members.length === 0 ? (
                      <p className="mt-1 text-sm text-[var(--dim)]">{tr("No members yet. When someone joins your house, they show up here.")}</p>
                    ) : (
                      <ul className="mt-2 space-y-1.5">
                        {house.members.map((m) => (
                          <li key={m.id} className="text-sm">
                            {listenerNameButton(m.memberName, m.memberArtistId, "font-semibold")}{" "}
                            <span className="text-xs text-[var(--dim)]">
                              {tr("joined")} {new Date(m.createdAt).toLocaleDateString(currentLocale(), { month: "short", day: "numeric", year: "numeric" })}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              )}

              {!isOwner && !house.isMember && !viewerIsFounder && (
                <div className="mt-5 max-w-2xl space-y-3">
                  {house.priceCents > 0 && (
                    <>
                      <p className="text-sm font-semibold">{tr("This host charges {a} to join the house.", { a: money(house.priceCents) })}</p>
                      <PayDoor payUrl={house.hostPayUrl} label={<><BadgeDollarSign size={16} /> {tr("Pay the host")}</>} className="inline-flex min-h-11 items-center gap-1.5 px-3 py-2 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2" />
                      <label className="flex cursor-pointer items-start gap-3 text-sm">
                        <input
                          type="checkbox"
                          checked={joinPaid}
                          onChange={(e) => setJoinPaid(e.target.checked)}
                          className="mt-0.5 h-4 w-4 accent-[var(--accent)]"
                        />
                        <span>{tr("I paid through the host's link — join the house")}</span>
                      </label>
                    </>
                  )}
                  {!viewer && (
                    <div>
                      <label htmlFor="house-join-name" className="text-sm font-medium">{tr("Your name")}</label>
                      <input
                        id="house-join-name"
                        {...FIELDS.joinHouse.memberName}
                        value={guestName}
                        onChange={(e) => setGuestName(e.target.value)}
                        onBlur={() => setNameCheck(guestName.trim())}
                        placeholder={tr("Your name")}
                        className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]"
                      />
                      <p className="mt-1 text-xs text-[var(--dim)]">{tr("Your membership and your words in the house chat live under this name.")}</p>
                    </div>
                  )}
                  {joinError && <p role="alert" className="text-sm text-[var(--accent)]">{joinError}</p>}
                  <button
                    type="button"
                    onClick={() => joinMut.mutate()}
                    disabled={joinMut.isPending || (house.priceCents > 0 && !joinPaid) || (!viewer && guestName.trim() === "")}
                    className="inline-flex items-center gap-2 px-4 py-2.5 font-bold text-[var(--accent)] underline underline-offset-4 decoration-2 disabled:opacity-50"
                  >
                    <Home size={16} /> {joinMut.isPending ? tr("Joining…") : tr("Join this house")}
                  </button>
                  <p className="text-xs text-[var(--dim)]">{tr("The host keeps 100% of the membership — the site never touches the money.")}</p>
                </div>
              )}

              {!isOwner && house.isMember && (
                <p className="mt-4 text-sm font-semibold text-[var(--accent)]">{tr("You're a member of this house.")}</p>
              )}

              {house.canChat && (
                <div className="mt-8 max-w-2xl" style={blogStyle}>
                  <h4 className="font-display text-base">
                    {house.blogTitle.trim() !== "" ? house.blogTitle : tr("HOUSE BLOG")}
                  </h4>

                  {isOwner && (
                    <div className="mt-3 space-y-6">
                      <form
                        onSubmit={(e) => { e.preventDefault(); if (blogBody.trim() !== "") blogPostMut.mutate(); }}
                      >
                        <label htmlFor="house-blog-post" className="text-sm font-medium">{tr("Write a blog post")}</label>
                        <textarea
                          id="house-blog-post"
                          {...FIELDS.createHousePost.body}
                          value={blogBody}
                          onChange={(e) => setBlogBody(e.target.value)}
                          placeholder={tr("Say it your way — your members are listening.")}
                          rows={4}
                          className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]"
                        />
                        <button
                          type="submit"
                          disabled={blogPostMut.isPending || blogBody.trim() === ""}
                          className="mt-2 inline-flex items-center gap-2 px-4 py-2.5 font-bold text-[var(--accent)] underline underline-offset-4 decoration-2 disabled:opacity-50"
                        >
                          <Send size={16} /> {blogPostMut.isPending ? tr("Posting…") : tr("Post to your blog")}
                        </button>
                      </form>

                      <div>
                        <h5 className="font-display text-sm">{tr("PIMP YOUR BLOG")}</h5>
                        <div className="mt-2">
                          <label htmlFor="house-blog-title" className="text-sm font-medium">{tr("Blog heading")}</label>
                          <input
                            id="house-blog-title"
                            {...FIELDS.updateBlogStyle.title}
                            value={blogTitle}
                            onChange={(e) => { setBlogTitle(e.target.value); setBlogStyleSaved(false); }}
                            placeholder={tr("The heading over your blog")}
                            className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]"
                          />
                        </div>
                        <PimpColorRow
                          id="blog-accent"
                          label={tr("Blog accent color")}
                          hint={tr("Paints the buttons and headings on your blog only — your house keeps its own color.")}
                          value={blogAccent}
                          onChange={(next) => { setBlogAccent(next); setBlogStyleSaved(false); }}
                        />
                        {blogStyleError && <p role="alert" className="mt-1 text-sm text-[var(--accent)]">{blogStyleError}</p>}
                        {blogStyleSaved && <p className="mt-1 text-sm font-semibold text-[var(--accent)]">{tr("Saved — your blog is dressed.")}</p>}
                        <button
                          type="button"
                          onClick={() => blogStyleMut.mutate()}
                          disabled={blogStyleMut.isPending}
                          className="mt-2 inline-flex items-center gap-2 px-4 py-2.5 font-bold text-[var(--accent)] underline underline-offset-4 decoration-2 disabled:opacity-50"
                        >
                          <Check size={16} /> {blogStyleMut.isPending ? tr("Saving…") : tr("Save your blog")}
                        </button>
                      </div>
                    </div>
                  )}

                  {blogError && <p role="alert" className="mt-3 text-sm text-[var(--accent)]">{blogError}</p>}

                  {house.posts.length === 0 ? (
                    <p className="mt-3 text-sm text-[var(--dim)]">{isOwner ? tr("Nothing on your blog yet — write the first post above.") : tr("Nothing on the blog yet.")}</p>
                  ) : (
                    <ul className="mt-4 space-y-7">
                      {house.posts.map((post) => (
                        <li key={post.id}>
                          <div className="flex items-baseline gap-2">
                            <span className="shrink-0 text-[11px] text-[#9a9aa2]">
                              {new Date(post.createdAt).toLocaleDateString(currentLocale(), { month: "short", day: "numeric" })} ·{" "}
                              {new Date(post.createdAt).toLocaleTimeString(currentLocale(), { hour: "numeric", minute: "2-digit" })}
                            </span>
                            {(isOwner || viewerIsFounder) &&
                              (confirmDeletePostId === post.id ? (
                                <span className="ml-auto flex shrink-0 flex-wrap items-center gap-x-2">
                                  <span className="text-xs font-bold text-[#ff5a6e]">{tr("Take this post down?")}</span>
                                  <button
                                    type="button"
                                    aria-label={tr("Confirm take this blog post down")}
                                    onClick={() => deletePostMut.mutate(post.id)}
                                    disabled={deletePostMut.isPending}
                                    className="inline-flex min-h-11 items-center gap-1 px-1 text-xs font-bold text-[#ff5a6e] underline underline-offset-4 disabled:opacity-50"
                                  >
                                    <Check size={14} /> {tr("Yes, take it down")}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeletePostId(null)}
                                    className="inline-flex min-h-11 items-center gap-1 px-1 text-xs font-bold"
                                  >
                                    <X size={14} /> {tr("Keep")}
                                  </button>
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  aria-label={tr("Take this blog post down")}
                                  onClick={() => setConfirmDeletePostId(post.id)}
                                  className="ml-auto inline-flex min-h-11 shrink-0 items-center gap-1 px-2 text-xs font-bold text-[#ff5a6e]"
                                >
                                  <Trash2 size={14} /> {tr("Take down")}
                                </button>
                              ))}
                          </div>
                          <p className="mt-1 whitespace-pre-wrap break-words text-sm leading-relaxed text-[#e8d9cf]">{post.body}</p>

                          <div className="mt-1 flex flex-wrap items-center gap-x-3">
                            <button
                              type="button"
                              disabled={reactMut.isPending}
                              onClick={() => reactMut.mutate({ postId: post.id, kind: "love" })}
                              aria-pressed={post.myReaction === "love"}
                              className={`inline-flex min-h-11 items-center gap-1.5 px-1 text-sm font-bold disabled:opacity-50 ${post.myReaction === "love" ? "text-[var(--accent)]" : ""}`}
                            >
                              <Heart size={15} /> {tr("Love")} · {post.loveCount}
                            </button>
                            <button
                              type="button"
                              disabled={reactMut.isPending}
                              onClick={() => reactMut.mutate({ postId: post.id, kind: "dislike" })}
                              aria-pressed={post.myReaction === "dislike"}
                              className={`inline-flex min-h-11 items-center gap-1.5 px-1 text-sm font-bold disabled:opacity-50 ${post.myReaction === "dislike" ? "text-[var(--accent)]" : ""}`}
                            >
                              <ThumbsDown size={15} /> {tr("Dislike")} · {post.dislikeCount}
                            </button>
                          </div>

                          {post.comments.length > 0 && (
                            <ul className="mt-1 space-y-2.5">
                              {post.comments.map((c) => (
                                <li key={c.id}>
                                  <div className="flex items-baseline gap-2">
                                    {listenerNameButton(c.authorName, c.authorArtistId, "min-w-0 break-words text-sm font-bold text-white")}
                                    <span className="shrink-0 text-[11px] text-[#9a9aa2]">
                                      {new Date(c.createdAt).toLocaleDateString(currentLocale(), { month: "short", day: "numeric" })} ·{" "}
                                      {new Date(c.createdAt).toLocaleTimeString(currentLocale(), { hour: "numeric", minute: "2-digit" })}
                                    </span>
                                  </div>
                                  <p className="mt-0.5 whitespace-pre-wrap break-words text-sm text-[#e8d9cf]">{c.body}</p>
                                </li>
                              ))}
                            </ul>
                          )}
                          <form
                            className="mt-2 flex items-start gap-2"
                            onSubmit={(e) => { e.preventDefault(); if ((commentDrafts[post.id] ?? "").trim() !== "") commentMut.mutate(post.id); }}
                          >
                            <input
                              aria-label={tr("Comment on this blog post")}
                              {...FIELDS.commentHousePost.body}
                              value={commentDrafts[post.id] ?? ""}
                              onChange={(e) => setCommentDrafts((prev) => ({ ...prev, [post.id]: e.target.value }))}
                              placeholder={tr("Comment…")}
                              className="min-w-0 flex-1 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]"
                            />
                            <button
                              type="submit"
                              disabled={commentMut.isPending || (commentDrafts[post.id] ?? "").trim() === ""}
                              className="inline-flex min-h-11 shrink-0 items-center gap-1.5 px-3 py-2 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2 disabled:opacity-50"
                            >
                              <Send size={15} /> {commentMut.isPending ? tr("Sending…") : tr("Comment")}
                            </button>
                          </form>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              {house.canChat ? (
                <div className="mt-6 max-w-2xl">
                  <h4 className="font-display text-base">{tr("HOUSE CHAT")}</h4>
                  {house.messages.length === 0 ? (
                    <p className="mt-2 text-sm text-[var(--dim)]">{tr("No messages yet — say the first word.")}</p>
                  ) : (
                    <ul className="mt-2 space-y-3">
                      {house.messages.map((m) => (
                        <li key={m.id}>
                          <div className="flex items-baseline gap-2">
                            {listenerNameButton(m.authorName, m.authorArtistId, "min-w-0 break-words text-sm font-bold text-white")}
                            <span className="shrink-0 text-[11px] text-[#9a9aa2]">
                              {new Date(m.createdAt).toLocaleDateString(currentLocale(), { month: "short", day: "numeric" })} ·{" "}
                              {new Date(m.createdAt).toLocaleTimeString(currentLocale(), { hour: "numeric", minute: "2-digit" })}
                            </span>
                            {m.authorName !== myName &&
                              (reportedIds.has(m.id) ? (
                                <span className="ml-auto shrink-0 px-2 text-xs font-semibold text-[var(--dim)]">{tr("Reported")}</span>
                              ) : (
                                <button
                                  type="button"
                                  disabled={reportMut.isPending}
                                  onClick={() => reportMut.mutate(m.id)}
                                  className="ml-auto inline-flex min-h-11 shrink-0 items-center gap-1 px-2 text-xs font-bold text-[var(--dim)] underline underline-offset-4 decoration-2 disabled:opacity-50"
                                >
                                  <Flag size={12} /> {tr("Report")}
                                </button>
                              ))}
                          </div>
                          <p className="mt-0.5 whitespace-pre-wrap break-words text-sm text-[#e8d9cf]">{m.body}</p>
                        </li>
                      ))}
                    </ul>
                  )}
                  {chatError && <p role="alert" className="mt-2 text-sm text-[var(--accent)]">{chatError}</p>}
                  <form
                    className="mt-3 flex items-start gap-2"
                    onSubmit={(e) => { e.preventDefault(); if (chatBody.trim() !== "") postMut.mutate(); }}
                  >
                    <input
                      aria-label={tr("Message the house")}
                      {...FIELDS.postHouseMessage.body}
                      value={chatBody}
                      onChange={(e) => setChatBody(e.target.value)}
                      placeholder={tr("Message the house…")}
                      className="min-w-0 flex-1 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]"
                    />
                    <button
                      type="submit"
                      disabled={postMut.isPending || chatBody.trim() === ""}
                      className="inline-flex min-h-11 shrink-0 items-center gap-1.5 px-3 py-2 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2 disabled:opacity-50"
                    >
                      <Send size={15} /> {postMut.isPending ? tr("Sending…") : tr("Send")}
                    </button>
                  </form>
                </div>
              ) : (
                <p className="mt-5 max-w-2xl text-sm text-[var(--dim)]">{tr("The house chatroom is for its members — join the house to step inside.")}</p>
              )}

              {isOwner && viewerIsFounder && (
                <div className="mt-8 max-w-2xl">
                  <h4 className="font-display text-base">{tr("HOUSE WATCHDOG")}</h4>
                  <p className="mt-1 text-sm text-[var(--dim)]">{tr("Messages flagged for disrespect in any house land here. A flag is a heads-up only — nothing is punished on its own.")}</p>
                  {house.reports.length === 0 ? (
                    <p className="mt-2 text-sm text-[var(--dim)]">{tr("No flags yet.")}</p>
                  ) : (
                    <ul className="mt-2 space-y-3">
                      {house.reports.map((r) => (
                        <li key={r.id}>
                          <p className="text-sm">
                            <span className="font-bold">{r.houseName}</span>{" "}
                            <span className="text-[var(--dim)]">· {tr("flagged by")} {r.reporterName} · {new Date(r.createdAt).toLocaleDateString(currentLocale(), { month: "short", day: "numeric" })}</span>
                          </p>
                          <p className="mt-0.5 break-words text-sm text-[#e8d9cf]">
                            <span className="font-semibold">{r.messageAuthorName}:</span> {r.messageBody}
                          </p>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}

function HostSection({ data, artist, onGoLive, viewerEmail }: { data: Platform; artist: Artist; onGoLive: () => void; viewerEmail?: string }) {
  const boosts = data.boosts.filter((b) => b.hostArtistId === artist.id);
  const freeGrant = data.freeHostMonths.find((g) => g.artistId === artist.id && g.status === "active") ?? null;
  const giftGrant = data.founderGrants.find((g) => g.artistId === artist.id && g.kind === "host" && g.live) ?? null;
  if (!artist.isHost) {
    return (
      <>
        <BecomeHostForm artist={artist} hostPlan={data.hostPlan} subscriptions={data.hostSubscriptions} freeGrant={freeGrant} giftGrant={giftGrant} viewerEmail={viewerEmail} freeBoostsBalance={data.viewer?.freeBoostsBalance ?? 0} hostPremiumPriceCents={data.premiumPlans.hostPremium.priceCents} />
      </>
    );
  }
  return (
    <div className="mt-8">
      <div className="flex flex-wrap items-center gap-3">
        <h3 className="font-display text-lg">{tr("YOUR STATION")}{artist.stationName ? ` — ${artist.stationName}` : ""}</h3>
        <span className=" text-[11px] font-bold text-[var(--accent)]">{tr("HOST")}</span>
        <button type="button" onClick={onGoLive} className="inline-flex items-center gap-1 whitespace-nowrap px-3 py-1.5 text-xs font-bold text-[#ff5a6e]">
          <RadioTower size={13} />  {tr("Open the Live tab")}</button>
      </div>
      {/* No "Free boosts left" line here (White, 2026-12-21): the
          host plan card directly below (BecomeHostForm) already
          states the balance — it was said twice in this intro. */}
      <p className="mt-2 max-w-2xl text-sm text-[#cfcfd4]">{tr("Run it live from here, set your own boost prices and submission rules, and watch the boosts land. A boost puts a track on your station featured up top — boosts run through your own money link, set in your profile tools.")}</p>
      <BecomeHostForm artist={artist} hostPlan={data.hostPlan} subscriptions={data.hostSubscriptions} freeGrant={freeGrant} giftGrant={giftGrant} viewerEmail={viewerEmail} freeBoostsBalance={data.viewer?.freeBoostsBalance ?? 0} hostPremiumPriceCents={data.premiumPlans.hostPremium.priceCents} />
      <GoLivePanel surface="profile" ownerArtistId={artist.id} artists={data.artists} stations={data.stations} sessions={data.liveSessions} songRequests={data.songRequests} tracks={data.tracks} offlineSubmissions={data.offlineSubmissions} />
      <SubmissionSettingsSection artist={artist} offlineSubmissions={data.offlineSubmissions} sessions={data.liveSessions} />
      <HostBoostPricingManager artists={[artist]} defaultTiers={data.boostTiers} hostPercent={data.boostSplit.hostPercent} platformPercent={data.boostSplit.platformPercent} lockHostId={artist.id} />
      {boosts.length > 0 && (
        <>
          <h4 className="mt-6 text-sm font-bold uppercase tracking-wider text-[var(--dim)]">{tr("Boosts on your station")}</h4>
          <ul className="mt-3 space-y-2">
            {boosts.map((boost) => (
              <li key={boost.id} className="px-4 py-3">
                <div className="flex items-baseline justify-between gap-3">
                  <p className="text-sm"><span className="font-bold">{boost.boosterName}</span> {tr("boosted")} <span className="font-semibold">{boost.trackTitle ?? tr("a track")}</span></p>
                  <span className="font-display shrink-0 text-[var(--accent)]">{boost.paymentStatus === "free" ? tr("FREE") : money(boost.amountCents)}</span>
                </div>
                <p className="mt-1 text-xs text-[var(--dim)]">{boost.paymentStatus === "free" ? <>{boost.tierName} {tr("tier · Free host boost · Featured on the station")}</> : <>{boost.tierName} {tr("tier · You get")} {money(boost.hostShareCents)} {tr("· Featured on the station")}</>}</p>
                {boost.message && <p className="mt-1 text-sm text-[#cfcfd4]">“{boost.message}”</p>}
                <p className="mt-1 text-xs text-[var(--dim)]">{new Date(boost.createdAt).toLocaleDateString(currentLocale(), { month: "short", day: "numeric", year: "numeric" })}</p>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function ArtistGallery({ artist, isOwner }: { artist: Artist; isOwner?: boolean }) {
  const queryClient = useQueryClient();
  const [showAdd, setShowAdd] = useState(false);
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [caption, setCaption] = useState("");
  const [error, setError] = useState("");
  const [confirmRemoveId, setConfirmRemoveId] = useState<number | null>(null);

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["platform"] });

  const add = useMutation({
    mutationFn: async () => {
      if (!photoFile) throw new Error(tr("Pick a picture first."));
      const photo = await fileToBase64(photoFile);
      return api.addArtistPhoto({ artistId: artist.id, caption: caption.trim(), photo });
    },
    onSuccess: () => {
      void invalidate();
      setPhotoFile(null);
      setCaption("");
      setShowAdd(false);
      setError("");
    },
    onError: (e) => setError(e instanceof Error ? tr(e.message) : tr("Couldn't add that picture.")),
  });

  const remove = useMutation({
    mutationFn: (id: number) => api.deleteArtistPhoto({ id }),
    onSuccess: () => {
      void invalidate();
      setConfirmRemoveId(null);
    },
    onError: (e) => setError(e instanceof Error ? tr(e.message) : tr("Couldn't remove that picture.")),
  });

  return (
    <div className="mt-3">
      <div className="flex items-center justify-between">
        <h4 className="text-xs font-bold tracking-wide text-[var(--dim)]">
          {tr("PICTURES")} · {tr("{a} of {b} photos", { a: artist.photos.length, b: 12 })}
        </h4>
        {isOwner && (
          <button
            type="button"
            onClick={() => setShowAdd((v) => !v)}
            disabled={artist.photos.length >= 12}
            className="inline-flex min-h-11 items-center gap-1 px-2.5 text-xs font-bold text-[var(--accent)] disabled:opacity-50"
          >
            <ImagePlus size={14} />  {tr("Add picture")}</button>
        )}
      </div>

      {isOwner && artist.photos.length >= 12 && <p className="mt-1 text-xs text-[var(--dim)]">{tr("Gallery full — 12 of 12 photos. Remove one to add another.")}</p>}
      {artist.photos.length > 0 ? (
        <ul className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-4">
          {artist.photos.map((photo, photoIndex) => (
            <li key={photo.id} className="relative">
              <button
                type="button"
                aria-label={tr("See {a} full size", { a: photo.caption || tr("picture on {a}'s profile", { a: artist.name }) })}
                onClick={() =>
                  openMedia(
                    artist.photos.map((p) => ({
                      kind: "image" as const,
                      src: p.url,
                      label: p.caption || tr("Picture on {a}'s profile", { a: artist.name }),
                      targetType: "photo" as const,
                      targetKey: `artist:${artist.id}:photo:${p.id}`,
                      ownerArtistId: artist.id,
                    })),
                    photoIndex,
                  )
                }
                className="block w-full cursor-pointer"
              >
                <img src={photo.url} alt={photo.caption || tr("Picture on {a}'s profile", { a: artist.name })} className="aspect-square w-full rounded object-cover" />
              </button>
              {photo.caption && <p className="mt-1 break-words text-xs text-[var(--dim)]">{photo.caption}</p>}
              {isOwner && (confirmRemoveId === photo.id ? (
                <span className="mt-1 flex flex-wrap items-center gap-x-2">
                  <span className="text-xs font-bold text-[#ff5a6e]">{tr("Remove this photo?")}</span>
                  <button
                    type="button"
                    aria-label={tr("Confirm remove {a}", { a: photo.caption || "picture" })}
                    onClick={() => remove.mutate(photo.id)}
                    disabled={remove.isPending}
                    className="inline-flex min-h-11 items-center gap-1 px-1 text-xs font-bold text-[#ff5a6e] underline underline-offset-4 disabled:opacity-50"
                  >
                    <Check size={14} /> {tr("Yes, remove")}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmRemoveId(null)}
                    className="inline-flex min-h-11 items-center gap-1 px-1 text-xs font-bold"
                  >
                    <X size={14} /> {tr("Keep")}
                  </button>
                </span>
              ) : (
                <button
                  type="button"
                  aria-label={tr("Remove {a} from {b}'s profile", { a: photo.caption || "picture", b: artist.name })}
                  onClick={() => setConfirmRemoveId(photo.id)}
                  className="mt-1 inline-flex min-h-11 items-center gap-1 px-1 text-xs font-bold text-[#ff5a6e]"
                >
                  <Trash2 size={14} /> {tr("Remove")}
                </button>
              ))}
            </li>
          ))}
        </ul>
      ) : (
        !showAdd && <p className="mt-1 text-xs text-[var(--dim)]">{isOwner ? tr("No pictures yet — add some so people can see who's behind the music.") : tr("No pictures yet.")}</p>
      )}

      {showAdd && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!photoFile) {
              setError(tr("Pick a picture first."));
              return;
            }
            setError("");
            add.mutate();
          }}
          className="mt-2 p-3"
        >
          <div className="space-y-3">
            <ImagePicker id={`gallery-photo-${artist.id}`} label={tr("Picture")} file={photoFile} onPick={setPhotoFile} />
            <div>
              <label htmlFor={`gallery-caption-${artist.id}`} className="text-sm font-medium">{tr("Caption (optional)")}</label>
              <input
                id={`gallery-caption-${artist.id}`}
                {...FIELDS.addArtistPhoto.caption}
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
                placeholder={tr("In the studio, on stage…")}
                className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]"
              />
            </div>
          </div>
          {error && <p role="alert" className="mt-2 text-sm text-[var(--accent)]">{error}</p>}
          <div className="mt-3 flex gap-2">
            <button type="submit" disabled={add.isPending} className="flex-1 px-4 py-2 font-bold text-[var(--accent)] underline underline-offset-4 decoration-2 disabled:opacity-50">
              {add.isPending ? tr("Adding…") : tr("Add picture")}
            </button>
            <button
              type="button"
              onClick={() => {
                setShowAdd(false);
                setPhotoFile(null);
                setCaption("");
                setError("");
              }}
              className="px-4 py-2 font-semibold"
            >
              {tr("Cancel")}</button>
          </div>
        </form>
      )}
      {!showAdd && error && <p role="alert" className="mt-2 text-sm text-[var(--accent)]">{error}</p>}
    </div>
  );
}

function ArtistReels({ artist, data, isOwner }: { artist: Artist; data: Platform; isOwner?: boolean }) {
  const queryClient = useQueryClient();
  const [showAdd, setShowAdd] = useState(false);
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [error, setError] = useState("");
  const [confirmRemoveId, setConfirmRemoveId] = useState<number | null>(null);
  const [sharedIds, setSharedIds] = useState<Set<number>>(new Set());
  const [highlightTargetId, setHighlightTargetId] = useState<number | null>(null);
  const [highlightNotice, setHighlightNotice] = useState("");

  const slots = data.reelShelfPlan.slots;
  // The payload only carries this artist's reels while their shelf is
  // live; the owner's own subscription row (also owner-only in the
  // payload) carries the true count either way.
  const artistReels = data.reels.filter((r) => r.artistId === artist.id);
  const mySub = isOwner ? (data.reelSubscriptions.find((s) => s.artistId === artist.id) ?? null) : null;
  const myReelCount = mySub?.reelCount ?? artistReels.length;
  // The server's word on the shelf (artist.hasActiveShelf) already
  // counts the founder's free comp — he holds no subscription row,
  // so his shelf reads live from the flag, never from a row.
  const shelfLive = artist.hasActiveShelf || (mySub != null && mySub.status !== "cancelled" && (!data.paymentsEnabled || mySub.status === "active"));

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ["platform"] });
    void queryClient.invalidateQueries({ queryKey: ["communityRoom"] });
  };

  const add = useMutation({
    mutationFn: async () => {
      if (!videoFile) throw new Error(tr("Pick a video first."));
      const video = await fileToBase64(videoFile);
      return api.uploadReel({ artistId: artist.id, video });
    },
    onSuccess: () => {
      invalidate();
      setVideoFile(null);
      setShowAdd(false);
      setError("");
    },
    onError: (e) => setError(e instanceof Error ? tr(e.message) : tr("Couldn't add that reel.")),
  });

  const remove = useMutation({
    mutationFn: (id: number) => api.deleteReel({ id }),
    onSuccess: () => {
      invalidate();
      setConfirmRemoveId(null);
    },
    onError: (e) => setError(e instanceof Error ? tr(e.message) : tr("Couldn't remove that reel.")),
  });

  const share = useMutation({
    mutationFn: (id: number) => api.postReelToCommunity({ reelId: id, body: "" }),
    onSuccess: (_result, id) => {
      invalidate();
      setSharedIds((prev) => new Set(prev).add(id));
    },
    onError: (e) => setError(e instanceof Error ? tr(e.message) : tr("Couldn't share that reel to the room.")),
  });

  // Front-Page Highlight: this artist's live rental for a reel, if
  // any (on the front page now, or waiting in line). The deal line
  // quotes the line as it stands — how many are ahead and roughly
  // when this reel's day would start.
  const highlightEntryFor = (reelId: number): MyHighlight | null =>
    data.myHighlights
      .filter((h) => h.reelId === reelId && (h.status === "active" || h.status === "queued"))
      .sort((a, b) => a.position - b.position)[0] ?? null;
  const lineAhead = (data.frontHighlight ? 1 : 0) + data.highlightLineCount;
  const highlightStartText = !data.frontHighlight
    ? tr("The front page is free — yours starts right away.")
    : (() => {
        const start = new Date(new Date(data.frontHighlight.endsAt).getTime() + data.highlightLineCount * 24 * 60 * 60 * 1000);
        return tr("{a} in line ahead of you — yours starts around {b} · {c}.", {
          a: lineAhead,
          b: start.toLocaleDateString(currentLocale(), { month: "short", day: "numeric" }),
          c: start.toLocaleTimeString(currentLocale(), { hour: "numeric", minute: "2-digit" }),
        });
      })();

  return (
    <div className="mt-3">
      <div className="flex items-center justify-between">
        <h4 className="text-xs font-bold tracking-wide text-[var(--dim)]">
          {tr("REELS")} · {tr("{a} of {b} slots", { a: myReelCount, b: slots })}
        </h4>
        {isOwner && shelfLive && (
          <button
            type="button"
            onClick={() => setShowAdd((v) => !v)}
            disabled={myReelCount >= slots}
            className="inline-flex min-h-11 items-center gap-1 px-2.5 text-xs font-bold text-[var(--accent)] disabled:opacity-50"
          >
            <Video size={14} />  {tr("Add reel")}</button>
        )}
      </div>

      {isOwner && !shelfLive && (
        <p className="mt-1 text-xs text-[var(--dim)]">
          {myReelCount > 0
            ? tr("Your Reel Shelf is off — your {a} reels are down right now.", { a: myReelCount })
            : tr("Reels live on the Reel Shelf — {b} slots, clips up to 10 seconds.", { b: slots })}
        </p>
      )}
      {isOwner && shelfLive && myReelCount >= slots && (
        <p className="mt-1 text-xs text-[var(--dim)]">{tr("Shelf full — {a} of {b} reels. Remove one to add another.", { a: myReelCount, b: slots })}</p>
      )}
      {highlightNotice && <p className="mt-1 text-xs font-semibold text-[var(--accent)]">{highlightNotice}</p>}

      {artistReels.length > 0 ? (
        <ul className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-4">
          {artistReels.map((reel, reelIndex) => (
            <li key={reel.id} className="relative">
              <button
                type="button"
                aria-label={tr("Watch reel by {a}, {b}", { a: artist.name, b: fmtTime(reel.durationSec) })}
                onClick={() =>
                  openMedia(
                    artistReels.map((r) => ({
                      kind: "video" as const,
                      src: r.videoUrl,
                      label: tr("Reel by {a}", { a: artist.name }),
                      targetType: "reel" as const,
                      targetKey: String(r.id),
                      ownerArtistId: artist.id,
                    })),
                    reelIndex,
                  )
                }
                className="block w-full cursor-pointer"
              >
                <video
                  src={reel.videoUrl}
                  muted
                  playsInline
                  preload="metadata"
                  aria-hidden="true"
                  className="pointer-events-none aspect-[3/4] w-full rounded bg-black object-contain"
                />
              </button>
              <p className="mt-1 text-xs text-[var(--dim)]">{fmtTime(reel.durationSec)}</p>
              {isOwner && (
                <span className="mt-1 flex flex-wrap items-center gap-x-2">
                  {sharedIds.has(reel.id) ? (
                    <span className="inline-flex min-h-11 items-center gap-1 px-1 text-xs font-bold text-[var(--accent)]">
                      <Check size={14} /> {tr("In the Community Room")}
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => share.mutate(reel.id)}
                      disabled={share.isPending}
                      className="inline-flex min-h-11 items-center gap-1 px-1 text-xs font-bold text-[var(--accent)] disabled:opacity-50"
                    >
                      <Send size={14} /> {tr("Share to Community Room")}
                    </button>
                  )}
                </span>
              )}
              {isOwner && shelfLive && (
                <span className="mt-1 flex flex-wrap items-center gap-x-2">
                  {(() => {
                    const entry = highlightEntryFor(reel.id);
                    if (entry?.status === "active") {
                      return (
                        <span className="inline-flex min-h-11 items-center gap-1 px-1 text-xs font-bold text-[var(--accent)]">
                          <Crown size={14} /> {tr("On the front page now")}
                        </span>
                      );
                    }
                    if (entry?.status === "queued") {
                      return (
                        <span className="inline-flex min-h-11 items-center gap-1 px-1 text-xs font-bold text-[var(--accent)]">
                          <Crown size={14} /> {tr("In line for the front page — #{a}", { a: entry.position })}
                        </span>
                      );
                    }
                    if (highlightTargetId === reel.id) {
                      return (
                        <span className="flex flex-col gap-1 py-1">
                          <span className="text-xs leading-relaxed text-[var(--dim)]">
                            {tr("Front page for 24 hours. {b}", { b: highlightStartText })}
                          </span>
                          <span className="text-xs leading-relaxed text-[var(--dim)]">
                            {tr("Highlights run through your own money link now — the site is just the door.")}
                          </span>
                          <span className="flex flex-wrap items-center gap-x-2">
                            <PayDoor
                              payUrl={artist.payUrl}
                              label={<><Crown size={14} /> {tr("Highlight this reel")}</>}
                              className="inline-flex min-h-11 items-center gap-1 px-1 text-xs font-bold text-[var(--accent)]"
                            />
                            <button
                              type="button"
                              onClick={() => setHighlightTargetId(null)}
                              className="inline-flex min-h-11 items-center gap-1 px-1 text-xs font-bold"
                            >
                              <X size={14} /> {tr("Not now")}
                            </button>
                          </span>
                        </span>
                      );
                    }
                    return (
                      <button
                        type="button"
                        onClick={() => {
                          setHighlightTargetId(reel.id);
                          setHighlightNotice("");
                          setError("");
                        }}
                        className="inline-flex min-h-11 items-center gap-1 px-1 text-xs font-bold text-[var(--accent)]"
                      >
                        <Crown size={14} /> {tr("Highlight this reel")}
                      </button>
                    );
                  })()}
                </span>
              )}
              {isOwner && (confirmRemoveId === reel.id ? (
                <span className="mt-1 flex flex-wrap items-center gap-x-2">
                  <span className="text-xs font-bold text-[#ff5a6e]">{tr("Remove this reel? Its Community Room posts go too.")}</span>
                  <button
                    type="button"
                    aria-label={tr("Confirm remove this reel")}
                    onClick={() => remove.mutate(reel.id)}
                    disabled={remove.isPending}
                    className="inline-flex min-h-11 items-center gap-1 px-1 text-xs font-bold text-[#ff5a6e] underline underline-offset-4 disabled:opacity-50"
                  >
                    <Check size={14} /> {tr("Yes, remove")}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmRemoveId(null)}
                    className="inline-flex min-h-11 items-center gap-1 px-1 text-xs font-bold"
                  >
                    <X size={14} /> {tr("Keep")}
                  </button>
                </span>
              ) : isOwner ? (
                <button
                  type="button"
                  aria-label={tr("Remove this reel from {a}'s profile", { a: artist.name })}
                  onClick={() => setConfirmRemoveId(reel.id)}
                  className="mt-1 inline-flex min-h-11 items-center gap-1 px-1 text-xs font-bold text-[#ff5a6e]"
                >
                  <Trash2 size={14} /> {tr("Remove")}
                </button>
              ) : null)}
            </li>
          ))}
        </ul>
      ) : (
        !showAdd && <p className="mt-1 text-xs text-[var(--dim)]">{isOwner && shelfLive ? tr("No reels yet — add your first clip, up to 10 seconds.") : tr("No reels yet.")}</p>
      )}

      {showAdd && isOwner && shelfLive && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!videoFile) {
              setError(tr("Pick a video first."));
              return;
            }
            setError("");
            add.mutate();
          }}
          className="mt-2 p-3"
        >
          <div>
            <label htmlFor={`reel-file-${artist.id}`} className="text-sm font-medium">{tr("Video clip — 10 seconds max")}</label>
            <input
              id={`reel-file-${artist.id}`}
              type="file"
              accept="video/*"
              onChange={(e) => setVideoFile(e.target.files?.[0] ?? null)}
              className="mt-1 w-full text-sm"
            />
            {videoFile && <p className="mt-1 text-xs text-[var(--dim)]">{videoFile.name}</p>}
            <p className="mt-1 text-xs text-[var(--dim)]">{tr("Anything longer than 10 seconds is turned away — trim it first. The clip is shrunk to web size on the way in.")}</p>
          </div>
          {error && <p role="alert" className="mt-2 text-sm text-[var(--accent)]">{error}</p>}
          <div className="mt-3 flex gap-2">
            <button type="submit" disabled={add.isPending} className="flex-1 px-4 py-2 font-bold text-[var(--accent)] underline underline-offset-4 decoration-2 disabled:opacity-50">
              {add.isPending ? tr("Adding…") : tr("Add reel")}
            </button>
            <button
              type="button"
              onClick={() => {
                setShowAdd(false);
                setVideoFile(null);
                setError("");
              }}
              className="px-4 py-2 font-semibold"
            >
              {tr("Cancel")}</button>
          </div>
        </form>
      )}
      {!showAdd && error && <p role="alert" className="mt-2 text-sm text-[var(--accent)]">{error}</p>}
    </div>
  );
}

function ArtistCreateForm({ onDone }: { onDone: () => void }) {
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [tagline, setTagline] = useState("");
  const [bio, setBio] = useState("");
  const [genre, setGenre] = useState("");
  const [location, setLocation] = useState("");
  const [website, setWebsite] = useState("");
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [bannerFile, setBannerFile] = useState<File | null>(null);
  const [error, setError] = useState("");
  const [nameError, setNameError] = useState("");

  const create = useMutation({
    mutationFn: async () => {
      const avatar = avatarFile ? await fileToBase64(avatarFile) : undefined;
      const banner = bannerFile ? await fileToBase64(bannerFile) : undefined;
      return api.createArtist({
        name: name.trim(),
        bio: bio.trim(),
        location: location.trim(),
        tagline: tagline.trim(),
        genre: genre.trim(),
        website: website.trim(),
        avatar,
        banner,
      });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["platform"] });
      onDone();
    },
    onError: (e) => setError(e instanceof Error ? tr(e.message) : tr("Couldn't add that artist.")),
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim()) {
      setNameError(tr("Give the artist a name first."));
      return;
    }
    setNameError("");
    create.mutate();
  };

  const inputCls = "mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]";

  return (
    <form onSubmit={submit} className="mt-4 p-4">
      <h3 className="font-semibold">{tr("New artist profile")}</h3>
      <p className="mt-1 text-sm text-[var(--dim)]">{tr("Fill out the whole profile — who you are, your sound, where you're from, your link, and your pictures. You can add more pictures to the gallery after.")}</p>
      <div className="mt-3 space-y-3">
        <div>
          <label htmlFor="new-artist-name" className="text-sm font-medium">{tr("Artist name")}</label>
          <input id="new-artist-name" {...FIELDS.createArtist.name} value={name} onChange={(e) => setName(e.target.value)} className={inputCls} />
          {nameError && <p className="mt-1 text-sm text-[var(--accent)]">{nameError}</p>}
        </div>
        <div>
          <label htmlFor="new-artist-tagline" className="text-sm font-medium">{tr("Tagline")}</label>
          <input id="new-artist-tagline" {...FIELDS.createArtist.tagline} value={tagline} onChange={(e) => setTagline(e.target.value)} placeholder={tr("One line that says it all")} className={inputCls} />
        </div>
        <div>
          <label htmlFor="new-artist-bio" className="text-sm font-medium">{tr("Bio")}</label>
          <textarea id="new-artist-bio" {...FIELDS.createArtist.bio} value={bio} onChange={(e) => setBio(e.target.value)} rows={4} placeholder={tr("Your story — where you started, what you make, what you're about.")} className={inputCls} />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="new-artist-genre" className="text-sm font-medium">{tr("Genre")}</label>
            <select id="new-artist-genre" value={genre} onChange={(e) => setGenre(e.target.value)} className={inputCls}>
              <option value="">{tr("Pick a genre")}</option>
              {GENRES.map((g) => (
                <option key={g} value={g}>{tr(g)}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="new-artist-location" className="text-sm font-medium">{tr("Location")}</label>
            <input id="new-artist-location" {...FIELDS.createArtist.location} value={location} onChange={(e) => setLocation(e.target.value)} placeholder={tr("City, State")} className={inputCls} />
          </div>
        </div>
        <div>
          <label htmlFor="new-artist-website" className="text-sm font-medium">{tr("Website / link")}</label>
          <input id="new-artist-website" {...FIELDS.createArtist.website} value={website} onChange={(e) => setWebsite(e.target.value)} placeholder={tr("yourlink.com")} className={inputCls} />
        </div>
        <ImagePicker id="new-artist-avatar" label={tr("Profile picture (optional)")} file={avatarFile} onPick={setAvatarFile} round />
        <ImagePicker id="new-artist-banner" label={tr("Banner picture (optional) — the wide photo across the top of your profile")} file={bannerFile} onPick={setBannerFile} />
      </div>
      {error && <p role="alert" className="mt-3 text-sm text-[var(--accent)]">{error}</p>}
      <button type="submit" disabled={create.isPending} className="mt-4 w-full px-4 py-2.5 font-bold text-[var(--accent)] underline underline-offset-4 decoration-2 disabled:opacity-50">
        {create.isPending ? tr("Adding…") : tr("Add artist")}
      </button>
    </form>
  );
}

function ArtistEditForm({ artist, onDone }: { artist: Artist; onDone: () => void }) {
  const queryClient = useQueryClient();
  const [name, setName] = useState(artist.name);
  const [tagline, setTagline] = useState(artist.tagline);
  const [bio, setBio] = useState(artist.bio);
  const [genre, setGenre] = useState(artist.genre);
  const [location, setLocation] = useState(artist.location);
  const [website, setWebsite] = useState(artist.website);
  const [spotifyUrl, setSpotifyUrl] = useState(artist.spotifyUrl);
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [bannerFile, setBannerFile] = useState<File | null>(null);
  const [removeAvatar, setRemoveAvatar] = useState(false);
  const [removeBanner, setRemoveBanner] = useState(false);
  const [error, setError] = useState("");
  const [linkErrors, setLinkErrors] = useState<{ website?: string; spotifyUrl?: string }>({});
  const [saved, setSaved] = useState(false);

  const update = useMutation({
    mutationFn: async () => {
      const avatar = avatarFile ? await fileToBase64(avatarFile) : undefined;
      const banner = bannerFile ? await fileToBase64(bannerFile) : undefined;
      return api.updateArtist({
        removeAvatar: removeAvatar && !avatarFile,
        removeBanner: removeBanner && !bannerFile,
        id: artist.id,
        name: name.trim(),
        bio: bio.trim(),
        location: location.trim(),
        tagline: tagline.trim(),
        genre: genre.trim(),
        website: website.trim(),
        spotifyUrl: spotifyUrl.trim(),
        avatar,
        banner,
      });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["platform"] });
      setSaved(true);
      setError("");
    },
    onError: (e) => setError(e instanceof Error ? tr(e.message) : tr("Couldn't save those changes.")),
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim()) {
      setError(tr("The name can't be empty."));
      return;
    }
    const errs: typeof linkErrors = {};
    const site = website.trim();
    if (site && (/\s/.test(site) || (!/^https?:\/\/[^\s]+\.[^\s]+$/i.test(site) && !/^[^\s]+\.[^\s]{2,}$/.test(site)))) {
      errs.website = tr("That doesn't look like a link — paste the full address, like yourlink.com.");
    }
    const spot = spotifyUrl.trim();
    if (spot && !/open\.spotify\.com/i.test(spot)) {
      errs.spotifyUrl = tr("That doesn't look like a Spotify link — paste your open.spotify.com artist link.");
    }
    setLinkErrors(errs);
    if (Object.keys(errs).length > 0) {
      setError(tr("Fix the link marked below, then save again."));
      return;
    }
    setError("");
    setSaved(false);
    update.mutate();
  };

  const inputCls = "mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]";

  return (
    <form onSubmit={submit} className="mt-3 p-3">
      <div className="space-y-3">
        <div>
          <label htmlFor={`edit-name-${artist.id}`} className="text-sm font-medium">{tr("Name")}</label>
          <input id={`edit-name-${artist.id}`} {...FIELDS.updateArtist.name} value={name} onChange={(e) => setName(e.target.value)} className={inputCls} />
        </div>
        <div>
          <label htmlFor={`edit-tagline-${artist.id}`} className="text-sm font-medium">{tr("Tagline")}</label>
          <input id={`edit-tagline-${artist.id}`} {...FIELDS.updateArtist.tagline} value={tagline} onChange={(e) => setTagline(e.target.value)} placeholder={tr("One line that says it all")} className={inputCls} />
        </div>
        <div>
          <label htmlFor={`edit-bio-${artist.id}`} className="text-sm font-medium">{tr("Bio")}</label>
          <textarea id={`edit-bio-${artist.id}`} {...FIELDS.updateArtist.bio} value={bio} onChange={(e) => setBio(e.target.value)} rows={4} placeholder={tr("Your story — where you started, what you make, what you're about.")} className={inputCls} />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor={`edit-genre-${artist.id}`} className="text-sm font-medium">{tr("Genre")}</label>
            <select id={`edit-genre-${artist.id}`} value={genre} onChange={(e) => setGenre(e.target.value)} className={inputCls}>
              <option value="">{tr("Pick a genre")}</option>
              {GENRES.map((g) => (
                <option key={g} value={g}>{tr(g)}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor={`edit-location-${artist.id}`} className="text-sm font-medium">{tr("Location")}</label>
            <input id={`edit-location-${artist.id}`} {...FIELDS.updateArtist.location} value={location} onChange={(e) => setLocation(e.target.value)} placeholder={tr("City, State")} className={inputCls} />
          </div>
        </div>
        <div>
          <label htmlFor={`edit-website-${artist.id}`} className="text-sm font-medium">{tr("Website / link")}</label>
          <input id={`edit-website-${artist.id}`} {...FIELDS.updateArtist.website} value={website} onChange={(e) => setWebsite(e.target.value)} placeholder={tr("yourlink.com")} className={inputCls} />
          {linkErrors.website && <p role="alert" className="mt-1 text-sm font-semibold text-[#ff5a6e]">{linkErrors.website}</p>}
        </div>
        <div>
          <label htmlFor={`edit-spotify-${artist.id}`} className="text-sm font-medium">{tr("Spotify link")}</label>
          <input id={`edit-spotify-${artist.id}`} {...FIELDS.updateArtist.spotifyUrl} value={spotifyUrl} onChange={(e) => setSpotifyUrl(e.target.value)} placeholder="https://open.spotify.com/artist/..." className={inputCls} />
          {linkErrors.spotifyUrl && <p role="alert" className="mt-1 text-sm font-semibold text-[#ff5a6e]">{linkErrors.spotifyUrl}</p>}
        </div>
        <ImagePicker id={`edit-avatar-${artist.id}`} label={tr("Profile picture")} file={avatarFile} currentUrl={artist.avatarUrl} onPick={setAvatarFile} round removed={removeAvatar} onRemoveCurrent={() => setRemoveAvatar((v) => !v)} removeLabel={tr("Remove profile picture")} />
        <ImagePicker id={`edit-banner-${artist.id}`} label={tr("Banner picture — the wide photo across the top of your profile")} file={bannerFile} currentUrl={artist.bannerUrl} onPick={setBannerFile} removed={removeBanner} onRemoveCurrent={() => setRemoveBanner((v) => !v)} removeLabel={tr("Remove banner")} />
        <p className="text-xs text-[var(--dim)]">{tr("Pictures save with this form. To add more pictures, open the Photos tab on your profile and tap Add picture.")}</p>
      </div>
      {error && <p role="alert" className="mt-2 text-sm font-semibold text-[#ff5a6e]">{error}</p>}
      {saved && <p role="status" className="mt-2 text-sm font-bold text-[var(--accent)]"><Check size={15} className="mr-1 inline" /> {tr("Profile saved — your changes are live.")}</p>}
      <div className="mt-3 flex gap-2">
        <button type="submit" disabled={update.isPending} className="min-h-11 flex-1 px-4 py-2 font-bold text-[var(--accent)] underline underline-offset-4 decoration-2 disabled:opacity-50">
          {update.isPending ? tr("Saving…") : tr("Save profile")}
        </button>
        <button type="button" onClick={onDone} className="min-h-11 px-4 py-2 font-semibold">
          {saved ? tr("Done") : tr("Cancel")}</button>
      </div>
    </form>
  );
}

function EditSongsSection({ tracks }: { tracks: Track[] }) {
  const [editingId, setEditingId] = useState<number | null>(null);
  return (
    <div className="mt-8">
      <h3 className="font-display text-lg">{tr("EDIT SONGS")}</h3>
      <p className="mt-1 text-sm text-[var(--dim)]">{tr("Every song you uploaded. Tap Edit to change its title, category, description or cover picture — nothing else moves.")}</p>
      {tracks.length === 0 ? (
        <p className="mt-4 text-sm text-[var(--dim)]">{tr("No songs yet — upload your first song in the Studio tab.")}</p>
      ) : (
        <ul className="mt-2 divide-y divide-[var(--border)]">
          {tracks.map((track) => (
            <li key={track.id} className="py-3">
              <div className="flex items-start gap-3">
                <img src={track.coverUrl ?? defaultCover} alt="" className="h-10 w-10 shrink-0 rounded object-cover" />
                <div className="min-w-0 flex-1">
                  <p className="break-words text-sm font-semibold leading-snug">{track.title}</p>
                  <p className="break-words text-xs leading-snug text-[var(--dim)]">{tr("Category:")} <span className="font-bold text-[var(--accent)]">{tr(track.genre || "Other")}</span> · {track.plays.toLocaleString(currentLocale())} {pluralNoun(track.plays, "play", "plays")}</p>
                </div>
                <button type="button" aria-expanded={editingId === track.id} onClick={() => setEditingId(editingId === track.id ? null : track.id)} className="inline-flex min-h-11 shrink-0 items-center gap-1 py-2 text-xs font-bold text-[var(--accent)]">
                  <Pencil size={14} /> {tr("Edit")}
                </button>
              </div>
              {editingId === track.id && <TrackEditForm track={track} onDone={() => setEditingId(null)} />}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function TrackEditForm({ track, onDone }: { track: Track; onDone: () => void }) {
  const queryClient = useQueryClient();
  const [title, setTitle] = useState(track.title);
  const [genre, setGenre] = useState(track.genre);
  const [description, setDescription] = useState(track.description);
  const [explicit, setExplicit] = useState(track.explicit);
  const [battleOptIn, setBattleOptIn] = useState(track.battleOptIn);
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [coverError, setCoverError] = useState("");
  const [error, setError] = useState("");

  const update = useMutation({
    mutationFn: async () => {
      const cover = coverFile ? await fileToBase64(coverFile) : undefined;
      const result = await api.updateTrack({ id: track.id, title: title.trim(), genre, description: description.trim(), explicit, cover });
      if (battleOptIn !== track.battleOptIn) await api.setTrackBattleOptIn({ trackId: track.id, battleOptIn });
      return result;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["platform"] });
      onDone();
    },
    onError: (e) => setError(e instanceof Error ? tr(e.message) : tr("Couldn't save that track.")),
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!title.trim()) {
      setError(tr("The title can't be empty."));
      return;
    }
    if (coverError) {
      setError(coverError);
      return;
    }
    update.mutate();
  };

  return (
    <form id={`track-edit-${track.id}`} onSubmit={submit} className="mt-3 scroll-mt-[calc(var(--app-header-h,8.625rem)+var(--profile-tabs-h,3.75rem)+0.75rem)] p-3">
      <div className="space-y-3">
        <div>
          <label htmlFor={`track-title-${track.id}`} className="text-sm font-medium">{tr("Title")}</label>
          <input id={`track-title-${track.id}`} {...FIELDS.updateTrack.title} value={title} onChange={(e) => setTitle(e.target.value)} className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm outline-none focus:border-[var(--accent)]" />
        </div>
        <CategoryPicker value={genre} onChange={setGenre} />
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" checked={battleOptIn} onChange={(e) => setBattleOptIn(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-[#c9d1d9]" />
          <span><span className="font-bold">{tr("Enter this song in {a} battles", { a: tr(genre) })}</span> <span className="text-[var(--dim)]">{tr("Changing the category moves this song's battle and chart spot to the new category when you save.")}</span></span>
        </label>
        <div>
          <label htmlFor={`track-desc-${track.id}`} className="text-sm font-medium">{tr("Description")}</label>
          <textarea id={`track-desc-${track.id}`} {...FIELDS.updateTrack.description} value={description} onChange={(e) => setDescription(e.target.value)} rows={2} className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm outline-none focus:border-[var(--accent)]" />
        </div>
        <div>
          <label htmlFor={`track-cover-${track.id}`} className="text-sm font-medium">{tr("Cover picture")}</label>
          <div className="mt-1 flex items-center gap-3">
            <img src={track.coverUrl ?? defaultCover} alt="" className="h-12 w-12 shrink-0 rounded object-cover" />
            <div className="min-w-0">
              <input id={`track-cover-${track.id}`} type="file" accept="image/*" onChange={(e) => { const f = e.target.files?.[0] ?? null; setCoverFile(f); setCoverError(f && !isImageFile(f) ? tr("That file isn't a picture — upload an image file (JPG, PNG…).") : f && f.size > 8_000_000 ? tr("This picture is {a} MB — the limit is 8 MB. Export a smaller JPG or PNG copy and upload that.", { a: (f.size / 1_000_000).toFixed(1) }) : ""); }} className="block w-full text-sm text-[var(--dim)]" />
              <p className="mt-0.5 text-xs text-[var(--dim)]">{coverFile ? `${coverFile.name} · ${(coverFile.size / 1_000_000).toFixed(1)} ${tr("MB")}` : tr("Pick a new picture to change the cover — JPG, PNG and other images, up to 8 MB.")}</p>
            </div>
          </div>
          {coverError && <p role="alert" className="mt-1 text-sm font-semibold text-[#ff5a6e]">{coverError}</p>}
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={explicit} onChange={(e) => setExplicit(e.target.checked)} className="h-5 w-5 accent-[#c9d1d9]" />
           {tr("Explicit lyrics")}</label>
      </div>
      {error && <p role="alert" className="mt-2 text-sm text-[var(--accent)]">{error}</p>}
      <div className="mt-3 flex gap-2">
        <button type="submit" disabled={update.isPending} className="flex-1 px-4 py-2 font-bold text-[var(--accent)] underline underline-offset-4 decoration-2 disabled:opacity-50">
          {update.isPending ? tr("Saving…") : tr("Save track")}
        </button>
        <button type="button" onClick={onDone} className="px-4 py-2 font-semibold">{tr("Cancel")}</button>
      </div>
    </form>
  );
}

function HostBoostPricingManager({
  artists,
  defaultTiers,
  hostPercent,
  platformPercent,
  lockHostId,
}: {
  artists: Artist[];
  defaultTiers: Platform["boostTiers"];
  hostPercent: number;
  platformPercent: number;
  lockHostId?: number;
}) {
  const queryClient = useQueryClient();
  // On an artist's own profile the manager is locked to their station —
  // no picking someone else's station to price.
  const hosts = lockHostId != null ? artists.filter((a) => a.id === lockHostId) : artists.filter((a) => a.isHost);
  const [selectedHostId, setSelectedHostId] = useState<number>(hosts[0]?.id ?? 0);
  const selectedHost = hosts.find((h) => h.id === selectedHostId) ?? hosts[0];

  type DraftTier = { name: string; priceDollars: string; blurb: string };
  const [draft, setDraft] = useState<DraftTier[]>([]);
  const [error, setError] = useState("");
  const [savedMsg, setSavedMsg] = useState("");

  // Sync draft when host changes or data refreshes. A refresh after
  // saving (custom flag / tier count flipping) must not wipe the
  // "saved" message the host just earned — only switching station does.
  const pricingHostRef = useRef<number | null>(null);
  useEffect(() => {
    if (!selectedHost) return;
    const switched = pricingHostRef.current !== selectedHost.id;
    pricingHostRef.current = selectedHost.id;
    setDraft(
      selectedHost.boostTiers.map((t) => ({
        name: t.name,
        priceDollars: dollarsInput(t.amountCents),
        blurb: t.blurb,
      })),
    );
    if (switched) {
      setError("");
      setSavedMsg("");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedHost?.id, selectedHost?.usesCustomBoostPricing, selectedHost?.boostTiers.length]);

  const save = useMutation({
    mutationFn: async () => {
      if (!selectedHost) throw new Error(tr("Pick a host first."));
      const tiers = draft.map((d) => ({
        name: d.name.trim(),
        amountCents: Math.round(Number(d.priceDollars) * 100),
        blurb: d.blurb.trim(),
      }));
      return api.setHostBoostPricing({ hostArtistId: selectedHost.id, tiers });
    },
    onSuccess: () => {
      setSavedMsg(tr("Your boost prices are live on your station — listeners now see your prices when they boost."));
      void queryClient.invalidateQueries({ queryKey: ["platform"] });
    },
    onError: (e) => setError(e instanceof Error ? tr(e.message) : tr("Couldn't save those prices.")),
  });

  const reset = useMutation({
    mutationFn: async () => {
      if (!selectedHost) throw new Error(tr("Pick a host first."));
      return api.resetHostBoostPricing({ hostArtistId: selectedHost.id });
    },
    onSuccess: () => {
      setSavedMsg(tr("Back on the platform defaults — $5 to $50 tiers."));
        void queryClient.invalidateQueries({ queryKey: ["platform"] });
    },
    onError: (e) => setError(e instanceof Error ? tr(e.message) : tr("Couldn't reset those prices.")),
  });

  const useDefaults = () => {
    setDraft(defaultTiers.map((t) => ({ name: t.name, priceDollars: dollarsInput(t.amountCents), blurb: t.blurb })));
    setSavedMsg("");
    setError("");
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!selectedHost) {
      setError(tr("Become a host first, then you can set your boost prices."));
      return;
    }
    if (draft.length === 0) {
      setError(tr("Add at least one boost tier."));
      return;
    }
    for (let i = 0; i < draft.length; i++) {
      const d = draft[i]!;
      if (!d.name.trim()) {
        setError(tr("Tier {a} needs a name.", { a: i + 1 }));
        return;
      }
      const cents = Math.round(Number(d.priceDollars) * 100);
      if (!Number.isFinite(cents) || cents < 100 || cents > 20000) {
        setError(tr("\"{a}\" price must be between $1 and $200.", { a: d.name || `Tier ${i + 1}` }));
        return;
      }
    }
    const names = draft.map((d) => d.name.trim().toLowerCase());
    if (new Set(names).size !== names.length) {
      setError(tr("Each tier needs its own name — no two tiers can share a name."));
      return;
    }
    const amounts = draft.map((d) => Math.round(Number(d.priceDollars) * 100));
    if (new Set(amounts).size !== amounts.length) {
      setError(tr("Each tier needs its own price — no two tiers can cost the same."));
      return;
    }
    setError("");
    setSavedMsg("");
    save.mutate();
  };

  if (hosts.length === 0) {
    return (
      <div className="mt-4 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <Zap size={18} className="text-[var(--accent)]" />
          <h3 className="font-display text-base">{tr("SET YOUR OWN BOOST PRICES")}</h3>
        </div>
        <p className="mt-2 text-sm text-[var(--dim)]">{tr("Hosts set their own boost prices here. Become a host first — Host Premium, $20/month — and this is where you price your station your way.")}</p>
      </div>
    );
  }

  return (
    <div className="mt-4 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <Zap size={18} className="text-[var(--accent)]" />
        <h3 className="font-display text-base">{tr("SET YOUR BOOST TIERS")}</h3>
        {selectedHost?.usesCustomBoostPricing ? (
          <span className=" text-[11px] font-bold text-[var(--accent)] underline underline-offset-4 decoration-2">{tr("CUSTOM PRICES LIVE")}</span>
        ) : (
          <span className=" text-[11px] font-bold text-[var(--dim)]">{tr("ON DEFAULTS")}</span>
        )}
      </div>
      <p className="mt-2 max-w-2xl text-sm text-[#cfcfd4]">
        {tr("This is your call as a host. Set what a boost costs on")} <span className="font-bold text-white">{tr("your")}</span> {tr("station — name your tiers, set your prices from")} <span className="font-bold text-white">{tr("$1 to $200")}</span>{tr(", up to 8 tiers. You still keep")} <span className="font-bold text-white">{hostPercent}%</span> {tr("of every boost. Change them anytime; new prices apply to the next boost.")}</p>

      <form onSubmit={submit} className="mt-4">
        {lockHostId == null && (
        <div>
          <label htmlFor="pricing-host" className="text-sm font-medium">{tr("Your station")}</label>
          <select
            id="pricing-host"
            aria-label={tr("Choose host station to set boost prices for")}
            value={selectedHost?.id ?? 0}
            onChange={(e) => setSelectedHostId(Number(e.target.value))}
            className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none focus:border-[var(--accent)]"
          >
            {hosts.map((h) => (
              <option key={h.id} value={h.id}>
                {stationLabelFor(h)} — {h.name}{h.usesCustomBoostPricing ? tr(" · custom prices") : tr(" · defaults")}
              </option>
            ))}
          </select>
          {selectedHost && (
            <p className="mt-1 text-xs text-[var(--dim)]">
              {selectedHost.usesCustomBoostPricing
                ? tr("Currently charging your own prices on {a}.", { a: selectedHost.stationName || selectedHost.name })
                : tr("Currently on platform defaults ($5–$50) on {a}. Save below to go custom.", { a: selectedHost.stationName || selectedHost.name })}
            </p>
          )}
        </div>
        )}

        <div className="mt-4 space-y-3">
          {draft.map((tier, idx) => {
            const cents = Math.round(Number(tier.priceDollars) * 100);
            const valid = Number.isFinite(cents) && cents >= 100 && cents <= 20000;
            const hostGets = valid ? cents - Math.round(cents * (platformPercent / 100)) : 0;
            return (
              <div key={idx} className="p-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-bold uppercase tracking-wider text-[var(--accent)]">{tr("Tier {a}", { a: idx + 1 })}</p>
                  {draft.length > 1 && (
                    <button
                      type="button"
                      aria-label={tr("Remove tier {a}", { a: tier.name || idx + 1 })}
                      onClick={() => setDraft((prev) => prev.filter((_, i) => i !== idx))}
                      className="inline-flex items-center gap-1 px-2 py-1 text-xs font-semibold text-[var(--dim)]"
                    >
                      <Trash2 size={13} />  {tr("Remove")}</button>
                  )}
                </div>
                <div className="mt-2 grid gap-3 sm:grid-cols-3">
                  <div>
                    <label htmlFor={`tier-name-${idx}`} className="text-xs font-medium text-[var(--dim)]">{tr("Tier name")}</label>
                    <input
                      id={`tier-name-${idx}`}
                      value={tier.name}
                      maxLength={40}
                      onChange={(e) => { setSavedMsg(""); setDraft((prev) => prev.map((t, i) => (i === idx ? { ...t, name: e.target.value } : t))); }}
                      placeholder={tr("e.g. Headliner")}
                      className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]"
                    />
                  </div>
                  <div>
                    <label htmlFor={`tier-price-${idx}`} className="text-xs font-medium text-[var(--dim)]">{tr("Price ($)")}</label>
                    <input
                      id={`tier-price-${idx}`}
                      type="text"
                      inputMode="decimal"
                      value={tier.priceDollars}
                      onChange={(e) => { setSavedMsg(""); setDraft((prev) => prev.map((t, i) => (i === idx ? { ...t, priceDollars: e.target.value } : t))); }}
                      onBlur={() => setDraft((prev) => prev.map((t, i) => (i === idx ? { ...t, priceDollars: normalizePriceInput(t.priceDollars) } : t)))}
                      className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm outline-none focus:border-[var(--accent)]"
                    />
                    {valid && <p className="mt-1 text-xs text-[var(--dim)]">{tr("You keep")} {money(hostGets)}</p>}
                    {!valid && tier.priceDollars.trim() !== "" && <p className="mt-1 text-xs text-[var(--accent)]">{tr("$1–$200 only")}</p>}
                  </div>
                  <div>
                    <label htmlFor={`tier-blurb-${idx}`} className="text-xs font-medium text-[var(--dim)]">{tr("What they get")}</label>
                    <input
                      id={`tier-blurb-${idx}`}
                      value={tier.blurb}
                      maxLength={160}
                      onChange={(e) => { setSavedMsg(""); setDraft((prev) => prev.map((t, i) => (i === idx ? { ...t, blurb: e.target.value } : t))); }}
                      placeholder={tr("Featured up top on the station")}
                      className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]"
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            disabled={draft.length >= 8}
            onClick={() => setDraft((prev) => [...prev, { name: "", priceDollars: "10", blurb: "Featured on the station" }])}
            className="inline-flex items-center gap-1 px-3 py-2 text-sm font-semibold disabled:opacity-40"
          >
            <Plus size={15} />  {tr("Add tier")} {draft.length >= 8 ? tr("(max 8)") : ""}
          </button>
          <button type="button" onClick={useDefaults} className="px-3 py-2 text-sm font-semibold">
            {tr("Start from defaults ($5–$50)")}</button>
        </div>

        {error && <p role="alert" className="mt-3 text-sm text-[var(--accent)]">{error}</p>}
        {savedMsg && (
          <p role="status" className="mt-3 px-3 py-2 text-sm font-semibold text-white">
            <Check size={15} className="mr-1 inline align-[-2px] text-[var(--accent)]" /> {savedMsg}
          </p>
        )}

        <button type="submit" disabled={save.isPending} className="mt-4 inline-flex w-full items-center justify-center gap-2 px-4 py-2.5 font-bold text-[var(--accent)] underline underline-offset-4 decoration-2 disabled:opacity-50">
          <Zap size={17} /> {save.isPending ? tr("Saving your prices…") : tr("Save my boost prices")}
        </button>
        <p className="mt-2 text-xs text-[var(--dim)]">{tr("Prices are per station. Listeners boosting onto your station will only see your prices. You can change them anytime.")}</p>

        {selectedHost?.usesCustomBoostPricing && (
          <div className="mt-3 border-t pt-3">
            <button type="button" onClick={() => reset.mutate()} disabled={reset.isPending} className="min-h-11 px-3 py-1.5 text-xs font-semibold disabled:opacity-50">
              {reset.isPending ? tr("Resetting…") : tr("Reset to platform defaults ($5–$50)")}</button>
          </div>
        )}
      </form>
    </div>
  );
}

function LiveTab({
  viewerArtistId,
  viewerIsFounder = false,
  hostInvites = [],
  hostWatchdog = [],
  freeBoostsBalance = 0,
  artists,
  stations,
  focusStationId,
  sessions,
  offlineSubmissions,
  songRequests,
  tracks,
  listenerName,
  voterKey,
  onListenerNameChange,
  tunedSessionId,
  onTuneIn,
  onLeave,
  onUpload,
  onNeedLogin,
  onGoSignup,
  onBecomeHost,
  onBoost,
  onOpenArtist,
}: {
  viewerArtistId: number | null;
  viewerIsFounder?: boolean;
  hostInvites?: HostInvite[];
  hostWatchdog?: HostWatchdogItem[];
  freeBoostsBalance?: number;
  artists: Artist[];
  stations: Station[];
  focusStationId?: number | null;
  sessions: LiveSession[];
  offlineSubmissions: OfflineSubmission[];
  songRequests: SongRequest[];
  tracks: Track[];
  listenerName: string;
  voterKey: string;
  onListenerNameChange: (n: string) => void;
  tunedSessionId: number | null;
  onTuneIn: (id: number) => void;
  onLeave: () => void;
  onUpload: () => void;
  onNeedLogin: () => void;
  onGoSignup: () => void;
  onBecomeHost: () => void;
  onBoost: (track: Track, hostArtistId: number, stationId?: number | null) => void;
  onOpenArtist: (artistId: number) => void;
}) {
  const viewerTrackCount = viewerArtistId == null ? 0 : tracks.filter((t) => t.artistId === viewerArtistId).length;
  // Live rows are per SHOW, not per host: a Host Premium host can run
  // two stations at once, and each running show gets its own row with
  // its own station name. External-stream hosts (live flag, no
  // on-platform session) keep their single artist row.
  const liveRows: { artist: Artist; session: LiveSession | null }[] = [
    ...sessions.flatMap((s) => {
      const artist = artists.find((a) => a.id === s.hostArtistId);
      return artist ? [{ artist, session: s as LiveSession | null }] : [];
    }),
    ...artists
      .filter((a) => a.isLive && !sessions.some((s) => s.hostArtistId === a.id))
      .map((artist) => ({ artist, session: null as LiveSession | null })),
  ];
  const liveArtists = liveRows.map((r) => r.artist);
  // Host Stations: Host Premium stations take top billing — premium
  // hosts list before basic hosts (stable sort keeps the house
  // order inside each group).
  const hosts = artists.filter((a) => a.isHost).sort((x, y) => Number(y.isHostPremium) - Number(x.isHostPremium));
  const tunedSession = sessions.find((s) => s.id === tunedSessionId) ?? null;
  const tunedHost = tunedSession ? (artists.find((a) => a.id === tunedSession.hostArtistId) ?? null) : null;
  const tunedStatus = tunedHost ? submissionStatusFor(tunedHost, sessions, offlineSubmissions, listenerName) : null;
  // The signed-in host's own station, pinned at the top of the tab.
  const myStation = viewerArtistId == null ? null : (artists.find((a) => a.id === viewerArtistId && a.isHost) ?? null);
  const myWaitingSubmissions = myStation ? waitingSubmissionsFor(myStation.id, sessions, offlineSubmissions) : [];
  const scrollToHostConsole = () => {
    document.getElementById("live-host-console")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  const [submitForId, setSubmitForId] = useState<number | null>(null);
  const [submitStationForId, setSubmitStationForId] = useState<number | null>(null);
  const [requestForKey, setRequestForKey] = useState<string | null>(null);
  // A host this viewer co-hosts for (Host Premium live): their
  // stations get a console here too, run with the co-host's keys.
  const coHostForStation = viewerArtistId == null ? null
    : (artists.find((a) => a.isHost && a.isHostPremium && a.coHostArtistId === viewerArtistId && a.id !== viewerArtistId) ?? null);
  // Host Stations directory rows are per STATION: a host with a
  // second station lists twice, each row labeled with its own
  // station name under the host's name. A host with no station row
  // yet (never went live) still lists once, from their artist row.
  const directoryRows: { artist: Artist; station: Station | null }[] = hosts.flatMap((a) => {
    const own = stations
      .filter((s) => s.hostArtistId === a.id)
      .sort((x, y) => Number(y.isPrimary) - Number(x.isPrimary));
    return own.length > 0
      ? own.map((station) => ({ artist: a, station: station as Station | null }))
      : [{ artist: a, station: null as Station | null }];
  });
  // Named-link landing: scroll the focused station's directory card
  // into view once the tab settles.
  useEffect(() => {
    if (focusStationId == null) return;
    const t = window.setTimeout(() => {
      document.getElementById(`station-card-${focusStationId}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 350);
    return () => window.clearTimeout(t);
  }, [focusStationId]);

  return (
    <section aria-label={tr("Live stations")} className="pt-4">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="font-display text-xl">{tr("LIVE")}</h2>
        <span className="text-sm text-[var(--dim)]">{`${liveRows.length} ${tr(liveRows.length === 1 ? "station" : "stations")}`}</span>
      </div>
      {tunedSession && (
        <LiveRoom session={tunedSession} artists={artists} songRequests={songRequests} tracks={tracks} listenerName={listenerName} voterKey={voterKey} onListenerNameChange={onListenerNameChange} onLeave={onLeave} submissionLimit={tunedStatus} viewerArtistId={viewerArtistId} viewerTrackCount={viewerTrackCount} onUpload={onUpload} onNeedLogin={onNeedLogin} onGoSignup={onGoSignup} onBoost={onBoost} />
      )}
      {tunedSessionId != null && !tunedSession && (
        <div className="mt-4 p-4 text-center">
          <RadioTower size={28} className="mx-auto text-[var(--dim)]" />
          <p className="mt-2 font-semibold">{tr("That stream has ended.")}</p>
          <p className="mt-1 text-sm text-[var(--dim)]">{tr("The host signed off — catch the next one below.")}</p>
          <button type="button" onClick={onLeave} className="mt-3 px-4 py-2 text-sm font-semibold">{tr("Back to the list")}</button>
        </div>
      )}

      {liveRows.length === 0 && (
        <p className="mt-4 text-sm text-[var(--dim)]">{tr("Nobody's live right now.")}</p>
      )}
      <ul className="mt-3 space-y-3">
        {liveRows.filter((row) => !tunedSession || row.session?.id !== tunedSession.id).map(({ artist, session }) => {
          const nowPlaying = session?.queue.find((q) => q.isCurrent);
          const upNext = session ? liveQueueCounts(session.queue).upNext : 0;
          const pendingRequests = songRequests.filter((r) => r.hostArtistId === artist.id && r.status === "pending" && (session ? r.sessionId == null || r.sessionId === session.id : r.sessionId == null)).length;
          const status = session
            ? submissionStatusFor(artist, [session], offlineSubmissions.filter((s) => s.stationId == null || s.stationId === session.stationId), listenerName)
            : submissionStatusFor(artist, sessions, offlineSubmissions, listenerName);
          const rowKey = session ? `s${session.id}` : `a${artist.id}`;
          const rowStationName = session ? (session.stationName || artist.stationName || artist.name) : (artist.stationName || artist.name);
          const rowTitle = session ? session.title : artist.liveTitle;
          return (
            <li key={rowKey} className="px-4 py-3">
              <div className="flex items-start gap-3">
                <button type="button" onClick={() => onOpenArtist(artist.id)} aria-label={tr("Open {a}'s profile", { a: artist.name })} className="flex min-h-11 min-w-11 shrink-0 items-center justify-center">
                  <img src={artist.avatarUrl ?? defaultAvatar} alt="" className="h-12 w-12 rounded-full object-cover" />
                </button>
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 font-semibold">
                    <button type="button" onClick={() => onOpenArtist(artist.id)} className="min-w-0 break-words py-1 text-left font-semibold">{rowStationName}</button> <LiveBadge />
                    {session?.autoDj && <span className="inline-flex max-w-full items-center gap-1 break-words  text-[11px] font-bold leading-snug text-[var(--accent)] underline underline-offset-4 decoration-2"><Bot size={10} /> {tr("AUTO DJ")}</span>}
                  </p>
                  <p className="text-xs text-[var(--dim)]">
                    {artist.name}<VerifiedMark artist={artist} size={12} />
                    {rowTitle && <> · “{rowTitle}”</>}
                    {artist.liveStartedAt && <> · {new Date(artist.liveStartedAt).toLocaleTimeString(currentLocale(), { hour: "numeric", minute: "2-digit" })}</>}
                  </p>
                  {session && (
                    <p className="mt-0.5 break-words text-xs text-[var(--dim)]">
                      {nowPlaying ? <>{tr("Now playing:")} <span className="font-semibold text-[var(--text)]">{nowPlaying.trackTitle ?? tr("a track")}</span> {tr("by")} {nowPlaying.trackArtistName ?? tr("unknown")} · </> : null}
                      {`${countLabel(upNext, "{a} track to play", "{a} tracks to play")} · ${session.listeningNow} ${tr("listening now")}`}
                    </p>
                  )}
                  {!session && (
                    <p className="mt-0.5 text-xs text-[var(--dim)]">
                      {tr("Streaming on their own channel — watch from the links. Chat is on their stream.")}
                    </p>
                  )}
                </div>
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-0.5 pl-[60px]">
                  {session ? (
                    <>
                      <button
                        type="button"
                        onClick={() => onTuneIn(session.id)}
                        className="inline-flex min-h-11 items-center gap-1.5 whitespace-nowrap py-2 text-sm font-bold text-[#ff5a6e]"
                      >
                        <RadioTower size={14} /> {tunedSessionId === session.id ? tr("Tuned in") : tr("Tune in")}
                      </button>
                      {viewerArtistId === artist.id && (
                        <button type="button" onClick={scrollToHostConsole} className="inline-flex min-h-11 items-center gap-1.5 whitespace-nowrap py-2 text-sm font-bold text-[#ff5a6e]">
                          <RadioTower size={14} /> {tr("Manage station")}
                        </button>
                      )}
                      {status.limitReached ? (
                        <span className="inline-flex min-h-11 items-center gap-1.5 whitespace-nowrap py-2 text-sm font-bold opacity-60">
                          <ListPlus size={14} />  {tr("Submissions full")}</span>
                      ) : (
                        <button
                          type="button"
                          aria-expanded={submitForId === session.id}
                          onClick={() => setSubmitForId(submitForId === session.id ? null : session.id)}
                          className="inline-flex min-h-11 items-center gap-1.5 whitespace-nowrap py-2 text-sm font-bold"
                        >
                          <ListPlus size={14} />  {tr("Submit a track")}</button>
                      )}
                    </>
                  ) : (
                    <StreamLinkButtons artist={artist} showWatchLabel />
                  )}
                  {session && (artist.twitchUrl || artist.tiktokUrl || artist.youtubeUrl) && <StreamLinkButtons artist={artist} />}
                  {session && nowPlaying && viewerArtistId !== artist.id && (() => {
                    const boostTrack = tracks.find((t) => t.id === nowPlaying.trackId) ?? null;
                    return boostTrack ? (
                      <button type="button" onClick={() => onBoost(boostTrack, artist.id, session.stationId)} aria-label={tr("Boost {a} onto a host station", { a: boostTrack.title })} className="inline-flex min-h-11 items-center gap-1.5 whitespace-nowrap py-2 text-sm font-bold text-[var(--accent)]">
                        <Zap size={14} /> {tr("Boost")}
                      </button>
                    ) : null;
                  })()}
                  {viewerArtistId !== artist.id && (
                  <button
                    type="button"
                    aria-expanded={requestForKey === rowKey}
                    onClick={() => setRequestForKey(requestForKey === rowKey ? null : rowKey)}
                    className="inline-flex min-h-11 items-center gap-1.5 whitespace-nowrap py-2 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2"
                  >
                    <Disc3 size={14} />  {tr("Request a song")}{pendingRequests > 0 ? ` (${pendingRequests})` : ""}
                  </button>
                  )}
              </div>
              {status.limitReached && <p className="mt-2 text-xs text-[var(--accent)]">{status.limitReason}</p>}
              {session && submitForId === session.id && (
                <SubmitToLiveForm hostArtistId={session.hostArtistId} stationId={session.stationId} stationLabel={session.stationName || session.hostName} liveNow tracks={tracks} listenerName={listenerName} onListenerNameChange={onListenerNameChange} onDone={() => setSubmitForId(null)} limit={status} viewerArtistId={viewerArtistId} viewerTrackCount={viewerTrackCount} onUpload={onUpload} onNeedLogin={onNeedLogin} onGoSignup={onGoSignup} submissionPriceCents={artist.submissionPriceCents} hostPayUrl={artist.payUrl} />
              )}
              {requestForKey === rowKey && (
                <RequestSongForm hostArtistId={artist.id} stationId={session?.stationId ?? null} stationLabel={rowStationName} tracks={tracks} listenerName={listenerName} onListenerNameChange={onListenerNameChange} onDone={() => setRequestForKey(null)} />
              )}
            </li>
          );
        })}
      </ul>

      {/* Host Stations directory: every host's station in one list,
          live or off air, each one a tap through to that host. */}
      <div className="mt-8">
        <h3 className="font-display text-lg">{tr("HOST STATIONS")}</h3>
        {hosts.length === 0 && <p className="mt-2 text-sm text-[var(--dim)]">{tr("No host stations yet.")}</p>}
        <ul className="mt-3 space-y-3">
          {directoryRows.map(({ artist: a, station }) => {
            const isLive = station ? station.isLive : stationLiveState(a, sessions.find((s) => s.hostArtistId === a.id)) !== "off";
            const cardTitle = station ? station.liveTitle : a.liveTitle;
            return (
              <li key={station ? `st${station.id}` : `a${a.id}`} id={station ? `station-card-${station.id}` : undefined} className="px-4 py-3">
                <div className="flex items-center gap-3">
                  <button type="button" onClick={() => onOpenArtist(a.id)} aria-label={tr("Open {a}'s profile", { a: a.name })} className="flex min-h-11 min-w-11 shrink-0 items-center justify-center">
                    <img src={a.avatarUrl ?? defaultAvatar} alt="" className="h-12 w-12 rounded-full object-cover" />
                  </button>
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-2 font-semibold">
                      <button type="button" onClick={() => onOpenArtist(a.id)} className="min-w-0 break-words py-1 text-left font-semibold">{station?.name || a.stationName || a.name}</button>
                      {isLive && <LiveBadge />}
                    </p>
                    <p className="text-xs text-[var(--dim)]">
                      <span style={pimpNameStyleProps(a.pimpProfile?.nameStyle)}>{a.name}</span><VerifiedMark artist={a} size={12} />
                      {!isLive && <> · {tr("Off air")}</>}
                      {cardTitle && isLive && <> · “{cardTitle}”</>}
                    </p>
                  </div>
                </div>
                {viewerArtistId !== a.id && (station == null || station.isPrimary) && (
                  <div className="mt-1 pl-[60px]">
                    <PayDoor payUrl={a.payUrl} label={<><BadgeDollarSign size={14} /> {tr("Tip")}</>} className="inline-flex min-h-11 items-center gap-1.5 whitespace-nowrap py-2 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2" />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        {viewerIsFounder && hostInvites.some((i) => i.status === "pending") && (
          <p className="mt-3 text-sm text-[var(--dim)]">
            {tr("Host invites waiting:")} {hostInvites.filter((i) => i.status === "pending").map((i) => i.artistName).join(", ")}
          </p>
        )}
        {viewerIsFounder && hostWatchdog.length > 0 && (
          <div className="mt-4">
            <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--dim)]">{tr("Skipped songs — still unplayed")}</p>
            <ul className="mt-1 space-y-1">
              {hostWatchdog.map((w) => (
                <li key={w.id} className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="min-w-0 break-words"><span className="font-semibold">{w.trackTitle}</span>
                    <span className="text-[var(--dim)]"> · {w.senderName} → {w.hostName}</span></span>
                  <span className="max-w-full break-words text-[11px] font-bold leading-snug text-[var(--accent)]">
                    {w.kind === "boost" ? tr("BOOST") : tr("SUBMISSION")}{w.paid && <> — {tr("PAID")}</>} · {tr("waiting")} {watchdogWaitLabel(w.waitingSince)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      <div id="live-host-console" className="scroll-mt-40">
        <GoLivePanel surface="live" ownerArtistId={viewerArtistId} freeBoostsBalance={freeBoostsBalance} artists={artists} stations={stations} sessions={sessions} songRequests={songRequests} tracks={tracks} offlineSubmissions={offlineSubmissions} />
      </div>

      {coHostForStation && (
        <div id="live-cohost-console" className="scroll-mt-40">
          <GoLivePanel surface="cohost" ownerArtistId={viewerArtistId} onBehalfOfHostId={coHostForStation.id} artists={artists} stations={stations} sessions={sessions} songRequests={songRequests} tracks={tracks} offlineSubmissions={offlineSubmissions} />
        </div>
      )}

      {myStation && (
        <div className="mt-6">
          <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--dim)]">
            {tr("Submissions waiting (")}{myWaitingSubmissions.length})
          </p>
          {myWaitingSubmissions.length === 0 && <p className="mt-1 text-sm text-[var(--dim)]">{tr("No submissions waiting right now.")}</p>}
          <ul className="mt-1 space-y-1">
            {myWaitingSubmissions.map((sub) => (
              <li key={sub.key} className="flex flex-wrap items-center gap-2 text-sm">
                <span className="min-w-0 break-words"><span className="font-semibold">{sub.trackTitle ?? tr("Untitled track")}</span>
                <span className="text-[var(--dim)]"> · {sub.trackArtistName ?? ""}</span></span>
                <span className="max-w-full break-words  text-[11px] font-bold leading-snug text-[var(--accent)]">{tr("WAITING")}</span>
                {sub.isColdestBoost && <span className="word-gaps max-w-full break-words  text-[11px] font-bold leading-snug text-[#8fd0ff]">{tr("COLDEST OF THE WEEK — SHOW LOVE")}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}
      {!myStation && (
        <div className="mt-8">
          <p className="font-display text-base">{tr("RUN YOUR OWN STATION")}</p>
          <p className="mt-1 max-w-2xl text-sm leading-relaxed text-[#cfcfd4]">{tr("Become a Host with Host Premium — $20/month: your own station, go live, artists submit songs to you, set your own boost prices — boosts run through your own money link. Uploads are free with your premium, billing runs through Stripe's secure checkout — and cancel anytime keeping your free artist account and tracks.")}{" "}{tr("Plus 5 free boosts when you sign up as a host.")}{" "}{tr("Access to go live is granted upon successful payment of the host subscription.")}</p>
          <button type="button" onClick={onBecomeHost} className="mt-2 inline-flex min-h-11 items-center gap-2 py-2 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2">
            <RadioTower size={16} /> {tr("Become a Host — $20/mo")}
          </button>
        </div>
      )}

      {/* All stations, tucked closed: offline submit + stream links */}
      <LiveSection
        id="live-all-stations"
        defaultOpen={false}
        className="mt-8"
        title={tr("ALL STATIONS — SUBMIT A TRACK")}
        titleClassName="font-display text-lg"
      >
      {hosts.length === 0 && <p className="mt-2 text-sm text-[var(--dim)]">{tr("No stations yet — hosts get a station page with their stream links here.")}</p>}
      {liveArtists.length > 0 && (
        <p className="mt-2 text-sm text-[var(--dim)]">{tr("Stations live now take submissions on their card at the top of this tab — tap Submit a track there. Offline stations that take submissions are listed here.")}</p>
      )}
      {hosts.length > 0 && hosts.every((a) => stationLiveState(a, sessions.find((s) => s.hostArtistId === a.id)) !== "off") && (
        <p className="mt-2 text-sm text-[var(--dim)]">{tr("No offline stations right now — every station is live above.")}</p>
      )}
      <ul className="mt-3 space-y-2">
        {hosts.filter((a) => stationLiveState(a, sessions.find((s) => s.hostArtistId === a.id)) === "off").map((a) => {
          const offlineAccepting = stationLiveState(a, sessions.find((s) => s.hostArtistId === a.id)) === "off" && stationAcceptsSubmissions(a, sessions);
          const pendingOffline = offlineSubmissions.filter((s) => s.hostArtistId === a.id && s.status === "pending").length;
          const status = offlineAccepting ? submissionStatusFor(a, sessions, offlineSubmissions, listenerName) : null;
          const stationSession = sessions.find((s) => s.hostArtistId === a.id) ?? null;
          return (
            <li key={a.id} className="px-4 py-3">
              <div className="flex items-start gap-3">
                <button type="button" onClick={() => onOpenArtist(a.id)} aria-label={tr("Open {a}'s profile", { a: a.name })} className="flex min-h-11 min-w-11 shrink-0 items-center justify-center">
                  <img src={a.avatarUrl ?? defaultAvatar} alt="" className="h-11 w-11 rounded-full object-cover" />
                </button>
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 font-semibold">
                    <button type="button" onClick={() => onOpenArtist(a.id)} className="min-w-0 break-words py-1 text-left font-semibold">{a.stationName || a.name}</button> {stationLiveState(a, stationSession) !== "off" && <LiveBadge />}
                    {offlineAccepting && <span className="max-w-full break-words  text-[11px] font-bold leading-snug text-[var(--accent)]">{tr("ACCEPTING SUBMISSIONS")}</span>}
                  </p>
                  <p className="break-words text-xs text-[var(--dim)]">
                    {`${a.name} · ${countLabel(a.trackCount, "{a} track", "{a} tracks")} · ${countLabel(a.followerCount, "{a} follower", "{a} followers")}${offlineAccepting && pendingOffline > 0 ? ` · ${pendingOffline} ${tr(pendingOffline === 1 ? "submission" : "submissions")} ${tr("waiting")}` : ""}${status?.limitReached ? ` ${tr("· submissions full")}` : ""}${stationSession ? ` · ${countLabel(liveQueueCounts(stationSession.queue).upNext, "{a} track to play", "{a} tracks to play")}` : ""}`}
                  </p>
                </div>
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-0.5 pl-[56px]">
                  {stationSession && (
                    <button type="button" onClick={() => onTuneIn(stationSession.id)} className="inline-flex min-h-11 items-center gap-1.5 whitespace-nowrap py-2 text-sm font-bold text-[#ff5a6e]">
                      <RadioTower size={14} /> {tunedSessionId === stationSession.id ? tr("Tuned in") : tr("Tune in")}
                    </button>
                  )}
                  {!offlineAccepting && <span className="inline-flex min-h-11 items-center whitespace-nowrap text-sm text-[var(--dim)]">{tr("Not taking submissions while offline")}</span>}
                  {offlineAccepting && !status?.limitReached && (
                    <button type="button" aria-expanded={submitStationForId === a.id} onClick={() => setSubmitStationForId(submitStationForId === a.id ? null : a.id)} className="inline-flex min-h-11 items-center gap-1.5 whitespace-nowrap py-2 text-sm font-bold">
                      <ListPlus size={14} /> {tr("Submit a track")}
                    </button>
                  )}
                  {(a.twitchUrl || a.tiktokUrl || a.youtubeUrl) ? <StreamLinkButtons artist={a} /> : <span className="inline-flex min-h-11 items-center whitespace-nowrap text-sm text-[var(--dim)]">{tr("No stream links yet")}</span>}
              </div>
              {offlineAccepting && submitStationForId === a.id && (
                <SubmitToLiveForm hostArtistId={a.id} stationLabel={a.stationName || a.name} liveNow={false} tracks={tracks} listenerName={listenerName} onListenerNameChange={onListenerNameChange} onDone={() => setSubmitStationForId(null)} limit={status} viewerArtistId={viewerArtistId} viewerTrackCount={viewerTrackCount} onUpload={onUpload} onNeedLogin={onNeedLogin} onGoSignup={onGoSignup} submissionPriceCents={a.submissionPriceCents} hostPayUrl={a.payUrl} />
              )}
            </li>
          );
        })}
      </ul>
      </LiveSection>

      <HowItWorks lead={tr("Hosts run live stations here or on their own stream — tune in, chat, submit a track, or request a song.")}>
      <p className="max-w-2xl text-sm text-[#cfcfd4]">
        {tr("Hosts run their station live two ways:")} <span className="font-bold text-white">{tr("right here on the platform")}</span> {tr("— the host works a queue, you tune in and hear what's playing now, live chat runs beside it — or")} <span className="font-bold text-white">{tr("out on Twitch, TikTok or YouTube")}</span>{tr(", with the watch links on their station page. Stations live here show")} <span className="font-bold text-white">{tr("ACCEPTING SUBMISSIONS")}</span>{tr(": send a track into the live queue. Hosts can also take submissions while they're offline — those queue up for their next live show. Just listening? Hit")} <span className="font-bold text-white">{tr("Request a song")}</span> {tr("on any live station — pick a track on the platform or name any song you want to hear, add a shoutout if you want, and it lands on the host's request board.")}</p>
      </HowItWorks>
      <PlayerClearance />
    </section>
  );
}

function RequestSongForm({
  hostArtistId,
  stationId,
  stationLabel,
  tracks,
  listenerName,
  onListenerNameChange,
  onDone,
}: {
  hostArtistId: number;
  stationId?: number | null;
  stationLabel: string;
  tracks: Track[];
  listenerName: string;
  onListenerNameChange: (n: string) => void;
  onDone: () => void;
}) {
  const queryClient = useQueryClient();
  const [mode, setMode] = useState<"track" | "named">(tracks.length > 0 ? "track" : "named");
  const [trackId, setTrackId] = useState<number>(tracks[0]?.id ?? 0);
  const [songTitle, setSongTitle] = useState("");
  const [songArtist, setSongArtist] = useState("");
  const [name, setName] = useState(listenerName);
  // Signing out clears the listener name — never leave the signed-in
  // person's name prefilled for the next guest (2026-12-15 check).
  useEffect(() => { if (!listenerName) setName(""); }, [listenerName]);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const station = stationLabel;

  const requestMut = useMutation({
    mutationFn: async () =>
      api.requestSong({
        hostArtistId,
        stationId: stationId ?? null,
        trackId: mode === "track" ? trackId : null,
        requestedTitle: mode === "named" ? songTitle.trim() : "",
        requestedArtist: mode === "named" ? songArtist.trim() : "",
        requesterName: name.trim(),
        message: message.trim(),
      }),
    onSuccess: () => {
      setDone(true);
      void queryClient.invalidateQueries({ queryKey: ["platform"] });
    },
    onError: (e) => setError(e instanceof Error ? tr(e.message) : tr("That request didn't go through.")),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) { setError(tr("Put your name on the request so the host knows who asked.")); return; }
    if (mode === "track" && !trackId) { setError(tr("Pick a track, or switch to naming a song instead.")); return; }
    if (mode === "named" && !songTitle.trim()) { setError(tr("Type the song you want to hear.")); return; }
    setError("");
    onListenerNameChange(name.trim());
    requestMut.mutate();
  };

  if (done) {
    return (
      <div className="mt-3 p-4 text-center">
        <Check size={26} className="mx-auto text-[var(--accent)]" />
        <p className="mt-1 font-semibold">{tr("Request sent to")} {station}.</p>
        <p className="mx-auto mt-1 max-w-md text-sm text-[var(--dim)]">{tr("It's on the host's request board now. Stay tuned in — when the host picks it up, it plays for the whole room.")}</p>
        <button type="button" onClick={onDone} className="mt-3 px-4 py-2 text-sm font-semibold">{tr("Done")}</button>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="mt-3 space-y-3 p-4">
      <p className="flex items-center gap-2 text-sm font-semibold"><Disc3 size={15} className="text-[var(--accent)]" /> <span>{tr("Request a song on")} {station} {tr("— live now")}</span></p>
      <div className="grid gap-2 sm:grid-cols-2" role="group" aria-label={tr("How do you want to request?")}>
        <button type="button" aria-pressed={mode === "track"} onClick={() => setMode("track")} className={` p-2.5 text-left text-sm ${mode === "track" ? " bg-[#c9d1d914]" : ""}`}>
          <span className="font-bold">{tr("Pick a track here")}</span>
          <span className="mt-0.5 block text-xs text-[var(--dim)]">{tr("A song that's already on the platform — the host can play it in the room with one tap.")}</span>
        </button>
        <button type="button" aria-pressed={mode === "named"} onClick={() => setMode("named")} className={` p-2.5 text-left text-sm ${mode === "named" ? " bg-[#c9d1d914]" : ""}`}>
          <span className="font-bold">{tr("Name any song")}</span>
          <span className="mt-0.5 block text-xs text-[var(--dim)]">{tr("Any song you want to hear — type the title and who it's by, and the host sees the ask.")}</span>
        </button>
      </div>
      {mode === "track" ? (
        <div>
          <label htmlFor={`request-track-${hostArtistId}`} className="text-sm font-medium">{tr("Song")}</label>
          <select id={`request-track-${hostArtistId}`} value={trackId} onChange={(e) => setTrackId(Number(e.target.value))} className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm outline-none focus:border-[var(--accent)]">
            {tracks.map((t) => (<option key={t.id} value={t.id}>{t.title} — {t.artistName}</option>))}
          </select>
          {tracks.length === 0 && <p className="mt-1 text-xs text-[var(--dim)]">{tr("No tracks on the platform yet — switch to naming a song instead.")}</p>}
        </div>
      ) : (
        <div className="grid gap-2 sm:grid-cols-2">
          <div>
            <label htmlFor={`request-title-${hostArtistId}`} className="text-sm font-medium">{tr("Song title")}</label>
            <input id={`request-title-${hostArtistId}`} {...FIELDS.requestSong.requestedTitle} value={songTitle} onChange={(e) => setSongTitle(e.target.value)} placeholder={tr("The song you want to hear")} className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]" />
          </div>
          <div>
            <label htmlFor={`request-artist-${hostArtistId}`} className="text-sm font-medium">{tr("By")} <span className="text-[var(--dim)]">{tr("(optional)")}</span></label>
            <input id={`request-artist-${hostArtistId}`} {...FIELDS.requestSong.requestedArtist} value={songArtist} onChange={(e) => setSongArtist(e.target.value)} placeholder={tr("Who it's by")} className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]" />
          </div>
        </div>
      )}
      <div className="grid gap-2 sm:grid-cols-2">
        <div>
          <label htmlFor={`request-name-${hostArtistId}`} className="text-sm font-medium">{tr("Your name")}</label>
          <input id={`request-name-${hostArtistId}`} {...FIELDS.requestSong.requesterName} value={name} onChange={(e) => setName(e.target.value)} placeholder={tr("Who's asking")} className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]" />
        </div>
        <div>
          <label htmlFor={`request-message-${hostArtistId}`} className="text-sm font-medium">{tr("Shoutout / dedication")} <span className="text-[var(--dim)]">{tr("(optional)")}</span></label>
          <input id={`request-message-${hostArtistId}`} {...FIELDS.requestSong.message} value={message} onChange={(e) => setMessage(e.target.value)} placeholder={tr("Say who it's for")} className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]" />
        </div>
      </div>
      {error && <p role="alert" className="text-sm text-[var(--accent)]">{error}</p>}
      <button type="submit" disabled={requestMut.isPending || (mode === "track" && tracks.length === 0)} className="inline-flex w-full items-center justify-center gap-2 px-4 py-2.5 font-bold text-[var(--accent)] underline underline-offset-4 decoration-2 disabled:opacity-50">
        <Disc3 size={16} /> {requestMut.isPending ? tr("Sending…") : tr("Send the request")}
      </button>
      <p className="text-xs text-[var(--dim)]">{tr("Requests go to the host's request board — different from submitting your own track. The host works the board live; a request is an ask from a listener, not a promise.")}</p>
    </form>
  );
}

function SongRequestBoard({
  requests,
  hostMode,
  emptyText,
}: {
  requests: SongRequest[];
  hostMode?: boolean;
  emptyText: string;
}) {
  const queryClient = useQueryClient();
  const [error, setError] = useState("");
  const invalidate = () => void queryClient.invalidateQueries({ queryKey: ["platform"] });
  const onErr = (e: unknown) => setError(e instanceof Error ? tr(e.message) : tr("That didn't go through — try again."));
  const playMut = useMutation({ mutationFn: async (id: number) => api.playSongRequest({ id }), onSuccess: invalidate, onError: onErr });
  const resolveMut = useMutation({
    mutationFn: async (args: { id: number; decision: "played" | "dismissed" | "pending" }) => api.resolveSongRequest(args),
    onSuccess: invalidate,
    onError: onErr,
  });

  const pending = requests.filter((r) => r.status === "pending");
  const settled = requests.filter((r) => r.status !== "pending").slice(0, 5);

  if (requests.length === 0) {
    return <p className="mt-2 text-sm text-[var(--dim)]">{emptyText}</p>;
  }

  const row = (r: SongRequest) => (
    <li key={r.id} className={`flex flex-wrap items-center gap-2 px-2.5 py-2 text-sm ${r.status === "pending" ? " text-[#d8d8dc]" : " text-[var(--dim)] opacity-75"}`}>
      <img src={r.coverUrl ?? defaultCover} alt="" className="h-8 w-8 shrink-0 rounded object-cover" />
      <span className="min-w-0 flex-1">
        <span className="block break-words font-semibold text-[var(--text)]">{r.trackTitle ?? r.requestedTitle}</span>
        <span className="block break-words text-xs text-[var(--dim)]">
          {(r.trackArtistName ?? r.requestedArtist) || "—"}  {tr("· requested by")} {r.requesterName}
          {r.message && <> · “{r.message}”</>}
        </span>
      </span>
      <span className="shrink-0  text-[11px] font-bold text-[var(--accent)]">{tr("REQUEST")}</span>
      {r.status === "played" && <span className="shrink-0  text-[11px] font-bold text-[var(--accent)] underline underline-offset-4 decoration-2">{tr("PLAYED")}</span>}
      {r.status === "dismissed" && <span className="shrink-0 text-[11px] font-bold uppercase tracking-wide">{tr("Passed")}</span>}
      {hostMode && r.status === "pending" && (
        <span className="inline-flex shrink-0 flex-wrap gap-1.5">
          <button type="button" aria-label={tr("Play request {a}", { a: r.trackTitle ?? r.requestedTitle })} onClick={() => { setError(""); playMut.mutate(r.id); }} disabled={playMut.isPending} className="inline-flex items-center gap-1 whitespace-nowrap px-2.5 py-1.5 text-[11px] font-bold text-[var(--accent)] underline underline-offset-4 decoration-2 disabled:opacity-50">
            <Play size={12} /> {r.trackId != null ? tr("Play it now") : tr("Mark played")}
          </button>
          {r.trackId != null && (
            <button type="button" aria-label={tr("Mark request {a} played without starting it", { a: r.trackTitle ?? r.requestedTitle })} onClick={() => { setError(""); resolveMut.mutate({ id: r.id, decision: "played" }); }} className="px-2.5 py-1.5 text-[11px] font-bold">
              {tr("Played already")}</button>
          )}
          <button type="button" aria-label={tr("Pass on request {a}", { a: r.trackTitle ?? r.requestedTitle })} onClick={() => { setError(""); resolveMut.mutate({ id: r.id, decision: "dismissed" }); }} className="px-2.5 py-1.5 text-[11px] font-bold">
            {tr("Pass")}</button>
        </span>
      )}
      {hostMode && r.status !== "pending" && (
        <button type="button" aria-label={tr("Put request {a} back on the board", { a: r.trackTitle ?? r.requestedTitle })} onClick={() => { setError(""); resolveMut.mutate({ id: r.id, decision: "pending" }); }} className="shrink-0 px-2.5 py-1.5 text-[11px] font-bold">
          {tr("Back on board")}</button>
      )}
    </li>
  );

  return (
    <div>
      {pending.length > 0 ? (
        <ul className="mt-2 space-y-1.5">{pending.map(row)}</ul>
      ) : (
        <p className="mt-2 text-sm text-[var(--dim)]">{tr("No requests waiting right now.")}</p>
      )}
      {settled.length > 0 && (
        <>
          <p className="mt-3 text-[11px] font-bold uppercase tracking-wide text-[var(--dim)]">{tr("Already worked")}</p>
          <ul className="mt-1.5 space-y-1.5">{settled.map(row)}</ul>
        </>
      )}
      {error && <p role="alert" className="mt-2 text-sm text-[var(--accent)]">{error}</p>}
    </div>
  );
}

function SubmitToLiveForm({
  hostArtistId,
  stationId,
  stationLabel,
  liveNow,
  tracks,
  onDone,
  limit,
  viewerArtistId,
  viewerTrackCount,
  onUpload,
  onNeedLogin,
  onGoSignup,
  submissionPriceCents = 0,
  hostPayUrl = null,
}: {
  hostArtistId: number;
  // The station this form submits to, when opened from a specific
  // station's row or room. Without it the server uses the host's
  // running show / primary station, as before stations.
  stationId?: number | null;
  stationLabel: string;
  liveNow: boolean;
  tracks: Track[];
  listenerName: string;
  onListenerNameChange: (n: string) => void;
  onDone: () => void;
  limit?: SubmissionStatus | null;
  viewerArtistId?: number | null;
  viewerTrackCount?: number;
  onUpload?: () => void;
  onNeedLogin?: () => void;
  onGoSignup?: () => void;
  // Paid submissions (White, 2026-12-31): the host's submission price
  // and their own pay link. Price 0 = free, the exact old flow.
  submissionPriceCents?: number;
  hostPayUrl?: string | null;
}) {
  const queryClient = useQueryClient();
  // Submissions send one of YOUR OWN public songs — the server derives
  // your name from your profile, so there is no name to type here.
  const ownPublicTracks = tracks.filter((t) => t.artistId === viewerArtistId && !t.profileOnly);
  const [trackId, setTrackId] = useState<number>(ownPublicTracks[0]?.id ?? 0);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const [paidConfirmed, setPaidConfirmed] = useState(false);

  const submitMut = useMutation({
    mutationFn: async () => api.submitTrackToLive({ hostArtistId, stationId: stationId ?? null, trackId }),
    onSuccess: () => {
      setDone(true);
      setPaidConfirmed(false);
      void queryClient.invalidateQueries({ queryKey: ["platform"] });
    },
    onError: (e) => setError(e instanceof Error ? tr(e.message) : tr("That submission didn't go through.")),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (viewerArtistId == null) { setError(tr("Log in as an artist to send one of your tracks to this station's queue.")); return; }
    if (!trackId) { setError(tr("Pick one of your tracks to submit.")); return; }
    if (limit?.limitReached) { setError(limit.limitReason ?? "This station isn't taking submissions right now."); return; }
    if (submissionPriceCents > 0 && !paidConfirmed) { setError(tr("Pay through the host's link and check the box first.")); return; }
    setError("");
    submitMut.mutate();
  };

  if (done) {
    return (
      <div className="mt-3 p-4 text-center">
        <Check size={26} className="mx-auto text-[var(--accent)]" />
        <p className="mt-1 font-semibold">{tr("Submitted to")} {stationLabel}.</p>
        <p className="mx-auto mt-1 max-w-md text-sm text-[var(--dim)]">{liveNow ? tr("It's in the live queue now. Tune in and listen for it.") : tr("It's queued for the host's next live show. Tune in when they go live and listen for it.")}</p>
        <button type="button" onClick={onDone} className="mt-3 px-4 py-2 text-sm font-semibold">{tr("Done")}</button>
      </div>
    );
  }

  // Guests get the door, not a dead-end form: no empty track dropdown,
  // no "upload first" for someone with no account (2026-12-16 check).
  if (viewerArtistId == null) {
    return (
      <div className="mt-3 p-4">
        <p className="text-sm font-semibold">{tr("Submit a track to")} {stationLabel}{liveNow ? tr(" — live now") : tr(" — offline, plays when they go live")}</p>
        <p className="mt-1 text-sm text-[var(--dim)]">{tr("Log in as an artist to send one of your tracks to this station's queue.")}</p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {onGoSignup && (
            <button type="button" onClick={onGoSignup} className="inline-flex items-center gap-2 px-4 py-2 font-bold text-[var(--accent)] underline underline-offset-4 decoration-2">
              <UserPlus size={16} />  {tr("Create my free profile")}</button>
          )}
          {onNeedLogin && (
            <button type="button" onClick={onNeedLogin} className="inline-flex items-center gap-2 px-4 py-2 font-semibold">
              <LogIn size={16} />  {tr("Log in")}</button>
          )}
        </div>
      </div>
    );
  }

  // Signed in with nothing public to send: the upload prompt alone,
  // never an empty dropdown with a disabled submit under it.
  if (ownPublicTracks.length === 0) {
    return (
      <div className="mt-3 p-4">
        <p className="text-sm font-semibold">{tr("Submit a track to")} {stationLabel}{liveNow ? tr(" — live now") : tr(" — offline, plays when they go live")}</p>
        <p className="mt-1 text-sm text-[var(--dim)]">{(viewerTrackCount ?? 0) === 0
          ? tr("You don't have a song up yet — upload your first song, then submit it to this station.")
          : tr("Upload a track first — submissions send one of your own tracks to a host's live queue.")}</p>
        {onUpload && (
          <button type="button" onClick={onUpload} className="mt-3 inline-flex items-center gap-2 px-4 py-2.5 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2">
            <Upload size={16} />  {tr("Upload your first song")}</button>
        )}
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="mt-3 space-y-3 p-4">
      <p className="text-sm font-semibold">{tr("Submit a track to")} {stationLabel}{liveNow ? tr(" — live now") : tr(" — offline, plays when they go live")}</p>
      <div>
        <label htmlFor={`submit-track-${hostArtistId}`} className="text-sm font-medium">{tr("Track")}</label>
        <select id={`submit-track-${hostArtistId}`} value={trackId} onChange={(e) => setTrackId(Number(e.target.value))} className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm outline-none focus:border-[var(--accent)]">
          {ownPublicTracks.map((t) => (<option key={t.id} value={t.id}>{t.title} — {t.artistName}</option>))}
        </select>
      </div>
      {submissionPriceCents > 0 && (
        <SubmissionChargeGate priceCents={submissionPriceCents} payUrl={hostPayUrl} paidConfirmed={paidConfirmed} onPaidChange={setPaidConfirmed} />
      )}
      {limit?.limitReached && <p role="alert" className="text-sm text-[var(--accent)]">{limit.limitReason}</p>}
      {error && <p role="alert" className="text-sm text-[var(--accent)]">{error}</p>}
      <button type="submit" disabled={submitMut.isPending || ownPublicTracks.length === 0 || !!limit?.limitReached || (submissionPriceCents > 0 && !paidConfirmed)} className="inline-flex w-full items-center justify-center gap-2 px-4 py-2.5 font-bold text-[var(--accent)] underline underline-offset-4 decoration-2 disabled:opacity-50">
        <ListPlus size={16} /> {submitMut.isPending ? tr("Submitting…") : liveNow ? tr("Submit to the live queue") : tr("Submit — plays when they go live")}
      </button>
      <p className="text-xs text-[var(--dim)]">{tr("Submissions land in the host's queue in order")}{liveNow ? tr(" — live now") : tr(" — offline ones join the live queue when the host goes live")}{tr(".")}</p>
    </form>
  );
}

// Collapsible live sections, Loudman-style: every section in the live
// room and the host console gets the same header row with a shrink/expand
// chevron, so the host can shrink down everything but what they're
// working. Children stay mounted while shrunk (hidden, not unmounted) so
// chat scroll, typed forms and queue state survive a shrink. Open/shut
// choices are remembered for the page session, across tab switches.
// Defaults: everything starts open except pure setup (stream links).
const liveSectionOpenState = new Map<string, boolean>();

function LiveSection({
  id,
  title,
  icon,
  badge,
  headerExtra,
  defaultOpen = true,
  className = "",
  titleClassName = "text-sm font-bold",
  children,
}: {
  id: string;
  title: ReactNode;
  icon?: ReactNode;
  badge?: ReactNode;
  headerExtra?: ReactNode;
  defaultOpen?: boolean;
  className?: string;
  titleClassName?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(() => liveSectionOpenState.get(id) ?? defaultOpen);
  const toggle = () =>
    setOpen((v) => {
      liveSectionOpenState.set(id, !v);
      return !v;
    });
  return (
    <div className={`scroll-mt-[calc(var(--app-header-h,8.625rem)+0.75rem)] scroll-mb-[calc(var(--player-h,10rem)+2rem+env(safe-area-inset-bottom))] ${className}`}>
      <div className="flex items-center gap-2">
        <button type="button" aria-expanded={open} onClick={toggle} className="flex min-h-11 min-w-0 flex-1 scroll-mt-[calc(var(--app-header-h,8.625rem)+0.75rem)] scroll-mb-[calc(var(--player-h,10rem)+2rem+env(safe-area-inset-bottom))] flex-wrap items-center gap-x-2 gap-y-0.5 py-2 text-left">
          {icon}
          <span className={`min-w-0 flex-1 basis-40 break-words ${titleClassName}`}>{title}</span>
          {badge}
          <ChevronDown size={16} className={`shrink-0 text-[var(--dim)] transition-transform ${open ? "rotate-180" : ""}`} />
        </button>
        {headerExtra}
      </div>
      <div className={open ? "mt-2" : "hidden"}>{children}</div>
    </div>
  );
}

// Auto DJ driver: watches the station's current track and, when it ends,
// asks the server to advance. The server only honors the call if that
// track is still the one playing, so every room/console calling at once
// still moves the station exactly one track.
//
// A track counts as over when ANY of these fire — belt and braces, because
// relying on one signal is how the station used to go silent after a
// single song (the old code only checked elapsed-vs-duration inside the
// playback-sync effect, which runs when the track CHANGES — never when
// it ends — so nothing ever told Auto DJ to move on):
//  - the audio element's 'ended' event (natural end while audible),
//  - the audio element's 'error' event (broken file — skip it, don't die),
//  - a 1s watchdog comparing station elapsed time (now − currentStartedAt)
//    against the track's duration from metadata (covers listeners who
//    paused locally, missed events, and the host console's probe element).
// "Over" is keyed to the queue item AND its start time, so a replayed or
// restarted track never inherits the previous play's over flag.
function useAutoDjAdvance(
  session: LiveSession | null,
  audioRef: RefObject<HTMLAudioElement | null>,
): { trackOver: boolean; markOver: () => void } {
  const queryClient = useQueryClient();
  const [overKey, setOverKey] = useState<string | null>(null);
  const [retryTick, setRetryTick] = useState(0);
  const nudgeRef = useRef<{ key: string; at: number }>({ key: "", at: 0 });
  const current = session?.queue.find((q) => q.isCurrent) ?? null;
  const currentKey = current && session?.currentStartedAt ? `${current.id}:${session.currentStartedAt}` : null;
  const trackOver = currentKey != null && overKey === currentKey;
  const markOver = () => {
    if (currentKey) setOverKey(currentKey);
  };

  // Detect the end of the current track.
  useEffect(() => {
    if (!session || !current || !currentKey) return;
    const audio = audioRef.current;
    const startedAtMs = session.currentStartedAt ? new Date(session.currentStartedAt).getTime() : null;
    const srcMatches = () => !!audio && !!current.audioUrl && audio.getAttribute("src") === current.audioUrl;
    const check = () => {
      if (!audio || !srcMatches()) return;
      if (audio.ended) {
        setOverKey(currentKey);
        return;
      }
      if (
        startedAtMs != null &&
        Number.isFinite(audio.duration) &&
        audio.duration > 0 &&
        (Date.now() - startedAtMs) / 1000 >= audio.duration
      ) {
        setOverKey(currentKey);
      }
    };
    const onEndedOrError = () => {
      if (srcMatches()) setOverKey(currentKey);
      // Locked-screen resilience: the room's 5s freshness poll is
      // throttled to near-nothing in a locked/hidden tab, so the end
      // of a track must pull the platform state itself — the server
      // advances Auto DJ on its own timer, and this fetch is how the
      // room learns the next track and starts it without an unlock.
      void queryClient.refetchQueries({ queryKey: ["platform"] });
    };
    audio?.addEventListener("ended", onEndedOrError);
    audio?.addEventListener("error", onEndedOrError);
    check();
    const t = setInterval(check, 1000);
    return () => {
      audio?.removeEventListener("ended", onEndedOrError);
      audio?.removeEventListener("error", onEndedOrError);
      clearInterval(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.id, current?.id, current?.audioUrl, session?.currentStartedAt]);

  // Advance when the track is over (or the station is idle) and Auto DJ
  // is on. One nudge per track, retried if the station still hasn't moved
  // after a few seconds, so a single dropped request can't silence it.
  useEffect(() => {
    if (!session?.autoDj) return;
    if (current && !trackOver) return;
    const idle = !current;
    const key = current
      ? `track-${currentKey}`
      : `idle-${session.queue.length}-${session.queue.filter((q) => !q.played).length}`;
    const retryMs = idle ? 30000 : 8000;
    const now = Date.now();
    if (nudgeRef.current.key === key && now - nudgeRef.current.at < retryMs) return;
    nudgeRef.current = { key, at: now };
    setTimeout(() => setRetryTick((v) => v + 1), retryMs);
    void api
      .advanceAutoDj({ sessionId: session.id, fromQueueItemId: current?.id ?? null })
      .then(() => {
        void queryClient.invalidateQueries({ queryKey: ["platform"] });
      })
      .catch(() => {
        nudgeRef.current = { key: "", at: 0 };
      });
  }, [session?.autoDj, session?.id, session?.queue, current, trackOver, currentKey, retryTick, queryClient]);

  return { trackOver, markOver };
}

// A user message body (live chat, DM, comment) with auto-translate:
// shows the translation into the reader's language when one exists,
// the original otherwise, with a one-tap toggle back to the original.
// Author names, titles and bios never go through this — body only.
const SOURCE_LANG_NAMES: Record<string, string> = {
  en: "English",
  es: "Spanish",
  pt: "Portuguese",
  fr: "French",
  de: "German",
};

function TranslatedBody({
  kind,
  id,
  body,
  className,
  tagClassName,
}: {
  kind: MessageKind;
  id: number;
  body: string;
  className?: string;
  tagClassName?: string;
}) {
  const translation = useMessageTranslation(kind, id);
  const [showOriginal, setShowOriginal] = useState(false);
  const translatedBody = translation?.translatedBody ?? null;
  const hasTranslation = translatedBody != null && translatedBody !== body;
  const langName = translation?.sourceLang ? SOURCE_LANG_NAMES[translation.sourceLang] : undefined;
  return (
    <>
      <span className={className}>{hasTranslation && !showOriginal ? translatedBody : body}</span>
      {hasTranslation && (
        <span className={`mt-0.5 block text-[11px] leading-snug ${tagClassName ?? "text-[var(--dim)]"}`}>
          {langName && <>{tr("Translated from {a}", { a: tr(langName) })} · </>}
          <button
            type="button"
            onClick={() => setShowOriginal((v) => !v)}
            className="underline underline-offset-2"
          >
            {showOriginal ? tr("Show translation") : tr("Show original")}
          </button>
        </span>
      )}
    </>
  );
}

function LiveChatPanel({
  session,
  listenerName,
  onListenerNameChange,
  canModerate,
  signedIn,
  onGoSignup,
  sectionId = "room-chat",
  hostVerified = false,
}: {
  session: LiveSession;
  listenerName: string;
  onListenerNameChange: (n: string) => void;
  canModerate?: boolean;
  // Guests tune in and read the chat; posting is for signed-up
  // members, who get the composer (White, 2026-12-18).
  signedIn?: boolean;
  onGoSignup?: () => void;
  sectionId?: string;
  // The room's host holds an active premium (either door) — their
  // name in their own chat carries the verified badge.
  hostVerified?: boolean;
}) {
  const queryClient = useQueryClient();
  const [name, setName] = useState(listenerName);
  // Signing out clears the listener name — never leave the signed-in
  // person's name prefilled for the next guest (2026-12-15 check).
  useEffect(() => { if (!listenerName) setName(""); }, [listenerName]);
  const [body, setBody] = useState("");
  const [error, setError] = useState("");
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [session.chat.length]);

  const post = useMutation({
    mutationFn: async () => api.postLiveChatMessage({ sessionId: session.id, authorName: name.trim(), body: body.trim() }),
    onSuccess: () => {
      setBody("");
      void queryClient.invalidateQueries({ queryKey: ["platform"] });
    },
    onError: (e) => setError(e instanceof Error ? tr(e.message) : tr("That message didn't post.")),
  });

  const deleteMessage = useMutation({
    mutationFn: (id: number) => api.deleteLiveChatMessage({ id }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["platform"] }),
    onError: (e) => setError(e instanceof Error ? tr(e.message) : tr("That message didn't delete.")),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) { setError(tr("Put your name on it first — that's how the room knows you.")); return; }
    if (!body.trim()) { setError(tr("Write something first.")); return; }
    setError("");
    onListenerNameChange(name.trim());
    post.mutate();
  };

  return (
    <LiveSection
      id={sectionId}
      className="p-3"
      icon={<MessageCircle size={15} className="shrink-0 text-[var(--accent)]" />}
      title={<>{tr("Live chat —")} {session.stationName || session.hostName}</>}
      badge={<span className="max-w-full break-words  text-right text-[11px] font-bold leading-snug text-[var(--dim)]">{countLabel(session.chat.length, "{a} message shown", "{a} messages shown")}</span>}
    >
      {session.pimp?.welcomeLine && (
        <p className="mb-2 border-b border-[var(--border)] pb-2 text-sm font-semibold text-[var(--text)]" role="note">
          <span className="mr-1 text-[11px] font-bold uppercase tracking-wider text-[var(--accent)]">{tr("Welcome")}</span>
          {session.pimp.welcomeLine}
        </p>
      )}
      <div ref={scrollRef} className={`max-h-64 space-y-2 overflow-y-auto pb-2 pr-1 ${session.pimp?.backgroundUrl ? "rounded-[var(--radius)] bg-[rgba(10,6,18,0.5)] px-2 pt-2" : ""}`} aria-live="polite" aria-label={tr("Live chat messages")}>
        {session.chat.length === 0 && <p className="py-4 text-center text-sm text-[var(--dim)]">{tr("No messages yet — say the first word in the room.")}</p>}
        {session.chat.map((m) => {
          // The host's own lines wear their Pimp My Room chat colors
          // (their picks, served only while Host Premium is active).
          const isHostLine = m.authorName === session.hostName;
          const pimp = isHostLine ? session.pimp : null;
          return (
          <p key={m.id} className="text-sm leading-snug">
            <span className="font-bold text-[var(--text)]" style={pimp?.chatNameColor ? { color: pimp.chatNameColor } : undefined}>{m.authorName}{isHostLine && <VerifiedMark artist={{ isVerified: hostVerified }} size={13} />}</span>{" "}
            <span className="text-[11px] text-[var(--dim)]">{new Date(m.createdAt).toLocaleTimeString(currentLocale(), { hour: "numeric", minute: "2-digit" })}</span>
            {canModerate && (
              <button type="button" aria-label={tr("Delete chat message by {a}", { a: m.authorName })} onClick={() => deleteMessage.mutate(m.id)} disabled={deleteMessage.isPending} className="ml-1 inline-flex min-h-11 items-center gap-1 px-2 py-2 align-middle text-xs font-bold text-[#ff5a6e] underline underline-offset-4 disabled:opacity-50">
                <Trash2 size={13} /> {deleteMessage.isPending ? tr("Deleting…") : tr("Delete message")}
              </button>
            )}
            <br />
            <span style={pimp?.chatTextColor ? { color: pimp.chatTextColor } : undefined}>
              <TranslatedBody kind="live_chat" id={m.id} body={m.body} className={pimp?.chatTextColor ? "whitespace-pre-wrap break-words" : "whitespace-pre-wrap break-words text-[#d8d8dc]"} />
            </span>
          </p>
          );
        })}
      </div>
      {!signedIn ? (
        <button type="button" onClick={onGoSignup} className="mt-3 min-h-11 w-full px-3 py-2 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2">
          {tr("Join free to talk in the chat")}
        </button>
      ) : (
      <form onSubmit={submit} className="mt-3 space-y-2">
        <input
          aria-label={tr("Your chat name")}
          {...FIELDS.postLiveChatMessage.authorName}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={tr("Your name in the room")}
          className="w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]"
        />
        <div className="flex gap-2">
          <input
            aria-label={tr("Chat message")}
            {...FIELDS.postLiveChatMessage.body}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder={tr("Talk to the station…")}
            className="min-w-0 flex-1 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]"
          />
          <button type="submit" disabled={post.isPending} className="inline-flex shrink-0 items-center gap-1 px-3 py-2 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2 disabled:opacity-50">
            <Send size={15} />  {tr("Send")}</button>
        </div>
        {error && <p role="alert" className="text-sm text-[var(--accent)]">{error}</p>}
      </form>
      )}
    </LiveSection>
  );
}

// Direct messages: private one-on-one talk between artist profiles.
// The conversation list and each thread poll on their own while this
// view is open — message content never rides the platform payload.
function fmtDmTime(iso: string): string {
  const d = new Date(iso);
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  if (sameDay) return d.toLocaleTimeString(currentLocale(), { hour: "numeric", minute: "2-digit" });
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (d.toDateString() === yesterday.toDateString()) return tr("Yesterday");
  return d.toLocaleDateString(currentLocale(), { month: "short", day: "numeric" });
}

function MessagesView({
  viewer,
  artists,
  threadArtistId,
  onSelectThread,
  onOpenProfile,
  onGoMyProfile,
  onNeedLogin,
}: {
  viewer: Viewer | null;
  artists: Artist[];
  threadArtistId: number | null;
  onSelectThread: (artistId: number | null) => void;
  onOpenProfile: (artistId: number) => void;
  onGoMyProfile: () => void;
  onNeedLogin: () => void;
}) {
  const queryClient = useQueryClient();
  // Drafts are kept per thread — switching conversations never carries
  // half a message into the wrong one, and coming back finds it waiting.
  const [drafts, setDrafts] = useState<Record<number, string>>({});
  const [showNewMessage, setShowNewMessage] = useState(false);
  const [error, setError] = useState("");
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const myArtistId = viewer?.artistId ?? null;
  const body = threadArtistId != null ? (drafts[threadArtistId] ?? "") : "";
  const setBody = (value: string) => {
    if (threadArtistId == null) return;
    setDrafts((prev) => ({ ...prev, [threadArtistId]: value }));
  };

  const inbox = useQuery({
    queryKey: ["directMessages", myArtistId],
    queryFn: () => api.getDirectMessages({}),
    enabled: myArtistId != null,
    refetchInterval: 10000,
  });
  const thread = useQuery({
    queryKey: ["directMessageThread", myArtistId, threadArtistId],
    queryFn: () => api.getDirectMessageThread({ artistId: threadArtistId as number }),
    enabled: myArtistId != null && threadArtistId != null,
    refetchInterval: 10000,
  });

  // Opening (or polling) a thread marks it read on the server — refresh
  // the inbox so unread badges clear without waiting for the next poll.
  const threadUpdatedAt = thread.dataUpdatedAt;
  useEffect(() => {
    if (threadUpdatedAt > 0) void queryClient.invalidateQueries({ queryKey: ["directMessages"] });
  }, [threadUpdatedAt, queryClient]);

  const messageCount = thread.data?.messages.length ?? 0;
  useEffect(() => {
    // Land on the newest message when a thread opens or grows — unless
    // the artist scrolled up to read history, then leave them be.
    const scroller = document.querySelector<HTMLElement>("[data-generated-space-root]");
    const nearBottom = !scroller || scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 320;
    if (nearBottom) bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [threadArtistId, messageCount]);

  const send = useMutation({
    mutationFn: () => api.sendDirectMessage({ recipientArtistId: threadArtistId as number, body: body.trim() }),
    onSuccess: () => {
      setBody("");
      setError("");
      void queryClient.invalidateQueries({ queryKey: ["directMessageThread"] });
      void queryClient.invalidateQueries({ queryKey: ["directMessages"] });
    },
    onError: (e) => setError(e instanceof Error ? tr(e.message) : tr("That message didn't send.")),
  });

  if (!viewer) {
    return (
      <section aria-label={tr("Messages")} className="pt-4">
        <h2 className="font-display text-xl">{tr("MESSAGES")}</h2>
        <p className="mt-2 max-w-2xl text-sm text-[#cfcfd4]">{tr("Messages are artist to artist — log in first. Listening stays free for everybody.")}</p>
        <button type="button" onClick={onNeedLogin} className="mt-4 inline-flex items-center gap-2 px-4 py-2.5 font-bold text-[var(--accent)] underline underline-offset-4 decoration-2">
          <LogIn size={17} />  {tr("Log in")}</button>
      </section>
    );
  }
  if (myArtistId == null) {
    return (
      <section aria-label={tr("Messages")} className="pt-4">
        <h2 className="font-display text-xl">{tr("MESSAGES")}</h2>
        <p className="mt-2 max-w-2xl text-sm text-[#cfcfd4]">{tr("You need an artist profile to message other artists — create yours first, then every artist's page has a Message button.")}</p>
        <button type="button" onClick={onGoMyProfile} className="mt-4 inline-flex items-center gap-2 px-4 py-2.5 font-bold text-[var(--accent)] underline underline-offset-4 decoration-2">
          <User size={17} />  {tr("Go to your profile")}</button>
      </section>
    );
  }

  if (threadArtistId == null) {
    const conversations = inbox.data?.conversations ?? [];
    return (
      <section aria-label={tr("Messages")} className="pt-4">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="font-display text-xl">{tr("MESSAGES")}</h2>
          <button type="button" aria-expanded={showNewMessage} onClick={() => setShowNewMessage((v) => !v)} className="inline-flex min-h-11 items-center gap-1.5 px-1 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2">
            <MessageCircle size={16} /> {tr("New Message")}
          </button>
        </div>
        <p className="mt-0.5 text-[13px] text-[var(--dim)]">{tr("Private talk between artists — only you and the artist you're talking to can read it.")}</p>
        {showNewMessage && (
          <div className="mt-3">
            <p className="text-sm font-bold">{tr("Message an artist")}</p>
            {artists.filter((a) => a.id !== myArtistId).length === 0 ? (
              <p className="mt-1 text-sm text-[var(--dim)]">{tr("No other artists yet — when another artist joins, you can message them here.")}</p>
            ) : (
              <ul className="mt-1 divide-y divide-[var(--border)]/60">
                {[...artists].filter((a) => a.id !== myArtistId).sort((a, b) => a.name.localeCompare(b.name)).map((a) => (
                  <li key={a.id}>
                    <button type="button" onClick={() => { setShowNewMessage(false); onSelectThread(a.id); }} aria-label={tr("Message {a}", { a: a.name })} className="flex min-h-11 w-full items-center gap-3 px-1 py-2 text-left">
                      <img src={a.avatarUrl ?? defaultAvatar} alt="" className="h-9 w-9 shrink-0 rounded-full object-cover" />
                      <span className="min-w-0 flex-1 break-words text-sm font-bold">{a.name}</span>
                      <span className="shrink-0 text-xs font-bold text-[var(--accent)]">{tr("Message")}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        {inbox.isPending && <p className="py-8 text-sm text-[var(--dim)]">{tr("Loading your messages…")}</p>}
        {inbox.error && (
          <div className="py-8">
            <p className="text-sm text-[var(--dim)]">{tr("Your messages couldn't load.")}</p>
            <button type="button" className="mt-3 px-4 py-2 font-semibold text-[var(--accent)] underline underline-offset-4 decoration-2" onClick={() => void inbox.refetch()}>
              {tr("Try again")}</button>
          </div>
        )}
        {inbox.data && conversations.length === 0 && (
          <div className="mt-4 px-4 py-6 text-center">
            <MessageCircle size={26} className="mx-auto text-[var(--dim)]" />
            <p className="mt-2 text-[13px] font-semibold">{tr("No conversations yet.")}</p>
            <p className="mx-auto mt-1 max-w-xs text-[13px] text-[var(--dim)]">{tr("Tap New Message above and pick an artist — your talk with them lands right here.")}</p>
          </div>
        )}
        <ul className="mt-3 divide-y divide-[var(--border)]/60">
          {conversations.map((c: DmConversation) => (
            <li key={c.artistId}>
              <button type="button" onClick={() => onSelectThread(c.artistId)} className="flex w-full items-center gap-3 px-1 py-3 text-left">
                <AvatarImg src={c.avatarUrl} name={c.artistName} className="h-11 w-11" />
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline gap-2">
                    <span className="truncate text-sm font-bold">{c.artistName}</span>
                    <span className="ml-auto shrink-0 text-[11px] text-[var(--dim)]">{fmtDmTime(c.lastMessageAt)}</span>
                  </span>
                  <span className={`mt-0.5 block truncate text-[13px] ${c.unreadCount > 0 ? "font-semibold text-[var(--text)]" : "text-[var(--dim)]"}`}>
                    {c.lastMessageFromMe ? tr("You: ") : ""}{c.lastMessageBody}
                  </span>
                </span>
                {c.unreadCount > 0 && (
                  <span className="flex h-5 min-w-5 shrink-0 items-center justify-center px-1 text-[11px] font-bold text-[#ff5a6e]" aria-label={tr("{a} unread", { a: c.unreadCount })}>
                    {c.unreadCount}
                  </span>
                )}
              </button>
            </li>
          ))}
        </ul>
      </section>
    );
  }

  const counterpart = artists.find((a) => a.id === threadArtistId) ?? null;
  const counterpartName = thread.data?.artistName ?? counterpart?.name ?? "Artist";
  const counterpartAvatar = thread.data?.avatarUrl ?? counterpart?.avatarUrl ?? defaultAvatar;
  const messages = thread.data?.messages ?? [];

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!body.trim()) { setError(tr("Write something first.")); return; }
    setError("");
    send.mutate();
  };

  return (
    <section aria-label={tr("Messages with {a}", { a: counterpartName })} className="pt-4">
      <div className="flex items-center gap-2">
        <button type="button" onClick={() => onSelectThread(null)} className="inline-flex shrink-0 items-center gap-1 px-3 py-1.5 text-xs font-bold text-[var(--dim)]">
          {tr("← Messages")}</button>
        <button type="button" onClick={() => onOpenProfile(threadArtistId)} className="flex min-w-0 items-center gap-2 text-left" aria-label={tr("Open {a}'s profile", { a: counterpartName })}>
          <img src={counterpartAvatar} alt="" className="h-9 w-9 shrink-0 rounded-full object-cover" />
          <span className="truncate font-bold">{counterpartName}</span>
        </button>
      </div>

      {thread.isPending && <p className="py-8 text-sm text-[var(--dim)]">{tr("Loading the conversation…")}</p>}
      {thread.error && (
        <div className="py-8">
          <p className="text-sm text-[var(--dim)]">{tr("This conversation couldn't load.")}</p>
          <button type="button" className="mt-3 px-4 py-2 font-semibold text-[var(--accent)] underline underline-offset-4 decoration-2" onClick={() => void thread.refetch()}>
            {tr("Try again")}</button>
        </div>
      )}
      {thread.data && messages.length === 0 && (
        <p className="py-8 text-center text-sm text-[var(--dim)]">{tr("No messages yet — say the first word to {a}.", { a: counterpartName })}</p>
      )}
      <div className="mt-4 space-y-2" aria-live="polite" aria-label={tr("Conversation with {a}", { a: counterpartName })}>
        {messages.map((m: DmMessage) => {
          const mine = m.senderArtistId === myArtistId;
          return (
            <div key={m.id} className={`flex ${mine ? "justify-end" : "justify-start"}`}>
              <div className={`max-w-[80%] px-3 py-2 ${mine ? "rounded-br-md font-semibold text-[var(--accent)]" : "rounded-bl-md text-[var(--text)]"}`}>
                <TranslatedBody kind="dm" id={m.id} body={m.body} className="block whitespace-pre-wrap break-words text-sm leading-snug" tagClassName={mine ? "text-[var(--accent)]/70" : "text-[var(--dim)]"} />
                <p className={`mt-0.5 text-right text-[11px] ${mine ? "text-[var(--accent)]/70" : "text-[var(--dim)]"}`}>
                  {fmtDmTime(m.createdAt)}
                </p>
              </div>
            </div>
          );
        })}
      </div>
      <div ref={bottomRef} />

      <form onSubmit={submit} className="mt-4">
        <div className="flex gap-2 p-2 ">
          <input
            aria-label={tr("Message {a}", { a: counterpartName })}
            {...FIELDS.sendDirectMessage.body}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder={tr("Message {a}…", { a: counterpartName })}
            className="min-w-0 flex-1 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]"
          />
          <button type="submit" disabled={send.isPending || !body.trim()} className="inline-flex shrink-0 items-center gap-1 px-3 py-2 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2 disabled:opacity-50">
            <Send size={15} />  {tr("Send")}</button>
        </div>
        {error && <p role="alert" className="mt-2 text-sm text-[var(--accent)]">{error}</p>}
      </form>
    </section>
  );
}

function LiveRoom({
  session,
  artists,
  songRequests,
  tracks,
  listenerName,
  voterKey,
  onListenerNameChange,
  onLeave,
  submissionLimit,
  viewerArtistId,
  viewerTrackCount,
  onUpload,
  onNeedLogin,
  onGoSignup,
  onBoost,
}: {
  session: LiveSession;
  artists: Artist[];
  songRequests: SongRequest[];
  tracks: Track[];
  listenerName: string;
  voterKey: string;
  onListenerNameChange: (n: string) => void;
  onLeave: () => void;
  submissionLimit?: SubmissionStatus | null;
  viewerArtistId: number | null;
  viewerTrackCount: number;
  onUpload: () => void;
  onNeedLogin?: () => void;
  onGoSignup?: () => void;
  onBoost: (track: Track, hostArtistId: number, stationId?: number | null) => void;
}) {
  const queryClient = useQueryClient();
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const countedRef = useRef(false);
  const [localPlaying, setLocalPlaying] = useState(true);
  const [audible, setAudible] = useState(false);
  const [showSubmit, setShowSubmit] = useState(false);
  const [showRequest, setShowRequest] = useState(false);
  const [heartbeatedCount, setHeartbeatedCount] = useState<number | null>(null);
  const current = session.queue.find((q) => q.isCurrent) ?? null;
  // Auto DJ: this room detects the track ending and nudges the station on.
  const { trackOver, markOver } = useAutoDjAdvance(session, audioRef);
  // This room's board: requests made in this show, plus any the host
  // hasn't picked a show for. With two stations live, the other
  // station's requests stay on the other station's board.
  const roomRequests = songRequests.filter(
    (r) => r.hostArtistId === session.hostArtistId && (r.sessionId == null || r.sessionId === session.id),
  );
  const hostArtist = artists.find((a) => a.id === session.hostArtistId) ?? null;
  const currentTrack = current ? (tracks.find((t) => t.id === current.trackId) ?? null) : null;
  const listeningNow = heartbeatedCount ?? session.listeningNow;

  // Count this tune-in once.
  useEffect(() => {
    if (countedRef.current) return;
    countedRef.current = true;
    void api.tuneInLive({ sessionId: session.id }).catch(() => {});
  }, [session.id]);

  // Presence: heartbeat while we're in the room so "listening now" is a real
  // count of people here at this moment — and check out when we leave.
  // The beat runs every 10s against the server's ~30s presence
  // window (White, 2026-12-21): three beats land inside the window,
  // so a present listener never flickers out, while a listener who
  // vanishes without checking out clears within about 30 seconds.
  useEffect(() => {
    const key = getListenerKey();
    let alive = true;
    const beat = () => {
      void api.heartbeatLiveListener({ sessionId: session.id, listenerKey: key })
        .then((r) => { if (alive) setHeartbeatedCount(r.listeningNow); })
        .catch(() => {});
    };
    beat();
    const t = setInterval(beat, 10000);
    return () => {
      alive = false;
      clearInterval(t);
      void api.leaveLiveListener({ sessionId: session.id, listenerKey: key }).catch(() => {});
    };
  }, [session.id]);

  // Keep the room fresh while tuned in — new tracks, chat and queue changes land on their own.
  useEffect(() => {
    const t = setInterval(() => { void queryClient.invalidateQueries({ queryKey: ["platform"] }); }, 5000);
    return () => clearInterval(t);
  }, [queryClient]);

  // Stop our audio when leaving the room.
  useEffect(() => {
    const audio = audioRef.current;
    return () => { audio?.pause(); };
  }, []);

  // Sync playback to the station: whatever is playing now, from where it is now.
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    if (!current?.audioUrl || !session.currentStartedAt) {
      audio.pause();
      return;
    }
    const startedAtMs = new Date(session.currentStartedAt).getTime();
    const sync = () => {
      const elapsed = (Date.now() - startedAtMs) / 1000;
      if (Number.isFinite(audio.duration) && audio.duration > 0 && elapsed >= audio.duration) {
        audio.pause();
        markOver();
        return;
      }
      if (elapsed > 0 && Math.abs(audio.currentTime - elapsed) > 2.5) audio.currentTime = elapsed;
      if (localPlaying && !wasBusPaused(audio)) void audio.play().catch(() => {});
    };
    if (audio.getAttribute("src") !== current.audioUrl) {
      audio.src = current.audioUrl;
      audio.addEventListener("loadedmetadata", sync, { once: true });
      audio.load();
    } else {
      sync();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current?.id, current?.audioUrl, session.currentStartedAt]);

  // Track whether sound is actually coming out, so the button never shows
  // "pause" over silence (e.g. the browser blocked autoplay on tune-in).
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    registerAudio(audio);
    const onPlay = () => { claimAudio(audio); setAudible(true); };
    const onSilent = () => setAudible(false);
    audio.addEventListener("play", onPlay);
    audio.addEventListener("pause", onSilent);
    audio.addEventListener("ended", onSilent);
    return () => {
      unregisterAudio(audio);
      audio.removeEventListener("play", onPlay);
      audio.removeEventListener("pause", onSilent);
      audio.removeEventListener("ended", onSilent);
    };
  }, []);

  // Pimp My Room station setup (the host's confirmed draft, served
  // only while their Host Premium is active): backdrop and banner
  // dress the room below; the alert graphic runs here. NO other audio
  // ever plays in a live room — the broadcast is the only music
  // (White's order, 2026-12-21: the old intro-sting playback layered
  // a second song over the broadcast and is removed outright).
  const pimp = session.pimp;
  // Tip/boost alert graphic: pops for a few seconds when money moves
  // for this room's host — boost money in the queue (its total grows
  // past everything seen since tune-in) or a recorded TIP to the host
  // (White, 2026-12-21: tips finish in the tip dialog, outside the
  // room, so the payload's recentTips for THIS host is the signal;
  // keyed by tip id, so a tip pops exactly once and never for another
  // artist's room). First reads are only baselines.
  const [alertVisible, setAlertVisible] = useState(false);
  const boostSeenRef = useRef(-1);
  const tipSeenRef = useRef<Set<number> | null>(null);
  const alertTimerRef = useRef<number | null>(null);
  const popAlert = () => {
    if (!pimp?.alertGraphicUrl) return;
    setAlertVisible(true);
    if (alertTimerRef.current) window.clearTimeout(alertTimerRef.current);
    alertTimerRef.current = window.setTimeout(() => setAlertVisible(false), 4000);
  };
  useEffect(() => {
    const total = session.queue.reduce((sum, q) => sum + q.boostTotalCents, 0);
    if (boostSeenRef.current < 0) {
      boostSeenRef.current = total;
      return;
    }
    if (total > boostSeenRef.current) popAlert();
    boostSeenRef.current = Math.max(boostSeenRef.current, total);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.queue, pimp?.alertGraphicUrl]);
  useEffect(() => {
    const tips = session.recentTips ?? [];
    if (tipSeenRef.current == null) {
      tipSeenRef.current = new Set(tips.map((t) => t.id));
      return;
    }
    const fresh = tips.filter((t) => !tipSeenRef.current!.has(t.id));
    for (const t of tips) tipSeenRef.current.add(t.id);
    if (fresh.length > 0) popAlert();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.recentTips, pimp?.alertGraphicUrl]);
  useEffect(() => () => { if (alertTimerRef.current) window.clearTimeout(alertTimerRef.current); }, []);

  const toggleLocal = () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (audible) {
      audio.pause();
      setLocalPlaying(false);
    } else {
      setLocalPlaying(true);
      // Resuming a live station drops you back in at the live position, not where you paused.
      if (current && session.currentStartedAt && Number.isFinite(audio.duration) && audio.duration > 0) {
        const elapsed = (Date.now() - new Date(session.currentStartedAt).getTime()) / 1000;
        if (elapsed >= 0 && elapsed < audio.duration) audio.currentTime = elapsed;
      }
      void audio.play().catch(() => {});
    }
  };

  // Lock-screen controls for the room: play/pause ride toggleLocal, so
  // resuming from the lock screen rejoins at the live position exactly
  // like the room's own button. No next/previous — the station owns
  // the queue.
  useMediaSession(
    audioRef,
    currentTrack
      ? { title: currentTrack.title, artist: currentTrack.artistName, coverUrl: currentTrack.coverUrl }
      : current
        ? { title: current.trackTitle ?? "Untitled track", artist: current.trackArtistName ?? "", coverUrl: current.coverUrl }
        : null,
    {
      onPlay: () => toggleLocal(),
      onPause: () => toggleLocal(),
    },
  );

  return (
    <div
      className="mt-4 p-4"
      style={{
        ...(pimp?.backgroundUrl ? { backgroundImage: `linear-gradient(rgba(10,6,18,0.45), rgba(10,6,18,0.72)), url(${JSON.stringify(pimp.backgroundUrl)})`, backgroundSize: "cover", backgroundPosition: "center" } : {}),
        // Stage frame (White, 2026-12-22): the frame wraps the WHOLE
        // station — this outer column, header to foot — as a CSS
        // border-image, so it scales to any room height without
        // stretching the corners or covering content: the art paints
        // in the border area, outside the content box, and the center
        // stays transparent (no fill) so the room shows through.
        // Slices match the frame art family the house ships (opening
        // ≈ x 7%→93%, y 15%→82%: top rail ≈15% of image height,
        // bottom ≈18% — it carries the lettering — sides ≈7% of
        // width). It used to wrap only the Now Playing panel; White
        // ordered the whole station framed.
        ...(pimp?.stageFrameUrl ? { borderStyle: "solid", borderWidth: "40px 24px 48px 24px", borderImageSource: `url(${JSON.stringify(pimp.stageFrameUrl)})`, borderImageSlice: "15% 7% 18% 7%", borderImageRepeat: "stretch" } : {}),
      }}
    >
      <audio ref={audioRef} preload="auto" className="absolute h-px w-px opacity-0 pointer-events-none" />
      {alertVisible && pimp?.alertGraphicUrl && (
        <div className="pointer-events-none fixed inset-x-0 top-24 z-40 flex justify-center" role="status" aria-label={tr("A tip or boost just landed in this room")}>
          <img src={pimp.alertGraphicUrl} alt="" className="max-h-40 w-auto max-w-[80vw] object-contain" />
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-display text-lg text-white" style={pimpNameStyleProps(hostArtist?.pimpProfile?.nameStyle)}>{session.stationName || session.hostName}{hostArtist && <VerifiedMark artist={hostArtist} size={18} />}</h3>
        <span className="inline-flex items-center gap-1.5  text-[11px] font-bold text-[#ff5a6e]">
          <Headphones size={11} /> {`${listeningNow} ${tr("listening now")}`}</span>
        <button type="button" onClick={onLeave} className="ml-auto px-3 py-1.5 text-xs font-bold text-white">{tr("Leave")}</button>
      </div>
      {session.title && <p className="mt-1 text-sm font-semibold text-white">“{session.title}”</p>}
      {pimp?.bannerUrl && (
        <img src={pimp.bannerUrl} alt="" className="mt-3 max-h-28 w-full rounded object-cover" />
      )}

      <div className="mt-3">
      <LiveSection
        id="room-now-playing"
        className="p-3"
        titleClassName="text-[11px] font-bold uppercase tracking-wider text-[#ff4d5e]"
        title={tr("Now playing")}
        icon={
          current && audible ? (
            <span className="flex h-3 shrink-0 items-end gap-[2px]" aria-hidden="true">
              <span className="eq-bar w-[3px] " style={{ height: "100%" }} />
              <span className="eq-bar w-[3px] " style={{ height: "70%", animationDelay: "0.15s" }} />
              <span className="eq-bar w-[3px] " style={{ height: "85%", animationDelay: "0.3s" }} />
            </span>
          ) : undefined
        }
        headerExtra={
          current ? (
            <button
              type="button"
              aria-label={audible ? tr("Mute the live station") : tr("Listen to the live station")}
              onClick={toggleLocal}
              className="inline-flex min-h-11 shrink-0 items-center gap-1 px-1 text-sm font-bold text-[#ff5a6e] underline underline-offset-4 decoration-2"
            >
              {audible ? <Pause size={18} /> : <Play size={18} className="ml-0.5" />} {audible ? tr("Pause") : tr("Listen")}
            </button>
          ) : undefined
        }
      >
        <div className="flex items-center gap-3">
          <img src={current?.coverUrl ?? defaultCover} alt="" className="h-14 w-14 shrink-0 rounded object-cover" />
          <div className="min-w-0 flex-1">
            <p className="break-words font-bold text-white">{current ? (current.trackTitle ?? tr("Untitled track")) : tr("Waiting for the host to drop the first track…")}</p>
            <p className="break-words text-xs text-[var(--dim)]">
              {current
                ? trackOver
                  ? session.autoDj
                    ? tr("That track finished — Auto DJ is dropping the next one now.")
                    : tr("That track finished — the next one starts when the host hits play.")
                  : <>{current.trackArtistName ?? ""}{current.isSubmission && current.submittedBy && <> {tr("· submitted by")} {current.submittedBy}</>}</>
                : session.autoDj
                  ? tr("Auto DJ is running this station — it's lining up the next track on its own.")
                  : tr("You're in the room. When the host plays a track, you hear it live, together with everybody tuned in.")}
            </p>
          </div>
        </div>
        {viewerArtistId !== session.hostArtistId && (
        <div className="mt-3 flex flex-wrap gap-2">
          <PayDoor payUrl={hostArtist?.payUrl} label={<><BadgeDollarSign size={17} /> {tr("Tip the host")}</>} className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 whitespace-nowrap px-4 py-2.5 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2 sm:flex-none" />
          <button
            type="button"
            aria-label={currentTrack ? tr("Boost {a} onto a host station", { a: currentTrack.title }) : tr("Boost this song")}
            onClick={() => { if (currentTrack) onBoost(currentTrack, session.hostArtistId, session.stationId); }}
            disabled={!currentTrack}
            className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 whitespace-nowrap px-4 py-2.5 text-sm font-bold text-[var(--accent)] disabled:opacity-50 sm:flex-none"
          >
            <Zap size={17} /> {tr("Boost this song")}
          </button>
        </div>
        )}
        {currentTrack && <FireColdBar track={currentTrack} voterKey={voterKey} viewerArtistId={viewerArtistId} />}
      </LiveSection>
      </div>

      {/* Chat sits directly under Now Playing; queue, submissions and
          requests follow below it. */}
      <div className="mt-3">
        <LiveChatPanel session={session} listenerName={listenerName} onListenerNameChange={onListenerNameChange} canModerate={viewerArtistId === session.hostArtistId || artists.some((a) => a.id === viewerArtistId && a.isFounder)} signedIn={viewerArtistId != null} onGoSignup={onGoSignup} hostVerified={hostArtist?.isVerified ?? false} />
      </div>
      {viewerArtistId !== session.hostArtistId && (
      <div className="mt-3">
        <LiveSection
          id="room-queue"
          className="p-3"
          icon={<ListMusic size={15} className="shrink-0 text-[var(--accent)]" />}
          title={tr("The live queue")}
          badge={
            <span className="max-w-full break-words  text-right text-[11px] font-bold leading-snug text-[var(--dim)]">
              {liveQueueCounts(session.queue).upNext}  {tr("TO PLAY")}
              {liveQueueCounts(session.queue).waitingSubmissions > 0 && <> · {liveQueueCounts(session.queue).waitingSubmissions}  {tr("WAITING")}</>}
            </span>
          }
        >
          {session.autoDj && (() => { const roomHost = artists.find((a) => a.id === session.hostArtistId); const roomFillOn = !roomHost || roomHost.isFounder || roomHost.autoDjFillQueue; return (<p className="text-xs text-[var(--dim)]">{tr("Auto DJ is running this queue:")} <span className="font-semibold text-[#d8d8dc]">{tr("boosted tracks play first")}</span> {roomFillOn ? tr("— then submissions, then the rest in order. When the queue runs out it pulls in more music and starts over. It runs on the server, so the station keeps playing even with no browser open.") : tr("— then submissions, then the rest in order. When the queue runs out, it stops there — this host runs their own queue. It runs on the server, so the station plays on its own with no browser open.")}</p>); })()}
          {session.queue.length === 0 && <p className="mt-2 text-sm text-[var(--dim)]">{tr("Nothing queued yet — submit a track and get it in line.")}</p>}
          <ul className="mt-2 space-y-1.5">
            {session.queue.filter((q) => !q.isCurrent && !q.played).map((q) => (
              <li key={q.id} className={`flex flex-wrap items-center gap-2 px-2 py-1.5 text-sm ${q.isCurrent ? "bg-[#e8112d26] font-bold text-white" : q.played ? "text-[var(--dim)]" : "text-[#d8d8dc]"}`}>
                <img src={q.coverUrl ?? defaultCover} alt="" className="h-8 w-8 shrink-0 rounded object-cover" />
                <span className="min-w-0 flex-1 basis-40 break-words">{q.trackTitle ?? tr("Untitled track")} <span className="text-xs font-normal text-[var(--dim)]">· {q.trackArtistName ?? ""}</span></span>
                <QueueStateBadges q={q} />
              </li>
            ))}
          </ul>
          <div className="mt-3 flex flex-wrap gap-2">
            {submissionLimit?.limitReached ? (
              <p className="text-sm text-[var(--accent)]">{submissionLimit.limitReason}</p>
            ) : (
              <button
                type="button"
                aria-expanded={showSubmit}
                onClick={() => setShowSubmit((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2"
              >
                <ListPlus size={15} />  {tr("Submit a track to this station")}</button>
            )}
            <button
              type="button"
              aria-expanded={showRequest}
              onClick={() => setShowRequest((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-sm font-bold text-[var(--accent)]"
            >
              <Disc3 size={15} />  {tr("Request a song")}</button>
          </div>
          {showSubmit && !submissionLimit?.limitReached && <SubmitToLiveForm hostArtistId={session.hostArtistId} stationId={session.stationId} stationLabel={session.stationName || session.hostName} liveNow tracks={tracks} listenerName={listenerName} onListenerNameChange={onListenerNameChange} onDone={() => setShowSubmit(false)} limit={submissionLimit} viewerArtistId={viewerArtistId} viewerTrackCount={viewerTrackCount} onUpload={onUpload} onNeedLogin={onNeedLogin} onGoSignup={onGoSignup} submissionPriceCents={hostArtist?.submissionPriceCents ?? 0} hostPayUrl={hostArtist?.payUrl ?? null} />}
          {showRequest && <RequestSongForm hostArtistId={session.hostArtistId} stationId={session.stationId} stationLabel={session.stationName || session.hostName} tracks={tracks} listenerName={listenerName} onListenerNameChange={onListenerNameChange} onDone={() => setShowRequest(false)} />}
          <LiveSection
            id="room-requests"
            className="mt-4 border-t pt-3"
            icon={<Disc3 size={15} className="shrink-0 text-[var(--accent)]" />}
            title={tr("Song requests for this station")}
          >
            <SongRequestBoard requests={roomRequests} emptyText={tr("No requests yet — be the first to ask the host for a song.")} />
          </LiveSection>
        </LiveSection>
      </div>
      )}
      {/* Sticky live-player bar: the Now Playing Listen/Pause control
          scrolls away with the section, so while tuned in this slim bar
          stays pinned to the bottom of the screen — stacked directly
          above the regular PlayerBar when that is also showing
          (--player-h publishes 0px when it isn't). Rendered only while
          a track is actually playing in the room. */}
      {current && <div aria-hidden="true" className="h-16" />}
      {current && (
        <div
          className="fixed inset-x-0 z-30 border-t-2 border-[var(--accent)]/60 bg-[#101012f7] shadow-[0_-12px_36px_rgba(201,209,217,0.10)] backdrop-blur"
          style={{ bottom: "calc(var(--player-h, 0px) + env(safe-area-inset-bottom))" }}
        >
          <div className="mx-auto flex max-w-5xl items-center gap-3 px-4 py-2 sm:px-6">
            <img src={current.coverUrl ?? defaultCover} alt="" className="h-10 w-10 shrink-0 rounded object-cover" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-bold leading-tight text-white">{current.trackTitle ?? tr("Untitled track")}</p>
              <p className="truncate text-xs text-[var(--dim)]">{session.stationName || session.hostName} · {tr("LIVE")}</p>
            </div>
            <button
              type="button"
              aria-label={audible ? tr("Mute the live station") : tr("Listen to the live station")}
              onClick={toggleLocal}
              className="inline-flex min-h-11 shrink-0 items-center gap-1 px-1 text-sm font-bold text-[#ff5a6e] underline underline-offset-4 decoration-2"
            >
              {audible ? <Pause size={18} /> : <Play size={18} className="ml-0.5" />} {audible ? tr("Pause") : tr("Listen")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function GoLivePanel({
  ownerArtistId,
  onBehalfOfHostId,
  freeBoostsBalance = 0,
  artists,
  stations = [],
  sessions,
  songRequests,
  tracks,
  offlineSubmissions = [],
  surface = "live",
}: {
  ownerArtistId: number | null;
  // Set when the signed-in artist is running ANOTHER host's stations
  // as their named co-host (Host Premium): the console then drives
  // that host's stations, with every money/settings surface hidden —
  // the server enforces the same split per action.
  onBehalfOfHostId?: number | null;
  freeBoostsBalance?: number;
  artists: Artist[];
  stations?: Station[];
  sessions: LiveSession[];
  songRequests: SongRequest[];
  tracks: Track[];
  offlineSubmissions?: OfflineSubmission[];
  // Canonical console is the Live tab; the profile Host tab keeps its
  // own copy with distinct collapse/input ids so the two never fight.
  surface?: "live" | "profile" | "cohost";
}) {
  const queryClient = useQueryClient();
  // Host console is owner-only: it renders solely for the logged-in
  // account that owns the station. Guests and other artists get the
  // listener view — no GO LIVE, stream-link, queue, or end-session
  // controls (the server locks those actions to the owner too). A
  // co-host's console is the one exception: it renders for the
  // co-host, drives the host's stations, and hides everything that
  // is money or settings.
  const isCoHostRun = onBehalfOfHostId != null && onBehalfOfHostId !== ownerArtistId;
  const hosts = artists.filter((a) => a.isHost && a.id === (onBehalfOfHostId ?? ownerArtistId));
  const [hostId, setHostId] = useState<number>(hosts[0]?.id ?? 0);
  const host = hosts.find((h) => h.id === hostId) ?? hosts[0];
  const [mode, setMode] = useState<"onsite" | "external">("onsite");
  const [title, setTitle] = useState("");
  const [twitch, setTwitch] = useState("");
  const [tiktok, setTiktok] = useState("");
  const [youtube, setYoutube] = useState("");
  const [linksSaved, setLinksSaved] = useState(false);
  const [error, setError] = useState("");
  const [linkError, setLinkError] = useState("");
  const [externalEnded, setExternalEnded] = useState(false);
  const [showResults, setShowResults] = useState<ShowResults | null>(null);
  const [queueTrackId, setQueueTrackId] = useState<number>(tracks[0]?.id ?? 0);
  // Tracks can load after this panel mounts — never leave the picker
  // pointing at trackId 0 or a track that no longer exists.
  useEffect(() => {
    if (tracks.length > 0 && !tracks.some((t) => t.id === queueTrackId)) {
      setQueueTrackId(tracks[0]!.id);
    }
    if (tracks.length === 0 && queueTrackId !== 0) setQueueTrackId(0);
  }, [tracks, queueTrackId]);

  useEffect(() => {
    if (hosts.length > 0 && !hosts.some((h) => h.id === hostId)) setHostId(hosts[0]!.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hosts.length, hostId]);
  // Stations (Host Premium): the console drives ONE station at a
  // time — the switcher picks which. The primary station is the
  // default and behaves exactly as this console always has.
  const myStations = host
    ? stations.filter((s) => s.hostArtistId === host.id).sort((x, y) => Number(y.isPrimary) - Number(x.isPrimary))
    : [];
  const primaryStation = myStations.find((s) => s.isPrimary) ?? myStations[0] ?? null;
  const secondStation = myStations.find((s) => !s.isPrimary) ?? null;
  const [selStationId, setSelStationId] = useState<number | null>(null);
  const selStation = myStations.find((s) => s.id === selStationId) ?? primaryStation;
  const session = host
    ? selStation
      ? sessions.find((s) => s.hostArtistId === host.id && s.stationId === selStation.id) ?? null
      : sessions.find((s) => s.hostArtistId === host.id) ?? null
    : null;
  const nowPlaying = session?.queue.find((q) => q.isCurrent) ?? null;
  // One derived state drives the whole console: on air (here or on
  // their stream) shows controls + End stream, never a Go Live form.
  // External streams live on the artist, so they only count on the
  // primary station — a second station is on air only with a session.
  // "External" means the live flag is up with NO on-platform session
  // anywhere: with two stations, the flag alone can't tell which
  // station it belongs to, and a session on the other station must
  // never read as this station streaming externally.
  const liveState = host
    ? selStation && !selStation.isPrimary
      ? session
        ? "onsite"
        : "off"
      : session
        ? "onsite"
        : host.isLive && !sessions.some((s) => s.hostArtistId === host.id)
          ? "external"
          : "off"
    : "off";
  // The request board shows the selected station's show's requests.
  const boardRequests = host
    ? songRequests.filter((r) => r.hostArtistId === host.id && (!session || r.sessionId == null || r.sessionId === session.id))
    : [];

  // When the selected station changes, load its saved stream links into the form.
  useEffect(() => {
    const h = hosts.find((x) => x.id === hostId);
    if (h) {
      setTwitch(h.twitchUrl);
      setTiktok(h.tiktokUrl);
      setYoutube(h.youtubeUrl);
      setLinksSaved(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hostId]);

  const invalidate = () => void queryClient.invalidateQueries({ queryKey: ["platform"] });
  const onErr = (e: unknown) => setError(e instanceof Error ? tr(e.message) : tr("Something didn't go through — try again."));

  const linksDirty = !!host && (twitch !== host.twitchUrl || tiktok !== host.tiktokUrl || youtube !== host.youtubeUrl);
  const hasAnyLink = [twitch, tiktok, youtube].some((v) => v.trim().length > 0);
  const saveLinks = useMutation({
    mutationFn: async () => api.setStreamLinks({ artistId: host?.id ?? 0, twitchUrl: twitch, tiktokUrl: tiktok, youtubeUrl: youtube }),
    onSuccess: () => { setLinksSaved(true); setLinkError(""); invalidate(); },
    onError: (e) => setLinkError(e instanceof Error ? tr(e.message) : tr("Those stream links didn't save.")),
  });
  const goLiveMut = useMutation({
    mutationFn: async () => {
      // External go-live sends listeners to the saved links, so unsaved
      // edits are saved first — never go live pointing at old links.
      if (mode === "external" && linksDirty) await saveLinks.mutateAsync();
      return api.goLive({ artistId: host?.id ?? 0, title: title.trim(), mode, stationId: mode === "external" ? null : (selStation?.id ?? null) });
    },
    onSuccess: () => { setError(""); setExternalEnded(false); invalidate(); },
    onError: onErr,
  });
  const endLiveMut = useMutation({
    mutationFn: async () => ({ data: await api.endLive({ artistId: host?.id ?? 0, stationId: liveState === "external" ? null : (session?.stationId ?? selStation?.id ?? null) }), wasExternal: liveState === "external" }),
    onSuccess: ({ data, wasExternal }) => {
      setError("");
      invalidate();
      void queryClient.invalidateQueries({ queryKey: ["show-results"] });
      // The results card pops right when the show ends — dismissible,
      // and it never blocks going live again. External streams have no
      // platform stats, and the host is told so plainly instead.
      if (data.results) setShowResults(data.results);
      else if (wasExternal) setExternalEnded(true);
    },
    onError: onErr,
  });
  const addQueueMut = useMutation({
    mutationFn: async () => api.addToLiveQueue({ hostArtistId: host?.id ?? 0, trackId: queueTrackId, stationId: session?.stationId ?? selStation?.id ?? null }),
    onSuccess: () => { setError(""); invalidate(); },
    onError: onErr,
  });
  const removeQueueMut = useMutation({
    mutationFn: async (id: number) => api.removeLiveQueueItem({ id }),
    onSuccess: () => { setError(""); invalidate(); },
    onError: onErr,
  });
  const playItemMut = useMutation({
    mutationFn: async (queueItemId: number) => api.playLiveQueueItem({ hostArtistId: host?.id ?? 0, queueItemId, stationId: session?.stationId ?? selStation?.id ?? null }),
    onSuccess: () => { setError(""); invalidate(); },
    onError: onErr,
  });
  const advanceMut = useMutation({
    mutationFn: async () => api.advanceLiveQueue({ hostArtistId: host?.id ?? 0, stationId: session?.stationId ?? selStation?.id ?? null }),
    onSuccess: () => { setError(""); invalidate(); },
    onError: onErr,
  });
  const autoDjMut = useMutation({
    mutationFn: async (enabled: boolean) => api.setAutoDj({ hostArtistId: host?.id ?? 0, enabled, stationId: session?.stationId ?? selStation?.id ?? null }),
    onSuccess: () => { setError(""); invalidate(); },
    onError: onErr,
  });
  const autoDjFillMut = useMutation({
    mutationFn: async (enabled: boolean) => api.setAutoDjFillQueue({ hostArtistId: host?.id ?? 0, enabled }),
    onSuccess: () => { setError(""); invalidate(); },
    onError: onErr,
  });

  // Host Premium doors: named link, second station, co-host. Host
  // only — a co-host never sees this section, and the server refuses
  // these actions for them too.
  const [slugInput, setSlugInput] = useState("");
  const [slugNotice, setSlugNotice] = useState("");
  const [linkCopied, setLinkCopied] = useState(false);
  const [newStationName, setNewStationName] = useState("");
  const [renameInput, setRenameInput] = useState("");
  const [coHostPickId, setCoHostPickId] = useState<number>(0);
  useEffect(() => { setSlugInput(primaryStation?.ownerSlug ?? ""); }, [primaryStation?.ownerSlug]);
  useEffect(() => { setRenameInput(secondStation?.name ?? ""); }, [secondStation?.name]);
  const setSlugMut = useMutation({
    mutationFn: async () => api.setStationSlug({ artistId: host?.id ?? 0, slug: slugInput.trim().toLowerCase() }),
    onSuccess: () => { setSlugNotice(tr("Your link is live. If you changed the name, the old one stopped working the second you saved.")); setError(""); invalidate(); },
    onError: onErr,
  });
  const createStationMut = useMutation({
    mutationFn: async () => api.createStation({ artistId: host?.id ?? 0, name: newStationName.trim() }),
    onSuccess: (r) => { setError(""); setNewStationName(""); setSelStationId(r.id); invalidate(); },
    onError: onErr,
  });
  const renameStationMut = useMutation({
    mutationFn: async () => api.renameStation({ artistId: host?.id ?? 0, stationId: secondStation?.id ?? 0, name: renameInput.trim() }),
    onSuccess: () => { setError(""); invalidate(); },
    onError: onErr,
  });
  const setCoHostMut = useMutation({
    mutationFn: async (nextCoHostId: number | null) => api.setCoHost({ artistId: host?.id ?? 0, coHostArtistId: nextCoHostId }),
    onSuccess: () => { setError(""); invalidate(); },
    onError: onErr,
  });
  const copyStationLink = async () => {
    const slug = primaryStation?.ownerSlug;
    if (!slug) return;
    try {
      await navigator.clipboard.writeText(`https://themajikroom.com${stationPath(slug)}`);
      setLinkCopied(true);
      window.setTimeout(() => setLinkCopied(false), 2500);
    } catch {
      // Clipboard blocked — the link is printed on screen to copy by hand.
    }
  };

  // Auto DJ driver for the console: a silent metadata probe learns the
  // current track's duration so this console can move the station on when
  // the track ends — even if the host isn't tuned into the room and no
  // listener is there to nudge it. The server dedupes simultaneous calls.
  const probeRef = useRef<HTMLAudioElement | null>(null);
  const probeUrl = session?.autoDj ? (nowPlaying?.audioUrl ?? null) : null;
  useEffect(() => {
    const audio = probeRef.current;
    if (!audio) return;
    if (probeUrl && audio.getAttribute("src") !== probeUrl) {
      audio.src = probeUrl;
      audio.load();
    } else if (!probeUrl && audio.getAttribute("src")) {
      audio.removeAttribute("src");
      audio.load();
    }
  }, [probeUrl]);
  useAutoDjAdvance(session, probeRef);

  if (hosts.length === 0) return null;

  return (
    <div className="mt-8 p-4">
      <audio ref={probeRef} preload="metadata" className="hidden" onLoadedMetadata={(e) => {
        const d = e.currentTarget.duration;
        if (nowPlaying && Number.isFinite(d) && d > 0) {
          void api.reportTrackDuration({ trackId: nowPlaying.id, durationSec: Math.round(d) }).catch(() => {});
        }
      }} />
      {showResults && host && (
        <ShowResultsModal results={showResults} hostName={host.name} onClose={() => setShowResults(null)} />
      )}
      <div className="flex flex-wrap items-center gap-2">
        <RadioTower size={20} className="text-[#ff4d5e]" />
        <h3 className="font-display text-lg">{surface === "live" ? tr("YOUR STATION") : surface === "cohost" ? tr("RUNNING {a}'S STATIONS", { a: host?.name ?? "" }) : tr("HOST CONSOLE")}</h3>
        {liveState !== "off" && (
          <button type="button" onClick={() => { setError(""); endLiveMut.mutate(); }} disabled={endLiveMut.isPending} className="ml-auto inline-flex min-h-11 shrink-0 items-center gap-1.5 whitespace-nowrap px-4 py-2 text-sm font-bold text-[#ff5a6e] disabled:opacity-50">
            <Square size={14} /> {endLiveMut.isPending ? tr("Ending…") : tr("End stream")}
          </button>
        )}
      </div>
      {surface === "live" && (
        <p className="mt-2 text-sm font-bold text-[var(--accent)]">{tr("Free boosts left: {a}", { a: freeBoostsBalance })}</p>
      )}
      {error && <p role="alert" className="mt-2 text-sm font-semibold text-[#ff5a6e]">{error}</p>}
      {externalEnded && liveState === "off" && (
        <p role="status" className="mt-2 text-sm font-semibold text-[var(--accent)]">{tr("Stream ended. No stats for external streams — Twitch, TikTok and YouTube keep their own numbers, so there is no show results card for that one.")}</p>
      )}
      <div className="mt-4 space-y-4">
          {/* Host Premium doors — host only, never a co-host. */}
          {host && !isCoHostRun && (host.isHostPremium || primaryStation?.ownerSlug || secondStation || host.coHostArtistId != null) && (
          <LiveSection
            id={`${surface}-console-premium-doors`}
            defaultOpen={true}
            className="p-3"
            icon={<Crown size={15} className="shrink-0 text-[var(--accent)]" />}
            title={tr("HOST PREMIUM — YOUR LINK, SECOND STATION, CO-HOST")}
            titleClassName="text-sm font-bold text-white"
          >
            {host.isHostPremium ? (
              <div className="space-y-5">
                <div>
                  <p className="text-sm font-bold text-white">{tr("Your station link")}</p>
                  {primaryStation?.ownerSlug ? (
                    <>
                      <p className="mt-1 break-all text-sm font-semibold text-[var(--accent)]">themajikroom.com{stationPath(primaryStation.ownerSlug)}</p>
                      <button type="button" onClick={() => void copyStationLink()} className="mt-1 inline-flex min-h-11 items-center gap-1.5 px-2 py-2 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2">
                        <Copy size={14} /> {linkCopied ? tr("Copied") : tr("Copy link")}
                      </button>
                      <p className="mt-1 text-xs text-[var(--dim)]">{tr("Share it anywhere — it opens the site right at your station. On air, listeners land in your room; off air, they land on your station card.")}</p>
                    </>
                  ) : (
                    <p className="mt-1 text-sm text-[#cfcfd4]">{tr("Pick a name and your link is themajikroom.com/live/your-name — it opens the site right at your station.")}</p>
                  )}
                  <div className="mt-2 flex flex-col gap-2 sm:flex-row">
                    <label className="sr-only" htmlFor={`${surface}-slug-input`}>{tr("Link name")}</label>
                    <input id={`${surface}-slug-input`} {...FIELDS.setStationSlug.slug} value={slugInput} onChange={(e) => { setSlugInput(e.target.value); setSlugNotice(""); }} placeholder={tr("your-name")} className="min-w-0 flex-1 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]" />
                    <button type="button" onClick={() => { setError(""); setSlugMut.mutate(); }} disabled={setSlugMut.isPending || slugInput.trim().length < 3} className="inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 px-3 py-2 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2 disabled:opacity-50">
                      {setSlugMut.isPending ? tr("Saving…") : primaryStation?.ownerSlug ? tr("Save new name") : tr("Set my link name")}
                    </button>
                  </div>
                  <p className="mt-1 text-xs text-[var(--dim)]">{tr("Small letters, numbers and dashes — 3 to 24 characters, and one name per platform.")}</p>
                  {primaryStation?.ownerSlug && <p className="mt-1 text-xs font-semibold text-[#f0d4d8]">{tr("Changing the name breaks the old link right away — anyone holding the old link lands on the plain site.")}</p>}
                  {slugNotice && <p role="status" className="mt-1 text-sm font-semibold text-[var(--accent)]">{slugNotice}</p>}
                </div>

                <div>
                  <p className="text-sm font-bold text-white">{tr("Second station")}</p>
                  {secondStation ? (
                    <>
                      <p className="mt-1 text-sm text-[#cfcfd4]">{tr("Open:")} <span className="font-semibold text-white">{secondStation.name}</span> {tr("— its own shows, queue and room, listed right beside your first station. Pick it in the Station switcher above to run it.")}</p>
                      <div className="mt-2 flex flex-col gap-2 sm:flex-row">
                        <label className="sr-only" htmlFor={`${surface}-station2-name`}>{tr("Second station name")}</label>
                        <input id={`${surface}-station2-name`} {...FIELDS.renameStation.name} value={renameInput} onChange={(e) => setRenameInput(e.target.value)} className="min-w-0 flex-1 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]" />
                        <button type="button" onClick={() => { setError(""); renameStationMut.mutate(); }} disabled={renameStationMut.isPending || !renameInput.trim()} className="inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 px-3 py-2 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2 disabled:opacity-50">
                          {renameStationMut.isPending ? tr("Saving…") : tr("Save name")}
                        </button>
                      </div>
                    </>
                  ) : (
                    <>
                      <p className="mt-1 text-sm text-[#cfcfd4]">{tr("Open a second station under your name — its own live shows, its own queue, its own room.")}</p>
                      <div className="mt-2 flex flex-col gap-2 sm:flex-row">
                        <label className="sr-only" htmlFor={`${surface}-station2-new`}>{tr("Second station name")}</label>
                        <input id={`${surface}-station2-new`} {...FIELDS.createStation.name} value={newStationName} onChange={(e) => setNewStationName(e.target.value)} placeholder={tr("Name your second station")} className="min-w-0 flex-1 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]" />
                        <button type="button" onClick={() => { setError(""); createStationMut.mutate(); }} disabled={createStationMut.isPending || !newStationName.trim()} className="inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 px-3 py-2 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2 disabled:opacity-50">
                          {createStationMut.isPending ? tr("Opening…") : tr("Open second station")}
                        </button>
                      </div>
                    </>
                  )}
                </div>

                <div>
                  <p className="text-sm font-bold text-white">{tr("Co-host")}</p>
                  <p className="mt-1 text-sm text-[#cfcfd4]">{tr("Your co-host can go live and run the queue on both your stations. They can't touch money, station names or links, the co-host pick, or any of your settings.")}</p>
                  {host.coHostArtistId != null && (
                    <p className="mt-2 flex flex-wrap items-center gap-2 text-sm">
                      <span>{tr("Your co-host:")} <span className="font-semibold text-white">{artists.find((a) => a.id === host.coHostArtistId)?.name ?? ""}</span></span>
                      <button type="button" onClick={() => { setError(""); setCoHostMut.mutate(null); }} disabled={setCoHostMut.isPending} className="inline-flex min-h-11 items-center gap-1.5 px-2 py-2 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2 disabled:opacity-50">
                        {tr("Remove co-host")}
                      </button>
                    </p>
                  )}
                  <div className="mt-2 flex flex-col gap-2 sm:flex-row">
                    <label className="sr-only" htmlFor={`${surface}-cohost-pick`}>{tr("Pick a co-host")}</label>
                    <select id={`${surface}-cohost-pick`} value={coHostPickId} onChange={(e) => setCoHostPickId(Number(e.target.value))} className="min-w-0 flex-1 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm outline-none focus:border-[var(--accent)]">
                      <option value={0}>{tr("Pick an artist")}</option>
                      {artists.filter((a) => a.id !== host.id && a.id !== host.coHostArtistId).map((a) => (<option key={a.id} value={a.id}>{a.name}</option>))}
                    </select>
                    <button type="button" onClick={() => { setError(""); setCoHostMut.mutate(coHostPickId); }} disabled={setCoHostMut.isPending || coHostPickId === 0} className="inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 px-3 py-2 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2 disabled:opacity-50">
                      {setCoHostMut.isPending ? tr("Saving…") : host.coHostArtistId != null ? tr("Change co-host") : tr("Name co-host")}
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                {primaryStation?.ownerSlug && <p className="text-sm text-[#cfcfd4]">{tr("Your link name")} <span className="font-semibold text-white">{primaryStation.ownerSlug}</span> {tr("is saved — the link works again the moment Host Premium is back.")}</p>}
                {secondStation && <p className="text-sm text-[#cfcfd4]">{tr("Your second station")} <span className="font-semibold text-white">{secondStation.name}</span> {tr("is saved — it goes live again when Host Premium is back.")}</p>}
                {host.coHostArtistId != null && <p className="text-sm text-[#cfcfd4]">{tr("Your co-host's keys are paused while Host Premium is off — they come back with it, nothing to redo.")}</p>}
              </div>
            )}
          </LiveSection>
          )}
          {hosts.length > 1 && (
          <div>
            <label htmlFor={`${surface}-golive-host`} className="text-sm font-medium">{tr("Your station")}</label>
            <select id={`${surface}-golive-host`} value={host?.id ?? 0} onChange={(e) => setHostId(Number(e.target.value))} className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none focus:border-[var(--accent)]">
              {hosts.map((h) => (<option key={h.id} value={h.id}>{stationLabelFor(h)} — {h.name}{h.isLive ? tr(" (LIVE)") : ""}</option>))}
            </select>
          </div>
          )}

          {myStations.length > 1 && (
          <div>
            <label htmlFor={`${surface}-golive-station`} className="text-sm font-medium">{tr("Station")}</label>
            <select id={`${surface}-golive-station`} value={selStation?.id ?? 0} onChange={(e) => setSelStationId(Number(e.target.value))} className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none focus:border-[var(--accent)]">
              {myStations.map((s) => (<option key={s.id} value={s.id}>{s.name || (host ? stationLabelFor(host) : "")}{s.isLive ? tr(" (LIVE)") : ""}</option>))}
            </select>
          </div>
          )}

          {/* Stream links — the host's own settings; a co-host never sees them. */}
          {!isCoHostRun && (
          <LiveSection
            id={`${surface}-console-stream-links`}
            defaultOpen={false}
            className="p-3"
            title={tr("Your stream links — shown on your station page")}
          >
            <div className="space-y-2">
              <div>
                <label htmlFor={`${surface}-golive-twitch`} className="text-xs font-semibold text-[var(--dim)]">{tr("Twitch")}</label>
                <input id={`${surface}-golive-twitch`} {...FIELDS.setStreamLinks.twitchUrl} value={twitch} onChange={(e) => { setTwitch(e.target.value); setLinksSaved(false); setLinkError(""); }} placeholder={tr("twitch.tv/yourchannel")} className="mt-0.5 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]" />
              </div>
              <div>
                <label htmlFor={`${surface}-golive-tiktok`} className="text-xs font-semibold text-[var(--dim)]">{tr("TikTok")}</label>
                <input id={`${surface}-golive-tiktok`} {...FIELDS.setStreamLinks.tiktokUrl} value={tiktok} onChange={(e) => { setTiktok(e.target.value); setLinksSaved(false); setLinkError(""); }} placeholder={tr("tiktok.com/@yourhandle")} className="mt-0.5 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]" />
              </div>
              <div>
                <label htmlFor={`${surface}-golive-youtube`} className="text-xs font-semibold text-[var(--dim)]">{tr("YouTube")}</label>
                <input id={`${surface}-golive-youtube`} {...FIELDS.setStreamLinks.youtubeUrl} value={youtube} onChange={(e) => { setYoutube(e.target.value); setLinksSaved(false); setLinkError(""); }} placeholder={tr("youtube.com/@yourchannel")} className="mt-0.5 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]" />
              </div>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button type="button" onClick={() => { setLinkError(""); saveLinks.mutate(); }} disabled={saveLinks.isPending} className="px-3 py-2 text-sm font-semibold disabled:opacity-50">
                {saveLinks.isPending ? tr("Saving…") : tr("Save stream links")}
              </button>
              {linksSaved && <span className="inline-flex items-center gap-1 text-sm font-semibold text-[var(--accent)]"><Check size={15} /> {tr("Links saved to your station page")}</span>}
            </div>
            {linkError && <p role="alert" className="mt-2 text-sm font-semibold text-[#ff5a6e]">{linkError}</p>}
          </LiveSection>
          )}

          {liveState === "off" && (
            <LiveSection
              id={`${surface}-console-go-live`}
              className="p-3"
              icon={<RadioTower size={15} className="shrink-0 text-[#ff4d5e]" />}
              title={tr("GO LIVE")}
            >
             <div className="space-y-4">
              <p className="text-sm text-[#e8d9cf]">{tr("Auto DJ runs on the server — your station keeps playing even with no browser open.")}</p>
              <div>
                <span className="text-sm font-medium" id={`${surface}-golive-mode-label`}>{tr("Where are you going live?")}</span>
                <div className="mt-1 grid gap-2 sm:grid-cols-2" role="group" aria-labelledby={`${surface}-golive-mode-label`}>
                  <button type="button" aria-pressed={mode === "onsite"} onClick={() => setMode("onsite")} className={` p-3 text-left ${mode === "onsite" ? " bg-[#e8112d14]" : " "}`}>
                    <span className="flex items-center gap-2 font-bold"><RadioTower size={16} className="text-[#ff4d5e]" /> {tr("Right here on the platform")}</span>
                    <span className="mt-1 block text-xs text-[var(--dim)]">{tr("You run a live queue of platform tracks. Listeners tune in here, hear what's playing now, and talk in the live chat. Submissions land in your queue.")}</span>
                  </button>
                  <button type="button" aria-pressed={mode === "external"} onClick={() => setMode("external")} className={` p-3 text-left ${mode === "external" ? " bg-[#e8112d14]" : " "}`}>
                    <span className="flex items-center gap-2 font-bold"><Video size={16} className="text-[#ff4d5e]" /> {tr("On Twitch / TikTok / YouTube")}</span>
                    <span className="mt-1 block text-xs text-[var(--dim)]">{tr("You stream on your own channel. Your station shows here and sends listeners to your stream links.")}</span>
                  </button>
                </div>
              </div>
              <div>
                <label htmlFor={`${surface}-golive-title`} className="text-sm font-medium">{tr("Stream title")} <span className="text-[var(--dim)]">{tr("(optional)")}</span></label>
                <input id={`${surface}-golive-title`} {...FIELDS.goLive.title} value={title} onChange={(e) => setTitle(e.target.value)} placeholder={tr("e.g. Friday night requests — Majik Made Live")} className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]" />
              </div>
              {mode === "external" && !hasAnyLink && (
                <p role="alert" className="text-sm font-semibold text-[#ff5a6e]">{tr("Save stream links first — add at least one Twitch, TikTok or YouTube link above, so listeners have somewhere to go.")}</p>
              )}
              {mode === "external" && hasAnyLink && linksDirty && (
                <p className="text-sm text-[#f0d4d8]">{tr("Your stream links will be saved first, then you go live.")}</p>
              )}
              <button type="button" onClick={() => { setError(""); goLiveMut.mutate(); }} disabled={goLiveMut.isPending || saveLinks.isPending || (mode === "external" && !hasAnyLink)} className="inline-flex min-h-11 w-full items-center justify-center gap-2 px-4 py-3 font-display text-base text-[#ff5a6e] disabled:opacity-50">
                <RadioTower size={18} /> {goLiveMut.isPending || saveLinks.isPending ? tr("Going live…") : tr("Start your stream")}
              </button>
             </div>
            </LiveSection>
          )}

          {liveState === "external" && (
            <LiveSection
              id={`${surface}-console-live-external`}
              className="p-4"
              titleClassName="font-bold text-white"
              title={tr("Your stream")}
            >
              <p className="text-sm text-[#f0d4d8]">{tr("Listeners go to your channels:")}</p>
              <p className="mt-2">{host && <StreamLinkButtons artist={host} showWatchLabel />}</p>
              <p className="mt-2 text-sm text-[#f0d4d8]">{tr("End the stream from the top of this console when you're done. No stats for external streams — your channel keeps its own numbers.")}</p>
            </LiveSection>
          )}

          {liveState === "onsite" && session && (
            <div className="p-4">

              <LiveSection
                id={`${surface}-console-now-playing`}
                className="mt-3"
                icon={<Radio size={15} className="shrink-0 text-[#ff4d5e]" />}
                title={tr("Host controls")}
                titleClassName="text-sm font-bold text-white"
              >
                {!nowPlaying && <p className="text-sm text-[#f0d4d8]">{tr("Nothing's playing yet — start a track from your queue and the whole room hears it.")}</p>}
                <div className="mt-3 flex flex-wrap gap-2">
                  <button type="button" onClick={() => { setError(""); advanceMut.mutate(); }} disabled={advanceMut.isPending} className="inline-flex min-h-11 items-center gap-1.5 px-4 py-2 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2 disabled:opacity-50">
                    <SkipForward size={15} /> {nowPlaying ? tr("Next track") : tr("Start the queue")}
                  </button>
                </div>
                <p className="mt-2 text-xs text-[#f0d4d8]">{tr("A track marked SUBMISSION was sent in by a listener to your station.")}{session.autoDj ? tr(" With Auto DJ on, the Next button still works — it just hands the controls back to Auto DJ when the track you picked ends.") : ""}</p>
              </LiveSection>

              {/* One live chat only: it lives in the tuned-in room above,
                  where listeners and the host talk in the same room. */}

              {/* Auto DJ */}
              <LiveSection
                id={`${surface}-console-autodj`}
                defaultOpen={false}
                className={`mt-3 p-3 ${session.autoDj ? " " : " "}`}
                icon={<Bot size={17} className="shrink-0 text-[var(--accent)]" />}
                title={tr("AUTO DJ")}
                titleClassName="font-bold text-white"
                badge={session.autoDj ? <span className="shrink-0  text-[11px] font-bold text-[var(--accent)] underline underline-offset-4 decoration-2">{tr("AUTO DJ ON")}</span> : undefined}
              >
                {session.autoDj ? (
                  <>
                    <p className="mt-1 text-sm text-[#e8d9cf]">
                      {tr("Auto DJ has the controls. It works through your queue on its own —")} <span className="font-bold text-white">{tr("boosted tracks first")}</span> {(!host || host.isFounder || host.autoDjFillQueue) ? tr("(boosted to the front), then submissions, then the rest in order — and when the queue runs out it pulls in more music and starts over. Auto DJ runs on the server — close everything and the station still moves track to track on its own. Listeners can tune in, chat and request songs the whole time.") : tr("(boosted to the front), then submissions, then the rest in order — and when the queue runs out, it stops there. Queue fill is off, so Auto DJ won't pull in more music. Auto DJ runs on the server — close everything and the station still moves track to track on its own. Listeners can tune in, chat and request songs the whole time.")}</p>
                    {(() => {
                      const upNext = session.queue
                        .filter((q) => !q.isCurrent && !q.played)
                        .sort((a, b) => b.boostTotalCents - a.boostTotalCents || (b.isSubmission ? 1 : 0) - (a.isSubmission ? 1 : 0))[0];
                      return upNext ? (
                        <p className="mt-1 text-sm text-[#e8d9cf]">{tr("Up next when this track ends:")} <span className="font-bold text-white">{upNext.trackTitle ?? tr("a track")}</span>{upNext.boostTotalCents > 0 ? <> {tr("— boosted")} {money(upNext.boostTotalCents)}{tr(", plays first")}</> : upNext.isSubmission ? <> {tr("— a submission")}</> : ""}.</p>
                      ) : (
                        <p className="mt-1 text-sm text-[#e8d9cf]">{(!host || host.isFounder || host.autoDjFillQueue) ? tr("Queue's worked through — when this track ends, Auto DJ pulls in more music and keeps going.") : tr("Queue's worked through — when this track ends the station stops there. Add more to your queue, or turn queue fill on.")}</p>
                      );
                    })()}
                    <button type="button" onClick={() => { setError(""); autoDjMut.mutate(false); }} disabled={autoDjMut.isPending} className="mt-3 inline-flex items-center gap-1.5 px-4 py-2 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2 disabled:opacity-50">
                      <Bot size={15} /> {autoDjMut.isPending ? tr("Handing back…") : tr("Turn Auto DJ off — I'm back")}
                    </button>
                    <p className="mt-2 text-xs text-[#e8d9cf]">{tr("Turning it off hands the queue straight back to you — the station stays live.")}</p>
                  </>
                ) : (
                  <>
                    <p className="mt-1 text-sm text-[#cfcfd4]">
                      {tr("Stepping away? Turn Auto DJ on and your station keeps playing — boosted tracks first, then submissions, then your queue — while listeners tune in, chat and request. It runs on the server, so your station keeps playing even with everything closed. Turn it off any time to take over live.")}</p>
                    <button type="button" onClick={() => { setError(""); autoDjMut.mutate(true); }} disabled={autoDjMut.isPending} className="mt-3 inline-flex items-center gap-1.5 px-4 py-2 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2 disabled:opacity-50">
                      <Bot size={15} /> {autoDjMut.isPending ? tr("Turning on…") : tr("Turn on Auto DJ")}
                    </button>
                  </>
                )}
                {host && !host.isFounder && !isCoHostRun && (
                  <div className="mt-4">
                    <p className="text-sm font-bold text-white">{tr("Auto DJ queue fill")}</p>
                    {host.autoDjFillQueue ? (
                      <>
                        <p className="mt-1 text-sm text-[#e8d9cf]">{tr("On — when your queue runs out, Auto DJ pulls in music from the whole platform and keeps your station going.")}</p>
                        <button type="button" onClick={() => { setError(""); autoDjFillMut.mutate(false); }} disabled={autoDjFillMut.isPending} className="mt-2 inline-flex items-center gap-1.5 px-4 py-2 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2 disabled:opacity-50">
                          {autoDjFillMut.isPending ? tr("Saving…") : tr("Turn queue fill off")}
                        </button>
                      </>
                    ) : (
                      <>
                        <p className="mt-1 text-sm text-[#e8d9cf]">{tr("Off — Auto DJ plays only your queue: your picks, submissions and boosts. When it runs out, the station stops there.")}</p>
                        <button type="button" onClick={() => { setError(""); autoDjFillMut.mutate(true); }} disabled={autoDjFillMut.isPending} className="mt-2 inline-flex items-center gap-1.5 px-4 py-2 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2 disabled:opacity-50">
                          {autoDjFillMut.isPending ? tr("Saving…") : tr("Turn queue fill on")}
                        </button>
                      </>
                    )}
                  </div>
                )}
              </LiveSection>

              <LiveSection
                id={`${surface}-console-queue`}
                className="mt-3"
                icon={<ListMusic size={15} className="shrink-0 text-[var(--accent)]" />}
                title={tr("Your live queue")}
                titleClassName="text-sm font-bold text-white"
                badge={
                  <span className="max-w-full break-words  text-right text-[11px] font-bold leading-snug text-[var(--dim)]">
                    {liveQueueCounts(session.queue).upNext}  {tr("TO PLAY")}
                    {liveQueueCounts(session.queue).waitingSubmissions > 0 && <> · {liveQueueCounts(session.queue).waitingSubmissions}  {tr("WAITING")}</>}</span>
                }
              >
              <div className="flex flex-col gap-2 sm:flex-row">
                <label className="sr-only" htmlFor={`${surface}-golive-queue-track`}>{tr("Track to add to the live queue")}</label>
                <select id={`${surface}-golive-queue-track`} value={queueTrackId} onChange={(e) => setQueueTrackId(Number(e.target.value))} className="min-w-0 flex-1 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm outline-none focus:border-[var(--accent)]">
                  {tracks.map((t) => (<option key={t.id} value={t.id}>{t.title} — {t.artistName}</option>))}
                </select>
                <button type="button" onClick={() => { setError(""); addQueueMut.mutate(); }} disabled={addQueueMut.isPending || tracks.length === 0 || queueTrackId === 0} className="inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 px-3 py-2 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2 disabled:opacity-50">
                  <ListPlus size={15} />  {tr("Add to queue")}</button>
              </div>
              {tracks.length === 0 && <p className="mt-1 text-xs text-[#f0d4d8]">{tr("No tracks on the platform yet — upload tracks first, then queue them live.")}</p>}

              {session.queue.some((q) => !q.played) ? (
                <ul className="mt-3 space-y-1.5">
                  {session.queue.filter((q) => !q.played).map((q) => (
                    <li key={q.id} className={`flex flex-wrap items-center gap-2 px-2.5 py-2 text-sm ${q.isCurrent ? "bg-[#e8112d26] font-bold text-white" : " text-[#d8d8dc]"}`}>
                      <img src={q.coverUrl ?? defaultCover} alt="" className="h-8 w-8 shrink-0 rounded object-cover" />
                      <span className="min-w-0 flex-1 basis-40 break-words">{q.trackTitle ?? tr("Untitled track")} <span className="text-xs font-normal text-[var(--dim)]">· {q.trackArtistName ?? ""}</span></span>
                      <QueueStateBadges q={q} />
                      {!q.isCurrent && (
                        <button type="button" aria-label={tr("Play {a} now", { a: q.trackTitle ?? "track" })} onClick={() => { setError(""); playItemMut.mutate(q.id); }} disabled={playItemMut.isPending} className="inline-flex min-h-11 shrink-0 items-center gap-1 px-2 py-2 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2 disabled:opacity-50">
                          <Play size={14} className="ml-0.5" /> {tr("Play now")}
                        </button>
                      )}
                      {q.isSubmission && !q.played ? (
                        <span className="max-w-full break-words px-2 py-2 text-xs font-semibold leading-snug text-[var(--dim)]">{tr("Must play — can't be removed")}</span>
                      ) : (
                        <button type="button" aria-label={tr("Remove {a} from the live queue", { a: q.trackTitle ?? "track" })} onClick={() => { setError(""); removeQueueMut.mutate(q.id); }} disabled={removeQueueMut.isPending} className="inline-flex min-h-11 shrink-0 items-center gap-1 px-2 py-2 text-sm font-semibold text-[var(--dim)] disabled:opacity-50">
                          <Trash2 size={15} /> {tr("Remove")}
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-3 text-sm text-[#f0d4d8]">{tr("Your queue is empty — add tracks above, or wait for listeners to submit theirs.")}</p>
              )}
              </LiveSection>
            </div>
          )}

          {/* Song requests board for the selected station */}
          <LiveSection
            id={`${surface}-console-requests`}
            defaultOpen={false}
            className="p-3"
            icon={<Disc3 size={15} className="shrink-0 text-[var(--accent)]" />}
            title={tr("Song requests for this station")}
            badge={
              host && boardRequests.filter((r) => r.status === "pending").length > 0 ? (
                <span className="shrink-0  text-[11px] font-bold text-[var(--accent)] underline underline-offset-4 decoration-2">
                  {countLabel(boardRequests.filter((r) => r.status === "pending").length, "{a} REQUEST WAITING", "{a} REQUESTS WAITING")}</span>
              ) : undefined
            }
          >
            <p className="text-xs text-[var(--dim)]">{tr("Listeners asking to hear a song — different from submissions of their own tracks. Play a platform track right into the room, mark one played, or pass. Requests are asks, not promises — but working the board keeps your listeners in the room.")}</p>
            {host && (() => {
              // Requests and submissions must agree: an empty request
              // board never reads as nothing waiting when submissions
              // are waiting (2026-12-16 midnight check).
              const waitingSubs = waitingSubmissionsFor(host.id, session ? [session] : [], offlineSubmissions).length;
              return waitingSubs > 0 ? (
                <p className="mt-2 text-sm font-bold text-[var(--accent)]">
                  {waitingSubs} {tr(waitingSubs === 1 ? "submission" : "submissions")} {tr("WAITING")}
                  <span className="block text-xs font-semibold text-[var(--dim)]">{tr("Submissions are separate from song requests — they sit in your queue.")}</span>
                </p>
              ) : null;
            })()}
            {host && (
              <SongRequestBoard
                requests={boardRequests}
                hostMode
                emptyText={tr("No song requests yet. When listeners request songs on your live station, they land here.")}
              />
            )}
          </LiveSection>

      </div>
    </div>
  );
}

// A buyer's door to a digital download they already paid for. The
// file URL is minted by the server at tap time (getShopDownload) —
// it never rides in the payload, so this button is the only way in.
function ShopDownloadButton({ productId, voterKey }: { productId: number; voterKey: string }) {
  const [error, setError] = useState("");
  const download = useMutation({
    mutationFn: () => api.getShopDownload({ productId, voterKey }),
    onSuccess: (r) => { window.open(r.url, "_blank", "noopener"); },
    onError: (e) => setError(e instanceof Error ? tr(e.message) : tr("That download didn't open.")),
  });
  return (
    <>
      <button type="button" disabled={download.isPending} onClick={() => { setError(""); download.mutate(); }} className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 px-2 py-2 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2 disabled:opacity-50"><Download size={15} /> {download.isPending ? tr("Opening…") : tr("Download")}</button>
      {error && <p role="alert" className="w-full text-xs text-[var(--accent)]">{error}</p>}
    </>
  );
}

function ShopProductCard({ product, onBuy, onPlayTrack, showManage, isOwner, onToggleActive, onDelete, confirmDelete, onAskDelete, onCancelDelete, busy, voterKey = "" }: {
  product: ShopProduct;
  onBuy: () => void;
  onPlayTrack: (trackId: number) => void;
  voterKey?: string;
  showManage?: boolean;
  isOwner?: boolean;
  onToggleActive?: () => void;
  onDelete?: () => void;
  confirmDelete?: boolean;
  onAskDelete?: () => void;
  onCancelDelete?: () => void;
  busy?: boolean;
}) {
  const img = product.imageUrl ?? product.coverUrl ?? (product.kind === "track" ? defaultCover : null);
  // Shelf tile (White, 2026-12-21): cover, name, price, Buy — nothing
  // more. The description and the 90/10 split lines the old card
  // carried live in the Buy dialog now (it already shows both), so
  // nothing buyer-facing is lost, it just isn't shouted on the shelf.
  return (
    <li className="flex flex-col overflow-hidden">
      {img ? (
        <button
          type="button"
          aria-label={tr("See the picture for {a} full size", { a: product.title })}
          onClick={() => openMedia([{ kind: "image", src: img, label: product.title, targetType: "photo", targetKey: `product:${product.id}`, ownerArtistId: product.artistId }])}
          className="block w-full cursor-pointer"
        >
          <img src={img} alt="" className="aspect-[4/3] w-full object-cover" />
        </button>
      ) : (
        <span className="flex aspect-[4/3] w-full items-center justify-center text-[var(--dim)]"><Package size={28} /></span>
      )}
      <div className="flex flex-1 flex-col p-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {product.kind === "track" ? (
            <span className="inline-flex items-center gap-1 whitespace-nowrap  text-[10px] font-bold text-[var(--accent)] underline underline-offset-4 decoration-2"><Download size={10} /> {tr("MUSIC DOWNLOAD")}</span>
          ) : product.kind === "digital" ? (
            <span className="inline-flex items-center gap-1 whitespace-nowrap  text-[10px] font-bold text-[var(--accent)] underline underline-offset-4 decoration-2"><Download size={10} /> {tr("DIGITAL DOWNLOAD")}</span>
          ) : (
            <span className="inline-flex items-center gap-1 whitespace-nowrap  text-[10px] font-bold text-[var(--accent)] underline underline-offset-4 decoration-2"><Package size={10} /> {tr("MERCH")}</span>
          )}
          {!product.active && <span className=" text-[10px] font-bold text-[var(--dim)]">{tr("PAUSED")}</span>}
          {product.salesCount > 0 && <span className=" text-[10px] font-bold text-[var(--dim)]">{product.salesCount} {tr("SOLD")}</span>}
        </div>
        <p className="mt-1.5 line-clamp-2 text-sm font-semibold leading-tight">{product.title}</p>
        <p className="truncate text-[11px] text-[var(--dim)]">{tr("by")} {product.artistName}</p>
        {product.kind === "digital" && (
          <p className="mt-0.5 text-[11px] text-[var(--dim)]">{tr("Digital download — yours right after payment")}</p>
        )}
        <div className="mt-auto pt-2">
          <p className="font-display text-lg leading-none text-white">{money(product.priceCents)}</p>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {isOwner ? (
              <span className="inline-flex flex-1 items-center px-2 py-2 text-sm font-semibold text-[var(--dim)]">{tr("Your listing")}</span>
            ) : product.kind === "digital" && product.ownedByViewer ? (
              <ShopDownloadButton productId={product.id} voterKey={voterKey} />
            ) : product.active ? (
              <button type="button" aria-label={tr("Buy {a}", { a: product.title })} onClick={onBuy} className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 px-2 py-2 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2"><ShoppingBag size={15} /> {tr("Buy")}</button>
            ) : (
              <button type="button" disabled className="flex-1 px-2 py-2 text-sm font-semibold text-[var(--dim)]">{tr("Paused")}</button>
            )}
            {product.kind === "track" && product.trackId != null && (
              <button type="button" aria-label={tr("Play {a}", { a: product.trackTitle ?? product.title })} onClick={() => onPlayTrack(product.trackId!)} className="inline-flex min-h-11 items-center gap-1 px-2 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2"><Play size={16} className="ml-0.5" /> {tr("Play")}</button>
            )}
          </div>
          {showManage && (
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" disabled={busy} onClick={onToggleActive} className="px-2.5 py-1.5 text-xs font-semibold disabled:opacity-50">{product.active ? tr("Pause listing") : tr("Relist")}</button>
            {confirmDelete ? (
              <span className="inline-flex gap-1">
                <button type="button" disabled={busy} onClick={onDelete} className="px-2.5 py-1.5 text-xs font-bold text-[var(--accent)] underline underline-offset-4 decoration-2 disabled:opacity-50">{tr("Remove?")}</button>
                <button type="button" onClick={onCancelDelete} className="px-2.5 py-1.5 text-xs font-semibold">{tr("Keep")}</button>
              </span>
            ) : (
              <button type="button" aria-label={tr("Remove {a} from the shop", { a: product.title })} onClick={onAskDelete} className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-[var(--dim)]"><Trash2 size={13} /> {tr("Remove")}</button>
            )}
          </div>
          )}
        </div>
      </div>
    </li>
  );
}

function ShopSellForm({ artists, tracks, artistPercent, platformPercent, onDone }: {
  artists: Artist[];
  tracks: Track[];
  artistPercent: number;
  platformPercent: number;
  onDone: () => void;
}) {
  const queryClient = useQueryClient();
  const [artistId, setArtistId] = useState<number>(artists[0]?.id ?? 0);
  const [kind, setKind] = useState<"track" | "merch" | "digital">("track");
  const [trackId, setTrackId] = useState<number>(0);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [priceDollars, setPriceDollars] = useState("1.99");
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [downloadFile, setDownloadFile] = useState<File | null>(null);
  const [downloadFileError, setDownloadFileError] = useState("");
  const [error, setError] = useState("");

  const ownTracks = tracks.filter((t) => t.artistId === artistId);
  const priceCents = Math.round(Number(priceDollars) * 100);
  const priceValid = Number.isFinite(priceCents) && priceCents >= 50 && priceCents <= 50000;
  const fee = priceValid ? Math.round(priceCents * (platformPercent / 100)) : 0;
  const keeps = priceValid ? priceCents - fee : 0;

  useEffect(() => {
    if (kind === "track") {
      const first = ownTracks[0];
      if (first && !ownTracks.some((t) => t.id === trackId)) setTrackId(first.id);
      if (first && !title.trim()) setTitle(first.title);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [artistId, kind]);

  const create = useMutation({
    mutationFn: async () => {
      const image = imageFile ? await fileToBase64(imageFile) : undefined;
      const file = kind === "digital" && downloadFile ? await fileToBase64(downloadFile) : undefined;
      return api.createShopProduct({
        artistId,
        trackId: kind === "track" ? trackId : null,
        kind,
        title: title.trim(),
        description: description.trim(),
        priceCents,
        image,
        file,
      });
    },
    onSuccess: () => { void queryClient.invalidateQueries({ queryKey: ["platform"] }); onDone(); },
    onError: (e) => setError(e instanceof Error ? tr(e.message) : tr("That listing didn't go through.")),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!artistId) { setError(tr("Add an artist profile first, then you can sell.")); return; }
    if (!title.trim()) { setError(tr("Give the item a name — that's what buyers see.")); return; }
    if (kind === "track" && !trackId) { setError(tr("Upload a track first — a music download has to point at one of your tracks.")); return; }
    if (kind === "digital" && !downloadFile) { setError(tr("Pick the file buyers will download — a digital download has to carry one.")); return; }
    if (kind === "digital" && downloadFileError) { setError(downloadFileError); return; }
    if (!priceValid) { setError(tr("Set your price between $0.50 and $500 — that's your price, you pick it per item.")); return; }
    setError("");
    create.mutate();
  };

  const inputCls = "mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]";
  return (
    <form onSubmit={submit} className="mt-4 p-4">
      <h3 className="font-display text-base">{tr("PRICE A SONG — SET YOUR OWN PRICE")}</h3>
      <p className="mt-1 text-sm text-[var(--dim)]">{tr("You price every item yourself —")} <span className="font-semibold text-[var(--text)]">{tr("each track and each merch item carries its own price that you set")}</span>{tr(". Want a track at $0.99 and a hoodie at $35? That's your call, item by item. When it sells you keep")} {artistPercent}%.</p>
      <div className="mt-3 space-y-3">
        {artists.length > 1 && (<div>
          <label htmlFor="shop-sell-artist" className="text-sm font-medium">{tr("Selling as")}</label>
          <select id="shop-sell-artist" value={artistId} onChange={(e) => { setArtistId(Number(e.target.value)); setTrackId(0); }} className={inputCls}>
            {artists.map((a) => (<option key={a.id} value={a.id}>{a.name}</option>))}
          </select>
          {artists.length === 0 && <p className="mt-1 text-xs text-[var(--dim)]">{tr("No artist profiles yet — add one in Artists first.")}</p>}
        </div>)}
        <div>
          <p className="text-sm font-medium" id="shop-kind-label">{tr("What are you selling?")}</p>
          <div className="mt-1 grid grid-cols-3 gap-2" role="group" aria-labelledby="shop-kind-label">
            <button type="button" aria-pressed={kind === "track"} onClick={() => setKind("track")} className={`min-h-11 px-3 py-2.5 text-left ${kind === "track" ? "text-[var(--accent)] underline underline-offset-4 decoration-2" : "text-[var(--dim)]"}`}><span className="flex items-center gap-1.5 text-sm font-bold"><Download size={15} className="text-[var(--accent)]" /> {tr("Music download")}</span><span className="mt-0.5 block text-xs text-[var(--dim)]">{tr("Sell one of your tracks — buyer gets the download")}</span></button>
            <button type="button" aria-pressed={kind === "merch"} onClick={() => setKind("merch")} className={`min-h-11 px-3 py-2.5 text-left ${kind === "merch" ? "text-[var(--accent)] underline underline-offset-4 decoration-2" : "text-[var(--dim)]"}`}><span className="flex items-center gap-1.5 text-sm font-bold"><Package size={15} className="text-[var(--accent)]" /> {tr("Merch")}</span><span className="mt-0.5 block text-xs text-[var(--dim)]">{tr("Tees, hoodies, CDs — your item, your photo")}</span></button>
            <button type="button" aria-pressed={kind === "digital"} onClick={() => setKind("digital")} className={`min-h-11 px-3 py-2.5 text-left ${kind === "digital" ? "text-[var(--accent)] underline underline-offset-4 decoration-2" : "text-[var(--dim)]"}`}><span className="flex items-center gap-1.5 text-sm font-bold"><Download size={15} className="text-[var(--accent)]" /> {tr("Digital download")}</span><span className="mt-0.5 block text-xs text-[var(--dim)]">{tr("One file you upload — buyer downloads it after paying")}</span></button>
          </div>
        </div>
        {kind === "digital" && (
          <div>
            <label htmlFor="shop-sell-file" className="text-sm font-medium">{tr("Step 1 — pick the file buyers download")}</label>
            <input id="shop-sell-file" type="file" accept=".zip,.pdf,.txt" onChange={(e) => { const f = e.target.files?.[0] ?? null; setDownloadFile(f); setDownloadFileError(f && !/\.(zip|pdf|txt)$/i.test(f.name) ? tr("That file isn't a ZIP, PDF or text file — upload one of those for a digital download.") : f && f.size > 25_000_000 ? tr("This file is {a} MB — the limit for a download is 25 MB. Zip it up or trim it down and upload that.", { a: (f.size / 1_000_000).toFixed(1) }) : ""); }} className="mt-1 block w-full text-sm text-[var(--dim)]" />
            <p className="mt-1 text-xs text-[var(--dim)]">{tr("ZIP, PDF or TXT, up to 25 MB. It stays hidden — buyers get it only after they pay.")}</p>
            {downloadFile && !downloadFileError && <p className="mt-1 text-xs">{downloadFile.name}</p>}
            {downloadFileError && <p role="alert" className="mt-1 text-xs text-[var(--accent)]">{downloadFileError}</p>}
          </div>
        )}
        {kind === "track" && (
          <div>
            <label htmlFor="shop-sell-track" className="text-sm font-medium">{tr("Step 1 — pick your song")}</label>
            <select id="shop-sell-track" value={trackId} onChange={(e) => { const id = Number(e.target.value); setTrackId(id); const t = ownTracks.find((x) => x.id === id); if (t) setTitle(t.title); }} className={inputCls}>
              {ownTracks.length === 0 && <option value={0}>{tr("No tracks for this artist yet")}</option>}
              {ownTracks.map((t) => (<option key={t.id} value={t.id}>{t.title}</option>))}
            </select>
            <p className="mt-1 text-xs text-[var(--dim)]">{tr("Only your own tracks can be sold — and only music you own or have the rights to.")}</p>
          </div>
        )}
        <div>
          <label htmlFor="shop-sell-title" className="text-sm font-medium">{kind === "merch" ? tr("Merch name") : tr("Listing title")}</label>
          <input id="shop-sell-title" {...FIELDS.createShopProduct.title} value={title} onChange={(e) => setTitle(e.target.value)} placeholder={kind === "track" ? tr("e.g. Im The Man — Download") : kind === "digital" ? tr("e.g. The Clean Mix Prompt Pack") : tr("e.g. Majik Made Hoodie")} className={inputCls} />
        </div>
        <div>
          <label htmlFor="shop-sell-desc" className="text-sm font-medium">{tr("Description (optional)")}</label>
          <textarea id="shop-sell-desc" {...FIELDS.createShopProduct.description} value={description} onChange={(e) => setDescription(e.target.value)} rows={2} placeholder={kind === "track" ? tr("Full track download, yours to keep.") : kind === "digital" ? tr("What's inside, and what it does for the buyer…") : tr("Sizes, colors, what it is…")} className={inputCls} />
        </div>
        <div>
          <label htmlFor="shop-sell-price" className="text-sm font-medium">{kind === "merch" ? tr("Your price for this item ($)") : tr("Step 2 — set your price ($)")}</label>
          <input id="shop-sell-price" type="text" inputMode="decimal" value={priceDollars} onChange={(e) => setPriceDollars(e.target.value)} onBlur={() => setPriceDollars((v) => normalizePriceInput(v))} className={inputCls} />
          <p className="mt-1 text-xs text-[var(--dim)]">{tr("This price is only for this item — set a different price on your next track or merch piece. $0.50 to $500.")}</p>
          {priceValid && (
            <div aria-label={tr("Your price split")} className="mt-2 px-3 py-2.5 text-sm">
              <p className="flex justify-between"><span className="text-[var(--dim)]">{tr("You keep (")}{artistPercent}%)</span><span className="font-bold">{money(keeps)}</span></p>
              <p className="mt-1 flex justify-between border-t pt-1.5"><span>{tr("Buyer pays")}</span><span className="font-bold">{money(priceCents)}</span></p>
            </div>
          )}
          {!priceValid && priceDollars.trim() !== "" && <p className="mt-1 text-xs text-[var(--accent)]">{tr("Price must be between $0.50 and $500.")}</p>}
        </div>
        <ImagePicker id="shop-sell-image" label={kind === "track" ? tr("Listing picture (optional — track cover is used if you skip this)") : kind === "digital" ? tr("Listing picture (optional)") : tr("Merch picture (optional)")} file={imageFile} onPick={setImageFile} />
      </div>
      {error && <p role="alert" className="mt-3 text-sm text-[var(--accent)]">{error}</p>}
      <div className="mt-4 flex gap-2">
        <button type="submit" disabled={create.isPending || artists.length === 0} className="flex-1 px-4 py-2.5 font-bold text-[var(--accent)] underline underline-offset-4 decoration-2 disabled:opacity-50">{create.isPending ? tr("Listing…") : tr("List it — {a}", { a: priceValid ? money(priceCents) : "your price" })}</button>
        <button type="button" onClick={onDone} className="px-4 py-2 font-semibold">{tr("Cancel")}</button>
      </div>
    </form>
  );
}

function BuyPanel({ product, platformPercent, artistPercent, defaultBuyerName, voterKey, onClose, paymentsEnabled, artist }: {
  paymentsEnabled: boolean;
  product: ShopProduct;
  // The product's owner, resolved by the caller from the platform
  // payload's artists list. Founder-owned products keep the full
  // Stripe flow below; artist-owned products are a door to the
  // artist's own money link (White, 2026-12-30).
  artist?: Artist | null;
  platformPercent: number;
  artistPercent: number;
  defaultBuyerName: string;
  voterKey: string;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [name, setName] = useState(defaultBuyerName);
  const [quantity, setQuantity] = useState(1);
  const [error, setError] = useState("");
  const [bought, setBought] = useState(false);
  const checkout = useEmbeddedCheckout();
  const qty = product.kind === "merch" ? quantity : 1;
  const total = product.priceCents * qty;
  const fee = Math.round(total * (platformPercent / 100));
  const keeps = total - fee;

  const buy = useMutation({
    mutationFn: () => api.buyShopProduct({ productId: product.id, buyerName: name.trim(), quantity: qty, voterKey }),
    onSuccess: (result) => { if (checkout.startCheckout(result)) return; setBought(true); void queryClient.invalidateQueries({ queryKey: ["platform"] }); },
    onError: (e) => setError(e instanceof Error ? tr(e.message) : tr("That buy didn't go through.")),
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    // The buyer's name is optional — a blank name records the sale
    // under "a listener" (White, 2026-12-21), same as guest tips.
    setError("");
    buy.mutate();
  };
  const img = product.imageUrl ?? product.coverUrl ?? null;
  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-[#08050e]/95 sm:items-center" role="dialog" aria-modal="true" aria-label={tr("Buy {a}", { a: product.title })}>
      <div className="max-h-[92vh] w-full max-w-md overflow-y-auto bg-[#1d1029] p-5 pb-safe">
        <div className="flex items-start justify-between">
          <div>
            <h3 className="font-display text-lg">{product.kind === "track" ? tr("BUY THIS TRACK") : product.kind === "digital" ? tr("BUY THIS DOWNLOAD") : tr("BUY THIS MERCH")}</h3>
            <p className="text-sm text-[var(--dim)]">{product.title} {tr("· by")} {product.artistName}</p>
          </div>
          <button type="button" aria-label={tr("Close buy panel")} onClick={onClose} className="p-2 text-[var(--dim)]"><X size={20} /> {tr("Close")}</button>
        </div>
        {artist && !artist.isFounder ? (
          <div className="py-6 text-center">
            <ShoppingBag size={36} className="mx-auto text-[var(--accent)]" />
            <p className="mt-3 font-semibold">{money(product.priceCents)} {tr("for “")}{product.title}”.</p>
            <p className="mx-auto mt-2 max-w-xs text-sm text-[var(--dim)]">{tr("Shop sales run through the artist's own money link now — the site is just the door. Pay {a} direct and they sort delivery with you.", { a: artist.name })}</p>
            <PayDoor
              payUrl={artist.payUrl}
              label={<><ShoppingBag size={17} /> {tr("Buy — pay {a} direct", { a: artist.name })}</>}
              className="mt-4 inline-flex min-h-11 items-center justify-center gap-2 px-4 py-2.5 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2"
            />
          </div>
        ) : bought ? (
          <div className="py-6 text-center">
            <ShoppingBag size={36} className="mx-auto text-[var(--accent)]" />
            <p className="mt-3 font-semibold">{tr("It's yours —")} {money(total)} {tr("for “")}{product.title}”.</p>
            <div className="mx-auto mt-3 max-w-xs px-4 py-3 text-left text-sm">
              <p className="flex justify-between"><span className="text-[var(--dim)]">{product.artistName} {tr("keeps (")}{artistPercent}%)</span><span className="font-bold">{money(keeps)}</span></p>
              <p className="mt-2 flex justify-between border-t pt-2"><span>{tr("Total")}</span><span className="font-bold">{money(total)}</span></p>
            </div>
            {product.kind === "digital" ? (
              <>
                <div className="mx-auto mt-3 flex max-w-xs items-center justify-center gap-2 text-sm">
                  <span className="text-[var(--dim)]">{tr("Your download:")}</span>
                  <ShopDownloadButton productId={product.id} voterKey={voterKey} />
                </div>
                <p className="mx-auto mt-2 max-w-xs text-sm text-[var(--dim)]">{tr("It's recorded in {a}'s sales — {a} keeps {b}% of every sale.", { a: product.artistName, b: artistPercent })}</p>
              </>
            ) : product.kind === "track" && product.audioUrl ? (
              <>
                <p className="mx-auto mt-3 max-w-xs text-sm text-[var(--dim)]">{tr("Your download:")} <a href={product.audioUrl} download className="font-bold text-[var(--accent)]">{tr("download “")}{product.trackTitle ?? product.title}”</a>.</p>
                <p className="mx-auto mt-2 max-w-xs text-sm text-[var(--dim)]">{tr("It's recorded in {a}'s sales — {a} keeps {b}% of every sale.", { a: product.artistName, b: artistPercent })}</p>
              </>
            ) : (
              <p className="mx-auto mt-3 max-w-xs text-sm text-[var(--dim)]">{tr("It's recorded in {a}'s sales — {a} keeps {b}% of every sale.", { a: product.artistName, b: artistPercent })} {product.artistName} {tr("will sort delivery with you directly.")}</p>
            )}
            <button type="button" onClick={onClose} className="mt-4 px-5 py-2 font-bold text-[var(--accent)] underline underline-offset-4 decoration-2">{tr("Done")}</button>
          </div>
        ) : checkout.checkoutNode ? (
          <>{checkout.checkoutNode}</>
        ) : (
          <form onSubmit={submit} className="mt-4">
            {img && (
              <button
                type="button"
                aria-label={tr("See the picture for {a} full size", { a: product.title })}
                onClick={() => openMedia([{ kind: "image", src: img, label: product.title, targetType: "photo", targetKey: `product:${product.id}`, ownerArtistId: product.artistId }])}
                className="block w-full cursor-pointer"
              >
                <img src={img} alt="" className="aspect-[16/9] w-full rounded-[var(--radius)] object-cover" />
              </button>
            )}
            {product.description && <p className="mt-3 text-sm text-[#cfcfd4]">{product.description}</p>}
            <p className="mt-2 text-xs text-[var(--dim)]">{tr("Priced by")} {product.artistName} {tr("— artists set their own price on every item in the shop.")}</p>
            {product.kind === "merch" && (
              <div className="mt-3">
                <label htmlFor="buy-qty" className="text-sm font-medium">{tr("Quantity")}</label>
                <select id="buy-qty" value={quantity} onChange={(e) => setQuantity(Number(e.target.value))} className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none focus:border-[var(--accent)]">
                  {[1, 2, 3, 4, 5].map((n) => (<option key={n} value={n}>{n}</option>))}
                </select>
              </div>
            )}
            <div className="mt-3">
              <label htmlFor="buy-name" className="text-sm font-medium">{tr("Your name (optional)")}</label>
              <input id="buy-name" {...FIELDS.buyShopProduct.buyerName} value={name} onChange={(e) => setName(e.target.value)} className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none focus:border-[var(--accent)]" />
              <p className="mt-1 text-xs text-[var(--dim)]">{tr("Leave it blank and you'll show as a listener.")}</p>
            </div>
            <div aria-label={tr("Sale split")} className="mt-3 px-3 py-2.5 text-sm">
              <p className="flex justify-between"><span className="text-[var(--dim)]">{product.artistName} {tr("gets (")}{artistPercent}%)</span><span className="font-bold">{money(keeps)}</span></p>
            </div>
            {error && <p role="alert" className="mt-3 text-sm text-[var(--accent)]">{error}</p>}
            <button type="submit" disabled={buy.isPending} className="mt-4 inline-flex w-full items-center justify-center gap-2 px-4 py-2.5 font-bold text-[var(--accent)] underline underline-offset-4 decoration-2 disabled:opacity-50"><ShoppingBag size={17} /> {buy.isPending ? tr("Buying…") : tr("Buy — {a}", { a: money(total) })}</button>
            {product.kind === "merch" && (
              <p className="mt-3 text-sm font-semibold text-[#e8d9cf]">{tr("Merch delivery is sorted by {a} directly with you after the sale.", { a: product.artistName })}</p>
            )}
            <p className="mt-2 text-sm font-semibold text-[#e8d9cf]">{paymentsEnabled ? tr("Secure checkout by Stripe — your card is charged when you confirm there.") : tr("No card is charged today — recorded in the ledger until Stripe is connected")}</p>
          </form>
        )}
      </div>
    </div>
  );
}

// Standard dialog dismissal (White, 2026-12-21): Escape closes the
// dialog. Closing is always a cancel — nothing charges, nothing is
// sent. Backdrop taps are wired on each dialog's root element.
function useDialogDismiss(onClose: () => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
}

function BoostPanel({
  ownArtistId,
  freeBoostsBalance,
  ownStationName,
  paymentsEnabled,
  track,
  initialHostId,
  initialStationId,
  hosts,
  boostTiers,
  hostPercent,
  platformPercent,
  voterKey,
  defaultName,
  onClose,
}: {
  ownArtistId: number | null;
  freeBoostsBalance: number;
  ownStationName: string | null;
  paymentsEnabled: boolean;
  track: Track;
  // Preselected station (e.g. boosting the song playing in a live room);
  // the picker still lets the booster choose another host.
  initialHostId?: number;
  // The exact station (a host's first or second) the boost was aimed
  // at, when it was aimed from inside a room — the boost lands
  // on that station's show. Picking a different host in the panel
  // drops it; the boost then lands on that host's primary station.
  initialStationId?: number | null;
  hosts: Artist[];
  boostTiers: Platform["boostTiers"];
  hostPercent: number;
  platformPercent: number;
  voterKey: string;
  defaultName: string;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  useDialogDismiss(onClose);
  // Default station (White, 2026-12-21): an explicit station wins;
  // otherwise the station this track's page implies — the track
  // artist's own station when they host, else the founder's. The old
  // "first host who isn't you" fallback defaulted everyone to
  // CRYPYO QUEEN regardless of the profile they were on.
  const initialHost = hosts.find((h) => h.id === initialHostId) ?? defaultStationHost(hosts, track.artistId);
  const useFreeBoost = freeBoostsBalance > 0;
  const [hostId, setHostId] = useState<number>(initialHost?.id ?? 0);
  const [amount, setAmount] = useState<number>(initialHost?.boostTiers[0]?.amountCents ?? boostTiers[0]?.amountCents ?? 500);
  const [name, setName] = useState(defaultName);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);
  const [sentFreeLeft, setSentFreeLeft] = useState<number | null>(null);
  const checkout = useEmbeddedCheckout();

  const host = hosts.find((h) => h.id === hostId) ?? hosts[0];
  const activeTiers = host?.boostTiers && host.boostTiers.length > 0 ? host.boostTiers : boostTiers;
  const platformFeeCents = Math.round(amount * (platformPercent / 100));
  const hostShareCents = amount - platformFeeCents;
  const tierName = activeTiers.find((t) => t.amountCents === amount)?.name ?? [...activeTiers].reverse().find((t) => amount >= t.amountCents)?.name ?? activeTiers[0]?.name ?? "Boost";
  const priceRangeLabel = activeTiers.length > 0 ? `${money(Math.min(...activeTiers.map((t) => t.amountCents)))} to ${money(Math.max(...activeTiers.map((t) => t.amountCents)))}` : "$5 to $50";

  // When host changes, snap amount to that host's first tier if current amount isn't one of theirs
  useEffect(() => {
    if (!host) return;
    const tiers = host.boostTiers && host.boostTiers.length > 0 ? host.boostTiers : boostTiers;
    if (!tiers.some((t) => t.amountCents === amount)) {
      setAmount(tiers[0]?.amountCents ?? 500);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [host?.id, activeTiers.map((t) => t.amountCents).join(",")]);

  const send = useMutation({
    mutationFn: () =>
      api.sendBoost({
        trackId: track.id,
        hostArtistId: host?.id ?? 0,
        stationId: host?.id === initialHost?.id ? (initialStationId ?? null) : null,
        boosterName: name.trim(),
        amountCents: amount,
        message: message.trim(),
        voterKey,
      }),
    onSuccess: (result) => {
      if (checkout.startCheckout(result)) return;
      if (result.freeBoostUsed) setSentFreeLeft(result.freeBoostsLeft);
      setSent(true);
      void queryClient.invalidateQueries({ queryKey: ["platform"] });
    },
    onError: (e) => setError(e instanceof Error ? tr(e.message) : tr("That boost didn't go through.")),
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!host) {
      setError(tr("There's no host station yet — a host has to sign up before tracks can be boosted."));
      return;
    }
    if (!name.trim()) {
      setError(tr("Put your name on it so the host knows who boosted the track."));
      return;
    }
    if (!activeTiers.some((t) => t.amountCents === amount)) {
      setError(tr("Pick one of {a}'s tiers — this host set their own prices ({b}).", { a: host.name, b: priceRangeLabel }));
      return;
    }
    setError("");
    send.mutate();
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-[#08050e]/95 sm:items-center" role="dialog" aria-modal="true" aria-label={tr("Boost {a} onto a host station", { a: track.title })} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="max-h-[92vh] w-full max-w-md overflow-y-auto bg-[#1d1029] p-5 pb-safe">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <h3 className="font-display text-lg">{tr("BOOST THIS TRACK")}</h3>
            <p className="text-sm text-[var(--dim)]">{tr("“{a}” by {b}", { a: track.title, b: track.artistName })}</p>
            <p className="mt-1 break-words text-sm font-bold text-[var(--accent)]">{host ? tr("Station: {a}", { a: stationLabelFor(host) }) : ownStationName ? tr("Your station: {a}", { a: ownStationName }) : tr("No host station yet.")}</p>
            {useFreeBoost && !sent && <p className="mt-1 text-sm font-bold">{tr("Free boosts left: {a} — this one is free, no charge.", { a: freeBoostsBalance })}</p>}
          </div>
          <button type="button" aria-label={tr("Close boost panel")} onClick={onClose} className="p-2 text-[var(--dim)]">
            <X size={20} /> {tr("Close")}
          </button>
        </div>
        {sent ? (
          <div className="py-6 text-center">
            <Zap size={36} className="mx-auto text-[var(--accent)]" />
            <p className="mt-3 font-semibold">{sentFreeLeft != null ? tr("Boosted free — {a} boost on {b}.", { a: tierName, b: host?.stationName || host?.name || "" }) : <>{tr("Boosted —")} {money(amount)} {tierName} {tr("boost on")} {host?.stationName || host?.name}.</>}</p>
            {sentFreeLeft != null && <p className="mt-1 text-sm font-bold text-[var(--accent)]">{tr("Free boosts left: {a}", { a: sentFreeLeft })}</p>}
            {sentFreeLeft == null && (
            <div className="mx-auto mt-3 max-w-xs px-4 py-3 text-left text-sm">
              <p className="flex justify-between"><span className="text-[var(--dim)]">{host?.name} {tr("keeps (")}{hostPercent}%)</span><span className="font-bold">{money(hostShareCents)}</span></p>
              <p className="mt-2 flex justify-between border-t pt-2"><span>{tr("Total boost")}</span><span className="font-bold">{money(amount)}</span></p>
            </div>
            )}
            <p className="mx-auto mt-3 max-w-xs text-sm text-[var(--dim)]">{sentFreeLeft != null ? tr("The track is featured up top on the station. No charge: that was one of your free host boosts.") : tr("The track is featured up top on the host's station. It's recorded in {a}'s boosts.", { a: host?.name ?? "" })}</p>
            <button type="button" onClick={onClose} className="mt-4 px-5 py-2 font-bold text-[var(--accent)] underline underline-offset-4 decoration-2">
              {tr("Done")}</button>
          </div>
        ) : hosts.length === 0 ? (
          <div className="py-6 text-center">
            <Radio size={36} className="mx-auto text-[var(--accent)]" />
            <p className="mt-3 font-semibold">{ownStationName ? tr("Your station {a} is the only one right now.", { a: ownStationName }) : tr("No host stations yet.")}</p>
            <p className="mx-auto mt-1 max-w-xs text-sm text-[var(--dim)]">{ownStationName ? tr("You can't boost on your own station. Boosts ({a}) open up when another host joins.", { a: priceRangeLabel }) : tr("Boosts land on a host's station, so a host has to sign up first. Become a Host from the Live tab or your profile — Host Premium $20/month and the station is live.")}</p>
            <button type="button" onClick={onClose} className="mt-4 px-5 py-2 font-bold text-[var(--accent)] underline underline-offset-4 decoration-2">
              {tr("Got it")}</button>
          </div>
        ) : !useFreeBoost ? (
          <div className="mt-4">
            <div>
              <label htmlFor="boost-host-door" className="text-sm font-medium">{tr("Host station")}</label>
              <select id="boost-host-door" value={host?.id ?? 0} onChange={(e) => setHostId(Number(e.target.value))} className="mt-1 w-full min-w-0 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none focus:border-[var(--accent)]">
                {hosts.map((h) => (
                  <option key={h.id} value={h.id}>{stationLabelFor(h)}</option>
                ))}
              </select>
              <p className="mt-1 text-xs text-[var(--dim)]">{tr("The track gets featured on this station.")}</p>
            </div>
            <p className="mt-3 text-sm text-[#cfcfd4]">{tr("Boosts run through the host's own money link now — the site is just the door. Pay {a} direct and the boost lands on their station, featured up top.", { a: host?.name ?? "" })}</p>
            <PayDoor
              payUrl={host?.payUrl}
              label={<><Zap size={17} className="shrink-0" /> <span className="min-w-0 break-words">{tr("Boost on {a} — pay {b} direct", { a: host?.stationName || host?.name || "", b: host?.name || "" })}</span></>}
              className="mt-4 inline-flex min-h-11 w-full flex-wrap items-center justify-center gap-2 px-4 py-2.5 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2"
            />
          </div>
        ) : checkout.checkoutNode ? (
          <>{checkout.checkoutNode}</>
        ) : (
          <form onSubmit={submit} className="mt-4">
            <div>
              <label htmlFor="boost-host" className="text-sm font-medium">{tr("Host station")}</label>
              <select id="boost-host" value={host?.id ?? 0} onChange={(e) => setHostId(Number(e.target.value))} className="mt-1 w-full min-w-0 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none focus:border-[var(--accent)]">
                {hosts.map((h) => (
                  <option key={h.id} value={h.id}>{stationLabelFor(h)}</option>
                ))}
              </select>
              <p className="mt-1 text-xs text-[var(--dim)]">
                {host ? `${host.id === ownArtistId ? tr("This is your station.") : tr("Hosted by {a}.", { a: host.name })} ` : ""}{tr("The track gets featured on this station.")} {host?.usesCustomBoostPricing ? tr(" {a} set their own boost prices for this station.", { a: host.name }) : tr(" This station is on the platform defaults.")}
              </p>
            </div>
            <div className="mt-4">
              <p className="text-sm font-medium" id="boost-tier-label">
                {tr("Pick your tier —")} {host?.usesCustomBoostPricing ? tr("{a}'s prices · {b}", { a: host.name, b: priceRangeLabel }) : priceRangeLabel}
                {host?.usesCustomBoostPricing && <span className="ml-2  text-[11px] font-bold text-[var(--accent)] underline underline-offset-4 decoration-2">{tr("HOST'S OWN PRICES")}</span>}
              </p>
              <div className="mt-2 grid grid-cols-2 gap-2" role="group" aria-labelledby="boost-tier-label">
                {activeTiers.map((tier) => (
                  <button
                    key={tier.name}
                    type="button"
                    aria-pressed={amount === tier.amountCents}
                    onClick={() => setAmount(tier.amountCents)}
                    className={`min-h-11 px-3 py-2.5 text-left ${amount === tier.amountCents ? "text-[var(--accent)] underline underline-offset-4 decoration-2" : "text-[var(--dim)]"}`}
                  >
                    <span className="flex items-baseline justify-between">
                      <span className="text-xs font-bold uppercase tracking-wider text-[var(--accent)]">{tier.name}</span>
                      <span className="font-display text-lg">{money(tier.amountCents)}</span>
                    </span>
                    <span className="mt-0.5 block text-xs text-[var(--dim)]">{tier.blurb}</span>
                  </button>
                ))}
              </div>
            </div>
            <div className="mt-3">
              <label htmlFor="boost-name" className="text-sm font-medium">{tr("Your name")}</label>
              <input id="boost-name" {...FIELDS.sendBoost.boosterName} value={name} onChange={(e) => setName(e.target.value)} className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none focus:border-[var(--accent)]" />
            </div>
            <div className="mt-3">
              <label htmlFor="boost-message" className="text-sm font-medium">{tr("Message (optional)")}</label>
              <input id="boost-message" {...FIELDS.sendBoost.message} value={message} onChange={(e) => setMessage(e.target.value)} placeholder={tr("Run this one up…")} className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]" />
            </div>
            {useFreeBoost ? (
              <>
                <p className="mt-3 px-3 py-2.5 text-sm font-semibold">{tr("Free host boost — no charge. Featured on the station.")}</p>
                {/* The split still gets said on a free boost — with no
                    charge there are no dollars to split, so it is stated
                    plain, the same split a paid boost uses. */}
                <p className="px-3 text-xs text-[var(--dim)]">{tr("Paid boosts: {a} keeps ({b}%).", { a: host?.name ?? "", b: hostPercent })}</p>
              </>
            ) : (
            <div aria-label={tr("Boost split")} className="mt-3 px-3 py-2.5 text-sm">
              <p className="flex justify-between"><span className="text-[var(--dim)]">{host?.name} {tr("keeps (")}{hostPercent}%)</span><span className="font-bold">{money(hostShareCents)}</span></p>
              <p className="mt-1 text-xs text-[var(--dim)]">{tr("Featured on the station.")}</p>
            </div>
            )}
            {error && <p role="alert" className="mt-3 text-sm text-[var(--accent)]">{error}</p>}
            {!useFreeBoost && <p className="mt-3 text-sm font-semibold text-[#e8d9cf]">{paymentsEnabled ? tr("Secure checkout by Stripe — your card is charged when you confirm there.") : tr("No card is charged today — recorded in the ledger until Stripe is connected")}</p>}
            <button type="submit" disabled={send.isPending} className="mt-4 inline-flex w-full flex-wrap items-center justify-center gap-2 px-4 py-2.5 font-bold text-[var(--accent)] underline underline-offset-4 decoration-2 disabled:opacity-50">
              <Zap size={17} className="shrink-0" /> <span className="min-w-0 break-words">{send.isPending ? tr("Boosting…") : useFreeBoost ? tr("Use 1 free boost on {a} — {b}", { a: host?.stationName || host?.name || "", b: tierName }) : tr("Boost on {a} — {b} {c}", { a: host?.stationName || host?.name || "", b: money(amount), c: tierName })}</span>
            </button>
          </form>
        )}
      </div>
    </div>
  );
}

function ReportPanel({ track, onClose }: { track: Track; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [reason, setReason] = useState<"copyright" | "spam" | "other">("copyright");
  const [details, setDetails] = useState("");
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);

  const send = useMutation({
    mutationFn: () =>
      api.reportTrack({
        trackId: track.id,
        reporterName: name.trim(),
        reason,
        details: details.trim(),
      }),
    onSuccess: () => {
      setSent(true);
      void queryClient.invalidateQueries({ queryKey: ["platform"] });
    },
    onError: (e) => setError(e instanceof Error ? tr(e.message) : tr("That report didn't go through.")),
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim()) {
      setError(tr("Put your name on the report so the owner knows who flagged it."));
      return;
    }
    setError("");
    send.mutate();
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-[#08050e]/95 sm:items-center" role="dialog" aria-modal="true" aria-label={tr("Report {a}", { a: track.title })}>
      <div className="w-full max-w-md bg-[#1d1029] p-5 pb-safe">
        <div className="flex items-start justify-between">
          <div>
            <h3 className="font-display text-lg">{tr("REPORT THIS TRACK")}</h3>
            <p className="text-sm text-[var(--dim)]">“{track.title}{tr("” by")} {track.artistName}</p>
          </div>
          <button type="button" aria-label={tr("Close report panel")} onClick={onClose} className="p-2 text-[var(--dim)]">
            <X size={20} /> {tr("Close")}
          </button>
        </div>
        {sent ? (
          <div className="py-6 text-center">
            <Flag size={36} className="mx-auto text-[var(--accent)]" />
            <p className="mt-3 font-semibold">{tr("Report sent.")}</p>
            <p className="mx-auto mt-1 max-w-xs text-sm text-[var(--dim)]">{tr("It's in the review queue now. The platform owner checks it and pulls the track if it breaks the rules.")}</p>
            <button type="button" onClick={onClose} className="mt-4 px-5 py-2 font-bold text-[var(--accent)] underline underline-offset-4 decoration-2">
              {tr("Done")}</button>
          </div>
        ) : (
          <form onSubmit={submit} className="mt-4">
            <div className="space-y-2" role="radiogroup" aria-label={tr("Why are you reporting this track?")}>
              {REPORT_REASONS.map((r) => (
                <label key={r.value} className={`flex cursor-pointer items-center gap-2 px-3 py-2 text-sm ${reason === r.value ? " font-semibold" : ""}`}>
                  <input type="radio" name="report-reason" value={r.value} checked={reason === r.value} onChange={() => setReason(r.value)} className="h-4 w-4 accent-[#c9d1d9]" />
                  {tr(r.label)}
                </label>
              ))}
            </div>
            <div className="mt-3">
              <label htmlFor="report-name" className="text-sm font-medium">{tr("Your name")}</label>
              <input id="report-name" {...FIELDS.reportTrack.reporterName} value={name} onChange={(e) => setName(e.target.value)} className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none focus:border-[var(--accent)]" />
            </div>
            <div className="mt-3">
              <label htmlFor="report-details" className="text-sm font-medium">{tr("Details (optional)")}</label>
              <textarea id="report-details" {...FIELDS.reportTrack.details} value={details} onChange={(e) => setDetails(e.target.value)} rows={2} placeholder={tr("Whose song is it? Anything that helps the review.")} className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]" />
            </div>
            {error && <p role="alert" className="mt-3 text-sm text-[var(--accent)]">{error}</p>}
            <button type="submit" disabled={send.isPending} className="mt-4 inline-flex w-full items-center justify-center gap-2 px-4 py-2.5 font-bold text-[var(--accent)] underline underline-offset-4 decoration-2 disabled:opacity-50">
              <Flag size={16} /> {send.isPending ? tr("Sending…") : tr("Send report")}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}

// Next Friday at noon, local time — the spotlight's default start.
// If today is Friday and noon hasn't passed, that's today.
function nextFridayNoon(): Date {
  const now = new Date();
  const candidate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12, 0, 0, 0);
  candidate.setDate(candidate.getDate() + ((5 - candidate.getDay() + 7) % 7));
  if (candidate.getTime() <= now.getTime()) candidate.setDate(candidate.getDate() + 7);
  return candidate;
}

function toLocalInputValue(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function formatMb(bytes: number): string {
  return bytes >= 1_000_000_000 ? `${(bytes / 1_000_000_000).toFixed(2)} GB` : `${(bytes / 1_000_000).toFixed(1)} MB`;
}

function StorageMeter() {
  const queryClient = useQueryClient();
  const [confirmClean, setConfirmClean] = useState(false);
  const [notice, setNotice] = useState("");
  const storage = useQuery({ queryKey: ["storageUsage"], queryFn: () => api.getStorageUsage({}) });
  const clean = useMutation({
    mutationFn: () => api.cleanupOrphanBlobs({}),
    onSuccess: (res) => {
      setNotice(tr("Cleaned {a} orphan file{b} — freed {c}.", { a: res.deletedCount, b: res.deletedCount === 1 ? "" : "s", c: formatMb(res.freedBytes) }));
      setConfirmClean(false);
      void queryClient.invalidateQueries({ queryKey: ["storageUsage"] });
    },
    onError: (e) => setNotice(e instanceof Error ? tr(e.message) : tr("Couldn't clean orphan files.")),
  });
  const d = storage.data;
  const pct = d?.volumeTotalBytes && d.volumeUsedBytes != null ? Math.min(100, Math.round((d.volumeUsedBytes / d.volumeTotalBytes) * 100)) : null;
  return (
    <div className="mt-6">
      <h3 className="text-sm font-bold uppercase tracking-wider text-[var(--dim)]">{tr("STORAGE")}</h3>
      {storage.isPending && <p className="mt-2 text-sm text-[var(--dim)]">{tr("Checking storage…")}</p>}
      {storage.isError && <p className="mt-2 text-sm text-[var(--accent)]">{tr("Couldn't check storage.")}</p>}
      {d && (
        <div className="mt-2 space-y-1 text-sm">
          {d.volumeTotalBytes != null && d.volumeFreeBytes != null && d.volumeUsedBytes != null ? (
            <p className="font-semibold">{tr("Volume: {a} used of {b} — {c} free ({d}% full)", { a: formatMb(d.volumeUsedBytes), b: formatMb(d.volumeTotalBytes), c: formatMb(d.volumeFreeBytes), d: pct ?? 0 })}</p>
          ) : (
            <p className="font-semibold">{tr("Volume size unknown on this server.")}</p>
          )}
          <p className="text-[var(--dim)]">{countLabel(d.blobCount, "Uploaded files: {a} file, {b} total.", "Uploaded files: {a} files, {b} total.", { a: d.blobCount, b: formatMb(d.blobBytes) })}{" "}{d.byKind.map((k) => `${k.kind} ${formatMb(k.bytes)}`).join(" · ")}</p>
          <p className="text-[var(--dim)]">{countLabel(d.orphanCount, "Orphan files (nothing points at them): {a} file, {b}.", "Orphan files (nothing points at them): {a} files, {b}.", { a: d.orphanCount, b: formatMb(d.orphanBytes) })}</p>
          {pct != null && pct >= 80 && (
            <p className="font-semibold text-[var(--accent)]">{tr("Storage is nearly full — uploads will start failing. Grow the volume in Railway: project → majik-room service → volume → Live Resize. Trial volumes cap at 0.5 GB; the Hobby plan allows 5 GB.")}</p>
          )}
          {d.orphanCount > 0 && (
            confirmClean ? (
              <button type="button" disabled={clean.isPending} onClick={() => clean.mutate()} className="inline-flex min-h-11 items-center text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2 disabled:opacity-50">
                {tr("Tap again to delete {a} orphan file{b} older than a day", { a: d.orphanCount, b: d.orphanCount === 1 ? "" : "s" })}
              </button>
            ) : (
              <button type="button" onClick={() => setConfirmClean(true)} className="inline-flex min-h-11 items-center text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2">
                {tr("Clean orphan files")}
              </button>
            )
          )}
          {notice && <p role="status" className="text-sm font-semibold text-[var(--accent)]">{notice}</p>}
        </div>
      )}
    </div>
  );
}

function ReviewTab({ reports, communityReports, artists, tracks, freeHostMonths, founderSpotlight, onPlayTrack, tapInTotal }: { reports: Report[]; communityReports: CommunityReport[]; artists: Artist[]; tracks: Track[]; freeHostMonths: FreeHostMonth[]; founderSpotlight: Spotlight | null; onPlayTrack: (trackId: number) => void; tapInTotal?: number | null }) {
  const queryClient = useQueryClient();
  const [error, setError] = useState("");
  const [confirmRemoveId, setConfirmRemoveId] = useState<number | null>(null);
  const [grantError, setGrantError] = useState("");
  const [grantNotice, setGrantNotice] = useState("");
  const [confirmRevokeId, setConfirmRevokeId] = useState<number | null>(null);

  // Artists who can take a free month: not the founder, not already a host,
  // and no free month running right now.
  const grantable = artists.filter(
    (a) => !a.isFounder && !a.isHost && !freeHostMonths.some((g) => g.artistId === a.id && g.status === "active"),
  );
  const [grantArtistId, setGrantArtistId] = useState<number | null>(null);
  const [grantStationName, setGrantStationName] = useState("");
  const selectedGrantArtist = grantable.find((a) => a.id === grantArtistId) ?? grantable[0] ?? null;

  // Artist Spotlight: only profiles with a song uploaded can be picked
  // (White's rule — the server enforces it too).
  const spotlightEligible = artists.filter((a) => a.trackCount > 0);
  const [spotlightError, setSpotlightError] = useState("");
  const [spotlightNotice, setSpotlightNotice] = useState("");
  const [spotlightArtistId, setSpotlightArtistId] = useState<number | null>(founderSpotlight?.artistId ?? null);
  const [spotlightTrackId, setSpotlightTrackId] = useState<number | null>(founderSpotlight?.trackId ?? null);
  const [spotlightStartsAt, setSpotlightStartsAt] = useState(() =>
    toLocalInputValue(founderSpotlight ? new Date(founderSpotlight.startsAt) : nextFridayNoon()),
  );
  // Re-sync the form whenever the saved pick changes (set/cleared,
  // or loaded after mount) so it never shows a stale artist/track/time.
  useEffect(() => {
    setSpotlightArtistId(founderSpotlight?.artistId ?? null);
    setSpotlightTrackId(founderSpotlight?.trackId ?? null);
    setSpotlightStartsAt(toLocalInputValue(founderSpotlight ? new Date(founderSpotlight.startsAt) : nextFridayNoon()));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [founderSpotlight?.artistId, founderSpotlight?.trackId, founderSpotlight?.startsAt]);
  const selectedSpotlightArtist = spotlightEligible.find((a) => a.id === spotlightArtistId) ?? spotlightEligible[0] ?? null;
  const selectedSpotlightTracks = selectedSpotlightArtist ? tracks.filter((t) => t.artistId === selectedSpotlightArtist.id) : [];
  const selectedSpotlightTrack = selectedSpotlightTracks.find((t) => t.id === spotlightTrackId) ?? selectedSpotlightTracks[0] ?? null;

  const setSpotlight = useMutation({
    mutationFn: (args: { artistId: number; trackId: number; startsAt: string }) => api.setSpotlight(args),
    onError: (e) => {
      setSpotlightError(e instanceof Error ? tr(e.message) : tr("Couldn't set that spotlight."));
      setSpotlightNotice("");
    },
    onSuccess: (res) => {
      const when = new Date(res.startsAt);
      setSpotlightNotice(
        when.getTime() <= Date.now()
          ? tr("Spotlight is live on the front page.")
          : tr("Spotlight set — it goes live {a} at {b}. Nobody sees the pick until then.", { a: when.toLocaleDateString(currentLocale(), { weekday: "long", month: "long", day: "numeric", year: "numeric" }), b: when.toLocaleTimeString(currentLocale(), { hour: "numeric", minute: "2-digit" }) }),
      );
      setSpotlightError("");
      void queryClient.invalidateQueries({ queryKey: ["platform"] });
    },
  });

  const clearSpotlight = useMutation({
    mutationFn: () => api.clearSpotlight({}),
    onError: (e) => {
      setSpotlightError(e instanceof Error ? tr(e.message) : tr("Couldn't clear the spotlight."));
      setSpotlightNotice("");
    },
    onSuccess: () => {
      setSpotlightNotice(tr("Spotlight cleared — the front page section is gone."));
      setSpotlightError("");
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ["platform"] });
    },
  });

  const pickSpotlightArtist = (id: number) => {
    setSpotlightArtistId(id);
    setSpotlightTrackId(tracks.find((t) => t.artistId === id)?.id ?? null);
  };

  const submitSpotlight = (event: FormEvent) => {
    event.preventDefault();
    if (!selectedSpotlightArtist) { setSpotlightError(tr("Pick an artist first — only profiles with a song uploaded can be spotlighted.")); return; }
    if (!selectedSpotlightTrack) { setSpotlightError(tr("Pick one of their uploaded songs to feature.")); return; }
    const startsAt = new Date(spotlightStartsAt);
    if (Number.isNaN(startsAt.getTime())) { setSpotlightError(tr("Pick a valid start date and time.")); return; }
    setSpotlightError("");
    setSpotlightNotice("");
    setSpotlight.mutate({ artistId: selectedSpotlightArtist.id, trackId: selectedSpotlightTrack.id, startsAt: startsAt.toISOString() });
  };

  const grant = useMutation({
    mutationFn: (args: { artistId: number; stationName: string }) => api.grantFreeHostMonth(args),
    onError: (e) => {
      setGrantError(e instanceof Error ? tr(e.message) : tr("Couldn't grant that free month."));
      setGrantNotice("");
    },
    onSuccess: (res) => {
      setGrantNotice(tr("Free month granted — free until {a}.", { a: new Date(res.endsAt).toLocaleDateString(currentLocale(), { month: "long", day: "numeric", year: "numeric" }) }));
      setGrantError("");
      void queryClient.invalidateQueries({ queryKey: ["platform"] });
    },
  });

  const revoke = useMutation({
    mutationFn: (grantId: number) => api.revokeFreeHostMonth({ grantId }),
    onError: (e) => {
      setGrantError(e instanceof Error ? tr(e.message) : tr("Couldn't revoke that free month."));
      setGrantNotice("");
    },
    onSettled: () => {
      setConfirmRevokeId(null);
      void queryClient.invalidateQueries({ queryKey: ["platform"] });
    },
  });

  const grantPrefillRef = useRef<number | null>(null);
  useEffect(() => {
    if (!selectedGrantArtist) return;
    if (grantPrefillRef.current === selectedGrantArtist.id) return;
    grantPrefillRef.current = selectedGrantArtist.id;
    setGrantStationName(selectedGrantArtist.stationName || selectedGrantArtist.name);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedGrantArtist?.id]);
  const pickGrantArtist = (id: number) => {
    const artist = grantable.find((a) => a.id === id) ?? null;
    setGrantArtistId(id);
    setGrantStationName(artist ? artist.stationName || artist.name : "");
  };

  const submitGrant = (event: FormEvent) => {
    event.preventDefault();
    if (!selectedGrantArtist) { setGrantError(tr("Pick an artist first.")); return; }
    if (!grantStationName.trim()) { setGrantError(tr("Name their station — that's what listeners will see.")); return; }
    setGrantError("");
    setGrantNotice("");
    grant.mutate({ artistId: selectedGrantArtist.id, stationName: grantStationName.trim() });
  };

  const resolve = useMutation({
    mutationFn: (args: { reportId: number; decision: "removed" | "dismissed" }) => api.resolveReport(args),
    onError: (e) => setError(e instanceof Error ? tr(e.message) : tr("Couldn't update that report.")),
    onSettled: () => {
      setConfirmRemoveId(null);
      void queryClient.invalidateQueries({ queryKey: ["platform"] });
    },
  });

  const pending = reports.filter((r) => r.status === "pending");
  const reviewed = reports.filter((r) => r.status !== "pending");
  const communityPending = communityReports.filter((r) => r.status === "pending");
  const communityReviewed = communityReports.filter((r) => r.status !== "pending");
  const [confirmCommunityRemoveId, setConfirmCommunityRemoveId] = useState<number | null>(null);
  const resolveCommunity = useMutation({
    mutationFn: (args: { reportId: number; decision: "removed" | "dismissed" }) => api.resolveCommunityReport(args),
    onError: (e) => setError(e instanceof Error ? tr(e.message) : tr("Couldn't update that report.")),
    onSettled: () => {
      setConfirmCommunityRemoveId(null);
      void queryClient.invalidateQueries({ queryKey: ["platform"] });
      void queryClient.invalidateQueries({ queryKey: ["communityRoom"] });
    },
  });

  return (
    <section aria-label={tr("Report review queue")} className="pt-4">
      <h2 className="font-display text-xl">{tr("REVIEW QUEUE")} {pending.length + communityPending.length > 0 ? tr("({a} waiting)", { a: pending.length + communityPending.length }) : tr("— clear")}</h2>
      <p className="mt-2 max-w-2xl text-sm text-[var(--dim)]">
        {tr("Every report filed on a track lands here for the platform owner. Listen, check it, then pull the track or dismiss the report. Removing a track takes it off the platform for good.")}</p>
      <StorageMeter />
      {tapInTotal != null && <p className="mt-3 text-sm font-semibold">{tr("Tap-ins: {a}", { a: tapInTotal })}</p>}
      {error && <p role="alert" className="mt-3 text-sm text-[var(--accent)]">{error}</p>}

      <h3 className="mt-6 text-sm font-bold uppercase tracking-wider text-[var(--dim)]">{tr("Waiting for review (")}{pending.length})</h3>
      {pending.length === 0 && <p className="mt-3 text-sm text-[var(--dim)]">{tr("Queue's clear — no reports waiting.")}</p>}
      <ul className="mt-3 space-y-2">
        {pending.map((report) => (
          <li key={report.id} className="px-4 py-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="font-semibold leading-tight">
                  {report.trackTitle ?? tr("Track removed")}
                  {report.artistName && <span className="font-normal text-[var(--dim)]"> · {report.artistName}</span>}
                </p>
                <p className="mt-1 text-sm font-semibold text-[var(--accent)]">{reportReasonLabel(report.reason)}</p>
                <p className="mt-0.5 text-xs text-[var(--dim)]">
                  {tr("Reported by")} {report.reporterName} · {new Date(report.createdAt).toLocaleDateString(currentLocale(), { month: "short", day: "numeric", year: "numeric" })}
                </p>
                {report.details && <p className="mt-1 text-sm text-[#cfcfd4]">“{report.details}”</p>}
              </div>
              {report.trackTitle && (
                <button
                  type="button"
                  aria-label={tr("Play {a} to review it", { a: report.trackTitle })}
                  onClick={() => onPlayTrack(report.trackId)}
                  className="flex h-10 w-10 shrink-0 items-center justify-center text-[var(--text)]"
                >
                  <Play size={16} className="ml-0.5" />
                </button>
              )}
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              {confirmRemoveId === report.id ? (
                <button type="button" disabled={resolve.isPending} onClick={() => resolve.mutate({ reportId: report.id, decision: "removed" })} className="px-3 py-2 text-xs font-bold text-[var(--accent)] underline underline-offset-4 decoration-2 disabled:opacity-50">
                  {tr("Tap again to remove this track for good")}</button>
              ) : (
                <button type="button" onClick={() => setConfirmRemoveId(report.id)} className="inline-flex items-center gap-1 px-3 py-2 text-xs font-bold text-[var(--accent)] underline underline-offset-4 decoration-2">
                  <Trash2 size={14} />  {tr("Remove track")}</button>
              )}
              <button type="button" disabled={resolve.isPending} onClick={() => resolve.mutate({ reportId: report.id, decision: "dismissed" })} className="px-3 py-2 text-xs font-semibold disabled:opacity-50">
                {tr("Dismiss — track stays up")}</button>
            </div>
          </li>
        ))}
      </ul>

      {/* Community Room message reports — same queue, same call: remove
          the message for good or dismiss and leave it up. */}
      <h3 className="mt-8 text-sm font-bold uppercase tracking-wider text-[var(--dim)]">{tr("Community room reports")}</h3>
      {communityPending.length === 0 && <p className="mt-3 text-sm text-[var(--dim)]">{tr("No community reports waiting.")}</p>}
      <ul className="mt-3 space-y-2">
        {communityPending.map((report) => (
          <li key={report.id} className="px-4 py-3">
            <p className="text-sm">
              <span className="font-semibold">{report.authorName ?? tr("Unknown artist")}</span>
              <span className="text-[var(--dim)]"> · {tr("Community Room")}</span>
            </p>
            {report.messageBody && <p className="mt-1 text-sm text-[#cfcfd4]">“{report.messageBody}”</p>}
            <p className="mt-1 text-sm font-semibold text-[var(--accent)]">{communityReportReasonLabel(report.reason)}</p>
            <p className="mt-0.5 text-xs text-[var(--dim)]">
              {tr("Reported by")} {report.reporterName} · {new Date(report.createdAt).toLocaleDateString(currentLocale(), { month: "short", day: "numeric", year: "numeric" })}
            </p>
            {report.details && <p className="mt-1 text-sm text-[#cfcfd4]">“{report.details}”</p>}
            <div className="mt-3 flex flex-wrap gap-2">
              {confirmCommunityRemoveId === report.id ? (
                <button type="button" disabled={resolveCommunity.isPending} onClick={() => resolveCommunity.mutate({ reportId: report.id, decision: "removed" })} className="px-3 py-2 text-xs font-bold text-[var(--accent)] underline underline-offset-4 decoration-2 disabled:opacity-50">
                  {tr("Tap again to remove this message for good")}</button>
              ) : (
                <button type="button" onClick={() => setConfirmCommunityRemoveId(report.id)} className="inline-flex items-center gap-1 px-3 py-2 text-xs font-bold text-[var(--accent)] underline underline-offset-4 decoration-2">
                  <Trash2 size={14} />  {tr("Remove message")}</button>
              )}
              <button type="button" disabled={resolveCommunity.isPending} onClick={() => resolveCommunity.mutate({ reportId: report.id, decision: "dismissed" })} className="px-3 py-2 text-xs font-semibold disabled:opacity-50">
                {tr("Dismiss — message stays up")}</button>
            </div>
          </li>
        ))}
      </ul>
      {/* Founder-only Artist Spotlight — only the founder ever sees this tab. */}
      <section aria-label={tr("Artist spotlight")} className="mt-10">
        <h3 className="font-display text-lg">{tr("ARTIST SPOTLIGHT")}</h3>
        <p className="mt-2 max-w-2xl text-sm text-[var(--dim)]">
          {tr("One artist featured on the front page every Friday, picked by you. Only profiles with a song uploaded can be picked. Nobody sees the pick until its start time — then it shows under the platform rules.")}</p>
        {spotlightError && <p role="alert" className="mt-3 text-sm text-[var(--accent)]">{spotlightError}</p>}
        {spotlightNotice && <p className="mt-3 text-sm font-semibold text-[var(--accent)]">{spotlightNotice}</p>}
        {founderSpotlight ? (
          <div className="mt-4 px-4 py-3">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <p className="min-w-0 flex-1 basis-48 break-words text-sm">
                <span className="break-words font-semibold">{founderSpotlight.artistName}</span>
                <span className="break-words text-[var(--dim)]"> · {founderSpotlight.trackTitle}</span>
              </p>
              <span className={`max-w-full break-words px-2 py-0.5 text-[11px] font-bold leading-snug ${new Date(founderSpotlight.startsAt).getTime() <= Date.now() ? " text-[var(--accent)] underline underline-offset-4 decoration-2" : " text-[var(--dim)]"}`}>
                {new Date(founderSpotlight.startsAt).getTime() <= Date.now() ? tr("LIVE NOW") : tr("SCHEDULED")}
              </span>
            </div>
            <p className="mt-1 text-xs text-[var(--dim)]">
              {new Date(founderSpotlight.startsAt).getTime() <= Date.now()
                ? tr("Live on the front page since {a}", { a: new Date(founderSpotlight.startsAt).toLocaleDateString(currentLocale(), { weekday: "long", month: "long", day: "numeric", year: "numeric" }) })
                : tr("Goes live {a} at {b} — hidden until then", { a: new Date(founderSpotlight.startsAt).toLocaleDateString(currentLocale(), { weekday: "long", month: "long", day: "numeric", year: "numeric" }), b: new Date(founderSpotlight.startsAt).toLocaleTimeString(currentLocale(), { hour: "numeric", minute: "2-digit" }) })}
            </p>
            <button type="button" disabled={clearSpotlight.isPending} onClick={() => clearSpotlight.mutate()} className="mt-3 min-h-11 px-3 py-2 text-xs font-semibold disabled:opacity-50">
              {tr("Clear spotlight")}</button>
          </div>
        ) : (
          <p className="mt-3 text-sm text-[var(--dim)]">{tr("No spotlight set — the front page shows no spotlight section.")}</p>
        )}
        {spotlightEligible.length === 0 ? (
          <p className="mt-3 text-sm text-[var(--dim)]">{tr("No artist can be spotlighted yet — nobody has a song uploaded.")}</p>
        ) : (
          <form onSubmit={submitSpotlight} className="mt-4 space-y-3">
            <div>
              <label htmlFor="spotlight-artist" className="text-sm font-medium">{tr("Artist (song uploaded only)")}</label>
              <select
                id="spotlight-artist"
                value={selectedSpotlightArtist?.id ?? ""}
                onChange={(e) => pickSpotlightArtist(Number(e.target.value))}
                className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none focus:border-[var(--accent)]"
              >
                {spotlightEligible.map((a) => (
                  <option key={a.id} value={a.id}>{a.name} — {a.trackCount}  {tr(a.trackCount === 1 ? "song" : "songs")}  {tr("uploaded")}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="spotlight-track" className="text-sm font-medium">{tr("Featured track")}</label>
              <select
                id="spotlight-track"
                value={selectedSpotlightTrack?.id ?? ""}
                onChange={(e) => setSpotlightTrackId(Number(e.target.value))}
                className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none focus:border-[var(--accent)]"
              >
                {selectedSpotlightTracks.map((t) => (
                  <option key={t.id} value={t.id}>{t.title}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="spotlight-starts" className="text-sm font-medium">{tr("Goes live")}</label>
              <input
                id="spotlight-starts"
                type="datetime-local"
                value={spotlightStartsAt}
                onChange={(e) => setSpotlightStartsAt(e.target.value)}
                className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none focus:border-[var(--accent)]"
              />
              <p className="mt-1 text-xs text-[var(--dim)]">{tr("Defaults to next Friday at noon. Set it in the past to go live right away.")}</p>
            </div>
            <button type="submit" disabled={setSpotlight.isPending} className="inline-flex items-center gap-2 px-4 py-2.5 font-bold text-[var(--accent)] underline underline-offset-4 decoration-2 disabled:opacity-50">
              <Flame size={16} /> {setSpotlight.isPending ? tr("Setting…") : founderSpotlight ? tr("Replace spotlight") : tr("Set spotlight")}
            </button>
          </form>
        )}
      </section>
      {/* Founder-only free host months — only the founder ever sees this tab. */}
      <section aria-label={tr("Free host months")} className="mt-10">
        <h3 className="font-display text-lg">{tr("FREE HOST MONTHS")}</h3>
        <p className="mt-2 max-w-2xl text-sm text-[var(--dim)]">
          {tr("Give one artist one free month of hosting — HOST badge and their own station, no charge for that month. After the month ends, Host Premium ($20/month) applies. Only you can see or use this.")}</p>
        {grantError && <p role="alert" className="mt-3 text-sm text-[var(--accent)]">{grantError}</p>}
        {grantNotice && <p className="mt-3 text-sm font-semibold text-[var(--accent)]">{grantNotice}</p>}
        {grantable.length === 0 ? (
          <p className="mt-3 text-sm text-[var(--dim)]">{tr("No artist can take a free month right now — everybody's already hosting or has one running.")}</p>
        ) : (
          <form onSubmit={submitGrant} className="mt-4 space-y-3">
            <div>
              <label htmlFor="grant-artist" className="text-sm font-medium">{tr("Artist")}</label>
              <select
                id="grant-artist"
                value={selectedGrantArtist?.id ?? ""}
                onChange={(e) => pickGrantArtist(Number(e.target.value))}
                className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none focus:border-[var(--accent)]"
              >
                {grantable.map((a) => (
                  <option key={a.id} value={a.id}>{a.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="grant-station" className="text-sm font-medium">{tr("Station name")}</label>
              <input id="grant-station" {...FIELDS.grantFreeHostMonth.stationName} value={grantStationName} onChange={(e) => setGrantStationName(e.target.value)} placeholder={tr("e.g. Majik Made Live")} className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]" />
            </div>
            <button type="submit" disabled={grant.isPending} className="inline-flex items-center gap-2 px-4 py-2.5 font-bold text-[var(--accent)] underline underline-offset-4 decoration-2 disabled:opacity-50">
              <Gift size={16} /> {grant.isPending ? tr("Granting…") : tr("Grant one free month")}
            </button>
          </form>
        )}
        {freeHostMonths.length > 0 && (
          <>
            <h4 className="mt-6 text-sm font-bold uppercase tracking-wider text-[var(--dim)]">{tr("Free months given (")}{freeHostMonths.length})</h4>
            <ul className="mt-3 space-y-2">
              {[...freeHostMonths].sort((a, b) => b.id - a.id).map((g) => (
                <li key={g.id} className="px-4 py-3">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                    <p className="min-w-0 flex-1 basis-40 break-words text-sm"><span className="break-words font-semibold">{g.artistName}</span></p>
                    <span className={`max-w-full break-words px-2 py-0.5 text-[11px] font-bold leading-snug ${g.status === "active" ? " text-[var(--accent)] underline underline-offset-4 decoration-2" : " text-[var(--dim)]"}`}>
                      {g.status === "active" ? tr("FREE MONTH") : g.status === "revoked" ? tr("REVOKED") : tr("ENDED")}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-[var(--dim)]">
                    {g.status === "active"
                      ? tr("Free until {a} — then Host Premium ($20/month) applies", { a: new Date(g.endsAt).toLocaleDateString(currentLocale(), { month: "long", day: "numeric", year: "numeric" }) })
                      : tr("Ran {a} – {b}", { a: new Date(g.startsAt).toLocaleDateString(currentLocale(), { month: "short", day: "numeric", year: "numeric" }), b: new Date(g.endsAt).toLocaleDateString(currentLocale(), { month: "short", day: "numeric", year: "numeric" }) })}
                  </p>
                  {g.status === "active" && (
                    confirmRevokeId === g.id ? (
                      <button type="button" disabled={revoke.isPending} onClick={() => revoke.mutate(g.id)} className="mt-3 px-3 py-2 text-xs font-bold text-[var(--accent)] underline underline-offset-4 decoration-2 disabled:opacity-50">
                        {tr("Tap again to revoke this free month")}</button>
                    ) : (
                      <button type="button" onClick={() => setConfirmRevokeId(g.id)} className="mt-3 px-3 py-2 text-xs font-semibold">
                        {tr("Revoke free month")}</button>
                    )
                  )}
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      {reviewed.length > 0 && (
        <>
          <h3 className="mt-8 text-sm font-bold uppercase tracking-wider text-[var(--dim)]">{tr("Reviewed")}</h3>
          <ul className="mt-3 space-y-2">
            {reviewed.map((report) => (
              <li key={report.id} className="px-4 py-3 opacity-75">
                <div className="flex items-baseline justify-between gap-3">
                  <p className="text-sm">
                    <span className="font-semibold">{report.trackTitle ?? tr("Track removed")}</span>
                    {report.artistName && <span className="text-[var(--dim)]"> · {report.artistName}</span>}
                  </p>
                  <span className={`shrink-0 px-2 py-0.5 text-[11px] font-bold ${report.status === "removed" ? " text-[var(--accent)] underline underline-offset-4 decoration-2" : " text-[var(--dim)]"}`}>
                    {report.status === "removed" ? tr("TRACK REMOVED") : tr("DISMISSED")}
                  </span>
                </div>
                <p className="mt-1 text-xs text-[var(--dim)]">
                  {reportReasonLabel(report.reason)}  {tr("· Reported by")} {report.reporterName} · {new Date(report.createdAt).toLocaleDateString(currentLocale(), { month: "short", day: "numeric", year: "numeric" })}
                </p>
              </li>
            ))}
          </ul>
        </>
      )}

      {communityReviewed.length > 0 && (
        <>
        <h3 className="mt-8 text-sm font-bold uppercase tracking-wider text-[var(--dim)]">{tr("Community room — reviewed")}</h3>
        <ul className="mt-3 space-y-2">
          {communityReviewed.map((report) => (
            <li key={report.id} className="px-4 py-3 opacity-75">
              <div className="flex items-baseline justify-between gap-3">
                <p className="text-sm">
                  <span className="font-semibold">{report.authorName ?? tr("Unknown artist")}</span>
                  <span className="text-[var(--dim)]"> · {tr("Community Room")}</span>
                </p>
                <span className={`shrink-0 px-2 py-0.5 text-[11px] font-bold ${report.status === "removed" ? " text-[var(--accent)] underline underline-offset-4 decoration-2" : " text-[var(--dim)]"}`}>
                  {report.status === "removed" ? tr("MESSAGE REMOVED") : tr("DISMISSED")}
                </span>
              </div>
              <p className="mt-1 text-xs text-[var(--dim)]">
                {communityReportReasonLabel(report.reason)}  {tr("· Reported by")} {report.reporterName} · {new Date(report.createdAt).toLocaleDateString(currentLocale(), { month: "short", day: "numeric", year: "numeric" })}
              </p>
            </li>
          ))}
        </ul>
        </>
      )}

    </section>
  );
}

function BattleSideCard({
  side,
  role,
  streak,
  voteGoal,
  myVote,
  votedAny,
  voting,
  ownSong = false,
  battleLive = true,
  voteLocked = false,
  isCurrent,
  isPlaying,
  onPlay,
  onVote,
  onRemove,
  removing,
}: {
  side: BattleSide;
  role: "champion" | "challenger";
  streak: number;
  voteGoal: number;
  myVote: boolean;
  votedAny: boolean;
  voting: boolean;
  ownSong?: boolean;
  battleLive?: boolean;
  // The human box hasn't been ticked yet (White, 2026-12-28): the vote
  // button stays locked until the voter proves they're human.
  voteLocked?: boolean;
  isCurrent: boolean;
  isPlaying: boolean;
  onPlay: () => void;
  onVote: () => void;
  onRemove?: () => void;
  removing?: boolean;
}) {
  const pct = Math.min(100, Math.round((side.votes / Math.max(1, voteGoal)) * 100));
  const toGo = Math.max(0, voteGoal - side.votes);
  const isChamp = role === "champion";
  return (
    <div className={`border-t-2 pt-3 ${isChamp ? "" : ""}`}>
      <div className="flex items-center gap-2">
        {isChamp ? (
          <span className="word-gaps inline-flex items-center gap-1 whitespace-nowrap text-[11px] font-bold text-[var(--accent)]"><Crown size={11} /> {tr("CHAMPION")}</span>
        ) : (
          <span className="inline-flex items-center gap-1 whitespace-nowrap text-[11px] font-bold text-[var(--dim)]"><Swords size={11} /> {tr("CHALLENGER")}</span>
        )}
        {isChamp && streak >= 2 && <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[var(--accent)]"><Flame size={12} /> {streak}{tr("-win streak")}</span>}
        {isChamp && streak === 1 && <span className="text-[11px] font-semibold text-[var(--dim)]">{tr("Won the last battle")}</span>}
        {myVote && <span className="ml-auto inline-flex items-center gap-1 text-[11px] font-bold text-white"><Check size={11} /> {tr("YOUR VOTE")}</span>}
      </div>
      <div className="relative mt-3">
        <img src={side.coverUrl ?? defaultCover} alt={tr("Cover art for {a}", { a: side.trackTitle })} className="aspect-square w-full rounded-[var(--radius)] object-cover" />
        <button
          type="button"
          aria-label={isCurrent && isPlaying ? tr("Pause {a}", { a: side.trackTitle }) : tr("Play {a}", { a: side.trackTitle })}
          onClick={onPlay}
          className="absolute bottom-2 right-2 flex min-h-11 items-center gap-1 px-2 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2 [text-shadow:0_1px_8px_rgba(0,0,0,0.95),0_0_2px_rgba(0,0,0,0.95)]"
        >
          {isCurrent && isPlaying ? <Pause size={18} /> : <Play size={18} className="ml-0.5" />} {isCurrent && isPlaying ? tr("Pause") : tr("Play")}
        </button>
      </div>
      <p className="mt-3 break-words font-display text-base leading-tight">{side.trackTitle}</p>
      <p className="break-words text-sm text-[var(--dim)]">{side.trackArtistName}<VerifiedMark artist={{ isVerified: side.artistVerified }} size={14} /> · {side.plays.toLocaleString(currentLocale())} {pluralNoun(side.plays, "play", "plays")}</p>
      <div className="mt-3 flex items-baseline gap-2">
        <span className="font-display text-3xl leading-none">{side.votes.toLocaleString(currentLocale())}</span>
        <span className="word-gaps text-xs font-semibold uppercase tracking-wide text-[var(--dim)]">{countLabel(side.votes, "{a} vote · {b} to go", "{a} votes · {b} to go", { a: side.votes.toLocaleString(currentLocale()), b: toGo.toLocaleString(currentLocale()) })}</span>
      </div>
      <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[var(--surface2)]" role="progressbar" aria-valuenow={side.votes} aria-valuemin={0} aria-valuemax={voteGoal} aria-label={countLabel(voteGoal, "{a} has {b} of {c} vote needed to win", "{a} has {b} of {c} votes needed to win", { a: side.trackTitle, b: side.votes, c: voteGoal })}>
        <div className="h-full bg-[var(--accent)]" style={{ width: `${pct}%` }} />
      </div>
      <button
        type="button"
        disabled={voting || votedAny || !battleLive || ownSong || voteLocked}
        onClick={onVote}
        aria-label={tr("Vote for {a} by {b}", { a: side.trackTitle, b: side.trackArtistName })}
        className="mt-2 min-h-11 w-full px-2 py-2.5 text-left font-display text-sm text-[var(--accent)] underline underline-offset-4 decoration-2 disabled:no-underline disabled:opacity-40"
      >
        {ownSong ? tr("Your song — votes come from the room.") : !battleLive ? tr("WAITING FOR A CHALLENGER") : myVote ? tr("VOTED") : votedAny ? tr("VOTE CAST") : voteLocked ? tr("PROVE YOU'RE HUMAN TO VOTE") : tr("TAP TO VOTE — {a}", { a: side.trackTitle.toUpperCase() })}
      </button>
      {onRemove && (
        <button
          type="button"
          onClick={onRemove}
          disabled={removing}
          aria-label={tr("Remove {a} from the battle", { a: side.trackTitle })}
          className="min-h-11 w-full px-2 py-2 text-left text-xs font-bold text-[var(--dim)] disabled:opacity-50"
        >
          {tr("Remove from battle")}</button>
      )}
    </div>
  );
}

function BattleMatchup({
  viewerArtistId,
  guest,
  battle,
  voteGoal,
  tracks,
  voterKey,
  currentId,
  playing,
  onPlay,
  hideHeader,
}: {
  viewerArtistId: number | null;
  guest?: boolean;
  battle: Battle;
  voteGoal: number;
  tracks: Track[];
  voterKey: string;
  currentId: number | null;
  playing: boolean;
  onPlay: (t: Track) => void;
  // Set when the matchup opens inside a slim list row: the row's
  // own header already says genre / round / votes, so the matchup
  // must not repeat the same line (White, 2026-12-21).
  hideHeader?: boolean;
}) {
  const queryClient = useQueryClient();
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  // The human box (White, 2026-12-28): nobody votes — host, artist,
  // listener or guest — until they tick it. It resets every new
  // matchup, so every battle asks again.
  const [human, setHuman] = useState(false);
  useEffect(() => { setHuman(false); }, [battle.id, battle.round]);
  const [decidedInfo, setDecidedInfo] = useState<{ winnerTitle: string; winnerVotes: number; loserVotes: number } | null>(null);

  const vote = useMutation({
    mutationFn: (trackId: number) => api.voteBattle({ battleId: battle.id, trackId, voterKey, humanCheck: true }),
    onError: (e) => setError(e instanceof Error ? tr(e.message) : tr("That vote didn't go through — try again.")),
    onSuccess: (res) => {
      setError("");
      if (res.alreadyVoted) {
        setNotice(tr("You already voted in this matchup — one vote per listener. Your next vote comes when the next song steps up."));
      } else if (res.decided) {
        setNotice("");
        setDecidedInfo({
          winnerTitle: res.winnerTitle,
          winnerVotes: Math.max(res.championVotes, res.challengerVotes),
          loserVotes: Math.min(res.championVotes, res.challengerVotes),
        });
      } else {
        setNotice(tr("Vote counted. First song to {a} takes the category.", { a: voteGoal.toLocaleString(currentLocale()) }));
      }
    },
    onSettled: () => void queryClient.invalidateQueries({ queryKey: ["platform"] }),
  });

  const removeFromBattle = useMutation({
    mutationFn: (trackId: number) => api.removeFromBattle({ battleId: battle.id, trackId }),
    onError: (e) => setError(e instanceof Error ? tr(e.message) : tr("That removal didn't go through — try again.")),
    onSuccess: (res) => {
      setError("");
      setNotice(tr("“{a}” is out of the battle — the matchup ended and it's in Battle History as ended, not a win.", { a: res.removedTitle }));
    },
    onSettled: () => void queryClient.invalidateQueries({ queryKey: ["platform"] }),
  });

  const myVote = battle.votes.find((v) => v.mine);
  const champ = battle.champion;
  const chall = battle.challenger;
  // Removing a song from its battle is the song owner's move only —
  // guests and other artists never see the control (the server locks
  // the action to the track owner too).
  const ownsSide = (side: BattleSide | null) =>
    side != null && viewerArtistId != null && tracks.some((t) => t.id === side.trackId && t.artistId === viewerArtistId);

  const castVote = (trackId: number) => {
    if (!human) {
      setNotice("");
      setError(tr("Tick the box that proves you're human, then vote."));
      return;
    }
    setError("");
    setNotice("");
    vote.mutate(trackId);
  };

  const playSide = (trackId: number) => {
    const t = tracks.find((x) => x.id === trackId);
    if (t) onPlay(t);
  };

  return (
    <div className="border-t pt-4">
      {!hideHeader && (
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-display text-lg">{tr(battle.genre).toUpperCase()}</h3>
        <span className="text-[11px] font-bold text-[var(--dim)]">{tr("ROUND {a}", { a: battle.round })}</span>
        {battle.status === "active" ? (
          <span className="word-gaps text-[11px] font-bold text-[var(--accent)]">{countLabel(battle.totalVotes, "LIVE — {a} VOTE IN", "LIVE — {a} VOTES IN", { a: battle.totalVotes.toLocaleString(currentLocale()) })}</span>
        ) : (
          <span className="text-[11px] font-bold text-[var(--dim)]">{tr("WAITING FOR A CHALLENGER")}</span>
        )}
      </div>
      )}


      {decidedInfo && (
        <div className="mt-3 flex items-start gap-2" role="status">
          <Trophy size={18} className="mt-0.5 shrink-0 text-[var(--accent)]" />
          <p className="text-sm text-[#e8d9cf]">
            <span className="font-bold text-white">{decidedInfo.winnerTitle} {tr("takes it —")} {decidedInfo.winnerVotes.toLocaleString(currentLocale())} {tr("to")} {decidedInfo.loserVotes.toLocaleString(currentLocale())}.</span>{" "}
             {tr("First to")} {voteGoal.toLocaleString(currentLocale())}  {tr("wins, and the winner stays champion. The next song in this category is already stepping up below.")}</p>
          <button type="button" aria-label={tr("Dismiss battle result")} onClick={() => setDecidedInfo(null)} className="ml-auto shrink-0 text-[var(--dim)]"><X size={16} /> {tr("Dismiss")}</button>
        </div>
      )}
      {error && <p role="alert" className="mt-3 text-sm font-semibold text-[var(--accent)]">{error}</p>}
      {notice && <p role="status" className="mt-3 text-sm text-[#cfcfd4]">{notice}</p>}

      {champ && chall ? (
        <>
        {!myVote && (
          <label className="mt-4 flex min-h-11 cursor-pointer items-center gap-2 text-sm font-bold text-white">
            <input
              type="checkbox"
              checked={human}
              onChange={(e) => setHuman(e.target.checked)}
              className="h-5 w-5 shrink-0 accent-[var(--accent)]"
            />
            {tr("I'm human")}
          </label>
        )}
        <div className="mt-4 grid items-stretch gap-3 sm:grid-cols-[1fr_auto_1fr]">
          <BattleSideCard
            side={champ}
            role="champion"
            streak={battle.championStreak}
            voteGoal={voteGoal}
            myVote={myVote?.trackId === champ.trackId}
            votedAny={!!myVote}
            voting={vote.isPending}
            voteLocked={!human}
            ownSong={ownsSide(champ)}
            isCurrent={currentId === champ.trackId}
            isPlaying={playing}
            onPlay={() => playSide(champ.trackId)}
            onVote={() => castVote(champ.trackId)}
            onRemove={ownsSide(champ) ? () => removeFromBattle.mutate(champ.trackId) : undefined}
            removing={removeFromBattle.isPending}
          />
          <div className="flex items-center justify-center">
            <span className="font-display text-lg text-[var(--accent)]">{tr("VS")}</span>
          </div>
          <BattleSideCard
            side={chall}
            role="challenger"
            streak={0}
            voteGoal={voteGoal}
            myVote={myVote?.trackId === chall.trackId}
            votedAny={!!myVote}
            voting={vote.isPending}
            voteLocked={!human}
            ownSong={ownsSide(chall)}
            isCurrent={currentId === chall.trackId}
            isPlaying={playing}
            onPlay={() => playSide(chall.trackId)}
            onVote={() => castVote(chall.trackId)}
            onRemove={ownsSide(chall) ? () => removeFromBattle.mutate(chall.trackId) : undefined}
            removing={removeFromBattle.isPending}
          />
        </div>
        </>
      ) : champ ? (
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <BattleSideCard
            side={champ}
            role="champion"
            streak={battle.championStreak}
            voteGoal={voteGoal}
            myVote={false}
            votedAny={false}
            voting={false}
            ownSong={ownsSide(champ)}
            battleLive={false}
            isCurrent={currentId === champ.trackId}
            isPlaying={playing}
            onPlay={() => playSide(champ.trackId)}
            onVote={() => {}}
            onRemove={ownsSide(champ) ? () => removeFromBattle.mutate(champ.trackId) : undefined}
            removing={removeFromBattle.isPending}
          />
          <div className="flex items-center py-6">
            <p className="text-sm text-[var(--dim)]">
              {/* The champion fact itself lives in the Winners Circle
                  above — said once. This line only carries what the
                  matchup adds: what happens next. */}
              {tr("This category needs one more song before the next battle starts. When another {b} track lands on the platform, it steps up as the challenger automatically.", { b: tr(battle.genre) })}</p>
          </div>
        </div>
      ) : (
        /* No champion and no challenger yet: the crown-open fact and
           the song counts for this category are already stated in the
           Winners Circle above — saying them again here was the
           duplicate the 2026-12-16 artist check flagged. The heading
           and its WAITING FOR A CHALLENGER line carry this section. */
        null
      )}
      {champ && chall && guest && battle.status === "active" && (
        <p className="mt-3 text-xs text-[var(--dim)]">{tr("Tap to vote — no account needed.")}</p>
      )}
      {champ && chall && myVote && (
        <p className="mt-3 text-xs text-[var(--dim)]">{tr("You voted for")} {myVote.trackId === champ.trackId ? champ.trackTitle : chall.trackTitle} {tr("in this matchup. When it ends, the winner stays champion and you can vote again on the next song.")}</p>
      )}
    </div>
  );
}

// Battles list (White, 2026-12-21): every matchup in the tab's list is
// ONE slim row — genre, champion vs challenger on one line, the score
// as a thin bar — instead of a full in-your-face block apiece. Tapping
// the row opens the full BattleMatchup in place (same cover art, play
// and vote controls, same rules); tapping again closes it, and the tab
// keeps only one row open at a time. Battle of the Day above the list
// keeps its big showcase block — this row is only for the list.
function BattleListRow({
  battle,
  voteGoal,
  tracks,
  expanded,
  onToggle,
  viewerArtistId,
  guest,
  voterKey,
  currentId,
  playing,
  onPlay,
}: {
  battle: Battle;
  voteGoal: number;
  tracks: Track[];
  expanded: boolean;
  onToggle: () => void;
  viewerArtistId: number | null;
  guest?: boolean;
  voterKey: string;
  currentId: number | null;
  playing: boolean;
  onPlay: (t: Track) => void;
}) {
  const champ = battle.champion;
  const chall = battle.challenger;
  const totalVotes = (champ?.votes ?? 0) + (chall?.votes ?? 0);
  const champShare = totalVotes > 0 ? Math.round(((champ?.votes ?? 0) / totalVotes) * 100) : 50;
  const champGoalPct = Math.min(100, Math.round(((champ?.votes ?? 0) / Math.max(1, voteGoal)) * 100));
  return (
    <div className="border-t">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={expanded}
        aria-label={expanded ? tr("Close the {a} battle", { a: tr(battle.genre) }) : tr("Open the {a} battle", { a: tr(battle.genre) })}
        className="block w-full py-2.5 text-left"
      >
        <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <span className="text-[11px] font-bold uppercase tracking-wide text-[var(--dim)]">{tr(battle.genre)}</span>
          <span className="text-[11px] font-bold text-[var(--dim)]">{tr("ROUND {a}", { a: battle.round })}</span>
          {champ && chall ? (
            <span className="word-gaps text-[11px] font-bold text-[var(--accent)]">{countLabel(battle.totalVotes, "LIVE — {a} VOTE IN", "LIVE — {a} VOTES IN", { a: battle.totalVotes.toLocaleString(currentLocale()) })}</span>
          ) : (
            <span className="text-[11px] font-bold text-[var(--dim)]">{tr("WAITING FOR A CHALLENGER")}</span>
          )}
          <span className="ml-auto inline-flex shrink-0 items-center gap-1 text-xs font-bold text-[var(--accent)]">
            {expanded ? tr("Close") : tr("Open")}
            <ChevronDown size={14} className={`shrink-0 transition-transform ${expanded ? "rotate-180" : ""}`} />
          </span>
        </span>
        {champ && chall ? (
          <>
            <span className="mt-1 flex flex-wrap items-baseline gap-x-2 text-sm">
              <Crown size={13} className="shrink-0 self-center text-[var(--accent)]" />
              <span className="min-w-0 break-words font-bold">{champ.trackTitle}</span>
              <span className="text-xs text-[var(--dim)]">{champ.trackArtistName}</span>
              <span className="font-display text-xs text-[var(--accent)]">{tr("VS")}</span>
              <span className="min-w-0 break-words font-semibold">{chall.trackTitle}</span>
              <span className="text-xs text-[var(--dim)]">{chall.trackArtistName}</span>
              <span className="font-display ml-auto shrink-0 text-sm">{champ.votes.toLocaleString(currentLocale())} – {chall.votes.toLocaleString(currentLocale())}</span>
            </span>
            <span className="mt-1.5 flex items-center gap-2">
              <span className="flex h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--surface2)]" role="img" aria-label={tr("{a} has {b} votes, {c} has {d}", { a: champ.trackTitle, b: champ.votes.toLocaleString(currentLocale()), c: chall.trackTitle, d: chall.votes.toLocaleString(currentLocale()) })}>
                <span className="h-full bg-[var(--accent)]" style={{ width: `${champShare}%` }} />
                <span className="h-full bg-[#6f6486]" style={{ width: `${100 - champShare}%` }} />
              </span>
              <span className="shrink-0 text-[11px] text-[var(--dim)]">{tr("first to {a}", { a: voteGoal.toLocaleString(currentLocale()) })}</span>
            </span>
          </>
        ) : champ ? (
          <>
            <span className="mt-1 flex flex-wrap items-baseline gap-x-2 text-sm">
              <Crown size={13} className="shrink-0 self-center text-[var(--accent)]" />
              <span className="min-w-0 break-words font-bold">{champ.trackTitle}</span>
              <span className="text-xs text-[var(--dim)]">{champ.trackArtistName}</span>
              <span className="text-xs text-[var(--dim)]">{tr("Waiting for a challenger")}</span>
            </span>
            <span className="mt-1.5 flex items-center gap-2">
              <span className="flex h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--surface2)]" role="img" aria-label={tr("{a} has {b} of {c} votes needed to win", { a: champ.trackTitle, b: champ.votes.toLocaleString(currentLocale()), c: voteGoal.toLocaleString(currentLocale()) })}>
                <span className="h-full bg-[var(--accent)]" style={{ width: `${champGoalPct}%` }} />
              </span>
              <span className="shrink-0 text-[11px] text-[var(--dim)]">{countLabel(champ.votes, "{a} vote in", "{a} votes in", { a: champ.votes.toLocaleString(currentLocale()) })} · {tr("first to {a}", { a: voteGoal.toLocaleString(currentLocale()) })}</span>
            </span>
          </>
        ) : (
          <span className="mt-1 block text-sm text-[var(--dim)]">{tr("Crown open")}</span>
        )}
      </button>
      {expanded && (
        <BattleMatchup
          viewerArtistId={viewerArtistId}
          guest={guest}
          battle={battle}
          voteGoal={voteGoal}
          tracks={tracks}
          voterKey={voterKey}
          currentId={currentId}
          playing={playing}
          onPlay={onPlay}
          hideHeader
        />
      )}
    </div>
  );
}

// Enter-a-song door at the top of the Battles tab (White, 2026-12-22):
// battles used to be reachable only from the upload form and Manage
// Tracks, so an artist standing in the tab had no way in. Tapping the
// door opens a plain list of the artist's own songs — one tap enters a
// song (the same setTrackBattleOptIn the profile toggle calls); songs
// already in are marked "In battles" and are not tappable — insert
// only here, pulling a song out still lives on the profile. Guests and
// listeners without an artist profile get the join door instead.
function BattleEnterDoor({
  viewerArtistId,
  tracks,
  onGoSignup,
}: {
  viewerArtistId: number | null;
  tracks: Track[];
  onGoSignup: () => void;
}) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const enter = useMutation({
    mutationFn: (trackId: number) => api.setTrackBattleOptIn({ trackId, battleOptIn: true }),
    onError: (e) => setError(e instanceof Error ? tr(e.message) : tr("Couldn't enter that song in battles.")),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ["platform"] });
    },
  });
  const ownTracks = viewerArtistId != null ? tracks.filter((t) => t.artistId === viewerArtistId) : [];

  if (viewerArtistId == null) {
    return (
      <div className="mt-3">
        <button
          type="button"
          onClick={onGoSignup}
          className="inline-flex min-h-11 items-center gap-2 py-2 text-sm font-bold text-[var(--accent)]"
        >
          <Swords size={16} className="shrink-0" /> {tr("ENTER YOUR SONG IN BATTLES")}
        </button>
      </div>
    );
  }

  return (
    <div className="mt-3">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="inline-flex min-h-11 items-center gap-2 py-2 text-sm font-bold text-[var(--accent)]"
      >
        <Swords size={16} className="shrink-0" /> {tr("ENTER YOUR SONG IN BATTLES")}
        <ChevronDown size={15} className={`shrink-0 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div className="mt-1 max-w-2xl">
          {ownTracks.length === 0 ? (
            <p className="py-2 text-sm text-[var(--dim)]">{tr("No songs yet — upload a song first, then come back and enter it here.")}</p>
          ) : (
            <ul>
              {ownTracks.map((track) => (
                <li key={track.id} className="border-t py-1">
                  {track.battleOptIn ? (
                    <span className="flex min-h-11 flex-wrap items-center gap-x-2 gap-y-0.5 py-1 text-sm">
                      <span className="min-w-0 break-words font-semibold">{track.title}</span>
                      <span className="text-xs font-bold uppercase tracking-wide text-[var(--dim)]">{tr(track.genre || "Other")}</span>
                      <span className="ml-auto inline-flex shrink-0 items-center gap-1 text-xs font-bold text-[var(--accent)]"><Swords size={13} /> {tr("In battles")}</span>
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={enter.isPending}
                      onClick={() => { setError(null); enter.mutate(track.id); }}
                      aria-label={tr("Enter {a} in {b} battles", { a: track.title, b: tr(track.genre || "Other") })}
                      className="flex min-h-11 w-full flex-wrap items-center gap-x-2 gap-y-0.5 py-1 text-left text-sm disabled:opacity-50"
                    >
                      <span className="min-w-0 break-words font-semibold">{track.title}</span>
                      <span className="text-xs font-bold uppercase tracking-wide text-[var(--dim)]">{tr(track.genre || "Other")}</span>
                      <span className="ml-auto shrink-0 text-xs font-bold text-[var(--accent)]">{tr("Tap to enter")}</span>
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {error && <p className="py-1 text-sm font-semibold text-[#ff5a6e]">{error}</p>}
        </div>
      )}
    </div>
  );
}

function BattlesTab({
  signedIn,
  viewerArtistId,
  viewerIsFounder = false,
  battleWatchdog = [],
  battles,
  battleOfTheDay,
  latestCrown,
  weeklyCharts,
  artists,
  listenerName,
  onListenerNameChange,
  onOpenTrack,
  results,
  crowns,
  voteGoal,
  stats,
  tracks,
  voterKey,
  onPlay,
  currentId,
  playing,
  onGoListen,
  onOpenArtist,
  onGoSignup,
  onNeedLogin,
}: {
  signedIn: boolean;
  viewerArtistId: number | null;
  viewerIsFounder?: boolean;
  battleWatchdog?: BattleWatchdogItem[];
  battles: Battle[];
  battleOfTheDay: Battle | null;
  latestCrown: LatestCrown | null;
  weeklyCharts: WeeklyCharts;
  artists: Artist[];
  listenerName: string;
  onListenerNameChange: (n: string) => void;
  onOpenTrack: (trackId: number) => void;
  results: BattleResult[];
  crowns: Crown[];
  voteGoal: number;
  stats: Platform["stats"];
  tracks: Track[];
  voterKey: string;
  onPlay: (t: Track) => void;
  currentId: number | null;
  playing: boolean;
  onGoListen: () => void;
  onOpenArtist: (artistId: number) => void;
  onGoSignup: () => void;
  onNeedLogin: () => void;
}) {
  const ordered = [...battles].sort((a, b) => {
    const ia = GENRES.indexOf(a.genre);
    const ib = GENRES.indexOf(b.genre);
    return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
  });
  // Category charts — same as the other charts: public songs ranked by
  // plays, top 5 in every category. Every category is listed, new ones
  // included; a category with no songs yet says so plainly until its
  // first song lands. No boxes around words (White, 2026-12-15).
  const categoryCharts = GENRES.map((genre) => ({
    genre,
    top: tracks
      .filter((t) => !t.profileOnly && (t.genre || "Other") === genre)
      .sort((a, b) => b.plays - a.plays || a.id - b.id)
      .slice(0, 5),
  }));
  // The matchup list is slim rows now (White, 2026-12-21 — the full
  // blocks were "way too big, all in your face"); one row open at a
  // time, opening another closes the first.
  const [expandedBattleId, setExpandedBattleId] = useState<number | null>(null);
  // ONE leader line for the Fire / Cold section, from ONE source:
  // this week's chart leader while this week has fire ratings
  // (weeklyCharts.hottestOfWeek is the head of that same chart).
  // While the week is still empty, the line names last week's
  // winner instead — labeled LAST WEEK'S, so the two windows can
  // never collide in the same view again (White, 2026-12-21).
  const weekLeader = weeklyCharts.hottestOfWeek
    ? { track: weeklyCharts.hottestOfWeek, thisWeek: true }
    : weeklyCharts.reigningHottest
      ? { track: weeklyCharts.reigningHottest, thisWeek: false }
      : null;

  return (
    <section aria-label={tr("Battle of the Songs")} className="pt-4">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="font-display text-lg">{tr("BATTLE OF THE SONGS")}</h2>{" "}
        <span className="word-gaps text-xs font-bold text-[var(--accent)]">{countLabel(voteGoal, "FIRST TO {a} VOTE WINS", "FIRST TO {a} VOTES WINS", { a: voteGoal.toLocaleString(currentLocale()) })}</span>
      </div>
      <BattleEnterDoor viewerArtistId={viewerArtistId} tracks={tracks} onGoSignup={onGoSignup} />
      <HowItWorks lead={tr("Want your song in a battle? Tap ENTER YOUR SONG IN BATTLES right above and pick your song.")}>
      <p className="max-w-2xl text-sm text-[#cfcfd4]">
        {tr("Every category runs its own battle. The champion defends the crown against a challenger, listeners vote for the song they ride for — tap TAP TO VOTE under that song (the Play button on the cover just plays it) — and the first song to")} {voteGoal.toLocaleString(currentLocale())} {tr("votes wins the matchup. The winner stays champion — and the next song in the category steps up to battle it in the same moment, so a battle is always running. One vote per listener in each matchup.")} <span className="font-bold text-white">{tr("The crown sits right on the champion's artist profile")}</span> {tr("— check the trophy case on their page — and when you're logged in, every vote you cast earns toward your own listener badges.")} {tr("Winning puts the song on the Crown Board below and in the Latest Crown line, and gives it Auto DJ priority for 24 hours — and if you voted for the winner, your name goes up with it: you called it.")}</p>
      </HowItWorks>

      <p className="mt-3 text-sm text-[var(--dim)]">{countLabel(stats.activeBattleCount, "{a} battle live", "{a} battles live")} · {countLabel(stats.battleVoteCount, "{a} vote cast", "{a} votes cast", { a: stats.battleVoteCount.toLocaleString(currentLocale()) })} · {tr("{a} decided", { a: stats.battlesDecidedCount })}</p>

      {viewerIsFounder && battleWatchdog.length > 0 && (
        <div className="mt-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--dim)]">{tr("Battle watchdog")}</p>
          <ul className="mt-1 space-y-1">
            {battleWatchdog.map((w) => (
              <li key={w.id} className="flex flex-wrap items-center gap-2 text-sm">
                <span className="min-w-0 break-words"><span className="font-semibold">{tr(w.genre)}</span>
                  <span className="text-[var(--dim)]"> · {tr("Round {a}", { a: w.round })}</span></span>
                <span className="max-w-full break-words text-[11px] font-bold leading-snug text-[var(--accent)]">
                  {w.kind === "repeat_vote" ? tr("REPEAT VOTE — REFUSED") : w.kind === "no_human_box" ? tr("NO HUMAN BOX — REFUSED") : tr("VOTE BURST")} · {watchdogWaitLabel(w.at)} {tr("ago")}
                </span>
                <span className="w-full text-xs text-[var(--dim)]">{tr(w.detail)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {battleOfTheDay && (
        <BattleOfTheDaySection
          battle={battleOfTheDay}
          voteGoal={voteGoal}
          tracks={tracks}
          voterKey={voterKey}
          viewerArtistId={viewerArtistId}
          signedIn={signedIn}
          currentId={currentId}
          playing={playing}
          onPlay={onPlay}
        />
      )}

      <h3 className="font-display mt-8 flex items-center gap-2 text-base"><Flame size={18} className="text-[var(--accent)]" /> {tr("FIRE OR COLD — THIS WEEK")}</h3>
      <p className="mt-1 max-w-2xl text-sm text-[var(--dim)]">{tr("Rate FIRE or COLD while a song plays — in a live queue or anywhere you listen, no account needed. Monday to Sunday, Central time.")}</p>
      {weekLeader && (
        <p className="mt-2 flex flex-wrap items-center gap-x-2 text-sm">
          <Flame size={15} className="shrink-0 text-[var(--accent)]" />
          <span className="word-gaps font-bold text-[var(--accent)]">{weekLeader.thisWeek ? tr("HOTTEST OF THE WEEK") : tr("LAST WEEK'S HOTTEST")}</span>
          <span className="font-bold">{weekLeader.track.title}</span>
          <span className="text-[var(--dim)]">{tr("by")}</span>
          <button type="button" onClick={() => onOpenArtist(weekLeader.track.artistId)} className="min-h-11 py-1 text-left font-semibold text-[var(--accent)]">{weekLeader.track.artistName}</button>
        </p>
      )}
      {weeklyCharts.coldestBoost && (
        <div className="mt-3">
          <p className="flex flex-wrap items-center gap-x-2 text-sm">
            <Snowflake size={15} className="shrink-0 text-[#8fd0ff]" />
            <span className="word-gaps font-bold text-[#8fd0ff]">{tr("LAST WEEK'S COLDEST — SHOW LOVE")}</span>
            <span className="font-bold">{weeklyCharts.coldestBoost.title}</span>
            <span className="text-[var(--dim)]">{tr("by")}</span>
            <button type="button" onClick={() => onOpenArtist(weeklyCharts.coldestBoost!.artistId)} className="min-h-11 py-1 text-left font-semibold text-[var(--accent)]">{weeklyCharts.coldestBoost.artistName}</button>
          </p>
          <p className="mt-1 max-w-2xl text-sm text-[#cfcfd4]">{tr("Boosted free in every host's queue for 24 hours. Artists, show love. Always show love.")}</p>
          <p className="mt-1 flex flex-wrap items-center gap-x-3">
            {(() => { const t = tracks.find((x) => x.id === weeklyCharts.coldestBoost!.trackId); return t ? (
              <button type="button" onClick={() => onPlay(t)} aria-label={currentId === t.id && playing ? tr("Pause {a}", { a: t.title }) : tr("Play {a} by {b}", { a: t.title, b: t.artistName })} className="inline-flex min-h-11 items-center gap-1 py-1 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2">
                {currentId === t.id && playing ? <Pause size={15} /> : <Play size={15} className="ml-0.5" />} {currentId === t.id && playing ? tr("Pause") : tr("Play")}
              </button>
            ) : null; })()}
            <button type="button" onClick={() => onOpenTrack(weeklyCharts.coldestBoost!.trackId)} className="inline-flex min-h-11 items-center gap-1 py-1 text-sm font-bold text-[var(--accent)]">
              <MessageCircle size={15} /> {tr("Show love — comment")}
            </button>
            {(() => { const a = artists.find((x) => x.id === weeklyCharts.coldestBoost!.artistId); return a && viewerArtistId !== a.id ? (
              <FollowButton artist={a} listenerName={listenerName} voterKey={voterKey} onListenerNameChange={onListenerNameChange} compact signedIn={signedIn} onGoSignup={onGoSignup} onNeedLogin={onNeedLogin} />
            ) : null; })()}
          </p>
        </div>
      )}
      <div className="mt-4 grid gap-x-8 gap-y-6 sm:grid-cols-2">
        <div>
          <h4 className="font-display flex items-center gap-2 text-sm"><Flame size={16} className="text-[var(--accent)]" /> {tr("HOTTEST THIS WEEK")}</h4>
          {weeklyCharts.hottest.length === 0 ? (
            <p className="mt-2 text-sm text-[var(--dim)]">{tr("No fire ratings yet this week.")}</p>
          ) : (
            <ol className="mt-2 space-y-1">
              {weeklyCharts.hottest.map((e, i) => (
                <li key={e.trackId} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 border-t py-1 text-sm">
                  <span className="font-display text-base text-[var(--accent)]">#{i + 1}</span>
                  <span className="min-w-0 break-words py-1 font-semibold">{e.title}</span>
                  {(() => { const t = tracks.find((x) => x.id === e.trackId); return t ? (
                    <button type="button" onClick={() => onPlay(t)} aria-label={currentId === t.id && playing ? tr("Pause {a}", { a: e.title }) : tr("Play {a} by {b}", { a: e.title, b: e.artistName })} className="inline-flex min-h-11 items-center gap-1 py-1 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2">
                      {currentId === t.id && playing ? <Pause size={15} /> : <Play size={15} className="ml-0.5" />} {currentId === t.id && playing ? tr("Pause") : tr("Play")}
                    </button>
                  ) : null; })()}
                  <button type="button" onClick={() => onOpenArtist(e.artistId)} aria-label={tr("Open {a}'s profile", { a: e.artistName })} className="min-h-11 break-words py-1 text-left text-sm font-semibold text-[var(--accent)]">{e.artistName}</button>
                  <span className="text-xs text-[var(--dim)]">{countLabel(e.fire, "{a} fire", "{a} fire", { a: e.fire })}</span>
                </li>
              ))}
            </ol>
          )}
        </div>
        <div>
          <h4 className="font-display flex items-center gap-2 text-sm"><Snowflake size={16} className="text-[#8fd0ff]" /> {tr("COLDEST THIS WEEK")}</h4>
          {weeklyCharts.coldest.length === 0 ? (
            <p className="mt-2 text-sm text-[var(--dim)]">{tr("No cold ratings yet this week.")}</p>
          ) : (
            <>
              <ol className="mt-2 space-y-1">
                {weeklyCharts.coldest.map((e, i) => (
                  <li key={e.trackId} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 border-t py-1 text-sm">
                    <span className="font-display text-base text-[#8fd0ff]">#{i + 1}</span>
                    <span className="min-w-0 break-words py-1 font-semibold">{e.title}</span>
                    {(() => { const t = tracks.find((x) => x.id === e.trackId); return t ? (
                      <button type="button" onClick={() => onPlay(t)} aria-label={currentId === t.id && playing ? tr("Pause {a}", { a: e.title }) : tr("Play {a} by {b}", { a: e.title, b: e.artistName })} className="inline-flex min-h-11 items-center gap-1 py-1 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2">
                        {currentId === t.id && playing ? <Pause size={15} /> : <Play size={15} className="ml-0.5" />} {currentId === t.id && playing ? tr("Pause") : tr("Play")}
                      </button>
                    ) : null; })()}
                    <button type="button" onClick={() => onOpenArtist(e.artistId)} aria-label={tr("Open {a}'s profile", { a: e.artistName })} className="min-h-11 break-words py-1 text-left text-sm font-semibold text-[var(--accent)]">{e.artistName}</button>
                    <span className="text-xs text-[var(--dim)]">{countLabel(e.cold, "{a} cold", "{a} cold", { a: e.cold })}</span>
                  </li>
                ))}
              </ol>
              <p className="mt-2 max-w-2xl text-sm text-[#cfcfd4]">{tr("Coldest still gets praise and glory here — boosted in every host queue for 24 hours when the week ends. Always show love.")}</p>
            </>
          )}
        </div>
      </div>

      <ThinSection title={tr("WINNERS CIRCLE")} icon={<Crown size={18} className="text-[var(--accent)]" />}>
      <ul className="grid gap-x-8 sm:grid-cols-2">
        {GENRES.map((genre) => {
          const battle = ordered.find((b) => b.genre === genre);
          const champ = battle?.champion ?? null;
          const champTrack = champ ? tracks.find((t) => t.id === champ.trackId) : undefined;
          return (
            <li key={genre} className="border-t py-2.5">
              <p className="text-xs font-bold uppercase tracking-wide text-[var(--dim)]">{tr(genre)}</p>
              {champ ? (
                <p className="mt-0.5 flex flex-wrap items-baseline gap-x-2 text-sm">
                  <Crown size={14} className="shrink-0 self-center text-[var(--accent)]" />
                  <span className="break-words py-1 font-bold">{champ.trackTitle}</span>
                  {champTrack ? (
                    <button type="button" onClick={() => onPlay(champTrack)} aria-label={currentId === champTrack.id && playing ? tr("Pause {a}", { a: champ.trackTitle }) : tr("Play {a} by {b}", { a: champ.trackTitle, b: champ.trackArtistName })} className="inline-flex min-h-11 items-center gap-1 py-1 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2">
                      {currentId === champTrack.id && playing ? <Pause size={15} /> : <Play size={15} className="ml-0.5" />} {currentId === champTrack.id && playing ? tr("Pause") : tr("Play")}
                    </button>
                  ) : (
                    <span className="py-1 text-xs text-[var(--dim)]">{tr("Song no longer on the platform")}</span>
                  )}
                  <span className="text-xs text-[var(--dim)]">{tr("by")}</span>
                  {champTrack ? (
                    <button type="button" onClick={() => onOpenArtist(champTrack.artistId)} className="min-h-11 py-1 text-left text-sm font-semibold text-[var(--accent)]">{champ.trackArtistName}</button>
                  ) : (
                    <span className="text-sm font-semibold">{champ.trackArtistName}</span>
                  )}
                  {battle && battle.championStreak >= 1 && (
                    <span className="inline-flex items-center gap-0.5 text-[11px] font-bold text-[var(--accent)]"><Flame size={10} /> {countLabel(battle.championStreak, "{a} straight win", "{a} straight wins", { a: battle.championStreak.toLocaleString(currentLocale()) })}</span>
                  )}
                </p>
              ) : (
                <p className="mt-0.5 py-1 text-sm text-[var(--dim)]">{(() => { const inCat = tracks.filter((t) => !t.profileOnly && (t.genre || "Other") === genre); const opted = inCat.filter((t) => t.battleOptIn).length; return inCat.length > 0 ? countLabel(inCat.length, "Crown open — {a} song here, {b} with battles on.", "Crown open — {a} songs here, {b} with battles on.", { a: inCat.length, b: opted }) : tr("Crown open"); })()}</p>
              )}
            </li>
          );
        })}
      </ul>
      </ThinSection>

      {latestCrown && (
        <LatestCrownLine
          crown={latestCrown}
          track={tracks.find((t) => t.id === latestCrown.trackId) ?? null}
          isCurrent={currentId === latestCrown.trackId}
          playing={playing}
          onPlay={onPlay}
          onSeeArtist={onOpenArtist}
        />
      )}

      <ThinSection title={tr("CROWN BOARD")} icon={<Crown size={18} className="text-[var(--accent)]" />}>
      {crowns.length === 0 ? (
        <p className="mt-3 text-sm text-[var(--dim)]">{tr("No crowns won yet — this board keeps the crowns songs take in battle. The first song to")} {voteGoal.toLocaleString(currentLocale())} {tr("votes in a matchup wins one and opens this board. Until a challenger takes it, each category's sitting champion wears the crown on their profile.")}</p>
      ) : (
        <ol className="mt-3 space-y-2">
          {crowns.map((c) => {
            const crownTrack = c.winnerTrackId != null ? tracks.find((t) => t.id === c.winnerTrackId) : undefined;
            return (
              <li key={c.id} className="border-t py-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="text-sm">
                    <Crown size={13} className="mr-1 inline text-[var(--accent)]" />
                    <span className="font-bold">{c.winnerTitle}</span>
                    <span className="text-[var(--dim)]"> · {c.winnerArtistName}</span>
                    <span className="mx-1.5 text-[var(--dim)]">{tr("beat")}</span>
                    <span className="font-semibold">{c.loserTitle}</span>
                    <span className="text-[var(--dim)]"> · {c.loserArtistName}</span>
                    {crownTrack && (
                      <button type="button" onClick={() => onPlay(crownTrack)} aria-label={currentId === crownTrack.id && playing ? tr("Pause {a}", { a: c.winnerTitle }) : tr("Play {a} by {b}", { a: c.winnerTitle, b: c.winnerArtistName })} className="ml-2 inline-flex min-h-11 items-center gap-1 py-1 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2">
                        {currentId === crownTrack.id && playing ? <Pause size={15} /> : <Play size={15} className="ml-0.5" />} {currentId === crownTrack.id && playing ? tr("Pause") : tr("Play")}
                      </button>
                    )}
                  </p>
                  <span className="font-display shrink-0 text-sm">{c.winnerVotes.toLocaleString(currentLocale())} – {c.loserVotes.toLocaleString(currentLocale())}</span>
                </div>
                <p className="mt-1 text-xs text-[var(--dim)]">
                  {tr(c.genre)} · {tr("Crowned")} {new Date(c.crownedAt).toLocaleDateString(currentLocale(), { month: "short", day: "numeric", year: "numeric" })}
                </p>
                {c.calledIt.length > 0 && (
                  <p className="mt-1 text-xs text-[#cfcfd4]"><span className="font-bold text-[var(--accent)]">{tr("Called it:")}</span> {c.calledIt.join(", ")}</p>
                )}
              </li>
            );
          })}
        </ol>
      )}
      </ThinSection>

      <div className="mt-6">
        {ordered.map((b) => (
          <BattleListRow
            key={b.id}
            battle={b}
            voteGoal={voteGoal}
            tracks={tracks}
            expanded={expandedBattleId === b.id}
            onToggle={() => setExpandedBattleId((cur) => (cur === b.id ? null : b.id))}
            viewerArtistId={viewerArtistId}
            guest={!signedIn}
            voterKey={voterKey}
            currentId={currentId}
            playing={playing}
            onPlay={onPlay}
          />
        ))}
      </div>

      {ordered.length === 0 && (
        <div className="mt-6 py-8 text-center">
          <Swords size={28} className="mx-auto text-[var(--dim)]" />
          <p className="mt-3 text-sm text-[var(--dim)]">{tr("No battles yet.")}</p>
          <button type="button" onClick={onGoListen} className="mt-2 min-h-11 px-4 py-2 text-sm font-bold text-[var(--accent)]">{tr("Go to Home")}</button>
        </div>
      )}

      <ThinSection id="category-charts" title={tr("CATEGORY CHARTS")} icon={<BarChart3 size={18} className="text-[var(--accent)]" />}>
      <div className="grid gap-x-8 gap-y-6 sm:grid-cols-2">
        {categoryCharts.map(({ genre, top }) => (
          <div key={genre}>
            <h4 className="text-xs font-bold uppercase tracking-wider text-[var(--dim)]">{tr(genre)}</h4>
            {top.length === 0 ? (
              <p className="mt-2 text-sm text-[var(--dim)]">{tr("No songs in this category yet.")}</p>
            ) : (
              <ol className="mt-2 space-y-1">
                {top.map((t, i) => (
                  <li key={t.id} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 py-1 text-sm">
                    <span className="font-display text-base text-[var(--accent)]">#{i + 1}</span>
                    <span className="min-w-0 break-words py-1 font-semibold">{t.title}</span>
                    <button type="button" onClick={() => onPlay(t)} aria-label={currentId === t.id && playing ? tr("Pause {a}", { a: t.title }) : tr("Play {a} by {b}", { a: t.title, b: t.artistName })} className="inline-flex min-h-11 items-center gap-1 py-1 text-sm font-bold text-[var(--accent)] underline underline-offset-4 decoration-2">
                      {currentId === t.id && playing ? <Pause size={15} /> : <Play size={15} className="ml-0.5" />} {currentId === t.id && playing ? tr("Pause") : tr("Play")}
                    </button>
                    <button type="button" onClick={() => onOpenArtist(t.artistId)} aria-label={tr("Open {a}'s profile", { a: t.artistName })} className="min-h-11 break-words py-1 text-left text-sm font-semibold text-[var(--accent)]">{t.artistName}</button>
                    <span className="text-xs text-[var(--dim)]">{countLabel(t.plays, "{a} play", "{a} plays", { a: t.plays.toLocaleString(currentLocale()) })}</span>
                  </li>
                ))}
              </ol>
            )}
          </div>
        ))}
      </div>
      </ThinSection>

      <ThinSection title={tr("BATTLE HISTORY")} icon={<Trophy size={18} className="text-[var(--accent)]" />}>
      {results.length === 0 ? (
        <p className="mt-3 text-sm text-[var(--dim)]">{tr("No battle has been decided yet — the first song to")} {voteGoal.toLocaleString(currentLocale())} {tr("votes in any category makes history here.")}</p>
      ) : (
        <ol className="mt-3 space-y-2">
          {results.map((r) => (
            <li key={r.id} className="border-t py-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                {r.outcome === "withdrawn" ? (
                  <p className="text-sm">
                    <span className="font-bold">{r.loserTitle}</span>
                    <span className="text-[var(--dim)]"> · {r.loserArtistName}</span>
                    <span className="mx-1.5 text-[var(--dim)]">{tr("was removed from the battle — matchup ended, no winner")}</span>
                  </p>
                ) : (
                  <p className="text-sm">
                    <Crown size={13} className="mr-1 inline text-[var(--accent)]" />
                    <span className="font-bold">{r.winnerTitle}</span>
                    <span className="text-[var(--dim)]"> · {r.winnerArtistName}</span>
                    <span className="mx-1.5 text-[var(--dim)]">{tr("beat")}</span>
                    <span className="font-semibold">{r.loserTitle}</span>
                    <span className="text-[var(--dim)]"> · {r.loserArtistName}</span>
                  </p>
                )}
                <span className="font-display shrink-0 text-sm">
                  {r.outcome === "withdrawn"
                    ? r.winnerTitle
                      ? countLabel(r.loserVotes, "{a} – {b} vote in", "{a} – {b} votes in", { a: r.winnerVotes.toLocaleString(currentLocale()), b: r.loserVotes.toLocaleString(currentLocale()) })
                      : countLabel(r.loserVotes, "{a} vote in", "{a} votes in", { a: r.loserVotes.toLocaleString(currentLocale()) })
                    : `${r.winnerVotes.toLocaleString(currentLocale())} – ${r.loserVotes.toLocaleString(currentLocale())}`}
                </span>
              </div>
              <p className="mt-1 text-xs text-[var(--dim)]">
                {tr(r.genre)} · {new Date(r.createdAt).toLocaleDateString(currentLocale(), { month: "short", day: "numeric", year: "numeric" })}
              </p>
              {r.outcome !== "withdrawn" && r.calledIt.length > 0 && (
                <p className="mt-1 text-xs text-[#cfcfd4]"><span className="font-bold text-[var(--accent)]">{tr("Called it:")}</span> {r.calledIt.join(", ")}</p>
              )}
            </li>
          ))}
        </ol>
      )}
      </ThinSection>
      {/* Bottom clearance for the page's last headings: hit-testing at
          540px proved the fixed bottom player is the only element that
          ever intercepts taps on CATEGORY CHARTS / BATTLE HISTORY (its
          seek row, title and controls win elementFromPoint whenever a
          heading sits in the player's band). This spacer — one player
          height plus a margin, and nothing when no track is loaded —
          sits below the last section so both headings' resting
          position at the bottom of the page is a full player height
          clear of the player's top edge, not just barely above it. */}
      <div aria-hidden="true" className="h-[calc(var(--player-h,0px)+2rem)]" />
    </section>
  );
}
