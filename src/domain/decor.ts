// PRD T15: decoration. Cosmetic only, free for everyone, never a payment
// trap. Kept on this computer per company.

export type Palette = "concrete" | "warm" | "mint" | "slate";
export type Season = "auto" | "none" | "spring" | "summer" | "autumn" | "winter";

export interface Decor {
  palette: Palette;
  season: Season;
  plants: boolean;
  /** The company name on a sign above the door. */
  sign: boolean;
}

export const DEFAULT_DECOR: Decor = { palette: "concrete", season: "auto", plants: true, sign: true };

export const PALETTES: Record<Palette, { label: string; wall: string; roof: string }> = {
  concrete: { label: "Concrete", wall: "#C9D1D6", roof: "#8C97A3" },
  warm: { label: "Warm brick", wall: "#D9B8A0", roof: "#9A6E58" },
  mint: { label: "Mint", wall: "#BFD8CC", roof: "#6F9585" },
  slate: { label: "Slate", wall: "#9DA8B8", roof: "#5D6878" },
};

export const SEASONS: { value: Season; label: string }[] = [
  { value: "auto", label: "Follow the calendar" },
  { value: "none", label: "No season" },
  { value: "spring", label: "Spring" },
  { value: "summer", label: "Summer" },
  { value: "autumn", label: "Autumn" },
  { value: "winter", label: "Winter" },
];

/** The season the scene shows. "auto" follows the month; south of the equator it is not guessed. */
export function seasonOf(s: Season, now = new Date()): Exclude<Season, "auto"> {
  if (s !== "auto") return s;
  const m = now.getMonth();
  return m <= 1 || m === 11 ? "winter" : m <= 4 ? "spring" : m <= 7 ? "summer" : "autumn";
}

const key = (company: string) => `nexart-hq:decor:${company}`;

export function loadDecor(company: string): Decor {
  try {
    const raw = localStorage.getItem(key(company));
    return raw ? parseDecor(JSON.parse(raw)) : DEFAULT_DECOR;
  } catch {
    return DEFAULT_DECOR;
  }
}

export function saveDecor(company: string, d: Decor) {
  try {
    localStorage.setItem(key(company), JSON.stringify(d));
  } catch {
    /* kept for this session only */
  }
}

/** Accepts only known values, so a file or old copy cannot inject anything. */
export function parseDecor(v: unknown): Decor {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  return {
    palette: typeof o.palette === "string" && o.palette in PALETTES ? (o.palette as Palette) : DEFAULT_DECOR.palette,
    season: SEASONS.some((s) => s.value === o.season) ? (o.season as Season) : DEFAULT_DECOR.season,
    plants: typeof o.plants === "boolean" ? o.plants : DEFAULT_DECOR.plants,
    sign: typeof o.sign === "boolean" ? o.sign : DEFAULT_DECOR.sign,
  };
}
