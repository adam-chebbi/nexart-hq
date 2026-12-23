mod ai;
mod workspace;

use std::fs;
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::{AppHandle, Manager, State};
use tauri_plugin_opener::OpenerExt;
use ai::{AiState, ChatReply, ChatRequest, ModelInfo, Settings};
use workspace::{NewApproval, NewCompany, Snapshot, Workspace};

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

fn config_dir(app: &AppHandle) -> Result<PathBuf, String> {
    app.path().app_config_dir().map_err(|e| e.to_string())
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

/// Puts a draft on the Approvals desk (for example, one the AI prepared).
#[tauri::command]
fn add_draft(app: AppHandle, state: State<AppState>, draft: NewApproval) -> Result<Snapshot, String> {
    let _guard = state.lock.lock().map_err(|e| e.to_string())?;
    let ws = require(&app)?;
    ws.add_draft(draft)?;
    ws.snapshot()
}

#[tauri::command]
fn ai_status(app: AppHandle) -> Result<ai::Status, String> {
    Ok(ai::status(&config_dir(&app)?))
}

#[tauri::command]
fn ai_save_settings(app: AppHandle, settings: Settings) -> Result<ai::Status, String> {
    let dir = config_dir(&app)?;
    ai::save_settings(&dir, &settings)?;
    Ok(ai::status(&dir))
}

#[tauri::command]
fn ai_set_key(app: AppHandle, provider: String, key: String) -> Result<ai::Status, String> {
    ai::set_key(&provider, &key)?;
    Ok(ai::status(&config_dir(&app)?))
}

#[tauri::command]
fn ai_forget_key(app: AppHandle, provider: String) -> Result<ai::Status, String> {
    ai::forget_key(&provider)?;
    Ok(ai::status(&config_dir(&app)?))
}

#[tauri::command]
async fn ai_models(app: AppHandle, ai_state: State<'_, AiState>, provider: String) -> Result<Vec<ModelInfo>, String> {
    ai::list_models(&ai_state, &config_dir(&app)?, &provider).await
}

/// Sends one request to the chosen provider. When a company is open, the
/// call and its tokens go into the event log (PRD K1).
#[tauri::command]
async fn ai_chat(
    app: AppHandle,
    ai_state: State<'_, AiState>,
    request: ChatRequest,
    department_id: Option<String>,
) -> Result<ChatReply, String> {
    let reply = ai::chat(&ai_state, &config_dir(&app)?, request).await?;
    if let Ok(Some(ws)) = current(&app) {
        let tokens = match (reply.input_tokens, reply.output_tokens) {
            (Some(i), Some(o)) => Some(i + o),
            _ => None,
        };
        let name = ai::provider(&reply.provider).map(|p| p.name).unwrap_or("AI");
        ws.log_ai_call(department_id.as_deref(), name, &reply.model, tokens)?;
    }
    Ok(reply)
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
        .manage(AiState::new())
        .invoke_handler(tauri::generate_handler![
            load_company,
            create_company,
            decide_approval,
            close_company,
            reveal,
            add_draft,
            ai_status,
            ai_save_settings,
            ai_set_key,
            ai_forget_key,
            ai_models,
            ai_chat
        ])
        .run(tauri::generate_context!())
        .expect("error while running Nexart HQ");
}
