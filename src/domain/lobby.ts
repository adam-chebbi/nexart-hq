// PRD T16: visit another founder's lobby, by invitation, showing only what
// they choose. With no server, the invitation is a small file the founder
// sends however they like. It holds no records, keys or contacts.

import { parseDecor, type Decor } from "./decor";
import type { PackId } from "./types";

export const LOBBY_FORMAT = "nexart-hq-lobby";
const MAX_FILE = 64 * 1024;
const PACK_IDS: PackId[] = ["shop-online", "shop-local", "beauty", "freelancer", "agency", "software", "custom"];

export interface LobbyCard {
  format: typeof LOBBY_FORMAT;
  v: 1;
  name: string;
  sentence: string;
  pack: PackId;
  /** Floor names, top to bottom, as the founder chose to show them. */
  floors: string[];
  milestones: number;
  decor: Decor;
  /** A short welcome the founder wrote. */
  welcome: string;
  madeAt: number;
}

export interface LobbyChoice {
  name: boolean;
  sentence: boolean;
  floors: boolean;
  milestones: boolean;
  welcome: string;
}

export function makeLobby(input: { name: string; sentence: string; pack: PackId; floors: string[]; milestones: number; decor: Decor }, choice: LobbyChoice, now = Date.now()): LobbyCard {
  return {
    format: LOBBY_FORMAT,
    v: 1,
    name: choice.name ? input.name.slice(0, 60) : "",
    sentence: choice.sentence ? input.sentence.slice(0, 280) : "",
    pack: input.pack,
    floors: choice.floors ? input.floors.slice(0, 16).map((f) => f.slice(0, 40)) : [],
    milestones: choice.milestones ? Math.max(0, Math.min(10, Math.floor(input.milestones))) : 0,
    decor: input.decor,
    welcome: choice.welcome.trim().slice(0, 280),
    madeAt: now,
  };
}

const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max) : "");

/** Reads a lobby file someone sent. Anything unexpected is dropped, not trusted. */
export function parseLobby(raw: string): LobbyCard {
  if (raw.length > MAX_FILE) throw new Error("This lobby file is too big to be a Nexart HQ lobby.");
  let o: Record<string, unknown>;
  try {
    o = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    throw new Error("This is not a Nexart HQ lobby file.");
  }
  if (!o || typeof o !== "object" || o.format !== LOBBY_FORMAT) throw new Error("This is not a Nexart HQ lobby file.");
  if (o.v !== 1) throw new Error("This lobby was made by a newer Nexart HQ. Update the app to visit it.");
  const floors = Array.isArray(o.floors) ? o.floors.map((f) => text(f, 40)).filter(Boolean).slice(0, 16) : [];
  return {
    format: LOBBY_FORMAT,
    v: 1,
    name: text(o.name, 60),
    sentence: text(o.sentence, 280),
    pack: PACK_IDS.includes(o.pack as PackId) ? (o.pack as PackId) : "custom",
    floors,
    milestones: typeof o.milestones === "number" && Number.isFinite(o.milestones) ? Math.max(0, Math.min(10, Math.floor(o.milestones))) : 0,
    decor: parseDecor(o.decor),
    welcome: text(o.welcome, 280),
    madeAt: typeof o.madeAt === "number" && Number.isFinite(o.madeAt) ? o.madeAt : 0,
  };
}

export function lobbyFileName(card: LobbyCard): string {
  const base = (card.name || "lobby").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "lobby";
  return `${base}.nexart-lobby.json`;
}
