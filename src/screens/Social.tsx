import { useEffect, useMemo, useState } from "react";
import { backend } from "../backend";
import { systemPrompt } from "../domain/prompts";
import { NETWORKS, adapt, isoDay, length, networkInfo, parseAdapted, publishesDirectly, shiftDay, textFor, weekOf } from "../domain/social";
import { SocialComments, SocialResults } from "./SocialInbox";
import type { NetworkId, Post, PostInput } from "../domain/types";
import { fmtDate, t, tn, locale } from "../i18n";
import { skillsFor, useStore } from "../store";
import { openLink } from "../ui/links";
import { Alert, confirmAction, Pill, Tabs } from "../design/kit";
import { MediaLibrary, MediaPicker } from "./Media";

// Known messages are translated; others (from providers or the system) are shown as they come.
const message = (e: unknown) => t(e instanceof Error ? e.message : String(e));
const today = () => isoDay(new Date());

const blank = (date: string): PostInput => ({ title: "", text: "", variants: {}, networks: ["instagram", "facebook"], date, time: null });

/** Social Desk (PRD 10.9): write once, adapt for each network, approve once. */
export function SocialScreen() {
  const { snapshot, apply } = useStore();
  const [tab, setTab] = useState<"calendar" | "media" | "comments" | "results" | "accounts">("calendar");
  const [day, setDay] = useState(today());
  const [editing, setEditing] = useState<PostInput | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [accounts, setAccounts] = useState<Partial<Record<NetworkId, string>>>({});

  useEffect(() => {
    backend.socialAccounts().then(setAccounts, () => setAccounts({}));
  }, []);

  const posts = snapshot?.state.posts ?? [];
  const week = weekOf(day);
  const inWeek = posts.filter((p) => week.includes(p.date));
  const drafts = inWeek.filter((p) => p.status === "draft");
  if (!snapshot) return null;

  const move = (id: string, date: string) => {
    const p = posts.find((x) => x.id === id);
    if (p && p.date !== date) void apply(() => backend.socialSave({ ...p, date }));
  };

  return (
    <div className="page page-wide social">
      <header className="page-head">
        <div>
          <h1 className="title page-title">{t("Social Desk")}</h1>
          <p className="muted">{t("Write once, adapt for each network, approve once. Nothing is published without your approval.")}</p>
        </div>
        <Tabs<"calendar" | "media" | "comments" | "results" | "accounts">
          label={t("Social Desk")}
          value={tab}
          onChange={setTab}
          items={[
            { id: "calendar", label: t("Calendar") },
            { id: "media", label: t("Media") },
            { id: "comments", label: t("Comments") },
            { id: "results", label: t("Results") },
            { id: "accounts", label: t("Accounts") },
          ]}
        />
      </header>

      {tab === "media" ? (
        <MediaLibrary />
      ) : tab === "accounts" ? (
        <Accounts accounts={accounts} onChange={setAccounts} />
      ) : tab === "comments" ? (
        <SocialComments accounts={accounts} />
      ) : tab === "results" ? (
        <SocialResults />
      ) : (
        <>
          <div className="week-bar">
            <button className="btn btn-small" onClick={() => setDay(shiftDay(day, -7))} aria-label={t("Previous week")}>
              ←
            </button>
            <strong>
              {fmtDate(new Date(`${week[0]}T12:00:00`).getTime(), { day: "numeric", month: "short" })} – {fmtDate(new Date(`${week[6]}T12:00:00`).getTime(), { day: "numeric", month: "short", year: "numeric" })}
            </strong>
            <button className="btn btn-small" onClick={() => setDay(shiftDay(day, 7))} aria-label={t("Next week")}>
              →
            </button>
            <button className="btn btn-small btn-ghost" onClick={() => setDay(today())}>
              {t("This week")}
            </button>
            <span className="spacer" />
            <button
              className="btn btn-primary btn-small"
              disabled={!drafts.length}
              onClick={async () => {
                setNote(null);
                if (await apply(() => backend.socialApprove(drafts.map((p) => p.id)))) setNote(tn(drafts.length, "{n} post approved.", "{n} posts approved."));
              }}
            >
              {drafts.length ? tn(drafts.length, "Approve {n} draft", "Approve the {n} drafts of this week") : t("Nothing to approve")}
            </button>
          </div>
          {note && <p className="small">{note}</p>}

          <div className="calendar" role="grid" aria-label={t("Week calendar")}>
            {week.map((d) => (
              <div
                key={d}
                className={`cal-day ${d === today() ? "today" : ""}`}
                role="gridcell"
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  move(e.dataTransfer.getData("text/post"), d);
                }}
              >
                <div className="cal-head">
                  <span>{fmtDate(new Date(`${d}T12:00:00`).getTime(), { weekday: "short", day: "numeric" })}</span>
                  <button className="btn btn-ghost btn-small" onClick={() => setEditing(blank(d))} aria-label={t("New post on this day")}>
                    +
                  </button>
                </div>
                {posts
                  .filter((p) => p.date === d)
                  .map((p) => (
                    <button
                      key={p.id}
                      className={`cal-post ${p.status}`}
                      draggable
                      onDragStart={(e) => e.dataTransfer.setData("text/post", p.id)}
                      onClick={() => setEditing({ ...p })}
                      title={t("Drag to another day")}
                    >
                      <span className={`dot ${p.status === "approved" ? "ok" : "needs"}`} aria-hidden />
                      <span className="cal-title">{p.title}</span>
                      <span className="muted small">
                        {Object.keys(p.published).length}/{p.networks.length} {t("published")}
                      </span>
                    </button>
                  ))}
              </div>
            ))}
          </div>

          {editing && (
            <Editor
              key={editing.id ?? `new-${editing.date}`}
              initial={editing}
              saved={posts.find((p) => p.id === editing.id) ?? null}
              accounts={accounts}
              onClose={() => setEditing(null)}
            />
          )}
          {!editing && !inWeek.length && <p className="muted">{t("No posts this week. Press + on a day to plan one.")}</p>}
        </>
      )}
    </div>
  );
}

function Editor({ initial, saved, accounts, onClose }: { initial: PostInput; saved: Post | null; accounts: Partial<Record<NetworkId, string>>; onClose(): void }) {
  const { snapshot, ai, apply } = useStore();
  const [post, setPost] = useState<PostInput>(initial);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<NetworkId | null>(null);
  const live = saved ?? null;
  const dirty = useMemo(() => JSON.stringify({ ...post, id: undefined }) !== JSON.stringify({ ...initial, id: undefined }), [post, initial]);

  const set = (patch: Partial<PostInput>) => setPost((p) => ({ ...p, ...patch }));
  const toggle = (id: NetworkId) => set({ networks: post.networks.includes(id) ? post.networks.filter((n) => n !== id) : [...post.networks, id] });

  const save = async () => {
    setError(null);
    const ok = await apply(() => backend.socialSave(post));
    if (ok && !post.id) onClose();
  };

  const adaptAll = () => set({ variants: Object.fromEntries(post.networks.map((n) => [n, adapt(post.text, n)])) });

  const adaptWithAi = async () => {
    if (!snapshot || !ai?.provider || !ai.model) return setError(t("Connect an AI provider in Settings first, or use the adaptation by rule."));
    const dept = snapshot.state.departments.find((d) => d.id === "marketing") ?? snapshot.state.departments.find((d) => d.id === "ceo");
    if (!dept) return;
    setBusy("ai");
    setError(null);
    try {
      const skill = skillsFor(snapshot, dept.id).find((k) => k.id === "social-adapt");
      const body = skill ? await backend.skillRead(skill.id).catch(() => null) : null;
      const names = post.networks.map((n) => networkInfo(n).name).join(", ");
      const reply = await backend.aiChat(
        {
          provider: ai.provider,
          model: ai.model,
          system: systemPrompt(snapshot.brief, dept, { active: skill && body ? { title: skill.title, body } : null }),
          messages: [{ role: "user", content: `Adapt this post for: ${names}. One "## Network name" section each, text only.\n\n${post.text}` }],
        },
        dept.id,
      );
      set({ variants: { ...post.variants, ...parseAdapted(reply.text) } });
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(null);
    }
  };

  const copyAndOpen = async (id: NetworkId) => {
    if (!live) return;
    const text = textFor(live, id);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(id);
    } catch {
      setCopied(null);
    }
    const server = id === "mastodon" ? accounts.mastodon : undefined;
    void openLink(networkInfo(id).compose(text, server));
  };

  const publish = async (id: NetworkId) => {
    if (!live) return;
    setBusy(id);
    setError(null);
    await apply(() => backend.socialPublish(live.id, id));
    setBusy(null);
  };

  const approved = live?.status === "approved" && !dirty;

  return (
    <section className="card editor" aria-label={t("Post")}>
      <header className="editor-head">
        <h2 className="title">{post.id ? t("Post") : t("New post")}</h2>
        <Pill tone={approved ? "success" : "neutral"}>{approved ? t("Approved") : t("Draft")}</Pill>
        <span className="spacer" />
        <button className="btn btn-ghost btn-small" onClick={onClose}>
          {t("Close")}
        </button>
      </header>

      <div className="editor-grid">
        <label className="field">
          <span className="small">{t("Title (only for you)")}</span>
          <input value={post.title} onChange={(e) => set({ title: e.target.value })} placeholder={t("Spring candles")} />
        </label>
        <label className="field">
          <span className="small">{t("Day")}</span>
          <input type="date" value={post.date} onChange={(e) => set({ date: e.target.value })} />
        </label>
      </div>
      <label className="field">
        <span className="small">{t("The post")}</span>
        <textarea rows={5} value={post.text} onChange={(e) => set({ text: e.target.value })} placeholder={t("Write it once here. Then adapt it for each network.")} />
      </label>

      <MediaPicker value={post.media ?? []} onChange={(media) => set({ media })} />

      <fieldset className="nets">
        <legend className="small">{t("Networks")}</legend>
        {NETWORKS.map((n) => (
          <label key={n.id} className="check small" title={publishesDirectly(n, accounts) ? t("The app publishes it for you after approval.") : t(n.why)}>
            <input type="checkbox" checked={post.networks.includes(n.id)} onChange={() => toggle(n.id)} />
            {n.name} <Pill tone={publishesDirectly(n, accounts) ? "success" : "neutral"}>{publishesDirectly(n, accounts) ? t("Direct") : t("Assisted")}</Pill>
          </label>
        ))}
      </fieldset>

      <div className="approval-actions">
        <button className="btn btn-small" disabled={!post.text.trim()} onClick={adaptAll}>
          {t("Adapt for each network")}
        </button>
        <button className="btn btn-small" disabled={!post.text.trim() || busy === "ai"} onClick={() => void adaptWithAi()}>
          {busy === "ai" ? t("The Marketing agent is working…") : t("Adapt with AI")}
        </button>
      </div>

      {approved && (post.media ?? []).length > 0 && (
        <p className="muted small">{t("When you publish, attach from the media folder: {files}. Direct publishing sends the text only.", { files: (post.media ?? []).map((m) => m.replace(/^media\//, "")).join(", ") })}</p>
      )}
      <div className="variants">
        {post.networks.map((id) => {
          const info = networkInfo(id);
          const text = post.variants[id] ?? "";
          const n = length(text.trim() ? text : post.text);
          const pub = live?.published[id];
          return (
            <div key={id} className="variant">
              <div className="variant-head">
                <strong>{info.name}</strong>
                <span className={`small ${n > info.limit ? "over" : "muted"}`}>
                  {n.toLocaleString(locale())} / {info.limit.toLocaleString(locale())}
                </span>
              </div>
              <textarea rows={3} value={text} placeholder={t("Same as the post")} onChange={(e) => set({ variants: { ...post.variants, [id]: e.target.value } })} />
              {pub ? (
                <p className="small ok">
                  ✓ {t("Published")} {fmtDate(pub.at, { dateStyle: "short", timeStyle: "short" })} ({pub.how === "direct" ? t("direct") : t("assisted")})
                  {pub.url && (
                    <>
                      {" · "}
                      <button className="link" onClick={() => void openLink(pub.url!)}>
                        {t("Open")}
                      </button>
                    </>
                  )}
                </p>
              ) : approved ? (
                <div className="variant-actions">
                  {publishesDirectly(info, accounts) ? (
                    <button className="btn btn-primary btn-small" disabled={busy === id} onClick={() => void publish(id)}>
                      {busy === id ? t("Publishing…") : t("Publish now as {who}", { who: accounts[id]! })}
                    </button>
                  ) : (
                    <>
                      <button className="btn btn-small" onClick={() => void copyAndOpen(id)}>
                        {t("Copy text and open {name}", { name: info.name })}
                      </button>
                      <button className="btn btn-small btn-ghost" onClick={() => void apply(() => backend.socialMarkPublished(live!.id, id))}>
                        {t("I published it")}
                      </button>
                      {copied === id && <span className="small muted">{t("Copied. Paste it there and press Publish.")}</span>}
                    </>
                  )}
                  {info.mode !== "assisted" && !accounts[id] && <span className="small muted">{t("Connect the account under Accounts to publish directly.")}</span>}
                </div>
              ) : null}
            </div>
          );
        })}
      </div>

      {error && (
        <Alert tone="error">{error}</Alert>
      )}
      <div className="approval-actions">
        <button className="btn btn-primary" disabled={!post.text.trim() || !post.networks.length || (!dirty && !!post.id)} onClick={() => void save()}>
          {post.id ? t("Save changes") : t("Plan this post")}
        </button>
        {live && live.status === "draft" && !dirty && (
          <button className="btn" onClick={() => void apply(() => backend.socialApprove([live.id]))}>
            {t("Approve")}
          </button>
        )}
        {live && (
          <button
            className="btn btn-ghost"
            onClick={async () => {
              if (await confirmAction({ title: t("Remove this post from the plan?"), confirm: t("Remove"), tone: "danger" })) {
                void apply(() => backend.socialDelete(live.id));
                onClose();
              }
            }}
          >
            {t("Remove")}
          </button>
        )}
        {live?.status === "approved" && dirty && <span className="small muted">{t("Saving a change puts the post back to draft, so you approve the final text.")}</span>}
      </div>
    </section>
  );
}

function Accounts({ accounts, onChange }: { accounts: Partial<Record<NetworkId, string>>; onChange(a: Partial<Record<NetworkId, string>>): void }) {
  return (
    <div className="accounts">
      <p className="muted small">{t("Direct publishing works with access you create yourself on each network, for free. Passwords and tokens are kept in the system vault, never in files.")}</p>
      <AccountForm
        id="bluesky"
        connected={accounts.bluesky}
        whoLabel={t("Handle (for example name.bsky.social)")}
        secretLabel={t("App password")}
        help={t("Create an app password in Bluesky: Settings → Privacy and security → App passwords. Never use your main password.")}
        helpUrl="https://bsky.app/settings/app-passwords"
        onChange={onChange}
      />
      <AccountForm
        id="mastodon"
        connected={accounts.mastodon}
        whoLabel={t("Server address (for example https://mastodon.social)")}
        secretLabel={t("Access token")}
        help={t("In Mastodon: Preferences → Development → New application, with the read:statuses and write:statuses permissions. Copy its access token.")}
        onChange={onChange}
      />
      <AccountForm
        id="facebook"
        connected={accounts.facebook}
        whoLabel={t("Page ID")}
        secretLabel={t("Page access token")}
        help={t("In Meta's Graph API Explorer, choose your Page and ask for pages_manage_posts and pages_read_engagement. A long-lived Page token keeps working for months.")}
        helpUrl="https://developers.facebook.com/tools/explorer/"
        onChange={onChange}
      />
      <AccountForm
        id="threads"
        connected={accounts.threads}
        whoLabel={t("Threads user ID (or me)")}
        secretLabel={t("Access token")}
        help={t("Create a Threads app in Meta's developer tools with threads_basic, threads_content_publish, threads_read_replies and threads_manage_insights, then generate a token for your own account.")}
        helpUrl="https://developers.facebook.com/docs/threads/get-started"
        onChange={onChange}
      />
      <AccountForm
        id="linkedin"
        connected={accounts.linkedin}
        whoLabel={t("Author (urn:li:person:… or urn:li:organization:…)")}
        secretLabel={t("Access token")}
        help={t("Create an app on LinkedIn's developer portal, add \"Share on LinkedIn\", and generate a token with w_member_social. Comments and results are not available from LinkedIn.")}
        helpUrl="https://www.linkedin.com/developers/apps"
        onChange={onChange}
      />
      <AccountForm
        id="pinterest"
        connected={accounts.pinterest}
        whoLabel={t("Board ID")}
        secretLabel={t("Access token")}
        help={t("Create an app on Pinterest's developer site and generate a token with pins:write and boards:read. Each pin needs a picture from the media library.")}
        helpUrl="https://developers.pinterest.com/apps/"
        onChange={onChange}
      />
      <AccountForm
        id="telegram"
        connected={accounts.telegram}
        whoLabel={t("Channel (@name or chat ID)")}
        secretLabel={t("Bot token")}
        help={t("Talk to @BotFather in Telegram to create a bot, then add the bot to your channel as an admin who can post.")}
        onChange={onChange}
      />
      <AccountForm
        id="discord"
        connected={accounts.discord}
        whoLabel={t("A name for this channel")}
        secretLabel={t("Webhook address")}
        help={t("In Discord: channel settings → Integrations → Webhooks → New webhook → Copy webhook URL.")}
        onChange={onChange}
      />
      <section className="card settings-block">
        <h2 className="section-h">{t("Assisted networks")}</h2>
        <ul className="plain small">
          {NETWORKS.filter((n) => n.mode === "assisted").map((n) => (
            <li key={n.id}>
              <strong>{n.name}</strong>: {t(n.why)}
            </li>
          ))}
        </ul>
        <p className="muted small">{t("For these, the app copies the approved text and opens the network's own page. You press Publish. No fake clicks, no shared passwords.")}</p>
      </section>
    </div>
  );
}

function AccountForm(props: { id: NetworkId; connected?: string; whoLabel: string; secretLabel: string; help: string; helpUrl?: string; onChange(a: Partial<Record<NetworkId, string>>): void }) {
  const [who, setWho] = useState("");
  const [secret, setSecret] = useState("");
  const [error, setError] = useState<string | null>(null);
  const info = networkInfo(props.id);
  return (
    <section className="card settings-block">
      <h2 className="section-h">
        {info.name} <Pill tone="success">{t("Direct")}</Pill>
      </h2>
      {props.connected ? (
        <p className="small">
          <span className="ok">●</span> {t("Connected as {who}", { who: props.connected })}{" "}
          <button className="btn btn-small btn-ghost" onClick={() => backend.socialDisconnect(props.id).then(props.onChange, (e: unknown) => setError(message(e)))}>
            {t("Disconnect")}
          </button>
        </p>
      ) : (
        <form
          className="account-form"
          onSubmit={(e) => {
            e.preventDefault();
            setError(null);
            backend.socialConnect(props.id, who, secret).then(
              (a) => {
                setSecret("");
                props.onChange(a);
              },
              (err: unknown) => setError(message(err)),
            );
          }}
        >
          <label className="field">
            <span className="small">{props.whoLabel}</span>
            <input value={who} onChange={(e) => setWho(e.target.value)} />
          </label>
          <label className="field">
            <span className="small">{props.secretLabel}</span>
            <input type="password" value={secret} onChange={(e) => setSecret(e.target.value)} autoComplete="off" />
          </label>
          <button className="btn btn-small btn-primary" disabled={!who || !secret}>
            {t("Connect")}
          </button>
        </form>
      )}
      <p className="muted small">
        {props.help}{" "}
        {props.helpUrl && (
          <button className="link" onClick={() => void openLink(props.helpUrl!)}>
            {t("Open")}
          </button>
        )}
      </p>
      {error && <Alert tone="error">{error}</Alert>}
    </section>
  );
}
