import { useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SafeAreaTopScrim } from "./sdk/safeArea";
import { fileToBase64 } from "./sdk/fileEncoding";
import { FIELDS } from "./sdk/fields.generated";
import {
ArrowDown,
ArrowUp,
Award,
BadgeDollarSign,
BarChart3,
Bell,
Bookmark,
BookmarkCheck,
Bot,
Camera,
Check,
Crown,
Disc3,
ExternalLink,
Eye,
EyeOff,
Flag,
Flame,
Globe,
Headphones,
Heart,
ImagePlus,
Library,
ListMusic,
ListOrdered,
ListPlus,
LogIn,
LogOut,
Medal,
MessageCircle,
Mic2,
Pause,
Pencil,
Play,
Plus,
Radio,
RadioTower,
Send,
Share2,
ShieldAlert,
ShoppingBag,
SkipBack,
SkipForward,
Sparkles,
Square,
Star,

Swords,
Download,
Package,
ThumbsUp,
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
import burningSkyline from "./assets/burning-skyline.webp";
import wmLogoMini from "./assets/wm-logo-mini.jpg";
import defaultCover from "./assets/default-cover.webp";
import defaultAvatar from "./assets/default-avatar.webp";

type Platform = ApiResponse<typeof api, "getPlatform">;
type Viewer = NonNullable<Platform["viewer"]>;
type Artist = Platform["artists"][number];
type Track = Platform["tracks"][number];
type Tip = Platform["tips"][number];
type Report = Platform["reports"][number];
type HostSub = Platform["hostSubscriptions"][number];
type TrackComment = Platform["comments"][number];
type Follow = Platform["follows"][number];
type ShopProduct = Platform["shopProducts"][number];
type ShopOrder = Platform["shopOrders"][number];
type LiveSession = Platform["liveSessions"][number];
type OfflineSubmission = Platform["offlineSubmissions"][number];
type SongRequest = Platform["songRequests"][number];
type Battle = Platform["battles"][number];
type BattleSide = NonNullable<Battle["champion"]>;
type BattleResult = Platform["battleResults"][number];
type Playlist = Platform["playlists"][number];
type LibrarySave = Platform["librarySaves"][number];
type QueueItem = Platform["queueItems"][number];
type Charts = Platform["charts"];
type TrackChart = Charts["topTracksByPlays"][number];
type ArtistChart = Charts["topArtistsByPlays"][number];
type HostChart = Charts["topHostsByBoostEarnings"][number];
type ListenerChart = Charts["topListenersOverall"][number];
type Badge = Artist["badges"][number];
type ListenerProfile = Platform["listenerProfiles"][number];
type ReactionType = "fire" | "love" | "hype" | "respect";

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

function startOfTodayUtc(): Date {
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  return d;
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
  const accepting = !!session || host.acceptOfflineSubmissions;
  let limitReached = false;
  let limitReason: string | null = null;
  if (host.maxSubmissions != null && queueCount >= host.maxSubmissions) {
    limitReached = true;
    limitReason = `This station's submission queue is full — the host caps it at ${host.maxSubmissions} submission${host.maxSubmissions === 1 ? "" : "s"}.`;
  } else if (host.maxSubmissionsPerListenerPerDay != null && myToday >= host.maxSubmissionsPerListenerPerDay) {
    limitReached = true;
    limitReason = `You've already sent ${host.maxSubmissionsPerListenerPerDay} submission${host.maxSubmissionsPerListenerPerDay === 1 ? "" : "s"} to this station today — try again tomorrow.`;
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
  return REPORT_REASONS.find((r) => r.value === reason)?.label ?? reason;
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

const GENRES = ["Hip-Hop / Rap", "R&B", "Rock", "Pop", "Country", "Electronic", "Other"];
const TIP_PRESETS = [100, 300, 500, 1000, 2000];

function money(cents: number): string {
  return (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });
}

function fmtTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return "0:00";
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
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

// Sign up / log in for artists and hosts. Listening stays free — an account
// is only for running a profile, uploads, shop, and a station. The session
// lives in an HttpOnly cookie set by /auth/*, so the client just calls those
// endpoints and refreshes the platform data to pick up the viewer.
function AuthModal({ mode, onClose, onModeChange }: {
  mode: "login" | "signup";
  onClose: () => void;
  onModeChange: (mode: "login" | "signup") => void;
}) {
  const queryClient = useQueryClient();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [displayName, setDisplayName] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!email.trim() || !email.includes("@")) { setError("Enter a valid email address."); return; }
    if (password.length < 8) { setError("Password needs at least 8 characters."); return; }
    if (mode === "signup" && !displayName.trim()) { setError("Enter your artist name — that's the name on your profile."); return; }
    setError("");
    setBusy(true);
    try {
      const res = await fetch(`./auth/${mode}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(
          mode === "signup"
            ? { email: email.trim(), password, displayName: displayName.trim() }
            : { email: email.trim(), password },
        ),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: unknown };
      if (!res.ok) throw new Error(typeof body.error === "string" ? body.error : "That didn't go through — try again.");
      await queryClient.invalidateQueries({ queryKey: ["platform"] });
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "That didn't go through — try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/70 sm:items-center" role="dialog" aria-modal="true" aria-label={mode === "signup" ? "Sign up" : "Log in"}>
      <div className="w-full max-w-md rounded-t-2xl bg-[var(--surface)] p-5 pb-safe sm:rounded-2xl">
        <div className="flex items-start justify-between">
          <div>
            <h3 className="font-display text-lg">{mode === "signup" ? "SIGN UP — ARTISTS & HOSTS" : "LOG IN"}</h3>
            <p className="text-sm text-[var(--dim)]">
              {mode === "signup"
                ? "One account per artist. Listening stays free — this is only for running your profile, uploads, shop, and station."
                : "Welcome back — your profile, uploads, and station are waiting."}
            </p>
          </div>
          <button type="button" aria-label="Close" onClick={onClose} className="p-2 text-[var(--dim)]">
            <X size={20} />
          </button>
        </div>
        <form onSubmit={submit} className="mt-4 space-y-3">
          <div>
            <label htmlFor="auth-email" className="text-sm font-medium">Email</label>
            <input id="auth-email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@email.com" className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]" />
          </div>
          {mode === "signup" && (
            <div>
              <label htmlFor="auth-name" className="text-sm font-medium">Artist name</label>
              <input id="auth-name" type="text" autoComplete="nickname" value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder="White Majik" maxLength={80} className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]" />
              <p className="mt-1 text-xs text-[var(--dim)]">This is the name on your artist profile — use the same name if you already have a profile here.</p>
            </div>
          )}
          <div>
            <label htmlFor="auth-password" className="text-sm font-medium">Password</label>
            <div className="relative mt-1">
              <input id="auth-password" type={showPassword ? "text" : "password"} autoComplete={mode === "signup" ? "new-password" : "current-password"} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="At least 8 characters" className="w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 pr-11 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]" />
              <button type="button" onClick={() => setShowPassword((v) => !v)} aria-label={showPassword ? "Hide password" : "Show password"} aria-pressed={showPassword} className="absolute right-1 top-1/2 -translate-y-1/2 rounded p-2 text-[var(--dim)] hover:text-[var(--text)]">
                {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
          </div>
          {error && <p role="alert" className="text-sm text-[var(--accent)]">{error}</p>}
          <button type="submit" disabled={busy} className="inline-flex w-full items-center justify-center gap-2 rounded-[var(--radius)] bg-[var(--accent)] px-4 py-2.5 font-bold text-[var(--on-accent)] disabled:opacity-50">
            {mode === "signup" ? <UserPlus size={17} /> : <LogIn size={17} />} {busy ? "Hold on…" : mode === "signup" ? "Create my account" : "Log in"}
          </button>
        </form>
        <p className="mt-3 text-center text-sm text-[var(--dim)]">
          {mode === "signup" ? (
            <>Already have an account? <button type="button" onClick={() => onModeChange("login")} className="font-bold text-[var(--accent)]">Log in</button></>
          ) : (
            <>New here? <button type="button" onClick={() => onModeChange("signup")} className="font-bold text-[var(--accent)]">Sign up</button></>
          )}
        </p>
      </div>
    </div>
  );
}

export function App() {
  const queryClient = useQueryClient();
  const platform = useQuery({ queryKey: ["platform"], queryFn: () => api.getPlatform({}) });
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["platform"] });

  const [tab, setTab] = useState<"listen" | "library" | "profile" | "charts" | "battles" | "community" | "live">("listen");
  const [profileArtistId, setProfileArtistId] = useState<number | null>(null);
  const [profileReturnTab, setProfileReturnTab] = useState<"listen" | "library" | "charts" | "battles" | "community" | "live">("listen");
  const [tunedSessionId, setTunedSessionId] = useState<number | null>(null);
  const [listenerName, setListenerName] = useState<string>(() => {
    try { return localStorage.getItem("mp-listener-name") ?? ""; } catch { return ""; }
  });
  const [menuOpen, setMenuOpen] = useState(false);
  const [bellOpen, setBellOpen] = useState(false);
  const feedRef = useRef<HTMLElement | null>(null);
  const saveListenerName = (name: string) => {
    setListenerName(name);
    try { localStorage.setItem("mp-listener-name", name); } catch { /* private mode */ }
  };

  const [currentId, setCurrentId] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const countedRef = useRef<number | null>(null);

  const [tipTarget, setTipTarget] = useState<{ artist: Artist; track: Track | null } | null>(null);
  const [boostTarget, setBoostTarget] = useState<Track | null>(null);
  const [reportTarget, setReportTarget] = useState<Track | null>(null);
  const [buyTarget, setBuyTarget] = useState<ShopProduct | null>(null);
  const [playlistTarget, setPlaylistTarget] = useState<Track | null>(null);
  const [liked, setLiked] = useState<Set<number>>(new Set());

  const recordPlay = useMutation({ mutationFn: (trackId: number) => api.recordPlay({ trackId }), onError: () => {}, onSettled: invalidate });
  const like = useMutation({
    mutationFn: (trackId: number) => api.likeTrack({ trackId }),
    onError: () => {},
    onSettled: invalidate,
  });

  const data = platform.data;
  const tracks = useMemo(() => data?.tracks ?? [], [data]);

  // The logged-in artist/host account, or null when browsing logged out.
  // Listening stays free — this only gates artist/host actions.
  const viewer = data?.viewer ?? null;

  // Profiles are the home for artist/host tools: opening a profile shows
  // that artist's page, and the artist's own uploads, shop, host controls
  // and stats all live there.
  const openProfile = (artistId: number) => {
    setProfileReturnTab(tab === "profile" ? profileReturnTab : tab);
    setProfileArtistId(artistId);
    setTab("profile");
  };
  const openMyProfile = () => {
    if (viewer?.artistId != null) openProfile(viewer.artistId);
    else {
      setProfileReturnTab(tab === "profile" ? profileReturnTab : tab);
      setProfileArtistId(null);
      setTab("profile");
    }
  };
  const closeProfile = () => setTab(profileReturnTab);
  const [authOpen, setAuthOpen] = useState<null | "login" | "signup">(null);
  const logOut = async () => {
    try { await fetch("./auth/logout", { method: "POST" }); } catch { /* already out */ }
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
    return data.reports.filter((r) => r.status === "pending").length;
  }, [data, viewer]);
  const viewerAvatar = viewer ? (data?.artists.find((a) => a.id === viewer.artistId)?.avatarUrl ?? defaultAvatar) : defaultAvatar;
  const liveArtists = useMemo(() => (data?.artists ?? []).filter((a) => a.isLive), [data]);

  // "Submit a track" goes to the Live tab, tuned to the first live session
  // when one is on air.
  const goSubmitTrack = () => {
    const firstLive = data?.liveSessions[0] ?? null;
    if (firstLive) setTunedSessionId(firstLive.id);
    setTab("live");
  };

  // Per-artist totals for the Home feed rail — likes summed off the
  // artist's tracks, comments counted off those tracks.
  const artistTotals = useMemo(() => {
    const map = new Map<number, { likes: number; comments: number }>();
    for (const a of data?.artists ?? []) map.set(a.id, { likes: 0, comments: 0 });
    for (const t of tracks) {
      const entry = map.get(t.artistId);
      if (entry) entry.likes += t.likes;
    }
    const trackArtist = new Map(tracks.map((t) => [t.id, t.artistId]));
    for (const c of data?.comments ?? []) {
      const artistId = trackArtist.get(c.trackId);
      const entry = artistId != null ? map.get(artistId) : undefined;
      if (entry) entry.comments += 1;
    }
    return map;
  }, [data, tracks]);
  // The player walks public tracks for Next/Previous. Songs live on
  // profiles — profile-only songs play from their artist's profile.
  const visibleTracks = useMemo(() => tracks.filter((t) => !t.profileOnly), [tracks]);

  const currentTrack = tracks.find((t) => t.id === currentId) ?? null;

  const myNameKey = listenerName.trim().toLowerCase();
  const myPlaylists = useMemo(() => (data?.playlists ?? []).filter((p) => p.ownerName.trim().toLowerCase() === myNameKey && myNameKey.length > 0), [data, myNameKey]);
  const mySaves = useMemo(() => (data?.librarySaves ?? []).filter((s) => s.listenerName.trim().toLowerCase() === myNameKey && myNameKey.length > 0), [data, myNameKey]);
  const mySavedTrackIds = useMemo(() => new Set(mySaves.map((s) => s.trackId)), [mySaves]);
  const myQueue = useMemo(() => (data?.queueItems ?? []).filter((q) => q.listenerName.trim().toLowerCase() === myNameKey && myNameKey.length > 0).sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id), [data, myNameKey]);

  const removeQueueItemMut = useMutation({ mutationFn: (id: number) => api.removeFromQueue({ id }), onError: () => {}, onSettled: invalidate });

  const playTrack = (track: Track) => {
    const audio = audioRef.current;
    if (!audio) return;
    if (currentId === track.id) {
      if (playing) {
        audio.pause();
      } else {
        void audio.play();
      }
      return;
    }
    setCurrentId(track.id);
    setCurrentTime(0);
    if (track.audioUrl) {
      audio.src = track.audioUrl;
      void audio.play();
    }
    if (countedRef.current !== track.id) {
      countedRef.current = track.id;
      recordPlay.mutate(track.id);
    }
  };

  const step = (dir: 1 | -1) => {
    // Up Next queue wins on Next: play the first queued track and take it out of the queue.
    if (dir === 1 && myQueue.length > 0) {
      const head = myQueue[0]!;
      const queuedTrack = tracks.find((t) => t.id === head.trackId);
      if (queuedTrack && queuedTrack.id !== currentId) {
        removeQueueItemMut.mutate(head.id);
        countedRef.current = null;
        playTrack(queuedTrack);
        return;
      }
      if (queuedTrack && queuedTrack.id === currentId && myQueue.length > 1) {
        const second = myQueue[1]!;
        const secondTrack = tracks.find((t) => t.id === second.trackId);
        if (secondTrack) {
          removeQueueItemMut.mutate(second.id);
          countedRef.current = null;
          playTrack(secondTrack);
          return;
        }
      }
    }
    if (visibleTracks.length === 0) return;
    const idx = visibleTracks.findIndex((t) => t.id === currentId);
    const next = visibleTracks[(idx + dir + visibleTracks.length) % visibleTracks.length];
    if (next) {
      countedRef.current = null;
      playTrack(next);
    }
  };

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    const onPlay = () => setPlaying(true);
    const onPause = () => setPlaying(false);
    const onTime = () => setCurrentTime(audio.currentTime);
    const onMeta = () => setDuration(audio.duration || 0);
    const onEnd = () => step(1);
    audio.addEventListener("play", onPlay);
    audio.addEventListener("pause", onPause);
    audio.addEventListener("timeupdate", onTime);
    audio.addEventListener("loadedmetadata", onMeta);
    audio.addEventListener("ended", onEnd);
    return () => {
      audio.removeEventListener("play", onPlay);
      audio.removeEventListener("pause", onPause);
      audio.removeEventListener("timeupdate", onTime);
      audio.removeEventListener("loadedmetadata", onMeta);
      audio.removeEventListener("ended", onEnd);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visibleTracks, currentId, myQueue, tracks]);

  return (
    <div className="min-h-screen font-[family-name:var(--font-body)] text-[var(--text)]">
      <SafeAreaTopScrim backgroundColor="var(--bg)" />
      <audio ref={audioRef} preload="metadata" className="hidden" />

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
          avatar, a wide Submit-a-track pill, then the segmented tab bar. */}
      <div className="sticky top-0 z-30 border-b border-[var(--border)] bg-[#140a20f5] shadow-[0_10px_36px_rgba(185,103,255,0.16)] backdrop-blur">
        {/* Row 1: logo, wordmark, live now, notifications, menu */}
        <div className="mx-auto flex max-w-5xl items-center gap-2 px-3 pt-2.5 sm:px-6">
          <button type="button" onClick={() => setTab("listen")} aria-label="The Majik Room — home" className="flex min-w-0 shrink-0 items-center gap-2">
            <img src={wmLogoMini} alt="" className="h-10 w-10 shrink-0 rounded-full object-cover ring-2 ring-[var(--accent)]" />
            <span className="font-display truncate text-base leading-none sm:text-lg">THE MAJIK ROOM</span>
          </button>
          <div className="ml-auto flex shrink-0 items-center gap-2">
            {data && data.stats.liveNowCount > 0 && (
              <button type="button" onClick={() => setTab("live")} className="inline-flex items-center gap-1.5 rounded-full bg-[#e8112d] px-3 py-2 text-xs font-bold text-white">
                <span className="relative flex h-2 w-2">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-300 opacity-75" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-400" />
                </span>
                LIVE NOW
                <span className="rounded-full bg-black/30 px-1.5 text-[10px]">{data.stats.liveNowCount}</span>
              </button>
            )}
            <div className="relative">
              <button type="button" onClick={() => { setBellOpen((v) => !v); setMenuOpen(false); }} aria-label="Notifications" className="relative flex h-10 w-10 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--surface)]">
                <Bell size={18} />
                {founderPending > 0 && (
                  <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-[#e8112d] px-1 text-[10px] font-bold text-white">{founderPending}</span>
                )}
              </button>
              {bellOpen && (
                <div className="absolute right-0 top-full z-40 mt-2 w-80 max-w-[85vw] rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-3 shadow-2xl">
                  <p className="font-display text-sm">NOTIFICATIONS</p>
                  {liveArtists.length > 0 ? (
                    <ul className="mt-2 space-y-2">
                      {liveArtists.map((a) => {
                        const session = data?.liveSessions.find((s) => s.hostArtistId === a.id);
                        return (
                          <li key={a.id} className="flex items-center gap-2">
                            <img src={a.avatarUrl ?? defaultAvatar} alt="" className="h-8 w-8 shrink-0 rounded-full object-cover" />
                            <span className="min-w-0 flex-1 truncate text-sm font-semibold">{a.stationName || a.name} · live now</span>
                            {session && (
                              <button type="button" onClick={() => { setTunedSessionId(session.id); setBellOpen(false); setTab("live"); }} className="shrink-0 rounded-full bg-[#e8112d] px-3 py-1.5 text-xs font-bold text-white">
                                Tune in
                              </button>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  ) : (
                    <p className="mt-2 text-sm text-[var(--dim)]">No stations live right now.</p>
                  )}
                  {founderPending > 0 && (
                    <button type="button" onClick={() => { setBellOpen(false); openMyProfile(); }} className="mt-3 w-full rounded-[var(--radius)] border border-[var(--border)] px-3 py-2 text-left text-sm font-semibold">
                      <Flag size={14} className="mr-1 inline text-[var(--accent)]" /> {founderPending} track{founderPending === 1 ? "" : "s"} waiting for review — open your profile
                    </button>
                  )}
                </div>
              )}
            </div>
            <button type="button" onClick={() => { setMenuOpen((v) => !v); setBellOpen(false); }} aria-label="Open menu" className="h-10 w-10 shrink-0 overflow-hidden rounded-full ring-2 ring-[var(--accent)]">
              <img src={viewerAvatar} alt="" className="h-full w-full object-cover" />
            </button>
          </div>
        </div>
        {/* Row 2: submit a track */}
        <div className="mx-auto max-w-5xl px-3 pt-2 sm:px-6">
          <button type="button" onClick={goSubmitTrack} className="flex w-full items-center justify-center gap-2 rounded-full bg-[var(--accent)] px-4 py-2.5 text-sm font-bold text-[var(--on-accent)]">
            <Send size={16} /> Submit a track
          </button>
        </div>
        {/* Row 3: segmented pill tab bar */}
        <nav aria-label="Platform sections" className="mx-auto max-w-5xl px-3 py-2 sm:px-6">
          <div className="flex gap-0.5 overflow-x-auto rounded-full border border-[var(--border)] bg-[var(--surface)] p-1">
            <TabButton active={tab === "listen"} onClick={() => setTab("listen")} icon={<ListMusic size={16} />} label="Home" />
            <TabButton active={tab === "library"} onClick={() => setTab("library")} icon={<Library size={16} />} label="Library" badge={myQueue.length} badgeLabel={`${myQueue.length} tracks in your queue`} />
            <TabButton active={tab === "profile"} onClick={openMyProfile} icon={<User size={16} />} label="Profile" />
            <TabButton active={tab === "charts"} onClick={() => setTab("charts")} icon={<BarChart3 size={16} />} label="Charts" />
            <TabButton active={tab === "battles"} onClick={() => setTab("battles")} icon={<Swords size={16} />} label="Battles" badge={data?.stats.activeBattleCount ?? 0} badgeLabel={`${data?.stats.activeBattleCount ?? 0} battles live now`} />
            <TabButton active={tab === "community"} onClick={() => setTab("community")} icon={<MessageCircle size={16} />} label="Community" />
            <TabButton active={tab === "live"} onClick={() => setTab("live")} icon={<RadioTower size={16} />} label="Live" badge={data?.stats.liveNowCount ?? 0} badgeLabel={`${data?.stats.liveNowCount ?? 0} stations live now`} />
          </div>
        </nav>
      </div>


      {tab === "listen" && (
        <section aria-label="Welcome to The Majik Room" className="relative overflow-hidden border-b-2 border-[var(--gold)]/50">
          <img src={burningSkyline} alt="" className="absolute inset-0 h-full w-full object-cover" />
          <div className="absolute inset-0 bg-gradient-to-t from-[#08050e] via-[#08050e59] to-[#08050e26]" />
          <div className="absolute inset-0 bg-gradient-to-r from-[#08050eb8] via-transparent to-[#08050e8c]" />
          <div className="hero-copy-shadow relative mx-auto flex min-h-[82vh] max-w-5xl flex-col items-center justify-center px-4 py-10 text-center">
            <p className="text-xs font-bold uppercase tracking-[0.25em] text-[var(--gold)]">Majik Made Entertainment</p>
            <h1 className="font-display fire-title mt-2 text-[1.9rem] leading-[0.95] min-[420px]:text-4xl sm:text-5xl">
              YOUR MUSIC.
              <br />
              <span className="fire-gradient-text">YOUR PLATFORM.</span>
            </h1>
            <span className="mt-3 inline-block -rotate-2 rounded-full border border-[var(--gold)] bg-black/60 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-widest text-[var(--gold)]">★ The City Is Burning ★</span>
            <div className="relative mt-8">
              <img src={wmLogoMini} alt="White Majik" className="hero-ring h-60 w-60 rounded-full object-cover sm:h-72 sm:w-72" />
              {(() => {
                const artists = data?.artists ?? [];
                const positions = ["left-0 top-4", "right-0 top-0", "left-1 bottom-8", "right-1 bottom-14", "left-6 -top-3", "right-6 -bottom-3"];
                return positions.map((pos, i) => {
                  const src = artists.length > 0 ? (artists[i % artists.length]?.avatarUrl ?? defaultAvatar) : defaultAvatar;
                  return (
                    <span key={i} aria-hidden="true" className={`bubble-float absolute ${pos} h-10 w-10 overflow-hidden rounded-full ring-2 ring-[var(--accent)]`} style={{ animationDelay: `${i * 0.7}s` }}>
                      <img src={src} alt="" className="h-full w-full object-cover" />
                    </span>
                  );
                });
              })()}
            </div>
            <button type="button" onClick={() => feedRef.current?.scrollIntoView({ behavior: "smooth" })} className="mt-8 inline-flex flex-col items-center gap-1 text-xs font-bold uppercase tracking-[0.25em] text-white">
              Tap or swipe
              <ArrowDown size={18} className="animate-bounce" />
            </button>
            <button type="button" onClick={() => { if (viewer) openMyProfile(); else setAuthOpen("signup"); }} className="mt-4 inline-flex items-center gap-2 rounded-full bg-[var(--accent)] px-4 py-2.5 text-sm font-bold text-[var(--on-accent)]">
              <Radio size={16} /> Become a Host — $2.99/mo
            </button>
          </div>
        </section>
      )}

      <main className={`relative z-10 mx-auto max-w-5xl px-4 sm:px-6 ${currentTrack ? "pb-44" : "pb-16"}`}>
        {platform.isPending && <p className="py-10 text-sm text-[var(--dim)]">Loading the platform…</p>}
        {platform.error && (
          <div className="py-10">
            <p className="text-sm text-[var(--dim)]">The platform couldn't load.</p>
            <button type="button" className="mt-3 rounded-[var(--radius)] bg-[var(--accent)] px-4 py-2 font-semibold text-[var(--on-accent)]" onClick={() => void platform.refetch()}>
              Try again
            </button>
          </div>
        )}

        {data && tab === "listen" && (
          <section aria-label="Artists" ref={feedRef} className="scroll-mt-44 pt-6">
            <h2 className="font-display text-xl">THE ARTISTS</h2>
            <p className="mt-1 text-sm text-[var(--dim)]">Pick an artist and their music is right there on their page, ready to play.</p>
            {data.artists.length === 0 ? (
              <div className="mt-6 rounded-[var(--radius)] border border-dashed border-[var(--border)] px-4 py-10 text-center">
                <Disc3 size={32} className="mx-auto text-[var(--dim)]" />
                <p className="mt-3 font-semibold">No artists up yet.</p>
                <p className="mx-auto mt-1 max-w-xs text-sm text-[var(--dim)]">Be the first — sign up and build your page.</p>
                <button type="button" onClick={() => { if (viewer) openMyProfile(); else setAuthOpen("signup"); }} className="mt-4 rounded-[var(--radius)] bg-[var(--accent)] px-4 py-2 font-semibold text-[var(--on-accent)]">
                  Create your profile
                </button>
              </div>
            ) : (
              <div className="mt-4 space-y-6">
                {data.artists.map((artist) => (
                  <ArtistFeedCard key={artist.id} artist={artist} listenerName={listenerName} totalLikes={artistTotals.get(artist.id)?.likes ?? 0} totalComments={artistTotals.get(artist.id)?.comments ?? 0} onOpenProfile={() => openProfile(artist.id)} />
                ))}
              </div>
            )}
          </section>
        )}

        {data && tab === "profile" && (
          <ProfileView
            data={data}
            focusArtistId={profileArtistId}
            viewer={viewer}
            onNeedLogin={() => setAuthOpen("signup")}
            listenerName={listenerName}
            onListenerNameChange={saveListenerName}
            onPlay={playTrack}
            currentId={currentId}
            playing={playing}
            onTip={(artist, track) => setTipTarget({ artist, track })}
            onBoost={(track) => setBoostTarget(track)}
            onReport={(track) => setReportTarget(track)}
            onBuy={(p) => setBuyTarget(p)}
            onPlayTrack={(trackId) => {
              const t = tracks.find((x) => x.id === trackId);
              if (t) playTrack(t);
            }}
            likedTrackIds={liked}
            savedTrackIds={mySavedTrackIds}
            onLikeTrack={(track) => {
              setLiked((prev) => new Set(prev).add(track.id));
              like.mutate(track.id);
            }}
            onOpenPlaylists={(track) => setPlaylistTarget(track)}
            onOpenArtist={(artistId) => openProfile(artistId)}
            onGoLive={() => setTab("live")}
            onBack={closeProfile}
          />
        )}

        {data && tab === "charts" && (
          <ChartsTab
            charts={data.charts}
            stats={data.stats}
            tracks={tracks}
            artists={data.artists}
            onPlay={playTrack}
            onSeeArtist={(artistId) => {
              openProfile(artistId);
            }}
            onGoListen={() => setTab("listen")}
          />
        )}

        {data && tab === "battles" && (
          <BattlesTab
            battles={data.battles}
            results={data.battleResults}
            voteGoal={data.battleVoteGoal}
            stats={data.stats}
            tracks={tracks}
            listenerName={listenerName}
            onListenerNameChange={saveListenerName}
            onPlay={playTrack}
            currentId={currentId}
            playing={playing}
            onGoListen={() => setTab("listen")}
          />
        )}

        {data && tab === "community" && (
          <CommunityTab
            artists={data.artists}
            tracks={tracks}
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





        {data && tab === "live" && (
          <LiveTab
            artists={data.artists}
            sessions={data.liveSessions}
            offlineSubmissions={data.offlineSubmissions}
            songRequests={data.songRequests}
            tracks={tracks}
            listenerName={listenerName}
            onListenerNameChange={saveListenerName}
            tunedSessionId={tunedSessionId}
            onTuneIn={setTunedSessionId}
            onLeave={() => setTunedSessionId(null)}
            onBecomeHost={openMyProfile}
          />
        )}


        {data && tab === "library" && (
          <LibraryTab
            playlists={data.playlists}
            librarySaves={data.librarySaves}
            queueItems={data.queueItems}
            tracks={tracks}
            listenerProfiles={data.listenerProfiles}
            listenerName={listenerName}
            onListenerNameChange={saveListenerName}
            onPlay={playTrack}
            currentId={currentId}
            playing={playing}
            onOpenPlaylists={(track) => setPlaylistTarget(track)}
            onGoListen={() => setTab("listen")}
          />
        )}


        {tab === "listen" && (
        <footer className="border-t border-[var(--border)] pt-4 pb-2">
          <p className="flex items-start gap-2 text-xs text-[var(--dim)]">
            <ShieldAlert size={14} className="mt-0.5 shrink-0 text-[var(--accent)]" />
            <span><span className="font-bold text-[var(--text)]">No copyrighted music allowed.</span> Artists may only upload music they own or have the rights to. Hosts may only play music on their stations that they own or have the rights to play.</span>
          </p>
          <p className="mt-4 text-sm leading-relaxed text-[#efe8fb]">
            On-demand streaming built for independent artists. Uploads are always free. Build your page, get tipped — artists keep 90% of every tip, platform takes 10%. Boost a track onto a host's station at that host's own price — featured up top, guaranteed play, and the host keeps 90%. Sell your music and merch right on your profile — you set the price, you keep 90% of every sale, platform takes 10%. Talk on every track — comments and reactions are live — and follow the artists you ride for. For listeners: save the tracks you love to your Library, build your own Playlists, and line up what's next in your Queue — your music, your order, on demand. Hosts go live two ways: run a live session right here on the platform, or stream on Twitch, TikTok or YouTube — either way the station shows LIVE NOW. And a host who has to step away flips on Auto DJ — the station keeps playing on its own, boosted tracks first since those are guaranteed play, working through the queue and submissions while listeners tune in, chat and request, until the host comes back and takes over live. Listening live? Request a song — pick a track on the platform or name any song, and it lands on the host's request board while they're on air. Check the Charts — Top Plays, top artists and top hosts in every category, top listeners, and all the platform stats in one place. And settle it in the Battle of the Songs — every category has a champion defending against a challenger, listeners vote, the first song to 1,000 votes wins and stays on to battle the next song. Winning puts the crown right on your profile — and everything you do here earns: battle champions hold crowns, top listeners stack badges, hosts collect station trophies, all from real activity on the platform. And when you're ready to run your own station, become a Host for $2.99/month.
          </p>
        </footer>
        )}
      </main>

      {authOpen && (
        <AuthModal mode={authOpen} onClose={() => setAuthOpen(null)} onModeChange={setAuthOpen} />
      )}

      {tipTarget && (
        <TipPanel
          artist={tipTarget.artist}
          track={tipTarget.track}
          onClose={() => setTipTarget(null)}
        />
      )}

      {reportTarget && (
        <ReportPanel track={reportTarget} onClose={() => setReportTarget(null)} />
      )}

      {boostTarget && data && (
        <BoostPanel
          track={boostTarget}
          hosts={data.artists.filter((a) => a.isHost)}
          boostTiers={data.boostTiers}
          hostPercent={data.boostSplit.hostPercent}
          platformPercent={data.boostSplit.platformPercent}
          onClose={() => setBoostTarget(null)}
        />
      )}

      {buyTarget && data && (
        <BuyPanel
          product={buyTarget}
          platformPercent={data.shopSplit.platformPercent}
          artistPercent={data.shopSplit.artistPercent}
          defaultBuyerName={listenerName}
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
          onGoLibrary={() => { setPlaylistTarget(null); setTab("library"); }}
        />
      )}

      {menuOpen && (
        <div className="fixed inset-0 z-50">
          <button type="button" aria-label="Close menu" onClick={() => setMenuOpen(false)} className="absolute inset-0 bg-black/60" />
          <aside className="absolute right-0 top-0 flex h-full w-72 max-w-[85vw] flex-col border-l border-[var(--border)] bg-[var(--surface)] p-4">
            <div className="flex items-center justify-between">
              <span className="font-display text-base">MENU</span>
              <button type="button" onClick={() => setMenuOpen(false)} aria-label="Close menu" className="rounded-full p-1 text-[var(--dim)]">
                <X size={20} />
              </button>
            </div>
            <div className="mt-4 flex items-center gap-3">
              <img src={viewerAvatar} alt="" className="h-12 w-12 rounded-full object-cover ring-2 ring-[var(--accent)]" />
              <div className="min-w-0">
                <p className="truncate font-bold">{viewer ? viewer.displayName : "Browsing"}</p>
                <p className="text-xs text-[var(--dim)]">{viewer ? "Artist account" : "Log in to run a station"}</p>
              </div>
            </div>
            <nav className="mt-6 flex flex-col gap-1" aria-label="Account menu">
              {viewer ? (
                <>
                  <button type="button" onClick={() => { setMenuOpen(false); openMyProfile(); }} className="flex items-center gap-2 rounded-[var(--radius)] px-3 py-2.5 text-left text-sm font-semibold hover:bg-[var(--surface2)]">
                    <User size={17} /> Profile
                  </button>
                  <button type="button" onClick={() => { setMenuOpen(false); openMyProfile(); }} className="flex items-center gap-2 rounded-[var(--radius)] px-3 py-2.5 text-left text-sm font-semibold hover:bg-[var(--surface2)]">
                    <BarChart3 size={17} /> My Stats
                  </button>
                  <button type="button" onClick={() => { setMenuOpen(false); openMyProfile(); }} className="flex items-center gap-2 rounded-[var(--radius)] px-3 py-2.5 text-left text-sm font-semibold hover:bg-[var(--surface2)]">
                    <ShoppingBag size={17} /> My Shop
                  </button>
                  <button type="button" onClick={() => { setMenuOpen(false); openMyProfile(); }} className="flex items-center gap-2 rounded-[var(--radius)] px-3 py-2.5 text-left text-sm font-semibold hover:bg-[var(--surface2)]">
                    <RadioTower size={17} /> Host controls
                  </button>
                  <button type="button" onClick={() => { setMenuOpen(false); void logOut(); }} className="flex items-center gap-2 rounded-[var(--radius)] px-3 py-2.5 text-left text-sm font-semibold hover:bg-[var(--surface2)]">
                    <LogOut size={17} /> Sign out
                  </button>
                </>
              ) : (
                <>
                  <button type="button" onClick={() => { setMenuOpen(false); setAuthOpen("login"); }} className="flex items-center gap-2 rounded-[var(--radius)] px-3 py-2.5 text-left text-sm font-semibold hover:bg-[var(--surface2)]">
                    <LogIn size={17} /> Log in
                  </button>
                  <button type="button" onClick={() => { setMenuOpen(false); setAuthOpen("signup"); }} className="flex items-center gap-2 rounded-[var(--radius)] px-3 py-2.5 text-left text-sm font-semibold hover:bg-[var(--surface2)]">
                    <UserPlus size={17} /> Sign up
                  </button>
                </>
              )}
            </nav>
          </aside>
        </div>
      )}

      {currentTrack && (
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
          onSeek={(value) => {
            const audio = audioRef.current;
            if (audio) audio.currentTime = value;
            setCurrentTime(value);
          }}
        />
      )}
    </div>
  );
}

function TabButton({ active, onClick, icon, label, badge, badgeLabel }: { active: boolean; onClick: () => void; icon: ReactNode; label: string; badge?: number; badgeLabel?: string }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`relative inline-flex shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-full px-2.5 py-2 text-[13px] font-semibold sm:gap-1.5 sm:px-4 sm:text-sm ${active ? "bg-[var(--accent)] text-[var(--on-accent)]" : "text-[var(--dim)]"}`}
    >
      {icon}
      {label}
      {badge != null && badge > 0 && (
        <span aria-label={badgeLabel ?? `${badge} waiting`} className={`absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-bold ${active ? "bg-[var(--on-accent)] text-[var(--accent)]" : "bg-[var(--accent)] text-[var(--on-accent)]"}`}>
          {badge}
        </span>
      )}
    </button>
  );
}

function LiveBadge() {
  return (
    <span className="onair-badge inline-flex items-center gap-1.5 rounded-full bg-[#e8112d] px-2.5 py-0.5 text-[10px] font-bold tracking-wide text-white">
      <span className="relative flex h-2 w-2">
        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-white opacity-75" />
        <span className="relative inline-flex h-2 w-2 rounded-full bg-white" />
      </span>
      ON AIR
    </span>
  );
}

// Loudman-style artist card: one artist per near-full-height card in a
// single-column feed. Songs live on profiles — the card shows the artist,
// and tapping it opens their profile where the music plays.
function ArtistFeedCard({ artist, listenerName, totalLikes, totalComments, onOpenProfile }: { artist: Artist; listenerName: string; totalLikes: number; totalComments: number; onOpenProfile: () => void }) {
  const queryClient = useQueryClient();
  const [copied, setCopied] = useState(false);
  const myName = listenerName.trim();
  const isFollowing = myName.length > 0 && artist.followers.some((f) => f.trim().toLowerCase() === myName.toLowerCase());
  const follow = useMutation({
    mutationFn: (name: string) => api.followArtist({ artistId: artist.id, followerName: name }),
    onSettled: () => void queryClient.invalidateQueries({ queryKey: ["platform"] }),
  });
  const unfollow = useMutation({
    mutationFn: () => api.unfollowArtist({ artistId: artist.id, followerName: myName }),
    onSettled: () => void queryClient.invalidateQueries({ queryKey: ["platform"] }),
  });
  const handleFollow = () => {
    if (isFollowing) { unfollow.mutate(); return; }
    if (myName) { follow.mutate(myName); return; }
    onOpenProfile();
  };
  const handleShare = async () => {
    const url = `${window.location.origin}${window.location.pathname}`;
    const text = `${artist.name} on The Majik Room — ${artist.trackCount} songs on their profile.`;
    try {
      if (navigator.share) { await navigator.share({ title: `${artist.name} — The Majik Room`, text, url }); return; }
      throw new Error("share unavailable");
    } catch {
      try {
        await navigator.clipboard.writeText(`${text} ${url}`);
        setCopied(true);
        window.setTimeout(() => setCopied(false), 2000);
      } catch { /* clipboard unavailable — nothing to do */ }
    }
  };
  const champion = artist.crowns[0];
  return (
    <article className="relative overflow-hidden rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)]">
      <div className="flex min-h-[78vh] flex-col items-center justify-center px-4 py-10 pr-16 text-center">
        <div className="relative">
          <button type="button" onClick={onOpenProfile} aria-label={`Open ${artist.name}'s profile`} className="block">
            <img src={artist.avatarUrl ?? defaultAvatar} alt="" className="hero-ring h-56 w-56 rounded-full object-cover sm:h-64 sm:w-64" />
          </button>
          {champion ? (
            <span className="absolute -left-3 top-3 inline-flex items-center gap-1 rounded-full bg-[var(--accent)] px-2.5 py-1 text-[10px] font-bold text-[var(--on-accent)]">
              <Crown size={12} /> {champion.genre.toUpperCase()} CHAMPION
            </span>
          ) : artist.isLive ? (
            <span className="absolute -left-3 top-3"><LiveBadge /></span>
          ) : null}
        </div>
        <div className="mt-5 flex flex-wrap items-center justify-center gap-1.5">
          {artist.genre && <span className="rounded-full border border-[var(--border)] bg-[var(--surface2)] px-3 py-1 text-xs font-semibold">{artist.genre}</span>}
          {artist.isLive ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-[#e8112d] px-3 py-1 text-xs font-bold text-white"><span className="h-1.5 w-1.5 rounded-full bg-white" /> LIVE NOW</span>
          ) : artist.isHost ? (
            <span className="rounded-full border border-[var(--gold)] px-3 py-1 text-xs font-bold text-[var(--gold)]">HOST</span>
          ) : null}
        </div>
        <h3 className="font-display mt-4 text-2xl leading-tight">{artist.name}</h3>
        {artist.tagline && <p className="mt-1 text-sm font-semibold">{artist.tagline}</p>}
        {artist.bio && <p className="mt-2 max-w-md text-sm leading-relaxed text-[#cfcfd4] line-clamp-2">{artist.bio}</p>}
        <p className="mt-2 text-xs text-[var(--dim)]">{artist.trackCount} song{artist.trackCount === 1 ? "" : "s"} on their profile · {artist.followerCount} follower{artist.followerCount === 1 ? "" : "s"}</p>
        <button type="button" onClick={onOpenProfile} className="mt-4 inline-flex items-center gap-2 rounded-full bg-[var(--accent)] px-5 py-2.5 text-sm font-bold text-[var(--on-accent)]">
          <User size={16} /> View profile
        </button>
      </div>
      {/* Action rail — floats on the right edge, like Loudman's. */}
      <div className="absolute right-2 top-1/2 flex -translate-y-1/2 flex-col items-center gap-3">
        <button type="button" onClick={onOpenProfile} aria-label={`Open ${artist.name}'s profile`} className="h-11 w-11 overflow-hidden rounded-full ring-2 ring-[var(--accent)]">
          <img src={artist.avatarUrl ?? defaultAvatar} alt="" className="h-full w-full object-cover" />
        </button>
        <span className="flex flex-col items-center gap-0.5 text-[10px] font-bold text-[var(--dim)]" aria-label={`${totalLikes} likes`}>
          <Heart size={20} className="text-[var(--accent)]" />
          {totalLikes}
        </span>
        <button type="button" onClick={handleFollow} disabled={follow.isPending || unfollow.isPending} aria-label={isFollowing ? `Unfollow ${artist.name}` : `Follow ${artist.name}`} className="flex flex-col items-center gap-0.5 text-[10px] font-bold text-[var(--dim)] disabled:opacity-50">
          <span className="flex h-11 w-11 items-center justify-center rounded-full border border-[var(--border)] bg-black/60">
            {isFollowing ? <UserCheck size={19} className="text-[var(--accent)]" /> : <UserPlus size={19} />}
          </span>
          {isFollowing ? "Following" : "Follow"}
        </button>
        <button type="button" onClick={onOpenProfile} aria-label={`Comments on ${artist.name}'s tracks`} className="flex flex-col items-center gap-0.5 text-[10px] font-bold text-[var(--dim)]">
          <span className="flex h-11 w-11 items-center justify-center rounded-full border border-[var(--border)] bg-black/60">
            <MessageCircle size={19} />
          </span>
          {totalComments}
        </button>
        <button type="button" onClick={() => void handleShare()} aria-label={`Share ${artist.name}'s profile`} className="flex flex-col items-center gap-0.5 text-[10px] font-bold text-[var(--dim)]">
          <span className="flex h-11 w-11 items-center justify-center rounded-full border border-[var(--border)] bg-black/60">
            <Share2 size={19} />
          </span>
          {copied ? "Copied" : "Share"}
        </button>
      </div>
    </article>
  );
}

function streamHref(raw: string): string {
  const v = raw.trim();
  if (!v) return "";
  return /^https?:\/\//i.test(v) ? v : `https://${v}`;
}

function StreamLinkButtons({ artist, showWatchLabel }: { artist: Artist; showWatchLabel?: boolean }) {
  const links: { label: string; url: string }[] = [];
  if (artist.twitchUrl) links.push({ label: "Twitch", url: streamHref(artist.twitchUrl) });
  if (artist.tiktokUrl) links.push({ label: "TikTok", url: streamHref(artist.tiktokUrl) });
  if (artist.youtubeUrl) links.push({ label: "YouTube", url: streamHref(artist.youtubeUrl) });
  if (links.length === 0) return null;
  return (
    <span className="inline-flex flex-wrap gap-1.5">
      {links.map((l) => (
        <a
          key={l.label}
          href={l.url}
          target="_blank"
          rel="noreferrer"
          aria-label={`${showWatchLabel ? "Watch" : "Open"} ${artist.name} on ${l.label}`}
          className="inline-flex items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1 text-[11px] font-bold text-[var(--text)]"
        >
          <Video size={12} className="text-[var(--accent)]" /> {showWatchLabel ? `Watch on ${l.label}` : l.label} <ExternalLink size={11} className="text-[var(--dim)]" />
        </a>
      ))}
    </span>
  );
}

function ReactionBar({ track, listenerName }: { track: Track; listenerName: string }) {
  const queryClient = useQueryClient();
  const react = useMutation({
    mutationFn: (reactionType: ReactionType) => api.reactToTrack({ trackId: track.id, reactionType, reactorName: listenerName.trim() }),
    onSettled: () => void queryClient.invalidateQueries({ queryKey: ["platform"] }),
  });
  return (
    <div className="flex flex-wrap gap-1.5" role="group" aria-label={`Reactions for ${track.title}`}>
      {REACTIONS.map(({ type, label, icon: Icon }) => {
        const count = track.reactions[type];
        return (
          <button
            key={type}
            type="button"
            aria-label={`React ${label} to ${track.title}`}
            onClick={() => react.mutate(type)}
            disabled={react.isPending}
            className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-xs font-semibold text-[var(--text)] disabled:opacity-50"
          >
            <Icon size={14} className="text-[var(--accent)]" /> {label}
            <span className="text-[var(--dim)]">{count}</span>
          </button>
        );
      })}
      <span className="inline-flex items-center px-1 text-xs text-[var(--dim)]">{track.reactions.total} reactions</span>
    </div>
  );
}

function TrackComments({ track, comments, listenerName, onListenerNameChange }: { track: Track; comments: TrackComment[]; listenerName: string; onListenerNameChange: (n: string) => void }) {
  const queryClient = useQueryClient();
  const [name, setName] = useState(listenerName);
  const [body, setBody] = useState("");
  const [error, setError] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  useEffect(() => { if (listenerName && !name) setName(listenerName); }, [listenerName]); // eslint-disable-line react-hooks/exhaustive-deps

  const add = useMutation({
    mutationFn: () => api.addComment({ trackId: track.id, authorName: name.trim(), body: body.trim() }),
    onSuccess: () => {
      onListenerNameChange(name.trim());
      setBody("");
      setError("");
      void queryClient.invalidateQueries({ queryKey: ["platform"] });
    },
    onError: (e) => setError(e instanceof Error ? e.message : "That comment didn't post."),
  });
  const remove = useMutation({
    mutationFn: (id: number) => api.deleteComment({ id }),
    onSuccess: () => { setConfirmDeleteId(null); void queryClient.invalidateQueries({ queryKey: ["platform"] }); },
    onError: (e) => setError(e instanceof Error ? e.message : "Couldn't delete that comment."),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) { setError("Put your name on the comment first."); return; }
    if (!body.trim()) { setError("Write the comment first."); return; }
    setError("");
    add.mutate();
  };

  return (
    <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] p-3">
      <p className="text-xs font-bold uppercase tracking-wider text-[var(--dim)]">Comments on “{track.title}” · {comments.length}</p>
      {comments.length === 0 ? (
        <p className="mt-2 text-sm text-[var(--dim)]">No comments yet — be the first to say something about this track.</p>
      ) : (
        <ul className="mt-2 space-y-2">
          {comments.map((c) => (
            <li key={c.id} className="rounded-[var(--radius)] bg-[var(--surface)] px-3 py-2">
              <div className="flex items-baseline justify-between gap-2">
                <p className="text-sm"><span className="font-bold">{c.authorName}</span> <span className="text-xs text-[var(--dim)]">{new Date(c.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })} · {new Date(c.createdAt).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}</span></p>
                {confirmDeleteId === c.id ? (
                  <button type="button" onClick={() => remove.mutate(c.id)} disabled={remove.isPending} className="shrink-0 rounded bg-[var(--accent)] px-2 py-1 text-[11px] font-bold text-[var(--on-accent)] disabled:opacity-50">Delete?</button>
                ) : (
                  <button type="button" aria-label={`Delete comment by ${c.authorName} on ${track.title}`} onClick={() => setConfirmDeleteId(c.id)} className="shrink-0 p-1 text-[var(--dim)]"><Trash2 size={13} /></button>
                )}
              </div>
              <p className="mt-0.5 whitespace-pre-wrap text-sm text-[#e6e6e9]">{c.body}</p>
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={submit} className="mt-3 space-y-2">
        <div className="grid gap-2 sm:grid-cols-[180px_1fr]">
          <div>
            <label htmlFor={`comment-name-${track.id}`} className="sr-only">Your name for comment on {track.title}</label>
            <input id={`comment-name-${track.id}`} {...FIELDS.addComment.authorName} value={name} onChange={(e) => setName(e.target.value)} placeholder="Your name" className="w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]" />
          </div>
          <div>
            <label htmlFor={`comment-body-${track.id}`} className="sr-only">Comment on {track.title}</label>
            <input id={`comment-body-${track.id}`} {...FIELDS.addComment.body} value={body} onChange={(e) => setBody(e.target.value)} placeholder="Say something about this track…" className="w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]" />
          </div>
        </div>
        {error && <p role="alert" className="text-sm text-[var(--accent)]">{error}</p>}
        <button type="submit" disabled={add.isPending} className="inline-flex items-center gap-1.5 rounded-[var(--radius)] bg-[var(--accent)] px-3 py-2 text-sm font-bold text-[var(--on-accent)] disabled:opacity-50">
          <Send size={14} /> {add.isPending ? "Posting…" : "Post comment"}
        </button>
      </form>
    </div>
  );
}

function FollowButton({ artist, listenerName, onListenerNameChange, compact }: { artist: Artist; listenerName: string; onListenerNameChange: (n: string) => void; compact?: boolean }) {
  const queryClient = useQueryClient();
  const [showNameForm, setShowNameForm] = useState(false);
  const [nameInput, setNameInput] = useState(listenerName);
  const [error, setError] = useState("");
  useEffect(() => { if (listenerName) setNameInput(listenerName); }, [listenerName]);
  const myName = listenerName.trim();
  const isFollowing = myName.length > 0 && artist.followers.some((f) => f.trim().toLowerCase() === myName.toLowerCase());

  const follow = useMutation({
    mutationFn: (followerName: string) => api.followArtist({ artistId: artist.id, followerName }),
    onSuccess: (_data, followerName) => { onListenerNameChange(followerName.trim()); setShowNameForm(false); setError(""); void queryClient.invalidateQueries({ queryKey: ["platform"] }); },
    onError: (e) => setError(e instanceof Error ? e.message : "Couldn't follow that artist."),
  });
  const unfollow = useMutation({
    mutationFn: () => api.unfollowArtist({ artistId: artist.id, followerName: myName }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["platform"] }),
    onError: (e) => setError(e instanceof Error ? e.message : "Couldn't unfollow."),
  });

  if (isFollowing) {
    return (
      <span className="inline-flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => unfollow.mutate()} disabled={unfollow.isPending} aria-label={`Unfollow ${artist.name}`} className={`inline-flex items-center gap-1 rounded-[var(--radius)] bg-[var(--accent)] font-bold text-[var(--on-accent)] disabled:opacity-50 ${compact ? "px-2.5 py-1.5 text-xs" : "px-3 py-2 text-sm"}`}>
          <UserCheck size={15} /> Following · {artist.followerCount}
        </button>
        <span className="text-xs text-[var(--dim)]">Tap to unfollow</span>
        {error && <span role="alert" className="text-xs text-[var(--accent)]">{error}</span>}
      </span>
    );
  }

  return (
    <span className="inline-flex flex-col gap-2">
      <span className="inline-flex flex-wrap items-center gap-2">
        <button
          type="button"
          aria-label={`Follow ${artist.name}`}
          onClick={() => {
            if (myName) { follow.mutate(myName); } else { setShowNameForm((v) => !v); }
          }}
          disabled={follow.isPending}
          className={`inline-flex items-center gap-1 rounded-[var(--radius)] border border-[var(--accent)] font-bold text-[var(--accent)] disabled:opacity-50 ${compact ? "px-2.5 py-1.5 text-xs" : "px-3 py-2 text-sm"}`}
        >
          <UserPlus size={15} /> Follow · {artist.followerCount}
        </button>
        {artist.followerCount > 0 && <span className="text-xs text-[var(--dim)]">{artist.followerCount} follower{artist.followerCount === 1 ? "" : "s"}</span>}
      </span>
      {showNameForm && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!nameInput.trim()) { setError("Put your name in to follow — that's how the artist sees who follows them."); return; }
            setError("");
            follow.mutate(nameInput.trim());
          }}
          className="flex flex-wrap items-center gap-2"
        >
          <label htmlFor={`follow-name-${artist.id}`} className="sr-only">Your name to follow {artist.name}</label>
          <input id={`follow-name-${artist.id}`} {...FIELDS.followArtist.followerName} value={nameInput} onChange={(e) => setNameInput(e.target.value)} placeholder="Your name" className="w-44 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]" />
          <button type="submit" disabled={follow.isPending} className="rounded-[var(--radius)] bg-[var(--accent)] px-3 py-2 text-sm font-bold text-[var(--on-accent)] disabled:opacity-50">{follow.isPending ? "Following…" : "Follow"}</button>
        </form>
      )}
      {error && <span role="alert" className="text-xs text-[var(--accent)]">{error}</span>}
    </span>
  );
}

function TrackRow({
  track,
  comments,
  listenerName,
  onListenerNameChange,
  expanded,
  onToggleComments,
  isCurrent,
  playing,
  liked,
  isSaved,
  onPlay,
  onLike,
  onTip,
  onBoost,
  onReport,
  onOpenPlaylists,
  onArtist,
  championGenre,
}: {
  track: Track;
  championGenre?: string;
  comments: TrackComment[];
  listenerName: string;
  onListenerNameChange: (n: string) => void;
  expanded: boolean;
  onToggleComments: () => void;
  isCurrent: boolean;
  playing: boolean;
  liked: boolean;
  isSaved: boolean;
  onPlay: () => void;
  onLike: () => void;
  onTip: () => void;
  onBoost: () => void;
  onReport: () => void;
  onOpenPlaylists: () => void;
  onArtist: () => void;
}) {
  const queryClient = useQueryClient();
  const [libHint, setLibHint] = useState("");
  const [queueAdded, setQueueAdded] = useState(false);
  const saveMut = useMutation({
    mutationFn: () => api.saveToLibrary({ listenerName: listenerName.trim(), trackId: track.id }),
    onSuccess: () => { setLibHint(""); void queryClient.invalidateQueries({ queryKey: ["platform"] }); },
    onError: (e) => setLibHint(e instanceof Error ? e.message : "Couldn't save that track."),
  });
  const unsaveMut = useMutation({
    mutationFn: () => api.removeFromLibrary({ listenerName: listenerName.trim(), trackId: track.id }),
    onSuccess: () => { setLibHint(""); void queryClient.invalidateQueries({ queryKey: ["platform"] }); },
    onError: (e) => setLibHint(e instanceof Error ? e.message : "Couldn't remove that save."),
  });
  const queueMut = useMutation({
    mutationFn: () => api.addToQueue({ listenerName: listenerName.trim(), trackId: track.id }),
    onSuccess: () => { setLibHint(""); setQueueAdded(true); window.setTimeout(() => setQueueAdded(false), 1800); void queryClient.invalidateQueries({ queryKey: ["platform"] }); },
    onError: (e) => setLibHint(e instanceof Error ? e.message : "Couldn't add that to your queue."),
  });
  const requireName = (): boolean => {
    if (!listenerName.trim()) { setLibHint("Set your name in the Library tab first — that's whose library, playlists and queue these go to."); return false; }
    return true;
  };
  return (
    <li className={`py-3 ${isCurrent ? "bg-[var(--surface)] -mx-2 px-2 rounded-[var(--radius)]" : ""}`}>
      <div className="flex items-center gap-3">
        <img src={track.coverUrl ?? defaultCover} alt="" className="h-14 w-14 shrink-0 rounded-lg object-cover" />
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold leading-tight">
            {track.title}
            {track.explicit === true && (
              <span className="ml-2 rounded border border-[var(--dim)] px-1 align-middle text-[10px] font-bold text-[var(--dim)]">E</span>
            )}
            {track.boostTotalCents > 0 && (
              <span className="ml-2 rounded-full bg-[var(--accent)] px-2 py-0.5 align-middle text-[10px] font-bold text-[var(--on-accent)]">BOOSTED {money(track.boostTotalCents)}</span>
            )}
            {track.profileOnly && (
              <span className="ml-2 rounded-full border border-[var(--accent)] px-2 py-0.5 align-middle text-[10px] font-bold text-[var(--accent)]">PROFILE ONLY</span>
            )}
            {championGenre && (
              <span className="ml-2 inline-flex items-center gap-1 rounded-full border border-[var(--accent)] bg-[#1a0f08] px-2 py-0.5 align-middle text-[10px] font-bold text-[#ffb38a]"><Crown size={10} /> {championGenre.toUpperCase()} CHAMPION</span>
            )}
          </p>
          <button type="button" onClick={onArtist} className="truncate text-sm text-[var(--accent)]">
            {track.artistName}
          </button>
          <p className="text-xs text-[var(--dim)]">
            {track.genre} · {track.plays.toLocaleString()} plays · {track.likes.toLocaleString()} likes · {track.commentCount} comments · {track.reactions.total} reactions
          </p>
        </div>
        <button
          type="button"
          aria-label={playing ? `Pause ${track.title}` : `Play ${track.title}`}
          onClick={onPlay}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] text-[var(--on-accent)]"
        >
          {playing ? <Pause size={20} /> : <Play size={20} className="ml-0.5" />}
        </button>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2 pl-[68px]">
        <button
          type="button"
          aria-label={liked ? `Liked ${track.title}` : `Like ${track.title}`}
          disabled={liked}
          onClick={onLike}
          className={`inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] px-2.5 py-1.5 text-xs font-semibold disabled:opacity-70 ${liked ? "text-[var(--accent)]" : "text-[var(--text)]"}`}
        >
          <Heart size={14} fill={liked ? "currentColor" : "none"} /> Like {track.likes > 0 ? track.likes : ""}
        </button>
        <button
          type="button"
          aria-label={isSaved ? `Remove ${track.title} from your library` : `Save ${track.title} to your library`}
          aria-pressed={isSaved}
          onClick={() => { if (!requireName()) return; if (isSaved) unsaveMut.mutate(); else saveMut.mutate(); }}
          disabled={saveMut.isPending || unsaveMut.isPending}
          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-xs font-semibold disabled:opacity-50 ${isSaved ? "bg-[var(--accent)] text-[var(--on-accent)]" : "border border-[var(--border)] text-[var(--text)]"}`}
        >
          {isSaved ? <BookmarkCheck size={14} /> : <Bookmark size={14} className="text-[var(--accent)]" />} {isSaved ? "Saved" : "Save"}
        </button>
        <button type="button" aria-label={`Add ${track.title} to a playlist`} onClick={() => { if (!requireName()) return; onOpenPlaylists(); }} className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] px-2.5 py-1.5 text-xs font-semibold text-[var(--text)]">
          <ListPlus size={14} className="text-[var(--accent)]" /> Playlist
        </button>
        <button type="button" aria-label={`Add ${track.title} to your queue`} onClick={() => { if (!requireName()) return; queueMut.mutate(); }} disabled={queueMut.isPending} className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1.5 text-xs font-semibold disabled:opacity-50 ${queueAdded ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]" : "border-[var(--border)] text-[var(--text)]"}`}>
          <ListOrdered size={14} className={queueAdded ? "" : "text-[var(--accent)]"} /> {queueAdded ? "Queued ✓" : "Queue"}
        </button>
        <button type="button" aria-label={`Tip for ${track.title}`} onClick={onTip} className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] px-2.5 py-1.5 text-xs font-semibold text-[var(--text)]">
          <BadgeDollarSign size={14} className="text-[var(--accent)]" /> Tip
        </button>
        <button type="button" aria-label={`Boost ${track.title} onto a host station`} onClick={onBoost} className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] px-2.5 py-1.5 text-xs font-semibold text-[var(--text)]">
          <Zap size={14} className="text-[var(--accent)]" /> Boost
        </button>
        <button type="button" aria-label={`Report ${track.title}`} onClick={onReport} className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] px-2.5 py-1.5 text-xs font-semibold text-[var(--text)]">
          <Flag size={13} className="text-[var(--accent)]" /> Report
        </button>
        <ReactionBar track={track} listenerName={listenerName} />
        <button
          type="button"
          aria-expanded={expanded}
          aria-label={expanded ? `Hide comments for ${track.title}` : `Show comments for ${track.title}`}
          onClick={onToggleComments}
          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-xs font-semibold ${expanded ? "bg-[var(--accent)] text-[var(--on-accent)]" : "border border-[var(--border)] text-[var(--text)]"}`}
        >
          <MessageCircle size={14} /> Comments ({track.commentCount})
        </button>
      </div>
      {libHint && <p role="alert" className="mt-1.5 pl-[68px] text-xs text-[var(--accent)]">{libHint}</p>}
      {expanded && (
        <div className="mt-2 pl-[68px]">
          <TrackComments track={track} comments={comments} listenerName={listenerName} onListenerNameChange={onListenerNameChange} />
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
    mutationFn: (playlistId: number) => api.addTrackToPlaylist({ playlistId, trackId: track.id }),
    onSuccess: (_d, playlistId) => { setAddedId(playlistId); setError(""); void queryClient.invalidateQueries({ queryKey: ["platform"] }); },
    onError: (e) => setError(e instanceof Error ? e.message : "Couldn't add that track."),
  });
  const createMut = useMutation({
    mutationFn: async () => {
      const created = await api.createPlaylist({ ownerName: myName, title: newTitle.trim(), description: newDesc.trim() });
      await api.addTrackToPlaylist({ playlistId: created.id, trackId: track.id });
      return created;
    },
    onSuccess: (created) => { setAddedId(created.id); setNewTitle(""); setNewDesc(""); setError(""); void queryClient.invalidateQueries({ queryKey: ["platform"] }); },
    onError: (e) => setError(e instanceof Error ? e.message : "Couldn't create that playlist."),
  });
  const inPlaylist = (pl: Playlist) => pl.items.some((i) => i.trackId === track.id);
  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/70 sm:items-center" role="dialog" aria-modal="true" aria-label={`Add ${track.title} to a playlist`}>
      <div className="max-h-[88vh] w-full max-w-md overflow-y-auto rounded-t-2xl bg-[var(--surface)] p-5 pb-safe sm:rounded-2xl">
        <div className="flex items-start justify-between">
          <div>
            <h3 className="font-display text-lg">ADD TO PLAYLIST</h3>
            <p className="text-sm text-[var(--dim)]">“{track.title}” by {track.artistName}</p>
          </div>
          <button type="button" aria-label="Close playlist panel" onClick={onClose} className="p-2 text-[var(--dim)]"><X size={20} /></button>
        </div>
        {!myName ? (
          <div className="mt-4">
            <p className="text-sm text-[#cfcfd4]">Playlists are yours — they save under your name. Set your name first, then pick a playlist.</p>
            <label htmlFor="playlist-panel-name" className="mt-3 block text-sm font-medium">Your name</label>
            <input id="playlist-panel-name" {...FIELDS.createPlaylist.ownerName} value={listenerName} onChange={(e) => onListenerNameChange(e.target.value)} placeholder="Your name" className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]" />
          </div>
        ) : (
          <>
            <p className="mt-2 text-xs text-[var(--dim)]">Saving as <span className="font-bold text-[var(--text)]">{myName}</span> · {playlists.length} playlist{playlists.length === 1 ? "" : "s"} · {allPlaylists.length} on the platform</p>
            {playlists.length === 0 ? (
              <p className="mt-4 rounded-[var(--radius)] border border-dashed border-[var(--border)] px-3 py-4 text-center text-sm text-[var(--dim)]">No playlists yet — create your first one below and this track goes right in.</p>
            ) : (
              <ul className="mt-3 space-y-2">
                {playlists.map((pl) => {
                  const already = inPlaylist(pl);
                  const justAdded = addedId === pl.id;
                  return (
                    <li key={pl.id} className="flex items-center gap-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2.5">
                      <ListMusic size={18} className="shrink-0 text-[var(--accent)]" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-bold">{pl.title}</p>
                        <p className="truncate text-xs text-[var(--dim)]">{pl.trackCount} track{pl.trackCount === 1 ? "" : "s"}{pl.description ? ` · ${pl.description}` : ""}</p>
                      </div>
                      {already || justAdded ? (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--accent)] px-2.5 py-1.5 text-xs font-bold text-[var(--on-accent)]"><Check size={13} /> In it</span>
                      ) : (
                        <button type="button" aria-label={`Add ${track.title} to playlist ${pl.title}`} onClick={() => addMut.mutate(pl.id)} disabled={addMut.isPending} className="shrink-0 rounded-full border border-[var(--accent)] px-3 py-1.5 text-xs font-bold text-[var(--accent)] disabled:opacity-50">Add</button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
            <form onSubmit={(e) => { e.preventDefault(); if (!newTitle.trim()) { setError("Give the new playlist a name first."); return; } setError(""); createMut.mutate(); }} className="mt-4 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] p-3">
              <p className="text-sm font-bold">Create a new playlist with this track</p>
              <label htmlFor="new-playlist-title" className="sr-only">New playlist name</label>
              <input id="new-playlist-title" {...FIELDS.createPlaylist.title} value={newTitle} onChange={(e) => setNewTitle(e.target.value)} placeholder="e.g. Late Night Drive, Gym, My Favorites" className="mt-2 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]" />
              <label htmlFor="new-playlist-desc" className="sr-only">New playlist description</label>
              <input id="new-playlist-desc" {...FIELDS.createPlaylist.description} value={newDesc} onChange={(e) => setNewDesc(e.target.value)} placeholder="What is this playlist for? (optional)" className="mt-2 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]" />
              <button type="submit" disabled={createMut.isPending} className="mt-3 w-full rounded-[var(--radius)] bg-[var(--accent)] px-4 py-2 text-sm font-bold text-[var(--on-accent)] disabled:opacity-50">{createMut.isPending ? "Creating…" : "Create playlist + add track"}</button>
            </form>
            {error && <p role="alert" className="mt-3 text-sm text-[var(--accent)]">{error}</p>}
            <div className="mt-4 flex gap-2">
              <button type="button" onClick={onGoLibrary} className="flex-1 rounded-[var(--radius)] border border-[var(--border)] px-4 py-2 text-sm font-semibold">Open my Library</button>
              <button type="button" onClick={onClose} className="flex-1 rounded-[var(--radius)] bg-[var(--accent)] px-4 py-2 text-sm font-bold text-[var(--on-accent)]">Done</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function LibraryTab({ playlists, librarySaves, queueItems, tracks, listenerProfiles, listenerName, onListenerNameChange, onPlay, currentId, playing, onOpenPlaylists, onGoListen }: { playlists: Playlist[]; librarySaves: LibrarySave[]; queueItems: QueueItem[]; tracks: Track[]; listenerProfiles: ListenerProfile[]; listenerName: string; onListenerNameChange: (n: string) => void; onPlay: (t: Track) => void; currentId: number | null; playing: boolean; onOpenPlaylists: (t: Track) => void; onGoListen: () => void }) {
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
  const [confirmClearQueue, setConfirmClearQueue] = useState(false);
  const [libError, setLibError] = useState("");

  const createPl = useMutation({ mutationFn: () => api.createPlaylist({ ownerName: listenerName.trim(), title: plTitle.trim(), description: plDesc.trim() }), onSuccess: () => { setPlTitle(""); setPlDesc(""); setPlError(""); invalidate(); }, onError: (e) => setPlError(e instanceof Error ? e.message : "Couldn't create that playlist.") });
  const updatePl = useMutation({ mutationFn: (id: number) => api.updatePlaylist({ id, title: editTitle.trim(), description: editDesc.trim() }), onSuccess: () => { setEditingPlaylistId(null); invalidate(); }, onError: (e) => setLibError(e instanceof Error ? e.message : "Couldn't save that playlist.") });
  const deletePl = useMutation({ mutationFn: (id: number) => api.deletePlaylist({ id }), onSuccess: () => { setConfirmDeletePlaylistId(null); invalidate(); }, onError: (e) => setLibError(e instanceof Error ? e.message : "Couldn't delete that playlist.") });
  const removeFromPl = useMutation({ mutationFn: (id: number) => api.removeTrackFromPlaylist({ id }), onSuccess: invalidate, onError: (e) => setLibError(e instanceof Error ? e.message : "Couldn't remove that track.") });
  const unsave = useMutation({ mutationFn: (trackId: number) => api.removeFromLibrary({ listenerName: listenerName.trim(), trackId }), onSuccess: invalidate, onError: (e) => setLibError(e instanceof Error ? e.message : "Couldn't unsave that track.") });
  const addQueue = useMutation({ mutationFn: (trackId: number) => api.addToQueue({ listenerName: listenerName.trim(), trackId }), onSuccess: invalidate, onError: (e) => setLibError(e instanceof Error ? e.message : "Couldn't add that to your queue.") });
  const removeQueue = useMutation({ mutationFn: (id: number) => api.removeFromQueue({ id }), onSuccess: invalidate, onError: (e) => setLibError(e instanceof Error ? e.message : "Couldn't remove that from your queue.") });
  const clearQueueMut = useMutation({ mutationFn: () => api.clearQueue({ listenerName: listenerName.trim() }), onSuccess: () => { setConfirmClearQueue(false); invalidate(); }, onError: (e) => setLibError(e instanceof Error ? e.message : "Couldn't clear your queue.") });
  const moveQueue = useMutation({ mutationFn: (args: { id: number; direction: "up" | "down" }) => api.moveQueueItem({ id: args.id, direction: args.direction, listenerName: listenerName.trim() }), onSuccess: invalidate, onError: (e) => setLibError(e instanceof Error ? e.message : "Couldn't move that track.") });
  const queuePlaylistMut = useMutation({ mutationFn: (playlistId: number) => api.queuePlaylist({ listenerName: listenerName.trim(), playlistId }), onSuccess: (_d, playlistId) => { invalidate(); const pl = playlists.find((p) => p.id === playlistId); const firstId = pl?.items[0]?.trackId; const firstTrack = firstId != null ? tracks.find((t) => t.id === firstId) : undefined; if (firstTrack) onPlay(firstTrack); }, onError: (e) => setLibError(e instanceof Error ? e.message : "Couldn't play that playlist.") });

  const playQueueItem = (q: QueueItem) => { const t = tracks.find((x) => x.id === q.trackId); if (t) { removeQueue.mutate(q.id); onPlay(t); } };
  const playSaved = (s: LibrarySave) => { const t = tracks.find((x) => x.id === s.trackId); if (t) onPlay(t); };

  return (
    <section aria-label="Your library, playlists and queue" className="pt-4">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="font-display text-xl">YOUR LIBRARY</h2>
        <span className="rounded-full bg-[var(--accent)] px-3 py-1 text-xs font-bold text-[var(--on-accent)]">PLAYLISTS · SAVED · QUEUE — LISTENER ONLY</span>
      </div>
      <p className="mt-2 max-w-2xl text-sm text-[#cfcfd4]">This is the part that's just for listeners. Save the tracks you love, build your own playlists in your own order, and line up what's next in your queue. No waiting for a host to play it — you pick it, you play it, you replay it. Loudman doesn't give listeners any of this.</p>

      <div className="mt-4 flex flex-col gap-2 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-3 sm:flex-row sm:items-center">
        <label htmlFor="library-listener-name" className="inline-flex shrink-0 items-center gap-1.5 text-sm font-semibold"><Library size={15} className="text-[var(--accent)]" /> Your name — this library is yours</label>
        <input id="library-listener-name" {...FIELDS.createPlaylist.ownerName} value={listenerName} onChange={(e) => onListenerNameChange(e.target.value)} placeholder="Your name — your saved tracks, playlists and queue live under it" className="min-w-0 flex-1 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]" />
        {hasName && <span className="text-xs text-[var(--dim)]">{mySaves.length} saved · {myPlaylists.length} playlists · {myQueue.length} queued</span>}
      </div>

      {!hasName ? (
        <div className="mt-6 rounded-[var(--radius)] border border-dashed border-[var(--border)] px-4 py-10 text-center">
          <Library size={32} className="mx-auto text-[var(--dim)]" />
          <p className="mt-3 font-semibold">Set your name to start your library</p>
          <p className="mx-auto mt-1 max-w-sm text-sm text-[var(--dim)]">Your saved tracks, playlists and queue are kept under your name — same name you use for comments and follows. Type it above, then hit Save on any track on an artist's profile.</p>
          <button type="button" onClick={onGoListen} className="mt-4 rounded-[var(--radius)] bg-[var(--accent)] px-4 py-2 font-semibold text-[var(--on-accent)]">Go to Home</button>
        </div>
      ) : (
        <>
          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4"><p className="text-sm text-[var(--dim)]">Saved in your library</p><p className="font-display mt-1 text-3xl">{mySaves.length}</p><p className="mt-1 text-xs text-[var(--dim)]">Tracks you hit Save on</p></div>
            <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4"><p className="text-sm text-[var(--dim)]">Your playlists</p><p className="font-display mt-1 text-3xl">{myPlaylists.length}</p><p className="mt-1 text-xs text-[var(--dim)]">{playlists.length} playlists on the platform total</p></div>
            <div className="rounded-[var(--radius)] border border-[var(--accent)] bg-[#1a0f08] p-4"><p className="text-sm text-[#e8d9cf]">Up Next — your queue</p><p className="font-display mt-1 text-3xl text-white">{myQueue.length}</p><p className="mt-1 text-xs text-[#e8d9cf]">Plays next when you hit Next or a track ends</p></div>
          </div>

          {/* Your badges — the listener trophy shelf */}
          <div className="mt-4 rounded-[var(--radius)] border-2 border-[var(--accent)] bg-[var(--surface)] p-4">
            <div className="flex flex-wrap items-center gap-2">
              <Medal size={19} className="text-[var(--accent)]" />
              <h3 className="font-display text-base">YOUR BADGES — {listenerName.trim().toUpperCase()}</h3>
              {myProfile && myRank > 0 && <span className="rounded-full bg-[var(--accent)] px-2 py-0.5 text-[10px] font-bold text-[var(--on-accent)]">#{myRank} LISTENER · {myProfile.score} PTS</span>}
              {myProfile && <span className="rounded-full border border-[var(--border)] px-2 py-0.5 text-[10px] font-bold text-[var(--dim)]">{myProfile.badges.length} EARNED</span>}
            </div>
            <p className="mt-1 text-sm text-[var(--dim)]">This is your listener profile. Every badge here was earned from real activity under your name — tipping, boosting, buying, commenting, reacting, following, saving, playlists, requests and battle votes. Battle champions get the crown, hosts get the trophies — listeners get the badges, and the top listener takes the Top Listener trophy on the Charts.</p>
            {myProfile ? (
              <ListenerBadgeShelf badges={myProfile.badges} />
            ) : (
              <p className="mt-2 text-sm text-[var(--dim)]">No activity under this name yet — tip an artist, comment on a track, react, follow someone, save a track or vote in a battle and your first badge lands here.</p>
            )}
            {myProfile && myProfile.badges.length > 0 && (
              <p className="mt-2 text-xs text-[var(--dim)]">{myProfile.totalActions} actions so far · {money(myProfile.totalSpendCents)} total support — {myProfile.tipsCount} tips · {myProfile.boostsCount} boosts · {myProfile.commentsCount} comments · {myProfile.reactionsCount} reactions · {myProfile.followsCount} follows · {myProfile.savesCount} saved · {myProfile.playlistsCount} playlists · {myProfile.requestsCount} requests · {myProfile.battleVotesCount} battle votes</p>
            )}
          </div>
          {libError && <p role="alert" className="mt-3 text-sm text-[var(--accent)]">{libError}</p>}

          {/* Up Next Queue */}
          <div className="mt-6 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
            <div className="flex flex-wrap items-center gap-2">
              <ListOrdered size={18} className="text-[var(--accent)]" />
              <h3 className="font-display text-base">UP NEXT — YOUR QUEUE</h3>
              <span className="text-xs text-[var(--dim)]">In order · Next button and track-end play from here first</span>
              {myQueue.length > 0 && (confirmClearQueue ? <button type="button" onClick={() => clearQueueMut.mutate()} disabled={clearQueueMut.isPending} className="ml-auto rounded-full bg-[var(--accent)] px-3 py-1.5 text-xs font-bold text-[var(--on-accent)] disabled:opacity-50">Tap again to clear all</button> : <button type="button" onClick={() => setConfirmClearQueue(true)} className="ml-auto rounded-full border border-[var(--border)] px-3 py-1.5 text-xs font-semibold">Clear queue</button>)}
            </div>
            {myQueue.length === 0 ? <p className="mt-3 text-sm text-[var(--dim)]">Your queue is empty. Hit <span className="font-semibold text-[var(--text)]">Queue</span> on any track on an artist's profile, or Play All on a playlist, and it lines up here.</p> : (
              <ul className="mt-3 space-y-2">
                {myQueue.map((q, idx) => (
                  <li key={q.id} className="flex items-center gap-3 rounded-[var(--radius)] bg-[var(--bg)] px-3 py-2">
                    <span className="font-display w-6 shrink-0 text-center text-[var(--accent)]">{idx + 1}</span>
                    <img src={q.coverUrl ?? defaultCover} alt="" className="h-10 w-10 shrink-0 rounded object-cover" />
                    <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold">{q.trackTitle ?? "Track removed"}</p><p className="truncate text-xs text-[var(--dim)]">{q.trackArtistName ?? ""}</p></div>
                    <button type="button" aria-label={`Move ${q.trackTitle ?? "track"} up in queue`} onClick={() => moveQueue.mutate({ id: q.id, direction: "up" })} disabled={idx === 0 || moveQueue.isPending} className="p-1.5 text-[var(--dim)] disabled:opacity-30"><ArrowUp size={15} /></button>
                    <button type="button" aria-label={`Move ${q.trackTitle ?? "track"} down in queue`} onClick={() => moveQueue.mutate({ id: q.id, direction: "down" })} disabled={idx === myQueue.length - 1 || moveQueue.isPending} className="p-1.5 text-[var(--dim)] disabled:opacity-30"><ArrowDown size={15} /></button>
                    <button type="button" aria-label={`Play ${q.trackTitle ?? "track"} now from queue`} onClick={() => playQueueItem(q)} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] text-[var(--on-accent)]">{playing && currentId === q.trackId ? <Pause size={15} /> : <Play size={15} className="ml-0.5" />}</button>
                    <button type="button" aria-label={`Remove ${q.trackTitle ?? "track"} from queue`} onClick={() => removeQueue.mutate(q.id)} className="p-1.5 text-[var(--dim)]"><Trash2 size={15} /></button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Saved / Library */}
          <h3 className="font-display mt-8 text-base">SAVED TRACKS — YOUR LIBRARY</h3>
          <p className="mt-1 text-sm text-[var(--dim)]">Every track you saved. Play it anytime, add it to a playlist, or line it up next.</p>
          {mySaves.length === 0 ? (
            <div className="mt-3 rounded-[var(--radius)] border border-dashed border-[var(--border)] px-4 py-8 text-center"><Bookmark size={28} className="mx-auto text-[var(--dim)]" /><p className="mt-2 font-semibold">Nothing saved yet</p><p className="mx-auto mt-1 max-w-xs text-sm text-[var(--dim)]">Hit Save on any track on an artist's profile and it lands here, ready whenever you are.</p><button type="button" onClick={onGoListen} className="mt-3 rounded-[var(--radius)] bg-[var(--accent)] px-4 py-2 text-sm font-bold text-[var(--on-accent)]">Browse artists</button></div>
          ) : (
            <ul className="mt-3 space-y-2">
              {mySaves.map((s) => { const t = tracks.find((x) => x.id === s.trackId); return (
                <li key={s.id} className="flex items-center gap-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5">
                  <img src={s.coverUrl ?? defaultCover} alt="" className="h-11 w-11 shrink-0 rounded object-cover" />
                  <div className="min-w-0 flex-1"><p className="truncate text-sm font-bold">{s.trackTitle ?? "Track removed"}</p><p className="truncate text-xs text-[var(--dim)]">{s.trackArtistName ?? ""} · saved {new Date(s.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })}</p></div>
                  {t && <button type="button" aria-label={`Add ${s.trackTitle} to a playlist from library`} onClick={() => onOpenPlaylists(t)} className="hidden shrink-0 rounded-full border border-[var(--border)] px-2.5 py-1.5 text-xs font-semibold sm:inline-flex"><ListPlus size={13} className="mr-1 text-[var(--accent)]" /> Playlist</button>}
                  {t && <button type="button" aria-label={`Add ${s.trackTitle} to queue from library`} onClick={() => addQueue.mutate(s.trackId)} disabled={addQueue.isPending} className="hidden shrink-0 rounded-full border border-[var(--border)] px-2.5 py-1.5 text-xs font-semibold disabled:opacity-50 sm:inline-flex"><ListOrdered size={13} className="mr-1 text-[var(--accent)]" /> Queue</button>}
                  <button type="button" aria-label={`Remove ${s.trackTitle} from your library`} onClick={() => unsave.mutate(s.trackId)} className="p-1.5 text-[var(--dim)]"><BookmarkCheck size={16} className="text-[var(--accent)]" /></button>
                  <button type="button" aria-label={`Play saved track ${s.trackTitle}`} onClick={() => playSaved(s)} disabled={!t} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--surface2)] disabled:opacity-40">{playing && currentId === s.trackId ? <Pause size={15} /> : <Play size={15} className="ml-0.5" />}</button>
                </li> ); })}
            </ul>
          )}

          {/* Create playlist */}
          <form onSubmit={(e) => { e.preventDefault(); if (!plTitle.trim()) { setPlError("Give your playlist a name first."); return; } setPlError(""); createPl.mutate(); }} className="mt-8 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
            <h3 className="font-display text-base">CREATE A PLAYLIST</h3>
            <p className="mt-1 text-sm text-[var(--dim)]">Your collection, your order. Name it for a mood, a drive, a workout — whatever it's for.</p>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <div><label htmlFor="library-new-playlist-title" className="text-sm font-medium">Playlist name</label><input id="library-new-playlist-title" {...FIELDS.createPlaylist.title} value={plTitle} onChange={(e) => setPlTitle(e.target.value)} placeholder="e.g. My Favorites, Late Night, Gym" className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]" /></div>
              <div><label htmlFor="library-new-playlist-desc" className="text-sm font-medium">Description (optional)</label><input id="library-new-playlist-desc" {...FIELDS.createPlaylist.description} value={plDesc} onChange={(e) => setPlDesc(e.target.value)} placeholder="What is this one for?" className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]" /></div>
            </div>
            {plError && <p role="alert" className="mt-2 text-sm text-[var(--accent)]">{plError}</p>}
            <button type="submit" disabled={createPl.isPending} className="mt-3 inline-flex items-center gap-1.5 rounded-[var(--radius)] bg-[var(--accent)] px-4 py-2 text-sm font-bold text-[var(--on-accent)] disabled:opacity-50"><Plus size={15} /> {createPl.isPending ? "Creating…" : "Create playlist"}</button>
          </form>

          {/* My playlists */}
          <h3 className="font-display mt-8 text-base">YOUR PLAYLISTS</h3>
          {myPlaylists.length === 0 ? <p className="mt-2 text-sm text-[var(--dim)]">No playlists yet — create one above, or hit Playlist on any track and create it right there with the track inside.</p> : (
            <div className="mt-3 space-y-3">
              {myPlaylists.map((pl) => {
                const expanded = expandedPlaylistId === pl.id;
                const editing = editingPlaylistId === pl.id;
                return (
                  <article key={pl.id} className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
                    <div className="flex flex-wrap items-start gap-3">
                      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[var(--radius)] bg-[var(--surface2)]"><ListMusic size={20} className="text-[var(--accent)]" /></span>
                      <div className="min-w-0 flex-1">
                        <h4 className="truncate font-bold">{pl.title}</h4>
                        <p className="text-xs text-[var(--dim)]">{pl.trackCount} track{pl.trackCount === 1 ? "" : "s"} · by {pl.ownerName} · {new Date(pl.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}</p>
                        {pl.description && <p className="mt-0.5 text-sm text-[#cfcfd4]">{pl.description}</p>}
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        <button type="button" aria-label={`Play all of playlist ${pl.title}`} onClick={() => queuePlaylistMut.mutate(pl.id)} disabled={pl.trackCount === 0 || queuePlaylistMut.isPending} className="inline-flex items-center gap-1 rounded-full bg-[var(--accent)] px-3 py-1.5 text-xs font-bold text-[var(--on-accent)] disabled:opacity-40"><Play size={13} /> Play All</button>
                        <button type="button" aria-expanded={expanded} aria-label={expanded ? `Hide tracks in ${pl.title}` : `Show tracks in ${pl.title}`} onClick={() => setExpandedPlaylistId(expanded ? null : pl.id)} className="rounded-full border border-[var(--border)] px-3 py-1.5 text-xs font-semibold">{expanded ? "Hide" : "Show"} tracks</button>
                        <button type="button" aria-label={`Edit playlist ${pl.title}`} onClick={() => { if (editing) { setEditingPlaylistId(null); } else { setEditingPlaylistId(pl.id); setEditTitle(pl.title); setEditDesc(pl.description); } }} className="inline-flex items-center gap-1 rounded-full border border-[var(--border)] px-3 py-1.5 text-xs font-semibold"><Pencil size={12} /> Edit</button>
                        {confirmDeletePlaylistId === pl.id ? <button type="button" onClick={() => deletePl.mutate(pl.id)} disabled={deletePl.isPending} className="rounded-full bg-[var(--accent)] px-3 py-1.5 text-xs font-bold text-[var(--on-accent)] disabled:opacity-50">Delete?</button> : <button type="button" aria-label={`Delete playlist ${pl.title}`} onClick={() => setConfirmDeletePlaylistId(pl.id)} className="p-1.5 text-[var(--dim)]"><Trash2 size={15} /></button>}
                      </div>
                    </div>
                    {editing && (
                      <form onSubmit={(e) => { e.preventDefault(); if (!editTitle.trim()) { setLibError("The playlist name can't be empty."); return; } updatePl.mutate(pl.id); }} className="mt-3 flex flex-col gap-2 rounded-[var(--radius)] bg-[var(--bg)] p-3 sm:flex-row">
                        <label htmlFor={`edit-playlist-title-${pl.id}`} className="sr-only">Playlist name for {pl.title}</label>
                        <input id={`edit-playlist-title-${pl.id}`} {...FIELDS.updatePlaylist.title} value={editTitle} onChange={(e) => setEditTitle(e.target.value)} className="flex-1 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm outline-none focus:border-[var(--accent)]" />
                        <label htmlFor={`edit-playlist-desc-${pl.id}`} className="sr-only">Playlist description for {pl.title}</label>
                        <input id={`edit-playlist-desc-${pl.id}`} {...FIELDS.updatePlaylist.description} value={editDesc} onChange={(e) => setEditDesc(e.target.value)} placeholder="Description" className="flex-1 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm outline-none focus:border-[var(--accent)]" />
                        <button type="submit" disabled={updatePl.isPending} className="rounded-[var(--radius)] bg-[var(--accent)] px-4 py-2 text-sm font-bold text-[var(--on-accent)] disabled:opacity-50">Save</button>
                      </form>
                    )}
                    {expanded && (
                      pl.items.length === 0 ? <p className="mt-3 text-sm text-[var(--dim)]">This playlist is empty — hit Playlist on any track on an artist's profile to add to it.</p> : (
                        <ul className="mt-3 divide-y divide-[var(--border)] border-t border-[var(--border)]">
                          {pl.items.map((item, idx) => { const t = tracks.find((x) => x.id === item.trackId); return (
                            <li key={item.id} className="flex items-center gap-3 py-2">
                              <span className="w-5 shrink-0 text-center text-xs font-bold text-[var(--dim)]">{idx + 1}</span>
                              <img src={item.coverUrl ?? defaultCover} alt="" className="h-9 w-9 shrink-0 rounded object-cover" />
                              <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold">{item.trackTitle ?? "Track removed"}</p><p className="truncate text-xs text-[var(--dim)]">{item.trackArtistName ?? ""} · {item.genre}</p></div>
                              {t && <button type="button" aria-label={`Queue ${item.trackTitle} from playlist ${pl.title}`} onClick={() => addQueue.mutate(item.trackId)} className="p-1.5 text-[var(--dim)]"><ListOrdered size={15} /></button>}
                              <button type="button" aria-label={`Remove ${item.trackTitle} from playlist ${pl.title}`} onClick={() => removeFromPl.mutate(item.id)} className="p-1.5 text-[var(--dim)]"><Trash2 size={14} /></button>
                              <button type="button" aria-label={`Play ${item.trackTitle} from playlist ${pl.title}`} onClick={() => { if (t) onPlay(t); }} disabled={!t} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--surface2)] disabled:opacity-40">{playing && currentId === item.trackId ? <Pause size={14} /> : <Play size={14} className="ml-0.5" />}</button>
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
              <h3 className="font-display mt-8 text-base">PLAYLISTS FROM OTHER LISTENERS</h3>
              <p className="mt-1 text-sm text-[var(--dim)]">See what other people are putting together. Play All loads their order into your queue.</p>
              <div className="mt-3 space-y-2">
                {otherPlaylists.slice(0, 10).map((pl) => { const ownerProfile = profileByName.get(pl.ownerName.trim().toLowerCase()); return (
                  <div key={pl.id} className="flex items-center gap-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5">
                    <ListMusic size={17} className="shrink-0 text-[var(--accent)]" />
                    <div className="min-w-0 flex-1"><p className="truncate text-sm font-bold">{pl.title}</p><p className="truncate text-xs text-[var(--dim)]">by {pl.ownerName} · {pl.trackCount} tracks{pl.description ? ` · ${pl.description}` : ""}</p>{ownerProfile && ownerProfile.badges.length > 0 && <div className="mt-1"><BadgeRow badges={ownerProfile.badges} limit={3} /></div>}</div>
                    <button type="button" aria-label={`Play playlist ${pl.title} by ${pl.ownerName}`} onClick={() => queuePlaylistMut.mutate(pl.id)} disabled={pl.trackCount === 0 || queuePlaylistMut.isPending} className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--accent)] px-3 py-1.5 text-xs font-bold text-[var(--on-accent)] disabled:opacity-40"><Play size={12} /> Play All</button>
                  </div> ); })}
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
}

function RankBadge({ rank }: { rank: number }) {
  if (rank === 0) return <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] text-[var(--on-accent)]"><Crown size={16} /></span>;
  if (rank === 1) return <span className="font-display flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#c0c0c8] text-black text-sm">2</span>;
  if (rank === 2) return <span className="font-display flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#b87333] text-white text-sm">3</span>;
  return <span className="font-display flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--surface2)] text-sm text-[var(--dim)]">{rank + 1}</span>;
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
      <span title={badge.detail} className="inline-flex items-center gap-1 rounded-full bg-[var(--accent)] px-2 py-0.5 text-[10px] font-bold text-[var(--on-accent)]">
        <BadgeIcon icon={badge.icon} size={11} /> {badge.label.toUpperCase()}
      </span>
    );
  }
  if (badge.kind === "trophy") {
    return (
      <span title={badge.detail} className="inline-flex items-center gap-1 rounded-full border border-[var(--accent)] bg-[#1a0f08] px-2 py-0.5 text-[10px] font-bold text-[#ffb38a]">
        <BadgeIcon icon={badge.icon} size={11} /> {badge.label}
      </span>
    );
  }
  return (
    <span title={badge.detail} className="inline-flex items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--surface2)] px-2 py-0.5 text-[10px] font-semibold text-[var(--text)]">
      <span className="text-[var(--accent)]"><BadgeIcon icon={badge.icon} size={11} /></span> {badge.label}
    </span>
  );
}

function BadgeRow({ badges, limit = 4 }: { badges: Badge[]; limit?: number }) {
  if (badges.length === 0) return null;
  const shown = badges.slice(0, limit);
  const extra = badges.length - shown.length;
  return (
    <span className="flex flex-wrap items-center gap-1">
      {shown.map((b) => <BadgePill key={b.key} badge={b} />)}
      {extra > 0 && <span className="rounded-full border border-[var(--border)] px-2 py-0.5 text-[10px] font-semibold text-[var(--dim)]">+{extra} more</span>}
    </span>
  );
}

// The full shelf on a profile: every crown, trophy and badge with what it
// was earned for. Crowns get their own banner — holding a battle crown is
// the biggest flex on the platform.
function TrophyCase({ artist }: { artist: Artist }) {
  if (artist.badges.length === 0 && artist.crowns.length === 0) {
    return (
      <div className="mt-3 rounded-[var(--radius)] border border-dashed border-[var(--border)] px-3 py-2.5">
        <p className="flex items-center gap-1.5 text-xs font-bold text-[var(--dim)]"><Trophy size={13} /> TROPHY CASE — EMPTY FOR NOW</p>
        <p className="mt-1 text-xs text-[var(--dim)]">Badges and trophies land here from real activity — plays, followers, tips, shop sales{artist.isHost ? ", boosts and tune-ins on the station" : ""}, and winning a Battle of the Songs puts a crown right on this profile.</p>
      </div>
    );
  }
  return (
    <div className="mt-3">
      {artist.crowns.map((c) => (
        <div key={c.genre} className="mb-2 flex items-center gap-3 rounded-[var(--radius)] border-2 border-[var(--accent)] bg-[#1a0f08] px-3 py-2.5">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] text-[var(--on-accent)]"><Crown size={20} /></span>
          <div className="min-w-0 flex-1">
            <p className="font-display text-sm text-white">{c.genre.toUpperCase()} BATTLE CHAMPION</p>
            <p className="truncate text-xs text-[#e8d9cf]">“{c.trackTitle}” holds the crown{c.streak >= 2 ? ` — ${c.streak} straight wins` : ""} · crown sits on this profile while they defend it</p>
          </div>
          <Trophy size={18} className="shrink-0 text-[var(--accent)]" />
        </div>
      ))}
      <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2.5">
        <p className="flex flex-wrap items-center gap-2 text-xs font-bold text-[var(--dim)]">
          <Trophy size={13} className="text-[var(--accent)]" /> TROPHY CASE — {artist.badges.length} EARNED
          {artist.battleWins > 0 && <span className="font-semibold normal-case text-[var(--dim)]">· {artist.battleWins} battle win{artist.battleWins === 1 ? "" : "s"}</span>}
        </p>
        <ul className="mt-2 grid gap-1.5 sm:grid-cols-2">
          {artist.badges.map((b) => (
            <li key={b.key} className="flex items-start gap-2 rounded bg-[var(--surface)] px-2 py-1.5">
              <span className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${b.kind === "crown" ? "bg-[var(--accent)] text-[var(--on-accent)]" : b.kind === "trophy" ? "bg-[#1a0f08] text-[#ffb38a] ring-1 ring-[var(--accent)]" : "bg-[var(--surface2)] text-[var(--accent)]"}`}>
                <BadgeIcon icon={b.icon} size={13} />
              </span>
              <span className="min-w-0">
                <span className="block truncate text-xs font-bold">{b.label}</span>
                <span className="block text-[11px] leading-snug text-[var(--dim)]">{b.detail}</span>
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
    return <p className="mt-2 text-sm text-[var(--dim)]">{emptyText ?? "No badges yet — tip, boost, comment, react, follow, save, build a playlist, request a song or vote in a battle and the first badge lands here."}</p>;
  }
  return (
    <ul className="mt-2 grid gap-1.5 sm:grid-cols-2">
      {badges.map((b) => (
        <li key={b.key} className="flex items-start gap-2 rounded-[var(--radius)] bg-[var(--bg)] px-2.5 py-2">
          <span className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${b.kind === "trophy" ? "bg-[#1a0f08] text-[#ffb38a] ring-1 ring-[var(--accent)]" : "bg-[var(--surface2)] text-[var(--accent)]"}`}>
            <BadgeIcon icon={b.icon} size={13} />
          </span>
          <span className="min-w-0">
            <span className="block truncate text-xs font-bold">{b.label}</span>
            <span className="block text-[11px] leading-snug text-[var(--dim)]">{b.detail}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

function ChartBar({ value, max }: { value: number; max: number }) {
  const pct = max > 0 ? Math.max(4, Math.round((value / max) * 100)) : 0;
  return (
    <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface2)]" aria-hidden="true">
      <div className="h-full rounded-full bg-[var(--accent)]" style={{ width: `${pct}%` }} />
    </div>
  );
}

function StatCard({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-3">
      <p className="text-[11px] font-bold uppercase tracking-wide text-[var(--dim)]">{label}</p>
      <p className="font-display mt-1 text-xl leading-none sm:text-2xl">{value}</p>
      {sub && <p className="mt-1 text-[11px] leading-snug text-[var(--dim)]">{sub}</p>}
    </div>
  );
}

function ChartsTab({
  charts,
  stats,
  tracks,
  artists,
  onPlay,
  onSeeArtist,
  onGoListen,
}: {
  charts: Charts;
  stats: Platform["stats"];
  tracks: Track[];
  artists: Artist[];
  onPlay: (t: Track) => void;
  onSeeArtist: (artistId: number) => void;
  onGoListen: () => void;
}) {
  const artistById = new Map(artists.map((a) => [a.id, a]));
  const crownHolders = artists.filter((a) => a.crowns.length > 0);
  const trophyHosts = artists.filter((a) => a.isHost && a.badges.some((b) => b.kind === "trophy"));
  const topListener = charts.topListenersOverall[0];
  const [artistCat, setArtistCat] = useState<"plays" | "followers" | "tips" | "earnings" | "reactions">("plays");
  const [hostCat, setHostCat] = useState<"boostEarnings" | "followers" | "plays" | "tuneIns">("boostEarnings");
  const [listenerCat, setListenerCat] = useState<"overall" | "support" | "tips" | "comments" | "reactions">("overall");

  const playById = (id: number) => {
    const t = tracks.find((x) => x.id === id);
    if (t) onPlay(t);
  };

  const artistList = artistCat === "plays" ? charts.topArtistsByPlays : artistCat === "followers" ? charts.topArtistsByFollowers : artistCat === "tips" ? charts.topArtistsByTips : artistCat === "earnings" ? charts.topArtistsByEarnings : charts.topArtistsByReactions;
  const artistMetric = (a: ArtistChart) => artistCat === "plays" ? `${a.totalPlays.toLocaleString()} plays` : artistCat === "followers" ? `${a.followerCount} followers` : artistCat === "tips" ? `${money(a.tipsGrossCents)} tipped` : artistCat === "earnings" ? `${money(a.totalEarningsCents)} earned` : `${a.totalReactions} reactions`;
  const artistValue = (a: ArtistChart) => artistCat === "plays" ? a.totalPlays : artistCat === "followers" ? a.followerCount : artistCat === "tips" ? a.tipsGrossCents : artistCat === "earnings" ? a.totalEarningsCents : a.totalReactions;
  const artistMax = Math.max(1, ...artistList.map(artistValue));

  const hostList = hostCat === "boostEarnings" ? charts.topHostsByBoostEarnings : hostCat === "followers" ? charts.topHostsByFollowers : hostCat === "plays" ? charts.topHostsByPlays : charts.topHostsByTuneIns;
  const hostMetric = (h: HostChart) => hostCat === "boostEarnings" ? `${money(h.boostEarningsCents)} kept from boosts` : hostCat === "followers" ? `${h.followerCount} followers` : hostCat === "plays" ? `${h.totalPlays.toLocaleString()} plays` : `${h.tunedInCount} tune-ins`;
  const hostValue = (h: HostChart) => hostCat === "boostEarnings" ? h.boostEarningsCents : hostCat === "followers" ? h.followerCount : hostCat === "plays" ? h.totalPlays : h.tunedInCount;
  const hostMax = Math.max(1, ...hostList.map(hostValue));

  const listenerList = listenerCat === "overall" ? charts.topListenersOverall : listenerCat === "support" ? charts.topListenersBySupport : listenerCat === "tips" ? charts.topListenersByTips : listenerCat === "comments" ? charts.topListenersByComments : charts.topListenersByReactions;
  const listenerMetric = (l: ListenerChart) => listenerCat === "overall" ? `${l.score} pts` : listenerCat === "support" ? `${money(l.totalSpendCents)} spent supporting` : listenerCat === "tips" ? `${money(l.tipsCents)} tipped` : listenerCat === "comments" ? `${l.commentsCount} comments` : `${l.reactionsCount} reactions`;
  const listenerValue = (l: ListenerChart) => listenerCat === "overall" ? l.score : listenerCat === "support" ? l.totalSpendCents : listenerCat === "tips" ? l.tipsCents : listenerCat === "comments" ? l.commentsCount : l.reactionsCount;
  const listenerMax = Math.max(1, ...listenerList.map(listenerValue));

  const topPlays = charts.topTracksByPlays.slice(0, 20);
  const topPlaysMax = Math.max(1, ...topPlays.map((t) => t.plays));

  const miniTrackCharts: { title: string; list: TrackChart[]; metric: (t: TrackChart) => string; value: (t: TrackChart) => number }[] = [
    { title: "TOP 20 TRACKS BY LIKES", list: charts.topTracksByLikes.slice(0, 20), metric: (t) => `${t.likes} likes`, value: (t) => t.likes },
    { title: "TOP 20 TRACKS BY REACTIONS", list: charts.topTracksByReactions.slice(0, 20), metric: (t) => `${t.reactionsTotal} reactions`, value: (t) => t.reactionsTotal },
    { title: "TOP 20 MOST TALKED ABOUT", list: charts.topTracksByComments.slice(0, 20), metric: (t) => `${t.commentCount} comments`, value: (t) => t.commentCount },
    { title: "TOP 20 TRACKS BY BOOSTS", list: charts.topTracksByBoosts.slice(0, 20), metric: (t) => `${money(t.boostTotalCents)} boosted`, value: (t) => t.boostTotalCents },
  ];

  return (
    <section aria-label="Charts" className="pt-4">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="font-display text-xl">CHARTS</h2>
        <span className="rounded-full bg-[var(--accent)] px-3 py-1 text-xs font-bold text-[var(--on-accent)]">TOP 20 IN EVERY CATEGORY</span>
      </div>
      <p className="mt-2 max-w-2xl text-sm text-[#cfcfd4]">All-time charts from what's actually happening on the platform — every chart shows its top 20, and every play, like, reaction, comment, tip, boost, follow, save and sale counts. No fake numbers: play a track, tip an artist, or boost a station and the charts move.</p>

      {/* ALL THE STATS */}
      <h3 className="font-display mt-6 flex items-center gap-2 text-base"><BarChart3 size={18} className="text-[var(--accent)]" /> ALL THE STATS</h3>
      <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
        <StatCard label="Tracks" value={String(stats.trackCount)} sub="Uploaded on the platform" />
        <StatCard label="Artists" value={String(stats.artistCount)} sub="Profiles created" />
        <StatCard label="Hosts" value={String(stats.hostCount)} sub={`${money(stats.hostMrrCents)}/mo in host plans`} />
        <StatCard label="Live now" value={String(stats.liveNowCount)} sub="Stations on air right now" />
        <StatCard label="Listening now" value={String(stats.listeningNowCount)} sub="People tuned in to a live station at this moment" />
        <StatCard label="Auto DJ on" value={String(stats.autoDjCount)} sub="Stations playing themselves right now — host stepped away, music keeps going" />
        <StatCard label="Total plays" value={stats.totalPlays.toLocaleString()} sub="Every play counted on play" />
        <StatCard label="Total likes" value={stats.totalLikes.toLocaleString()} sub="Likes on tracks" />
        <StatCard label="Tips — gross" value={money(stats.tipsGrossCents)} sub={`${money(stats.artistTipsCents)} kept by artists · ${money(stats.platformCutCents)} platform 10%`} />
        <StatCard label="Boosts" value={String(stats.boostCount)} sub={`${money(stats.boostsGrossCents)} boosted · ${stats.boostedTrackCount} tracks boosted`} />
        <StatCard label="Hosts keep from boosts" value={money(stats.hostBoostEarningsCents)} sub={`${money(stats.boostPlatformCutCents)} platform 10%`} />
        <StatCard label="Shop items" value={String(stats.shopProductCount)} sub={`${stats.shopOrderCount} orders`} />
        <StatCard label="Shop sales — gross" value={money(stats.shopGrossCents)} sub={`${money(stats.shopArtistEarningsCents)} kept by artists · ${money(stats.shopPlatformCutCents)} platform 10%`} />
        <StatCard label="Comments" value={String(stats.commentCount)} sub="Posted on tracks" />
        <StatCard label="Reactions" value={String(stats.reactionCount)} sub="Fire · Love · Hype · Respect" />
        <StatCard label="Follows" value={String(stats.followCount)} sub="Listeners following artists" />
        <StatCard label="Playlists" value={String(stats.playlistCount)} sub={`${stats.librarySaveCount} tracks saved to libraries`} />
        <StatCard label="In queues" value={String(stats.queueItemCount)} sub="Tracks lined up Up Next" />
        <StatCard label="Song requests" value={String(stats.songRequestCount)} sub={`${stats.pendingSongRequestCount} waiting on hosts`} />
        <StatCard label="Battles decided" value={String(stats.battlesDecidedCount)} sub={`${stats.activeBattleCount} matchups live · ${stats.battleVoteCount.toLocaleString()} battle votes cast — first to 1,000 wins`} />
        <StatCard label="Crowns held" value={String(stats.crownsHeldCount)} sub="Battle crowns sitting on profiles right now" />
        <StatCard label="Trophies earned" value={String(stats.trophiesEarnedCount)} sub="Top-tier achievements by artists, hosts & listeners" />
        <StatCard label="Badges earned" value={String(stats.badgesEarnedCount)} sub="Crowns, trophies & badges earned from real activity" />
        <StatCard label="Reports waiting" value={String(stats.pendingReports)} sub="In the owner review queue" />
      </div>

      {/* HALL OF FAME — crowns, host trophies, top listener badges */}
      <div className="mt-8 rounded-[var(--radius)] border-2 border-[var(--accent)] bg-[#1a0f08] p-4">
        <div className="flex flex-wrap items-center gap-2">
          <Crown size={20} className="text-[var(--accent)]" />
          <h3 className="font-display text-lg text-white">HALL OF FAME — CROWNS, TROPHIES &amp; BADGES</h3>
          <span className="rounded-full bg-[var(--accent)] px-2 py-0.5 text-[10px] font-bold text-[var(--on-accent)]">EARNED, NEVER GIVEN</span>
        </div>
        <p className="mt-1 max-w-2xl text-sm text-[#e8d9cf]">Battle champions wear the crown on their profile. Hosts stack station trophies. Top listeners carry badges. Every one of them comes from real plays, votes, tips, boosts, follows and sales on this platform — the full shelf lives on each profile.</p>
        <div className="mt-4 grid gap-3 lg:grid-cols-3">
          <div className="rounded-[var(--radius)] bg-[var(--surface)] p-3">
            <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-[var(--dim)]"><Crown size={13} className="text-[var(--accent)]" /> Crown holders</p>
            {crownHolders.length === 0 ? <p className="mt-2 text-sm text-[var(--dim)]">No crown held yet — the first battle decided in any category puts a crown on the winner's profile.</p> : (
              <ul className="mt-2 space-y-2">
                {crownHolders.map((a) => (
                  <li key={a.id} className="flex items-center gap-2">
                    <img src={a.avatarUrl ?? defaultAvatar} alt="" className="h-8 w-8 shrink-0 rounded-full object-cover" />
                    <div className="min-w-0 flex-1">
                      <button type="button" onClick={() => onSeeArtist(a.id)} className="truncate text-sm font-bold text-[var(--accent)]">{a.name}</button>
                      <p className="truncate text-xs text-[var(--dim)]">{a.crowns.map((c) => `${c.genre} — “${c.trackTitle}”`).join(" · ")}</p>
                    </div>
                    <Crown size={15} className="shrink-0 text-[var(--accent)]" />
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="rounded-[var(--radius)] bg-[var(--surface)] p-3">
            <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-[var(--dim)]"><Trophy size={13} className="text-[var(--accent)]" /> Host trophies</p>
            {trophyHosts.length === 0 ? <p className="mt-2 text-sm text-[var(--dim)]">No host trophies yet — boosts kept, tune-ins and live sessions earn them.</p> : (
              <ul className="mt-2 space-y-2.5">
                {trophyHosts.slice(0, 5).map((a) => (
                  <li key={a.id}>
                    <p className="truncate text-sm font-bold">{a.stationName || a.name} <span className="text-xs font-semibold text-[var(--dim)]">· {a.name}</span></p>
                    <div className="mt-1"><BadgeRow badges={a.badges.filter((b) => b.kind === "trophy")} limit={3} /></div>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="rounded-[var(--radius)] bg-[var(--surface)] p-3">
            <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-[var(--dim)]"><Medal size={13} className="text-[var(--accent)]" /> Top listener</p>
            {!topListener ? <p className="mt-2 text-sm text-[var(--dim)]">No listener badges yet — the first tip, comment, reaction, save or battle vote starts a listener's shelf.</p> : (
              <>
                <p className="mt-2 text-sm font-bold">{topListener.displayName} <span className="text-xs font-semibold text-[var(--dim)]">· {topListener.score} pts · {topListener.badges.length} badges earned</span></p>
                <div className="mt-1.5"><BadgeRow badges={topListener.badges} limit={5} /></div>
                <p className="mt-2 text-xs text-[var(--dim)]">Your own badges live in your Library — set your name there and everything you earn shows on your shelf.</p>
              </>
            )}
          </div>
        </div>
      </div>

      {/* TOP PLAYS */}
      <div className="mt-8 rounded-[var(--radius)] border-2 border-[var(--accent)] bg-[#1a0f08] p-4">
        <div className="flex flex-wrap items-center gap-2">
          <Trophy size={20} className="text-[var(--accent)]" />
          <h3 className="font-display text-lg text-white">TOP 20 PLAYS — #1 TRACKS CHART</h3>
          <span className="rounded-full bg-[var(--accent)] px-2 py-0.5 text-[10px] font-bold text-[var(--on-accent)]">MOST PLAYED</span>
        </div>
        <p className="mt-1 text-sm text-[#e8d9cf]">The most played tracks on the platform, ranked by real plays. Hit play and your listen counts.</p>
        {topPlays.length === 0 || stats.trackCount === 0 ? (
          <p className="mt-4 rounded-[var(--radius)] border border-dashed border-[var(--border)] px-4 py-6 text-center text-sm text-[var(--dim)]">No tracks up yet — upload a track in the Upload tab and it charts here the first time someone plays it.</p>
        ) : (
          <ol className="mt-4 space-y-2">
            {topPlays.map((t, i) => (
              <li key={t.id} className="rounded-[var(--radius)] bg-[var(--surface)] px-3 py-2.5">
                <div className="flex items-center gap-3">
                  <RankBadge rank={i} />
                  <img src={t.coverUrl ?? defaultCover} alt="" className="h-11 w-11 shrink-0 rounded object-cover" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-bold leading-tight">{t.title} <span className="ml-1 rounded-full border border-[var(--border)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--dim)]">{t.genre}</span></p>
                    <p className="truncate text-xs text-[var(--dim)]"><button type="button" onClick={() => onSeeArtist(t.artistId)} className="font-semibold text-[var(--accent)]">{t.artistName}</button> · {t.likes} likes · {t.reactionsTotal} reactions · {t.commentCount} comments{t.boostTotalCents > 0 ? ` · ${money(t.boostTotalCents)} boosted` : ""}</p>
                    <ChartBar value={t.plays} max={topPlaysMax} />
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="font-display text-lg leading-none text-[var(--accent)]">{t.plays.toLocaleString()}</p>
                    <p className="text-[10px] font-bold uppercase tracking-wide text-[var(--dim)]">plays</p>
                  </div>
                  <button type="button" aria-label={`Play chart track ${t.title}`} onClick={() => playById(t.id)} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] text-[var(--on-accent)]"><Play size={17} className="ml-0.5" /></button>
                </div>
              </li>
            ))}
          </ol>
        )}
      </div>

      {/* More track charts */}
      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        {miniTrackCharts.map((chart) => {
          const max = Math.max(1, ...chart.list.map(chart.value));
          return (
            <div key={chart.title}>
              <h3 className="font-display flex items-center gap-2 text-base"><TrendingUp size={16} className="text-[var(--accent)]" /> {chart.title}</h3>
              {chart.list.length === 0 ? <p className="mt-2 text-sm text-[var(--dim)]">No tracks yet.</p> : (
                <ol className="mt-3 space-y-2">
                  {chart.list.map((t, i) => (
                    <li key={t.id} className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2">
                      <div className="flex items-center gap-3">
                        <span className="font-display w-6 shrink-0 text-center text-sm text-[var(--dim)]">{i + 1}</span>
                        <img src={t.coverUrl ?? defaultCover} alt="" className="h-9 w-9 shrink-0 rounded object-cover" />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-semibold">{t.title}</p>
                          <p className="truncate text-xs text-[var(--dim)]">{t.artistName} · {t.plays.toLocaleString()} plays</p>
                          <ChartBar value={chart.value(t)} max={max} />
                        </div>
                        <span className="shrink-0 text-xs font-bold text-[var(--accent)]">{chart.metric(t)}</span>
                        <button type="button" aria-label={`Play ${t.title} from ${chart.title.toLowerCase()}`} onClick={() => playById(t.id)} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--surface2)]"><Play size={14} className="ml-0.5" /></button>
                      </div>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          );
        })}
      </div>

      {/* TOP ARTISTS IN DIFFERENT CATEGORIES */}
      <h3 className="font-display mt-10 flex items-center gap-2 text-lg"><Users size={19} className="text-[var(--accent)]" /> TOP 20 ARTISTS — BY CATEGORY</h3>
      <p className="mt-1 max-w-2xl text-sm text-[var(--dim)]">Same artists, different races — most played, most followed, most tipped, top earners, and most reacted. Pick a category.</p>
      <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label="Top artists category">
        {([["plays", "Most Played"], ["followers", "Most Followed"], ["tips", "Most Tipped"], ["earnings", "Top Earners"], ["reactions", "Most Reacted"]] as const).map(([key, label]) => (
          <button key={key} type="button" aria-pressed={artistCat === key} onClick={() => setArtistCat(key)} className={`rounded-full px-3 py-1.5 text-xs font-bold ${artistCat === key ? "bg-[var(--accent)] text-[var(--on-accent)]" : "border border-[var(--border)] bg-[var(--surface)] text-[var(--dim)]"}`}>{label}</button>
        ))}
      </div>
      {artistList.length === 0 ? <p className="mt-4 text-sm text-[var(--dim)]">No artists yet.</p> : (
        <ol className="mt-4 space-y-2">
          {artistList.slice(0, 20).map((a, i) => (
            <li key={a.id} className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5">
              <div className="flex items-center gap-3">
                <RankBadge rank={i} />
                <img src={a.avatarUrl ?? defaultAvatar} alt="" className="h-11 w-11 shrink-0 rounded-full object-cover" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-bold"><button type="button" onClick={() => onSeeArtist(a.id)} className="text-[var(--accent)]">{a.name}</button>{a.genre && <span className="ml-2 text-xs font-semibold text-[var(--dim)]">{a.genre}</span>}</p>
                  <p className="truncate text-xs text-[var(--dim)]">{a.trackCount} tracks · {a.totalPlays.toLocaleString()} plays · {a.followerCount} followers · {a.totalLikes} likes · {a.totalReactions} reactions · {a.totalComments} comments · {money(a.tipsGrossCents)} tipped · {money(a.totalEarningsCents)} earned total</p>
                  {(artistById.get(a.id)?.badges.length ?? 0) > 0 && <div className="mt-1"><BadgeRow badges={artistById.get(a.id)!.badges} limit={3} /></div>}
                  <ChartBar value={artistValue(a)} max={artistMax} />
                </div>
                <span className="font-display shrink-0 text-sm text-[var(--accent)] sm:text-base">{artistMetric(a)}</span>
              </div>
            </li>
          ))}
        </ol>
      )}

      {/* Genre charts */}
      <h4 className="font-display mt-6 text-base">BY GENRE</h4>
      {charts.genreCharts.length === 0 ? <p className="mt-2 text-sm text-[var(--dim)]">No genres charted yet — genres appear when tracks are uploaded.</p> : (
        <div className="mt-3 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {charts.genreCharts.map((g) => {
            const gMax = Math.max(1, ...charts.genreCharts.map((x) => x.totalPlays));
            return (
              <div key={g.genre} className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-3">
                <p className="font-display text-sm">{g.genre}</p>
                <p className="mt-1 text-xs text-[var(--dim)]">{g.trackCount} tracks · {g.artistCount} artists · {g.totalLikes} likes · {g.totalReactions} reactions</p>
                <p className="font-display mt-2 text-xl text-[var(--accent)]">{g.totalPlays.toLocaleString()} <span className="text-[10px] uppercase text-[var(--dim)]">plays</span></p>
                <ChartBar value={g.totalPlays} max={gMax} />
              </div>
            );
          })}
        </div>
      )}

      {/* TOP HOSTS */}
      <h3 className="font-display mt-10 flex items-center gap-2 text-lg"><Radio size={19} className="text-[var(--accent)]" /> TOP 20 HOSTS</h3>
      <p className="mt-1 max-w-2xl text-sm text-[var(--dim)]">Hosts ranked their way — who earns most from boosts, who pulls the most followers and plays, and who gets the most tune-ins live.</p>
      <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label="Top hosts category">
        {([["boostEarnings", "Boost Earnings"], ["followers", "Most Followed"], ["plays", "Most Played"], ["tuneIns", "Most Tune-Ins"]] as const).map(([key, label]) => (
          <button key={key} type="button" aria-pressed={hostCat === key} onClick={() => setHostCat(key)} className={`rounded-full px-3 py-1.5 text-xs font-bold ${hostCat === key ? "bg-[var(--accent)] text-[var(--on-accent)]" : "border border-[var(--border)] bg-[var(--surface)] text-[var(--dim)]"}`}>{label}</button>
        ))}
      </div>
      {hostList.length === 0 ? (
        <div className="mt-4 rounded-[var(--radius)] border border-dashed border-[var(--border)] px-4 py-6 text-center">
          <p className="font-semibold">No hosts charted yet.</p>
          <p className="mx-auto mt-1 max-w-xs text-sm text-[var(--dim)]">Become a Host for $2.99/month and your station charts here.</p>
        </div>
      ) : (
        <ol className="mt-4 space-y-2">
          {hostList.slice(0, 20).map((h, i) => (
            <li key={h.id} className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5">
              <div className="flex items-center gap-3">
                <RankBadge rank={i} />
                <img src={h.avatarUrl ?? defaultAvatar} alt="" className="h-11 w-11 shrink-0 rounded-full object-cover" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-bold">{h.stationName || h.name} {h.isLive && <span className="onair-badge ml-1 rounded-full bg-[#e8112d] px-2 py-0.5 text-[10px] font-bold text-white">ON AIR</span>}</p>
                  <p className="truncate text-xs text-[var(--dim)]">{h.name} · {h.boostCount} boosts ({money(h.boostsGrossCents)}) · {h.followerCount} followers · {h.totalPlays.toLocaleString()} plays · {h.tunedInCount} tune-ins · {money(h.tipsKeptCents)} kept from tips</p>
                  {(artistById.get(h.id)?.badges.length ?? 0) > 0 && <div className="mt-1"><BadgeRow badges={artistById.get(h.id)!.badges} limit={3} /></div>}
                  <ChartBar value={hostValue(h)} max={hostMax} />
                </div>
                <span className="font-display shrink-0 text-sm text-[var(--accent)] sm:text-base">{hostMetric(h)}</span>
              </div>
            </li>
          ))}
        </ol>
      )}

      {/* TOP LISTENERS */}
      <h3 className="font-display mt-10 flex items-center gap-2 text-lg"><Headphones size={19} className="text-[var(--accent)]" /> TOP 20 LISTENERS</h3>
      <p className="mt-1 max-w-2xl text-sm text-[var(--dim)]">Listeners chart by what they do — tipping, boosting, buying, commenting, reacting, following, saving, building playlists, requesting songs and voting in battles. Overall score weights support heaviest: tips &amp; boosts ×10, purchases ×8, playlists ×5, follows ×4, comments &amp; requests ×3, reactions, saves &amp; battle votes ×2, plus 1 point per $5 spent. The badges under each name are earned from that same activity — the full shelf is on their Library page.</p>
      <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label="Top listeners category">
        {([["overall", "Overall"], ["support", "Biggest Supporters"], ["tips", "Top Tippers"], ["comments", "Most Comments"], ["reactions", "Most Reactions"]] as const).map(([key, label]) => (
          <button key={key} type="button" aria-pressed={listenerCat === key} onClick={() => setListenerCat(key)} className={`rounded-full px-3 py-1.5 text-xs font-bold ${listenerCat === key ? "bg-[var(--accent)] text-[var(--on-accent)]" : "border border-[var(--border)] bg-[var(--surface)] text-[var(--dim)]"}`}>{label}</button>
        ))}
      </div>
      {listenerList.length === 0 ? (
        <div className="mt-4 rounded-[var(--radius)] border border-dashed border-[var(--border)] px-4 py-6 text-center">
          <p className="font-semibold">No listeners charted yet.</p>
          <p className="mx-auto mt-1 max-w-sm text-sm text-[var(--dim)]">The first tip, comment, reaction, follow, save, playlist, request or purchase under a name puts that listener on this chart.</p>
          <button type="button" onClick={onGoListen} className="mt-3 rounded-[var(--radius)] bg-[var(--accent)] px-4 py-2 text-sm font-bold text-[var(--on-accent)]">Go to Home</button>
        </div>
      ) : (
        <ol className="mt-4 space-y-2">
          {listenerList.slice(0, 20).map((l, i) => (
            <li key={l.name} className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5">
              <div className="flex items-center gap-3">
                <RankBadge rank={i} />
                <span className="font-display flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--surface2)] text-base text-[var(--accent)]">{(l.displayName.trim()[0] ?? "?").toUpperCase()}</span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-bold">{l.displayName}</p>
                  <p className="text-xs leading-snug text-[var(--dim)]">{l.totalActions} actions · {money(l.totalSpendCents)} total support — tipped {money(l.tipsCents)} ({l.tipsCount}) · boosted {money(l.boostsCents)} ({l.boostsCount}) · bought {money(l.purchasesCents)} ({l.purchasesCount}) · {l.commentsCount} comments · {l.reactionsCount} reactions · {l.followsCount} follows · {l.savesCount} saved · {l.playlistsCount} playlists · {l.requestsCount} requests · {l.battleVotesCount} battle votes</p>
                  {l.badges.length > 0 && <div className="mt-1"><BadgeRow badges={l.badges} limit={4} /></div>}
                  <ChartBar value={listenerValue(l)} max={listenerMax} />
                </div>
                <span className="font-display shrink-0 text-sm text-[var(--accent)] sm:text-base">{listenerMetric(l)}</span>
              </div>
            </li>
          ))}
        </ol>
      )}
      <p className="mt-4 flex items-start gap-2 text-xs text-[var(--dim)]"><Trophy size={14} className="mt-0.5 shrink-0 text-[var(--accent)]" /><span>Charts are all-time and update every time the platform loads — plays, tips, boosts, shop sales, comments, reactions, follows, saves, playlists and requests all feed them directly from the platform's own records.</span></p>
    </section>
  );
}

function CommunityTab({
  artists,
  tracks,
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
  artists: Artist[];
  tracks: Track[];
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
    <section aria-label="Community" className="pt-4">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="font-display text-xl">COMMUNITY</h2>
        <span className="rounded-full bg-[var(--accent)] px-3 py-1 text-xs font-bold text-[var(--on-accent)]">COMMENTS · REACTIONS · FOLLOWS</span>
      </div>
      <p className="mt-2 max-w-2xl text-sm text-[#cfcfd4]">This is where listeners talk. Comment on any track, hit it with a reaction — Fire, Love, Hype or Respect — and follow the artists you want to hear more from. Artists see the love in their counts.</p>

      <div className="mt-4 flex flex-col gap-2 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-3 sm:flex-row sm:items-center">
        <label htmlFor="community-listener-name" className="shrink-0 text-sm font-semibold">Your name</label>
        <input id="community-listener-name" value={listenerName} onChange={(e) => onListenerNameChange(e.target.value)} placeholder="Your name — used for comments, reactions and follows" maxLength={60} className="min-w-0 flex-1 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]" />
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4"><p className="text-sm text-[var(--dim)]">Comments</p><p className="font-display mt-1 text-3xl">{stats.commentCount}</p><p className="mt-1 text-xs text-[var(--dim)]">Said on tracks across the platform</p></div>
        <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4"><p className="text-sm text-[var(--dim)]">Reactions</p><p className="font-display mt-1 text-3xl">{stats.reactionCount}</p><p className="mt-1 text-xs text-[var(--dim)]">Fire · Love · Hype · Respect</p></div>
        <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4"><p className="text-sm text-[var(--dim)]">Follows</p><p className="font-display mt-1 text-3xl">{stats.followCount}</p><p className="mt-1 text-xs text-[var(--dim)]">Listeners following an artist</p></div>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <div>
          <h3 className="font-display text-base">MOST FOLLOWED ARTISTS</h3>
          {topFollowed.length === 0 && <p className="mt-2 text-sm text-[var(--dim)]">No artists yet.</p>}
          <ul className="mt-3 space-y-2">
            {topFollowed.map((a) => (
              <li key={a.id} className="flex items-center gap-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5">
                <img src={a.avatarUrl ?? defaultAvatar} alt="" className="h-10 w-10 rounded-full object-cover" />
                <div className="min-w-0 flex-1">
                  <button type="button" onClick={() => onSeeArtist(a.id)} className="truncate font-semibold text-[var(--accent)]">{a.name}</button>
                  {a.crowns.length > 0 && <span className="ml-1.5 inline-flex items-center gap-0.5 align-middle rounded-full bg-[var(--accent)] px-1.5 py-0.5 text-[9px] font-bold text-[var(--on-accent)]"><Crown size={9} /> CHAMPION</span>}
                  <p className="text-xs text-[var(--dim)]">{a.followerCount} followers{a.followers.length > 0 ? ` · ${a.followers.slice(0, 3).join(", ")}${a.followers.length > 3 ? "…" : ""}` : ""}</p>
                  {a.badges.length > 0 && <div className="mt-1"><BadgeRow badges={a.badges} limit={3} /></div>}
                </div>
                <FollowButton artist={a} listenerName={listenerName} onListenerNameChange={onListenerNameChange} compact />
              </li>
            ))}
          </ul>

          <h3 className="font-display mt-6 text-base">MOST REACTED TRACKS</h3>
          {mostReacted.length === 0 && <p className="mt-2 text-sm text-[var(--dim)]">No tracks yet — reactions land here.</p>}
          <ul className="mt-3 space-y-2">
            {mostReacted.slice(0, 5).map((t) => (
              <li key={t.id} className="flex items-center gap-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5">
                <img src={t.coverUrl ?? defaultCover} alt="" className="h-10 w-10 rounded object-cover" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold">{t.title}</p>
                  <p className="truncate text-xs text-[var(--dim)]">{t.artistName} · Fire {t.reactions.fire} · Love {t.reactions.love} · Hype {t.reactions.hype} · Respect {t.reactions.respect}</p>
                </div>
                <span className="font-display shrink-0 text-[var(--accent)]">{t.reactions.total}</span>
                <button type="button" aria-label={`Play ${t.title} from community`} onClick={() => onPlay(t)} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--surface2)]"><Play size={15} className="ml-0.5" /></button>
              </li>
            ))}
          </ul>

          <h3 className="font-display mt-6 text-base">MOST TALKED ABOUT</h3>
          <ul className="mt-3 space-y-2">
            {mostCommented.slice(0, 5).map((t) => (
              <li key={t.id} className="flex items-center gap-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5">
                <img src={t.coverUrl ?? defaultCover} alt="" className="h-10 w-10 rounded object-cover" />
                <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold">{t.title}</p><p className="text-xs text-[var(--dim)]">{t.artistName}</p></div>
                <button type="button" onClick={() => onGoListen(t.id)} className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[var(--border)] px-2.5 py-1.5 text-xs font-semibold"><MessageCircle size={13} /> {t.commentCount} comments</button>
              </li>
            ))}
            {mostCommented.length === 0 && <li className="text-sm text-[var(--dim)]">No tracks yet.</li>}
          </ul>
        </div>

        <div>
          <h3 className="font-display text-base">LATEST COMMENTS</h3>
          {comments.length === 0 && <p className="mt-2 text-sm text-[var(--dim)]">No comments yet. Open any track on an artist's profile and start the conversation.</p>}
          <ul className="mt-3 space-y-2">
            {comments.slice(0, 30).map((c) => { const authorProfile = profileByName.get(c.authorName.trim().toLowerCase()); const topBadge = authorProfile?.badges[0]; return (
              <li key={c.id} className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5">
                <p className="text-sm"><span className="font-bold">{c.authorName}</span>{topBadge && <span className="ml-1.5 align-middle"><BadgePill badge={topBadge} /></span>} <span className="text-[var(--dim)]">on</span> <button type="button" onClick={() => onGoListen(c.trackId)} className="font-semibold text-[var(--accent)]">{c.trackTitle ?? "a track"}</button>{c.trackArtistName && <span className="text-[var(--dim)]"> · {c.trackArtistName}</span>}</p>
                <p className="mt-0.5 whitespace-pre-wrap text-sm text-[#e6e6e9]">{c.body}</p>
                <p className="mt-1 text-xs text-[var(--dim)]">{new Date(c.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })} · {new Date(c.createdAt).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}</p>
              </li>
            ); })}
          </ul>

          <h3 className="font-display mt-6 text-base">LATEST FOLLOWS</h3>
          {follows.length === 0 && <p className="mt-2 text-sm text-[var(--dim)]">No follows yet — follow an artist from their profile or the list here.</p>}
          <ul className="mt-3 space-y-2">
            {follows.slice(0, 20).map((f) => (
              <li key={f.id} className="flex items-center gap-2 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm">
                <UserPlus size={15} className="shrink-0 text-[var(--accent)]" />
                <p className="min-w-0 truncate"><span className="font-bold">{f.followerName}</span> <span className="text-[var(--dim)]">now follows</span> <span className="font-semibold">{f.artistName}</span> <span className="text-xs text-[var(--dim)]">· {new Date(f.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })}</span></p>
              </li>
            ))}
          </ul>
          <p className="mt-4 flex items-start gap-2 text-xs text-[var(--dim)]"><Star size={14} className="mt-0.5 shrink-0 text-[var(--accent)]" /><span>Reactions are Fire, Love, Hype and Respect — tap one on any track on an artist's profile and the count moves right away. Follows use your name above, so an artist can see exactly who is riding for them.</span></p>
        </div>
      </div>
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
}) {
  return (
    <div className="fixed inset-x-0 bottom-0 z-30 border-t-2 border-[var(--accent)]/60 bg-[#150b21f7] pb-safe shadow-[0_-12px_36px_rgba(255,90,31,0.18)] backdrop-blur">
      <div className="mx-auto max-w-5xl px-4 pt-2 sm:px-6">
        <div className="flex items-center gap-2 text-[11px] text-[var(--dim)]">
          <span className="w-9 text-right">{fmtTime(currentTime)}</span>
          <input
            type="range"
            aria-label="Seek through the track"
            className="seek flex-1"
            min={0}
            max={duration || 0}
            step={0.1}
            value={Math.min(currentTime, duration || 0)}
            onChange={(e) => onSeek(Number(e.target.value))}
          />
          <span className="w-9">{fmtTime(duration)}</span>
        </div>
        <div className="flex items-center gap-3 pb-3 pt-1">
          <img src={track.coverUrl ?? defaultCover} alt="" className="h-11 w-11 rounded-md object-cover" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-bold leading-tight">{track.title}</p>
            <p className="truncate text-xs text-[var(--dim)]">{track.artistName}{queueCount != null && queueCount > 0 ? ` · Up next: ${nextTitle ?? "queued track"} (${queueCount} in queue)` : ""}</p>
          </div>
          <button type="button" aria-label="Previous track" onClick={onPrev} className="p-2 text-[var(--text)]">
            <SkipBack size={22} />
          </button>
          <button
            type="button"
            aria-label={playing ? "Pause" : "Play"}
            onClick={onToggle}
            className="flex h-12 w-12 items-center justify-center rounded-full bg-[var(--accent)] text-[var(--on-accent)]"
          >
            {playing ? <Pause size={22} /> : <Play size={22} className="ml-0.5" />}
          </button>
          <button type="button" aria-label="Next track" onClick={onNext} className="p-2 text-[var(--text)]">
            <SkipForward size={22} />
          </button>
        </div>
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
}: {
  id: string;
  label: string;
  file: File | null;
  currentUrl?: string | null;
  onPick: (f: File | null) => void;
  round?: boolean;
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
  const shown = pickedUrl ?? currentUrl ?? null;
  return (
    <div>
      <label htmlFor={id} className="text-sm font-medium">{label}</label>
      <div className="mt-1 flex items-center gap-3">
        {shown ? (
          <img src={shown} alt="" className={round ? "h-14 w-14 shrink-0 rounded-full object-cover" : "h-14 w-24 shrink-0 rounded object-cover"} />
        ) : (
          <span className={`flex shrink-0 items-center justify-center bg-[var(--surface2)] text-[var(--dim)] ${round ? "h-14 w-14 rounded-full" : "h-14 w-24 rounded"}`}>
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
      {file && <p className="mt-1 text-xs text-[var(--dim)]">{file.name} — uploads when you save.</p>}
    </div>
  );
}

// One section at a time behind buttons on a profile — Songs open by
// default, never a long stacked list.
type ProfileTab = "songs" | "shop" | "submit" | "tips" | "stats" | "host" | "studio" | "review";

function ProfileView({
  data,
  focusArtistId,
  viewer,
  onNeedLogin,
  listenerName,
  onListenerNameChange,
  onPlay,
  currentId,
  playing,
  onTip,
  onBoost,
  onReport,
  onBuy,
  onPlayTrack,
  likedTrackIds,
  savedTrackIds,
  onLikeTrack,
  onOpenPlaylists,
  onOpenArtist,
  onGoLive,
  onBack,
}: {
  data: Platform;
  focusArtistId: number | null;
  viewer: Viewer | null;
  onNeedLogin: () => void;
  listenerName: string;
  onListenerNameChange: (n: string) => void;
  onPlay: (track: Track) => void;
  currentId: number | null;
  playing: boolean;
  onTip: (artist: Artist, track: Track | null) => void;
  onBoost: (track: Track) => void;
  onReport: (track: Track) => void;
  onBuy: (p: ShopProduct) => void;
  onPlayTrack: (trackId: number) => void;
  likedTrackIds: Set<number>;
  savedTrackIds: Set<number>;
  onLikeTrack: (track: Track) => void;
  onOpenPlaylists: (track: Track) => void;
  onOpenArtist: (artistId: number) => void;
  onGoLive: () => void;
  onBack: () => void;
}) {
  const queryClient = useQueryClient();
  const artists = data.artists;
  const tracks = data.tracks;
  const liveSessions = data.liveSessions;
  const [editingId, setEditingId] = useState<number | null>(null);
  const [expandedTrackId, setExpandedTrackId] = useState<number | null>(null);
  const [activeTab, setActiveTab] = useState<ProfileTab>("songs");
  const [claimError, setClaimError] = useState("");
  const claim = useMutation({
    mutationFn: (artistId: number) => api.claimArtistProfile({ artistId }),
    onSuccess: () => {
      setClaimError("");
      void queryClient.invalidateQueries({ queryKey: ["platform"] });
    },
    onError: (e) => setClaimError(e instanceof Error ? e.message : "Couldn't claim that profile."),
  });

  // Which profile this page shows: the one asked for, or the logged-in
  // artist's own when they open "My profile" without one yet. A stale id
  // (profile removed meanwhile) falls back to the viewer's own profile.
  const effectiveId = focusArtistId ?? viewer?.artistId ?? null;
  let artist = effectiveId != null ? artists.find((a) => a.id === effectiveId) ?? null : null;
  if (!artist && viewer?.artistId != null) artist = artists.find((a) => a.id === viewer.artistId) ?? null;

  // Back to Songs whenever a different profile is opened.
  useEffect(() => { setActiveTab("songs"); }, [effectiveId]);

  if (!artist) {
    if (!viewer) {
      return (
        <section aria-label="Profile" className="pt-4">
          <h2 className="font-display text-xl">PROFILE</h2>
          <p className="mt-2 max-w-2xl text-sm text-[#cfcfd4]">Profiles belong to artist accounts — log in or sign up first. Listening stays free for everybody.</p>
          <button type="button" onClick={onNeedLogin} className="mt-4 inline-flex items-center gap-2 rounded-[var(--radius)] bg-[var(--accent)] px-4 py-2.5 font-bold text-[var(--on-accent)]">
            <LogIn size={17} /> Log in / Sign up
          </button>
        </section>
      );
    }
    return (
      <section aria-label="Create your profile" className="pt-4">
        <button type="button" onClick={onBack} className="inline-flex items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-xs font-bold text-[var(--dim)]">
          ← Back
        </button>
        <h2 className="font-display mt-3 text-xl">CREATE YOUR PROFILE</h2>
        <p className="mt-2 max-w-2xl text-sm text-[#cfcfd4]">You need an artist profile before you can upload, sell, or host — create yours here and everything lives on it.</p>
        <ArtistCreateForm onDone={() => {}} />
      </section>
    );
  }

  const isOwnProfile = viewer?.artistId === artist.id;
  const pendingReports = data.reports.filter((r) => r.status === "pending").length;
  const ownTracks = tracks.filter((t) => t.artistId === artist.id);
  const viewerTracks = tracks.filter((t) => t.artistId === viewer?.artistId);
  const submittableHosts = data.artists.filter((a) => a.isHost && a.id !== artist.id && (liveSessions.some((s) => s.hostArtistId === a.id) || a.acceptOfflineSubmissions));
  const hostTakesSubmissions = artist.isHost && (liveSessions.some((s) => s.hostArtistId === artist.id) || artist.acceptOfflineSubmissions);
  // Buttons for the sections on this profile — owner-only buttons only
  // exist for the owner; visitors get Songs, Shop, and Submit a track
  // when this host takes submissions.
  const profileTabs: { id: ProfileTab; label: string; icon: ReactNode; badge?: number; badgeLabel?: string }[] = [
    { id: "songs", label: "Songs", icon: <ListMusic size={16} /> },
    { id: "shop", label: "Shop", icon: <ShoppingBag size={16} /> },
  ];
  if ((isOwnProfile && submittableHosts.length > 0) || (!isOwnProfile && hostTakesSubmissions)) {
    profileTabs.push({ id: "submit", label: "Submit a track", icon: <ListPlus size={16} /> });
  }
  if (isOwnProfile) {
    profileTabs.push(
      { id: "studio", label: "Studio", icon: <Upload size={16} /> },
      { id: "tips", label: "Tips", icon: <BadgeDollarSign size={16} /> },
      { id: "stats", label: "Stats", icon: <BarChart3 size={16} /> },
      { id: "host", label: "Host", icon: <RadioTower size={16} /> },
    );
  }
  if (isOwnProfile && artist.isFounder) {
    profileTabs.push({ id: "review", label: "Review", icon: <Flag size={16} />, badge: pendingReports, badgeLabel: `${pendingReports} reports waiting` });
  }

  return (
    <section aria-label={`${artist.name} — profile`} className="pt-4">
      <button type="button" onClick={onBack} className="inline-flex items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-xs font-bold text-[var(--dim)]">
        ← Back
      </button>
      <p className="mt-3 max-w-2xl text-sm text-[#cfcfd4]">Every profile carries its <span className="font-bold text-white">trophy case</span> — earned, never given. Win a Battle of the Songs and the <Crown size={14} className="inline align-[-2px] text-[var(--accent)]" /> <span className="font-bold text-white">crown sits on your profile</span> while you defend it. Hosts earn station trophies from boosts, tune-ins and live sessions. Artists earn trophies and badges from plays, followers, tips, reactions and shop sales — all counted from real platform activity.</p>

      <div className="mt-4 space-y-4">
        {[artist].map((artist) => {
          // Stats are private: only the logged-in account that owns this
          // profile sees them. Everyone else sees the profile without the
          // stats line — the numbers never even reach their browser.
          const isOwnProfile = viewer?.artistId === artist.id;
          const canClaim = viewer != null && viewer.artistId == null && viewer.displayName.trim().toLowerCase() === artist.name.trim().toLowerCase();
          return (
            <article key={artist.id} className="overflow-hidden rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)]">
              {artist.bannerUrl && <img src={artist.bannerUrl} alt="" className="h-28 w-full object-cover sm:h-36" />}
              <div className="p-4">
              <div className="flex items-start gap-3">
                <img src={artist.avatarUrl ?? defaultAvatar} alt="" className={`h-16 w-16 shrink-0 rounded-full object-cover ${artist.bannerUrl ? "-mt-10 h-20 w-20 ring-4 ring-[var(--surface)]" : ""}`} />
                <div className="min-w-0 flex-1">
                  <h3 className="font-display text-lg leading-tight">
                    {artist.name}
                    {artist.crowns.length > 0 && <span className="ml-2 inline-flex align-middle items-center gap-1 rounded-full bg-[var(--accent)] px-2 py-0.5 text-[10px] font-bold text-[var(--on-accent)]"><Crown size={11} /> {artist.crowns.map((c) => c.genre.toUpperCase()).join(" · ")} CHAMPION</span>}
                    {artist.isFounder && <span className="ml-2 align-middle rounded-full bg-[var(--accent)] px-2 py-0.5 text-[10px] font-bold text-[var(--on-accent)]">FOUNDER</span>}
                    {artist.isHost && <span className="ml-2 align-middle rounded-full border border-[var(--accent)] px-2 py-0.5 text-[10px] font-bold text-[var(--accent)]">HOST</span>}
                  </h3>
                  {artist.tagline && <p className="mt-0.5 text-sm font-semibold text-[var(--text)]">{artist.tagline}</p>}
                  {artist.isHost && artist.stationName && <p className="mt-0.5 inline-flex items-center gap-1 text-xs font-semibold text-[var(--accent)]"><Radio size={12} /> {artist.stationName}{artist.usesCustomBoostPricing ? " · host's own boost prices" : ""}</p>}
                  {artist.isLive && (
                    <p className="mt-1.5 flex flex-wrap items-center gap-2">
                      <LiveBadge />
                      {artist.liveTitle && <span className="text-xs font-semibold text-[var(--text)]">{artist.liveTitle}</span>}
                      {liveSessions.some((s) => s.hostArtistId === artist.id) ? <span className="text-xs text-[var(--dim)]">Live right here on the platform — tune in from the Live tab</span> : <span className="text-xs text-[var(--dim)]">Streaming now — watch on their channel</span>}
                    </p>
                  )}
                  {artist.isHost && (artist.twitchUrl || artist.tiktokUrl || artist.youtubeUrl) && (
                    <p className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-[var(--dim)]">
                      <span className="font-semibold">Streams:</span>
                      <StreamLinkButtons artist={artist} showWatchLabel={artist.isLive} />
                    </p>
                  )}
                  {artist.isHost && (
                    <p className="mt-1 text-xs text-[var(--dim)]">
                      Boosts on this station: {artist.boostTiers.map((t) => `${t.name} ${money(t.amountCents)}`).join(" · ")}
                      {artist.usesCustomBoostPricing ? " — set by the host" : " — platform defaults"}
                    </p>
                  )}
                  <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--dim)]">
                    {artist.genre && <span className="rounded-full border border-[var(--border)] bg-[var(--surface2)] px-2 py-0.5 font-semibold text-[var(--text)]">{artist.genre}</span>}
                    {artist.location && <span>{artist.location}</span>}
                    {artist.website && (
                      <a href={websiteHref(artist.website)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold text-[var(--accent)]">
                        <Globe size={12} /> {websiteLabel(artist.website)}
                      </a>
                    )}
                  </p>
                  <p className="mt-1 whitespace-pre-wrap text-sm text-[#cfcfd4]">{artist.bio || "No bio yet — hit Edit profile and tell people who you are."}</p>
                  {artist.followers.length > 0 && <p className="mt-1 text-xs text-[var(--dim)]">Followed by {artist.followers.slice(0, 6).join(", ")}{artist.followers.length > 6 ? ` and ${artist.followers.length - 6} more` : ""}</p>}
                  {artist.badges.length > 0 && <div className="mt-2"><BadgeRow badges={artist.badges} limit={5} /></div>}
                </div>
              </div>
              <TrophyCase artist={artist} />
              <div className="mt-3 flex flex-wrap items-start gap-2">
                <FollowButton artist={artist} listenerName={listenerName} onListenerNameChange={onListenerNameChange} />
                <button type="button" onClick={() => onTip(artist, null)} className="inline-flex items-center gap-1 rounded-[var(--radius)] bg-[var(--accent)] px-3 py-2 text-sm font-bold text-[var(--on-accent)]">
                  <BadgeDollarSign size={16} /> Tip {artist.name.split(" ")[0]}
                </button>
                {canClaim && (
                  <button
                    type="button"
                    onClick={() => claim.mutate(artist.id)}
                    disabled={claim.isPending}
                    className="inline-flex items-center gap-1 rounded-[var(--radius)] bg-[var(--accent)] px-3 py-2 text-sm font-bold text-[var(--on-accent)] disabled:opacity-50"
                  >
                    <UserCheck size={14} /> {claim.isPending ? "Claiming…" : "Claim this profile"}
                  </button>
                )}
                {isOwnProfile && (
                  <button
                    type="button"
                    onClick={() => setEditingId(editingId === artist.id ? null : artist.id)}
                    className="inline-flex items-center gap-1 rounded-[var(--radius)] border border-[var(--border)] px-3 py-2 text-sm font-semibold"
                  >
                    <Pencil size={14} /> Edit profile
                  </button>
                )}
              </div>
              {claimError && <p role="alert" className="mt-2 text-sm text-[var(--accent)]">{claimError}</p>}
              {editingId === artist.id && <ArtistEditForm artist={artist} onDone={() => setEditingId(null)} />}
              <ArtistGallery artist={artist} />
              </div>
            </article>
          );
        })}
      </div>

      <div role="tablist" aria-label="Profile sections" className="mt-4 flex gap-1 overflow-x-auto rounded-full border border-[var(--border)] bg-[var(--surface)] p-1">
        {profileTabs.map((t) => (
          <TabButton key={t.id} active={activeTab === t.id} onClick={() => setActiveTab(t.id)} icon={t.icon} label={t.label} badge={t.badge} badgeLabel={t.badgeLabel} />
        ))}
      </div>

      {activeTab === "songs" && (
        <div className="mt-4">
          <h3 className="font-display text-lg">SONGS</h3>
          {ownTracks.length === 0 ? (
            <p className="mt-2 text-sm text-[var(--dim)]">No songs on this profile yet.</p>
          ) : (
            <ul className="mt-3 divide-y divide-[var(--border)] rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)]">
              {ownTracks.map((track) => (
                <TrackRow
                  key={track.id}
                  track={track}
                  comments={data.comments.filter((c) => c.trackId === track.id)}
                  listenerName={listenerName}
                  onListenerNameChange={onListenerNameChange}
                  expanded={expandedTrackId === track.id}
                  onToggleComments={() => setExpandedTrackId(expandedTrackId === track.id ? null : track.id)}
                  isCurrent={track.id === currentId}
                  playing={playing && track.id === currentId}
                  liked={likedTrackIds.has(track.id)}
                  isSaved={savedTrackIds.has(track.id)}
                  onPlay={() => onPlay(track)}
                  onLike={() => onLikeTrack(track)}
                  onTip={() => onTip(artist, track)}
                  onBoost={() => onBoost(track)}
                  onReport={() => onReport(track)}
                  onOpenPlaylists={() => onOpenPlaylists(track)}
                  onArtist={() => onOpenArtist(track.artistId)}
                  championGenre={data.battles.find((b) => b.champion?.trackId === track.id)?.genre}
                />
              ))}
            </ul>
          )}
        </div>
      )}

      {activeTab === "shop" && (
        <ShopManagerSection artist={artist} products={data.shopProducts} orders={data.shopOrders} tracks={data.tracks} shopSplit={data.shopSplit} onBuy={onBuy} onPlayTrack={onPlayTrack} isOwner={isOwnProfile} />
      )}

      {activeTab === "submit" && isOwnProfile && (
        <SubmitToHostPanel hosts={submittableHosts} ownTracks={ownTracks} submitterName={viewer?.displayName ?? ""} sessions={liveSessions} offlineSubmissions={data.offlineSubmissions} viewer={viewer} />
      )}

      {activeTab === "submit" && !isOwnProfile && (
        <SubmitToHostPanel hosts={[artist]} ownTracks={viewerTracks} submitterName={viewer?.displayName ?? ""} sessions={liveSessions} offlineSubmissions={data.offlineSubmissions} viewer={viewer} onNeedLogin={onNeedLogin} />
      )}

      {activeTab === "studio" && isOwnProfile && (
        <UploadTrackForm artist={artist} tracks={ownTracks} />
      )}

      {activeTab === "tips" && isOwnProfile && (
        <TipsReceivedSection artist={artist} tips={data.tips} tipSplit={data.tipSplit} />
      )}

      {activeTab === "stats" && isOwnProfile && (
        <div className="mt-8">
          <h3 className="font-display text-lg">YOUR STATS</h3>
          <p className="mt-1 text-sm text-[var(--dim)]">Only you see these — nobody else's browser even gets the numbers.</p>
          <p className="mt-3 text-sm text-[#cfcfd4]">
            <span className="font-bold text-white">Your stats: </span>
            {artist.trackCount} tracks · {artist.totalPlays.toLocaleString()} plays · {artist.followerCount} followers · {money(artist.tipsCents)} kept from tips
            {artist.tipsGrossCents > 0 && (
              <span> ({money(artist.tipsGrossCents)} tipped · platform 10% {money(artist.platformCutFromTipsCents)})</span>
            )}
            {artist.isHost && artist.boostCount > 0 && (
              <span> · {money(artist.boostEarningsCents)} kept from {artist.boostCount} boost{artist.boostCount === 1 ? "" : "s"} on their station ({money(artist.boostsGrossCents)} boosted · platform 10% {money(artist.platformCutFromBoostsCents)})</span>
            )}
            {artist.shopProductCount > 0 && (
              <span> · {artist.shopProductCount} shop item{artist.shopProductCount === 1 ? "" : "s"}{artist.shopSalesCount > 0 ? ` · ${money(artist.shopEarningsCents)} kept from shop sales (${money(artist.shopGrossCents)} sold · platform 10% ${money(artist.platformCutFromShopCents)})` : ""}</span>
            )}
          </p>
        </div>
      )}

      {activeTab === "host" && isOwnProfile && (
        <HostSection data={data} artist={artist} onGoLive={onGoLive} />
      )}

      {activeTab === "review" && isOwnProfile && artist.isFounder && (
        <div className="mt-8">
          <h3 className="font-display text-lg">REVIEW QUEUE {pendingReports > 0 ? `(${pendingReports} waiting)` : "— clear"}</h3>
          <ReviewTab reports={data.reports} onPlayTrack={onPlayTrack} />
        </div>
      )}
    </section>
  );
}

// Profile tool sections — inserted by stage2a.py into App.tsx.
// These live on an artist's own profile (login + ownership gated):
// uploads + track management, submit to host, shop, tips, host controls.

function UploadTrackForm({ artist, tracks }: { artist: Artist; tracks: Track[] }) {
  const queryClient = useQueryClient();
  const [formKey, setFormKey] = useState(0);
  const [title, setTitle] = useState("");
  const [genre, setGenre] = useState(GENRES[0] ?? "Hip-Hop / Rap");
  const [description, setDescription] = useState("");
  const [explicit, setExplicit] = useState(false);
  const [rightsConfirmed, setRightsConfirmed] = useState(false);
  const [audioFile, setAudioFile] = useState<File | null>(null);
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [editingTrack, setEditingTrack] = useState<Track | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);

  const upload = useMutation({
    mutationFn: async () => {
      if (!audioFile) throw new Error("Pick the audio file first.");
      const audio = await fileToBase64(audioFile);
      const cover = coverFile ? await fileToBase64(coverFile) : undefined;
      return api.uploadTrack({ artistId: artist.id, title: title.trim(), genre, description: description.trim(), explicit, audio, cover });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["platform"] });
      setTitle("");
      setDescription("");
      setExplicit(false);
      setRightsConfirmed(false);
      setAudioFile(null);
      setCoverFile(null);
      setFormKey((k) => k + 1);
      setNotice("Track published — it's live in the Listen feed now.");
    },
    onError: (e) => setError(e instanceof Error ? e.message : "That upload didn't go through."),
  });

  const remove = useMutation({
    mutationFn: (id: number) => api.deleteTrack({ id }),
    onError: (e) => setError(e instanceof Error ? e.message : "Couldn't delete that track."),
    onSettled: () => {
      setConfirmDeleteId(null);
      void queryClient.invalidateQueries({ queryKey: ["platform"] });
    },
  });

  // Public vs profile-only: public tracks show in the Listen feed, profile-
  // only tracks live on this profile alone. Flip it here, any time.
  const setVisibility = useMutation({
    mutationFn: (args: { trackId: number; profileOnly: boolean }) => api.setTrackVisibility(args),
    onError: (e) => setError(e instanceof Error ? e.message : "Couldn't change that track's visibility."),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ["platform"] });
    },
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!title.trim()) {
      setError("Give the track a title first.");
      return;
    }
    if (!audioFile) {
      setError("Pick the audio file first.");
      return;
    }
    if (!rightsConfirmed) {
      setError("Confirm you own this music or have the rights to upload it — no copyrighted music allowed.");
      return;
    }
    setError("");
    setNotice("");
    upload.mutate();
  };

  return (
    <div className="mt-8">
      <div className="flex flex-wrap items-center gap-3">
        <Upload size={18} className="text-[var(--accent)]" />
        <h3 className="font-display text-lg">UPLOAD A TRACK</h3>
        <span className="rounded-full bg-[var(--surface)] border border-[var(--border)] px-3 py-1 text-xs font-bold text-[var(--accent)]">ALWAYS FREE — no host plan needed to upload</span>
      </div>
      <p className="mt-2 text-sm text-[var(--dim)]">Every artist uploads free, forever. The Host plan is separate — it pays for your own station, not for uploading.</p>

      <div role="note" aria-label="No copyrighted music allowed" className="mt-4 flex items-start gap-3 rounded-[var(--radius)] border-2 border-[var(--accent)] bg-[#1a0f08] p-4">
        <ShieldAlert size={22} className="mt-0.5 shrink-0 text-[var(--accent)]" />
        <div>
          <p className="font-display text-base text-white">NO COPYRIGHTED MUSIC ALLOWED</p>
          <p className="mt-1 text-sm text-[#e8d9cf]">Only upload music you own or have the rights to upload. That means your own originals, music you made, or music you have written permission or a license for. No one else's songs, beats, or recordings — copyrighted uploads will be removed.</p>
        </div>
      </div>

      <form key={formKey} onSubmit={submit} className="mt-4 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
        <div className="space-y-3">
          <div>
            <span className="text-sm font-medium">Artist</span>
            <p className="mt-1 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm font-semibold">{artist.name}</p>
          </div>
          <div>
            <label htmlFor="upload-title" className="text-sm font-medium">Track title</label>
            <input id="upload-title" {...FIELDS.uploadTrack.title} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Im The Man" className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]" />
          </div>
          <div>
            <label htmlFor="upload-genre" className="text-sm font-medium">Genre</label>
            <select id="upload-genre" value={genre} onChange={(e) => setGenre(e.target.value)} className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none focus:border-[var(--accent)]">
              {GENRES.map((g) => (
                <option key={g} value={g}>{g}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="upload-description" className="text-sm font-medium">Description (optional)</label>
            <textarea id="upload-description" {...FIELDS.uploadTrack.description} value={description} onChange={(e) => setDescription(e.target.value)} rows={2} className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none focus:border-[var(--accent)]" />
          </div>
          <div>
            <label htmlFor="upload-audio" className="text-sm font-medium">Audio file</label>
            <input id="upload-audio" type="file" accept="audio/*" onChange={(e) => setAudioFile(e.target.files?.[0] ?? null)} className="mt-1 block w-full text-sm text-[var(--dim)]" />
            {audioFile && <p className="mt-1 text-xs text-[var(--dim)]">{audioFile.name} · {(audioFile.size / 1_000_000).toFixed(1)} MB</p>}
          </div>
          <div>
            <label htmlFor="upload-cover" className="text-sm font-medium">Cover art (optional)</label>
            <input id="upload-cover" type="file" accept="image/*" onChange={(e) => setCoverFile(e.target.files?.[0] ?? null)} className="mt-1 block w-full text-sm text-[var(--dim)]" />
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={explicit} onChange={(e) => setExplicit(e.target.checked)} className="h-5 w-5 accent-[#ff5a1f]" />
            Explicit lyrics
          </label>
          <label className="flex items-start gap-2 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] p-3 text-sm">
            <input type="checkbox" aria-label="I confirm I own this music or have the rights to upload it" checked={rightsConfirmed} onChange={(e) => setRightsConfirmed(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-[#ff5a1f]" />
            <span><span className="font-bold">I own this music or have the rights to upload it.</span> <span className="text-[var(--dim)]">No copyrighted music — I understand uploads that aren't mine will be removed. You must check this to publish.</span></span>
          </label>
        </div>
        {error && <p role="alert" className="mt-3 text-sm text-[var(--accent)]">{error}</p>}
        <button type="submit" disabled={upload.isPending} className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-[var(--radius)] bg-[var(--accent)] px-4 py-2.5 font-bold text-[var(--on-accent)] disabled:opacity-50">
          <Mic2 size={17} /> {upload.isPending ? "Uploading…" : "Publish track"}
        </button>
        <p className="mt-2 text-xs text-[var(--dim)]">Only upload music you own or have the rights to put up — no copyrighted music allowed. That's the rule that keeps this platform clean.</p>
      </form>
      {notice && <p className="mt-2 text-sm font-semibold text-[var(--accent)]">{notice}</p>}

      <h3 className="font-display mt-8 text-lg">MANAGE TRACKS</h3>
      {tracks.length === 0 && <p className="mt-2 text-sm text-[var(--dim)]">Nothing uploaded yet.</p>}
      <ul className="mt-3 divide-y divide-[var(--border)] rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-4">
        {tracks.map((track) => (
          <li key={track.id} className="py-3">
            <div className="flex items-center gap-3">
              <img src={track.coverUrl ?? defaultCover} alt="" className="h-11 w-11 rounded object-cover" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">{track.title}</p>
                <p className="text-xs text-[var(--dim)]">{track.artistName} · {track.plays.toLocaleString()} plays</p>
              </div>
              <button type="button" aria-label={`Edit ${track.title}`} onClick={() => setEditingTrack(editingTrack?.id === track.id ? null : track)} className="p-2 text-[var(--dim)]">
                <Pencil size={17} />
              </button>
              <button
                type="button"
                aria-label={track.profileOnly ? `Show ${track.title} in the Listen feed` : `Keep ${track.title} on your profile only`}
                aria-pressed={track.profileOnly}
                title={track.profileOnly ? "Profile only — tap to show in the Listen feed" : "Public — tap to keep on your profile only"}
                onClick={() => setVisibility.mutate({ trackId: track.id, profileOnly: !track.profileOnly })}
                disabled={setVisibility.isPending}
                className="inline-flex items-center gap-1 rounded-full border border-[var(--border)] px-2.5 py-1 text-[11px] font-bold text-[var(--dim)] disabled:opacity-50"
              >
                {track.profileOnly ? <EyeOff size={13} /> : <Eye size={13} />}
                {track.profileOnly ? "Profile only" : "Public"}
              </button>
              {confirmDeleteId === track.id ? (
                <button type="button" onClick={() => remove.mutate(track.id)} className="rounded bg-[var(--accent)] px-2 py-1 text-xs font-bold text-[var(--on-accent)]">
                  Tap again to delete
                </button>
              ) : (
                <button type="button" aria-label={`Delete ${track.title}`} onClick={() => setConfirmDeleteId(track.id)} className="p-2 text-[var(--dim)]">
                  <Trash2 size={17} />
                </button>
              )}
            </div>
            {editingTrack?.id === track.id && <TrackEditForm track={track} onDone={() => setEditingTrack(null)} />}
          </li>
        ))}
      </ul>
    </div>
  );
}

function BecomeHostForm({ artist, hostPlan, subscriptions }: { artist: Artist; hostPlan: Platform["hostPlan"]; subscriptions: HostSub[] }) {
  const queryClient = useQueryClient();
  const [subscriberName, setSubscriberName] = useState("");
  const [email, setEmail] = useState("");
  const [stationName, setStationName] = useState("");
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const [confirmCancelId, setConfirmCancelId] = useState<number | null>(null);

  const price = money(hostPlan.priceCents); // $2.99
  const liveSub = subscriptions.find((s) => s.artistId === artist.id && s.status !== "cancelled") ?? null;

  const become = useMutation({
    mutationFn: async () =>
      api.becomeHost({
        artistId: artist.id,
        subscriberName: subscriberName.trim(),
        email: email.trim(),
        stationName: stationName.trim(),
      }),
    onSuccess: () => {
      setDone(true);
      void queryClient.invalidateQueries({ queryKey: ["platform"] });
    },
    onError: (e) => setError(e instanceof Error ? e.message : "That signup didn't go through."),
  });

  const cancel = useMutation({
    mutationFn: (id: number) => api.cancelHost({ subscriptionId: id }),
    onError: (e) => setError(e instanceof Error ? e.message : "Couldn't cancel that host plan."),
    onSettled: () => {
      setConfirmCancelId(null);
      void queryClient.invalidateQueries({ queryKey: ["platform"] });
    },
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!subscriberName.trim()) { setError("Put the name that goes on the host account."); return; }
    if (!email.trim() || !email.includes("@")) { setError("Enter a valid email — that's where billing goes once Stripe is live."); return; }
    if (!stationName.trim()) { setError("Name your station — that's what listeners will see."); return; }
    setError("");
    setDone(false);
    become.mutate();
  };

  if (liveSub) {
    return (
      <div className="mt-8 rounded-[var(--radius)] border-2 border-[var(--accent)] bg-[var(--surface)] p-4">
        <h3 className="font-display text-base">YOUR HOST PLAN — {price}/MO</h3>
        <p className="mt-2 text-sm text-[#cfcfd4]">Your station “{liveSub.stationName}” is on the {price}/month plan — {liveSub.status === "pending_stripe" ? "pending, starts charging when Stripe connects" : liveSub.status}. Cancel anytime — you keep your free artist account, your profile, and all your tracks.</p>
        {error && <p role="alert" className="mt-2 text-sm text-[var(--accent)]">{error}</p>}
        {confirmCancelId === liveSub.id ? (
          <button type="button" onClick={() => cancel.mutate(liveSub.id)} className="mt-3 rounded bg-[var(--accent)] px-3 py-2 text-xs font-bold text-[var(--on-accent)]">Tap again to cancel this host plan</button>
        ) : (
          <button type="button" onClick={() => setConfirmCancelId(liveSub.id)} className="mt-3 rounded-[var(--radius)] border border-[var(--border)] px-3 py-2 text-xs font-semibold">Cancel host plan</button>
        )}
      </div>
    );
  }

  return (
    <div className="mt-8 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
      <h3 className="font-display text-base">BECOME A HOST — {price}/MO</h3>
      <p className="mt-2 text-sm text-[#cfcfd4]">Your own station page and station name, a queue you curate, your own boost prices from $1 to $200 — and you keep 90% of every boost on your station. The rule for every host here: <span className="font-bold text-white">you must respect others</span>. If a song is submitted to a host, <span className="font-bold text-white">the host must play it</span> — refusing to play a submitted song may cause termination of being a host. Cancel anytime — you keep your free artist account, your profile, and all your tracks.</p>
      {done ? (
        <div className="mt-3 rounded-[var(--radius)] bg-[var(--bg)] p-4 text-center">
          <Radio size={32} className="mx-auto text-[var(--accent)]" />
          <p className="mt-2 font-semibold">You're in — host badge is on.</p>
          <p className="mx-auto mt-1 max-w-md text-sm text-[var(--dim)]">Your station “{stationName}” is recorded at {price}/month, status pending. No card was charged — billing starts when Stripe is connected, using the email you gave.</p>
        </div>
      ) : (
        <form onSubmit={submit} className="mt-4 space-y-3">
          <div>
            <label htmlFor="host-station" className="text-sm font-medium">Station name</label>
            <input id="host-station" {...FIELDS.becomeHost.stationName} value={stationName} onChange={(e) => setStationName(e.target.value)} placeholder="e.g. Majik Made Live" className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]" />
          </div>
          <div>
            <label htmlFor="host-name" className="text-sm font-medium">Your name</label>
            <input id="host-name" {...FIELDS.becomeHost.subscriberName} value={subscriberName} onChange={(e) => setSubscriberName(e.target.value)} className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]" />
          </div>
          <div>
            <label htmlFor="host-email" className="text-sm font-medium">Billing email</label>
            <input id="host-email" {...FIELDS.becomeHost.email} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]" />
          </div>
          {error && <p role="alert" className="text-sm text-[var(--accent)]">{error}</p>}
          <button type="submit" disabled={become.isPending} className="inline-flex w-full items-center justify-center gap-2 rounded-[var(--radius)] bg-[var(--accent)] px-4 py-2.5 font-bold text-[var(--on-accent)] disabled:opacity-50">
            <Radio size={17} /> {become.isPending ? "Signing up…" : `Become a Host — ${price}/month`}
          </button>
          <p className="text-xs text-[var(--dim)]">No charge today. This records your {price}/month plan; Stripe billing starts once the platform's Stripe account is connected. Cancel anytime.</p>
        </form>
      )}
    </div>
  );
}

function SubmitToHostPanel({
  hosts,
  ownTracks,
  submitterName,
  sessions,
  offlineSubmissions,
  viewer,
  onNeedLogin,
}: {
  hosts: Artist[];
  ownTracks: Track[];
  submitterName: string;
  sessions: LiveSession[];
  offlineSubmissions: OfflineSubmission[];
  viewer: Viewer | null;
  onNeedLogin?: () => void;
}) {
  const queryClient = useQueryClient();
  // A station takes submissions when it's live on the platform, or when
  // the host takes them while offline.
  const submittableHosts = hosts.filter((h) => sessions.some((s) => s.hostArtistId === h.id) || h.acceptOfflineSubmissions);
  const [hostId, setHostId] = useState<number>(submittableHosts[0]?.id ?? 0);
  const [trackId, setTrackId] = useState<number>(ownTracks[0]?.id ?? 0);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const [submittedOffline, setSubmittedOffline] = useState(false);
  const host = submittableHosts.find((h) => h.id === hostId) ?? submittableHosts[0] ?? null;
  const hostIsLive = host ? sessions.some((s) => s.hostArtistId === host.id) : false;
  const status = host ? submissionStatusFor(host, sessions, offlineSubmissions, submitterName) : null;
  const stationLabel = hosts.length === 1 ? hosts[0]?.stationName || hosts[0]?.name || "this station" : "a host";

  const submitMut = useMutation({
    mutationFn: async () => api.submitTrackToLive({ hostArtistId: hostId, trackId, submitterName: submitterName.trim() }),
    onSuccess: () => {
      setDone(true);
      void queryClient.invalidateQueries({ queryKey: ["platform"] });
    },
    onError: (e) => setError(e instanceof Error ? e.message : "That submission didn't go through."),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!host) { setError("No station is taking submissions right now — submissions open while a host is on air here, or when a host accepts them while offline."); return; }
    if (!trackId) { setError("Pick one of your tracks to submit."); return; }
    if (!submitterName.trim()) { setError("Log in so the host knows whose track this is."); return; }
    if (status?.limitReached) { setError(status.limitReason ?? "This station isn't taking submissions right now."); return; }
    setError("");
    setSubmittedOffline(!hostIsLive);
    submitMut.mutate();
  };

  if (!viewer) {
    return (
      <div className="mt-8 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
        <h3 className="font-display text-base">SUBMIT A TRACK TO {stationLabel.toUpperCase()}</h3>
        <p className="mt-1 text-sm text-[var(--dim)]">Log in as an artist to send one of your tracks to this station's queue — the host has to play it.</p>
        {onNeedLogin && (
          <button type="button" onClick={onNeedLogin} className="mt-3 inline-flex items-center gap-2 rounded-[var(--radius)] bg-[var(--accent)] px-4 py-2 font-bold text-[var(--on-accent)]">
            <LogIn size={16} /> Log in / Sign up
          </button>
        )}
      </div>
    );
  }

  if (ownTracks.length === 0) {
    return (
      <div className="mt-8 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
        <h3 className="font-display text-base">SUBMIT A TRACK TO {stationLabel.toUpperCase()}</h3>
        <p className="mt-1 text-sm text-[var(--dim)]">Upload a track first — submissions send one of your own tracks to a host's live queue.</p>
      </div>
    );
  }

  if (submittableHosts.length === 0) {
    return (
      <div className="mt-8 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
        <h3 className="font-display text-base">SUBMIT A TRACK TO {stationLabel.toUpperCase()}</h3>
        <p className="mt-1 text-sm text-[var(--dim)]">No station is taking submissions right now — submissions open while a host is on air here, or when a host accepts them while offline.</p>
      </div>
    );
  }

  if (done) {
    return (
      <div className="mt-8 rounded-[var(--radius)] bg-[var(--bg)] p-4 text-center">
        <Check size={26} className="mx-auto text-[var(--accent)]" />
        <p className="mt-1 font-semibold">Submitted to {host?.stationName || host?.name}.</p>
        <p className="mx-auto mt-1 max-w-md text-sm text-[var(--dim)]">{submittedOffline ? "It's queued for the host's next live show — and the rule on this platform is the host must play submitted songs. Tune in when they go live and listen for it." : "It's in the live queue now — and the rule on this platform is the host must play submitted songs. Tune in and listen for it."}</p>
        <button type="button" onClick={() => setDone(false)} className="mt-3 rounded-[var(--radius)] border border-[var(--border)] px-4 py-2 text-sm font-semibold">Submit another</button>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="mt-8 space-y-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
      <h3 className="font-display text-base">SUBMIT A TRACK TO {stationLabel.toUpperCase()}</h3>
      {submittableHosts.length > 1 && (
        <div>
          <label htmlFor="submit-host" className="text-sm font-medium">Station</label>
          <select id="submit-host" value={host?.id ?? 0} onChange={(e) => setHostId(Number(e.target.value))} className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none focus:border-[var(--accent)]">
            {submittableHosts.map((h) => {
              const live = sessions.some((s) => s.hostArtistId === h.id);
              return (<option key={h.id} value={h.id}>{h.stationName || h.name} — {h.name}{live ? " · live now" : " · offline — plays when they go live"}</option>);
            })}
          </select>
        </div>
      )}
      <div>
        <label htmlFor="submit-track" className="text-sm font-medium">Your track</label>
        <select id="submit-track" value={trackId} onChange={(e) => setTrackId(Number(e.target.value))} className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none focus:border-[var(--accent)]">
          {ownTracks.map((t) => (<option key={t.id} value={t.id}>{t.title}</option>))}
        </select>
      </div>
      <p className="text-sm text-[var(--dim)]">Submitting as <span className="font-semibold text-[var(--text)]">{submitterName}</span> to {host?.stationName || host?.name}{hostIsLive ? " — live now." : " — offline, plays when they go live."}</p>
      {status?.limitReached && <p role="alert" className="text-sm text-[var(--accent)]">{status.limitReason}</p>}
      {error && <p role="alert" className="text-sm text-[var(--accent)]">{error}</p>}
      <button type="submit" disabled={submitMut.isPending || !!status?.limitReached} className="inline-flex w-full items-center justify-center gap-2 rounded-[var(--radius)] bg-[var(--accent)] px-4 py-2.5 font-bold text-[var(--on-accent)] disabled:opacity-50">
        <ListPlus size={16} /> {submitMut.isPending ? "Submitting…" : hostIsLive ? "Submit to the live queue" : "Submit — plays when they go live"}
      </button>
      <p className="text-xs text-[var(--dim)]">Submissions land in the host's queue in order{hostIsLive ? " — live now" : " — offline ones join the live queue when the host goes live"}. The fairness rule: a submitted song gets played — refusing may cost the host their station.</p>
    </form>
  );
}

function TipsReceivedSection({ artist, tips, tipSplit }: { artist: Artist; tips: Tip[]; tipSplit: Platform["tipSplit"] }) {
  const mine = tips.filter((t) => t.artistId === artist.id);
  const gross = mine.reduce((s, t) => s + t.amountCents, 0);
  const kept = mine.reduce((s, t) => s + t.artistShareCents, 0);
  return (
    <div className="mt-8">
      <h3 className="font-display text-lg">TIPS YOU'VE RECEIVED</h3>
      <p className="mt-1 text-sm text-[var(--dim)]">You keep {tipSplit.artistPercent}% of every tip — the platform takes {tipSplit.platformPercent}%. Only you see this.</p>
      <div className="mt-3 flex flex-wrap gap-x-6 gap-y-2 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-sm">
        <span><span className="font-display text-lg">{money(gross)}</span> <span className="text-xs uppercase tracking-wider text-[var(--dim)]">Tipped total</span></span>
        <span><span className="font-display text-lg text-[var(--accent)]">{money(kept)}</span> <span className="text-xs uppercase tracking-wider text-[var(--dim)]">You keep ({tipSplit.artistPercent}%)</span></span>
        <span><span className="font-display text-lg">{mine.length}</span> <span className="text-xs uppercase tracking-wider text-[var(--dim)]">Tips</span></span>
      </div>
      {mine.length === 0 ? (
        <p className="mt-3 text-sm text-[var(--dim)]">No tips yet. When a listener tips you or one of your tracks, it shows up here with its split. Real payouts start once Stripe is connected.</p>
      ) : (
        <ul className="mt-3 space-y-2">
          {mine.map((tip) => (
            <li key={tip.id} className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-4 py-3">
              <div className="flex items-baseline justify-between gap-3">
                <p className="text-sm"><span className="font-bold">{tip.tipperName}</span> tipped you{tip.trackTitle && <span className="text-[var(--dim)]"> · {tip.trackTitle}</span>}</p>
                <span className="font-display text-[var(--accent)]">{money(tip.amountCents)}</span>
              </div>
              <p className="mt-1 text-xs text-[var(--dim)]">You get {money(tip.artistShareCents)} ({tipSplit.artistPercent}%) · Platform gets {money(tip.platformFeeCents)} ({tipSplit.platformPercent}%)</p>
              {tip.message && <p className="mt-1 text-sm text-[#cfcfd4]">“{tip.message}”</p>}
              <p className="mt-1 text-xs text-[var(--dim)]">{new Date(tip.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// The shop on a profile: visitors see the artist's products to buy,
// the owner sees the same grid plus listing and sales management.
function ShopManagerSection({ artist, products, orders, tracks, shopSplit, onBuy, onPlayTrack, isOwner }: {
  artist: Artist;
  products: ShopProduct[];
  orders: ShopOrder[];
  tracks: Track[];
  shopSplit: Platform["shopSplit"];
  onBuy: (p: ShopProduct) => void;
  onPlayTrack: (trackId: number) => void;
  isOwner: boolean;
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
    onError: (e) => setManageError(e instanceof Error ? e.message : "Couldn't remove that product."),
  });
  const toggleActive = useMutation({
    mutationFn: (args: { id: number; active: boolean }) => api.setShopProductActive(args),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["platform"] }),
    onError: (e) => setManageError(e instanceof Error ? e.message : "Couldn't update that product."),
  });

  return (
    <div className="mt-8">
      <div className="flex flex-wrap items-center gap-3">
        <h3 className="font-display text-lg">{isOwner ? "YOUR SHOP" : "SHOP"}</h3>
        <span className="rounded-full bg-[var(--accent)] px-3 py-1 text-xs font-bold text-[var(--on-accent)]">ARTIST KEEPS {shopSplit.artistPercent}% · PLATFORM {shopSplit.platformPercent}%</span>
        {isOwner && (
          <button type="button" onClick={() => setShowSell((v) => !v)} className="inline-flex items-center gap-1 rounded-[var(--radius)] bg-[var(--accent)] px-4 py-2 text-sm font-bold text-[var(--on-accent)]">
            <Plus size={16} /> Sell in the shop
          </button>
        )}
      </div>
      {isOwner ? (
        <p className="mt-2 max-w-2xl text-sm text-[#cfcfd4]">You set your own price on every item — each track and each merch item carries its own price that you pick. When it sells you keep {shopSplit.artistPercent}%, platform takes {shopSplit.platformPercent}%.</p>
      ) : (
        <p className="mt-2 max-w-2xl text-sm text-[#cfcfd4]">Tracks and merch from {artist.name} — every item carries a price they picked.</p>
      )}
      {showSell && <ShopSellForm artists={[artist]} tracks={ownTracks} artistPercent={shopSplit.artistPercent} platformPercent={shopSplit.platformPercent} onDone={() => setShowSell(false)} />}
      {manageError && <p role="alert" className="mt-3 text-sm text-[var(--accent)]">{manageError}</p>}
      {visibleProducts.length === 0 && !showSell && <p className="mt-3 text-sm text-[var(--dim)]">{isOwner ? "Nothing listed yet — list a track download or a merch item and it lands in the Shop." : "Nothing in the shop yet."}</p>}
      {visibleProducts.length > 0 && (
        <ul className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {visibleProducts.map((p) => (
            <ShopProductCard key={p.id} product={p} onBuy={() => onBuy(p)} onPlayTrack={onPlayTrack} showManage={isOwner} onToggleActive={() => toggleActive.mutate({ id: p.id, active: !p.active })} onDelete={() => remove.mutate(p.id)} confirmDelete={confirmDeleteId === p.id} onAskDelete={() => setConfirmDeleteId(p.id)} onCancelDelete={() => setConfirmDeleteId(null)} busy={remove.isPending || toggleActive.isPending} />
          ))}
        </ul>
      )}
      {isOwner && (
        <>
          <h4 className="mt-6 text-sm font-bold uppercase tracking-wider text-[var(--dim)]">Your sales</h4>
          {ownOrders.length === 0 ? (
            <p className="mt-3 text-sm text-[var(--dim)]">No sales yet. When someone buys one of your items, it shows up here with its split.</p>
          ) : (
            <ul className="mt-3 space-y-2">
              {ownOrders.map((o) => (
                <li key={o.id} className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-4 py-3">
                  <div className="flex items-baseline justify-between gap-3">
                    <p className="text-sm"><span className="font-bold">{o.buyerName}</span> bought <span className="font-semibold">{o.productTitle ?? "a shop item"}</span>{o.quantity > 1 ? <span className="text-[var(--dim)]"> × {o.quantity}</span> : null}</p>
                    <span className="font-display shrink-0 text-[var(--accent)]">{money(o.amountCents)}</span>
                  </div>
                  <p className="mt-1 text-xs text-[var(--dim)]">{o.productKind === "track" ? "Music download" : o.productKind === "merch" ? "Merch" : "Shop"} · You get {money(o.artistShareCents)} ({shopSplit.artistPercent}%) · Platform gets {money(o.platformFeeCents)} ({shopSplit.platformPercent}%)</p>
                  <p className="mt-1 text-xs text-[var(--dim)]">{new Date(o.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}</p>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}

function SubmissionSettingsSection({ artist, offlineSubmissions }: { artist: Artist; offlineSubmissions: OfflineSubmission[] }) {
  const queryClient = useQueryClient();
  const [acceptOffline, setAcceptOffline] = useState(artist.acceptOfflineSubmissions);
  const [maxQueue, setMaxQueue] = useState(artist.maxSubmissions != null ? String(artist.maxSubmissions) : "");
  const [maxPerDay, setMaxPerDay] = useState(artist.maxSubmissionsPerListenerPerDay != null ? String(artist.maxSubmissionsPerListenerPerDay) : "");
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  // Keep the form in step with the saved settings after a save refreshes them.
  useEffect(() => {
    setAcceptOffline(artist.acceptOfflineSubmissions);
    setMaxQueue(artist.maxSubmissions != null ? String(artist.maxSubmissions) : "");
    setMaxPerDay(artist.maxSubmissionsPerListenerPerDay != null ? String(artist.maxSubmissionsPerListenerPerDay) : "");
  }, [artist.id, artist.acceptOfflineSubmissions, artist.maxSubmissions, artist.maxSubmissionsPerListenerPerDay]);

  const saveMut = useMutation({
    mutationFn: async () => {
      const parseCap = (raw: string, label: string, max: number): number | null => {
        const v = raw.trim();
        if (v === "") return null;
        const n = Number(v);
        if (!Number.isInteger(n) || n < 1 || n > max) throw new Error(`${label} must be a whole number from 1 to ${max}, or leave it blank for no limit.`);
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
    onError: (e) => setError(e instanceof Error ? e.message : "Those settings didn't save."),
  });

  const pending = offlineSubmissions.filter((s) => s.hostArtistId === artist.id && s.status === "pending");

  return (
    <div className="mt-8">
      <h4 className="font-display text-lg">SUBMISSION RULES</h4>
      <p className="mt-1 max-w-2xl text-sm text-[#cfcfd4]">
        You decide how submissions reach your station. Turn on offline submissions and listeners can send tracks even when you're not live — they queue up and join your live queue when you go live on the platform. The fairness rule still applies: a submitted song must be played.
      </p>
      <div className="mt-3 space-y-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
        <label className="flex cursor-pointer items-start gap-3 text-sm">
          <input
            type="checkbox"
            checked={acceptOffline}
            onChange={(e) => { setAcceptOffline(e.target.checked); setSaved(false); }}
            className="mt-0.5 h-4 w-4 accent-[var(--accent)]"
          />
          <span>
            <span className="font-semibold">Accept submissions while offline</span>
            <span className="mt-0.5 block text-xs text-[var(--dim)]">Off by default. When it's on, your station shows ACCEPTING SUBMISSIONS on the Live tab even when you're not on air.</span>
          </span>
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="sub-max-queue" className="text-sm font-medium">Max submissions in queue</label>
            <input
              id="sub-max-queue"
              {...FIELDS.setSubmissionSettings.maxSubmissions}
              value={maxQueue}
              onChange={(e) => { setMaxQueue(e.target.value); setSaved(false); }}
              placeholder="No limit"
              inputMode="numeric"
              className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]"
            />
            <p className="mt-1 text-xs text-[var(--dim)]">Blank means no limit. Counts your outstanding submissions — waiting offline ones plus unplayed ones in the live queue.</p>
          </div>
          <div>
            <label htmlFor="sub-max-per-day" className="text-sm font-medium">Max per listener per day</label>
            <input
              id="sub-max-per-day"
              {...FIELDS.setSubmissionSettings.maxSubmissionsPerListenerPerDay}
              value={maxPerDay}
              onChange={(e) => { setMaxPerDay(e.target.value); setSaved(false); }}
              placeholder="No limit"
              inputMode="numeric"
              className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]"
            />
            <p className="mt-1 text-xs text-[var(--dim)]">Blank means no limit. One listener can only send this many tracks to your station each day.</p>
          </div>
        </div>
        {error && <p role="alert" className="text-sm text-[var(--accent)]">{error}</p>}
        {saved && <p className="text-sm font-semibold text-[var(--accent)]">Saved — your submission rules are live.</p>}
        <button
          type="button"
          onClick={() => saveMut.mutate()}
          disabled={saveMut.isPending}
          className="inline-flex items-center gap-2 rounded-[var(--radius)] bg-[var(--accent)] px-4 py-2.5 font-bold text-[var(--on-accent)] disabled:opacity-50"
        >
          <Check size={16} /> {saveMut.isPending ? "Saving…" : "Save submission rules"}
        </button>
      </div>
      {pending.length > 0 && (
        <div className="mt-4">
          <h5 className="text-sm font-bold uppercase tracking-wider text-[var(--dim)]">Submissions waiting for your next live show ({pending.length})</h5>
          <ul className="mt-2 space-y-2">
            {pending.map((s) => (
              <li key={s.id} className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-4 py-3">
                <p className="text-sm"><span className="font-semibold">{s.trackTitle ?? "Untitled track"}</span> <span className="text-[var(--dim)]">· {s.trackArtistName ?? ""}</span></p>
                <p className="mt-1 text-xs text-[var(--dim)]">Sent by {s.submittedBy || "a listener"} · {new Date(s.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })}</p>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-[var(--dim)]">They join your live queue in order the next time you go live on the platform.</p>
        </div>
      )}
    </div>
  );
}

function HostSection({ data, artist, onGoLive }: { data: Platform; artist: Artist; onGoLive: () => void }) {
  const boosts = data.boosts.filter((b) => b.hostArtistId === artist.id);
  if (!artist.isHost) {
    return <BecomeHostForm artist={artist} hostPlan={data.hostPlan} subscriptions={data.hostSubscriptions} />;
  }
  return (
    <div className="mt-8">
      <div className="flex flex-wrap items-center gap-3">
        <h3 className="font-display text-lg">YOUR STATION</h3>
        <span className="rounded-full border border-[var(--accent)] px-2 py-0.5 text-[10px] font-bold text-[var(--accent)]">HOST</span>
        <button type="button" onClick={onGoLive} className="inline-flex items-center gap-1 rounded-full bg-[#e8112d] px-3 py-1.5 text-xs font-bold text-white">
          <RadioTower size={13} /> Open the Live tab
        </button>
      </div>
      <p className="mt-2 max-w-2xl text-sm text-[#cfcfd4]">Your station “{artist.stationName || artist.name}” — run it live from here, set your own boost prices and submission rules, and watch the boosts land. A boost puts a track on your station featured up top with guaranteed play — you keep {data.boostSplit.hostPercent}%, platform takes {data.boostSplit.platformPercent}%.</p>
      <GoLivePanel artists={[artist]} sessions={data.liveSessions} songRequests={data.songRequests} tracks={data.tracks} onBecomeHost={() => {}} />
      <SubmissionSettingsSection artist={artist} offlineSubmissions={data.offlineSubmissions} />
      <HostBoostPricingManager artists={[artist]} defaultTiers={data.boostTiers} hostPercent={data.boostSplit.hostPercent} platformPercent={data.boostSplit.platformPercent} lockHostId={artist.id} />
      {boosts.length > 0 && (
        <>
          <h4 className="mt-6 text-sm font-bold uppercase tracking-wider text-[var(--dim)]">Boosts on your station</h4>
          <ul className="mt-3 space-y-2">
            {boosts.map((boost) => (
              <li key={boost.id} className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-4 py-3">
                <div className="flex items-baseline justify-between gap-3">
                  <p className="text-sm"><span className="font-bold">{boost.boosterName}</span> boosted <span className="font-semibold">{boost.trackTitle ?? "a track"}</span></p>
                  <span className="font-display shrink-0 text-[var(--accent)]">{money(boost.amountCents)}</span>
                </div>
                <p className="mt-1 text-xs text-[var(--dim)]">{boost.tierName} tier · You get {money(boost.hostShareCents)} ({data.boostSplit.hostPercent}%) · Platform gets {money(boost.platformFeeCents)} ({data.boostSplit.platformPercent}%) · Guaranteed play on the station</p>
                {boost.message && <p className="mt-1 text-sm text-[#cfcfd4]">“{boost.message}”</p>}
                <p className="mt-1 text-xs text-[var(--dim)]">{new Date(boost.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}</p>
              </li>
            ))}
          </ul>
        </>
      )}
      <BecomeHostForm artist={artist} hostPlan={data.hostPlan} subscriptions={data.hostSubscriptions} />
    </div>
  );
}

function ArtistGallery({ artist }: { artist: Artist }) {
  const queryClient = useQueryClient();
  const [showAdd, setShowAdd] = useState(false);
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [caption, setCaption] = useState("");
  const [error, setError] = useState("");
  const [confirmRemoveId, setConfirmRemoveId] = useState<number | null>(null);

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["platform"] });

  const add = useMutation({
    mutationFn: async () => {
      if (!photoFile) throw new Error("Pick a picture first.");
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
    onError: (e) => setError(e instanceof Error ? e.message : "Couldn't add that picture."),
  });

  const remove = useMutation({
    mutationFn: (id: number) => api.deleteArtistPhoto({ id }),
    onSuccess: () => {
      void invalidate();
      setConfirmRemoveId(null);
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Couldn't remove that picture."),
  });

  return (
    <div className="mt-3">
      <div className="flex items-center justify-between">
        <h4 className="text-xs font-bold tracking-wide text-[var(--dim)]">
          PICTURES{artist.photos.length > 0 ? ` · ${artist.photos.length}` : ""}
        </h4>
        <button
          type="button"
          onClick={() => setShowAdd((v) => !v)}
          className="inline-flex items-center gap-1 rounded-[var(--radius)] border border-[var(--border)] px-2.5 py-1.5 text-xs font-semibold"
        >
          <ImagePlus size={14} /> Add picture
        </button>
      </div>

      {artist.photos.length > 0 ? (
        <ul className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-4">
          {artist.photos.map((photo) => (
            <li key={photo.id} className="relative">
              <img src={photo.url} alt={photo.caption || `Picture on ${artist.name}'s profile`} className="aspect-square w-full rounded object-cover" />
              {photo.caption && <p className="mt-1 truncate text-xs text-[var(--dim)]">{photo.caption}</p>}
              {confirmRemoveId === photo.id ? (
                <span className="absolute right-1 top-1 flex gap-1">
                  <button
                    type="button"
                    aria-label={`Confirm remove ${photo.caption || "picture"}`}
                    onClick={() => remove.mutate(photo.id)}
                    disabled={remove.isPending}
                    className="flex h-7 w-7 items-center justify-center rounded-full bg-[var(--accent)] text-[var(--on-accent)] disabled:opacity-50"
                  >
                    <Check size={14} />
                  </button>
                  <button
                    type="button"
                    aria-label="Keep picture"
                    onClick={() => setConfirmRemoveId(null)}
                    className="flex h-7 w-7 items-center justify-center rounded-full bg-black/70 text-white"
                  >
                    <X size={14} />
                  </button>
                </span>
              ) : (
                <button
                  type="button"
                  aria-label={`Remove ${photo.caption || "picture"} from ${artist.name}'s profile`}
                  onClick={() => setConfirmRemoveId(photo.id)}
                  className="absolute right-1 top-1 flex h-7 w-7 items-center justify-center rounded-full bg-black/70 text-white"
                >
                  <Trash2 size={13} />
                </button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        !showAdd && <p className="mt-1 text-xs text-[var(--dim)]">No pictures yet — add some so people can see who's behind the music.</p>
      )}

      {showAdd && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!photoFile) {
              setError("Pick a picture first.");
              return;
            }
            setError("");
            add.mutate();
          }}
          className="mt-2 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] p-3"
        >
          <div className="space-y-3">
            <ImagePicker id={`gallery-photo-${artist.id}`} label="Picture" file={photoFile} onPick={setPhotoFile} />
            <div>
              <label htmlFor={`gallery-caption-${artist.id}`} className="text-sm font-medium">Caption (optional)</label>
              <input
                id={`gallery-caption-${artist.id}`}
                {...FIELDS.addArtistPhoto.caption}
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
                placeholder="In the studio, on stage…"
                className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]"
              />
            </div>
          </div>
          {error && <p role="alert" className="mt-2 text-sm text-[var(--accent)]">{error}</p>}
          <div className="mt-3 flex gap-2">
            <button type="submit" disabled={add.isPending} className="flex-1 rounded-[var(--radius)] bg-[var(--accent)] px-4 py-2 font-bold text-[var(--on-accent)] disabled:opacity-50">
              {add.isPending ? "Adding…" : "Add picture"}
            </button>
            <button
              type="button"
              onClick={() => {
                setShowAdd(false);
                setPhotoFile(null);
                setCaption("");
                setError("");
              }}
              className="rounded-[var(--radius)] border border-[var(--border)] px-4 py-2 font-semibold"
            >
              Cancel
            </button>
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
    onError: (e) => setError(e instanceof Error ? e.message : "Couldn't add that artist."),
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim()) {
      setNameError("Give the artist a name first.");
      return;
    }
    setNameError("");
    create.mutate();
  };

  const inputCls = "mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]";

  return (
    <form onSubmit={submit} className="mt-4 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
      <h3 className="font-semibold">New artist profile</h3>
      <p className="mt-1 text-sm text-[var(--dim)]">Fill out the whole profile — who you are, your sound, where you're from, your link, and your pictures. You can add more pictures to the gallery after.</p>
      <div className="mt-3 space-y-3">
        <div>
          <label htmlFor="new-artist-name" className="text-sm font-medium">Artist name</label>
          <input id="new-artist-name" {...FIELDS.createArtist.name} value={name} onChange={(e) => setName(e.target.value)} className={inputCls} />
          {nameError && <p className="mt-1 text-sm text-[var(--accent)]">{nameError}</p>}
        </div>
        <div>
          <label htmlFor="new-artist-tagline" className="text-sm font-medium">Tagline</label>
          <input id="new-artist-tagline" {...FIELDS.createArtist.tagline} value={tagline} onChange={(e) => setTagline(e.target.value)} placeholder="One line that says it all" className={inputCls} />
        </div>
        <div>
          <label htmlFor="new-artist-bio" className="text-sm font-medium">Bio</label>
          <textarea id="new-artist-bio" {...FIELDS.createArtist.bio} value={bio} onChange={(e) => setBio(e.target.value)} rows={4} placeholder="Your story — where you started, what you make, what you're about." className={inputCls} />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="new-artist-genre" className="text-sm font-medium">Genre</label>
            <select id="new-artist-genre" value={genre} onChange={(e) => setGenre(e.target.value)} className={inputCls}>
              <option value="">Pick a genre</option>
              {GENRES.map((g) => (
                <option key={g} value={g}>{g}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="new-artist-location" className="text-sm font-medium">Location</label>
            <input id="new-artist-location" {...FIELDS.createArtist.location} value={location} onChange={(e) => setLocation(e.target.value)} placeholder="City, State" className={inputCls} />
          </div>
        </div>
        <div>
          <label htmlFor="new-artist-website" className="text-sm font-medium">Website / link</label>
          <input id="new-artist-website" {...FIELDS.createArtist.website} value={website} onChange={(e) => setWebsite(e.target.value)} placeholder="yourlink.com" className={inputCls} />
        </div>
        <ImagePicker id="new-artist-avatar" label="Profile picture (optional)" file={avatarFile} onPick={setAvatarFile} round />
        <ImagePicker id="new-artist-banner" label="Banner picture (optional) — the wide photo across the top of your profile" file={bannerFile} onPick={setBannerFile} />
      </div>
      {error && <p role="alert" className="mt-3 text-sm text-[var(--accent)]">{error}</p>}
      <button type="submit" disabled={create.isPending} className="mt-4 w-full rounded-[var(--radius)] bg-[var(--accent)] px-4 py-2.5 font-bold text-[var(--on-accent)] disabled:opacity-50">
        {create.isPending ? "Adding…" : "Add artist"}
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
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [bannerFile, setBannerFile] = useState<File | null>(null);
  const [error, setError] = useState("");

  const update = useMutation({
    mutationFn: async () => {
      const avatar = avatarFile ? await fileToBase64(avatarFile) : undefined;
      const banner = bannerFile ? await fileToBase64(bannerFile) : undefined;
      return api.updateArtist({
        id: artist.id,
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
    onError: (e) => setError(e instanceof Error ? e.message : "Couldn't save those changes."),
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim()) {
      setError("The name can't be empty.");
      return;
    }
    update.mutate();
  };

  const inputCls = "mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]";

  return (
    <form onSubmit={submit} className="mt-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] p-3">
      <div className="space-y-3">
        <div>
          <label htmlFor={`edit-name-${artist.id}`} className="text-sm font-medium">Name</label>
          <input id={`edit-name-${artist.id}`} {...FIELDS.updateArtist.name} value={name} onChange={(e) => setName(e.target.value)} className={inputCls} />
        </div>
        <div>
          <label htmlFor={`edit-tagline-${artist.id}`} className="text-sm font-medium">Tagline</label>
          <input id={`edit-tagline-${artist.id}`} {...FIELDS.updateArtist.tagline} value={tagline} onChange={(e) => setTagline(e.target.value)} placeholder="One line that says it all" className={inputCls} />
        </div>
        <div>
          <label htmlFor={`edit-bio-${artist.id}`} className="text-sm font-medium">Bio</label>
          <textarea id={`edit-bio-${artist.id}`} {...FIELDS.updateArtist.bio} value={bio} onChange={(e) => setBio(e.target.value)} rows={4} placeholder="Your story — where you started, what you make, what you're about." className={inputCls} />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor={`edit-genre-${artist.id}`} className="text-sm font-medium">Genre</label>
            <select id={`edit-genre-${artist.id}`} value={genre} onChange={(e) => setGenre(e.target.value)} className={inputCls}>
              <option value="">Pick a genre</option>
              {GENRES.map((g) => (
                <option key={g} value={g}>{g}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor={`edit-location-${artist.id}`} className="text-sm font-medium">Location</label>
            <input id={`edit-location-${artist.id}`} {...FIELDS.updateArtist.location} value={location} onChange={(e) => setLocation(e.target.value)} placeholder="City, State" className={inputCls} />
          </div>
        </div>
        <div>
          <label htmlFor={`edit-website-${artist.id}`} className="text-sm font-medium">Website / link</label>
          <input id={`edit-website-${artist.id}`} {...FIELDS.updateArtist.website} value={website} onChange={(e) => setWebsite(e.target.value)} placeholder="yourlink.com" className={inputCls} />
        </div>
        <ImagePicker id={`edit-avatar-${artist.id}`} label="Profile picture" file={avatarFile} currentUrl={artist.avatarUrl} onPick={setAvatarFile} round />
        <ImagePicker id={`edit-banner-${artist.id}`} label="Banner picture — the wide photo across the top of your profile" file={bannerFile} currentUrl={artist.bannerUrl} onPick={setBannerFile} />
        <p className="text-xs text-[var(--dim)]">Pictures save with this form. To add more pictures, use Add picture in the Pictures section below.</p>
      </div>
      {error && <p role="alert" className="mt-2 text-sm text-[var(--accent)]">{error}</p>}
      <div className="mt-3 flex gap-2">
        <button type="submit" disabled={update.isPending} className="flex-1 rounded-[var(--radius)] bg-[var(--accent)] px-4 py-2 font-bold text-[var(--on-accent)] disabled:opacity-50">
          {update.isPending ? "Saving…" : "Save profile"}
        </button>
        <button type="button" onClick={onDone} className="rounded-[var(--radius)] border border-[var(--border)] px-4 py-2 font-semibold">
          Cancel
        </button>
      </div>
    </form>
  );
}

function TrackEditForm({ track, onDone }: { track: Track; onDone: () => void }) {
  const queryClient = useQueryClient();
  const [title, setTitle] = useState(track.title);
  const [genre, setGenre] = useState(track.genre);
  const [description, setDescription] = useState(track.description);
  const [explicit, setExplicit] = useState(track.explicit);
  const [error, setError] = useState("");

  const update = useMutation({
    mutationFn: () => api.updateTrack({ id: track.id, title: title.trim(), genre, description: description.trim(), explicit }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["platform"] });
      onDone();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Couldn't save that track."),
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!title.trim()) {
      setError("The title can't be empty.");
      return;
    }
    update.mutate();
  };

  return (
    <form onSubmit={submit} className="mt-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] p-3">
      <div className="space-y-3">
        <div>
          <label htmlFor={`track-title-${track.id}`} className="text-sm font-medium">Title</label>
          <input id={`track-title-${track.id}`} {...FIELDS.updateTrack.title} value={title} onChange={(e) => setTitle(e.target.value)} className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm outline-none focus:border-[var(--accent)]" />
        </div>
        <div>
          <label htmlFor={`track-genre-${track.id}`} className="text-sm font-medium">Genre</label>
          <select id={`track-genre-${track.id}`} value={genre} onChange={(e) => setGenre(e.target.value)} className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm outline-none focus:border-[var(--accent)]">
            {GENRES.map((g) => (
              <option key={g} value={g}>{g}</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor={`track-desc-${track.id}`} className="text-sm font-medium">Description</label>
          <textarea id={`track-desc-${track.id}`} {...FIELDS.updateTrack.description} value={description} onChange={(e) => setDescription(e.target.value)} rows={2} className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm outline-none focus:border-[var(--accent)]" />
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={explicit} onChange={(e) => setExplicit(e.target.checked)} className="h-5 w-5 accent-[#ff5a1f]" />
          Explicit lyrics
        </label>
      </div>
      {error && <p role="alert" className="mt-2 text-sm text-[var(--accent)]">{error}</p>}
      <div className="mt-3 flex gap-2">
        <button type="submit" disabled={update.isPending} className="flex-1 rounded-[var(--radius)] bg-[var(--accent)] px-4 py-2 font-bold text-[var(--on-accent)] disabled:opacity-50">
          {update.isPending ? "Saving…" : "Save track"}
        </button>
        <button type="button" onClick={onDone} className="rounded-[var(--radius)] border border-[var(--border)] px-4 py-2 font-semibold">Cancel</button>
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
  const [confirmReset, setConfirmReset] = useState(false);

  // Sync draft when host changes or data refreshes
  useEffect(() => {
    if (!selectedHost) return;
    setDraft(
      selectedHost.boostTiers.map((t) => ({
        name: t.name,
        priceDollars: String(t.amountCents / 100),
        blurb: t.blurb,
      })),
    );
    setError("");
    setSavedMsg("");
    setConfirmReset(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedHost?.id, selectedHost?.usesCustomBoostPricing, selectedHost?.boostTiers.length]);

  const save = useMutation({
    mutationFn: async () => {
      if (!selectedHost) throw new Error("Pick a host first.");
      const tiers = draft.map((d) => ({
        name: d.name.trim(),
        amountCents: Math.round(Number(d.priceDollars) * 100),
        blurb: d.blurb.trim(),
      }));
      return api.setHostBoostPricing({ hostArtistId: selectedHost.id, tiers });
    },
    onSuccess: () => {
      setSavedMsg("Your boost prices are live on your station — listeners now see your prices when they boost.");
      void queryClient.invalidateQueries({ queryKey: ["platform"] });
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Couldn't save those prices."),
  });

  const reset = useMutation({
    mutationFn: async () => {
      if (!selectedHost) throw new Error("Pick a host first.");
      return api.resetHostBoostPricing({ hostArtistId: selectedHost.id });
    },
    onSuccess: () => {
      setSavedMsg("Back on the platform defaults — $5 to $50 tiers.");
      setConfirmReset(false);
      void queryClient.invalidateQueries({ queryKey: ["platform"] });
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Couldn't reset those prices."),
  });

  const useDefaults = () => {
    setDraft(defaultTiers.map((t) => ({ name: t.name, priceDollars: String(t.amountCents / 100), blurb: t.blurb })));
    setSavedMsg("");
    setError("");
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!selectedHost) {
      setError("Become a host first, then you can set your boost prices.");
      return;
    }
    if (draft.length === 0) {
      setError("Add at least one boost tier.");
      return;
    }
    for (let i = 0; i < draft.length; i++) {
      const d = draft[i]!;
      if (!d.name.trim()) {
        setError(`Tier ${i + 1} needs a name.`);
        return;
      }
      const cents = Math.round(Number(d.priceDollars) * 100);
      if (!Number.isFinite(cents) || cents < 100 || cents > 20000) {
        setError(`"${d.name || `Tier ${i + 1}`}" price must be between $1 and $200.`);
        return;
      }
    }
    const amounts = draft.map((d) => Math.round(Number(d.priceDollars) * 100));
    if (new Set(amounts).size !== amounts.length) {
      setError("Each tier needs its own price — no two tiers can cost the same.");
      return;
    }
    setError("");
    setSavedMsg("");
    save.mutate();
  };

  if (hosts.length === 0) {
    return (
      <div className="mt-4 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
        <div className="flex flex-wrap items-center gap-2">
          <Zap size={18} className="text-[var(--accent)]" />
          <h3 className="font-display text-base">SET YOUR OWN BOOST PRICES</h3>
        </div>
        <p className="mt-2 text-sm text-[var(--dim)]">Hosts set their own boost prices here. Become a host first — $2.99/month — and this is where you price your station your way.</p>
      </div>
    );
  }

  return (
    <div className="mt-4 rounded-[var(--radius)] border-2 border-[var(--accent)] bg-[var(--surface)] p-4">
      <div className="flex flex-wrap items-center gap-2">
        <Zap size={18} className="text-[var(--accent)]" />
        <h3 className="font-display text-base">YOUR STATION, YOUR PRICES — SET YOUR BOOST TIERS</h3>
        {selectedHost?.usesCustomBoostPricing ? (
          <span className="rounded-full bg-[var(--accent)] px-2 py-0.5 text-[10px] font-bold text-[var(--on-accent)]">CUSTOM PRICES LIVE</span>
        ) : (
          <span className="rounded-full border border-[var(--border)] px-2 py-0.5 text-[10px] font-bold text-[var(--dim)]">ON DEFAULTS</span>
        )}
      </div>
      <p className="mt-2 max-w-2xl text-sm text-[#cfcfd4]">
        This is your call as a host. Set what a boost costs on <span className="font-bold text-white">your</span> station — name your tiers, set your prices from <span className="font-bold text-white">$1 to $200</span>, up to 8 tiers. You still keep <span className="font-bold text-white">{hostPercent}%</span> of every boost, platform takes {platformPercent}%. Change them anytime; new prices apply to the next boost.
      </p>

      <form onSubmit={submit} className="mt-4">
        {lockHostId == null && (
        <div>
          <label htmlFor="pricing-host" className="text-sm font-medium">Your station</label>
          <select
            id="pricing-host"
            aria-label="Choose host station to set boost prices for"
            value={selectedHost?.id ?? 0}
            onChange={(e) => setSelectedHostId(Number(e.target.value))}
            className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none focus:border-[var(--accent)]"
          >
            {hosts.map((h) => (
              <option key={h.id} value={h.id}>
                {h.stationName || h.name} — {h.name}{h.usesCustomBoostPricing ? " · custom prices" : " · defaults"}
              </option>
            ))}
          </select>
          {selectedHost && (
            <p className="mt-1 text-xs text-[var(--dim)]">
              {selectedHost.usesCustomBoostPricing
                ? `Currently charging your own prices on ${selectedHost.stationName || selectedHost.name}.`
                : `Currently on platform defaults ($5–$50) on ${selectedHost.stationName || selectedHost.name}. Save below to go custom.`}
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
              <div key={idx} className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] p-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-bold uppercase tracking-wider text-[var(--accent)]">Tier {idx + 1}</p>
                  {draft.length > 1 && (
                    <button
                      type="button"
                      aria-label={`Remove tier ${tier.name || idx + 1}`}
                      onClick={() => setDraft((prev) => prev.filter((_, i) => i !== idx))}
                      className="inline-flex items-center gap-1 rounded border border-[var(--border)] px-2 py-1 text-xs font-semibold text-[var(--dim)]"
                    >
                      <Trash2 size={13} /> Remove
                    </button>
                  )}
                </div>
                <div className="mt-2 grid gap-3 sm:grid-cols-3">
                  <div>
                    <label htmlFor={`tier-name-${idx}`} className="text-xs font-medium text-[var(--dim)]">Tier name</label>
                    <input
                      id={`tier-name-${idx}`}
                      value={tier.name}
                      maxLength={40}
                      onChange={(e) => setDraft((prev) => prev.map((t, i) => (i === idx ? { ...t, name: e.target.value } : t)))}
                      placeholder="e.g. Headliner"
                      className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]"
                    />
                  </div>
                  <div>
                    <label htmlFor={`tier-price-${idx}`} className="text-xs font-medium text-[var(--dim)]">Price ($)</label>
                    <input
                      id={`tier-price-${idx}`}
                      type="number"
                      min={1}
                      max={200}
                      step={1}
                      value={tier.priceDollars}
                      onChange={(e) => setDraft((prev) => prev.map((t, i) => (i === idx ? { ...t, priceDollars: e.target.value } : t)))}
                      className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm outline-none focus:border-[var(--accent)]"
                    />
                    {valid && <p className="mt-1 text-xs text-[var(--dim)]">You keep {money(hostGets)} · Platform {money(cents - hostGets)}</p>}
                    {!valid && tier.priceDollars.trim() !== "" && <p className="mt-1 text-xs text-[var(--accent)]">$1–$200 only</p>}
                  </div>
                  <div>
                    <label htmlFor={`tier-blurb-${idx}`} className="text-xs font-medium text-[var(--dim)]">What they get</label>
                    <input
                      id={`tier-blurb-${idx}`}
                      value={tier.blurb}
                      maxLength={160}
                      onChange={(e) => setDraft((prev) => prev.map((t, i) => (i === idx ? { ...t, blurb: e.target.value } : t)))}
                      placeholder="Featured + guaranteed play"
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
            onClick={() => setDraft((prev) => [...prev, { name: "", priceDollars: "10", blurb: "Featured on the station + guaranteed play" }])}
            className="inline-flex items-center gap-1 rounded-[var(--radius)] border border-[var(--border)] px-3 py-2 text-sm font-semibold disabled:opacity-40"
          >
            <Plus size={15} /> Add tier {draft.length >= 8 ? "(max 8)" : ""}
          </button>
          <button type="button" onClick={useDefaults} className="rounded-[var(--radius)] border border-[var(--border)] px-3 py-2 text-sm font-semibold">
            Start from defaults ($5–$50)
          </button>
        </div>

        {error && <p role="alert" className="mt-3 text-sm text-[var(--accent)]">{error}</p>}
        {savedMsg && (
          <p role="status" className="mt-3 rounded-[var(--radius)] border border-[var(--accent)] bg-[#1a0f08] px-3 py-2 text-sm font-semibold text-white">
            <Check size={15} className="mr-1 inline align-[-2px] text-[var(--accent)]" /> {savedMsg}
          </p>
        )}

        <button type="submit" disabled={save.isPending} className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-[var(--radius)] bg-[var(--accent)] px-4 py-2.5 font-bold text-[var(--on-accent)] disabled:opacity-50">
          <Zap size={17} /> {save.isPending ? "Saving your prices…" : "Save my boost prices"}
        </button>
        <p className="mt-2 text-xs text-[var(--dim)]">Prices are per station. Listeners boosting onto your station will only see your prices. You can change them anytime.</p>

        {selectedHost?.usesCustomBoostPricing && (
          <div className="mt-3 border-t border-[var(--border)] pt-3">
            {confirmReset ? (
              <button type="button" onClick={() => reset.mutate()} disabled={reset.isPending} className="rounded bg-[var(--accent)] px-3 py-1.5 text-xs font-bold text-[var(--on-accent)] disabled:opacity-50">
                {reset.isPending ? "Resetting…" : "Tap again to go back to $5–$50 defaults"}
              </button>
            ) : (
              <button type="button" onClick={() => setConfirmReset(true)} className="rounded-[var(--radius)] border border-[var(--border)] px-3 py-1.5 text-xs font-semibold">
                Reset to platform defaults ($5–$50)
              </button>
            )}
          </div>
        )}
      </form>
    </div>
  );
}

function LiveTab({
  artists,
  sessions,
  offlineSubmissions,
  songRequests,
  tracks,
  listenerName,
  onListenerNameChange,
  tunedSessionId,
  onTuneIn,
  onLeave,
  onBecomeHost,
}: {
  artists: Artist[];
  sessions: LiveSession[];
  offlineSubmissions: OfflineSubmission[];
  songRequests: SongRequest[];
  tracks: Track[];
  listenerName: string;
  onListenerNameChange: (n: string) => void;
  tunedSessionId: number | null;
  onTuneIn: (id: number) => void;
  onLeave: () => void;
  onBecomeHost: () => void;
}) {
  const liveArtists = artists.filter((a) => a.isLive);
  const hosts = artists.filter((a) => a.isHost);
  const offlineAcceptingHosts = hosts.filter((a) => !a.isLive && a.acceptOfflineSubmissions);
  const tunedSession = sessions.find((s) => s.id === tunedSessionId) ?? null;
  const tunedHost = tunedSession ? (artists.find((a) => a.id === tunedSession.hostArtistId) ?? null) : null;
  const tunedStatus = tunedHost ? submissionStatusFor(tunedHost, sessions, offlineSubmissions, listenerName) : null;
  const [submitForId, setSubmitForId] = useState<number | null>(null);
  const [submitOfflineForId, setSubmitOfflineForId] = useState<number | null>(null);
  const [requestForId, setRequestForId] = useState<number | null>(null);

  return (
    <section aria-label="Live stations" className="pt-4">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="font-display text-xl">LIVE</h2>
        {liveArtists.length > 0 && <LiveBadge />}
        <span className="text-sm text-[var(--dim)]">{liveArtists.length} station{liveArtists.length === 1 ? "" : "s"} on air</span>
        {sessions.length > 0 && (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#e8112d] px-2.5 py-0.5 text-[10px] font-bold text-white">
            <Headphones size={11} /> {sessions.reduce((sum, s) => sum + s.listeningNow, 0)} LISTENING NOW
          </span>
        )}
      </div>
      <p className="mt-2 max-w-2xl text-sm text-[#cfcfd4]">
        Hosts run their station live two ways: <span className="font-bold text-white">right here on the platform</span> — the host works a queue, you tune in and hear what's playing now, live chat runs beside it — or <span className="font-bold text-white">out on Twitch, TikTok or YouTube</span>, with the watch links on their station page. Stations live here show <span className="font-bold text-white">ACCEPTING SUBMISSIONS</span>: send a track into the live queue, and the fairness rule says the host must play it. Hosts can also take submissions while they're offline — those queue up for their next live show, and the fairness rule still applies. Just listening? Hit <span className="font-bold text-white">Request a song</span> on any live station — pick a track on the platform or name any song you want to hear, add a shoutout if you want, and it lands on the host's request board.
      </p>

      {tunedSession && (
        <LiveRoom session={tunedSession} songRequests={songRequests} tracks={tracks} listenerName={listenerName} onListenerNameChange={onListenerNameChange} onLeave={onLeave} submissionLimit={tunedStatus} />
      )}
      {tunedSessionId != null && !tunedSession && (
        <div className="mt-4 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4 text-center">
          <RadioTower size={28} className="mx-auto text-[var(--dim)]" />
          <p className="mt-2 font-semibold">That stream has ended.</p>
          <p className="mt-1 text-sm text-[var(--dim)]">The host signed off — catch the next one on the Live Now list below.</p>
          <button type="button" onClick={onLeave} className="mt-3 rounded-[var(--radius)] border border-[var(--border)] px-4 py-2 text-sm font-semibold">Back to the list</button>
        </div>
      )}

      {/* LIVE NOW list */}
      <h3 className="font-display mt-6 text-lg">LIVE NOW — WHO'S ON AIR</h3>
      {liveArtists.length === 0 && (
        <div className="mt-3 rounded-[var(--radius)] border border-dashed border-[var(--border)] px-4 py-8 text-center">
          <RadioTower size={30} className="mx-auto text-[var(--dim)]" />
          <p className="mt-2 font-semibold">Nobody's live right now.</p>
          <p className="mx-auto mt-1 max-w-sm text-sm text-[var(--dim)]">When a host goes live — here or on their stream — their station lands on this list the second they're on air.</p>
        </div>
      )}
      <ul className="mt-3 space-y-3">
        {liveArtists.map((artist) => {
          const session = sessions.find((s) => s.hostArtistId === artist.id);
          const nowPlaying = session?.queue.find((q) => q.isCurrent);
          const upNext = session?.queue.filter((q) => !q.isCurrent && !q.played).length ?? 0;
          const pendingRequests = songRequests.filter((r) => r.hostArtistId === artist.id && r.status === "pending").length;
          const status = submissionStatusFor(artist, sessions, offlineSubmissions, listenerName);
          return (
            <li key={artist.id} className="rounded-[var(--radius)] border-2 border-[#e8112d] bg-[var(--surface)] px-4 py-3">
              <div className="flex flex-wrap items-center gap-3">
                <img src={artist.avatarUrl ?? defaultAvatar} alt="" className="h-12 w-12 rounded-full object-cover" />
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 font-semibold">
                    {artist.stationName || artist.name} <LiveBadge />
                    {session && <span className="rounded-full border border-[var(--accent)] px-2 py-0.5 text-[10px] font-bold text-[var(--accent)]">ACCEPTING SUBMISSIONS</span>}
                    {session?.autoDj && <span className="inline-flex items-center gap-1 rounded-full bg-[var(--accent)] px-2 py-0.5 text-[10px] font-bold text-[var(--on-accent)]"><Bot size={10} /> AUTO DJ</span>}
                  </p>
                  <p className="truncate text-xs text-[var(--dim)]">
                    {artist.name}
                    {artist.liveTitle && <> · “{artist.liveTitle}”</>}
                    {artist.liveStartedAt && <> · on air since {new Date(artist.liveStartedAt).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}</>}
                  </p>
                  {session && (
                    <p className="mt-0.5 truncate text-xs text-[var(--dim)]">
                      {nowPlaying ? <>Now playing: <span className="font-semibold text-[var(--text)]">{nowPlaying.trackTitle ?? "a track"}</span> by {nowPlaying.trackArtistName ?? "unknown"} · </> : "Live on this platform · "}
                      {session.autoDj && <>Auto DJ is running this station · </>}
                      {upNext} track{upNext === 1 ? "" : "s"} in the queue · <span className="font-semibold text-[#ff8fa0]">{session.listeningNow} listening now</span> · {session.tunedInCount} tune-in{session.tunedInCount === 1 ? "" : "s"} total
                      {pendingRequests > 0 && <> · {pendingRequests} song request{pendingRequests === 1 ? "" : "s"} waiting</>}
                    </p>
                  )}
                  {!session && (
                    <p className="mt-0.5 text-xs text-[var(--dim)]">
                      Streaming on their own channel — watch from the links.
                      {pendingRequests > 0 && <> · {pendingRequests} song request{pendingRequests === 1 ? "" : "s"} waiting</>}
                    </p>
                  )}
                </div>
                <span className="inline-flex flex-wrap gap-1.5">
                  {session ? (
                    <>
                      <button
                        type="button"
                        onClick={() => onTuneIn(session.id)}
                        className="inline-flex items-center gap-1.5 rounded-full bg-[#e8112d] px-3.5 py-2 text-xs font-bold text-white"
                      >
                        <RadioTower size={14} /> {tunedSessionId === session.id ? "Tuned in" : "Tune in"}
                      </button>
                      {status.limitReached ? (
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] px-3.5 py-2 text-xs font-bold opacity-60">
                          <ListPlus size={14} /> Submissions full
                        </span>
                      ) : (
                        <button
                          type="button"
                          aria-expanded={submitForId === session.id}
                          onClick={() => setSubmitForId(submitForId === session.id ? null : session.id)}
                          className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] px-3.5 py-2 text-xs font-bold"
                        >
                          <ListPlus size={14} /> Submit a track
                        </button>
                      )}
                    </>
                  ) : (
                    <StreamLinkButtons artist={artist} showWatchLabel />
                  )}
                  <button
                    type="button"
                    aria-expanded={requestForId === artist.id}
                    onClick={() => setRequestForId(requestForId === artist.id ? null : artist.id)}
                    className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent)] px-3.5 py-2 text-xs font-bold text-[var(--on-accent)]"
                  >
                    <Disc3 size={14} /> Request a song{pendingRequests > 0 ? ` (${pendingRequests})` : ""}
                  </button>
                </span>
              </div>
              {status.limitReached && <p className="mt-2 text-xs text-[var(--accent)]">{status.limitReason}</p>}
              {session && submitForId === session.id && (
                <SubmitToLiveForm hostArtistId={session.hostArtistId} stationLabel={session.stationName || session.hostName} liveNow tracks={tracks} listenerName={listenerName} onListenerNameChange={onListenerNameChange} onDone={() => setSubmitForId(null)} limit={status} />
              )}
              {requestForId === artist.id && (
                <RequestSongForm hostArtistId={artist.id} stationLabel={artist.stationName || artist.name} tracks={tracks} listenerName={listenerName} onListenerNameChange={onListenerNameChange} onDone={() => setRequestForId(null)} />
              )}
            </li>
          );
        })}
      </ul>

      {/* ACCEPTING SUBMISSIONS — OFFLINE HOSTS */}
      <h3 className="font-display mt-8 text-lg">ACCEPTING SUBMISSIONS — OFFLINE HOSTS</h3>
      {offlineAcceptingHosts.length === 0 ? (
        <p className="mt-2 text-sm text-[var(--dim)]">No offline host is taking submissions right now — hosts can turn it on from their own profile, and their station lands here.</p>
      ) : (
        <ul className="mt-3 space-y-3">
          {offlineAcceptingHosts.map((artist) => {
            const status = submissionStatusFor(artist, sessions, offlineSubmissions, listenerName);
            const pendingCount = offlineSubmissions.filter((s) => s.hostArtistId === artist.id && s.status === "pending").length;
            return (
              <li key={artist.id} className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-4 py-3">
                <div className="flex flex-wrap items-center gap-3">
                  <img src={artist.avatarUrl ?? defaultAvatar} alt="" className="h-12 w-12 rounded-full object-cover" />
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-2 font-semibold">
                      {artist.stationName || artist.name}
                      <span className="rounded-full border border-[var(--accent)] px-2 py-0.5 text-[10px] font-bold text-[var(--accent)]">ACCEPTING SUBMISSIONS</span>
                      {status.limitReached && <span className="rounded-full border border-[var(--border)] px-2 py-0.5 text-[10px] font-bold text-[var(--dim)]">SUBMISSIONS FULL</span>}
                    </p>
                    <p className="truncate text-xs text-[var(--dim)]">
                      {artist.name} · offline — submissions queue up for their next live show
                      {pendingCount > 0 && <> · {pendingCount} waiting</>}
                    </p>
                  </div>
                  <span className="inline-flex flex-wrap gap-1.5">
                    {status.limitReached ? (
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] px-3.5 py-2 text-xs font-bold opacity-60">
                        <ListPlus size={14} /> Submissions full
                      </span>
                    ) : (
                      <button
                        type="button"
                        aria-expanded={submitOfflineForId === artist.id}
                        onClick={() => setSubmitOfflineForId(submitOfflineForId === artist.id ? null : artist.id)}
                        className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] px-3.5 py-2 text-xs font-bold"
                      >
                        <ListPlus size={14} /> Submit a track
                      </button>
                    )}
                  </span>
                </div>
                {status.limitReached && <p className="mt-2 text-xs text-[var(--accent)]">{status.limitReason}</p>}
                {submitOfflineForId === artist.id && (
                  <SubmitToLiveForm hostArtistId={artist.id} stationLabel={artist.stationName || artist.name} liveNow={false} tracks={tracks} listenerName={listenerName} onListenerNameChange={onListenerNameChange} onDone={() => setSubmitOfflineForId(null)} limit={status} />
                )}
              </li>
            );
          })}
        </ul>
      )}

      <GoLivePanel artists={artists} sessions={sessions} songRequests={songRequests} tracks={tracks} onBecomeHost={onBecomeHost} />

      {/* Stations & stream links */}
      <h3 className="font-display mt-8 text-lg">STATIONS &amp; STREAM LINKS</h3>
      {hosts.length === 0 && <p className="mt-2 text-sm text-[var(--dim)]">No stations yet — hosts get a station page with their stream links here.</p>}
      <ul className="mt-3 space-y-2">
        {hosts.map((a) => {
          const offlineAccepting = !a.isLive && a.acceptOfflineSubmissions;
          const pendingOffline = offlineSubmissions.filter((s) => s.hostArtistId === a.id && s.status === "pending").length;
          const status = offlineAccepting ? submissionStatusFor(a, sessions, offlineSubmissions, listenerName) : null;
          return (
            <li key={a.id} className="flex flex-wrap items-center gap-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-4 py-3">
              <img src={a.avatarUrl ?? defaultAvatar} alt="" className="h-10 w-10 rounded-full object-cover" />
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2 truncate font-semibold">
                  {a.stationName || a.name} {a.isLive && <LiveBadge />}
                  {offlineAccepting && <span className="rounded-full border border-[var(--accent)] px-2 py-0.5 text-[10px] font-bold text-[var(--accent)]">ACCEPTING SUBMISSIONS</span>}
                </p>
                <p className="truncate text-xs text-[var(--dim)]">
                  {a.name} · {a.trackCount} tracks · {a.followerCount} followers
                  {offlineAccepting && pendingOffline > 0 && <> · {pendingOffline} submission{pendingOffline === 1 ? "" : "s"} waiting</>}
                  {status?.limitReached && <> · submissions full</>}
                </p>
              </div>
              {(a.twitchUrl || a.tiktokUrl || a.youtubeUrl) ? <StreamLinkButtons artist={a} /> : <span className="text-xs text-[var(--dim)]">No stream links yet</span>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function RequestSongForm({
  hostArtistId,
  stationLabel,
  tracks,
  listenerName,
  onListenerNameChange,
  onDone,
}: {
  hostArtistId: number;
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
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const station = stationLabel;

  const requestMut = useMutation({
    mutationFn: async () =>
      api.requestSong({
        hostArtistId,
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
    onError: (e) => setError(e instanceof Error ? e.message : "That request didn't go through."),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) { setError("Put your name on the request so the host knows who asked."); return; }
    if (mode === "track" && !trackId) { setError("Pick a track, or switch to naming a song instead."); return; }
    if (mode === "named" && !songTitle.trim()) { setError("Type the song you want to hear."); return; }
    setError("");
    onListenerNameChange(name.trim());
    requestMut.mutate();
  };

  if (done) {
    return (
      <div className="mt-3 rounded-[var(--radius)] bg-[var(--bg)] p-4 text-center">
        <Check size={26} className="mx-auto text-[var(--accent)]" />
        <p className="mt-1 font-semibold">Request sent to {station}.</p>
        <p className="mx-auto mt-1 max-w-md text-sm text-[var(--dim)]">It's on the host's request board now. Stay tuned in — when the host picks it up, it plays for the whole room.</p>
        <button type="button" onClick={onDone} className="mt-3 rounded-[var(--radius)] border border-[var(--border)] px-4 py-2 text-sm font-semibold">Done</button>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="mt-3 space-y-3 rounded-[var(--radius)] bg-[var(--bg)] p-4">
      <p className="flex items-center gap-2 text-sm font-semibold"><Disc3 size={15} className="text-[var(--accent)]" /> Request a song on {station} — live now</p>
      <div className="grid gap-2 sm:grid-cols-2" role="group" aria-label="How do you want to request?">
        <button type="button" aria-pressed={mode === "track"} onClick={() => setMode("track")} className={`rounded-[var(--radius)] border-2 p-2.5 text-left text-sm ${mode === "track" ? "border-[var(--accent)] bg-[#ff5a1f14]" : "border-[var(--border)]"}`}>
          <span className="font-bold">Pick a track here</span>
          <span className="mt-0.5 block text-xs text-[var(--dim)]">A song that's already on the platform — the host can play it in the room with one tap.</span>
        </button>
        <button type="button" aria-pressed={mode === "named"} onClick={() => setMode("named")} className={`rounded-[var(--radius)] border-2 p-2.5 text-left text-sm ${mode === "named" ? "border-[var(--accent)] bg-[#ff5a1f14]" : "border-[var(--border)]"}`}>
          <span className="font-bold">Name any song</span>
          <span className="mt-0.5 block text-xs text-[var(--dim)]">Any song you want to hear — type the title and who it's by, and the host sees the ask.</span>
        </button>
      </div>
      {mode === "track" ? (
        <div>
          <label htmlFor={`request-track-${hostArtistId}`} className="text-sm font-medium">Song</label>
          <select id={`request-track-${hostArtistId}`} value={trackId} onChange={(e) => setTrackId(Number(e.target.value))} className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm outline-none focus:border-[var(--accent)]">
            {tracks.map((t) => (<option key={t.id} value={t.id}>{t.title} — {t.artistName}</option>))}
          </select>
          {tracks.length === 0 && <p className="mt-1 text-xs text-[var(--dim)]">No tracks on the platform yet — switch to naming a song instead.</p>}
        </div>
      ) : (
        <div className="grid gap-2 sm:grid-cols-2">
          <div>
            <label htmlFor={`request-title-${hostArtistId}`} className="text-sm font-medium">Song title</label>
            <input id={`request-title-${hostArtistId}`} {...FIELDS.requestSong.requestedTitle} value={songTitle} onChange={(e) => setSongTitle(e.target.value)} placeholder="The song you want to hear" className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]" />
          </div>
          <div>
            <label htmlFor={`request-artist-${hostArtistId}`} className="text-sm font-medium">By <span className="text-[var(--dim)]">(optional)</span></label>
            <input id={`request-artist-${hostArtistId}`} {...FIELDS.requestSong.requestedArtist} value={songArtist} onChange={(e) => setSongArtist(e.target.value)} placeholder="Who it's by" className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]" />
          </div>
        </div>
      )}
      <div className="grid gap-2 sm:grid-cols-2">
        <div>
          <label htmlFor={`request-name-${hostArtistId}`} className="text-sm font-medium">Your name</label>
          <input id={`request-name-${hostArtistId}`} {...FIELDS.requestSong.requesterName} value={name} onChange={(e) => setName(e.target.value)} placeholder="Who's asking" className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]" />
        </div>
        <div>
          <label htmlFor={`request-message-${hostArtistId}`} className="text-sm font-medium">Shoutout / dedication <span className="text-[var(--dim)]">(optional)</span></label>
          <input id={`request-message-${hostArtistId}`} {...FIELDS.requestSong.message} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Say who it's for" className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]" />
        </div>
      </div>
      {error && <p role="alert" className="text-sm text-[var(--accent)]">{error}</p>}
      <button type="submit" disabled={requestMut.isPending || (mode === "track" && tracks.length === 0)} className="inline-flex w-full items-center justify-center gap-2 rounded-[var(--radius)] bg-[var(--accent)] px-4 py-2.5 font-bold text-[var(--on-accent)] disabled:opacity-50">
        <Disc3 size={16} /> {requestMut.isPending ? "Sending…" : "Send the request"}
      </button>
      <p className="text-xs text-[var(--dim)]">Requests go to the host's request board — different from submitting your own track. The host works the board live; a request is an ask from a listener, not a guaranteed play.</p>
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
  const onErr = (e: unknown) => setError(e instanceof Error ? e.message : "That didn't go through — try again.");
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
    <li key={r.id} className={`flex flex-wrap items-center gap-2 rounded-[var(--radius)] px-2.5 py-2 text-sm ${r.status === "pending" ? "bg-[var(--surface)] text-[#d8d8dc]" : "bg-[var(--surface)] text-[var(--dim)] opacity-75"}`}>
      <img src={r.coverUrl ?? defaultCover} alt="" className="h-8 w-8 shrink-0 rounded object-cover" />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-semibold text-[var(--text)]">{r.trackTitle ?? r.requestedTitle}</span>
        <span className="block truncate text-xs text-[var(--dim)]">
          {(r.trackArtistName ?? r.requestedArtist) || "—"} · requested by {r.requesterName}
          {r.message && <> · “{r.message}”</>}
        </span>
      </span>
      <span className="shrink-0 rounded-full border border-[var(--accent)] px-2 py-0.5 text-[10px] font-bold text-[var(--accent)]">REQUEST</span>
      {r.status === "played" && <span className="shrink-0 rounded-full bg-[var(--accent)] px-2 py-0.5 text-[10px] font-bold text-[var(--on-accent)]">PLAYED</span>}
      {r.status === "dismissed" && <span className="shrink-0 text-[10px] font-bold uppercase tracking-wide">Passed</span>}
      {hostMode && r.status === "pending" && (
        <span className="inline-flex shrink-0 flex-wrap gap-1.5">
          <button type="button" aria-label={`Play request ${r.trackTitle ?? r.requestedTitle}`} onClick={() => { setError(""); playMut.mutate(r.id); }} disabled={playMut.isPending} className="inline-flex items-center gap-1 rounded-full bg-[var(--accent)] px-2.5 py-1.5 text-[11px] font-bold text-[var(--on-accent)] disabled:opacity-50">
            <Play size={12} /> {r.trackId != null ? "Play it now" : "Mark played"}
          </button>
          {r.trackId != null && (
            <button type="button" aria-label={`Mark request ${r.trackTitle ?? r.requestedTitle} played without starting it`} onClick={() => { setError(""); resolveMut.mutate({ id: r.id, decision: "played" }); }} className="rounded-full border border-[var(--border)] px-2.5 py-1.5 text-[11px] font-bold">
              Played already
            </button>
          )}
          <button type="button" aria-label={`Pass on request ${r.trackTitle ?? r.requestedTitle}`} onClick={() => { setError(""); resolveMut.mutate({ id: r.id, decision: "dismissed" }); }} className="rounded-full border border-[var(--border)] px-2.5 py-1.5 text-[11px] font-bold">
            Pass
          </button>
        </span>
      )}
      {hostMode && r.status !== "pending" && (
        <button type="button" aria-label={`Put request ${r.trackTitle ?? r.requestedTitle} back on the board`} onClick={() => { setError(""); resolveMut.mutate({ id: r.id, decision: "pending" }); }} className="shrink-0 rounded-full border border-[var(--border)] px-2.5 py-1.5 text-[11px] font-bold">
          Back on board
        </button>
      )}
    </li>
  );

  return (
    <div>
      {pending.length > 0 ? (
        <ul className="mt-2 space-y-1.5">{pending.map(row)}</ul>
      ) : (
        <p className="mt-2 text-sm text-[var(--dim)]">No requests waiting right now.</p>
      )}
      {settled.length > 0 && (
        <>
          <p className="mt-3 text-[11px] font-bold uppercase tracking-wide text-[var(--dim)]">Already worked</p>
          <ul className="mt-1.5 space-y-1.5">{settled.map(row)}</ul>
        </>
      )}
      {error && <p role="alert" className="mt-2 text-sm text-[var(--accent)]">{error}</p>}
    </div>
  );
}

function SubmitToLiveForm({
  hostArtistId,
  stationLabel,
  liveNow,
  tracks,
  listenerName,
  onListenerNameChange,
  onDone,
  limit,
}: {
  hostArtistId: number;
  stationLabel: string;
  liveNow: boolean;
  tracks: Track[];
  listenerName: string;
  onListenerNameChange: (n: string) => void;
  onDone: () => void;
  limit?: SubmissionStatus | null;
}) {
  const queryClient = useQueryClient();
  const [trackId, setTrackId] = useState<number>(tracks[0]?.id ?? 0);
  const [name, setName] = useState(listenerName);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);

  const submitMut = useMutation({
    mutationFn: async () => api.submitTrackToLive({ hostArtistId, trackId, submitterName: name.trim() }),
    onSuccess: () => {
      setDone(true);
      void queryClient.invalidateQueries({ queryKey: ["platform"] });
    },
    onError: (e) => setError(e instanceof Error ? e.message : "That submission didn't go through."),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!trackId) { setError("There are no tracks on the platform to submit yet."); return; }
    if (!name.trim()) { setError("Put your name on the submission so the host knows whose track it is."); return; }
    if (limit?.limitReached) { setError(limit.limitReason ?? "This station isn't taking submissions right now."); return; }
    setError("");
    onListenerNameChange(name.trim());
    submitMut.mutate();
  };

  if (done) {
    return (
      <div className="mt-3 rounded-[var(--radius)] bg-[var(--bg)] p-4 text-center">
        <Check size={26} className="mx-auto text-[var(--accent)]" />
        <p className="mt-1 font-semibold">Submitted to {stationLabel}.</p>
        <p className="mx-auto mt-1 max-w-md text-sm text-[var(--dim)]">{liveNow ? "It's in the live queue now — and the rule on this platform is the host must play submitted songs. Tune in and listen for it." : "It's queued for the host's next live show — and the rule on this platform is the host must play submitted songs. Tune in when they go live and listen for it."}</p>
        <button type="button" onClick={onDone} className="mt-3 rounded-[var(--radius)] border border-[var(--border)] px-4 py-2 text-sm font-semibold">Done</button>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="mt-3 space-y-3 rounded-[var(--radius)] bg-[var(--bg)] p-4">
      <p className="text-sm font-semibold">Submit a track to {stationLabel}{liveNow ? " — live now" : " — offline, plays when they go live"}</p>
      <div>
        <label htmlFor={`submit-track-${hostArtistId}`} className="text-sm font-medium">Track</label>
        <select id={`submit-track-${hostArtistId}`} value={trackId} onChange={(e) => setTrackId(Number(e.target.value))} className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm outline-none focus:border-[var(--accent)]">
          {tracks.map((t) => (<option key={t.id} value={t.id}>{t.title} — {t.artistName}</option>))}
        </select>
        {tracks.length === 0 && <p className="mt-1 text-xs text-[var(--dim)]">No tracks on the platform yet — upload one first, then submit it.</p>}
      </div>
      <div>
        <label htmlFor={`submit-name-${hostArtistId}`} className="text-sm font-medium">Your name</label>
        <input id={`submit-name-${hostArtistId}`} {...FIELDS.submitTrackToLive.submitterName} value={name} onChange={(e) => setName(e.target.value)} placeholder="So the host knows whose track it is" className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]" />
      </div>
      {limit?.limitReached && <p role="alert" className="text-sm text-[var(--accent)]">{limit.limitReason}</p>}
      {error && <p role="alert" className="text-sm text-[var(--accent)]">{error}</p>}
      <button type="submit" disabled={submitMut.isPending || tracks.length === 0 || !!limit?.limitReached} className="inline-flex w-full items-center justify-center gap-2 rounded-[var(--radius)] bg-[var(--accent)] px-4 py-2.5 font-bold text-[var(--on-accent)] disabled:opacity-50">
        <ListPlus size={16} /> {submitMut.isPending ? "Submitting…" : liveNow ? "Submit to the live queue" : "Submit — plays when they go live"}
      </button>
      <p className="text-xs text-[var(--dim)]">Submissions land in the host's queue in order{liveNow ? " — live now" : " — offline ones join the live queue when the host goes live"}. The fairness rule: a submitted song gets played — refusing may cost the host their station.</p>
    </form>
  );
}

function LiveChatPanel({
  session,
  listenerName,
  onListenerNameChange,
}: {
  session: LiveSession;
  listenerName: string;
  onListenerNameChange: (n: string) => void;
}) {
  const queryClient = useQueryClient();
  const [name, setName] = useState(listenerName);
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
    onError: (e) => setError(e instanceof Error ? e.message : "That message didn't post."),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) { setError("Put your name on it first — that's how the room knows you."); return; }
    if (!body.trim()) { setError("Write something first."); return; }
    setError("");
    onListenerNameChange(name.trim());
    post.mutate();
  };

  return (
    <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] p-3">
      <p className="flex items-center gap-2 text-sm font-bold"><MessageCircle size={15} className="text-[var(--accent)]" /> Live chat — {session.stationName || session.hostName}</p>
      <div ref={scrollRef} className="mt-2 max-h-64 space-y-2 overflow-y-auto pr-1" aria-live="polite" aria-label="Live chat messages">
        {session.chat.length === 0 && <p className="py-4 text-center text-sm text-[var(--dim)]">No messages yet — say the first word in the room.</p>}
        {session.chat.map((m) => (
          <p key={m.id} className="text-sm leading-snug">
            <span className="font-bold text-[var(--text)]">{m.authorName}</span>{" "}
            <span className="text-[11px] text-[var(--dim)]">{new Date(m.createdAt).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}</span>
            <br />
            <span className="text-[#d8d8dc]">{m.body}</span>
          </p>
        ))}
      </div>
      <form onSubmit={submit} className="mt-3 space-y-2">
        <input
          aria-label="Your chat name"
          {...FIELDS.postLiveChatMessage.authorName}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Your name in the room"
          className="w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]"
        />
        <div className="flex gap-2">
          <input
            aria-label="Chat message"
            {...FIELDS.postLiveChatMessage.body}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Talk to the station…"
            className="min-w-0 flex-1 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]"
          />
          <button type="submit" disabled={post.isPending} className="inline-flex shrink-0 items-center gap-1 rounded-[var(--radius)] bg-[var(--accent)] px-3 py-2 text-sm font-bold text-[var(--on-accent)] disabled:opacity-50">
            <Send size={15} /> Send
          </button>
        </div>
        {error && <p role="alert" className="text-sm text-[var(--accent)]">{error}</p>}
      </form>
    </div>
  );
}

function LiveRoom({
  session,
  songRequests,
  tracks,
  listenerName,
  onListenerNameChange,
  onLeave,
  submissionLimit,
}: {
  session: LiveSession;
  songRequests: SongRequest[];
  tracks: Track[];
  listenerName: string;
  onListenerNameChange: (n: string) => void;
  onLeave: () => void;
  submissionLimit?: SubmissionStatus | null;
}) {
  const queryClient = useQueryClient();
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const countedRef = useRef(false);
  const autoDjNudgeRef = useRef<string>("");
  const [localPlaying, setLocalPlaying] = useState(true);
  const [trackOver, setTrackOver] = useState(false);
  const [showSubmit, setShowSubmit] = useState(false);
  const [showRequest, setShowRequest] = useState(false);
  const [heartbeatedCount, setHeartbeatedCount] = useState<number | null>(null);
  const current = session.queue.find((q) => q.isCurrent) ?? null;
  const roomRequests = songRequests.filter((r) => r.hostArtistId === session.hostArtistId);
  const listeningNow = heartbeatedCount ?? session.listeningNow;

  // Count this tune-in once.
  useEffect(() => {
    if (countedRef.current) return;
    countedRef.current = true;
    void api.tuneInLive({ sessionId: session.id }).catch(() => {});
  }, [session.id]);

  // Presence: heartbeat while we're in the room so "listening now" is a real
  // count of people here at this moment — and check out when we leave.
  useEffect(() => {
    const key = getListenerKey();
    let alive = true;
    const beat = () => {
      void api.heartbeatLiveListener({ sessionId: session.id, listenerKey: key })
        .then((r) => { if (alive) setHeartbeatedCount(r.listeningNow); })
        .catch(() => {});
    };
    beat();
    const t = setInterval(beat, 20000);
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
        setTrackOver(true);
        return;
      }
      setTrackOver(false);
      if (elapsed > 0 && Math.abs(audio.currentTime - elapsed) > 2.5) audio.currentTime = elapsed;
      if (localPlaying) void audio.play().catch(() => {});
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

  // Auto DJ: when the host has it on, the room itself moves the station on.
  // When the current track ends — or the station is sitting idle — one room
  // calls the advance; the server only honors the call if that track is
  // still the one playing, so every listener calling at once still moves
  // the station exactly one track.
  useEffect(() => {
    if (!session.autoDj) return;
    if (current && !trackOver) return;
    const key = current ? `track-${current.id}` : `idle-${session.queue.length}-${session.queue.filter((q) => !q.played).length}`;
    if (autoDjNudgeRef.current === key) return;
    autoDjNudgeRef.current = key;
    void api
      .advanceAutoDj({ sessionId: session.id, fromQueueItemId: current?.id ?? null })
      .then(() => { void queryClient.invalidateQueries({ queryKey: ["platform"] }); })
      .catch(() => {});
  }, [session.autoDj, session.id, session.queue, current, trackOver, queryClient]);

  const toggleLocal = () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (localPlaying) {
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

  return (
    <div className="mt-4 rounded-[var(--radius)] border-2 border-[#e8112d] bg-[#1c0509] p-4">
      <audio ref={audioRef} preload="auto" className="hidden" />
      <div className="flex flex-wrap items-center gap-2">
        <LiveBadge />
        <h3 className="font-display text-lg text-white">{session.stationName || session.hostName}</h3>
        {session.autoDj && (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent)] px-2.5 py-0.5 text-[10px] font-bold text-[var(--on-accent)]">
            <Bot size={11} /> AUTO DJ ON — PLAYING ITSELF
          </span>
        )}
        <span className="inline-flex items-center gap-1.5 rounded-full bg-[#e8112d] px-2.5 py-0.5 text-[10px] font-bold text-white">
          <Headphones size={11} /> {listeningNow} LISTENING NOW
        </span>
        <span className="text-xs text-[#f0d4d8]">{session.tunedInCount} tune-ins total</span>
        <button type="button" onClick={onLeave} className="ml-auto rounded-full border border-[#e8112d] px-3 py-1.5 text-xs font-bold text-white">Leave</button>
      </div>
      {session.title && <p className="mt-1 text-sm font-semibold text-white">“{session.title}”</p>}

      <div className="mt-3 flex items-center gap-3 rounded-[var(--radius)] bg-[var(--surface)] p-3">
        <img src={current?.coverUrl ?? defaultCover} alt="" className="h-14 w-14 shrink-0 rounded object-cover" />
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-[#ff4d5e]">
            {current && localPlaying && (
              <span className="flex h-3 items-end gap-[2px]" aria-hidden="true">
                <span className="eq-bar w-[3px] bg-[#ff4d5e]" style={{ height: "100%" }} />
                <span className="eq-bar w-[3px] bg-[#ff4d5e]" style={{ height: "70%", animationDelay: "0.15s" }} />
                <span className="eq-bar w-[3px] bg-[#ff4d5e]" style={{ height: "85%", animationDelay: "0.3s" }} />
              </span>
            )}
            {current ? "Now playing — live" : "On air"}
          </p>
          <p className="truncate font-bold text-white">{current ? (current.trackTitle ?? "Untitled track") : "Waiting for the host to drop the first track…"}</p>
          <p className="truncate text-xs text-[var(--dim)]">
            {current
              ? <>{current.trackArtistName ?? ""}{current.isSubmission && current.submittedBy && <> · submitted by {current.submittedBy}</>}</>
              : session.autoDj
                ? trackOver
                  ? "That track finished — Auto DJ is dropping the next one now."
                  : "Auto DJ is running this station — it's lining up the next track on its own."
                : trackOver
                  ? "That track finished — the next one starts when the host hits play."
                  : "You're in the room. When the host plays a track, you hear it live, together with everybody tuned in."}
          </p>
        </div>
        {current && (
          <button
            type="button"
            aria-label={localPlaying ? "Mute the live station" : "Listen to the live station"}
            onClick={toggleLocal}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#e8112d] text-white"
          >
            {localPlaying ? <Pause size={18} /> : <Play size={18} className="ml-0.5" />}
          </button>
        )}
      </div>

      <div className="mt-3 grid gap-3 lg:grid-cols-2">
        <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] p-3">
          <p className="flex items-center gap-2 text-sm font-bold"><ListMusic size={15} className="text-[var(--accent)]" /> The live queue</p>
          {session.autoDj && <p className="mt-1 text-xs text-[var(--dim)]">Auto DJ is running this queue: <span className="font-semibold text-[#d8d8dc]">boosted tracks play first</span> — guaranteed play — then submissions, then the rest in order. When the queue runs out it pulls in more music and starts over, so the station never goes quiet.</p>}
          {session.queue.length === 0 && <p className="mt-2 text-sm text-[var(--dim)]">Nothing queued yet — submit a track and get it in line.</p>}
          <ul className="mt-2 space-y-1.5">
            {session.queue.map((q) => (
              <li key={q.id} className={`flex items-center gap-2 rounded px-2 py-1.5 text-sm ${q.isCurrent ? "bg-[#e8112d26] font-bold text-white" : q.played ? "text-[var(--dim)]" : "text-[#d8d8dc]"}`}>
                <img src={q.coverUrl ?? defaultCover} alt="" className="h-8 w-8 shrink-0 rounded object-cover" />
                <span className="min-w-0 flex-1 truncate">{q.trackTitle ?? "Untitled track"} <span className="text-xs font-normal text-[var(--dim)]">· {q.trackArtistName ?? ""}</span></span>
                {q.isCurrent && <span className="shrink-0 rounded-full bg-[#e8112d] px-2 py-0.5 text-[10px] font-bold text-white">PLAYING NOW</span>}
                {!q.isCurrent && q.played && <span className="shrink-0 text-[10px] font-bold uppercase tracking-wide">Played</span>}
                {q.boostTotalCents > 0 && <span className="shrink-0 rounded-full bg-[var(--accent)] px-2 py-0.5 text-[10px] font-bold text-[var(--on-accent)]">BOOSTED {money(q.boostTotalCents)}</span>}
                {q.isSubmission && <span className="shrink-0 rounded-full border border-[var(--accent)] px-2 py-0.5 text-[10px] font-bold text-[var(--accent)]">SUBMISSION{q.submittedBy ? ` · ${q.submittedBy}` : ""}</span>}
              </li>
            ))}
          </ul>
          {submissionLimit?.limitReached ? (
            <p className="mt-3 text-sm text-[var(--accent)]">{submissionLimit.limitReason}</p>
          ) : (
            <button
              type="button"
              aria-expanded={showSubmit}
              onClick={() => setShowSubmit((v) => !v)}
              className="mt-3 inline-flex items-center gap-1.5 rounded-[var(--radius)] bg-[var(--accent)] px-3 py-2 text-sm font-bold text-[var(--on-accent)]"
            >
              <ListPlus size={15} /> Submit a track to this station
            </button>
          )}
          {showSubmit && !submissionLimit?.limitReached && <SubmitToLiveForm hostArtistId={session.hostArtistId} stationLabel={session.stationName || session.hostName} liveNow tracks={tracks} listenerName={listenerName} onListenerNameChange={onListenerNameChange} onDone={() => setShowSubmit(false)} limit={submissionLimit} />}
          <button
            type="button"
            aria-expanded={showRequest}
            onClick={() => setShowRequest((v) => !v)}
            className="mt-2 ml-2 inline-flex items-center gap-1.5 rounded-[var(--radius)] border border-[var(--accent)] px-3 py-2 text-sm font-bold text-[var(--accent)]"
          >
            <Disc3 size={15} /> Request a song
          </button>
          {showRequest && <RequestSongForm hostArtistId={session.hostArtistId} stationLabel={session.stationName || session.hostName} tracks={tracks} listenerName={listenerName} onListenerNameChange={onListenerNameChange} onDone={() => setShowRequest(false)} />}
          <div className="mt-4 border-t border-[var(--border)] pt-3">
            <p className="flex items-center gap-2 text-sm font-bold"><Disc3 size={15} className="text-[var(--accent)]" /> Song requests for this station</p>
            <SongRequestBoard requests={roomRequests} emptyText="No requests yet — be the first to ask the host for a song." />
          </div>
        </div>
        <LiveChatPanel session={session} listenerName={listenerName} onListenerNameChange={onListenerNameChange} />
      </div>
    </div>
  );
}

function GoLivePanel({
  artists,
  sessions,
  songRequests,
  tracks,
  onBecomeHost,
}: {
  artists: Artist[];
  sessions: LiveSession[];
  songRequests: SongRequest[];
  tracks: Track[];
  onBecomeHost: () => void;
}) {
  const queryClient = useQueryClient();
  const hosts = artists.filter((a) => a.isHost);
  const [hostId, setHostId] = useState<number>(hosts[0]?.id ?? 0);
  const host = hosts.find((h) => h.id === hostId) ?? hosts[0];
  const [mode, setMode] = useState<"onsite" | "external">("onsite");
  const [title, setTitle] = useState("");
  const [twitch, setTwitch] = useState("");
  const [tiktok, setTiktok] = useState("");
  const [youtube, setYoutube] = useState("");
  const [linksSaved, setLinksSaved] = useState(false);
  const [error, setError] = useState("");
  const [queueTrackId, setQueueTrackId] = useState<number>(tracks[0]?.id ?? 0);

  const session = host ? sessions.find((s) => s.hostArtistId === host.id) ?? null : null;
  const nowPlaying = session?.queue.find((q) => q.isCurrent) ?? null;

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
  const onErr = (e: unknown) => setError(e instanceof Error ? e.message : "Something didn't go through — try again.");

  const saveLinks = useMutation({
    mutationFn: async () => api.setStreamLinks({ artistId: host?.id ?? 0, twitchUrl: twitch, tiktokUrl: tiktok, youtubeUrl: youtube }),
    onSuccess: () => { setLinksSaved(true); invalidate(); },
    onError: onErr,
  });
  const goLiveMut = useMutation({
    mutationFn: async () => api.goLive({ artistId: host?.id ?? 0, title: title.trim(), mode }),
    onSuccess: () => { setError(""); invalidate(); },
    onError: onErr,
  });
  const endLiveMut = useMutation({
    mutationFn: async () => api.endLive({ artistId: host?.id ?? 0 }),
    onSuccess: () => { setError(""); invalidate(); },
    onError: onErr,
  });
  const addQueueMut = useMutation({
    mutationFn: async () => api.addToLiveQueue({ hostArtistId: host?.id ?? 0, trackId: queueTrackId }),
    onSuccess: () => { setError(""); invalidate(); },
    onError: onErr,
  });
  const removeQueueMut = useMutation({
    mutationFn: async (id: number) => api.removeLiveQueueItem({ id }),
    onSuccess: () => { setError(""); invalidate(); },
    onError: onErr,
  });
  const playItemMut = useMutation({
    mutationFn: async (queueItemId: number) => api.playLiveQueueItem({ hostArtistId: host?.id ?? 0, queueItemId }),
    onSuccess: () => { setError(""); invalidate(); },
    onError: onErr,
  });
  const advanceMut = useMutation({
    mutationFn: async () => api.advanceLiveQueue({ hostArtistId: host?.id ?? 0 }),
    onSuccess: () => { setError(""); invalidate(); },
    onError: onErr,
  });
  const autoDjMut = useMutation({
    mutationFn: async (enabled: boolean) => api.setAutoDj({ hostArtistId: host?.id ?? 0, enabled }),
    onSuccess: () => { setError(""); invalidate(); },
    onError: onErr,
  });

  return (
    <div className="mt-8 rounded-[var(--radius)] border-2 border-[#e8112d] bg-[var(--surface)] p-4">
      <div className="flex flex-wrap items-center gap-2">
        <RadioTower size={20} className="text-[#ff4d5e]" />
        <h3 className="font-display text-lg">GO LIVE — HOST CONSOLE</h3>
        {host?.isLive && <LiveBadge />}
      </div>
      <p className="mt-2 max-w-2xl text-sm text-[#cfcfd4]">
        Your station, your room. Go live <span className="font-bold text-white">right here</span> and work the queue while listeners tune in and talk in the live chat — or go live out on your stream and send listeners there from your station page. Either way, your station hits the LIVE NOW list the second you're on air.
      </p>

      {hosts.length === 0 ? (
        <div className="mt-4 rounded-[var(--radius)] bg-[var(--bg)] p-4 text-center">
          <p className="font-semibold">Going live is a host move.</p>
          <p className="mx-auto mt-1 max-w-md text-sm text-[var(--dim)]">Become a host first — $2.99/month, cancel anytime — and your station can go live here and on your streams.</p>
          <button type="button" onClick={onBecomeHost} className="mt-3 inline-flex items-center gap-2 rounded-[var(--radius)] bg-[var(--accent)] px-4 py-2 font-bold text-[var(--on-accent)]">
            <Radio size={16} /> Become a Host — $2.99/mo
          </button>
        </div>
      ) : (
        <div className="mt-4 space-y-4">
          <div>
            <label htmlFor="golive-host" className="text-sm font-medium">Your station</label>
            <select id="golive-host" value={host?.id ?? 0} onChange={(e) => setHostId(Number(e.target.value))} className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none focus:border-[var(--accent)]">
              {hosts.map((h) => (<option key={h.id} value={h.id}>{h.stationName || h.name} — {h.name}{h.isLive ? " (LIVE)" : ""}</option>))}
            </select>
          </div>

          {/* Stream links */}
          <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] p-3">
            <p className="text-sm font-bold">Your stream links — shown on your station page</p>
            <div className="mt-2 space-y-2">
              <div>
                <label htmlFor="golive-twitch" className="text-xs font-semibold text-[var(--dim)]">Twitch</label>
                <input id="golive-twitch" {...FIELDS.setStreamLinks.twitchUrl} value={twitch} onChange={(e) => { setTwitch(e.target.value); setLinksSaved(false); }} placeholder="twitch.tv/yourchannel" className="mt-0.5 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]" />
              </div>
              <div>
                <label htmlFor="golive-tiktok" className="text-xs font-semibold text-[var(--dim)]">TikTok</label>
                <input id="golive-tiktok" {...FIELDS.setStreamLinks.tiktokUrl} value={tiktok} onChange={(e) => { setTiktok(e.target.value); setLinksSaved(false); }} placeholder="tiktok.com/@yourhandle" className="mt-0.5 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]" />
              </div>
              <div>
                <label htmlFor="golive-youtube" className="text-xs font-semibold text-[var(--dim)]">YouTube</label>
                <input id="golive-youtube" {...FIELDS.setStreamLinks.youtubeUrl} value={youtube} onChange={(e) => { setYoutube(e.target.value); setLinksSaved(false); }} placeholder="youtube.com/@yourchannel" className="mt-0.5 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]" />
              </div>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button type="button" onClick={() => { setError(""); saveLinks.mutate(); }} disabled={saveLinks.isPending} className="rounded-[var(--radius)] border border-[var(--border)] px-3 py-2 text-sm font-semibold disabled:opacity-50">
                {saveLinks.isPending ? "Saving…" : "Save stream links"}
              </button>
              {linksSaved && <span className="inline-flex items-center gap-1 text-sm font-semibold text-[var(--accent)]"><Check size={15} /> Links saved to your station page</span>}
            </div>
          </div>

          {!host?.isLive && (
            <>
              <div>
                <span className="text-sm font-medium" id="golive-mode-label">Where are you going live?</span>
                <div className="mt-1 grid gap-2 sm:grid-cols-2" role="group" aria-labelledby="golive-mode-label">
                  <button type="button" aria-pressed={mode === "onsite"} onClick={() => setMode("onsite")} className={`rounded-[var(--radius)] border-2 p-3 text-left ${mode === "onsite" ? "border-[#e8112d] bg-[#e8112d14]" : "border-[var(--border)] bg-[var(--bg)]"}`}>
                    <span className="flex items-center gap-2 font-bold"><RadioTower size={16} className="text-[#ff4d5e]" /> Right here on the platform</span>
                    <span className="mt-1 block text-xs text-[var(--dim)]">You run a live queue of platform tracks. Listeners tune in here, hear what's playing now, and talk in the live chat. Submissions land in your queue.</span>
                  </button>
                  <button type="button" aria-pressed={mode === "external"} onClick={() => setMode("external")} className={`rounded-[var(--radius)] border-2 p-3 text-left ${mode === "external" ? "border-[#e8112d] bg-[#e8112d14]" : "border-[var(--border)] bg-[var(--bg)]"}`}>
                    <span className="flex items-center gap-2 font-bold"><Video size={16} className="text-[#ff4d5e]" /> On Twitch / TikTok / YouTube</span>
                    <span className="mt-1 block text-xs text-[var(--dim)]">You stream on your own channel. Your station shows LIVE NOW here and sends listeners to your stream links.</span>
                  </button>
                </div>
              </div>
              <div>
                <label htmlFor="golive-title" className="text-sm font-medium">Stream title <span className="text-[var(--dim)]">(optional)</span></label>
                <input id="golive-title" {...FIELDS.goLive.title} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Friday night requests — Majik Made Live" className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]" />
              </div>
              {error && <p role="alert" className="text-sm text-[var(--accent)]">{error}</p>}
              <button type="button" onClick={() => { setError(""); goLiveMut.mutate(); }} disabled={goLiveMut.isPending} className="inline-flex w-full items-center justify-center gap-2 rounded-[var(--radius)] bg-[#e8112d] px-4 py-3 font-display text-base text-white disabled:opacity-50">
                <RadioTower size={18} /> {goLiveMut.isPending ? "Going live…" : "GO LIVE"}
              </button>
            </>
          )}

          {host?.isLive && !session && (
            <div className="rounded-[var(--radius)] border border-[#e8112d] bg-[#1c0509] p-4">
              <p className="flex flex-wrap items-center gap-2 font-bold text-white">You're live on your stream <LiveBadge /></p>
              <p className="mt-1 text-sm text-[#f0d4d8]">Your station is on the LIVE NOW list, sending listeners to your channels:</p>
              <p className="mt-2">{host && <StreamLinkButtons artist={host} showWatchLabel />}</p>
              {error && <p role="alert" className="mt-2 text-sm text-[var(--accent)]">{error}</p>}
              <button type="button" onClick={() => { setError(""); endLiveMut.mutate(); }} disabled={endLiveMut.isPending} className="mt-3 inline-flex items-center gap-2 rounded-[var(--radius)] bg-[#e8112d] px-4 py-2 text-sm font-bold text-white disabled:opacity-50">
                <Square size={15} /> {endLiveMut.isPending ? "Ending…" : "End stream"}
              </button>
            </div>
          )}

          {host?.isLive && session && (
            <div className="rounded-[var(--radius)] border border-[#e8112d] bg-[#1c0509] p-4">
              <p className="flex flex-wrap items-center gap-2 font-bold text-white">You're live right here <LiveBadge /></p>
              <p className="mt-1 text-sm text-[#f0d4d8]">
                {nowPlaying ? <>Now playing for the room: <span className="font-bold text-white">{nowPlaying.trackTitle ?? "a track"}</span> — listeners tuned in hear it with you.</> : "Nothing's playing yet — start a track from your queue and the whole room hears it."}
                {" "}{session.tunedInCount} tune-in{session.tunedInCount === 1 ? "" : "s"} so far · {session.chat.length} chat message{session.chat.length === 1 ? "" : "s"}.
              </p>

              {/* Auto DJ */}
              <div className={`mt-3 rounded-[var(--radius)] border-2 p-3 ${session.autoDj ? "border-[var(--accent)] bg-[#1a0f08]" : "border-[var(--border)] bg-[var(--surface)]"}`}>
                <p className="flex flex-wrap items-center gap-2 font-bold text-white">
                  <Bot size={17} className="text-[var(--accent)]" /> AUTO DJ
                  {session.autoDj && <span className="rounded-full bg-[var(--accent)] px-2 py-0.5 text-[10px] font-bold text-[var(--on-accent)]">ON — STATION PLAYS ITSELF</span>}
                </p>
                {session.autoDj ? (
                  <>
                    <p className="mt-1 text-sm text-[#e8d9cf]">
                      Auto DJ has the controls. It works through your queue on its own — <span className="font-bold text-white">boosted tracks first</span> (they paid for guaranteed play), then submissions, then the rest in order — and when the queue runs out it pulls in more music and starts over, so your station never goes quiet while you're away. Listeners can still tune in, chat and request songs the whole time.
                    </p>
                    {(() => {
                      const upNext = session.queue
                        .filter((q) => !q.isCurrent && !q.played)
                        .sort((a, b) => b.boostTotalCents - a.boostTotalCents || (b.isSubmission ? 1 : 0) - (a.isSubmission ? 1 : 0))[0];
                      return upNext ? (
                        <p className="mt-1 text-sm text-[#e8d9cf]">Up next when this track ends: <span className="font-bold text-white">{upNext.trackTitle ?? "a track"}</span>{upNext.boostTotalCents > 0 ? <> — boosted {money(upNext.boostTotalCents)}, plays first</> : upNext.isSubmission ? <> — a submission, must play</> : ""}.</p>
                      ) : (
                        <p className="mt-1 text-sm text-[#e8d9cf]">Queue's worked through — when this track ends, Auto DJ pulls in more music and keeps going.</p>
                      );
                    })()}
                    <button type="button" onClick={() => { setError(""); autoDjMut.mutate(false); }} disabled={autoDjMut.isPending} className="mt-3 inline-flex items-center gap-1.5 rounded-[var(--radius)] bg-[var(--accent)] px-4 py-2 text-sm font-bold text-[var(--on-accent)] disabled:opacity-50">
                      <Bot size={15} /> {autoDjMut.isPending ? "Handing back…" : "Turn Auto DJ off — I'm back"}
                    </button>
                    <p className="mt-2 text-xs text-[#e8d9cf]">Turning it off hands the queue straight back to you — the station stays live.</p>
                  </>
                ) : (
                  <>
                    <p className="mt-1 text-sm text-[#cfcfd4]">
                      Stepping away? Turn Auto DJ on and your station keeps playing on its own — boosted tracks first since those are guaranteed play, then submissions, then your queue — while listeners tune in, chat and request. Turn it off any time to take over live.
                    </p>
                    <button type="button" onClick={() => { setError(""); autoDjMut.mutate(true); }} disabled={autoDjMut.isPending} className="mt-3 inline-flex items-center gap-1.5 rounded-[var(--radius)] bg-[var(--accent)] px-4 py-2 text-sm font-bold text-[var(--on-accent)] disabled:opacity-50">
                      <Bot size={15} /> {autoDjMut.isPending ? "Turning on…" : "Turn on Auto DJ"}
                    </button>
                  </>
                )}
              </div>

              <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                <label className="sr-only" htmlFor="golive-queue-track">Track to add to the live queue</label>
                <select id="golive-queue-track" value={queueTrackId} onChange={(e) => setQueueTrackId(Number(e.target.value))} className="min-w-0 flex-1 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm outline-none focus:border-[var(--accent)]">
                  {tracks.map((t) => (<option key={t.id} value={t.id}>{t.title} — {t.artistName}</option>))}
                </select>
                <button type="button" onClick={() => { setError(""); addQueueMut.mutate(); }} disabled={addQueueMut.isPending || tracks.length === 0} className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-[var(--radius)] bg-[var(--accent)] px-3 py-2 text-sm font-bold text-[var(--on-accent)] disabled:opacity-50">
                  <ListPlus size={15} /> Add to queue
                </button>
              </div>
              {tracks.length === 0 && <p className="mt-1 text-xs text-[#f0d4d8]">No tracks on the platform yet — upload tracks first, then queue them live.</p>}

              {session.queue.length > 0 ? (
                <ul className="mt-3 space-y-1.5">
                  {session.queue.map((q) => (
                    <li key={q.id} className={`flex flex-wrap items-center gap-2 rounded-[var(--radius)] px-2.5 py-2 text-sm ${q.isCurrent ? "bg-[#e8112d26] font-bold text-white" : "bg-[var(--surface)] text-[#d8d8dc]"}`}>
                      <img src={q.coverUrl ?? defaultCover} alt="" className="h-8 w-8 shrink-0 rounded object-cover" />
                      <span className="min-w-0 flex-1 truncate">{q.trackTitle ?? "Untitled track"} <span className="text-xs font-normal text-[var(--dim)]">· {q.trackArtistName ?? ""}</span></span>
                      {q.isSubmission && <span className="shrink-0 rounded-full border border-[var(--accent)] px-2 py-0.5 text-[10px] font-bold text-[var(--accent)]">SUBMISSION{q.submittedBy ? ` · ${q.submittedBy}` : ""} — MUST PLAY</span>}
                      {q.boostTotalCents > 0 && <span className="shrink-0 rounded-full bg-[var(--accent)] px-2 py-0.5 text-[10px] font-bold text-[var(--on-accent)]">BOOSTED {money(q.boostTotalCents)}</span>}
                      {q.isCurrent && <span className="shrink-0 rounded-full bg-[#e8112d] px-2 py-0.5 text-[10px] font-bold text-white">PLAYING NOW</span>}
                      {!q.isCurrent && q.played && <span className="shrink-0 text-[10px] font-bold uppercase tracking-wide text-[var(--dim)]">Played</span>}
                      {!q.isCurrent && (
                        <button type="button" aria-label={`Play ${q.trackTitle ?? "track"} now`} onClick={() => { setError(""); playItemMut.mutate(q.id); }} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] text-[var(--on-accent)]">
                          <Play size={14} className="ml-0.5" />
                        </button>
                      )}
                      <button type="button" aria-label={`Remove ${q.trackTitle ?? "track"} from the live queue`} onClick={() => { setError(""); removeQueueMut.mutate(q.id); }} className="shrink-0 p-1.5 text-[var(--dim)]">
                        <Trash2 size={15} />
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-3 text-sm text-[#f0d4d8]">Your queue is empty — add tracks above, or wait for listeners to submit theirs.</p>
              )}

              {error && <p role="alert" className="mt-2 text-sm text-[var(--accent)]">{error}</p>}
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" onClick={() => { setError(""); advanceMut.mutate(); }} disabled={advanceMut.isPending} className="inline-flex items-center gap-1.5 rounded-[var(--radius)] bg-[var(--accent)] px-4 py-2 text-sm font-bold text-[var(--on-accent)] disabled:opacity-50">
                  <SkipForward size={15} /> {nowPlaying ? "Next track" : "Start the queue"}
                </button>
                <button type="button" onClick={() => { setError(""); endLiveMut.mutate(); }} disabled={endLiveMut.isPending} className="inline-flex items-center gap-1.5 rounded-[var(--radius)] bg-[#e8112d] px-4 py-2 text-sm font-bold text-white disabled:opacity-50">
                  <Square size={14} /> {endLiveMut.isPending ? "Ending…" : "End stream"}
                </button>
              </div>
              <p className="mt-2 text-xs text-[#f0d4d8]">Fairness rule runs live too: a track marked SUBMISSION was sent in by a listener — it gets played, same as any submission to your station.{session.autoDj ? " With Auto DJ on, the Next button still works — it just hands the controls back to Auto DJ when the track you picked ends." : ""}</p>
            </div>
          )}

          {/* Song requests board for the selected station */}
          <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] p-3">
            <p className="flex flex-wrap items-center gap-2 text-sm font-bold">
              <Disc3 size={15} className="text-[var(--accent)]" /> Song requests — {host ? (host.stationName || host.name) : "your station"}
              {host && songRequests.filter((r) => r.hostArtistId === host.id && r.status === "pending").length > 0 && (
                <span className="rounded-full bg-[var(--accent)] px-2 py-0.5 text-[10px] font-bold text-[var(--on-accent)]">
                  {songRequests.filter((r) => r.hostArtistId === host.id && r.status === "pending").length} WAITING
                </span>
              )}
            </p>
            <p className="mt-1 text-xs text-[var(--dim)]">Listeners asking to hear a song — different from submissions of their own tracks. Play a platform track right into the room, mark one played, or pass. Requests are asks, not must-plays — but working the board keeps your listeners in the room.</p>
            {host && (
              <SongRequestBoard
                requests={songRequests.filter((r) => r.hostArtistId === host.id)}
                hostMode
                emptyText="No song requests yet. When listeners request songs on your live station, they land here."
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function ShopProductCard({ product, onBuy, onPlayTrack, showManage, onToggleActive, onDelete, confirmDelete, onAskDelete, onCancelDelete, busy }: {
  product: ShopProduct;
  onBuy: () => void;
  onPlayTrack: (trackId: number) => void;
  showManage?: boolean;
  onToggleActive?: () => void;
  onDelete?: () => void;
  confirmDelete?: boolean;
  onAskDelete?: () => void;
  onCancelDelete?: () => void;
  busy?: boolean;
}) {
  const img = product.imageUrl ?? product.coverUrl ?? (product.kind === "track" ? defaultCover : null);
  const artistKeeps = product.priceCents - Math.round(product.priceCents * 0.1);
  return (
    <li className="flex flex-col overflow-hidden rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)]">
      {img ? <img src={img} alt="" className="aspect-[4/3] w-full object-cover" /> : (
        <span className="flex aspect-[4/3] w-full items-center justify-center bg-[var(--surface2)] text-[var(--dim)]"><Package size={36} /></span>
      )}
      <div className="flex flex-1 flex-col p-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {product.kind === "track" ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-[var(--accent)] px-2 py-0.5 text-[10px] font-bold text-[var(--on-accent)]"><Download size={11} /> MUSIC DOWNLOAD</span>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-full bg-[var(--accent)] px-2 py-0.5 text-[10px] font-bold text-[var(--on-accent)]"><Package size={11} /> MERCH</span>
          )}
          {!product.active && <span className="rounded-full border border-[var(--border)] px-2 py-0.5 text-[10px] font-bold text-[var(--dim)]">PAUSED</span>}
          {product.salesCount > 0 && <span className="rounded-full border border-[var(--border)] px-2 py-0.5 text-[10px] font-bold text-[var(--dim)]">{product.salesCount} SOLD</span>}
        </div>
        <p className="mt-2 font-semibold leading-tight">{product.title}</p>
        <p className="text-xs text-[var(--dim)]">by {product.artistName}{product.kind === "track" && product.trackTitle && product.trackTitle !== product.title ? ` · track: ${product.trackTitle}` : ""}</p>
        {product.description && <p className="mt-1 line-clamp-3 text-sm text-[#cfcfd4]">{product.description}</p>}
        <div className="mt-auto pt-3">
          <p className="flex items-baseline justify-between"><span className="font-display text-2xl text-white">{money(product.priceCents)}</span><span className="text-[11px] text-[var(--dim)]">artist's own price</span></p>
          <p className="mt-0.5 text-[11px] text-[var(--dim)]">Artist keeps {money(artistKeeps)} · Platform {money(product.priceCents - artistKeeps)} (10%)</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {product.active ? (
              <button type="button" aria-label={`Buy ${product.title}`} onClick={onBuy} className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-[var(--radius)] bg-[var(--accent)] px-3 py-2 text-sm font-bold text-[var(--on-accent)]"><ShoppingBag size={15} /> Buy — {money(product.priceCents)}</button>
            ) : (
              <button type="button" disabled className="flex-1 rounded-[var(--radius)] border border-[var(--border)] px-3 py-2 text-sm font-semibold text-[var(--dim)]">Paused</button>
            )}
            {product.kind === "track" && product.trackId != null && (
              <button type="button" aria-label={`Play ${product.trackTitle ?? product.title}`} onClick={() => onPlayTrack(product.trackId!)} className="flex h-10 w-10 items-center justify-center rounded-[var(--radius)] border border-[var(--border)]"><Play size={16} className="ml-0.5" /></button>
            )}
          </div>
          {showManage && (
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" disabled={busy} onClick={onToggleActive} className="rounded-[var(--radius)] border border-[var(--border)] px-2.5 py-1.5 text-xs font-semibold disabled:opacity-50">{product.active ? "Pause listing" : "Relist"}</button>
            {confirmDelete ? (
              <span className="inline-flex gap-1">
                <button type="button" disabled={busy} onClick={onDelete} className="rounded bg-[var(--accent)] px-2.5 py-1.5 text-xs font-bold text-[var(--on-accent)] disabled:opacity-50">Remove?</button>
                <button type="button" onClick={onCancelDelete} className="rounded-[var(--radius)] border border-[var(--border)] px-2.5 py-1.5 text-xs font-semibold">Keep</button>
              </span>
            ) : (
              <button type="button" aria-label={`Remove ${product.title} from the shop`} onClick={onAskDelete} className="inline-flex items-center gap-1 rounded-[var(--radius)] border border-[var(--border)] px-2.5 py-1.5 text-xs font-semibold text-[var(--dim)]"><Trash2 size={13} /> Remove</button>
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
  const [kind, setKind] = useState<"track" | "merch">("track");
  const [trackId, setTrackId] = useState<number>(0);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [priceDollars, setPriceDollars] = useState("1.99");
  const [imageFile, setImageFile] = useState<File | null>(null);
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
      return api.createShopProduct({
        artistId,
        trackId: kind === "track" ? trackId : null,
        kind,
        title: title.trim(),
        description: description.trim(),
        priceCents,
        image,
      });
    },
    onSuccess: () => { void queryClient.invalidateQueries({ queryKey: ["platform"] }); onDone(); },
    onError: (e) => setError(e instanceof Error ? e.message : "That listing didn't go through."),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!artistId) { setError("Add an artist profile first, then you can sell."); return; }
    if (!title.trim()) { setError("Give the item a name — that's what buyers see."); return; }
    if (kind === "track" && !trackId) { setError("Upload a track first — a music download has to point at one of your tracks."); return; }
    if (!priceValid) { setError("Set your price between $0.50 and $500 — that's your price, you pick it per item."); return; }
    setError("");
    create.mutate();
  };

  const inputCls = "mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]";
  return (
    <form onSubmit={submit} className="mt-4 rounded-[var(--radius)] border-2 border-[var(--accent)] bg-[var(--surface)] p-4">
      <h3 className="font-display text-base">SELL IN THE SHOP — SET YOUR OWN PRICE</h3>
      <p className="mt-1 text-sm text-[var(--dim)]">You price every item yourself — <span className="font-semibold text-[var(--text)]">each track and each merch item carries its own price that you set</span>. Want a track at $0.99 and a hoodie at $35? That's your call, item by item. When it sells you keep {artistPercent}%, platform takes {platformPercent}%.</p>
      <div className="mt-3 space-y-3">
        <div>
          <label htmlFor="shop-sell-artist" className="text-sm font-medium">Selling as</label>
          <select id="shop-sell-artist" value={artistId} onChange={(e) => { setArtistId(Number(e.target.value)); setTrackId(0); }} className={inputCls}>
            {artists.map((a) => (<option key={a.id} value={a.id}>{a.name}</option>))}
          </select>
          {artists.length === 0 && <p className="mt-1 text-xs text-[var(--dim)]">No artist profiles yet — add one in Artists first.</p>}
        </div>
        <div>
          <p className="text-sm font-medium" id="shop-kind-label">What are you selling?</p>
          <div className="mt-1 grid grid-cols-2 gap-2" role="group" aria-labelledby="shop-kind-label">
            <button type="button" aria-pressed={kind === "track"} onClick={() => setKind("track")} className={`rounded-[var(--radius)] border px-3 py-2.5 text-left ${kind === "track" ? "border-[var(--accent)] bg-[var(--bg)]" : "border-[var(--border)]"}`}><span className="flex items-center gap-1.5 text-sm font-bold"><Download size={15} className="text-[var(--accent)]" /> Music download</span><span className="mt-0.5 block text-xs text-[var(--dim)]">Sell one of your tracks — buyer gets the download</span></button>
            <button type="button" aria-pressed={kind === "merch"} onClick={() => setKind("merch")} className={`rounded-[var(--radius)] border px-3 py-2.5 text-left ${kind === "merch" ? "border-[var(--accent)] bg-[var(--bg)]" : "border-[var(--border)]"}`}><span className="flex items-center gap-1.5 text-sm font-bold"><Package size={15} className="text-[var(--accent)]" /> Merch</span><span className="mt-0.5 block text-xs text-[var(--dim)]">Tees, hoodies, CDs — your item, your photo</span></button>
          </div>
        </div>
        {kind === "track" && (
          <div>
            <label htmlFor="shop-sell-track" className="text-sm font-medium">Your track</label>
            <select id="shop-sell-track" value={trackId} onChange={(e) => { const id = Number(e.target.value); setTrackId(id); const t = ownTracks.find((x) => x.id === id); if (t) setTitle(t.title); }} className={inputCls}>
              {ownTracks.length === 0 && <option value={0}>No tracks for this artist yet</option>}
              {ownTracks.map((t) => (<option key={t.id} value={t.id}>{t.title}</option>))}
            </select>
            <p className="mt-1 text-xs text-[var(--dim)]">Only your own tracks can be sold — and only music you own or have the rights to.</p>
          </div>
        )}
        <div>
          <label htmlFor="shop-sell-title" className="text-sm font-medium">{kind === "track" ? "Listing title" : "Merch name"}</label>
          <input id="shop-sell-title" {...FIELDS.createShopProduct.title} value={title} onChange={(e) => setTitle(e.target.value)} placeholder={kind === "track" ? "e.g. Im The Man — Download" : "e.g. Majik Made Hoodie"} className={inputCls} />
        </div>
        <div>
          <label htmlFor="shop-sell-desc" className="text-sm font-medium">Description (optional)</label>
          <textarea id="shop-sell-desc" {...FIELDS.createShopProduct.description} value={description} onChange={(e) => setDescription(e.target.value)} rows={2} placeholder={kind === "track" ? "Full track download, yours to keep." : "Sizes, colors, what it is…"} className={inputCls} />
        </div>
        <div>
          <label htmlFor="shop-sell-price" className="text-sm font-medium">Your price for this item ($)</label>
          <input id="shop-sell-price" type="number" min={0.5} max={500} step={0.01} value={priceDollars} onChange={(e) => setPriceDollars(e.target.value)} className={inputCls} />
          <p className="mt-1 text-xs text-[var(--dim)]">This price is only for this item — set a different price on your next track or merch piece. $0.50 to $500.</p>
          {priceValid && (
            <div aria-label="Your price split" className="mt-2 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2.5 text-sm">
              <p className="flex justify-between"><span className="text-[var(--dim)]">You keep ({artistPercent}%)</span><span className="font-bold">{money(keeps)}</span></p>
              <p className="mt-1 flex justify-between"><span className="text-[var(--dim)]">Platform takes ({platformPercent}%)</span><span className="font-bold">{money(fee)}</span></p>
              <p className="mt-1 flex justify-between border-t border-[var(--border)] pt-1.5"><span>Buyer pays</span><span className="font-bold">{money(priceCents)}</span></p>
            </div>
          )}
          {!priceValid && priceDollars.trim() !== "" && <p className="mt-1 text-xs text-[var(--accent)]">Price must be between $0.50 and $500.</p>}
        </div>
        <ImagePicker id="shop-sell-image" label={kind === "track" ? "Listing picture (optional — track cover is used if you skip this)" : "Merch picture (optional)"} file={imageFile} onPick={setImageFile} />
      </div>
      {error && <p role="alert" className="mt-3 text-sm text-[var(--accent)]">{error}</p>}
      <div className="mt-4 flex gap-2">
        <button type="submit" disabled={create.isPending || artists.length === 0} className="flex-1 rounded-[var(--radius)] bg-[var(--accent)] px-4 py-2.5 font-bold text-[var(--on-accent)] disabled:opacity-50">{create.isPending ? "Listing…" : `List it — ${priceValid ? money(priceCents) : "your price"}`}</button>
        <button type="button" onClick={onDone} className="rounded-[var(--radius)] border border-[var(--border)] px-4 py-2 font-semibold">Cancel</button>
      </div>
    </form>
  );
}

function BuyPanel({ product, platformPercent, artistPercent, defaultBuyerName, onClose }: {
  product: ShopProduct;
  platformPercent: number;
  artistPercent: number;
  defaultBuyerName: string;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [name, setName] = useState(defaultBuyerName);
  const [quantity, setQuantity] = useState(1);
  const [error, setError] = useState("");
  const [bought, setBought] = useState(false);
  const qty = product.kind === "track" ? 1 : quantity;
  const total = product.priceCents * qty;
  const fee = Math.round(total * (platformPercent / 100));
  const keeps = total - fee;

  const buy = useMutation({
    mutationFn: () => api.buyShopProduct({ productId: product.id, buyerName: name.trim(), quantity: qty }),
    onSuccess: () => { setBought(true); void queryClient.invalidateQueries({ queryKey: ["platform"] }); },
    onError: (e) => setError(e instanceof Error ? e.message : "That buy didn't go through."),
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) { setError("Put your name on it so the artist knows who bought it."); return; }
    setError("");
    buy.mutate();
  };
  const img = product.imageUrl ?? product.coverUrl ?? null;
  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/70 sm:items-center" role="dialog" aria-modal="true" aria-label={`Buy ${product.title}`}>
      <div className="max-h-[92vh] w-full max-w-md overflow-y-auto rounded-t-2xl bg-[var(--surface)] p-5 pb-safe sm:rounded-2xl">
        <div className="flex items-start justify-between">
          <div>
            <h3 className="font-display text-lg">{product.kind === "track" ? "BUY THIS TRACK" : "BUY THIS MERCH"}</h3>
            <p className="text-sm text-[var(--dim)]">{product.title} · by {product.artistName}</p>
          </div>
          <button type="button" aria-label="Close buy panel" onClick={onClose} className="p-2 text-[var(--dim)]"><X size={20} /></button>
        </div>
        {bought ? (
          <div className="py-6 text-center">
            <ShoppingBag size={36} className="mx-auto text-[var(--accent)]" />
            <p className="mt-3 font-semibold">It's yours — {money(total)} for “{product.title}”.</p>
            <div className="mx-auto mt-3 max-w-xs rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-4 py-3 text-left text-sm">
              <p className="flex justify-between"><span className="text-[var(--dim)]">{product.artistName} keeps ({artistPercent}%)</span><span className="font-bold">{money(keeps)}</span></p>
              <p className="mt-1 flex justify-between"><span className="text-[var(--dim)]">Platform takes ({platformPercent}%)</span><span className="font-bold">{money(fee)}</span></p>
              <p className="mt-2 flex justify-between border-t border-[var(--border)] pt-2"><span>Total</span><span className="font-bold">{money(total)}</span></p>
            </div>
            {product.kind === "track" && product.audioUrl ? (
              <p className="mx-auto mt-3 max-w-xs text-sm text-[var(--dim)]">Your download: <a href={product.audioUrl} download className="font-bold text-[var(--accent)]">download “{product.trackTitle ?? product.title}”</a>. It's also in the sale ledger now — payouts go live when Stripe is connected.</p>
            ) : (
              <p className="mx-auto mt-3 max-w-xs text-sm text-[var(--dim)]">The sale is in the ledger now with the split locked in. {product.artistName} handles getting the merch to you — payouts go live when Stripe is connected.</p>
            )}
            <button type="button" onClick={onClose} className="mt-4 rounded-[var(--radius)] bg-[var(--accent)] px-5 py-2 font-bold text-[var(--on-accent)]">Done</button>
          </div>
        ) : (
          <form onSubmit={submit} className="mt-4">
            {img && <img src={img} alt="" className="aspect-[16/9] w-full rounded-[var(--radius)] object-cover" />}
            {product.description && <p className="mt-3 text-sm text-[#cfcfd4]">{product.description}</p>}
            <p className="mt-2 text-xs text-[var(--dim)]">Priced by {product.artistName} — artists set their own price on every item in the shop.</p>
            {product.kind === "merch" && (
              <div className="mt-3">
                <label htmlFor="buy-qty" className="text-sm font-medium">Quantity</label>
                <select id="buy-qty" value={quantity} onChange={(e) => setQuantity(Number(e.target.value))} className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none focus:border-[var(--accent)]">
                  {[1, 2, 3, 4, 5].map((n) => (<option key={n} value={n}>{n}</option>))}
                </select>
              </div>
            )}
            <div className="mt-3">
              <label htmlFor="buy-name" className="text-sm font-medium">Your name</label>
              <input id="buy-name" {...FIELDS.buyShopProduct.buyerName} value={name} onChange={(e) => setName(e.target.value)} className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none focus:border-[var(--accent)]" />
            </div>
            <div aria-label="Sale split" className="mt-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2.5 text-sm">
              <p className="flex justify-between"><span className="text-[var(--dim)]">{product.artistName} gets ({artistPercent}%)</span><span className="font-bold">{money(keeps)}</span></p>
              <p className="mt-1 flex justify-between"><span className="text-[var(--dim)]">Platform takes ({platformPercent}%)</span><span className="font-bold">{money(fee)}</span></p>
              <p className="mt-1 text-xs text-[var(--dim)]">Platform takes {platformPercent}% of any sold music or merchandise — the artist keeps the other {artistPercent}%.</p>
            </div>
            {error && <p role="alert" className="mt-3 text-sm text-[var(--accent)]">{error}</p>}
            <button type="submit" disabled={buy.isPending} className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-[var(--radius)] bg-[var(--accent)] px-4 py-2.5 font-bold text-[var(--on-accent)] disabled:opacity-50"><ShoppingBag size={17} /> {buy.isPending ? "Buying…" : `Buy — ${money(total)}`}</button>
            <p className="mt-2 text-xs text-[var(--dim)]">No card is charged today — the sale is recorded and pays out when Stripe is connected.</p>
          </form>
        )}
      </div>
    </div>
  );
}

function TipPanel({ artist, track, onClose }: { artist: Artist; track: Track | null; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [amount, setAmount] = useState<number>(500);
  const [custom, setCustom] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);

  const customCents = custom.trim() ? Math.round(Number(custom) * 100) : NaN;
  const finalCents = custom.trim() ? customCents : amount;
  const platformFeeCents = Number.isFinite(finalCents) && finalCents > 0 ? Math.round(finalCents * 0.1) : 0;
  const artistShareCents = Number.isFinite(finalCents) && finalCents > 0 ? finalCents - platformFeeCents : 0;

  const send = useMutation({
    mutationFn: () =>
      api.sendTip({
        artistId: artist.id,
        trackId: track?.id ?? null,
        tipperName: name.trim(),
        amountCents: finalCents,
        message: message.trim(),
      }),
    onSuccess: () => {
      setSent(true);
      void queryClient.invalidateQueries({ queryKey: ["platform"] });
    },
    onError: (e) => setError(e instanceof Error ? e.message : "That tip didn't go through."),
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim()) {
      setError("Put your name on it so the artist knows who showed love.");
      return;
    }
    if (!Number.isFinite(finalCents) || finalCents < 50) {
      setError("Tips start at $0.50.");
      return;
    }
    if (finalCents > 100_000) {
      setError("Tips top out at $1,000 here.");
      return;
    }
    setError("");
    send.mutate();
  };

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/70 sm:items-center" role="dialog" aria-modal="true" aria-label={`Tip ${artist.name}`}>
      <div className="w-full max-w-md rounded-t-2xl bg-[var(--surface)] p-5 pb-safe sm:rounded-2xl">
        <div className="flex items-start justify-between">
          <div>
            <h3 className="font-display text-lg">TIP {artist.name.toUpperCase()}</h3>
            <p className="text-sm text-[var(--dim)]">{track ? `For “${track.title}”` : "Show love to the artist"}</p>
          </div>
          <button type="button" aria-label="Close tip panel" onClick={onClose} className="p-2 text-[var(--dim)]">
            <X size={20} />
          </button>
        </div>
        {sent ? (
          <div className="py-6 text-center">
            <BadgeDollarSign size={36} className="mx-auto text-[var(--accent)]" />
            <p className="mt-3 font-semibold">Tip recorded — {money(finalCents)} for {artist.name}.</p>
            <div className="mx-auto mt-3 max-w-xs rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-4 py-3 text-left text-sm">
              <p className="flex justify-between"><span className="text-[var(--dim)]">{artist.name} keeps (90%)</span><span className="font-bold">{money(artistShareCents)}</span></p>
              <p className="mt-1 flex justify-between"><span className="text-[var(--dim)]">Platform takes (10%)</span><span className="font-bold">{money(platformFeeCents)}</span></p>
              <p className="mt-2 border-t border-[var(--border)] pt-2 flex justify-between"><span>Total tip</span><span className="font-bold">{money(finalCents)}</span></p>
            </div>
            <p className="mx-auto mt-3 max-w-xs text-sm text-[var(--dim)]">It's in the platform ledger now with the split locked in. Payouts go live when Stripe is connected.</p>
            <button type="button" onClick={onClose} className="mt-4 rounded-[var(--radius)] bg-[var(--accent)] px-5 py-2 font-bold text-[var(--on-accent)]">
              Done
            </button>
          </div>
        ) : (
          <form onSubmit={submit} className="mt-4">
            <div className="flex flex-wrap gap-2" role="group" aria-label="Tip amount">
              {TIP_PRESETS.map((cents) => (
                <button
                  key={cents}
                  type="button"
                  aria-pressed={!custom.trim() && amount === cents}
                  onClick={() => {
                    setAmount(cents);
                    setCustom("");
                  }}
                  className={`rounded-full px-4 py-2 text-sm font-bold ${!custom.trim() && amount === cents ? "bg-[var(--accent)] text-[var(--on-accent)]" : "border border-[var(--border)] text-[var(--text)]"}`}
                >
                  {money(cents)}
                </button>
              ))}
            </div>
            <div className="mt-3">
              <label htmlFor="tip-custom" className="text-sm font-medium">Or your own amount ($)</label>
              <input id="tip-custom" type="number" min={0.5} max={1000} step={0.5} value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="e.g. 7" className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]" />
            </div>
            <div className="mt-3">
              <label htmlFor="tip-name" className="text-sm font-medium">Your name</label>
              <input id="tip-name" {...FIELDS.sendTip.tipperName} value={name} onChange={(e) => setName(e.target.value)} className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none focus:border-[var(--accent)]" />
            </div>
            <div className="mt-3">
              <label htmlFor="tip-message" className="text-sm font-medium">Message (optional)</label>
              <input id="tip-message" {...FIELDS.sendTip.message} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Keep pushing…" className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]" />
            </div>
            <div aria-label="Tip split" className="mt-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2.5 text-sm">
              <p className="flex justify-between"><span className="text-[var(--dim)]">{artist.name} gets (90%)</span><span className="font-bold">{Number.isFinite(finalCents) ? money(artistShareCents) : "—"}</span></p>
              <p className="mt-1 flex justify-between"><span className="text-[var(--dim)]">Platform takes (10%)</span><span className="font-bold">{Number.isFinite(finalCents) ? money(platformFeeCents) : "—"}</span></p>
              <p className="mt-1 text-xs text-[var(--dim)]">Platform takes 10% of each tip — the artist keeps the other 90%.</p>
            </div>
            {error && <p role="alert" className="mt-3 text-sm text-[var(--accent)]">{error}</p>}
            <button type="submit" disabled={send.isPending} className="mt-4 w-full rounded-[var(--radius)] bg-[var(--accent)] px-4 py-2.5 font-bold text-[var(--on-accent)] disabled:opacity-50">
              {send.isPending ? "Sending…" : `Send ${Number.isFinite(finalCents) ? money(finalCents) : "tip"}`}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}

function BoostPanel({
  track,
  hosts,
  boostTiers,
  hostPercent,
  platformPercent,
  onClose,
}: {
  track: Track;
  hosts: Artist[];
  boostTiers: Platform["boostTiers"];
  hostPercent: number;
  platformPercent: number;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [hostId, setHostId] = useState<number>(hosts[0]?.id ?? 0);
  const [amount, setAmount] = useState<number>(hosts[0]?.boostTiers[0]?.amountCents ?? boostTiers[0]?.amountCents ?? 500);
  const [name, setName] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);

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
  }, [host?.id]);

  const send = useMutation({
    mutationFn: () =>
      api.sendBoost({
        trackId: track.id,
        hostArtistId: host?.id ?? 0,
        boosterName: name.trim(),
        amountCents: amount,
        message: message.trim(),
      }),
    onSuccess: () => {
      setSent(true);
      void queryClient.invalidateQueries({ queryKey: ["platform"] });
    },
    onError: (e) => setError(e instanceof Error ? e.message : "That boost didn't go through."),
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!host) {
      setError("There's no host station yet — a host has to sign up before tracks can be boosted.");
      return;
    }
    if (!name.trim()) {
      setError("Put your name on it so the host knows who boosted the track.");
      return;
    }
    if (!activeTiers.some((t) => t.amountCents === amount)) {
      setError(`Pick one of ${host.name}'s tiers — this host set their own prices (${priceRangeLabel}).`);
      return;
    }
    setError("");
    send.mutate();
  };

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/70 sm:items-center" role="dialog" aria-modal="true" aria-label={`Boost ${track.title} onto a host station`}>
      <div className="max-h-[92vh] w-full max-w-md overflow-y-auto rounded-t-2xl bg-[var(--surface)] p-5 pb-safe sm:rounded-2xl">
        <div className="flex items-start justify-between">
          <div>
            <h3 className="font-display text-lg">BOOST THIS TRACK</h3>
            <p className="text-sm text-[var(--dim)]">“{track.title}” by {track.artistName}</p>
          </div>
          <button type="button" aria-label="Close boost panel" onClick={onClose} className="p-2 text-[var(--dim)]">
            <X size={20} />
          </button>
        </div>
        {sent ? (
          <div className="py-6 text-center">
            <Zap size={36} className="mx-auto text-[var(--accent)]" />
            <p className="mt-3 font-semibold">Boosted — {money(amount)} {tierName} boost on {host?.stationName || host?.name}.</p>
            <div className="mx-auto mt-3 max-w-xs rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-4 py-3 text-left text-sm">
              <p className="flex justify-between"><span className="text-[var(--dim)]">{host?.name} keeps ({hostPercent}%)</span><span className="font-bold">{money(hostShareCents)}</span></p>
              <p className="mt-1 flex justify-between"><span className="text-[var(--dim)]">Platform takes ({platformPercent}%)</span><span className="font-bold">{money(platformFeeCents)}</span></p>
              <p className="mt-2 flex justify-between border-t border-[var(--border)] pt-2"><span>Total boost</span><span className="font-bold">{money(amount)}</span></p>
            </div>
            <p className="mx-auto mt-3 max-w-xs text-sm text-[var(--dim)]">The track is featured up top on the host's station and the host must play it — guaranteed play is the rule here. The boost is in the ledger now; payouts go live when Stripe is connected.</p>
            <button type="button" onClick={onClose} className="mt-4 rounded-[var(--radius)] bg-[var(--accent)] px-5 py-2 font-bold text-[var(--on-accent)]">
              Done
            </button>
          </div>
        ) : hosts.length === 0 ? (
          <div className="py-6 text-center">
            <Radio size={36} className="mx-auto text-[var(--accent)]" />
            <p className="mt-3 font-semibold">No host stations yet.</p>
            <p className="mx-auto mt-1 max-w-xs text-sm text-[var(--dim)]">Boosts land on a host's station, so a host has to sign up first. Check the Host tab — $2.99/month and the station is live.</p>
            <button type="button" onClick={onClose} className="mt-4 rounded-[var(--radius)] bg-[var(--accent)] px-5 py-2 font-bold text-[var(--on-accent)]">
              Got it
            </button>
          </div>
        ) : (
          <form onSubmit={submit} className="mt-4">
            <div>
              <label htmlFor="boost-host" className="text-sm font-medium">Host station</label>
              <select id="boost-host" value={host?.id ?? 0} onChange={(e) => setHostId(Number(e.target.value))} className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none focus:border-[var(--accent)]">
                {hosts.map((h) => (
                  <option key={h.id} value={h.id}>{h.stationName || h.name} — hosted by {h.name}{h.usesCustomBoostPricing ? " · host's own prices" : ""}</option>
                ))}
              </select>
              <p className="mt-1 text-xs text-[var(--dim)]">
                The track gets featured on this station and the host must play it.
                {host?.usesCustomBoostPricing ? ` ${host.name} set their own boost prices for this station.` : ` This station is on the platform defaults.`}
              </p>
            </div>
            <div className="mt-4">
              <p className="text-sm font-medium" id="boost-tier-label">
                Pick your tier — {host?.usesCustomBoostPricing ? `${host.name}'s prices · ${priceRangeLabel}` : priceRangeLabel}
                {host?.usesCustomBoostPricing && <span className="ml-2 rounded-full bg-[var(--accent)] px-2 py-0.5 text-[10px] font-bold text-[var(--on-accent)]">HOST'S OWN PRICES</span>}
              </p>
              <div className="mt-2 grid grid-cols-2 gap-2" role="group" aria-labelledby="boost-tier-label">
                {activeTiers.map((tier) => (
                  <button
                    key={tier.name}
                    type="button"
                    aria-pressed={amount === tier.amountCents}
                    onClick={() => setAmount(tier.amountCents)}
                    className={`rounded-[var(--radius)] border px-3 py-2.5 text-left ${amount === tier.amountCents ? "border-[var(--accent)] bg-[var(--bg)]" : "border-[var(--border)]"}`}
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
              <label htmlFor="boost-name" className="text-sm font-medium">Your name</label>
              <input id="boost-name" {...FIELDS.sendBoost.boosterName} value={name} onChange={(e) => setName(e.target.value)} className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none focus:border-[var(--accent)]" />
            </div>
            <div className="mt-3">
              <label htmlFor="boost-message" className="text-sm font-medium">Message (optional)</label>
              <input id="boost-message" {...FIELDS.sendBoost.message} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Run this one up…" className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]" />
            </div>
            <div aria-label="Boost split" className="mt-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2.5 text-sm">
              <p className="flex justify-between"><span className="text-[var(--dim)]">{host?.name} keeps ({hostPercent}%)</span><span className="font-bold">{money(hostShareCents)}</span></p>
              <p className="mt-1 flex justify-between"><span className="text-[var(--dim)]">Platform takes ({platformPercent}%)</span><span className="font-bold">{money(platformFeeCents)}</span></p>
              <p className="mt-1 text-xs text-[var(--dim)]">Every boost splits the same way — the host keeps {hostPercent}%. Featured on the station plus guaranteed play.</p>
            </div>
            {error && <p role="alert" className="mt-3 text-sm text-[var(--accent)]">{error}</p>}
            <button type="submit" disabled={send.isPending} className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-[var(--radius)] bg-[var(--accent)] px-4 py-2.5 font-bold text-[var(--on-accent)] disabled:opacity-50">
              <Zap size={17} /> {send.isPending ? "Boosting…" : `Boost — ${money(amount)} ${tierName}`}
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
    onError: (e) => setError(e instanceof Error ? e.message : "That report didn't go through."),
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim()) {
      setError("Put your name on the report so the owner knows who flagged it.");
      return;
    }
    setError("");
    send.mutate();
  };

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/70 sm:items-center" role="dialog" aria-modal="true" aria-label={`Report ${track.title}`}>
      <div className="w-full max-w-md rounded-t-2xl bg-[var(--surface)] p-5 pb-safe sm:rounded-2xl">
        <div className="flex items-start justify-between">
          <div>
            <h3 className="font-display text-lg">REPORT THIS TRACK</h3>
            <p className="text-sm text-[var(--dim)]">“{track.title}” by {track.artistName}</p>
          </div>
          <button type="button" aria-label="Close report panel" onClick={onClose} className="p-2 text-[var(--dim)]">
            <X size={20} />
          </button>
        </div>
        {sent ? (
          <div className="py-6 text-center">
            <Flag size={36} className="mx-auto text-[var(--accent)]" />
            <p className="mt-3 font-semibold">Report sent.</p>
            <p className="mx-auto mt-1 max-w-xs text-sm text-[var(--dim)]">It's in the review queue now. The platform owner checks it and pulls the track if it breaks the rules.</p>
            <button type="button" onClick={onClose} className="mt-4 rounded-[var(--radius)] bg-[var(--accent)] px-5 py-2 font-bold text-[var(--on-accent)]">
              Done
            </button>
          </div>
        ) : (
          <form onSubmit={submit} className="mt-4">
            <div className="space-y-2" role="radiogroup" aria-label="Why are you reporting this track?">
              {REPORT_REASONS.map((r) => (
                <label key={r.value} className={`flex cursor-pointer items-center gap-2 rounded-[var(--radius)] border px-3 py-2 text-sm ${reason === r.value ? "border-[var(--accent)] bg-[var(--bg)] font-semibold" : "border-[var(--border)]"}`}>
                  <input type="radio" name="report-reason" value={r.value} checked={reason === r.value} onChange={() => setReason(r.value)} className="h-4 w-4 accent-[#ff5a1f]" />
                  {r.label}
                </label>
              ))}
            </div>
            <div className="mt-3">
              <label htmlFor="report-name" className="text-sm font-medium">Your name</label>
              <input id="report-name" {...FIELDS.reportTrack.reporterName} value={name} onChange={(e) => setName(e.target.value)} className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none focus:border-[var(--accent)]" />
            </div>
            <div className="mt-3">
              <label htmlFor="report-details" className="text-sm font-medium">Details (optional)</label>
              <textarea id="report-details" {...FIELDS.reportTrack.details} value={details} onChange={(e) => setDetails(e.target.value)} rows={2} placeholder="Whose song is it? Anything that helps the review." className="mt-1 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)]" />
            </div>
            {error && <p role="alert" className="mt-3 text-sm text-[var(--accent)]">{error}</p>}
            <button type="submit" disabled={send.isPending} className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-[var(--radius)] bg-[var(--accent)] px-4 py-2.5 font-bold text-[var(--on-accent)] disabled:opacity-50">
              <Flag size={16} /> {send.isPending ? "Sending…" : "Send report"}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}

function ReviewTab({ reports, onPlayTrack }: { reports: Report[]; onPlayTrack: (trackId: number) => void }) {
  const queryClient = useQueryClient();
  const [error, setError] = useState("");
  const [confirmRemoveId, setConfirmRemoveId] = useState<number | null>(null);

  const resolve = useMutation({
    mutationFn: (args: { reportId: number; decision: "removed" | "dismissed" }) => api.resolveReport(args),
    onError: (e) => setError(e instanceof Error ? e.message : "Couldn't update that report."),
    onSettled: () => {
      setConfirmRemoveId(null);
      void queryClient.invalidateQueries({ queryKey: ["platform"] });
    },
  });

  const pending = reports.filter((r) => r.status === "pending");
  const reviewed = reports.filter((r) => r.status !== "pending");

  return (
    <section aria-label="Report review queue" className="pt-4">
      <h2 className="font-display text-xl">REVIEW QUEUE</h2>
      <p className="mt-2 max-w-2xl text-sm text-[var(--dim)]">
        Every report filed on a track lands here for the platform owner. Listen, check it, then pull the track or dismiss the report. Removing a track takes it off the platform for good.
      </p>
      {error && <p role="alert" className="mt-3 text-sm text-[var(--accent)]">{error}</p>}

      <h3 className="mt-6 text-sm font-bold uppercase tracking-wider text-[var(--dim)]">Waiting for review ({pending.length})</h3>
      {pending.length === 0 && <p className="mt-3 text-sm text-[var(--dim)]">Queue's clear — no reports waiting.</p>}
      <ul className="mt-3 space-y-2">
        {pending.map((report) => (
          <li key={report.id} className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-4 py-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="font-semibold leading-tight">
                  {report.trackTitle ?? "Track removed"}
                  {report.artistName && <span className="font-normal text-[var(--dim)]"> · {report.artistName}</span>}
                </p>
                <p className="mt-1 text-sm font-semibold text-[var(--accent)]">{reportReasonLabel(report.reason)}</p>
                <p className="mt-0.5 text-xs text-[var(--dim)]">
                  Reported by {report.reporterName} · {new Date(report.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}
                </p>
                {report.details && <p className="mt-1 text-sm text-[#cfcfd4]">“{report.details}”</p>}
              </div>
              {report.trackTitle && (
                <button
                  type="button"
                  aria-label={`Play ${report.trackTitle} to review it`}
                  onClick={() => onPlayTrack(report.trackId)}
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--surface2)] text-[var(--text)]"
                >
                  <Play size={16} className="ml-0.5" />
                </button>
              )}
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              {confirmRemoveId === report.id ? (
                <button type="button" disabled={resolve.isPending} onClick={() => resolve.mutate({ reportId: report.id, decision: "removed" })} className="rounded bg-[var(--accent)] px-3 py-2 text-xs font-bold text-[var(--on-accent)] disabled:opacity-50">
                  Tap again to remove this track for good
                </button>
              ) : (
                <button type="button" onClick={() => setConfirmRemoveId(report.id)} className="inline-flex items-center gap-1 rounded-[var(--radius)] bg-[var(--accent)] px-3 py-2 text-xs font-bold text-[var(--on-accent)]">
                  <Trash2 size={14} /> Remove track
                </button>
              )}
              <button type="button" disabled={resolve.isPending} onClick={() => resolve.mutate({ reportId: report.id, decision: "dismissed" })} className="rounded-[var(--radius)] border border-[var(--border)] px-3 py-2 text-xs font-semibold disabled:opacity-50">
                Dismiss — track stays up
              </button>
            </div>
          </li>
        ))}
      </ul>

      {reviewed.length > 0 && (
        <>
          <h3 className="mt-8 text-sm font-bold uppercase tracking-wider text-[var(--dim)]">Reviewed</h3>
          <ul className="mt-3 space-y-2">
            {reviewed.map((report) => (
              <li key={report.id} className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-4 py-3 opacity-75">
                <div className="flex items-baseline justify-between gap-3">
                  <p className="text-sm">
                    <span className="font-semibold">{report.trackTitle ?? "Track removed"}</span>
                    {report.artistName && <span className="text-[var(--dim)]"> · {report.artistName}</span>}
                  </p>
                  <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${report.status === "removed" ? "bg-[var(--accent)] text-[var(--on-accent)]" : "border border-[var(--border)] text-[var(--dim)]"}`}>
                    {report.status === "removed" ? "TRACK REMOVED" : "DISMISSED"}
                  </span>
                </div>
                <p className="mt-1 text-xs text-[var(--dim)]">
                  {reportReasonLabel(report.reason)} · Reported by {report.reporterName} · {new Date(report.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}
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
  battleLive = true,
  isCurrent,
  isPlaying,
  onPlay,
  onVote,
  onAskRemove,
  confirmingRemove,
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
  battleLive?: boolean;
  isCurrent: boolean;
  isPlaying: boolean;
  onPlay: () => void;
  onVote: () => void;
  onAskRemove?: () => void;
  confirmingRemove?: boolean;
  onRemove?: () => void;
  removing?: boolean;
}) {
  const pct = Math.min(100, Math.round((side.votes / Math.max(1, voteGoal)) * 100));
  const toGo = Math.max(0, voteGoal - side.votes);
  const isChamp = role === "champion";
  return (
    <div className={`rounded-[var(--radius)] border-2 p-3 ${isChamp ? "border-[var(--accent)] bg-[#1a0f08]" : "border-[var(--border)] bg-[var(--surface)]"}`}>
      <div className="flex items-center gap-2">
        {isChamp ? (
          <span className="inline-flex items-center gap-1 rounded-full bg-[var(--accent)] px-2 py-0.5 text-[10px] font-bold text-[var(--on-accent)]"><Crown size={11} /> CHAMPION</span>
        ) : (
          <span className="inline-flex items-center gap-1 rounded-full border border-[var(--border)] px-2 py-0.5 text-[10px] font-bold text-[var(--dim)]"><Swords size={11} /> CHALLENGER</span>
        )}
        {isChamp && streak >= 2 && <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[var(--accent)]"><Flame size={12} /> {streak}-win streak</span>}
        {isChamp && streak === 1 && <span className="text-[11px] font-semibold text-[var(--dim)]">Won the last battle</span>}
        {myVote && <span className="ml-auto inline-flex items-center gap-1 rounded-full bg-[var(--surface2)] px-2 py-0.5 text-[10px] font-bold text-white"><Check size={11} /> YOUR VOTE</span>}
      </div>
      <div className="relative mt-3">
        <img src={side.coverUrl ?? defaultCover} alt={`Cover art for ${side.trackTitle}`} className="aspect-square w-full rounded-[var(--radius)] object-cover" />
        <button
          type="button"
          aria-label={isCurrent && isPlaying ? `Pause ${side.trackTitle}` : `Play ${side.trackTitle}`}
          onClick={onPlay}
          className="absolute bottom-2 right-2 flex h-11 w-11 items-center justify-center rounded-full bg-[var(--accent)] text-[var(--on-accent)] shadow-lg"
        >
          {isCurrent && isPlaying ? <Pause size={18} /> : <Play size={18} className="ml-0.5" />}
        </button>
      </div>
      <p className="mt-3 truncate font-display text-base leading-tight">{side.trackTitle}</p>
      <p className="truncate text-sm text-[var(--dim)]">{side.trackArtistName} · {side.plays.toLocaleString()} plays</p>
      <div className="mt-3 flex items-baseline gap-2">
        <span className="font-display text-3xl leading-none">{side.votes.toLocaleString()}</span>
        <span className="text-xs font-semibold uppercase tracking-wide text-[var(--dim)]">votes · {toGo.toLocaleString()} to go</span>
      </div>
      <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[var(--surface2)]" role="progressbar" aria-valuenow={side.votes} aria-valuemin={0} aria-valuemax={voteGoal} aria-label={`${side.trackTitle} has ${side.votes} of ${voteGoal} votes needed to win`}>
        <div className="h-full rounded-full bg-[var(--accent)]" style={{ width: `${pct}%` }} />
      </div>
      <button
        type="button"
        disabled={voting || votedAny || !battleLive}
        onClick={onVote}
        aria-label={`Vote for ${side.trackTitle} by ${side.trackArtistName}`}
        className="mt-3 w-full rounded-[var(--radius)] bg-[var(--accent)] px-4 py-2.5 font-display text-sm text-[var(--on-accent)] disabled:opacity-40"
      >
        {!battleLive ? "WAITING FOR A CHALLENGER" : myVote ? "VOTED" : votedAny ? "VOTE CAST" : `VOTE — ${side.trackTitle.toUpperCase()}`}
      </button>
      {onRemove && onAskRemove && (
        confirmingRemove ? (
          <button
            type="button"
            onClick={onRemove}
            disabled={removing}
            aria-label={`Confirm removing ${side.trackTitle} from the battle`}
            className="mt-2 w-full rounded-[var(--radius)] bg-[var(--accent)] px-4 py-2 text-xs font-bold text-[var(--on-accent)] disabled:opacity-50"
          >
            Tap again to remove
          </button>
        ) : (
          <button
            type="button"
            onClick={onAskRemove}
            aria-label={`Remove ${side.trackTitle} from the battle`}
            className="mt-2 w-full rounded-[var(--radius)] border border-[var(--border)] px-4 py-2 text-xs font-bold text-[var(--dim)]"
          >
            Remove from battle
          </button>
        )
      )}
    </div>
  );
}

function BattleMatchup({
  battle,
  voteGoal,
  tracks,
  listenerName,
  currentId,
  playing,
  onPlay,
}: {
  battle: Battle;
  voteGoal: number;
  tracks: Track[];
  listenerName: string;
  currentId: number | null;
  playing: boolean;
  onPlay: (t: Track) => void;
}) {
  const queryClient = useQueryClient();
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [decidedInfo, setDecidedInfo] = useState<{ winnerTitle: string; winnerVotes: number; loserVotes: number } | null>(null);
  const [confirmRemoveKey, setConfirmRemoveKey] = useState<"champion" | "challenger" | null>(null);

  const vote = useMutation({
    mutationFn: (trackId: number) => api.voteBattle({ battleId: battle.id, trackId, voterName: listenerName.trim() }),
    onError: (e) => setError(e instanceof Error ? e.message : "That vote didn't go through — try again."),
    onSuccess: (res) => {
      setError("");
      if (res.alreadyVoted) {
        setNotice("You already voted in this matchup — one vote per listener. Your next vote comes when the next song steps up.");
      } else if (res.decided) {
        setNotice("");
        setDecidedInfo({
          winnerTitle: res.winnerTitle,
          winnerVotes: Math.max(res.championVotes, res.challengerVotes),
          loserVotes: Math.min(res.championVotes, res.challengerVotes),
        });
      } else {
        setNotice("Vote counted. First song to 1,000 takes the category.");
      }
    },
    onSettled: () => void queryClient.invalidateQueries({ queryKey: ["platform"] }),
  });

  const removeFromBattle = useMutation({
    mutationFn: (trackId: number) => api.removeFromBattle({ battleId: battle.id, trackId }),
    onError: (e) => setError(e instanceof Error ? e.message : "That removal didn't go through — try again."),
    onSuccess: (res) => {
      setError("");
      setConfirmRemoveKey(null);
      setNotice(`“${res.removedTitle}” is out of the battle — the matchup ended and it's in Battle History as ended, not a win.`);
    },
    onSettled: () => void queryClient.invalidateQueries({ queryKey: ["platform"] }),
  });

  const myKey = listenerName.trim().toLowerCase();
  const myVote = myKey ? battle.votes.find((v) => v.voterName.trim().toLowerCase() === myKey) : undefined;
  const champ = battle.champion;
  const chall = battle.challenger;

  const castVote = (trackId: number) => {
    setError("");
    setNotice("");
    if (!listenerName.trim()) {
      setError("Put your name in the bar above first — that's the name your vote counts under, one vote per listener in each matchup.");
      return;
    }
    vote.mutate(trackId);
  };

  const playSide = (trackId: number) => {
    const t = tracks.find((x) => x.id === trackId);
    if (t) onPlay(t);
  };

  return (
    <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-display text-lg">{battle.genre.toUpperCase()}</h3>
        <span className="rounded-full bg-[var(--surface2)] px-2 py-0.5 text-[10px] font-bold text-[var(--dim)]">ROUND {battle.round}</span>
        {battle.status === "active" ? (
          <span className="rounded-full bg-[var(--accent)] px-2 py-0.5 text-[10px] font-bold text-[var(--on-accent)]">LIVE — {battle.totalVotes.toLocaleString()} VOTES IN</span>
        ) : (
          <span className="rounded-full border border-[var(--border)] px-2 py-0.5 text-[10px] font-bold text-[var(--dim)]">WAITING FOR A CHALLENGER</span>
        )}
      </div>

      {decidedInfo && (
        <div className="mt-3 flex items-start gap-2 rounded-[var(--radius)] border-2 border-[var(--accent)] bg-[#1a0f08] px-3 py-2.5" role="status">
          <Trophy size={18} className="mt-0.5 shrink-0 text-[var(--accent)]" />
          <p className="text-sm text-[#e8d9cf]">
            <span className="font-bold text-white">{decidedInfo.winnerTitle} takes it — {decidedInfo.winnerVotes.toLocaleString()} to {decidedInfo.loserVotes.toLocaleString()}.</span>{" "}
            First to {voteGoal.toLocaleString()} wins, and the winner stays champion. The next song in this category is already stepping up below.
          </p>
          <button type="button" aria-label="Dismiss battle result" onClick={() => setDecidedInfo(null)} className="ml-auto shrink-0 text-[var(--dim)]"><X size={16} /></button>
        </div>
      )}
      {error && <p role="alert" className="mt-3 text-sm font-semibold text-[var(--accent)]">{error}</p>}
      {notice && <p role="status" className="mt-3 text-sm text-[#cfcfd4]">{notice}</p>}

      {champ && chall ? (
        <div className="mt-4 grid items-stretch gap-3 sm:grid-cols-[1fr_auto_1fr]">
          <BattleSideCard
            side={champ}
            role="champion"
            streak={battle.championStreak}
            voteGoal={voteGoal}
            myVote={myVote?.trackId === champ.trackId}
            votedAny={!!myVote}
            voting={vote.isPending}
            isCurrent={currentId === champ.trackId}
            isPlaying={playing}
            onPlay={() => playSide(champ.trackId)}
            onVote={() => castVote(champ.trackId)}
            onAskRemove={() => setConfirmRemoveKey("champion")}
            confirmingRemove={confirmRemoveKey === "champion"}
            onRemove={() => removeFromBattle.mutate(champ.trackId)}
            removing={removeFromBattle.isPending}
          />
          <div className="flex items-center justify-center">
            <span className="font-display flex h-12 w-12 items-center justify-center rounded-full bg-[var(--accent)] text-lg text-[var(--on-accent)]">VS</span>
          </div>
          <BattleSideCard
            side={chall}
            role="challenger"
            streak={0}
            voteGoal={voteGoal}
            myVote={myVote?.trackId === chall.trackId}
            votedAny={!!myVote}
            voting={vote.isPending}
            isCurrent={currentId === chall.trackId}
            isPlaying={playing}
            onPlay={() => playSide(chall.trackId)}
            onVote={() => castVote(chall.trackId)}
            onAskRemove={() => setConfirmRemoveKey("challenger")}
            confirmingRemove={confirmRemoveKey === "challenger"}
            onRemove={() => removeFromBattle.mutate(chall.trackId)}
            removing={removeFromBattle.isPending}
          />
        </div>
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
            battleLive={false}
            isCurrent={currentId === champ.trackId}
            isPlaying={playing}
            onPlay={() => playSide(champ.trackId)}
            onVote={() => {}}
            onAskRemove={() => setConfirmRemoveKey("champion")}
            confirmingRemove={confirmRemoveKey === "champion"}
            onRemove={() => removeFromBattle.mutate(champ.trackId)}
            removing={removeFromBattle.isPending}
          />
          <div className="flex items-center rounded-[var(--radius)] border border-dashed border-[var(--border)] px-4 py-6">
            <p className="text-sm text-[var(--dim)]">
              <span className="font-bold text-[var(--text)]">{champ.trackTitle}</span> holds the {battle.genre} crown for now — this category needs one more song before the next battle starts. When another {battle.genre} track lands on the platform, it steps up as the challenger automatically.
            </p>
          </div>
        </div>
      ) : (
        <p className="mt-4 text-sm text-[var(--dim)]">No songs in this category yet.</p>
      )}
      {champ && chall && myVote && (
        <p className="mt-3 text-xs text-[var(--dim)]">You voted for {myVote.trackId === champ.trackId ? champ.trackTitle : chall.trackTitle} in this matchup. When it ends, the winner stays champion and you can vote again on the next song.</p>
      )}
    </div>
  );
}

function BattlesTab({
  battles,
  results,
  voteGoal,
  stats,
  tracks,
  listenerName,
  onListenerNameChange,
  onPlay,
  currentId,
  playing,
  onGoListen,
}: {
  battles: Battle[];
  results: BattleResult[];
  voteGoal: number;
  stats: Platform["stats"];
  tracks: Track[];
  listenerName: string;
  onListenerNameChange: (n: string) => void;
  onPlay: (t: Track) => void;
  currentId: number | null;
  playing: boolean;
  onGoListen: () => void;
}) {
  const ordered = [...battles].sort((a, b) => {
    const ia = GENRES.indexOf(a.genre);
    const ib = GENRES.indexOf(b.genre);
    return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
  });
  const champions = ordered.filter((b) => b.champion != null);

  return (
    <section aria-label="Battle of the Songs" className="pt-4">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="font-display text-xl">BATTLE OF THE SONGS</h2>
        <span className="rounded-full bg-[var(--accent)] px-3 py-1 text-xs font-bold text-[var(--on-accent)]">FIRST TO {voteGoal.toLocaleString()} VOTES WINS</span>
      </div>
      <p className="mt-2 max-w-2xl text-sm text-[#cfcfd4]">
        Every category runs its own battle. The champion defends the crown against a challenger, listeners vote for the song they ride for, and the first song to {voteGoal.toLocaleString()} votes wins the matchup. The winner stays champion — and the next song in the category steps up to battle it. One vote per listener in each matchup. <span className="font-bold text-white">The crown sits right on the champion's artist profile</span> — check the trophy case on their page — and every vote you cast earns toward your own listener badges.
      </p>

      <div className="mt-4 grid grid-cols-3 gap-2.5">
        <StatCard label="Battles live" value={String(stats.activeBattleCount)} sub="Matchups taking votes right now" />
        <StatCard label="Votes cast" value={stats.battleVoteCount.toLocaleString()} sub="Across every battle, all time" />
        <StatCard label="Battles decided" value={String(stats.battlesDecidedCount)} sub={`First to ${voteGoal.toLocaleString()} takes the crown`} />
      </div>

      <div className="mt-4 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-4 py-3">
        <label htmlFor="battle-voter-name" className="text-sm font-bold">Your name — your votes count under it</label>
        <input
          id="battle-voter-name"
          {...FIELDS.voteBattle.voterName}
          value={listenerName}
          onChange={(e) => onListenerNameChange(e.target.value)}
          placeholder="Your name"
          className="mt-2 w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none placeholder:text-[var(--dim)] focus:border-[var(--accent)] sm:max-w-sm"
        />
        <p className="mt-1.5 text-xs text-[var(--dim)]">Same name you use for comments, follows and your library. One vote per name in each matchup — pick your song and stand on it.</p>
      </div>

      {champions.length > 0 && (
        <>
          <h3 className="font-display mt-6 flex items-center gap-2 text-base"><Crown size={18} className="text-[var(--accent)]" /> CURRENT CHAMPIONS</h3>
          <ul className="mt-3 flex flex-wrap gap-2">
            {champions.map((b) => (
              <li key={b.id} className="inline-flex items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--surface)] py-1.5 pl-3 pr-2 text-sm">
                <span className="text-xs font-bold uppercase tracking-wide text-[var(--dim)]">{b.genre}</span>
                <span className="font-semibold">{b.champion?.trackTitle}</span>
                <span className="text-xs text-[var(--dim)]">by {b.champion?.trackArtistName}</span>
                {b.championStreak >= 2 && <span className="inline-flex items-center gap-0.5 rounded-full bg-[var(--accent)] px-1.5 py-0.5 text-[10px] font-bold text-[var(--on-accent)]"><Flame size={10} /> {b.championStreak} WINS</span>}
              </li>
            ))}
          </ul>
        </>
      )}

      <div className="mt-6 space-y-4">
        {ordered.map((b) => (
          <BattleMatchup
            key={b.id}
            battle={b}
            voteGoal={voteGoal}
            tracks={tracks}
            listenerName={listenerName}
            currentId={currentId}
            playing={playing}
            onPlay={onPlay}
          />
        ))}
      </div>

      {ordered.length === 0 && (
        <div className="mt-6 rounded-[var(--radius)] border border-dashed border-[var(--border)] px-4 py-8 text-center">
          <Swords size={28} className="mx-auto text-[var(--dim)]" />
          <p className="mt-3 text-sm text-[var(--dim)]">No battles yet — a category's battle starts as soon as it has songs on the platform. Two songs in a category and the fight is on.</p>
          <button type="button" onClick={onGoListen} className="mt-4 rounded-[var(--radius)] bg-[var(--accent)] px-4 py-2 text-sm font-bold text-[var(--on-accent)]">Go to Home</button>
        </div>
      )}

      <h3 className="font-display mt-8 flex items-center gap-2 text-base"><Trophy size={18} className="text-[var(--accent)]" /> BATTLE HISTORY</h3>
      {results.length === 0 ? (
        <p className="mt-3 text-sm text-[var(--dim)]">No battle has been decided yet — the first song to {voteGoal.toLocaleString()} votes in any category makes history here.</p>
      ) : (
        <ol className="mt-3 space-y-2">
          {results.map((r) => (
            <li key={r.id} className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-4 py-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                {r.outcome === "withdrawn" ? (
                  <p className="text-sm">
                    <span className="font-bold">{r.loserTitle}</span>
                    <span className="text-[var(--dim)]"> · {r.loserArtistName}</span>
                    <span className="mx-1.5 text-[var(--dim)]">was removed from the battle — matchup ended, no winner</span>
                  </p>
                ) : (
                  <p className="text-sm">
                    <Crown size={13} className="mr-1 inline text-[var(--accent)]" />
                    <span className="font-bold">{r.winnerTitle}</span>
                    <span className="text-[var(--dim)]"> · {r.winnerArtistName}</span>
                    <span className="mx-1.5 text-[var(--dim)]">beat</span>
                    <span className="font-semibold">{r.loserTitle}</span>
                    <span className="text-[var(--dim)]"> · {r.loserArtistName}</span>
                  </p>
                )}
                <span className="font-display shrink-0 text-sm">
                  {r.outcome === "withdrawn"
                    ? r.winnerTitle
                      ? `${r.winnerVotes.toLocaleString()} – ${r.loserVotes.toLocaleString()} votes in`
                      : `${r.loserVotes.toLocaleString()} votes in`
                    : `${r.winnerVotes.toLocaleString()} – ${r.loserVotes.toLocaleString()}`}
                </span>
              </div>
              <p className="mt-1 text-xs text-[var(--dim)]">
                {r.genre} · {new Date(r.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}
              </p>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
