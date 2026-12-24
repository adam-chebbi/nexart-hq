// Feedback and crash reports with no server (STRATEGY §2.4): a pre-filled
// GitHub issue the person reads, edits and sends themselves. Nothing leaves
// the computer unless they press Submit on GitHub.

import { getLang } from "../i18n";
import { openLink } from "./links";

export const REPO = "adam-chebbi/nexart-hq";

/** Removes what could identify a person or open an account. */
export function scrub(text: string): string {
  return text
    .replace(/[A-Za-z]:\\Users\\[^\\\s"']+/g, "C:\\Users\\[you]")
    .replace(/\/(Users|home)\/[^/\s"']+/g, "/$1/[you]")
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, "[email]")
    .replace(/\b(sk-[\w-]{8,}|gsk_[\w-]{8,}|AIza[\w-]{20,}|gh[po]_[\w]{20,})/g, "[key]")
    .replace(/Documents[\\/]Nexart HQ[\\/][^\\/\n"']+/g, "Documents/Nexart HQ/[company]");
}

function platform(): string {
  const ua = navigator.userAgent;
  if (/Windows/i.test(ua)) return "Windows";
  if (/Mac OS X|Macintosh/i.test(ua)) return "macOS";
  if (/Linux/i.test(ua)) return "Linux";
  return "unknown";
}

export function issueUrl(kind: "bug" | "idea", title: string, details = ""): string {
  const facts = `Nexart HQ ${__APP_VERSION__} · ${platform()} · interface ${getLang()}`;
  const body =
    kind === "bug"
      ? `**What happened**\n\n(Write what you were doing.)\n\n**Details**\n\n\`\`\`\n${scrub(details).slice(0, 3500)}\n\`\`\`\n\n${facts}`
      : `**Idea or problem**\n\n${scrub(details)}\n\n**Why it matters to my business**\n\n\n${facts}`;
  const q = new URLSearchParams({ title: scrub(title).slice(0, 120), body, labels: kind === "bug" ? "bug" : "feedback" });
  return `https://github.com/${REPO}/issues/new?${q.toString()}`;
}

export function report(kind: "bug" | "idea", title: string, details = "") {
  openLink(issueUrl(kind, title, details));
}
