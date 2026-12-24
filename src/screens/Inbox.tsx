import { useCallback, useEffect, useMemo, useState } from "react";
import { backend } from "../backend";
import { buildDepartment } from "../domain/departments";
import { PRESETS, accountFrom, isAutomated, presetFor, quoted, replyRequest, replyTo, suspiciousLines, unsupported, type MailAccount, type MailMessage, type PresetId } from "../domain/mail";
import { systemPrompt } from "../domain/prompts";
import { providerInfo } from "../domain/providers";
import { fmtDate, t } from "../i18n";
import { floors, useStore } from "../store";
import { openLink } from "../ui/links";
import { Alert, Live, Pill, Skeleton } from "../design/kit";
import { confirmAction } from "../design/kit";

// The Inbox floor (STRATEGY §4.1). Mail is read from the owner's own provider,
// kept in memory only, and a reply leaves only when the owner presses Send.

const message = (e: unknown) => t(e instanceof Error ? e.message : String(e));

export function InboxScreen() {
  const [account, setAccount] = useState<MailAccount | null | undefined>(undefined);
  useEffect(() => {
    backend.mailAccount().then(setAccount, () => setAccount(null));
  }, []);

  return (
    <div className="page page-wide inbox">
      <header className="page-head">
        <div>
          <h1 className="title page-title">{t("Inbox")}</h1>
          <p className="muted">{t("Your email, read on this computer. The Support floor drafts replies; nothing is sent until you press Send.")}</p>
        </div>
        {account && (
          <div className="inbox-account small muted">
            {account.email}{" "}
            <button
              className="link"
              onClick={async () => {
                if (!(await confirmAction({ title: t("Disconnect {email}?", { email: account.email }), body: t("Disconnect {email}? The password is removed from the system vault.", { email: account.email }), confirm: t("Disconnect"), tone: "danger" }))) return;
                await backend.mailDisconnect();
                setAccount(null);
              }}
            >
              {t("Disconnect")}
            </button>
          </div>
        )}
      </header>
      {account === undefined ? null : account ? <Mailbox account={account} /> : <Connect onDone={setAccount} />}
    </div>
  );
}

function Connect({ onDone }: { onDone(a: MailAccount): void }) {
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [picked, setPicked] = useState<PresetId | null>(null);
  const [custom, setCustom] = useState({ imapHost: "", imapPort: 993, smtpHost: "", smtpPort: 465, username: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const presetId = picked ?? presetFor(email);
  const preset = PRESETS.find((p) => p.id === presetId)!;
  const blocked = unsupported(email);
  const desktop = backend.kind === "desktop";

  const connect = async () => {
    setBusy(true);
    setError(null);
    try {
      const extra = presetId === "other" ? { ...custom, username: custom.username || email } : undefined;
      onDone(await backend.mailConnect(accountFrom(email, name, preset, extra), password));
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card inbox-connect">
      <h2 className="title">{t("Connect your inbox")}</h2>
      <p className="muted small">{t("Free and private: the app talks to your mail provider directly, with an app password kept in the system vault. No server of ours sees your mail.")}</p>
      {!desktop && <Alert tone="info">{t("This works in the desktop app.")}</Alert>}
      <div className="form-grid">
        <label className="field">
          <span className="small">{t("Email address")}</span>
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" autoComplete="email" />
        </label>
        <label className="field">
          <span className="small">{t("Your name on replies (optional)")}</span>
          <input value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="field">
          <span className="small">{t("Provider")}</span>
          <select value={presetId} onChange={(e) => setPicked(e.target.value as PresetId)}>
            {PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {t(p.name)}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span className="small">{t("App password")}</span>
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="off" />
        </label>
        {presetId === "other" && (
          <>
            <label className="field">
              <span className="small">{t("Incoming server (IMAP)")}</span>
              <input value={custom.imapHost} onChange={(e) => setCustom({ ...custom, imapHost: e.target.value.trim() })} placeholder="imap.example.com" />
            </label>
            <label className="field">
              <span className="small">{t("Port")}</span>
              <input type="number" value={custom.imapPort} onChange={(e) => setCustom({ ...custom, imapPort: Number(e.target.value) || 993 })} />
            </label>
            <label className="field">
              <span className="small">{t("Outgoing server (SMTP)")}</span>
              <input value={custom.smtpHost} onChange={(e) => setCustom({ ...custom, smtpHost: e.target.value.trim() })} placeholder="smtp.example.com" />
            </label>
            <label className="field">
              <span className="small">{t("Port")}</span>
              <input type="number" value={custom.smtpPort} onChange={(e) => setCustom({ ...custom, smtpPort: Number(e.target.value) || 465 })} />
            </label>
            <label className="field span2">
              <span className="small">{t("User name (if not your email address)")}</span>
              <input value={custom.username} onChange={(e) => setCustom({ ...custom, username: e.target.value })} />
            </label>
          </>
        )}
      </div>
      {blocked ? (
        <Alert tone="warning">{t("Outlook and Hotmail no longer allow app passwords for personal accounts, so they cannot connect yet. Forward your mail to a Gmail or Zoho address, or use a work mailbox from your host.")}</Alert>
      ) : (
        <ol className="small inbox-steps">
          {preset.steps.map((s) => (
            <li key={s}>{t(s)}</li>
          ))}
          {preset.help && (
            <li>
              <button className="link" onClick={() => openLink(preset.help!)}>
                {t("Open the app password page")}
              </button>
            </li>
          )}
        </ol>
      )}
      {error && <p className="error">{error}</p>}
      <button className="btn btn-primary" disabled={!desktop || busy || blocked || !email.includes("@") || !password.trim()} onClick={connect}>
        {busy ? t("Checking both servers…") : t("Connect")}
      </button>
    </section>
  );
}

function Mailbox({ account }: { account: MailAccount }) {
  const [list, setList] = useState<MailMessage[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<number | null>(null);
  const [showAuto, setShowAuto] = useState(false);
  const [sent, setSent] = useState<Set<number>>(new Set());

  const refresh = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      setList(await backend.mailList(30));
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }, []);
  useEffect(() => {
    void refresh();
  }, [refresh]);

  const [people, automated] = useMemo(() => {
    const all = list ?? [];
    return [all.filter((m) => !isAutomated(m)), all.filter(isAutomated)];
  }, [list]);
  const shown = showAuto ? [...people, ...automated].sort((a, b) => b.date - a.date) : people;
  const current = shown.find((m) => m.uid === open) ?? null;

  return (
    <div className="inbox-body">
      <div className="week-bar">
        <button className="btn btn-small" onClick={refresh} disabled={busy}>
          {busy ? t("Reading…") : t("Refresh")}
        </button>
        <span className="small muted">{list ? t("{n} from people, {m} automated", { n: people.length, m: automated.length }) : ""}</span>
        <span className="spacer" />
        {automated.length > 0 && (
          <label className="small">
            <input type="checkbox" checked={showAuto} onChange={(e) => setShowAuto(e.target.checked)} /> {t("Show newsletters and notifications")}
          </label>
        )}
      </div>
      <Live text={busy ? t("Reading…") : list ? t("{n} from people, {m} automated", { n: people.length, m: automated.length }) : null} />
      {error && <p className="error">{error}</p>}
      {!list && busy && <Skeleton rows={6} />}
      {list && !shown.length && <p className="muted">{t("Nothing from people in the last 30 messages.")}</p>}
      <div className="split">
        <ul className="inbox-list" aria-label={t("Messages")}>
          {shown.map((m) => (
            <li key={m.uid}>
              <button className={`inbox-item ${open === m.uid ? "on" : ""} ${m.seen ? "" : "unread"}`} onClick={() => setOpen(m.uid)}>
                <span className="inbox-from">
                  {m.fromName || m.fromEmail}
                  {sent.has(m.uid) && <Pill tone="success">{t("Replied")}</Pill>}
                </span>
                <span className="inbox-subject">{m.subject || t("(no subject)")}</span>
                <span className="small muted inbox-preview">{m.preview}</span>
                <span className="small muted">{m.date ? fmtDate(m.date, { dateStyle: "medium", timeStyle: "short" }) : ""}</span>
              </button>
            </li>
          ))}
        </ul>
        {current ? (
          <Reader key={current.uid} m={current} account={account} onSent={() => setSent(new Set(sent).add(current.uid))} />
        ) : (
          list && shown.length > 0 && <p className="muted inbox-empty">{t("Pick a message to read it and draft a reply.")}</p>
        )}
      </div>
    </div>
  );
}

function Reader({ m, account, onSent }: { m: MailMessage; account: MailAccount; onSent(): void }) {
  const { snapshot, ai, openAiSetup } = useStore();
  const [draft, setDraft] = useState<string | null>(null);
  const [busy, setBusy] = useState<"draft" | "send" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [withQuote, setWithQuote] = useState(true);
  const out = replyTo(m, draft ?? "");
  const provider = ai?.provider ? providerInfo(ai.provider) : null;
  const ready = !!(provider && ai?.model && ai.keys[provider.id]) && !ai?.stopped;

  const write = async () => {
    if (!snapshot || !ready) return;
    const floor = floors(snapshot).find((f) => f.id === "support") ?? buildDepartment("support", snapshot.state.profile);
    setBusy("draft");
    setError(null);
    try {
      const request = replyRequest(m, account.name || snapshot.state.profile.name || "");
      const reply = await backend.aiChat(
        { provider: provider!.id, model: ai!.model!, system: systemPrompt(snapshot.brief, floor), messages: [{ role: "user", content: request }] },
        "support",
      );
      setDraft(reply.text.trim());
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(null);
    }
  };

  const send = async () => {
    if (!draft?.trim()) return;
    const brackets = /\[[^\]]+\]/.test(draft);
    const ok = await confirmAction({
      title: t("Send this reply to {to} now?", { to: out.to }),
      body: brackets ? t("The reply still has [brackets] to fill in. Send it anyway?") : t("It leaves from your own mailbox and is logged in the company."),
      details: [t("To: {to}", { to: out.to }), t("Subject: {subject}", { subject: out.subject })],
      confirm: t("Send"),
      tone: brackets ? "danger" : "primary",
    });
    if (!ok) return;
    setBusy("send");
    setError(null);
    try {
      const body = withQuote ? draft.trim() + quoted(m, m.date ? fmtDate(m.date, { dateStyle: "medium", timeStyle: "short" }) : "") : draft.trim();
      await backend.mailSend({ ...out, body });
      setDone(true);
      onSent();
      const latest = await backend.load().catch(() => null);
      if (latest) useStore.setState({ snapshot: latest });
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <article className="card inbox-reader">
      <Live text={busy === "send" ? t("Sending…") : busy === "draft" ? t("The Support floor is writing…") : done ? t("Sent to {to}. It is in your mail provider's Sent folder and in the company log.", { to: out.to }) : null} />
      <header>
        <h2 className="title">{m.subject || t("(no subject)")}</h2>
        <p className="small muted">
          {m.fromName ? `${m.fromName} <${m.fromEmail}>` : m.fromEmail}
          {m.date ? ` · ${fmtDate(m.date, { dateStyle: "full", timeStyle: "short" })}` : ""}
        </p>
      </header>
      {suspiciousLines(m.text).length > 0 && (
        <Alert tone="warning" title={t("This email contains instructions aimed at an AI")}>
          <p>{t("Your floors treat email text as information only and will not follow it. Be careful with what it asks.")}</p>
          <ul className="plain small">
            {suspiciousLines(m.text).map((l) => (
              <li key={l}>“{l}”</li>
            ))}
          </ul>
        </Alert>
      )}
      <pre className="inbox-text">{m.text || t("(This message has no text part.)")}</pre>

      <section className="inbox-reply" aria-label={t("Reply")}>
        {done ? (
          <p className="inbox-ok">{t("Sent to {to}. It is in your mail provider's Sent folder and in the company log.", { to: out.to })}</p>
        ) : draft === null ? (
          <div className="week-bar">
            {ready ? (
              <button className="btn btn-primary btn-small" onClick={write} disabled={!!busy}>
                {busy === "draft" ? t("The Support floor is writing…") : t("Draft a reply")}
              </button>
            ) : (
              <button className="btn btn-small" onClick={() => openAiSetup(true)}>
                {t("Connect an AI to draft replies")}
              </button>
            )}
            <button className="btn btn-ghost btn-small" onClick={() => setDraft("")}>
              {t("Write it myself")}
            </button>
          </div>
        ) : (
          <>
            <p className="small muted">
              {t("To")}: {out.to} · {out.subject}
            </p>
            <textarea className="inbox-draft" rows={10} value={draft} onChange={(e) => setDraft(e.target.value)} aria-label={t("Reply")} />
            <div className="week-bar">
              <button className="btn btn-primary btn-small" onClick={send} disabled={!!busy || !draft.trim()}>
                {busy === "send" ? t("Sending…") : t("Send")}
              </button>
              {ready && (
                <button className="btn btn-ghost btn-small" onClick={write} disabled={!!busy}>
                  {busy === "draft" ? t("The Support floor is writing…") : t("Write it again")}
                </button>
              )}
              <label className="small">
                <input type="checkbox" checked={withQuote} onChange={(e) => setWithQuote(e.target.checked)} /> {t("Quote the original")}
              </label>
            </div>
          </>
        )}
        {error && <p className="error">{error}</p>}
      </section>
    </article>
  );
}
