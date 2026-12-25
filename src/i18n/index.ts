// Interface language (PRD 9: English and French at launch, Arabic after).
//
// Every visible string is written in English inside t("…") and looked up in
// the dictionary of the chosen language. A test (i18n.test.ts) fails the
// build if a t() string has no French entry, so no screen is half translated.
// Arabic is in beta: a string without an Arabic entry shows in English, and
// the same test reports how much is translated.

import { ar } from "./ar";
import { fr } from "./fr";

export type Lang = "en" | "fr" | "ar";

/** The languages, each named in itself. */
export const LANGS: { id: Lang; name: string; code: string; english: string }[] = [
  { id: "en", name: "English", code: "EN", english: "English" },
  { id: "fr", name: "Français", code: "FR", english: "French" },
  { id: "ar", name: "العربية", code: "ع", english: "Arabic" },
];

/** The language's name in English, as written in the Company Brief for the agents. */
export const englishName = (l: string) => LANGS.find((x) => x.id === l)?.english ?? "English";
/** The language's name in itself, for pickers. */
export const nativeName = (l: string) => LANGS.find((x) => x.id === l)?.name ?? "English";
/** The next language for the top-bar button: English → French → Arabic. */
export const nextLang = (l: Lang) => LANGS[(LANGS.findIndex((x) => x.id === l) + 1) % LANGS.length];
const DICTS: Record<Lang, Record<string, string> | null> = { en: null, fr, ar };
const KEY = "nexart-hq:lang";

function initial(): Lang {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === "en" || saved === "fr" || saved === "ar") return saved;
  } catch {
    /* storage blocked */
  }
  const nav = typeof navigator !== "undefined" ? (navigator.language ?? "").toLowerCase() : "";
  return nav.startsWith("fr") ? "fr" : nav.startsWith("ar") ? "ar" : "en";
}

let current: Lang = typeof window === "undefined" ? "en" : initial();

export function getLang(): Lang {
  return current;
}

export function applyLang(lang: Lang) {
  current = lang;
  try {
    localStorage.setItem(KEY, lang);
  } catch {
    /* not remembered, still applied */
  }
  if (typeof document !== "undefined") {
    document.documentElement.lang = lang;
    // Arabic reads right to left; the styles use logical properties, so the layout mirrors.
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
  }
}

/** Translate an English interface string. `{name}` placeholders are filled from `vars`. */
export function t(text: string, vars?: Record<string, string | number>): string {
  const base = DICTS[current]?.[text] ?? text;
  return vars ? base.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : base;
}

/** Plural helper: t(one) for 1, t(many) otherwise, with {n}. */
export function tn(n: number, one: string, many: string, vars: Record<string, string | number> = {}): string {
  return t(n === 1 ? one : many, { n: n.toLocaleString(locale()), ...vars });
}

export function locale(): string {
  // Arabic as written in Tunisia: Arabic words, Western digits.
  return current === "fr" ? "fr-FR" : current === "ar" ? "ar-TN" : "en-GB";
}

/** Dates and numbers in the interface language. */
export function fmtDate(ms: number, opts: Intl.DateTimeFormatOptions = { dateStyle: "medium" }): string {
  return new Date(ms).toLocaleString(locale(), opts);
}
