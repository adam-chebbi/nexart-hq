//! Tray icon and "keep running when closed" (STRATEGY §2.7), so the morning
//! brief and reminders can arrive while the window is closed. Menu labels
//! are set by the interface, in its language.

use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, Wry};

pub struct TrayState {
    /// Closing the window hides it; "Quit" in the tray ends the app.
    pub keep: AtomicBool,
    items: Mutex<Option<[MenuItem<Wry>; 3]>>,
}

impl TrayState {
    pub fn new() -> Self {
        Self { keep: AtomicBool::new(true), items: Mutex::new(None) }
    }
}

pub fn show(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
}

pub fn build(app: &AppHandle) -> tauri::Result<()> {
    let open = MenuItem::with_id(app, "open", "Open Nexart HQ", true, None::<&str>)?;
    let stop = MenuItem::with_id(app, "stop", "Stop all AI work", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&open, &stop, &quit])?;
    let mut tray = TrayIconBuilder::with_id("main")
        .tooltip("Nexart HQ")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "open" => show(app),
            // The interface runs the same stop as the top-bar button.
            "stop" => {
                show(app);
                let _ = app.emit("tray-stop-ai", ());
            }
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
                show(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    if let Ok(mut items) = app.state::<TrayState>().items.lock() {
        *items = Some([open, stop, quit]);
    }
    Ok(())
}

/// Sets "keep running when closed" and the menu text in the interface language.
#[tauri::command]
pub fn tray_set(app: AppHandle, keep: bool, labels: [String; 3]) -> Result<(), String> {
    let state = app.state::<TrayState>();
    state.keep.store(keep, Ordering::Relaxed);
    if let Some(items) = state.items.lock().map_err(|e| e.to_string())?.as_ref() {
        for (item, text) in items.iter().zip(labels.iter()) {
            item.set_text(text).map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}
