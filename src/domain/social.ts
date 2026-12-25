// Social Desk rules (PRD 10.9). Keep limits in sync with src-tauri/src/social.rs.

import type { NetworkId, Post } from "./types";

export interface NetworkInfo {
  id: NetworkId;
  name: string;
  limit: number;
  /**
   * M10: Direct (the app publishes), Assisted (the user presses Publish), or
   * Either: direct once the owner connects their own access, assisted until then.
   */
  mode: "direct" | "assisted" | "either";
  /** Why it is assisted, in plain words. */
  why: string;
  /** The network's own page, with the text filled in where it allows it. */
  compose(text: string, server?: string): string;
}

const enc = encodeURIComponent;

export const NETWORKS: NetworkInfo[] = [
  { id: "instagram", name: "Instagram", limit: 2200, mode: "assisted", why: "Direct posting needs a professional account and Meta developer access.", compose: () => "https://www.instagram.com/" },
  { id: "facebook", name: "Facebook", limit: 63206, mode: "either", why: "Direct posting needs a Page access token you create in Meta's developer tools.", compose: () => "https://www.facebook.com/" },
  { id: "linkedin", name: "LinkedIn", limit: 3000, mode: "either", why: "Direct posting needs an access token with the w_member_social permission.", compose: () => "https://www.linkedin.com/feed/" },
  { id: "x", name: "X", limit: 280, mode: "assisted", why: "X charges for posting through its API, so the app does not use it.", compose: (t) => `https://x.com/intent/post?text=${enc(t)}` },
  { id: "threads", name: "Threads", limit: 500, mode: "either", why: "Direct posting needs a Threads access token you create in Meta's developer tools.", compose: (t) => `https://www.threads.net/intent/post?text=${enc(t)}` },
  { id: "tiktok", name: "TikTok", limit: 2200, mode: "assisted", why: "Until TikTok audits an app, its posts stay private.", compose: () => "https://www.tiktok.com/upload" },
  { id: "bluesky", name: "Bluesky", limit: 300, mode: "direct", why: "", compose: (t) => `https://bsky.app/intent/compose?text=${enc(t)}` },
  { id: "mastodon", name: "Mastodon", limit: 500, mode: "direct", why: "", compose: (t, server) => `${server ?? "https://mastodon.social"}/share?text=${enc(t)}` },
  { id: "pinterest", name: "Pinterest", limit: 800, mode: "either", why: "Direct pins need an access token and a picture attached.", compose: () => "https://www.pinterest.com/pin-builder/" },
  { id: "telegram", name: "Telegram", limit: 4096, mode: "either", why: "Direct posting needs a bot you add to your channel.", compose: (t) => `https://t.me/share/url?url=&text=${enc(t)}` },
  { id: "discord", name: "Discord", limit: 2000, mode: "either", why: "Direct posting needs a webhook from your channel's settings.", compose: () => "https://discord.com/channels/@me" },
];

export const networkInfo = (id: NetworkId) => NETWORKS.find((n) => n.id === id)!;

/** Whether the app can publish there itself, given the connected accounts. */
export const publishesDirectly = (info: NetworkInfo, accounts: Partial<Record<NetworkId, string>>) => info.mode !== "assisted" && !!accounts[info.id];

/** Networks whose comments the inbox can list (PRD M8). */
export const COMMENT_NETWORKS: NetworkId[] = ["bluesky", "mastodon", "facebook", "threads"];

export function textFor(post: Pick<Post, "text" | "variants">, id: NetworkId): string {
  const v = post.variants[id];
  return v && v.trim() ? v : post.text;
}

export function length(text: string): number {
  return [...text].length;
}

/**
 * A first adaptation by rule, with no AI (Token Saver method 1): keeps the
 * words, moves hashtags, and shortens at a sentence end when it must.
 */
export function adapt(text: string, id: NetworkId): string {
  const info = networkInfo(id);
  const tags = text.match(/#[\p{L}\p{N}_]+/gu) ?? [];
  const body = text.replace(/#[\p{L}\p{N}_]+/gu, "").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  const keepTags = id === "x" || id === "bluesky" ? tags.slice(0, 1) : id === "facebook" || id === "linkedin" ? tags.slice(0, 3) : tags.slice(0, 8);
  const tagLine = keepTags.length ? `\n\n${keepTags.join(" ")}` : "";
  let out = body + tagLine;
  if (length(out) <= info.limit) return out;
  const room = info.limit - length(tagLine) - 1;
  const cut = [...body].slice(0, Math.max(0, room)).join("");
  const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("! "), cut.lastIndexOf("? "));
  out = `${end > room * 0.5 ? cut.slice(0, end + 1) : `${cut.trimEnd()}…`}${tagLine}`;
  return out;
}

/** The days of the week that contains `day`, Monday first, as YYYY-MM-DD. */
export function weekOf(day: string): string[] {
  const d = new Date(`${day}T12:00:00`);
  const monday = new Date(d);
  monday.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return Array.from({ length: 7 }, (_, i) => {
    const x = new Date(monday);
    x.setDate(monday.getDate() + i);
    return isoDay(x);
  });
}

export function isoDay(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function shiftDay(day: string, days: number): string {
  const d = new Date(`${day}T12:00:00`);
  d.setDate(d.getDate() + days);
  return isoDay(d);
}

/** Reads an AI answer with one "## Network" section per network. */
export function parseAdapted(answer: string): Partial<Record<NetworkId, string>> {
  const out: Partial<Record<NetworkId, string>> = {};
  const parts = answer.split(/^#{1,4}\s+/m).slice(1);
  for (const part of parts) {
    const [head, ...rest] = part.split("\n");
    const hit = NETWORKS.find((n) => head.toLowerCase().includes(n.name.toLowerCase()) || (n.id === "x" && /^x\b|twitter/i.test(head.trim())));
    const body = rest.join("\n").trim();
    if (hit && body) out[hit.id] = body;
  }
  return out;
}
