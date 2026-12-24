import { useEffect, useRef, useState } from "react";
import { backend } from "../backend";
import { SIZES, SRT_START, resized, sizedName, toBase64, type MediaItem, type SizeId } from "../domain/media";
import { Alert, EmptyState, Field, Icon, Pill, confirmAction, toast } from "../design/kit";
import { t, locale } from "../i18n";

const message = (e: unknown) => t(e instanceof Error ? e.message : String(e));
const mb = (n: number) => `${(n / 1048576).toLocaleString(locale(), { maximumFractionDigits: 1 })} MB`;

/** PRD M5: the media library, with automatic sizes and subtitles. Files stay in <company>/media. */
export function MediaLibrary() {
  const [items, setItems] = useState<MediaItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sizes, setSizes] = useState<SizeId[]>(["square", "portrait", "story"]);
  const [open, setOpen] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    backend.mediaList().then(setItems, (e) => (setItems([]), setError(message(e))));
  }, []);

  const add = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true);
    setError(null);
    try {
      const out: [string, string][] = [];
      for (const f of Array.from(files)) {
        out.push([f.name, await toBase64(f)]);
        // Pictures get the sizes the owner ticked; videos are kept as they are.
        if (f.type.startsWith("image/") && f.type !== "image/gif") {
          for (const id of sizes) {
            const s = SIZES.find((x) => x.id === id)!;
            out.push([sizedName(f.name, id), await resized(f, s.w, s.h)]);
          }
        }
      }
      setItems(await backend.mediaAdd(out));
      toast(t("{n} files added to the library.", { n: out.length }), "success");
    } catch (e) {
      setError(message(e));
    }
    setBusy(false);
    if (input.current) input.current.value = "";
  };

  return (
    <section className="media">
      <div className="card media-add">
        <div>
          <h2 className="section-h">{t("Media library")}</h2>
          <p className="muted small">{t("Pictures and videos for your posts, kept in the media folder of the company. Pictures get each size you tick, cut from the centre.")}</p>
        </div>
        <fieldset className="nets">
          <legend className="small">{t("Sizes to make")}</legend>
          {SIZES.map((s) => (
            <label key={s.id} className="check small">
              <input type="checkbox" checked={sizes.includes(s.id)} onChange={() => setSizes(sizes.includes(s.id) ? sizes.filter((x) => x !== s.id) : [...sizes, s.id])} />
              {t(s.label)} <span className="muted">{s.w}×{s.h}</span>
            </label>
          ))}
        </fieldset>
        <input ref={input} type="file" accept="image/png,image/jpeg,image/webp,image/gif,video/mp4,video/quicktime,video/webm" multiple hidden onChange={(e) => void add(e.target.files)} />
        <button className="btn btn-primary" disabled={busy} onClick={() => input.current?.click()}>
          {busy ? t("Making the sizes…") : t("Add pictures or videos")}
        </button>
      </div>
      {error && <Alert tone="error">{error}</Alert>}
      {items && !items.length && <EmptyState icon={<Icon name="files" size={24} />} title={t("The library is empty.")} body={t("Add a picture once; every size is ready for every network.")} />}
      {items && items.length > 0 && (
        <ul className="media-list">
          {items.map((m) => (
            <li key={m.name} className="card media-item">
              <div className="media-row">
                <Icon name={m.kind === "video" ? "social" : "doc"} />
                <span className="media-name" title={m.rel}>
                  {m.name}
                </span>
                <span className="muted small">{mb(m.bytes)}</span>
                {m.caption ? <Pill tone="success">{m.kind === "video" ? t("Subtitles") : t("Alt text")}</Pill> : <Pill tone="warning">{m.kind === "video" ? t("No subtitles") : t("No alt text")}</Pill>}
                <button className="btn btn-small" aria-expanded={open === m.name} onClick={() => setOpen(open === m.name ? null : m.name)}>
                  {m.kind === "video" ? t("Subtitles") : t("Alt text")}
                </button>
                <button className="btn btn-small btn-ghost" onClick={() => void backend.reveal(m.rel).catch((e) => setError(message(e)))}>
                  {t("Open")}
                </button>
                <button
                  className="btn-icon"
                  aria-label={t("Delete")}
                  title={t("Delete")}
                  onClick={async () => {
                    if (await confirmAction({ title: t("Delete {name}?", { name: m.name }), body: t("The file is removed from the media folder."), confirm: t("Delete"), tone: "danger" })) setItems(await backend.mediaRemove(m.name));
                  }}
                >
                  <Icon name="delete" size={14} />
                </button>
              </div>
              {open === m.name && <Caption item={m} onSaved={setItems} />}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Caption({ item, onSaved }: { item: MediaItem; onSaved(list: MediaItem[]): void }) {
  const video = item.kind === "video";
  const [text, setText] = useState(item.caption ?? (video ? SRT_START : ""));
  return (
    <div className="media-caption">
      <Field
        label={video ? t("Subtitles (SRT)") : t("Alt text")}
        hint={video ? t("Saved next to the video as an .srt file. Most networks accept it; many people watch without sound.") : t("Describe the picture for people who cannot see it. Paste it in the alt-text field when you publish.")}
      >
        <textarea rows={video ? 6 : 2} className={video ? "brief-edit" : ""} value={text} onChange={(e) => setText(e.target.value)} />
      </Field>
      <button className="btn btn-small btn-primary" onClick={async () => onSaved(await backend.mediaCaption(item.name, text))}>
        {t("Save")}
      </button>
    </div>
  );
}

/** Picker used by the post editor. */
export function MediaPicker({ value, onChange }: { value: string[]; onChange(v: string[]): void }) {
  const [items, setItems] = useState<MediaItem[]>([]);
  useEffect(() => {
    backend.mediaList().then(setItems, () => setItems([]));
  }, []);
  if (!items.length) return <p className="muted small">{t("Add pictures in the Media tab to attach them here.")}</p>;
  return (
    <fieldset className="nets">
      <legend className="small">{t("Pictures and videos")}</legend>
      {items.map((m) => (
        <label key={m.rel} className="check small">
          <input type="checkbox" checked={value.includes(m.rel)} onChange={() => onChange(value.includes(m.rel) ? value.filter((x) => x !== m.rel) : [...value, m.rel])} />
          {m.name}
        </label>
      ))}
    </fieldset>
  );
}
