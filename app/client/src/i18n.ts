// Multi-language support for The Majik Room.
//
// English is the source language: UI strings in App.tsx are wrapped in
// tr("English text") (exported here as `t`, aliased to `tr` in App.tsx
// because `t` is already used for track variables there). The English
// string itself is the dictionary key, so a missing translation falls
// back to English — never blank. Dictionaries for es/pt/fr/de live in
// ./locales/<lang>.ts and are lazy-loaded only when that language is
// active, so English visitors download none of them.
//
// Artist names, song titles, bios, chat and DM content are user content
// and are never passed through tr() — they stay exactly as written.

export type Lang = "en" | "es" | "pt" | "fr" | "de";

export const LANGUAGES: { code: Lang; label: string; locale: string }[] = [
  { code: "en", label: "English", locale: "en-US" },
  { code: "es", label: "Español", locale: "es-ES" },
  { code: "pt", label: "Português", locale: "pt-BR" },
  { code: "fr", label: "Français", locale: "fr-FR" },
  { code: "de", label: "Deutsch", locale: "de-DE" },
];

const STORAGE_KEY = "majik-lang";

function isLang(value: string | null | undefined): value is Lang {
  return value === "en" || value === "es" || value === "pt" || value === "fr" || value === "de";
}

/** Map a browser language tag ("es-MX", "pt", "de-AT"…) to a supported language. */
export function detectLang(tag?: string | null): Lang {
  const raw = (tag ?? (typeof navigator !== "undefined" ? navigator.language : "") ?? "").toLowerCase();
  const base = raw.split("-")[0];
  return isLang(base) ? base : "en";
}

function initialLang(): Lang {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (isLang(saved)) return saved;
  } catch {
    // storage unavailable — fall through to detection
  }
  return detectLang();
}

let current: Lang = initialLang();
let dict: Record<string, string> | null = null;
let patterns: { re: RegExp; template: string }[] = [];
const listeners = new Set<() => void>();
let version = 0;

function notify() {
  version += 1;
  listeners.forEach((fn) => fn());
}

export function subscribeLang(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function langVersion(): number {
  return version;
}

export function getLang(): Lang {
  return current;
}

export function currentLocale(): string {
  return LANGUAGES.find((l) => l.code === current)?.locale ?? "en-US";
}

function buildPatterns(d: Record<string, string>) {
  patterns = [];
  for (const key of Object.keys(d)) {
    if (!key.includes("{")) continue;
    const escaped = key.replace(/[.*+?^$()|[\]\\{}]/g, "\\$&");
    const re = new RegExp("^" + escaped.replace(/\\\{[a-z]\\}/g, "(.+?)") + "$");
    patterns.push({ re, template: d[key] ?? key });
  }
}

async function loadDict(lang: Lang): Promise<Record<string, string> | null> {
  if (lang === "en") return null;
  try {
    const mod =
      lang === "es" ? await import("./locales/es")
      : lang === "pt" ? await import("./locales/pt")
      : lang === "fr" ? await import("./locales/fr")
      : await import("./locales/de");
    return mod.default as Record<string, string>;
  } catch {
    return null; // dictionary failed to load — English fallback everywhere
  }
}

export async function setLang(lang: Lang): Promise<void> {
  current = lang;
  try {
    localStorage.setItem(STORAGE_KEY, lang);
  } catch {
    // storage unavailable — language still applies for this visit
  }
  if (typeof document !== "undefined") document.documentElement.lang = lang;
  dict = await loadDict(lang);
  patterns = [];
  if (dict) buildPatterns(dict);
  notify();
}

/** Load the initially detected/saved language (call once on app start). */
export function initLang(): void {
  if (current !== "en") void setLang(current);
  else if (typeof document !== "undefined") document.documentElement.lang = "en";
}

/**
 * Translate an English UI string. `vars` fills {a}/{b}/… placeholders.
 * Unknown strings (including server messages with interpolated values
 * that match a dictionary template) fall back gracefully: exact key,
 * then template pattern, then the English source itself.
 */
export function t(source: string, vars?: Record<string, string | number | null | undefined>): string {
  let out = source;
  if (dict) {
    const hit = dict[source];
    if (hit != null) {
      out = hit;
    } else if (!vars && patterns.length > 0) {
      for (const p of patterns) {
        const m = p.re.exec(source);
        if (m) {
          out = p.template;
          m.slice(1).forEach((value, i) => {
            out = out.split(`{${String.fromCharCode(97 + i)}}`).join(value);
          });
          break;
        }
      }
    }
  }
  if (vars) {
    for (const [name, value] of Object.entries(vars)) {
      out = out.split(`{${name}}`).join(String(value ?? ""));
    }
  }
  return out;
}
