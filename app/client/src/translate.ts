// Auto-translate for user messages (live chat, DMs, comments, community room).
//
// Every message auto-translates into the reader's chosen site language
// (see i18n.ts); the original stays one tap away in the UI. Results are
// cached per message + language for the life of the page, so the chat
// (~5s) and DM (~10s) polls never refetch a message that is already
// known — only newly-seen ids hit the server, batched into one
// translateMessages call (chunked at the server's 80-item limit).
//
// A null translatedBody from the server means "show the original
// untouched" (already in the reader's language, or not translatable);
// that answer is cached too, so those messages are never re-asked.

import { useEffect, useSyncExternalStore } from "react";
import { api } from "./api";
import { getLang, langVersion, subscribeLang, type Lang } from "./i18n";

export type MessageKind = "live_chat" | "dm" | "comment" | "community";

export interface TranslationEntry {
  sourceLang: string | null;
  translatedBody: string | null;
}

type CacheEntry =
  | TranslationEntry
  | { pending: true }
  | { failedAt: number };

// ---------------------------------------------------------------------------
// Preference store (mirrors the language store in i18n.ts).
// Default ON: only an explicit "0" in storage turns it off.
// ---------------------------------------------------------------------------

const STORAGE_KEY = "majik-auto-translate";

function initialAutoTranslate(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) !== "0";
  } catch {
    return true; // storage unavailable — default on
  }
}

let autoTranslate = initialAutoTranslate();
const prefListeners = new Set<() => void>();
let prefVersion = 0;

export function getAutoTranslate(): boolean {
  return autoTranslate;
}

export function setAutoTranslate(on: boolean): void {
  try {
    localStorage.setItem(STORAGE_KEY, on ? "1" : "0");
  } catch {
    // storage unavailable — preference still applies for this visit
  }
  if (autoTranslate === on) return;
  autoTranslate = on;
  if (!on) {
    // Drop anything queued but not yet sent; in-flight calls may still
    // land in the cache, but nothing new is fetched while off.
    queue.clear();
    if (flushTimer != null) {
      clearTimeout(flushTimer);
      flushTimer = null;
    }
  }
  prefVersion += 1;
  prefListeners.forEach((fn) => fn());
}

export function subscribeAutoTranslate(fn: () => void): () => void {
  prefListeners.add(fn);
  return () => prefListeners.delete(fn);
}

export function autoTranslateVersion(): number {
  return prefVersion;
}

// ---------------------------------------------------------------------------
// Translation cache + batched fetching.
// ---------------------------------------------------------------------------

const cache = new Map<string, CacheEntry>();
const cacheListeners = new Set<() => void>();
let cacheVersion = 0;

function notifyCache() {
  cacheVersion += 1;
  cacheListeners.forEach((fn) => fn());
}

function subscribeCache(fn: () => void): () => void {
  cacheListeners.add(fn);
  return () => cacheListeners.delete(fn);
}

function getCacheVersion(): number {
  return cacheVersion;
}

interface QueuedItem {
  kind: MessageKind;
  id: number;
  lang: Lang;
}

// Ids waiting for the next debounced flush, keyed like the cache so the
// same message is never queued twice.
const queue = new Map<string, QueuedItem>();
let flushTimer: ReturnType<typeof setTimeout> | null = null;

const DEBOUNCE_MS = 150;
const MAX_ITEMS_PER_CALL = 80;
const RETRY_AFTER_MS = 60_000;

function cacheKey(kind: MessageKind, id: number, lang: Lang): string {
  return `${kind}:${id}:${lang}`;
}

function scheduleFlush() {
  if (flushTimer != null) clearTimeout(flushTimer);
  flushTimer = setTimeout(() => {
    flushTimer = null;
    void flush();
  }, DEBOUNCE_MS);
}

function queueTranslation(kind: MessageKind, id: number, lang: Lang) {
  if (!autoTranslate) return;
  const key = cacheKey(kind, id, lang);
  const existing = cache.get(key);
  if (existing) {
    // Known result or already in flight: polling stays free. A failed
    // entry may be retried once it is old enough.
    if (!("failedAt" in existing)) return;
    if (Date.now() - existing.failedAt < RETRY_AFTER_MS) return;
  }
  if (queue.has(key)) return;
  queue.set(key, { kind, id, lang });
  scheduleFlush();
}

async function flush(): Promise<void> {
  if (!autoTranslate) {
    queue.clear();
    return;
  }
  const items = [...queue.values()];
  queue.clear();
  if (items.length === 0) return;

  // One call per target language (normally just the current one — a
  // language switch mid-debounce can leave two), chunked at 80 items.
  const byLang = new Map<Lang, QueuedItem[]>();
  for (const item of items) {
    const list = byLang.get(item.lang) ?? [];
    list.push(item);
    byLang.set(item.lang, list);
  }

  for (const [lang, langItems] of byLang) {
    for (let i = 0; i < langItems.length; i += MAX_ITEMS_PER_CALL) {
      const chunk = langItems.slice(i, i + MAX_ITEMS_PER_CALL);
      for (const item of chunk) {
        cache.set(cacheKey(item.kind, item.id, lang), { pending: true });
      }
      try {
        const { translations } = await api.translateMessages({
          targetLang: lang,
          items: chunk.map((item) => ({ kind: item.kind, id: item.id })),
        });
        const answered = new Set<string>();
        for (const result of translations) {
          const key = `${result.kind}:${result.id}:${lang}`;
          answered.add(key);
          cache.set(key, {
            sourceLang: result.sourceLang,
            translatedBody: result.translatedBody,
          });
        }
        // Anything the server didn't answer for counts as failed, so it
        // can be retried later instead of spinning as pending forever.
        for (const item of chunk) {
          const key = cacheKey(item.kind, item.id, lang);
          if (!answered.has(key)) cache.set(key, { failedAt: Date.now() });
        }
      } catch {
        const failedAt = Date.now();
        for (const item of chunk) {
          cache.set(cacheKey(item.kind, item.id, lang), { failedAt });
        }
      }
      notifyCache();
    }
  }
}

/**
 * Translation for one message in the reader's current language, or
 * undefined while it is unknown / pending / failed / auto-translate is
 * off (callers show the original body in all of those cases).
 *
 * Called per message component. Queueing is a side effect, so it runs
 * in useEffect after every render: known ids are a cheap map lookup,
 * and a failed entry gets re-queued by the next poll render once its
 * 60s retry window has passed.
 */
export function useMessageTranslation(
  kind: MessageKind,
  id: number,
): TranslationEntry | undefined {
  useSyncExternalStore(subscribeAutoTranslate, autoTranslateVersion);
  useSyncExternalStore(subscribeLang, langVersion);
  useSyncExternalStore(subscribeCache, getCacheVersion);

  const lang = getLang();
  const enabled = autoTranslate;

  useEffect(() => {
    if (enabled) queueTranslation(kind, id, lang);
  });

  if (!enabled) return undefined;
  const entry = cache.get(cacheKey(kind, id, lang));
  if (!entry || "pending" in entry || "failedAt" in entry) return undefined;
  return entry;
}
