// PRD N9: suggest onboarding answers from a website, a file or the owner's
// voice. Plain code, no AI: it reads the title, the description and the
// first real sentences. Every suggestion is shown first; nothing is used
// until the owner says so.

import { CURRENCIES, detectPack } from "./onboarding";
import type { Profile, SiteText } from "./types";

export interface Suggestion {
  name?: string;
  sentence?: string;
  language?: Profile["language"];
  currency?: string;
  /** Where the suggestion came from, shown to the owner. */
  source: string;
}

const MAX_SENTENCE = 280;

/** Country endings and the currency people there usually charge in. */
const TLD_CURRENCY: Record<string, string> = {
  tn: "TND",
  ma: "MAD",
  ch: "CHF",
  ca: "CAD",
  uk: "GBP",
  us: "USD",
  fr: "EUR",
  be: "EUR",
  de: "EUR",
  es: "EUR",
  it: "EUR",
  nl: "EUR",
  pt: "EUR",
  ie: "EUR",
  lu: "EUR",
};

/** Title separators: "Atelier Lina | Céramiques" → "Atelier Lina". */
export function nameFromTitle(title: string): string {
  const first = title.split(/\s[|–—·:-]\s|\s\|\s?/)[0]?.trim() ?? "";
  const generic = /^(home|accueil|welcome|bienvenue|index)$/i;
  return first.length >= 2 && first.length <= 60 && !generic.test(first) ? first : "";
}

/** The first one or two sentences that read like a description of the business. */
export function sentenceFrom(text: string): string {
  const lines = text
    .split(/\n+/)
    .map((l) => l.trim())
    .filter((l) => l.length >= 25 && /\s/.test(l) && !/cookie|javascript|©|copyright|all rights|tous droits/i.test(l));
  for (const line of lines) {
    const sentences = line.match(/[^.!?]+[.!?]?/g) ?? [line];
    let out = "";
    for (const s of sentences) {
      const next = (out + " " + s.trim()).trim();
      if (next.length > MAX_SENTENCE) break;
      out = next;
      if (out.length >= 60) break;
    }
    if (out.length >= 25) return out;
  }
  return "";
}

export function currencyFromUrl(url: string): string | undefined {
  const host = url.replace(/^[a-z]+:\/\//i, "").split(/[/?#:]/)[0]?.toLowerCase() ?? "";
  const tld = host.split(".").pop() ?? "";
  const c = TLD_CURRENCY[tld];
  return c && CURRENCIES.includes(c) ? c : undefined;
}

export function languageOf(code: string, text: string): Profile["language"] | undefined {
  const c = code.toLowerCase();
  if (c === "fr" || c === "en" || c === "ar") return c;
  if (!text) return undefined;
  // Mostly Arabic letters: Arabic.
  const arabic = (text.match(/[\u0600-\u06FF]/g) ?? []).length;
  if (arabic > 20 && arabic > text.replace(/\s/g, "").length / 2) return "ar";
  const words = text.toLowerCase().split(/[^a-zàâçéèêëîïôûùüÿœ]+/);
  const fr = words.filter((w) => ["le", "la", "les", "des", "nous", "et", "pour", "avec", "est", "une"].includes(w)).length;
  const en = words.filter((w) => ["the", "and", "we", "for", "with", "is", "our", "you", "a", "of"].includes(w)).length;
  if (fr + en < 4) return undefined;
  return fr > en ? "fr" : "en";
}

export function fromSite(site: SiteText): Suggestion {
  const name = nameFromTitle(site.siteName) || nameFromTitle(site.title);
  const desc = site.description.length >= 25 ? site.description.slice(0, MAX_SENTENCE) : "";
  const sentence = desc || sentenceFrom(site.text);
  return clean({
    name,
    sentence,
    language: languageOf(site.language, `${site.description} ${site.text}`),
    currency: currencyFromUrl(site.url),
    source: site.url,
  });
}

/** A text the owner gave: a file (about page, business plan) or their spoken words. */
export function fromText(text: string, source: string): Suggestion {
  const firstLine = text.split(/\n/).map((l) => l.replace(/^#+\s*/, "").trim()).find(Boolean) ?? "";
  // A short first line without a full stop is usually a heading with the name.
  const name = firstLine.length <= 60 && !/[.!?]$/.test(firstLine) && text.includes("\n") ? nameFromTitle(firstLine) : "";
  const sentence = sentenceFrom(name ? text.slice(text.indexOf("\n")) : text) || (text.trim().length >= 3 ? text.trim().slice(0, MAX_SENTENCE) : "");
  return clean({ name, sentence, language: languageOf("", text), source });
}

function clean(s: Suggestion): Suggestion {
  const out: Suggestion = { source: s.source };
  if (s.name) out.name = s.name;
  if (s.sentence) out.sentence = s.sentence;
  if (s.language) out.language = s.language;
  if (s.currency) out.currency = s.currency;
  return out;
}

/** What the owner accepted, as a profile change. */
export function applySuggestion(s: Suggestion, keep: Partial<Record<"name" | "sentence" | "language" | "currency", boolean>>): Partial<Profile> {
  const patch: Partial<Profile> = {};
  if (keep.name && s.name) patch.name = s.name;
  if (keep.sentence && s.sentence) {
    patch.sentence = s.sentence;
    patch.pack = detectPack(s.sentence);
  }
  if (keep.language && s.language) patch.language = s.language;
  if (keep.currency && s.currency) patch.currency = s.currency;
  return patch;
}

/** Files the reader understands; others are refused before they are read. */
export const TEXT_FILE = /\.(txt|md|markdown|csv|html?|json)$/i;
export const MAX_FILE = 512 * 1024;
