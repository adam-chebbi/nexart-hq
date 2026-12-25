// PRD T11: "My building so far". The building is replayed from the first day:
// floors move in when they did, flags go up at each real milestone. Only
// dates and counts are used; drafts, clients and money stay hidden.

import { milestones } from "./report";
import type { DepartmentId, Snapshot } from "./types";

export interface Frame {
  at: number;
  /** Floors standing at this moment. */
  floors: DepartmentId[];
  flags: number;
  /** A milestone reached at this moment, in plain words (not translated here). */
  label: string | null;
}

/** One frame per change, oldest first. The last frame is the building today. */
export function timeline(s: Snapshot, now = Date.now()): Frame[] {
  const ms = milestones(s);
  const opened = ms[0]?.at ?? now;
  const moved = new Map<DepartmentId, number>();
  for (const e of s.events) if (e.kind === "department_created" && e.departmentId && !moved.has(e.departmentId)) moved.set(e.departmentId, e.at);
  // Floors whose move-in is older than the kept history stood from the start.
  const floors = s.state.departments.map((d) => ({ id: d.id, at: Math.max(opened, moved.get(d.id) ?? opened) }));
  const changes: { at: number; floor?: DepartmentId; label?: string }[] = [
    ...floors.map((f) => ({ at: f.at, floor: f.id })),
    ...ms.slice(1).map((m) => ({ at: m.at, label: m.label })),
  ].sort((a, b) => a.at - b.at);

  const frames: Frame[] = [{ at: opened, floors: floors.filter((f) => f.at <= opened).map((f) => f.id), flags: 0, label: ms[0]?.label ?? null }];
  let standing = new Set(frames[0].floors);
  let flags = 0;
  for (const c of changes) {
    if (c.floor && standing.has(c.floor)) continue;
    if (c.floor) standing = new Set([...standing, c.floor]);
    if (c.label) flags++;
    frames.push({ at: c.at, floors: s.state.departments.map((d) => d.id).filter((id) => standing.has(id)), flags, label: c.label ?? null });
  }
  return frames;
}

/** The frame to show at progress p (0 to 1), stepping through changes evenly. */
export function frameAt(frames: Frame[], p: number): Frame {
  if (!frames.length) return { at: 0, floors: [], flags: 0, label: null };
  const i = Math.min(frames.length - 1, Math.max(0, Math.floor(p * frames.length)));
  return frames[i];
}
