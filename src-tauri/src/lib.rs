mod ai;
mod clients;
mod crypt;
mod export;
mod finance;
mod license;
mod mail;
mod mcp;
mod media;
mod saver;
mod site;
mod skills;
mod social;
mod social_net;
mod team;
mod store;
mod tray;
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
    /// The key of the open company while it is unlocked. Never written to disk
    /// unless the user asks to remember it in the system vault.
    key: Mutex<Option<crypt::Lock>>,
}

const VAULT_SERVICE: &str = "Nexart HQ";

/// Vault entry for a remembered company key, named after a hash of its folder.
fn key_entry(root: &std::path::Path) -> Result<keyring::Entry, String> {
    let id = saver::cache_key("lock", "", &root.to_string_lossy(), &[]);
    keyring::Entry::new(VAULT_SERVICE, &format!("company-key-{}", &id[..16])).map_err(|e| e.to_string())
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
    if !ws.exists() {
        return Ok(None);
    }
    let state = app.state::<AppState>();
    let mut key = state.key.lock().map_err(|e| e.to_string())?;
    if ws.is_encrypted() && key.is_none() {
        // A key remembered on this computer opens the company without asking.
        if let Ok(saved) = key_entry(ws.root()).and_then(|e| e.get_password().map_err(|e| e.to_string()))
            && let Some(lock) = crypt::Lock::from_b64(&saved)
            && ws.lock_file().and_then(|f| crypt::verify(&f, &lock)).is_ok()
        {
            *key = Some(lock);
        }
    }
    let lock = if ws.is_encrypted() { key.clone() } else { None };
    Ok(Some(ws.with_lock(lock).with_seat(seat(app))))
}

const SEAT_FILE: &str = "seat.txt";

/// The name of the person at this computer, for a company shared through a
/// synced folder (PRD D9). Kept on this computer only.
fn seat(app: &AppHandle) -> Option<String> {
    let text = fs::read_to_string(config_dir(app).ok()?.join(SEAT_FILE)).ok()?;
    let name = text.trim().to_string();
    (!name.is_empty()).then_some(name)
}

fn check_seat(name: &str) -> Result<String, String> {
    let name = name.trim();
    if name.chars().count() > 40 || name.chars().any(char::is_control) {
        return Err("Give a name of up to 40 characters.".into());
    }
    Ok(name.to_string())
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

/// Rename, pause, or change the trust level of a floor (PRD D1, 14.1).
#[tauri::command]
fn update_floor(app: AppHandle, state: State<AppState>, id: String, patch: workspace::FloorPatch) -> Result<Snapshot, String> {
    let _guard = state.lock.lock().map_err(|e| e.to_string())?;
    let ws = require(&app)?;
    ws.update_department(&id, patch)?;
    ws.snapshot()
}

#[tauri::command]
fn reorder_floors(app: AppHandle, state: State<AppState>, ids: Vec<String>) -> Result<Snapshot, String> {
    let _guard = state.lock.lock().map_err(|e| e.to_string())?;
    let ws = require(&app)?;
    ws.reorder_departments(&ids)?;
    ws.snapshot()
}

/// "Always allow this kind" on the Approvals desk (PRD 14.3).
#[tauri::command]
fn allow_kind(app: AppHandle, state: State<AppState>, id: String, kind: String, allow: bool) -> Result<Snapshot, String> {
    let _guard = state.lock.lock().map_err(|e| e.to_string())?;
    let ws = require(&app)?;
    ws.allow_kind(&id, &kind, allow)?;
    ws.snapshot()
}

/// Replaces a floor's memory, which the owner can read and correct (PRD 10.3).
#[tauri::command]
fn set_memory(app: AppHandle, state: State<AppState>, id: String, lines: Vec<String>) -> Result<Snapshot, String> {
    let _guard = state.lock.lock().map_err(|e| e.to_string())?;
    let ws = require(&app)?;
    ws.set_memory(&id, &lines)?;
    ws.snapshot()
}

/// Settings → My company (PRD N11).
#[tauri::command]
fn update_company(app: AppHandle, state: State<AppState>, profile: Option<serde_json::Value>, brief: Option<String>) -> Result<Snapshot, String> {
    let _guard = state.lock.lock().map_err(|e| e.to_string())?;
    let ws = require(&app)?;
    ws.update_company(profile, brief)?;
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

/// "Talk to your company": the recording goes to the owner's speech provider
/// and only the words come back. AI stop applies here too.
#[tauri::command]
async fn ai_transcribe(app: AppHandle, ai_state: State<'_, AiState>, audio: String, mime: String, language: Option<String>) -> Result<String, String> {
    use base64::Engine as _;
    if ai_state.stopped.load(Ordering::SeqCst) {
        return Err("AI work is stopped. Press \"Resume AI\" when you are ready.".into());
    }
    if audio.len() > ai::MAX_AUDIO * 4 / 3 + 4 {
        return Err("The recording is too long. Keep it under a few minutes.".into());
    }
    let bytes = base64::engine::general_purpose::STANDARD.decode(audio.as_bytes()).map_err(|_| "The recording could not be read.".to_string())?;
    ai::transcribe(&ai_state, &config_dir(&app)?, bytes, &mime, language.as_deref()).await
}

/// PRD N9: reads the owner's website once so onboarding can suggest answers.
#[tauri::command]
async fn site_read(ai_state: State<'_, AiState>, url: String) -> Result<site::SiteText, String> {
    site::read(&ai_state.http, &url).await
}

/// The key that brings Nexart HQ forward and opens "Ask your company".
const ASK_SHORTCUT: &str = "CommandOrControl+Shift+Space";

#[tauri::command]
fn shortcut_set(app: AppHandle, enabled: bool) -> Result<(), String> {
    use tauri_plugin_global_shortcut::GlobalShortcutExt;
    let gs = app.global_shortcut();
    let _ = gs.unregister_all();
    if enabled {
        gs.register(ASK_SHORTCUT).map_err(|_| "Another app already uses Ctrl+Shift+Space, so the shortcut is off.".to_string())?;
    }
    Ok(())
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
    // PRD A6: a floor set to "no AI" never sends anything out, whatever the interface asks.
    if let (Some(ws), Some(d)) = (&ws, dept)
        && ws.floor_without_ai(d)
    {
        return Err("This floor keeps its work on this computer: it uses templates, not an AI provider.".into());
    }

    if let Some(ws) = &ws {
        let data = ws.data_dir();
        let window = saver::read_usage(&data, workspace::now_ms().saturating_sub(saver::WINDOW_MS), ws.lock());
        let used: i64 = window.iter().map(|u| u.input_tokens + u.output_tokens).sum();
        saver::check_budget(used, settings.budget)?;
        if let Some(d) = dept {
            let floor_used: i64 = window.iter().filter(|u| u.department_id.as_deref() == Some(d)).map(|u| u.input_tokens + u.output_tokens).sum();
            if let Some((name, budget)) = ws.floor_budget(d) {
                saver::check_floor_budget(floor_used, Some(budget), &name)?;
            }
        }

        let hit = if fresh.unwrap_or(false) { None } else { saver::cache_get(&data, &key, workspace::now_ms(), ws.lock()) };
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
            }, ws.lock())?;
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
        }, ws.lock())?;
        saver::cache_put(&data, &key, &reply, workspace::now_ms(), ws.lock())?;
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
fn ai_stop(app: AppHandle, ai_state: State<AiState>, mcp_state: State<mcp::McpState>) -> Result<ai::Status, String> {
    ai_state.stopped.store(true, Ordering::SeqCst);
    mcp_state.close_all();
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
        Some(ws) => saver::read_usage(&ws.data_dir(), since, ws.lock()),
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

// ---------- Social Desk (PRD 10.9) ----------

fn new_post_id() -> String {
    format!("post-{}", workspace::now_ms())
}

#[tauri::command]
fn social_save(app: AppHandle, state: State<AppState>, post: social::PostInput) -> Result<Snapshot, String> {
    let _guard = state.lock.lock().map_err(|e| e.to_string())?;
    social::check(&post)?;
    let ws = require(&app)?;
    let mut st = ws.load_state()?;
    let title = if post.title.trim().is_empty() { post.text.chars().take(40).collect() } else { post.title.trim().to_string() };
    let saved = match post.id.as_deref().and_then(|id| st.posts.iter_mut().find(|p| p.id == id)) {
        Some(p) => {
            let changed = p.text != post.text || p.variants != post.variants || p.networks != post.networks;
            if changed && !p.published.is_empty() {
                return Err("This post is already published somewhere. Make a copy to change it.".into());
            }
            // An approval is for the exact final text.
            if changed {
                p.status = social::PostStatus::Draft;
            }
            p.title = title;
            p.text = post.text;
            p.variants = post.variants;
            p.networks = post.networks;
            p.date = post.date;
            p.time = post.time;
            p.media = post.media;
            p.title.clone()
        }
        None => {
            st.posts.push(social::Post {
                id: new_post_id(),
                title: title.clone(),
                text: post.text,
                variants: post.variants,
                networks: post.networks,
                date: post.date,
                time: post.time,
                status: social::PostStatus::Draft,
                published: Default::default(),
                created_at: workspace::now_ms(),
                media: post.media,
            });
            title
        }
    };
    ws.save_state(&st)?;
    ws.append_event("post_saved", Some("marketing"), &format!("Post planned: {saved}"))?;
    ws.snapshot()
}

#[tauri::command]
fn social_delete(app: AppHandle, state: State<AppState>, id: String) -> Result<Snapshot, String> {
    let _guard = state.lock.lock().map_err(|e| e.to_string())?;
    let ws = require(&app)?;
    let mut st = ws.load_state()?;
    let post = st.posts.iter().find(|p| p.id == id).cloned().ok_or("That post is not there.")?;
    st.posts.retain(|p| p.id != id);
    ws.save_state(&st)?;
    ws.append_event("post_deleted", Some("marketing"), &format!("Post removed from the plan: {}", post.title))?;
    ws.snapshot()
}

/// M4: approve one post or a whole week in one click. Posts with a text
/// over a network's limit are refused, by name.
#[tauri::command]
fn social_approve(app: AppHandle, state: State<AppState>, ids: Vec<String>) -> Result<Snapshot, String> {
    let _guard = state.lock.lock().map_err(|e| e.to_string())?;
    let ws = require(&app)?;
    let mut st = ws.load_state()?;
    let mut problems = Vec::new();
    let mut approved = 0;
    for p in st.posts.iter_mut().filter(|p| ids.contains(&p.id) && p.status == social::PostStatus::Draft) {
        let long = social::too_long(p);
        if long.is_empty() {
            p.status = social::PostStatus::Approved;
            approved += 1;
        } else {
            problems.push(format!("\"{}\" is too long for {}", p.title, long.join(", ")));
        }
    }
    ws.save_state(&st)?;
    if approved > 0 {
        ws.append_event("post_approved", Some("marketing"), &format!("You approved {approved} {}", if approved == 1 { "post" } else { "posts" }))?;
    }
    if !problems.is_empty() {
        return Err(format!("{}. Shorten them, then approve again.", problems.join("; ")));
    }
    ws.snapshot()
}

fn mark_published(app: &AppHandle, id: &str, network_id: &str, record: social::Published) -> Result<Snapshot, String> {
    let state = app.state::<AppState>();
    let _guard = state.lock.lock().map_err(|e| e.to_string())?;
    let ws = require(app)?;
    let mut st = ws.load_state()?;
    let post = st.posts.iter_mut().find(|p| p.id == id).ok_or("That post is not there.")?;
    let how = record.how.clone();
    post.published.insert(network_id.into(), record);
    let title = post.title.clone();
    ws.save_state(&st)?;
    let name = social::network(network_id)?.name;
    ws.append_event("post_published", Some("marketing"), &format!("Published on {name} ({how}): {title}"))?;
    ws.snapshot()
}

/// Assisted publishing: the user pressed Publish on the network's own page.
#[tauri::command]
fn social_mark_published(app: AppHandle, id: String, network: String) -> Result<Snapshot, String> {
    let ws = require(&app)?;
    let post = ws.load_state()?.posts.into_iter().find(|p| p.id == id).ok_or("That post is not there.")?;
    if post.status != social::PostStatus::Approved {
        return Err("Approve the post first.".into());
    }
    mark_published(&app, &id, &network, social::Published { at: workspace::now_ms(), how: "assisted".into(), url: None, remote: None })
}

/// Direct publishing (Bluesky, Mastodon), only for an approved post.
#[tauri::command]
async fn social_publish(app: AppHandle, ai_state: State<'_, AiState>, id: String, network: String) -> Result<Snapshot, String> {
    if ai_state.stopped.load(Ordering::SeqCst) {
        return Err("Work is stopped. Press \"Resume AI\" first.".into());
    }
    let ws = require(&app)?;
    let post = ws.load_state()?.posts.into_iter().find(|p| p.id == id).ok_or("That post is not there.")?;
    let record = social::publish(&ai_state.http, ws.root(), &post, &network, workspace::now_ms()).await?;
    mark_published(&app, &id, &network, record)
}

/// Networks whose comments the app can list for the owner's own posts (PRD M8).
const COMMENT_NETWORKS: [&str; 4] = ["bluesky", "mastodon", "facebook", "threads"];

#[derive(serde::Serialize)]
struct SocialInbox {
    comments: Vec<social_net::Comment>,
    /// Plain notes for networks that could not be read this time.
    notes: Vec<String>,
}

/// One inbox for comments on posts the app published directly (PRD M8).
#[tauri::command]
async fn social_comments(app: AppHandle, ai_state: State<'_, AiState>) -> Result<SocialInbox, String> {
    let ws = require(&app)?;
    let mut posts = ws.load_state()?.posts;
    posts.sort_by_key(|p| std::cmp::Reverse(p.published.values().map(|x| x.at).max().unwrap_or(0)));
    let (mut comments, mut notes) = (vec![], vec![]);
    for post in posts.iter().take(30) {
        for (net, done) in &post.published {
            let Some(remote) = done.remote.as_deref().filter(|_| done.how == "direct" && COMMENT_NETWORKS.contains(&net.as_str())) else { continue };
            let name = social::network(net).map(|n| n.name).unwrap_or("A network");
            let Some(acc) = social::account(net)? else {
                let note = format!("Connect {name} again to read its comments.");
                if !notes.contains(&note) {
                    notes.push(note);
                }
                continue;
            };
            match social_net::comments(&ai_state.http, &acc, net, &post.id, remote).await {
                Ok(list) => comments.extend(list),
                Err(e) => notes.push(format!("{name}: {e}")),
            }
        }
    }
    comments.sort_by(|a, b| b.at.cmp(&a.at));
    Ok(SocialInbox { comments, notes })
}

/// Sends the owner's reply to a comment. Only from their Send click.
#[tauri::command]
async fn social_reply(app: AppHandle, ai_state: State<'_, AiState>, network: String, comment_id: String, text: String) -> Result<Option<String>, String> {
    if ai_state.stopped.load(Ordering::SeqCst) {
        return Err("Work is stopped. Press \"Resume AI\" first.".into());
    }
    let ws = require(&app)?;
    let net = social::network(&network)?;
    let acc = social::account(&network)?.ok_or_else(|| format!("Connect your {} account in the Social Desk first.", net.name))?;
    let url = social_net::reply(&ai_state.http, &acc, &network, &comment_id, &text, workspace::now_ms()).await?;
    ws.append_event("comment_replied", Some("marketing"), &format!("Replied to a comment on {}", net.name))?;
    Ok(url)
}

#[derive(serde::Serialize)]
struct SocialResults {
    metrics: std::collections::BTreeMap<String, social_net::Metrics>,
    notes: Vec<String>,
}

/// Results for one post, network by network (PRD M9). Missing numbers stay missing.
#[tauri::command]
async fn social_results(app: AppHandle, ai_state: State<'_, AiState>, id: String) -> Result<SocialResults, String> {
    let ws = require(&app)?;
    let post = ws.load_state()?.posts.into_iter().find(|p| p.id == id).ok_or("That post is not there.")?;
    let (mut metrics, mut notes) = (std::collections::BTreeMap::new(), vec![]);
    for (net, done) in &post.published {
        let name = social::network(net).map(|n| n.name).unwrap_or("A network");
        let got = match (done.remote.as_deref(), social::account(net)?) {
            (Some(remote), Some(acc)) => social_net::results(&ai_state.http, &acc, net, remote).await.unwrap_or_else(|e| {
                notes.push(format!("{name}: {e}"));
                social_net::Metrics::default()
            }),
            _ => social_net::Metrics::default(),
        };
        metrics.insert(net.clone(), got);
    }
    Ok(SocialResults { metrics, notes })
}

#[tauri::command]
fn social_accounts() -> std::collections::BTreeMap<String, String> {
    social::accounts()
}

#[tauri::command]
fn social_connect(network: String, who: String, secret: String) -> Result<std::collections::BTreeMap<String, String>, String> {
    social::connect(&network, &who, &secret)?;
    Ok(social::accounts())
}

#[tauri::command]
fn social_disconnect(network: String) -> Result<std::collections::BTreeMap<String, String>, String> {
    social::disconnect(&network)?;
    Ok(social::accounts())
}

// ---------- clients (PRD 10.6) ----------

#[tauri::command]
async fn clients_search(ai_state: State<'_, AiState>, query: clients::Query) -> Result<Vec<clients::Lead>, String> {
    clients::search(&ai_state.http, &query, workspace::now_ms()).await
}

#[tauri::command]
fn clients_save(app: AppHandle, state: State<AppState>, leads: Vec<clients::Lead>) -> Result<Snapshot, String> {
    let _guard = state.lock.lock().map_err(|e| e.to_string())?;
    let ws = require(&app)?;
    let mut st = ws.load_state()?;
    let added = clients::merge(&mut st.leads, leads);
    ws.save_state(&st)?;
    ws.append_event("leads_saved", Some("sales"), &format!("{added} new potential clients saved, with their source"))?;
    ws.snapshot()
}

#[tauri::command]
fn clients_update(app: AppHandle, state: State<AppState>, id: String, status: clients::LeadStatus, notes: String) -> Result<Snapshot, String> {
    let _guard = state.lock.lock().map_err(|e| e.to_string())?;
    let ws = require(&app)?;
    let mut st = ws.load_state()?;
    let lead = st.leads.iter_mut().find(|l| l.id == id).ok_or("That business is not in the list.")?;
    if lead.status != status {
        lead.status_at = workspace::now_ms();
    }
    lead.status = status;
    lead.notes = notes;
    ws.save_state(&st)?;
    ws.snapshot()
}

/// Permanent: no command lifts an opt-out (PRD 10.6).
#[tauri::command]
fn clients_opt_out(app: AppHandle, state: State<AppState>, id: String) -> Result<Snapshot, String> {
    let _guard = state.lock.lock().map_err(|e| e.to_string())?;
    let ws = require(&app)?;
    let mut st = ws.load_state()?;
    let lead = st.leads.iter_mut().find(|l| l.id == id).ok_or("That business is not in the list.")?;
    lead.opted_out = true;
    lead.status = clients::LeadStatus::No;
    let name = lead.name.clone();
    ws.save_state(&st)?;
    ws.append_event("lead_opted_out", Some("sales"), &format!("{name} will not be contacted again"))?;
    ws.snapshot()
}

// ---------- Skill Store (PRD 12) ----------

#[tauri::command]
async fn store_catalog(app: AppHandle, ai_state: State<'_, AiState>) -> Result<store::StoreCatalog, String> {
    let dir = config_dir(&app)?;
    let extra = ai::load_settings(&dir).store_url;
    store::load(&ai_state.http, &dir, extra.as_deref()).await
}

#[tauri::command]
async fn store_preview(app: AppHandle, ai_state: State<'_, AiState>, id: String) -> Result<String, String> {
    let catalog = store_catalog(app, ai_state.clone()).await?;
    let skill = catalog.skills.iter().find(|s| s.entry.id == id).ok_or("That skill is not in the store.")?;
    let text = store::download(&ai_state.http, &catalog.source, skill).await?;
    Ok(skills::body(&text).to_string())
}

/// Records an installed skill in the company state and the log.
fn record_skill(app: &AppHandle, rec: skills::InstalledSkill, updated: bool) -> Result<Snapshot, String> {
    let state = app.state::<AppState>();
    let _guard = state.lock.lock().map_err(|e| e.to_string())?;
    let ws = require(app)?;
    let mut st = ws.load_state()?;
    st.skills.retain(|s| s.id != rec.id);
    st.skills.push(rec.clone());
    ws.save_state(&st)?;
    let verb = if updated { "Updated" } else { "Learned" };
    ws.append_event("skill_installed", Some(&rec.department), &format!("{verb} \"{}\" (version {}, from {})", rec.title, rec.version, rec.source))?;
    ws.snapshot()
}

/// Installs or updates one skill from the store, after the checksum matches.
#[tauri::command]
async fn store_install(app: AppHandle, ai_state: State<'_, AiState>, id: String) -> Result<Snapshot, String> {
    let catalog = store_catalog(app.clone(), ai_state.clone()).await?;
    let skill = catalog.skills.iter().find(|s| s.entry.id == id).ok_or("That skill is not in the store.")?;
    let text = store::download(&ai_state.http, &catalog.source, skill).await?;
    let ws = require(&app)?;
    let current = ws.load_state()?.skills.into_iter().find(|s| s.id == id);
    let source = if catalog.verified { "store" } else { "unverified store" };
    let rec = skills::install_text(ws.root(), &skill.entry, &text, workspace::now_ms(), source, current.as_ref())?;
    record_skill(&app, rec, current.is_some())
}

#[tauri::command]
async fn skill_link_preview(ai_state: State<'_, AiState>, url: String) -> Result<store::LinkPreview, String> {
    store::preview_link(&ai_state.http, &url).await
}

/// S9: installs a skill from a link, only if the text is exactly the one the
/// user read (same checksum) and the scan found nothing.
#[tauri::command]
async fn skill_link_install(app: AppHandle, ai_state: State<'_, AiState>, url: String, sha256: String, department: String) -> Result<Snapshot, String> {
    let p = store::preview_link(&ai_state.http, &url).await?;
    if p.sha256 != sha256 {
        return Err("The file at that link changed after you read it. Read it again before installing.".into());
    }
    if !p.risks.is_empty() {
        return Err(format!("This skill was blocked: it {}.", p.risks.join(", ")));
    }
    let ws = require(&app)?;
    let st = ws.load_state()?;
    if !st.departments.iter().any(|d| d.id == department) {
        return Err("Choose a floor that is open in this company.".into());
    }
    let current = st.skills.into_iter().find(|s| s.id == p.id);
    let entry = CatalogEntry {
        id: p.id.clone(),
        title: p.title.clone(),
        description: p.description.clone(),
        department,
        version: "link".into(),
        level: "text".into(),
        author: url.split('/').nth(2).unwrap_or("unknown").to_string(),
        bytes: p.text.len() as u64,
        sha256: p.sha256.clone(),
    };
    let rec = skills::install_text(ws.root(), &entry, &p.text, workspace::now_ms(), "link", current.as_ref())?;
    record_skill(&app, rec, current.is_some())
}

/// PRD S8: a skill the owner wrote in the builder. Same scan and install as
/// any other text skill; it never replaces a skill that came from the store.
#[tauri::command]
fn skill_create(app: AppHandle, title: String, text: String, department: String) -> Result<Snapshot, String> {
    let (name, description) = skills::frontmatter(&text);
    let id = name.filter(|n| skills::valid_id(n)).ok_or("Give the skill a name made of small letters, numbers and dashes.")?;
    if text.len() > 16 * 1024 {
        return Err("A skill holds up to 16 KB of text. Make it shorter.".into());
    }
    let title = title.trim();
    if title.is_empty() || title.chars().count() > 60 {
        return Err("Give the skill a title of up to 60 characters.".into());
    }
    let ws = require(&app)?;
    let st = ws.load_state()?;
    if !st.departments.iter().any(|d| d.id == department) {
        return Err("Choose a floor that is open in this company.".into());
    }
    let current = st.skills.into_iter().find(|s| s.id == id);
    if current.as_ref().is_some_and(|c| c.source != "made here") {
        return Err("A skill with this name came from the store. Choose another name.".into());
    }
    let entry = CatalogEntry {
        id: id.clone(),
        title: title.to_string(),
        description: description.unwrap_or_default(),
        department,
        version: "made here".into(),
        level: "text".into(),
        author: "You".into(),
        bytes: text.len() as u64,
        sha256: skills::checksum(&text),
    };
    let rec = skills::install_text(ws.root(), &entry, &text, workspace::now_ms(), "made here", current.as_ref())?;
    record_skill(&app, rec, current.is_some())
}

#[tauri::command]
fn skill_rollback(app: AppHandle, state: State<AppState>, id: String) -> Result<Snapshot, String> {
    let _guard = state.lock.lock().map_err(|e| e.to_string())?;
    let ws = require(&app)?;
    let mut st = ws.load_state()?;
    let pos = st.skills.iter().position(|s| s.id == id).ok_or("That skill is not installed.")?;
    let back = skills::rollback(ws.root(), &st.skills[pos])?;
    let (title, version, dept) = (back.title.clone(), back.version.clone(), back.department.clone());
    st.skills[pos] = back;
    ws.save_state(&st)?;
    ws.append_event("skill_installed", Some(&dept), &format!("Went back to \"{title}\" version {version}"))?;
    ws.snapshot()
}

// ---------- signed updates (PRD X7) ----------

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct UpdateInfo {
    version: String,
    current: String,
    notes: Option<String>,
    date: Option<String>,
}

fn updater(app: &AppHandle) -> Result<tauri_plugin_updater::Updater, String> {
    use tauri_plugin_updater::UpdaterExt;
    let url = option_env!("NEXART_UPDATE_URL").filter(|u| !u.is_empty()).ok_or("Updates are not set up in this build. Install new versions from the download page.")?;
    let url = tauri::Url::parse(url).map_err(|e| e.to_string())?;
    app.updater_builder().endpoints(vec![url]).map_err(|e| e.to_string())?.build().map_err(|e| e.to_string())
}

/// Asks the release server for a newer version. The update file must be
/// signed with the key whose public half is built into the app.
#[tauri::command]
async fn update_check(app: AppHandle) -> Result<Option<UpdateInfo>, String> {
    let found = updater(&app)?.check().await.map_err(|e| format!("Could not check for updates: {e}"))?;
    Ok(found.map(|u| UpdateInfo { version: u.version.clone(), current: u.current_version.clone(), notes: u.body.clone(), date: u.date.map(|d| d.to_string()) }))
}

/// Downloads, checks the signature, installs and restarts. Company files are
/// not touched by an update.
#[tauri::command]
async fn update_install(app: AppHandle) -> Result<(), String> {
    let update = updater(&app)?.check().await.map_err(|e| e.to_string())?.ok_or("Nexart HQ is up to date.")?;
    update.download_and_install(|_, _| {}, || {}).await.map_err(|e| format!("The update was not installed: {e}"))?;
    app.restart();
}

// ---------- invoices and quotes (STRATEGY §4.1) ----------

fn profile_fr(st: &workspace::State) -> bool {
    st.profile.get("language").and_then(|v| v.as_str()) == Some("fr")
}

#[tauri::command]
fn finance_billing_save(app: AppHandle, state: State<AppState>, billing: finance::Billing) -> Result<Snapshot, String> {
    let _guard = state.lock.lock().map_err(|e| e.to_string())?;
    if billing.legal_name.trim().is_empty() {
        return Err("Add the company's legal name.".into());
    }
    let ws = require(&app)?;
    let mut st = ws.load_state()?;
    st.billing = Some(billing);
    ws.save_state(&st)?;
    ws.append_event("billing_saved", Some("finance"), "Company details for documents saved")?;
    ws.snapshot()
}

#[tauri::command]
fn finance_save(app: AppHandle, state: State<AppState>, doc: finance::DocInput) -> Result<Snapshot, String> {
    let _guard = state.lock.lock().map_err(|e| e.to_string())?;
    finance::check(&doc)?;
    let ws = require(&app)?;
    let mut st = ws.load_state()?;
    let label = match doc.kind {
        finance::Kind::Invoice => "Invoice",
        finance::Kind::Quote => "Quote",
    };
    match doc.id.as_deref().and_then(|id| st.docs.iter_mut().find(|d| d.id == id)) {
        Some(d) => {
            if d.status != finance::Status::Draft {
                return Err("This document is issued and cannot change. Cancel it and make a new one.".into());
            }
            d.client = doc.client;
            d.items = doc.items;
            d.vat_rate = doc.vat_rate;
            d.currency = doc.currency.trim().to_uppercase();
            d.issued = doc.issued;
            d.due = doc.due;
            d.notes = doc.notes;
        }
        None => st.docs.push(finance::Doc {
            id: format!("doc-{}", workspace::now_ms()),
            kind: doc.kind,
            number: String::new(),
            client: doc.client,
            items: doc.items,
            vat_rate: doc.vat_rate,
            currency: doc.currency.trim().to_uppercase(),
            issued: doc.issued,
            due: doc.due,
            status: finance::Status::Draft,
            notes: doc.notes,
            created_at: workspace::now_ms(),
            status_at: workspace::now_ms(),
            file: None,
            from_quote: None,
        }),
    }
    ws.save_state(&st)?;
    ws.append_event("doc_saved", Some("finance"), &format!("{label} draft saved"))?;
    ws.snapshot()
}

/// Gives the next number, dates it today and writes the printable file.
/// Nothing is sent: the owner sends it and marks it sent.
#[tauri::command]
fn finance_issue(app: AppHandle, state: State<AppState>, id: String) -> Result<Snapshot, String> {
    let _guard = state.lock.lock().map_err(|e| e.to_string())?;
    let ws = require(&app)?;
    let mut st = ws.load_state()?;
    let billing = st.billing.clone().ok_or("Add your company details first (Money → Company details).")?;
    let fr = profile_fr(&st);
    let today = finance::today();
    let idx = st.docs.iter().position(|d| d.id == id).ok_or("That document is not there.")?;
    if st.docs[idx].status != finance::Status::Draft {
        return Err("This document is already issued.".into());
    }
    // Free plan: a monthly limit on issued documents (STRATEGY §6.2).
    let month = &today[0..7];
    let issued_this_month = st.docs.iter().filter(|d| d.status != finance::Status::Draft && d.issued.starts_with(month)).count();
    license::check_docs(license::status(&config_dir(&app)?).pro, issued_this_month)?;
    let number = finance::next_number(&st.docs, st.docs[idx].kind, &today[0..4]);
    let doc = &mut st.docs[idx];
    // Keep the gap between the planned dates when the issue day moves.
    let gap = if doc.due.is_empty() { billing.due_days as i64 } else { finance::day_number(&doc.due) - finance::day_number(&doc.issued) };
    doc.issued = today.clone();
    doc.due = finance::add_days(&today, gap.max(0) as u32);
    doc.number = number.clone();
    doc.status = finance::Status::Sent;
    doc.status_at = workspace::now_ms();
    let folder = if doc.kind == finance::Kind::Invoice { "finance/invoices" } else { "finance/quotes" };
    let rel = format!("{folder}/{number}.html");
    let path = ws.root().join(&rel);
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    fs::write(&path, finance::render_html(doc, &billing, fr)).map_err(|e| format!("Could not write {rel}: {e}"))?;
    doc.file = Some(rel.clone());
    let kind = doc.kind;
    let total = finance::totals(&doc.items, doc.vat_rate).total;
    let currency = doc.currency.clone();
    let client = doc.client.name.clone();
    ws.save_state(&st)?;
    let what = if kind == finance::Kind::Invoice { "Invoice" } else { "Quote" };
    ws.append_event("doc_issued", Some("finance"), &format!("{what} {number} issued for {client}: {total:.2} {currency}. Saved as {rel}; not sent by the app"))?;
    ws.snapshot()
}

#[tauri::command]
fn finance_set_status(app: AppHandle, state: State<AppState>, id: String, status: finance::Status) -> Result<Snapshot, String> {
    let _guard = state.lock.lock().map_err(|e| e.to_string())?;
    let ws = require(&app)?;
    let mut st = ws.load_state()?;
    let doc = st.docs.iter_mut().find(|d| d.id == id).ok_or("That document is not there.")?;
    if !finance::can_move(doc.kind, doc.status, status) {
        return Err("That change is not allowed for this document.".into());
    }
    doc.status = status;
    doc.status_at = workspace::now_ms();
    let summary = format!("{} is now {:?}", if doc.number.is_empty() { "A draft" } else { doc.number.as_str() }, status).to_lowercase();
    ws.save_state(&st)?;
    ws.append_event("doc_status", Some("finance"), &summary)?;
    ws.snapshot()
}

#[tauri::command]
fn finance_delete(app: AppHandle, state: State<AppState>, id: String) -> Result<Snapshot, String> {
    let _guard = state.lock.lock().map_err(|e| e.to_string())?;
    let ws = require(&app)?;
    let mut st = ws.load_state()?;
    let doc = st.docs.iter().find(|d| d.id == id).ok_or("That document is not there.")?;
    if doc.status != finance::Status::Draft {
        return Err("Issued documents are kept. Cancel it instead.".into());
    }
    st.docs.retain(|d| d.id != id);
    ws.save_state(&st)?;
    ws.append_event("doc_deleted", Some("finance"), "A draft document was deleted")?;
    ws.snapshot()
}

/// An accepted quote becomes an invoice draft with the same lines.
#[tauri::command]
fn finance_invoice_from_quote(app: AppHandle, state: State<AppState>, id: String) -> Result<Snapshot, String> {
    let _guard = state.lock.lock().map_err(|e| e.to_string())?;
    let ws = require(&app)?;
    let mut st = ws.load_state()?;
    let q = st.docs.iter().find(|d| d.id == id && d.kind == finance::Kind::Quote).cloned().ok_or("That quote is not there.")?;
    if q.status != finance::Status::Accepted {
        return Err("Mark the quote as accepted first.".into());
    }
    let due_days = st.billing.as_ref().map(|b| b.due_days).unwrap_or(30);
    let today = finance::today();
    st.docs.push(finance::Doc {
        id: format!("doc-{}", workspace::now_ms()),
        kind: finance::Kind::Invoice,
        number: String::new(),
        client: q.client.clone(),
        items: q.items.clone(),
        vat_rate: q.vat_rate,
        currency: q.currency.clone(),
        issued: today.clone(),
        due: finance::add_days(&today, due_days),
        status: finance::Status::Draft,
        notes: q.notes.clone(),
        created_at: workspace::now_ms(),
        status_at: workspace::now_ms(),
        file: None,
        from_quote: Some(q.number.clone()),
    });
    ws.save_state(&st)?;
    ws.append_event("doc_saved", Some("finance"), &format!("Invoice draft made from quote {}", q.number))?;
    ws.snapshot()
}

/// Opens the printable file in the default browser, to print or save as PDF.
#[tauri::command]
fn finance_open(app: AppHandle, id: String) -> Result<(), String> {
    let ws = require(&app)?;
    let st = ws.load_state()?;
    let rel = st.docs.iter().find(|d| d.id == id).and_then(|d| d.file.clone()).ok_or("Issue the document first.")?;
    let path = ws.root().join(rel);
    app.opener().open_path(path.to_string_lossy(), None::<&str>).map_err(|e| e.to_string())
}

/// A preview of the page, before or after issuing.
#[tauri::command]
fn finance_preview(app: AppHandle, id: String) -> Result<String, String> {
    let ws = require(&app)?;
    let st = ws.load_state()?;
    let doc = st.docs.iter().find(|d| d.id == id).ok_or("That document is not there.")?;
    Ok(finance::render_html(doc, &st.billing.clone().unwrap_or_default(), profile_fr(&st)))
}

// ---------- Inbox (STRATEGY §4.1) ----------

#[tauri::command]
fn mail_account() -> Option<mail::Account> {
    mail::saved().map(|(a, _)| a)
}

async fn blocking<T: Send + 'static>(f: impl FnOnce() -> Result<T, String> + Send + 'static) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(f).await.map_err(|e| e.to_string())?
}

/// Tests both servers first, so a wrong password is never saved.
#[tauri::command]
async fn mail_connect(app: AppHandle, account: mail::Account, password: String) -> Result<mail::Account, String> {
    mail::check(&account)?;
    let password = password.trim().replace(' ', "");
    let (a, p) = (account.clone(), password.clone());
    blocking(move || mail::test(&a, &p)).await?;
    mail::save(&account, &password)?;
    if let Ok(ws) = require(&app) {
        let _ = ws.append_event("mail_connected", Some("support"), &format!("Inbox connected: {}", account.email));
    }
    Ok(account)
}

#[tauri::command]
fn mail_disconnect(app: AppHandle) -> Result<(), String> {
    mail::forget()?;
    if let Ok(ws) = require(&app) {
        let _ = ws.append_event("mail_disconnected", Some("support"), "Inbox disconnected; the password was removed from the vault");
    }
    Ok(())
}

/// The newest messages. Kept in memory only: nothing is written to disk.
#[tauri::command]
async fn mail_list(limit: Option<u32>) -> Result<Vec<mail::Message>, String> {
    let (account, password) = mail::saved().ok_or("Connect your inbox first.")?;
    blocking(move || mail::fetch_recent(&account, &password, limit.unwrap_or(30).clamp(1, 100))).await
}

/// Sends the exact text the owner approved, and logs it.
#[tauri::command]
async fn mail_send(app: AppHandle, out: mail::Outgoing) -> Result<(), String> {
    let (account, password) = mail::saved().ok_or("Connect your inbox first.")?;
    if app.state::<AiState>().stopped.load(Ordering::Relaxed) {
        return Err("Everything is stopped. Resume first.".into());
    }
    // PRD X6: limits, warm-up and opt-out are checked here, not in the interface.
    if let Ok(ws) = require(&app) {
        let events = ws.read_all_events()?;
        let now = workspace::now_ms();
        let sent: Vec<u64> = events.iter().filter(|e| e.kind == "mail_sent").map(|e| e.at).collect();
        let today = sent.iter().filter(|at| now.saturating_sub(**at) < 86_400_000).count();
        let opted: Vec<String> = ws.load_state()?.leads.iter().filter(|l| l.opted_out).filter_map(|l| l.email.clone()).collect();
        mail::check_limits(today, sent.first().copied(), now, &out, &opted)?;
    }
    let (to, subject) = (out.to.clone(), out.subject.clone());
    blocking(move || mail::send(&account, &password, &out)).await?;
    if let Ok(ws) = require(&app) {
        let _ = ws.append_event("mail_sent", Some("support"), &format!("Email sent to {to}: {subject} (approved by you)"));
    }
    Ok(())
}

// ---------- MCP connections (STRATEGY §5) ----------

#[tauri::command]
fn mcp_servers(app: AppHandle) -> Result<Vec<mcp::ServerConfig>, String> {
    Ok(mcp::load_config(&config_dir(&app)?))
}

/// Saves a connection. Empty environment values keep what the vault has.
#[tauri::command]
fn mcp_save_server(app: AppHandle, mcp_state: State<mcp::McpState>, server: mcp::ServerConfig, env: std::collections::HashMap<String, String>) -> Result<Vec<mcp::ServerConfig>, String> {
    mcp::check(&server)?;
    let dir = config_dir(&app)?;
    let mut list = mcp::load_config(&dir);
    if !list.iter().any(|s| s.id == server.id) {
        license::check_connections(license::status(&dir).pro, list.len())?;
    }
    let mut saved_env = mcp::load_env(&server.id);
    saved_env.retain(|k, _| server.env_keys.contains(k));
    for (k, v) in env {
        if !v.is_empty() && server.env_keys.contains(&k) {
            saved_env.insert(k, v);
        }
    }
    mcp::save_env(&server.id, &saved_env)?;
    let mut server = server;
    if let Some(old) = list.iter().find(|s| s.id == server.id) {
        if server.tools.is_empty() {
            server.tools = old.tools.clone();
        }
        if server.tool_modes.is_empty() {
            server.tool_modes = old.tool_modes.clone();
        }
    }
    list.retain(|s| s.id != server.id);
    list.push(server.clone());
    mcp::save_config(&dir, &list)?;
    // Restart with the new settings on next use.
    mcp_state.close(&server.id);
    Ok(list)
}

#[tauri::command]
fn mcp_remove_server(app: AppHandle, mcp_state: State<mcp::McpState>, id: String) -> Result<Vec<mcp::ServerConfig>, String> {
    let dir = config_dir(&app)?;
    let mut list = mcp::load_config(&dir);
    list.retain(|s| s.id != id);
    mcp::save_config(&dir, &list)?;
    mcp_state.close(&id);
    let _ = mcp::save_env(&id, &Default::default());
    Ok(list)
}

#[tauri::command]
fn mcp_set_mode(app: AppHandle, id: String, tool: String, mode: mcp::Mode) -> Result<Vec<mcp::ServerConfig>, String> {
    let dir = config_dir(&app)?;
    let mut list = mcp::load_config(&dir);
    let server = list.iter_mut().find(|s| s.id == id).ok_or("That connection is not there.")?;
    server.tool_modes.insert(tool, mode);
    mcp::save_config(&dir, &list)?;
    Ok(list)
}

fn mcp_server_cfg(app: &AppHandle, id: &str) -> Result<mcp::ServerConfig, String> {
    mcp::load_config(&config_dir(app)?).into_iter().find(|s| s.id == id).ok_or_else(|| "That connection is not there.".to_string())
}

fn mcp_ready(app: &AppHandle) -> Result<(), String> {
    if app.state::<AiState>().stopped.load(Ordering::Relaxed) {
        return Err("Everything is stopped. Resume first.".into());
    }
    Ok(())
}

/// Starts the connection and reads its tool list, which is kept for the floors.
#[tauri::command]
async fn mcp_tools(app: AppHandle, id: String) -> Result<Vec<mcp::ServerConfig>, String> {
    mcp_ready(&app)?;
    let cfg = mcp_server_cfg(&app, &id)?;
    let st = app.state::<mcp::McpState>().inner().clone();
    let c = cfg.clone();
    let tools = blocking(move || st.list_tools(&c)).await?;
    let dir = config_dir(&app)?;
    let mut list = mcp::load_config(&dir);
    if let Some(s) = list.iter_mut().find(|s| s.id == id) {
        s.tools = tools;
    }
    mcp::save_config(&dir, &list)?;
    if let Ok(ws) = require(&app) {
        let _ = ws.append_event("mcp_connected", None, &format!("Connection “{}” is ready", cfg.name));
    }
    Ok(list)
}

/// A floor uses a tool the owner set to run by itself. Anything else is refused here.
#[tauri::command]
async fn mcp_call(app: AppHandle, server: String, tool: String, args: serde_json::Value, department_id: Option<String>) -> Result<String, String> {
    mcp_ready(&app)?;
    let cfg = mcp_server_cfg(&app, &server)?;
    if !cfg.enabled || cfg.mode(&tool) != mcp::Mode::Auto {
        return Err("That tool needs your approval first.".into());
    }
    let st = app.state::<mcp::McpState>().inner().clone();
    let (c, t) = (cfg.clone(), tool.clone());
    let res = blocking(move || st.call(&c, &t, args)).await;
    if let Ok(ws) = require(&app) {
        let what = if res.is_ok() { "Used" } else { "Tried" };
        let _ = ws.append_event("mcp_call", department_id.as_deref(), &format!("{what} {} / {tool} (runs by itself)", cfg.name));
    }
    res
}

/// Approving a tool call: runs it first, then records the decision, so a
/// failed call stays on the desk.
#[tauri::command]
async fn mcp_approve(app: AppHandle, id: String, edited: Option<String>) -> Result<Snapshot, String> {
    mcp_ready(&app)?;
    let ws = require(&app)?;
    let st = ws.load_state()?;
    let a = st.approvals.iter().find(|a| a.id == id).ok_or("That approval is not there.")?;
    if a.status != workspace::ApprovalStatus::Waiting {
        return Err("That was already decided.".into());
    }
    let action = a.action.clone().ok_or("This approval has no tool call.")?;
    let args = match edited.as_deref() {
        Some(text) => serde_json::from_str(text).map_err(|_| "The edited text must stay valid JSON.".to_string())?,
        None => action.args.clone(),
    };
    let cfg = mcp_server_cfg(&app, &action.server)?;
    if cfg.mode(&action.tool) == mcp::Mode::Off || !cfg.enabled {
        return Err("That tool is turned off in Settings → Connections.".into());
    }
    let mcp_st = app.state::<mcp::McpState>().inner().clone();
    let (c, t, a2) = (cfg.clone(), action.tool.clone(), args.clone());
    let result = blocking(move || mcp_st.call(&c, &t, a2)).await;
    let dept = a.department_id.clone();
    match result {
        Ok(text) => {
            let state = app.state::<AppState>();
            let _guard = state.lock.lock().map_err(|e| e.to_string())?;
            let pretty = serde_json::to_string_pretty(&args).unwrap_or_default();
            ws.decide(&id, true, Some(format!("{pretty}\n\nResult:\n\n{}", mcp::clip(&text, 4000))))?;
            ws.append_event("mcp_call", Some(&dept), &format!("Used {} / {} (approved by you)", cfg.name, action.tool))?;
            ws.snapshot()
        }
        Err(e) => {
            let _ = ws.append_event("mcp_call", Some(&dept), &format!("Tried {} / {} after your approval: it failed", cfg.name, action.tool));
            Err(e)
        }
    }
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct McpServerStatus {
    on: bool,
    exe: String,
    snippet: String,
    claude_path: Option<String>,
    claude_has_it: bool,
}

#[tauri::command]
fn mcp_server_status(app: AppHandle) -> Result<McpServerStatus, String> {
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let claude = mcp::claude_config_path();
    Ok(McpServerStatus {
        on: mcp::server_on(&config_dir(&app)?),
        snippet: serde_json::to_string_pretty(&serde_json::json!({ "mcpServers": { "nexart-hq": mcp::server_entry(&exe) } })).unwrap_or_default(),
        exe: exe.to_string_lossy().into_owned(),
        claude_has_it: claude.as_deref().is_some_and(mcp::claude_has_it),
        claude_path: claude.map(|p| p.to_string_lossy().into_owned()),
    })
}

#[tauri::command]
fn mcp_server_set(app: AppHandle, on: bool) -> Result<McpServerStatus, String> {
    mcp::set_server(&config_dir(&app)?, on)?;
    if let Ok(ws) = require(&app) {
        let _ = ws.append_event("mcp_server", None, if on { "Outside AI apps may now read the company and add drafts over MCP" } else { "The MCP connection for outside apps was turned off" });
    }
    mcp_server_status(app)
}

#[tauri::command]
fn mcp_claude_add(app: AppHandle) -> Result<McpServerStatus, String> {
    let path = mcp::claude_config_path().ok_or("Could not find where Claude Desktop keeps its settings.")?;
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    mcp::add_to_claude(&path, &exe)?;
    mcp_server_status(app)
}

// ---------- Pro license (STRATEGY §6.1) ----------

#[tauri::command]
fn license_status(app: AppHandle) -> Result<license::Status, String> {
    Ok(license::status(&config_dir(&app)?))
}

#[tauri::command]
fn license_activate(app: AppHandle, key: String) -> Result<license::Status, String> {
    let st = license::activate(&config_dir(&app)?, &key)?;
    if let (Ok(ws), Some(l)) = (require(&app), st.license.as_ref()) {
        let _ = ws.append_event("license", None, &format!("Pro activated ({}) for {}", l.plan, l.name));
    }
    Ok(st)
}

#[tauri::command]
fn license_remove(app: AppHandle) -> Result<license::Status, String> {
    license::remove(&config_dir(&app)?)
}

// ---------- password lock (PRD X9) ----------

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct LockStatus {
    /// A company is open (the pointer leads to a company folder).
    open: bool,
    encrypted: bool,
    unlocked: bool,
    remembered: bool,
    name: Option<String>,
}

#[tauri::command]
fn lock_status(app: AppHandle) -> Result<LockStatus, String> {
    let Some(ws) = current(&app)? else {
        return Ok(LockStatus { open: false, encrypted: false, unlocked: false, remembered: false, name: None });
    };
    let remembered = key_entry(ws.root()).map(|e| e.get_password().is_ok()).unwrap_or(false);
    Ok(LockStatus {
        open: true,
        encrypted: ws.is_encrypted(),
        unlocked: !ws.is_encrypted() || ws.lock().is_some(),
        remembered,
        name: ws.root().file_name().map(|n| n.to_string_lossy().into_owned()),
    })
}

fn remember(ws: &Workspace, lock: &crypt::Lock, yes: bool) -> Result<(), String> {
    let entry = key_entry(ws.root())?;
    if yes {
        entry.set_password(&lock.raw_b64()).map_err(|e| e.to_string())
    } else {
        match entry.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(e) => Err(e.to_string()),
        }
    }
}

#[tauri::command]
fn lock_unlock(app: AppHandle, state: State<AppState>, password: String, remember_here: bool) -> Result<Snapshot, String> {
    let ws = require(&app)?;
    let lock = crypt::unlock(&ws.lock_file()?, &password)?;
    remember(&ws, &lock, remember_here)?;
    *state.key.lock().map_err(|e| e.to_string())? = Some(lock.clone());
    ws.with_lock(Some(lock)).snapshot()
}

#[tauri::command]
fn lock_enable(app: AppHandle, state: State<AppState>, password: String, remember_here: bool) -> Result<Snapshot, String> {
    let _guard = state.lock.lock().map_err(|e| e.to_string())?;
    let mut ws = require(&app)?;
    let lock = ws.enable_lock(&password)?;
    remember(&ws, &lock, remember_here)?;
    *state.key.lock().map_err(|e| e.to_string())? = Some(lock);
    ws.snapshot()
}

#[tauri::command]
fn lock_disable(app: AppHandle, state: State<AppState>, password: String) -> Result<Snapshot, String> {
    let _guard = state.lock.lock().map_err(|e| e.to_string())?;
    let mut ws = require(&app)?;
    ws.disable_lock(&password)?;
    let _ = remember(&ws, &crypt::Lock::from_raw([0; 32]), false);
    *state.key.lock().map_err(|e| e.to_string())? = None;
    ws.snapshot()
}

/// Locks the app now: forgets the key in memory (and on this computer).
#[tauri::command]
fn lock_now(app: AppHandle, state: State<AppState>) -> Result<(), String> {
    if let Some(ws) = current(&app)? {
        let _ = remember(&ws, &crypt::Lock::from_raw([0; 32]), false);
    }
    *state.key.lock().map_err(|e| e.to_string())? = None;
    Ok(())
}

/// Closes the company in the app. Never deletes files: the folder stays
/// where it is and can be opened again.
/// Every company in Documents/Nexart HQ, for the City view (PRD T13).
#[tauri::command]
fn companies_list(app: AppHandle) -> Result<Vec<workspace::CompanySummary>, String> {
    let parent = app.path().document_dir().map_err(|e| e.to_string())?.join(COMPANIES_DIR);
    let open = current(&app)?;
    let here = open.as_ref().map(|w| w.root().to_path_buf());
    let mut out = vec![];
    for entry in fs::read_dir(&parent).into_iter().flatten().flatten() {
        let path = entry.path();
        let ws = Workspace::open(path.clone());
        if !path.is_dir() || !ws.exists() {
            continue;
        }
        let is_here = here.as_deref() == Some(path.as_path());
        // The open company may be unlocked in memory; use that copy for its counts.
        out.push(match (&open, is_here) {
            (Some(w), true) => w.summary(true),
            _ => ws.summary(false),
        });
    }
    out.sort_by(|a, b| b.current.cmp(&a.current).then(a.name.to_lowercase().cmp(&b.name.to_lowercase())));
    Ok(out)
}

/// Moves into another company from the City view. Only folders inside
/// Documents/Nexart HQ can be opened this way.
#[tauri::command]
fn company_switch(app: AppHandle, state: State<AppState>, root: String) -> Result<Option<Snapshot>, String> {
    let parent = app.path().document_dir().map_err(|e| e.to_string())?.join(COMPANIES_DIR);
    let target = PathBuf::from(&root);
    let inside = fs::canonicalize(&target).ok().zip(fs::canonicalize(&parent).ok()).is_some_and(|(t, p)| t.starts_with(&p) && t != p);
    if !inside || !Workspace::open(target.clone()).exists() {
        return Err("That company is not in the Nexart HQ folder.".into());
    }
    {
        let _guard = state.lock.lock().map_err(|e| e.to_string())?;
        *state.key.lock().map_err(|e| e.to_string())? = None;
        fs::write(pointer_path(&app)?, target.to_string_lossy().as_bytes()).map_err(|e| e.to_string())?;
    }
    load_company(app)
}

#[tauri::command]
fn seat_get(app: AppHandle) -> Option<String> {
    seat(&app)
}

/// Sets who works at this computer. An empty name turns names off.
#[tauri::command]
fn seat_set(app: AppHandle, name: String) -> Result<Option<Snapshot>, String> {
    let name = check_seat(&name)?;
    let dir = config_dir(&app)?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    fs::write(dir.join(SEAT_FILE), name.as_bytes()).map_err(|e| e.to_string())?;
    if let Some(ws) = current(&app)?
        && !name.is_empty()
    {
        ws.append_event("seat_named", None, &format!("{name} works on this company from their computer"))?;
    }
    load_company(app)
}

/// A cheap fingerprint of the records, checked every few seconds so a
/// teammate's change on another computer shows up here (PRD D9).
#[tauri::command]
fn company_stamp(app: AppHandle) -> Result<Option<String>, String> {
    Ok(current(&app)?.map(|ws| ws.stamp()))
}

/// Opens a company kept in a folder a sync service shares (OneDrive,
/// Dropbox, Google Drive, Syncthing), so teammates work on the same company.
#[tauri::command]
fn company_open_folder(app: AppHandle, state: State<AppState>, root: String) -> Result<Option<Snapshot>, String> {
    let mut target = fs::canonicalize(root.trim().trim_matches('"')).map_err(|_| "That folder was not found.".to_string())?;
    // Accept the company.md file or the .nexart folder too.
    if target.is_file() || target.file_name().is_some_and(|n| n == ".nexart") {
        target = target.parent().map(PathBuf::from).unwrap_or(target);
    }
    // Windows adds \\?\ in front of a canonical path; keep the plain form.
    let target = PathBuf::from(target.to_string_lossy().trim_start_matches(r"\\?\").to_string());
    if !Workspace::open(target.clone()).exists() {
        return Err("That folder holds no Nexart HQ company. Choose the folder that contains company.md.".into());
    }
    {
        let _guard = state.lock.lock().map_err(|e| e.to_string())?;
        *state.key.lock().map_err(|e| e.to_string())? = None;
        fs::write(pointer_path(&app)?, target.to_string_lossy().as_bytes()).map_err(|e| e.to_string())?;
    }
    load_company(app)
}

#[tauri::command]
fn close_company(app: AppHandle, state: State<AppState>) -> Result<(), String> {
    *state.key.lock().map_err(|e| e.to_string())? = None;
    let pointer = pointer_path(&app)?;
    if pointer.exists() {
        fs::remove_file(pointer).map_err(|e| e.to_string())?;
    }
    Ok(())
}

// ---------- Work and People (PRD 9.2) ----------

fn record_id(prefix: &str) -> String {
    format!("{prefix}-{}", workspace::now_ms())
}

#[tauri::command]
fn task_save(app: AppHandle, state: State<AppState>, mut task: team::Task) -> Result<Snapshot, String> {
    let _guard = state.lock.lock().map_err(|e| e.to_string())?;
    team::check_task(&task)?;
    let ws = require(&app)?;
    let mut st = ws.load_state()?;
    if let Some(d) = task.department_id.as_deref()
        && !st.departments.iter().any(|x| x.id == d)
    {
        return Err(format!("There is no {d} floor."));
    }
    task.done_at = if task.status == team::TaskStatus::Done { task.done_at.or(Some(workspace::now_ms())) } else { None };
    let summary = match st.tasks.iter_mut().find(|t| t.id == task.id) {
        Some(old) => {
            let moved = old.status != task.status;
            *old = task.clone();
            if moved { format!("Task \"{}\" is now {:?}", task.title, task.status).to_lowercase() } else { format!("Task changed: {}", task.title) }
        }
        None => {
            task.id = record_id("task");
            task.created_at = workspace::now_ms();
            st.tasks.push(task.clone());
            format!("New task: {}", task.title)
        }
    };
    ws.save_state(&st)?;
    ws.append_event("task_changed", task.department_id.as_deref(), &summary)?;
    ws.snapshot()
}

#[tauri::command]
fn task_delete(app: AppHandle, state: State<AppState>, id: String) -> Result<Snapshot, String> {
    let _guard = state.lock.lock().map_err(|e| e.to_string())?;
    let ws = require(&app)?;
    let mut st = ws.load_state()?;
    let title = st.tasks.iter().find(|t| t.id == id).map(|t| t.title.clone()).ok_or("That task is not there any more.")?;
    st.tasks.retain(|t| t.id != id);
    ws.save_state(&st)?;
    ws.append_event("task_changed", None, &format!("Task removed: {title}"))?;
    ws.snapshot()
}

#[tauri::command]
fn person_save(app: AppHandle, state: State<AppState>, mut person: team::Person) -> Result<Snapshot, String> {
    let _guard = state.lock.lock().map_err(|e| e.to_string())?;
    team::check_person(&person)?;
    let ws = require(&app)?;
    let mut st = ws.load_state()?;
    match st.people.iter_mut().find(|p| p.id == person.id) {
        Some(old) => *old = person.clone(),
        None => {
            person.id = record_id("person");
            person.created_at = workspace::now_ms();
            st.people.push(person.clone());
        }
    }
    ws.save_state(&st)?;
    ws.append_event("person_changed", None, &format!("Contact saved: {}", person.name))?;
    ws.snapshot()
}

#[tauri::command]
fn person_delete(app: AppHandle, state: State<AppState>, id: String) -> Result<Snapshot, String> {
    let _guard = state.lock.lock().map_err(|e| e.to_string())?;
    let ws = require(&app)?;
    let mut st = ws.load_state()?;
    let name = st.people.iter().find(|p| p.id == id).map(|p| p.name.clone()).ok_or("That contact is not there any more.")?;
    st.people.retain(|p| p.id != id);
    ws.save_state(&st)?;
    ws.append_event("person_changed", None, &format!("Contact removed: {name}"))?;
    ws.snapshot()
}

// ---------- media library (PRD M5) ----------

#[tauri::command]
fn media_list(app: AppHandle) -> Result<Vec<media::MediaItem>, String> {
    Ok(media::list(require(&app)?.root()))
}

/// Adds files (several sizes of one picture arrive as several files).
#[tauri::command]
fn media_add(app: AppHandle, state: State<AppState>, files: Vec<(String, String)>) -> Result<Vec<media::MediaItem>, String> {
    let _guard = state.lock.lock().map_err(|e| e.to_string())?;
    let ws = require(&app)?;
    let mut names = vec![];
    for (name, data) in &files {
        names.push(media::add(ws.root(), name, data)?);
    }
    ws.append_event("media_added", Some("marketing"), &format!("Added to the media library: {}", names.join(", ")))?;
    Ok(media::list(ws.root()))
}

#[tauri::command]
fn media_caption(app: AppHandle, name: String, text: String) -> Result<Vec<media::MediaItem>, String> {
    let ws = require(&app)?;
    media::set_caption(ws.root(), &name, &text)?;
    Ok(media::list(ws.root()))
}

#[tauri::command]
fn media_remove(app: AppHandle, state: State<AppState>, name: String) -> Result<Vec<media::MediaItem>, String> {
    let _guard = state.lock.lock().map_err(|e| e.to_string())?;
    let ws = require(&app)?;
    media::remove(ws.root(), &name)?;
    ws.append_event("media_removed", Some("marketing"), &format!("Removed from the media library: {name}"))?;
    Ok(media::list(ws.root()))
}

/// Pictures, videos and lobby cards the owner chose to share (PRD T11, T16)
/// go to the company's shared/ folder, which then opens on the file.
#[tauri::command]
fn share_save(app: AppHandle, name: String, data: String) -> Result<String, String> {
    use base64::Engine as _;
    let ws = require(&app)?;
    let clean = share_name(&name)?;
    let bytes = base64::engine::general_purpose::STANDARD.decode(data.split(',').next_back().unwrap_or("").as_bytes()).map_err(|_| "That file could not be saved.".to_string())?;
    if bytes.is_empty() || bytes.len() > 200 * 1024 * 1024 {
        return Err("That file could not be saved.".into());
    }
    let dir = ws.root().join("shared");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let target = dir.join(&clean);
    fs::write(&target, bytes).map_err(|e| e.to_string())?;
    let _ = app.opener().reveal_item_in_dir(&target);
    Ok(target.to_string_lossy().into_owned())
}

/// A plain file name with one of the shareable endings.
fn share_name(name: &str) -> Result<String, String> {
    let base = name.rsplit(['/', '\\']).next().unwrap_or("");
    let clean: String = base.chars().map(|c| if c.is_alphanumeric() || c == '.' || c == '-' || c == '_' { c } else { '-' }).take(100).collect();
    let clean = clean.trim_matches(['.', '-']).to_string();
    let ok = [".png", ".webm", ".mp4", ".json", ".md"].iter().any(|e| clean.to_ascii_lowercase().ends_with(e));
    if clean.is_empty() || !ok {
        return Err("Only pictures, videos, lobby cards and skills can be saved here.".into());
    }
    Ok(clean)
}

/// PRD 14.5: everything as normal files, in a folder next to the company.
#[tauri::command]
fn export_everything(app: AppHandle, state: State<AppState>) -> Result<String, String> {
    let _guard = state.lock.lock().map_err(|e| e.to_string())?;
    let ws = require(&app)?;
    let dest = export::export_all(&ws)?;
    let _ = app.opener().open_path(dest.to_string_lossy(), None::<&str>);
    Ok(dest.to_string_lossy().into_owned())
}

/// PRD 14.5: delete everything with one action, after the owner types the folder name.
#[tauri::command]
fn delete_everything(app: AppHandle, state: State<AppState>, typed: String) -> Result<(), String> {
    let _guard = state.lock.lock().map_err(|e| e.to_string())?;
    let ws = require(&app)?;
    export::delete_all(&ws, &typed)?;
    *state.key.lock().map_err(|e| e.to_string())? = None;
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

/// `nexart-hq --mcp`: the MCP server for outside AI apps, without a window.
pub fn mcp_serve() {
    mcp::serve();
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_notification::init())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, _shortcut, event| {
                    use tauri::Emitter;
                    if event.state() == tauri_plugin_global_shortcut::ShortcutState::Pressed {
                        tray::show(app);
                        let _ = app.emit("global-ask", ());
                    }
                })
                .build(),
        )
        .manage(AppState { lock: Mutex::new(()), key: Mutex::new(None) })
        .manage(tray::TrayState::new())
        .setup(|app| {
            tray::build(app.handle())?;
            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event
                && window.app_handle().state::<tray::TrayState>().keep.load(Ordering::Relaxed)
            {
                api.prevent_close();
                let _ = window.hide();
            }
        })
        .manage(AiState::new())
        .manage(mcp::McpState::default())
        .invoke_handler(tauri::generate_handler![
            load_company,
            create_company,
            decide_approval,
            update_floor,
            reorder_floors,
            allow_kind,
            set_memory,
            update_company,
            export_everything,
            media_list,
            task_save,
            task_delete,
            person_save,
            person_delete,
            media_add,
            media_caption,
            media_remove,
            delete_everything,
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
            backup_restore,
            lock_status,
            lock_unlock,
            lock_enable,
            lock_disable,
            lock_now,
            store_catalog,
            store_preview,
            store_install,
            skill_link_preview,
            skill_link_install,
            skill_rollback,
            update_check,
            update_install,
            social_save,
            social_delete,
            social_approve,
            social_mark_published,
            social_publish,
            social_comments,
            social_reply,
            social_results,
            social_accounts,
            social_connect,
            social_disconnect,
            clients_search,
            clients_save,
            clients_update,
            clients_opt_out,
            finance_billing_save,
            finance_save,
            finance_issue,
            finance_set_status,
            finance_delete,
            finance_invoice_from_quote,
            finance_open,
            finance_preview,
            mail_account,
            mail_connect,
            mail_disconnect,
            mail_list,
            mail_send,
            mcp_servers,
            mcp_save_server,
            mcp_remove_server,
            mcp_set_mode,
            mcp_tools,
            mcp_call,
            mcp_approve,
            mcp_server_status,
            mcp_server_set,
            mcp_claude_add,
            license_status,
            license_activate,
            license_remove,
            ai_transcribe,
            companies_list,
            share_save,
            skill_create,
            company_switch,
            company_open_folder,
            company_stamp,
            seat_get,
            seat_set,
            site_read,
            shortcut_set,
            tray::tray_set
        ])
        .build(tauri::generate_context!())
        .expect("error while starting Nexart HQ")
        .run(|_app, _event| {
            // macOS: clicking the Dock icon brings the hidden window back.
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Reopen { .. } = _event {
                tray::show(_app);
            }
        });
}

#[cfg(test)]
mod tests {
    use super::share_name;

    #[test]
    fn shared_files_keep_plain_names_and_known_endings() {
        assert_eq!(share_name("../My building.png").unwrap(), "My-building.png");
        assert_eq!(share_name("lina.nexart-lobby.json").unwrap(), "lina.nexart-lobby.json");
        assert!(share_name("run.exe").is_err());
        assert_eq!(share_name("weekly-report.SKILL.md").unwrap(), "weekly-report.SKILL.md");
        assert!(share_name("...").is_err());
    }
}
