// Shareable URLs + browser-history routing for The Majik Room.
//
// URL scheme (the server serves index.html for every path, so any of
// these can be pasted cold into a fresh browser):
//   /                          Home
//   /?tab=artists|live|community|battles|library|messages|profile
//   /?tab=live&session=<id>    tuned in to that live station
//   /artist/<slug>             an artist profile (slug from their name;
//                              /artist/<id> also works, and the id is
//                              used whenever a slug would be ambiguous)
//   /track/<id>                the track's artist profile, Songs open,
//                              that track highlighted (never autoplay)
//   /live/<slug>               a Host Premium host's named station link:
//                              the Live tab, tuned in if that station is
//                              on air, its directory card if it is not;
//                              an unknown or lapsed name lands on Home
//   /forgot-password           ask for a password reset link
//   /reset-password?token=…    set a new password from the emailed link
//
// Pure functions only — App.tsx owns the history/state wiring, and this
// file can be exercised on its own in a script.

export type AppTab =
  | "listen"
  | "artists"
  | "library"
  | "profile"
  | "battles"
  | "community"
  | "live"
  | "messages";

export type Route =
  | { kind: "tab"; tab: AppTab; sessionId: number | null }
  | { kind: "artist"; ref: string }
  | { kind: "track"; trackId: number }
  | { kind: "station"; slug: string }
  | { kind: "forgot-password" }
  | { kind: "reset-password"; token: string | null };

const TAB_NAMES: readonly string[] = [
  "listen",
  "artists",
  "library",
  "profile",
  "battles",
  "community",
  "live",
  "messages",
];

/** Lowercase, accent-free text for slugs and search matching. */
export function foldText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
}

/** "White Majik" -> "white-majik"; "Crazycool411" -> "crazycool411". */
export function artistSlug(name: string): string {
  const slug = foldText(name)
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || "artist";
}

/**
 * The shareable path for a profile. The slug is used only when it names
 * exactly this artist: a purely numeric slug could be read as another
 * artist's id, and a slug shared by two artists is ambiguous — in both
 * cases the numeric id wins.
 */
export function artistPath(
  artist: { id: number; name: string },
  artists: readonly { id: number; name: string }[],
): string {
  const slug = artistSlug(artist.name);
  const ambiguous =
    /^\d+$/.test(slug) ||
    artists.some((a) => a.id !== artist.id && artistSlug(a.name) === slug);
  return `/artist/${ambiguous ? artist.id : slug}`;
}

export function trackPath(trackId: number): string {
  return `/track/${trackId}`;
}

/** A Host Premium host's named station link: /live/<slug>. */
export function stationPath(slug: string): string {
  return `/live/${encodeURIComponent(slug)}`;
}

export function forgotPasswordPath(): string {
  return "/forgot-password";
}

export function resetPasswordPath(token: string | null): string {
  return token ? `/reset-password?token=${encodeURIComponent(token)}` : "/reset-password";
}

export function tabPath(tab: AppTab, sessionId: number | null = null): string {
  if (tab === "listen") return "/";
  if (tab === "live" && sessionId != null) return `/?tab=live&session=${sessionId}`;
  return `/?tab=${tab}`;
}

/** Parse a location into a route. Anything unknown lands on Home. */
export function parseRoute(pathname: string, search: string): Route {
  const segments = pathname.split("/").filter((s) => s.length > 0);
  if (segments.length === 2 && segments[0] === "artist") {
    let ref = segments[1] ?? "";
    try {
      ref = decodeURIComponent(ref);
    } catch {
      // malformed escape — keep the raw segment; it simply won't resolve
    }
    if (ref) return { kind: "artist", ref };
  }
  if (segments.length === 2 && segments[0] === "track" && /^\d+$/.test(segments[1] ?? "")) {
    return { kind: "track", trackId: Number(segments[1]) };
  }
  if (segments.length === 2 && segments[0] === "live") {
    let slug = segments[1] ?? "";
    try {
      slug = decodeURIComponent(slug);
    } catch {
      // malformed escape — keep the raw segment; it simply won't resolve
    }
    if (slug) return { kind: "station", slug: slug.toLowerCase() };
  }
  if (segments.length === 1 && segments[0] === "forgot-password") {
    return { kind: "forgot-password" };
  }
  if (segments.length === 1 && segments[0] === "reset-password") {
    const token = new URLSearchParams(search).get("token");
    return { kind: "reset-password", token: token && token.length > 0 ? token : null };
  }
  if (segments.length === 0 || (segments.length === 1 && segments[0] === "index.html")) {
    const params = new URLSearchParams(search);
    const tab = params.get("tab") ?? "";
    if (TAB_NAMES.includes(tab)) {
      const sessionRaw = params.get("session") ?? "";
      const sessionId =
        tab === "live" && /^\d+$/.test(sessionRaw) ? Number(sessionRaw) : null;
      return { kind: "tab", tab: tab as AppTab, sessionId };
    }
  }
  return { kind: "tab", tab: "listen", sessionId: null };
}

/**
 * Resolve an /artist/<ref> reference: a numeric ref is an id and always
 * wins; otherwise the ref is a slug matched against artist names (the
 * lowest id wins if two names slugify alike — generated links avoid
 * that case by using the id, see artistPath).
 */
export function resolveArtistRef<T extends { id: number; name: string }>(
  ref: string,
  artists: readonly T[],
): T | null {
  if (/^\d+$/.test(ref)) {
    return artists.find((a) => a.id === Number(ref)) ?? null;
  }
  const slug = artistSlug(ref);
  const matches = artists
    .filter((a) => artistSlug(a.name) === slug)
    .sort((a, b) => a.id - b.id);
  return matches[0] ?? null;
}
