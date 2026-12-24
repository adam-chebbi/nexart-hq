# System integration

| Feature | How | Where |
|---|---|---|
| Clipboard | `copyText(text)` writes and confirms with a toast; failure says how to copy by hand | [`kit.tsx`](../../src/design/kit.tsx) |
| Print / PDF | Ctrl+P or palette "Print this page"; `@media print` hides the chrome and prints on white. Invoices have their own print view | [`base.css`](../../src/design/base.css) |
| Files | "Open the folder", "Open" per file, "Copy the path" | Files screen, company menu |
| Notifications | One morning brief a day, opt-in, tested from Settings | Settings → Language and notifications |
| Tray | Keeps running in the tray so the brief can arrive; quit from the tray icon | Settings |
| Updates | Signed updater; a corner notice (`.popover-notice`), never a blocking dialog | [`UpdatePopup.tsx`](../../src/ui/UpdatePopup.tsx) |
| Secrets | API keys and passwords in the system vault, never in files or logs | Rust `keyring` |
| Theme | Follows the choice in the top bar; logos have light and dark files | [`brand.tsx`](../../src/ui/brand.tsx) |
| Window | Native title bar and resizing; size limits in `tauri.conf.json` | |

Rules: never block the window for something the system can do in the
background; always say where a file went; never open a URL without the owner
clicking a link.
