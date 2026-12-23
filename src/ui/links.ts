import { openUrl } from "@tauri-apps/plugin-opener";
import { backend } from "../backend";

/** Opens a web page in the user's own browser, never inside the app. */
export function openLink(url: string) {
  if (!/^https:\/\//.test(url)) return;
  if (backend.kind === "desktop") void openUrl(url);
  else window.open(url, "_blank", "noopener");
}
