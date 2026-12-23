mod ai;
mod saver;
mod skills;
mod workspace;

use std::fs;
use std::path::PathBuf;
use std::sync::Mutex;
use std::sync::atomic::Ordering;
use tauri::{AppHandle, Manager, State};
use tauri_plugin_opener::OpenerExt;
use ai::{AiState, ChatReply, ChatRequest, ModelInfo, Settings};
use skills::CatalogEntry;
use workspace::{Department, NewApproval, NewCompany, Snapshot, Workspace};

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

/// The starter skills ship inside the installer as resources (PRD S7).
fn skills_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let bundled = app.path().resource_dir().map_err(|e| e.to_string())?.join("skills");
    if bundled.join("catalog.json").is_file() {
        return Ok(bundled);
    }
    // While developing, read them from the source tree.
    let source = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("..").join("skills");
    if cfg!(debug_assertions) && source.join("catalog.json").is_file() {
        return Ok(source);
    }
    Err("The starter skills are missing from this installation. Reinstall Nexart HQ.".into())
}

/// Installs the catalog skills for the given floors that are not installed yet.
/// A skill that fails its checks is skipped and reported in the event log.
fn install_for_floors(app: &AppHandle, ws: &Workspace, floors: &[String]) -> Result<(), String> {
    let dir = skills_dir(app)?;
    let catalog = skills::catalog(&dir)?;
    let mut state = ws.load_state()?;
    let mut added = Vec::new();
    for entry in catalog.iter().filter(|e| floors.contains(&e.department)) {
        if state.skills.iter().any(|s| s.id == entry.id) {
            continue;
        }
        match skills::install(&dir, ws.root(), entry, workspace::now_ms()) {
            Ok(rec) => added.push(rec),
            Err(why) => ws.append_event("skill_blocked", Some(&entry.department), &why)?,
        }
    }
    if added.is_empty() {
        return Ok(());
    }
    state.skills.extend(added.iter().cloned());
    ws.save_state(&state)?;
    for s in &added {
        ws.append_event("skill_installed", Some(&s.department), &format!("Learned \"{}\" (version {})", s.title, s.version))?;
    }
    Ok(())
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
    let floors: Vec<String> = input.departments.iter().map(|d| d.id.clone()).collect();
    let ws = Workspace::create(root, input)?;
    fs::write(pointer_path(&app)?, ws.root().to_string_lossy().as_bytes()).map_err(|e| e.to_string())?;
    // Each floor moves in with its starter skills. A missing catalog must not
    // stop the company from opening, so it is logged instead.
    if let Err(why) = install_for_floors(&app, &ws, &floors) {
        ws.append_event("skill_blocked", None, &why)?;
    }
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
fn add_floor(app: AppHandle, state: State<AppState>, department: Department) -> Result<Snapshot, String> {
    let _guard = state.lock.lock().map_err(|e| e.to_string())?;
    let ws = require(&app)?;
    let id = department.id.clone();
    ws.add_department(department)?;
    if let Err(why) = install_for_floors(&app, &ws, &[id]) {
        ws.append_event("skill_blocked", None, &why)?;
    }
    ws.snapshot()
}

#[tauri::command]
fn remove_floor(app: AppHandle, state: State<AppState>, id: String) -> Result<Snapshot, String> {
    let _guard = state.lock.lock().map_err(|e| e.to_string())?;
    let ws = require(&app)?;
    ws.remove_department(&id)?;
    ws.snapshot()
}

// ---------- skills ----------

#[tauri::command]
fn skills_catalog(app: AppHandle) -> Result<Vec<CatalogEntry>, String> {
    skills::catalog(&skills_dir(&app)?)
}

#[tauri::command]
fn skill_install(app: AppHandle, state: State<AppState>, id: String) -> Result<Snapshot, String> {
    let _guard = state.lock.lock().map_err(|e| e.to_string())?;
    let ws = require(&app)?;
    let dir = skills_dir(&app)?;
    let entry = skills::catalog(&dir)?
        .into_iter()
        .find(|e| e.id == id)
        .ok_or_else(|| format!("No skill called {id} in the catalog."))?;
    let rec = skills::install(&dir, ws.root(), &entry, workspace::now_ms())?;
    let mut st = ws.load_state()?;
    st.skills.retain(|s| s.id != rec.id);
    st.skills.push(rec.clone());
    ws.save_state(&st)?;
    ws.append_event("skill_installed", Some(&rec.department), &format!("Learned \"{}\" (version {})", rec.title, rec.version))?;
    ws.snapshot()
}

#[tauri::command]
fn skill_remove(app: AppHandle, state: State<AppState>, id: String) -> Result<Snapshot, String> {
    let _guard = state.lock.lock().map_err(|e| e.to_string())?;
    let ws = require(&app)?;
    let mut st = ws.load_state()?;
    let Some(rec) = st.skills.iter().find(|s| s.id == id).cloned() else {
        return Err("That skill is not installed.".into());
    };
    skills::uninstall(ws.root(), &id)?;
    st.skills.retain(|s| s.id != id);
    ws.save_state(&st)?;
    ws.append_event("skill_removed", Some(&rec.department), &format!("Put \"{}\" away (the file is kept in .nexart/removed-skills)", rec.title))?;
    ws.snapshot()
}

/// The instructions of one installed skill, without its frontmatter.
#[tauri::command]
fn skill_read(app: AppHandle, id: String) -> Result<String, String> {
    let ws = require(&app)?;
    let text = skills::read(ws.root(), &id)?;
    Ok(skills::body(&text).to_string())
}

// ---------- AI ----------

#[tauri::command]
fn ai_status(app: AppHandle, ai_state: State<AiState>) -> Result<ai::Status, String> {
    let mut s = ai::status(&config_dir(&app)?);
    s.stopped = ai_state.stopped.load(Ordering::SeqCst);
    Ok(s)
}

#[tauri::command]
fn ai_save_settings(app: AppHandle, ai_state: State<AiState>, settings: Settings) -> Result<ai::Status, String> {
    let dir = config_dir(&app)?;
    ai::save_settings(&dir, &settings)?;
    ai_status(app, ai_state)
}

#[tauri::command]
fn ai_set_key(app: AppHandle, ai_state: State<AiState>, provider: String, key: String) -> Result<ai::Status, String> {
    ai::set_key(&provider, &key)?;
    ai_status(app, ai_state)
}

#[tauri::command]
fn ai_forget_key(app: AppHandle, ai_state: State<AiState>, provider: String) -> Result<ai::Status, String> {
    ai::forget_key(&provider)?;
    ai_status(app, ai_state)
}

#[tauri::command]
async fn ai_models(app: AppHandle, ai_state: State<'_, AiState>, provider: String) -> Result<Vec<ModelInfo>, String> {
    ai::list_models(&ai_state, &config_dir(&app)?, &provider).await
}

/// Sends one request through the Token Saver to the chosen provider.
/// The core cleans the input, trims old turns, caps the answer, answers
/// from the cache when it can, enforces the budget, and records the usage.
#[tauri::command]
async fn ai_chat(
    app: AppHandle,
    ai_state: State<'_, AiState>,
    mut request: ChatRequest,
    department_id: Option<String>,
    baseline_tokens: Option<i64>,
    fresh: Option<bool>,
) -> Result<ChatReply, String> {
    if ai_state.stopped.load(Ordering::SeqCst) {
        return Err("AI work is stopped. Press \"Resume AI\" when you are ready.".into());
    }
    let dir = config_dir(&app)?;
    let settings = ai::load_settings(&dir);
    let level = settings.saver;
    let ws = current(&app)?;

    request.system = saver::clean(&request.system);
    request.messages = saver::trim_history(request.messages, level.memory());
    request.max_tokens = level.max_output();
    let baseline = baseline_tokens.unwrap_or_else(|| {
        saver::estimate(request.system.len() + request.messages.iter().map(|m| m.content.len()).sum::<usize>())
    });
    let key = saver::cache_key(&request.provider, &request.model, &request.system, &request.messages);
    let name = ai::provider(&request.provider).map(|p| p.name).unwrap_or("AI");
    let dept = department_id.as_deref();

    if let Some(ws) = &ws {
        let data = ws.data_dir();
        let used: i64 = saver::read_usage(&data, workspace::now_ms().saturating_sub(saver::WINDOW_MS))
            .iter()
            .map(|u| u.input_tokens + u.output_tokens)
            .sum();
        saver::check_budget(used, settings.budget)?;

        let hit = if fresh.unwrap_or(false) { None } else { saver::cache_get(&data, &key, workspace::now_ms()) };
        if let Some(mut hit) = hit {
            hit.cached = true;
            let full = hit.input_tokens.unwrap_or(baseline) + hit.output_tokens.unwrap_or(0);
            saver::record(&data, &saver::UsageLine {
                at: workspace::now_ms(),
                department_id: department_id.clone(),
                provider: hit.provider.clone(),
                model: hit.model.clone(),
                baseline_tokens: full,
                cached: true,
                ..Default::default()
            })?;
            ws.log_ai_call(dept, name, &hit.model, Some(0))?;
            return Ok(hit);
        }
    }

    // Run the call as a task the emergency stop can cancel.
    let handle_app = app.clone();
    let task = tauri::async_runtime::spawn(async move {
        let st = handle_app.state::<AiState>();
        ai::chat(&st, &dir, request).await
    });
    let abort = task.inner().abort_handle();
    ai_state.running.lock().map_err(|e| e.to_string())?.push(abort.clone());
    let outcome = task.await;
    ai_state.running.lock().map_err(|e| e.to_string())?.retain(|h| h.id() != abort.id());
    let reply = match outcome {
        Ok(r) => r?,
        Err(_) => return Err("Stopped. Nothing from this request was kept.".into()),
    };

    if let Some(ws) = &ws {
        let data = ws.data_dir();
        let (i, o) = (reply.input_tokens.unwrap_or(0), reply.output_tokens.unwrap_or(0));
        saver::record(&data, &saver::UsageLine {
            at: workspace::now_ms(),
            department_id: department_id.clone(),
            provider: reply.provider.clone(),
            model: reply.model.clone(),
            input_tokens: i,
            output_tokens: o,
            baseline_tokens: baseline.max(i),
            cached: false,
        })?;
        saver::cache_put(&data, &key, &reply, workspace::now_ms())?;
        let tokens = match (reply.input_tokens, reply.output_tokens) {
            (Some(i), Some(o)) => Some(i + o),
            _ => None,
        };
        ws.log_ai_call(dept, name, &reply.model, tokens)?;
    }
    Ok(reply)
}

/// Emergency stop (PRD X4): cancels every request in flight and refuses new
/// ones until the user resumes.
#[tauri::command]
fn ai_stop(app: AppHandle, ai_state: State<AiState>) -> Result<ai::Status, String> {
    ai_state.stopped.store(true, Ordering::SeqCst);
    for h in ai_state.running.lock().map_err(|e| e.to_string())?.drain(..) {
        h.abort();
    }
    if let Ok(Some(ws)) = current(&app) {
        ws.append_event("ai_stopped", None, "You stopped all AI work")?;
    }
    ai_status(app, ai_state)
}

#[tauri::command]
fn ai_resume(app: AppHandle, ai_state: State<AiState>) -> Result<ai::Status, String> {
    ai_state.stopped.store(false, Ordering::SeqCst);
    if let Ok(Some(ws)) = current(&app) {
        ws.append_event("ai_resumed", None, "AI work resumed")?;
    }
    ai_status(app, ai_state)
}

#[tauri::command]
fn usage_summary(app: AppHandle) -> Result<saver::Summary, String> {
    let budget = ai::load_settings(&config_dir(&app)?).budget;
    let since = workspace::now_ms().saturating_sub(saver::WINDOW_MS);
    let lines = match current(&app)? {
        Some(ws) => saver::read_usage(&ws.data_dir(), since),
        None => vec![],
    };
    Ok(saver::summarize(&lines, since, budget))
}

#[tauri::command]
fn cache_clear(app: AppHandle) -> Result<usize, String> {
    saver::cache_clear(&require(&app)?.data_dir())
}

// ---------- backups ----------

#[tauri::command]
fn backups_list(app: AppHandle) -> Result<Vec<u64>, String> {
    Ok(require(&app)?.backups())
}

#[tauri::command]
fn backup_restore(app: AppHandle, state: State<AppState>, day: u64) -> Result<Snapshot, String> {
    let _guard = state.lock.lock().map_err(|e| e.to_string())?;
    let ws = require(&app)?;
    ws.restore(day)?;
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
        .manage(AiState::new())
        .invoke_handler(tauri::generate_handler![
            load_company,
            create_company,
            decide_approval,
            close_company,
            reveal,
            add_draft,
            add_floor,
            remove_floor,
            skills_catalog,
            skill_install,
            skill_remove,
            skill_read,
            ai_status,
            ai_save_settings,
            ai_set_key,
            ai_forget_key,
            ai_models,
            ai_chat,
            ai_stop,
            ai_resume,
            usage_summary,
            cache_clear,
            backups_list,
            backup_restore
        ])
        .run(tauri::generate_context!())
        .expect("error while running Nexart HQ");
}
