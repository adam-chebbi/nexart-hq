// PRD M5: the media library. Pictures are resized here, in the app, to the
// sizes networks use; nothing is uploaded anywhere.

export interface MediaItem {
  name: string;
  rel: string;
  kind: "image" | "video";
  bytes: number;
  at: number;
  /** Alt text (images) or subtitles in SRT (videos). */
  caption: string | null;
}

/** The common sizes, in pixels. Labels are translated where shown. */
export const SIZES = [
  { id: "square", label: "Square 1:1 (feed)", w: 1080, h: 1080 },
  { id: "portrait", label: "Portrait 4:5 (Instagram)", w: 1080, h: 1350 },
  { id: "story", label: "Story 9:16", w: 1080, h: 1920 },
  { id: "landscape", label: "Link 1.91:1 (Facebook, LinkedIn, X)", w: 1200, h: 628 },
] as const;

export type SizeId = (typeof SIZES)[number]["id"];

/** Where a picture of size (w, h) is cut to fill (W, H), centred. */
export function cover(w: number, h: number, W: number, H: number): { sx: number; sy: number; sw: number; sh: number } {
  const scale = Math.max(W / w, H / h);
  const sw = W / scale;
  const sh = H / scale;
  return { sx: (w - sw) / 2, sy: (h - sh) / 2, sw, sh };
}

/** "photo.png" + "story" → "photo-story.jpg" */
export function sizedName(name: string, size: SizeId): string {
  const stem = name.replace(/\.[^.]+$/, "");
  return `${stem}-${size}.jpg`;
}

/** An empty SRT with one cue, so writing subtitles starts from the right shape. */
export const SRT_START = "1\n00:00:00,000 --> 00:00:04,000\n[What is said in the first seconds]\n";

/** Reads a file as base64 (no data: prefix). */
export function toBase64(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",").pop() ?? "");
    r.onerror = () => reject(new Error("That file could not be read."));
    r.readAsDataURL(file);
  });
}

/** Makes one resized copy of a picture, as JPEG base64. */
export async function resized(file: Blob, W: number, H: number): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("This computer cannot resize pictures here.");
  const c = cover(bitmap.width, bitmap.height, W, H);
  ctx.drawImage(bitmap, c.sx, c.sy, c.sw, c.sh, 0, 0, W, H);
  bitmap.close();
  const url = canvas.toDataURL("image/jpeg", 0.88);
  return url.split(",").pop() ?? "";
}
