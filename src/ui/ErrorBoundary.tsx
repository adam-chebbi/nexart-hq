import { Component, type ReactNode } from "react";
import { t } from "../i18n";

interface Props {
  children: ReactNode;
}

/**
 * If one screen fails, the rest of the app keeps working and nothing is lost:
 * every change is already on disk before the screen shows it.
 */
export class ErrorBoundary extends Component<Props, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error) {
    console.error("Screen failed:", error);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="page">
        <div className="card panel-warn" role="alert" style={{ padding: 20, maxWidth: 560 }}>
          <h2 className="title">{t("This screen ran into a problem")}</h2>
          <p>{t("Your company files are safe: every change is saved before it is shown. Try the screen again, or switch to another one.")}</p>
          <p className="muted small">
            <code>{this.state.error.message}</code>
          </p>
          <button className="btn btn-primary" onClick={() => this.setState({ error: null })}>
            {t("Try again")}
          </button>
        </div>
      </div>
    );
  }
}
