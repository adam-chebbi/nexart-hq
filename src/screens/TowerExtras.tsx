// The Tower's extras: decoration (PRD T15), "My building so far" (T11),
// a file dropped on a floor (T12), the City view (T13, Pro) and lobby
// invitations (T16). All local; nothing leaves the computer unless the
// owner saves a file and sends it themselves.
import { Suspense, lazy, useEffect, useMemo, useRef, useState } from "react";
import { backend } from "../backend";
import { PALETTES, SEASONS, type Decor, type Palette, type Season, loadDecor, saveDecor } from "../domain/decor";
import { lobbyFileName, makeLobby, parseLobby, type LobbyCard } from "../domain/lobby";
import { frameAt, timeline, type Frame } from "../domain/timelapse";
import { milestones } from "../domain/report";
import type { CompanySummary, Department, DepartmentId, PackId, Snapshot } from "../domain/types";
import { floors as floorsOf, useStore } from "../store";
import { useTheme } from "../ui/brand";
import { openLink } from "../ui/links";
import { Alert, Field, Icon, Modal, Pill, Tabs, confirmAction, toast } from "../design/kit";
import { fmtDate, t, tn } from "../i18n";

const City3D = lazy(() => import("../tower/City3D").then((m) => ({ default: m.City3D })));
const TowerScene = lazy(() => import("../tower/TowerScene").then((m) => ({ default: m.TowerScene })));

const PRO_URL: string = import.meta.env.VITE_PRO_URL ?? "";
const message = (e: unknown) => t(e instanceof Error ? e.message : String(e));
const stamp = () => new Date().toISOString().slice(0, 10);

export const packOf = (s: Snapshot | null): PackId => ((s?.state.profile as { pack?: PackId } | undefined)?.pack ?? "custom");
export const companyOf = (s: Snapshot | null): string => s?.state.profile.name || t("My Company");

// ---------- decoration ----------

export function useDecor(company: string): [Decor, (d: Decor) => void] {
  const [decor, set] = useState(() => loadDecor(company));
  useEffect(() => set(loadDecor(company)), [company]);
  return [
    decor,
    (d) => {
      set(d);
      saveDecor(company, d);
    },
  ];
}

export function DecorPanel({ decor, onChange, onClose }: { decor: Decor; onChange(d: Decor): void; onClose(): void }) {
  return (
    <Modal title={t("Decorate the building")} onClose={onClose} size="sm" foot={<button className="btn btn-primary" onClick={onClose}>{t("Done")}</button>}>
      <p className="muted small">{t("Cosmetic only, and free for everyone. It changes nothing about how the company works.")}</p>
      <Field label={t("Walls")}>
        <div className="swatches" role="radiogroup" aria-label={t("Walls")}>
          {(Object.keys(PALETTES) as Palette[]).map((p) => (
            <button key={p} role="radio" aria-checked={decor.palette === p} className={`swatch ${decor.palette === p ? "on" : ""}`} onClick={() => onChange({ ...decor, palette: p })}>
              <span style={{ background: PALETTES[p].wall, borderColor: PALETTES[p].roof }} aria-hidden />
              {t(PALETTES[p].label)}
            </button>
          ))}
        </div>
      </Field>
      <Field label={t("Season")}>
        <select value={decor.season} onChange={(e) => onChange({ ...decor, season: e.target.value as Season })}>
          {SEASONS.map((s) => (
            <option key={s.value} value={s.value}>
              {t(s.label)}
            </option>
          ))}
        </select>
      </Field>
      <label className="check">
        <input type="checkbox" checked={decor.plants} onChange={(e) => onChange({ ...decor, plants: e.target.checked })} /> <span>{t("Trees and plants")}</span>
      </label>
      <label className="check">
        <input type="checkbox" checked={decor.sign} onChange={(e) => onChange({ ...decor, sign: e.target.checked })} /> <span>{t("The company name on a sign")}</span>
      </label>
    </Modal>
  );
}

// ---------- "My building so far" ----------

export interface Timelapse {
  frames: Frame[];
  index: number;
  playing: boolean;
  /** Private by default: no name, no status cards. */
  showName: boolean;
}

export function startTimelapse(s: Snapshot, reducedMotion: boolean): Timelapse {
  const frames = timeline(s);
  return { frames, index: reducedMotion ? frames.length - 1 : 0, playing: !reducedMotion, showName: false };
}

const STEP_MS = 900;

async function blobToBase64(b: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(new Error(t("That file could not be saved.")));
    r.readAsDataURL(b);
  });
}

export function TimelapseBar({ lapse, setLapse, canvas }: { lapse: Timelapse; setLapse(l: Timelapse | null): void; canvas: HTMLCanvasElement | null }) {
  const [recording, setRecording] = useState(false);
  const rec = useRef<MediaRecorder | null>(null);
  const frame = lapse.frames[lapse.index] ?? frameAt(lapse.frames, 1);
  const last = lapse.index >= lapse.frames.length - 1;

  useEffect(() => {
    if (!lapse.playing) return;
    if (last) {
      const done = setTimeout(() => {
        setLapse({ ...lapse, playing: false });
        if (rec.current?.state === "recording") rec.current.stop();
      }, STEP_MS * 1.5);
      return () => clearTimeout(done);
    }
    const id = setTimeout(() => setLapse({ ...lapse, index: lapse.index + 1 }), STEP_MS);
    return () => clearTimeout(id);
  }, [lapse, last, setLapse]);

  const save = async (name: string, data: string) => {
    try {
      const where = await backend.shareSave(name, data);
      toast(t("Saved: {file}", { file: where }), "success");
    } catch (e) {
      toast(message(e), "error");
    }
  };

  const picture = () => {
    if (!canvas) return;
    void save(`my-building-${stamp()}.png`, canvas.toDataURL("image/png"));
  };

  const video = () => {
    if (!canvas || typeof MediaRecorder === "undefined" || !("captureStream" in canvas)) return toast(t("This computer cannot record a video here. Save a picture instead."), "error");
    const stream = canvas.captureStream(30);
    const type = ["video/webm;codecs=vp9", "video/webm", "video/mp4"].find((m) => MediaRecorder.isTypeSupported(m)) ?? "";
    const r = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
    const chunks: Blob[] = [];
    r.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    r.onstop = async () => {
      setRecording(false);
      const blob = new Blob(chunks, { type: r.mimeType || "video/webm" });
      await save(`my-building-${stamp()}.${blob.type.includes("mp4") ? "mp4" : "webm"}`, await blobToBase64(blob));
    };
    rec.current = r;
    r.start();
    setRecording(true);
    setLapse({ ...lapse, index: 0, playing: true });
  };

  return (
    <div className="timelapse" role="region" aria-label={t("My building so far")}>
      <div className="timelapse-head">
        <strong>{fmtDate(frame.at, { dateStyle: "long" })}</strong>
        <span className="muted small">{frame.label ? t(frame.label) : tn(frame.floors.length, "{n} floor", "{n} floors")}</span>
      </div>
      <input
        type="range"
        min={0}
        max={Math.max(0, lapse.frames.length - 1)}
        value={lapse.index}
        aria-label={t("Moment")}
        onChange={(e) => setLapse({ ...lapse, index: Number(e.target.value), playing: false })}
      />
      <div className="timelapse-actions">
        <button className="btn btn-small" disabled={recording} onClick={() => setLapse({ ...lapse, index: last ? 0 : lapse.index, playing: !lapse.playing })}>
          {lapse.playing ? t("Pause") : last ? t("Play again") : t("Play")}
        </button>
        <label className="check small">
          <input type="checkbox" checked={lapse.showName} onChange={(e) => setLapse({ ...lapse, showName: e.target.checked })} /> <span>{t("Show the company name")}</span>
        </label>
        <button className="btn btn-small" disabled={!canvas || recording} onClick={picture}>
          {t("Save a picture")}
        </button>
        <button className="btn btn-small" disabled={!canvas || recording} onClick={video}>
          {recording ? t("Recording…") : t("Save a video")}
        </button>
        <button className="btn btn-ghost btn-small" disabled={recording} onClick={() => setLapse(null)}>
          {t("Close")}
        </button>
      </div>
      <p className="muted small">{t("Only the building is shown: no drafts, clients or money. Status cards are hidden.")}</p>
    </div>
  );
}

// ---------- a file dropped on a floor ----------

const TEXT = /\.(txt|md|markdown|csv|json|html?|xml|ics|eml)$/i;
const MEDIA = /\.(png|jpe?g|webp|gif|mp4|mov|webm)$/i;
const MAX_TEXT = 200 * 1024;

/** PRD T12: gives that floor work from the file. Text goes into a request the owner reads first. */
export async function giveFile(file: File, dept: Department) {
  const store = useStore.getState();
  const floor = t(dept.name);
  try {
    if (TEXT.test(file.name) && file.size <= MAX_TEXT) {
      let body = await file.text();
      if (/\.html?$/i.test(file.name)) body = new DOMParser().parseFromString(body, "text/html").body.innerText;
      store.openAsk({ text: `${t("Work on this file and tell me what to do with it.")}\n\n--- ${file.name} ---\n${body.trim().slice(0, 12000)}`, departmentId: dept.id });
      return;
    }
    if (MEDIA.test(file.name)) {
      const data = await blobToBase64(file);
      await backend.mediaAdd([[file.name, data]]);
      await store.apply(() =>
        backend.taskSave({ id: `task-${Date.now()}`, title: t("Use {file}", { file: file.name }), notes: t("Dropped on the building. It is in Files → Media."), departmentId: dept.id, status: "todo", due: null, createdAt: Date.now(), doneAt: null }),
      );
      toast(t("{file} went to {floor}: it is in the media library and on their task list.", { file: file.name, floor }), "success");
      return;
    }
    await store.apply(() =>
      backend.taskSave({ id: `task-${Date.now()}`, title: t("Look at {file}", { file: file.name }), notes: t("Dropped on the building. The file stays where it is on your computer."), departmentId: dept.id, status: "todo", due: null, createdAt: Date.now(), doneAt: null }),
    );
    toast(t("A task for {floor}: look at {file}.", { floor, file: file.name }), "success");
  } catch (e) {
    toast(message(e), "error");
  }
}

// ---------- City view (Pro) ----------

export function CityPanel({ onClose }: { onClose(): void }) {
  const theme = useTheme();
  const init = useStore((s) => s.init);
  const [pro, setPro] = useState<boolean | null>(null);
  const [list, setList] = useState<CompanySummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    backend.licenseStatus().then(
      (s) => setPro(s.pro),
      () => setPro(false),
    );
    backend.companiesList().then(setList, (e: unknown) => setError(message(e)));
  }, []);
  const subFor = (c: CompanySummary) => (c.locked ? t("Locked") : c.waiting ? tn(c.waiting, "{n} waits for you", "{n} wait for you") : tn(c.floors.length, "{n} floor", "{n} floors"));
  const pick = async (c: CompanySummary) => {
    if (c.current) return onClose();
    if (!pro) return;
    if (!(await confirmAction({ title: t("Move to {name}?", { name: c.name }), body: t("This company stays as it is. You can come back from the City view."), confirm: t("Move there") }))) return;
    try {
      await backend.companySwitch(c.root);
      useStore.setState({ floor: null, inside: false, screen: "tower", ask: null });
      onClose();
      await init();
    } catch (e) {
      setError(message(e));
    }
  };
  return (
    <Modal title={<>{t("City view")} <Pill tone="info">Pro</Pill></>} onClose={onClose} size="lg" className="city-modal">
      {pro === false && (
        <Alert tone="info" title={t("Every company on one street, with Pro")}>
          <p>{t("See all your companies side by side, with what waits in each, and move between them in one click.")}</p>
          {PRO_URL ? (
            <button className="btn btn-primary btn-small" onClick={() => openLink(PRO_URL)}>
              {t("Get Pro")}
            </button>
          ) : (
            <p className="muted small">{t("Pro is not on sale yet in this version.")}</p>
          )}
        </Alert>
      )}
      {error && <Alert tone="error">{error}</Alert>}
      <div className={`city-stage ${pro ? "" : "is-preview"}`}>
        {list && list.length > 0 ? (
          <Suspense fallback={<p className="muted">{t("Building the street…")}</p>}>
            <City3D companies={list} light={theme === "light"} subFor={subFor} onPick={(c) => void pick(c)} />
          </Suspense>
        ) : (
          <p className="muted">{list ? t("No companies yet.") : t("Building the street…")}</p>
        )}
      </div>
      {list && (
        <ul className="city-list">
          {list.map((c) => (
            <li key={c.root}>
              <button className="btn btn-ghost btn-small" disabled={!pro && !c.current} onClick={() => void pick(c)}>
                {c.name}
              </button>
              <span className="muted small">{subFor(c)}</span>
              {c.current && <Pill tone="success">{t("You are here")}</Pill>}
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}

// ---------- lobby invitations ----------

export function LobbyPanel({ onClose }: { onClose(): void }) {
  const { snapshot } = useStore();
  const [tab, setTab] = useState<"invite" | "visit">("invite");
  const [choice, setChoice] = useState({ name: true, sentence: true, floors: true, milestones: true, welcome: "" });
  const [visit, setVisit] = useState<LobbyCard | null>(null);
  const [error, setError] = useState<string | null>(null);
  const company = companyOf(snapshot);
  const [decor] = useDecor(company);
  if (!snapshot) return null;
  const floors = floorsOf(snapshot).filter((f) => f.id !== "board");

  const save = async () => {
    const card = makeLobby(
      { name: company, sentence: snapshot.state.profile.sentence ?? "", pack: packOf(snapshot), floors: floors.map((f) => t(f.name)), milestones: milestones(snapshot).length - 1, decor },
      choice,
    );
    try {
      const data = btoa(unescape(encodeURIComponent(JSON.stringify(card, null, 2))));
      const where = await backend.shareSave(lobbyFileName(card), data);
      toast(t("Saved: {file}. Send it to whoever you invite.", { file: where }), "success");
    } catch (e) {
      setError(message(e));
    }
  };

  const open = async (file: File | undefined) => {
    if (!file) return;
    try {
      setVisit(parseLobby(await file.text()));
      setError(null);
    } catch (e) {
      setError(message(e));
    }
  };

  if (visit) return <LobbyVisit card={visit} onClose={() => setVisit(null)} />;

  return (
    <Modal title={t("Lobby")} onClose={onClose}>
      <Tabs<"invite" | "visit">
        label={t("Lobby")}
        value={tab}
        onChange={setTab}
        items={[
          { id: "invite", label: t("Invite someone") },
          { id: "visit", label: t("Visit a lobby") },
        ]}
      />
      {tab === "invite" ? (
        <div className="lobby-form">
          <p className="muted small">{t("Make a small file that shows your lobby. You choose what is in it; drafts, clients, money and keys never are. Send it however you like.")}</p>
          {(
            [
              ["name", t("The company name")],
              ["sentence", t("What you do")],
              ["floors", t("The floors")],
              ["milestones", t("Milestone flags")],
            ] as const
          ).map(([k, label]) => (
            <label key={k} className="check">
              <input type="checkbox" checked={choice[k]} onChange={(e) => setChoice({ ...choice, [k]: e.target.checked })} /> <span>{label}</span>
            </label>
          ))}
          <Field label={t("A short welcome")} hint={t("Optional, up to 280 characters.")}>
            <textarea rows={2} maxLength={280} value={choice.welcome} onChange={(e) => setChoice({ ...choice, welcome: e.target.value })} />
          </Field>
          <button className="btn btn-primary" onClick={() => void save()}>
            {t("Save the lobby file")}
          </button>
        </div>
      ) : (
        <div className="lobby-form">
          <p className="muted small">{t("Open a lobby file someone sent you. It is only read: nothing in it can run or change your company.")}</p>
          <label className="btn">
            {t("Open a lobby file")}
            <input type="file" accept=".json,application/json" hidden onChange={(e) => void open(e.target.files?.[0])} />
          </label>
        </div>
      )}
      {error && <Alert tone="error">{error}</Alert>}
    </Modal>
  );
}

function LobbyVisit({ card, onClose }: { card: LobbyCard; onClose(): void }) {
  const theme = useTheme();
  const floors = useMemo<Department[]>(
    () =>
      (card.floors.length ? card.floors : [t("Lobby")]).map((name, i) => ({ id: `custom-visit-${i}` as DepartmentId, name, lead: name, charter: "" })),
    [card],
  );
  const states = useMemo(() => Object.fromEntries(floors.map((f) => [f.id, "resting" as const])), [floors]);
  return (
    <Modal title={card.name ? t("Visiting {name}", { name: card.name }) : t("Visiting a lobby")} onClose={onClose} size="lg" className="city-modal">
      {card.sentence && <p>{card.sentence}</p>}
      {card.welcome && <blockquote className="lobby-welcome">{card.welcome}</blockquote>}
      <div className="city-stage">
        <Suspense fallback={<p className="muted">{t("Raising the building…")}</p>}>
          <TowerScene floors={floors} states={states} selected={null} inside={false} rising={false} light={theme === "light"} reducedMotion milestones={card.milestones} pack={card.pack} decor={card.decor} signText={card.name || null} hideBubbles onSelect={() => {}} onStepIn={() => {}} />
        </Suspense>
      </div>
      <p className="muted small">
        {t("Shown as the founder chose. Made on {date}.", { date: card.madeAt ? fmtDate(card.madeAt) : "—" })} {card.floors.length > 0 && t("Floors: {list}.", { list: card.floors.join(", ") })}
      </p>
    </Modal>
  );
}

/** The small toolbar over the building. */
export function TowerTools({ onDecor, onLapse, onCity, onLobby }: { onDecor(): void; onLapse(): void; onCity(): void; onLobby(): void }) {
  return (
    <div className="tower-tools" role="toolbar" aria-label={t("Building")}>
      <button className="btn btn-small" onClick={onLapse}>
        {t("My building so far")}
      </button>
      <button className="btn btn-small btn-ghost" onClick={onDecor}>
        {t("Decorate")}
      </button>
      <button className="btn btn-small btn-ghost" onClick={onLobby}>
        {t("Lobby")}
      </button>
      <button className="btn btn-small btn-ghost" onClick={onCity}>
        <Icon name="tower" size={14} /> {t("City")}
      </button>
    </div>
  );
}
