mod workspace;

use std::fs;
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::{AppHandle, Manager, State};
use tauri_plugin_opener::OpenerExt;
use workspace::{NewCompany, Snapshot, Workspace};

/// Remembers which company folder is open between launches.
const POINTER_FILE: &str = "current-company.txt";
const COMPANIES_DIR: &str = "Nexart HQ";

/// One lock around every write so two commands never edit the folder at once.
struct AppState {
    lock: Mutex<()>,
}

fn pointer_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join(POINTER_FILE))
}

fn current(app: &AppHandle) -> Result<Option<Workspace>, String> {
    let pointer = pointer_path(app)?;
    let Ok(text) = fs::read_to_string(pointer) else { return Ok(None) };
    let ws = Workspace::open(PathBuf::from(text.trim()));
    Ok(ws.exists().then_some(ws))
}

fn require(app: &AppHandle) -> Result<Workspace, String> {
    current(app)?.ok_or_else(|| "No company is open yet.".to_string())
}

#[tauri::command]
fn load_company(app: AppHandle) -> Result<Option<Snapshot>, String> {
    current(&app)?.map(|ws| ws.snapshot()).transpose()
}

#[tauri::command]
fn create_company(app: AppHandle, state: State<AppState>, input: NewCompany) -> Result<Snapshot, String> {
    let _guard = state.lock.lock().map_err(|e| e.to_string())?;
    let parent = app.path().document_dir().map_err(|e| e.to_string())?.join(COMPANIES_DIR);
    fs::create_dir_all(&parent).map_err(|e| e.to_string())?;
    let root = Workspace::fresh_root(&parent, &input.name);
    let ws = Workspace::create(root, input)?;
    fs::write(pointer_path(&app)?, ws.root().to_string_lossy().as_bytes()).map_err(|e| e.to_string())?;
    ws.snapshot()
}

#[tauri::command]
fn decide_approval(
    app: AppHandle,
    state: State<AppState>,
    id: String,
    approve: bool,
    edited: Option<String>,
) -> Result<Snapshot, String> {
    let _guard = state.lock.lock().map_err(|e| e.to_string())?;
    let ws = require(&app)?;
    ws.decide(&id, approve, edited)?;
    ws.snapshot()
}

/// Closes the company in the app. Never deletes files: the folder stays
/// where it is and can be opened again.
#[tauri::command]
fn close_company(app: AppHandle) -> Result<(), String> {
    let pointer = pointer_path(&app)?;
    if pointer.exists() {
        fs::remove_file(pointer).map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// Opens the company folder, or a file inside it, with the system's own app.
#[tauri::command]
fn reveal(app: AppHandle, relative: Option<String>) -> Result<(), String> {
    let ws = require(&app)?;
    let mut target = ws.root().to_path_buf();
    if let Some(rel) = relative {
        // Stay inside the company folder (PRD X2).
        if rel.split(['/', '\\']).any(|part| part == "..") {
            return Err("That path leaves the company folder.".into());
        }
        target = target.join(rel);
    }
    app.opener()
        .open_path(target.to_string_lossy(), None::<&str>)
        .map_err(|e| e.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .manage(AppState { lock: Mutex::new(()) })
        .invoke_handler(tauri::generate_handler![
            load_company,
            create_company,
            decide_approval,
            close_company,
            reveal
        ])
        .run(tauri::generate_context!())
        .expect("error while running Nexart HQ");
}
