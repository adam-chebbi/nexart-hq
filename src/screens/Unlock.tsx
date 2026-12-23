import { useState } from "react";
import { t } from "../i18n";
import { useStore } from "../store";
import { Mark } from "../ui/brand";

/** PRD X9: an encrypted company opens only with its password. */
export function Unlock({ name }: { name: string }) {
  const { unlock, error, clearError, closeCompany } = useStore();
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(false);
  const [busy, setBusy] = useState(false);

  const go = async () => {
    if (!password) return;
    setBusy(true);
    clearError();
    await unlock(password, remember);
    setBusy(false);
  };

  return (
    <div className="unlock">
      <form
        className="card unlock-card"
        onSubmit={(e) => {
          e.preventDefault();
          void go();
        }}
      >
        <Mark size={44} />
        <h1 className="title">{t("{name} is locked", { name: name || t("This company") })}</h1>
        <p className="muted">{t("Its records are encrypted with a password. Enter it to open the company.")}</p>
        <label className="field">
          <span className="small">{t("Password")}</span>
          <input type="password" autoFocus autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        <label className="check small">
          <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
          {t("Remember on this computer (the key is kept in the system vault)")}
        </label>
        {error && (
          <p className="panel-warn small" role="alert">
            {error}
          </p>
        )}
        <button className="btn btn-primary" disabled={busy || !password}>
          {busy ? t("Opening…") : t("Open")}
        </button>
        <button
          type="button"
          className="link small"
          onClick={() => {
            useStore.setState({ locked: null });
            void closeCompany();
          }}
        >
          {t("Open or start another company")}
        </button>
      </form>
    </div>
  );
}
