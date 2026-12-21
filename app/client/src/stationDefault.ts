// The one default-station rule for Submit and Boost (White,
// 2026-12-21). Both panels used to fall back to "the first host who
// isn't you", which landed everyone on whichever host sorted first
// (CRYPYO QUEEN) no matter whose profile they were standing on.
// The rule now: the station the page context implies wins — the
// artist whose profile/track you're looking at, when they host —
// then the founder's station as the platform default, and only then
// the first station in the list. Never an arbitrary other host.
export function defaultStationHost<T extends { id: number; isFounder: boolean }>(
  hosts: readonly T[],
  contextArtistId?: number | null,
): T | null {
  if (contextArtistId != null) {
    const context = hosts.find((h) => h.id === contextArtistId);
    if (context) return context;
  }
  return hosts.find((h) => h.isFounder) ?? hosts[0] ?? null;
}
