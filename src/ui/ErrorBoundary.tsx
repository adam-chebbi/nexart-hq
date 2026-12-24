import { Component, type ReactNode } from "react";
import { t } from "../i18n";
import { report } from "./report";

interface Props {
  children: ReactNode;
}

/**
 * If one screen fails, the rest of the app keeps working and nothing is lost:
 * every change is already on disk before the screen shows it.
 */
export class ErrorBoundary extends Component<Props, { error: Error | null; stack: string }> {
  state = { error: null as Error | null, stack: "" };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: { componentStack?: string | null }) {
    console.error("Screen failed:", error);
    this.setState({ stack: `${error.stack ?? error.message}\n${info.componentStack ?? ""}` });
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="page">
        <div className="alert alert-error error-boundary" role="alert">
          <div className="alert-body">
            <h2 className="title">{t("This screen ran into a problem")}</h2>
            <p>{t("Your company files are safe: every change is saved before it is shown. Try the screen again, or switch to another one.")}</p>
            <p className="caption">
              <code>{this.state.error.message}</code>
            </p>
            <div className="alert-actions">
              <button className="btn btn-primary" onClick={() => this.setState({ error: null, stack: "" })}>
                {t("Try again")}
              </button>
              <button className="btn" onClick={() => report("bug", `Screen error: ${this.state.error?.message ?? ""}`, this.state.stack)}>
                {t("Report this problem")}
              </button>
            </div>
            <p className="caption">{t("Opens a ready-made report on GitHub. Names, emails, keys and folder names are removed; you read it before sending.")}</p>
          </div>
        </div>
      </div>
    );
  }
}
