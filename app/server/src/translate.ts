// Auto-translate engine for chat, DMs and comments (White's order,
// 2026-12-15): artists talk across the platform's five languages and each
// reader sees messages in their own. This module is only the engine —
// language detection plus a provider chain. Caching, privacy and rate
// limits live in the `translateMessages` action (actions.ts), because
// chat polls every few seconds and the cache is what keeps this cheap.
//
// Providers are free/keyless endpoints tried in order; any failure (quota,
// captcha, timeout, junk response) falls through to the next, and if all
// fail the caller shows the original message untouched. Nothing here ever
// throws.

export type Lang = "en" | "es" | "pt" | "fr" | "de";

export const LANGS: readonly Lang[] = ["en", "es", "pt", "fr", "de"];

function isLang(value: unknown): value is Lang {
  return typeof value === "string" && (LANGS as readonly string[]).includes(value);
}

/** True when the text has at least one letter worth translating. Emoji,
 * numbers, punctuation and bare URLs return false — show them as-is. */
export function hasLetters(text: string): boolean {
  return /\p{L}/u.test(text.replace(/https?:\/\/\S+/gi, " "));
}

// ---------------------------------------------------------------------------
// Language detection: stopword / common-chat-word scoring plus diacritic
// and apostrophe signals, for the platform's five languages only. Words
// shared between languages (de, que, a, super…) score for each of them at
// reduced weight, so a distinctive word always beats a shared one.
// Returns null when unsure — very short text, no letters, or a near tie —
// and the provider chain then auto-detects instead.
// ---------------------------------------------------------------------------

const WORDS: Record<Lang, readonly string[]> = {
  en: [
    "the", "and", "you", "your", "yours", "with", "this", "that", "what",
    "when", "where", "how", "why", "who", "are", "was", "were", "have",
    "has", "had", "will", "would", "can", "could", "should", "just",
    "like", "love", "loved", "thank", "thanks", "hello", "hey", "hi",
    "yeah", "yes", "bro", "man", "song", "songs", "music", "beat",
    "fire", "great", "good", "amazing", "awesome", "beautiful", "nice",
    "welcome", "please", "sorry", "from", "for", "not", "but", "all",
    "one", "out", "now", "get", "got", "let", "lets", "make", "made",
    "keep", "going", "work", "hard", "family", "home", "listen",
    "check", "new", "more", "much", "very", "really", "here", "there",
    "they", "them", "then", "than", "into", "over", "about", "because",
    "if", "so", "me", "my", "we", "our", "it", "is", "in", "on", "to",
    "of", "a", "an", "i", "am", "do", "did", "dont", "cant", "wont",
    "im", "ive", "thats", "whats", "gonna", "wanna", "lol", "wow",
    "congratulations", "congrats", "no", "plus", "son", "blessed", "respect", "support",
    "artist", "artists", "live", "tonight", "today", "tomorrow",
  ],
  es: [
    "el", "la", "los", "las", "un", "una", "unos", "unas", "de", "del",
    "en", "y", "que", "es", "por", "para", "con", "sin", "como", "pero",
    "más", "muy", "gracias", "hola", "buenas", "buenos", "días", "noches",
    "amigo", "amiga", "amigos", "hermano", "hermana", "familia", "casa",
    "música", "canción", "canciones", "tema", "ritmo", "fuego", "amor",
    "quiero", "quieres", "tengo", "tienes", "estoy", "estás", "está",
    "estamos", "soy", "eres", "somos", "son", "fue", "ser", "estar",
    "hacer", "hace", "puedo", "puedes", "vamos", "voy", "vas", "va",
    "bien", "mal", "bueno", "buena", "genial", "increíble", "hermoso",
    "hermosa", "feliz", "felicidades", "bienvenido", "bienvenida",
    "porque", "cuando", "donde", "dónde", "cómo", "qué", "quién",
    "esto", "eso", "este", "esta", "ese", "esa", "mi", "tu", "su",
    "me", "te", "se", "nos", "lo", "le", "les", "ya", "sí", "no",
    "también", "siempre", "si", "nunca", "hoy", "mañana", "ayer", "ahora",
    "aquí", "allí", "todo", "toda", "todos", "nada", "algo", "mucho",
    "poco", "otro", "otra", "mismo", "cada", "desde", "hasta", "sobre",
    "entre", "después", "antes", "escucha", "escuchar", "nuevo",
    "nueva", "gran", "grande", "mejor", "verdad", "corazón", "vida",
    "dios", "bendiciones", "respeto", "apoyo", "artista", "artistas",
    "enhorabuena", "saludos", "abrazo", "fuerte", "sigue", "adelante",
  ],
  pt: [
    "o", "a", "os", "as", "um", "uma", "uns", "umas", "de", "do", "da",
    "dos", "das", "em", "no", "na", "nos", "nas", "e", "que", "é", "por",
    "para", "com", "sem", "como", "mas", "mais", "muito", "obrigado",
    "obrigada", "olá", "oi", "bom", "boa", "dia", "noite", "amigo",
    "amiga", "amigos", "irmão", "irmã", "família", "casa", "música",
    "canção", "canções", "tema", "ritmo", "fogo", "amor", "quero",
    "queres", "tenho", "tens", "estou", "estás", "está", "estamos",
    "sou", "és", "somos", "são", "foi", "ser", "estar", "fazer", "faz",
    "posso", "podes", "vamos", "vou", "vais", "vai", "bem", "mal",
    "genial", "incrível", "lindo", "linda", "feliz", "parabéns",
    "bem-vindo", "bem-vinda", "porque", "quando", "onde", "como",
    "o", "que", "quem", "isto", "isso", "este", "esta", "esse", "essa",
    "meu", "minha", "teu", "tua", "seu", "sua", "me", "te", "se",
    "lhe", "já", "sim", "não", "também", "sempre", "nunca", "hoje",
    "amanhã", "ontem", "agora", "aqui", "ali", "tudo", "toda", "todos",
    "nada", "algo", "muito", "pouco", "outro", "outra", "mesmo",
    "cada", "desde", "até", "sobre", "entre", "depois", "antes",
    "ouve", "ouvir", "novo", "nova", "grande", "melhor", "verdade",
    "coração", "vida", "deus", "bênçãos", "respeito", "apoio",
    "artista", "artistas", "saudações", "abraço", "forte", "continua",
    "valeu", "beleza", "demais", "gente", "você", "vocês",
    "ele", "ela", "eles", "elas", "nós", "eu", "tu",
  ],
  fr: [
    "le", "la", "les", "un", "une", "des", "de", "du", "au", "aux",
    "en", "et", "que", "qui", "est", "par", "pour", "avec", "sans",
    "comme", "mais", "plus", "très", "merci", "bonjour", "salut",
    "bonsoir", "bonne", "nuit", "ami", "amie", "amis", "frère", "sœur",
    "famille", "maison", "musique", "chanson", "chansons", "morceau",
    "rythme", "feu", "amour", "je", "tu", "il", "elle", "nous", "vous",
    "ils", "elles", "veux", "veut", "voulons", "ai", "as", "a", "avons",
    "avez", "ont", "suis", "es", "sommes", "êtes", "sont", "être",
    "avoir", "faire", "fait", "peux", "peut", "pouvons", "allons",
    "vais", "vas", "va", "bien", "mal", "bon", "bonne", "génial",
    "incroyable", "beau", "belle", "heureux", "félicitations",
    "bienvenue", "parce", "quand", "où", "comment", "quoi", "pourquoi",
    "ce", "cet", "cette", "ces", "mon", "ma", "mes", "ton", "ta", "tes",
    "son", "sa", "ses", "me", "te", "se", "lui", "leur", "déjà", "oui",
    "non", "aussi", "toujours", "jamais", "aujourd'hui", "demain",
    "hier", "maintenant", "ici", "là", "tout", "toute", "tous", "rien",
    "quelque", "beaucoup", "peu", "autre", "même", "chaque", "depuis",
    "jusqu'à", "sur", "entre", "après", "avant", "écoute", "écouter",
    "nouveau", "nouvelle", "grand", "grande", "meilleur", "vérité",
    "cœur", "vie", "dieu", "bénédictions", "respect", "soutien",
    "artiste", "artistes", "bravo", "super", "magnifique", "formidable",
    "content", "contente", "plaisir", "beaucoup", "trop", "vraiment",
    "alors", "donc", "chez", "dans", "on", "voici", "voilà",
  ],
  de: [
    "der", "die", "das", "den", "dem", "des", "ein", "eine", "einen",
    "einem", "einer", "und", "ist", "sind", "war", "waren", "in", "im",
    "am", "an", "auf", "für", "mit", "ohne", "wie", "aber", "mehr",
    "sehr", "danke", "hallo", "guten", "morgen", "abend", "nacht",
    "freund", "freundin", "freunde", "bruder", "schwester", "familie",
    "haus", "musik", "lied", "lieder", "song", "rhythmus", "feuer",
    "liebe", "ich", "du", "er", "sie", "es", "wir", "ihr", "will",
    "willst", "wollen", "habe", "hast", "hat", "haben", "bin", "bist",
    "seid", "sein", "haben", "machen", "macht", "kann", "kannst",
    "können", "gehen", "gehe", "gehst", "geht", "gut", "schlecht",
    "toll", "unglaublich", "schön", "glücklich", "glückwunsch",
    "willkommen", "weil", "wenn", "wo", "wie", "was", "warum", "wer",
    "dies", "das", "mein", "meine", "dein", "deine", "sein", "seine",
    "mir", "mich", "dir", "dich", "sich", "ihm", "ihn", "schon", "ja",
    "nein", "auch", "immer", "nie", "heute", "morgen", "gestern",
    "jetzt", "hier", "dort", "alles", "alle", "nichts", "etwas",
    "viel", "wenig", "andere", "gleiche", "jede", "seit", "bis",
    "über", "zwischen", "nach", "vor", "höre", "hören", "neu", "neue",
    "groß", "große", "beste", "wahrheit", "herz", "leben", "gott",
    "segen", "respekt", "unterstützung", "künstler", "künstlerin",
    "stark", "weiter", "super", "klasse", "wunderbar", "fantastisch",
    "wirklich", "also", "doch", "was", "man", "noch", "nur", "so", "zu", "von",
    "vom", "bei", "aus", "als", "auch", "nicht", "kein", "keine",
  ],
};

// word -> languages it belongs to (built once; shared words weigh less)
const WORD_LANGS = new Map<string, Lang[]>();
for (const lang of LANGS) {
  for (const word of new Set(WORDS[lang])) {
    const list = WORD_LANGS.get(word) ?? [];
    list.push(lang);
    WORD_LANGS.set(word, list);
  }
}

// Diacritic signals: [pattern, language, weight per hit (capped)].
const DIACRITICS: ReadonlyArray<readonly [RegExp, Lang, number]> = [
  [/[ñ¡¿]/g, "es", 3],
  [/[ãõ]/g, "pt", 3],
  [/ß/g, "de", 3],
  [/[äöü]/g, "de", 2],
  [/[èëïÿœæ]/g, "fr", 3],
  [/à/g, "fr", 2],
  [/à/g, "pt", 1],
  [/ê/g, "fr", 1.5],
  [/ê/g, "pt", 1.5],
  [/ç/g, "pt", 1.5],
  [/ç/g, "fr", 1],
  [/[áíóú]/g, "es", 1.5],
  [/[áíóú]/g, "pt", 0.5],
  [/é/g, "fr", 1],
  [/é/g, "es", 1],
  [/é/g, "pt", 1],
  [/â/g, "fr", 1.5],
  [/â/g, "pt", 1],
  [/î/g, "fr", 2],
  [/ô/g, "fr", 1.5],
  [/ô/g, "pt", 1],
  [/û/g, "fr", 2],
  [/ù/g, "fr", 2],
];

export function detectLang(text: string): Lang | null {
  const cleaned = text
    .replace(/https?:\/\/\S+/gi, " ")
    .replace(/@\S+/g, " ")
    .toLowerCase();
  if (!/\p{L}/u.test(cleaned)) return null;

  const scores: Record<Lang, number> = { en: 0, es: 0, pt: 0, fr: 0, de: 0 };

  // Word scoring. Apostrophes stay inside tokens so French l'/d' and
  // English don't/can't survive; a token that misses is retried without
  // its apostrophes (dont, cant are in the English list).
  const tokens = cleaned.match(/[\p{L}]+(?:['’][\p{L}]+)*/gu) ?? [];
  for (const token of tokens) {
    const langs = WORD_LANGS.get(token) ?? WORD_LANGS.get(token.replace(/['’]/g, ""));
    if (langs) {
      const weight = 2 / langs.length;
      for (const lang of langs) scores[lang] += weight;
    }
    // French elisions: l'artiste, d'accord, j'aime, qu'il…
    if (/^(?:l|d|j|n|s|c|m|t|qu)['’]/.test(token)) scores.fr += 3;
    // English contractions: don't, we're, I've, that's…
    if (/['’](?:t|re|ve|ll|s|d|m)$/.test(token) && !/^(?:l|d|j|n|s|c|m|t|qu)['’]/.test(token)) {
      scores.en += 2;
    }
  }

  for (const [pattern, lang, weight] of DIACRITICS) {
    const hits = cleaned.match(pattern)?.length ?? 0;
    if (hits > 0) scores[lang] += weight * Math.min(hits, 3);
  }

  let best: Lang | null = null;
  let bestScore = 0;
  let secondScore = 0;
  for (const lang of LANGS) {
    if (scores[lang] > bestScore) {
      secondScore = bestScore;
      bestScore = scores[lang];
      best = lang;
    } else if (scores[lang] > secondScore) {
      secondScore = scores[lang];
    }
  }
  // Unsure: nothing scored (very short / unknown words) or a near tie.
  if (!best || bestScore < 2 || bestScore - secondScore < 1) return null;
  return best;
}

// ---------------------------------------------------------------------------
// Provider chain. Each provider gets ~6s; any failure falls through.
// Returns null when every provider fails — the caller shows the original.
//
// Test hook: with TRANSLATE_STUB=1 in the environment, translateText
// returns a deterministic fake (`[target] original`, source = the given
// source or "fr") so the action/cache/privacy wiring can be exercised
// without burning provider quota. Never set it in production.
// ---------------------------------------------------------------------------

const PROVIDER_TIMEOUT_MS = 6_000;

async function fetchWithTimeout(url: string, init?: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PROVIDER_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

type TranslateResult = { sourceLang: Lang; translated: string };

// MyMemory: free, needs a known source language. The `de` email lifts the
// anonymous quota; it is a generic app identifier, never a personal email
// (override with MYMEMORY_EMAIL). Quota exhaustion comes back as HTTP 200
// with a "MYMEMORY WARNING" string in translatedText — reject that.
// MyMemory caps q at 500 bytes, so long messages skip straight past it.
async function viaMyMemory(text: string, source: Lang, target: Lang): Promise<TranslateResult | null> {
  if (new TextEncoder().encode(text).length > 480) return null;
  const email = process.env.MYMEMORY_EMAIL || "app@themajikroom.com";
  const url =
    `https://api.mymemory.translated.net/get?q=${encodeURIComponent(text)}` +
    `&langpair=${source}|${target}&de=${encodeURIComponent(email)}`;
  const res = await fetchWithTimeout(url);
  if (!res.ok) return null;
  const data: unknown = await res.json();
  if (typeof data !== "object" || data === null) return null;
  const record = data as Record<string, unknown>;
  if (String(record.responseStatus) !== "200") return null;
  const responseData = record.responseData as Record<string, unknown> | undefined;
  const translated = responseData?.translatedText;
  if (typeof translated !== "string" || translated.trim() === "") return null;
  if (translated.includes("MYMEMORY WARNING")) return null;
  return { sourceLang: source, translated };
}

// Google translate_a (gtx client): keyless, auto-detects. The response is
// a JSON array — [0] is the segment list, [2] the detected language.
// Captcha/block pages come back as HTML and fail JSON parsing.
async function viaGoogle(text: string, source: Lang | null, target: Lang): Promise<TranslateResult | null> {
  const url =
    `https://translate.googleapis.com/translate_a/single?client=gtx` +
    `&sl=${source ?? "auto"}&tl=${target}&dt=t&q=${encodeURIComponent(text)}`;
  const res = await fetchWithTimeout(url);
  if (!res.ok) return null;
  const data: unknown = await res.json();
  if (!Array.isArray(data) || !Array.isArray(data[0])) return null;
  let translated = "";
  for (const segment of data[0] as unknown[]) {
    if (Array.isArray(segment) && typeof segment[0] === "string") {
      translated += segment[0];
    }
  }
  if (translated.trim() === "") return null;
  return settleDetected(translated, text, data[2], source, target);
}

// LibreTranslate: only when the operator points LIBRETRANSLATE_URL at an
// instance (self-hosted or keyed); the public one needs an API key now.
async function viaLibre(text: string, source: Lang | null, target: Lang): Promise<TranslateResult | null> {
  const base = process.env.LIBRETRANSLATE_URL;
  if (!base) return null;
  const body: Record<string, string> = {
    q: text,
    source: source ?? "auto",
    target,
    format: "text",
  };
  if (process.env.LIBRETRANSLATE_API_KEY) body.api_key = process.env.LIBRETRANSLATE_API_KEY;
  const res = await fetchWithTimeout(`${base.replace(/\/+$/, "")}/translate`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) return null;
  const data: unknown = await res.json();
  if (typeof data !== "object" || data === null) return null;
  const record = data as Record<string, unknown>;
  const translated = record.translatedText;
  if (typeof translated !== "string" || translated.trim() === "") return null;
  const detected = record.detectedLanguage as Record<string, unknown> | undefined;
  return settleDetected(translated, text, detected?.language, source, target);
}

// Shared rule for auto-detecting providers: sourceLang returned must be
// one of the five. Detected == target means the message was already in
// the reader's language — hand back the original so the caller caches a
// same-language row. Detected outside the five: trust the heuristic
// source if we had one, otherwise don't guess (null → next provider).
function settleDetected(
  translated: string,
  original: string,
  detected: unknown,
  source: Lang | null,
  target: Lang,
): TranslateResult | null {
  if (detected === target) return { sourceLang: target, translated: original };
  if (isLang(detected)) return { sourceLang: detected, translated };
  if (source) return { sourceLang: source, translated };
  return null;
}

export async function translateText(
  text: string,
  source: Lang | null,
  target: Lang,
): Promise<TranslateResult | null> {
  if (process.env.TRANSLATE_STUB === "1") {
    return { sourceLang: source ?? "fr", translated: `[${target}] ${text}` };
  }
  if (source === target) return { sourceLang: target, translated: text };

  const providers: Array<() => Promise<TranslateResult | null>> = [];
  if (source) providers.push(() => viaMyMemory(text, source, target));
  providers.push(() => viaGoogle(text, source, target));
  providers.push(() => viaLibre(text, source, target));

  for (const provider of providers) {
    try {
      const result = await provider();
      if (result) return result;
    } catch {
      // Timeout, network error, non-JSON body — try the next provider.
    }
  }
  return null;
}
