//! The company folder: plain files the user can open without Nexart HQ.
//!
//! Layout (PRD 16.3):
//! ```text
//! <Documents>/Nexart HQ/<Company>/
//!   company.md                 the Company Brief every agent reads
//!   board/decisions.md         approved and rejected items, newest last
//!   departments/<id>/charter.md
//!   departments/<id>/work/     approved results, one Markdown file each
//!   .nexart/state.json         profile, departments, approvals
//!   .nexart/events.jsonl       append-only event log (source of truth for the Tower)
//! ```
//!
//! Only this module writes events. The interface can read them but has no
//! command to edit or delete one (PRD X5).

use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

const DATA_DIR: &str = ".nexart";
const STATE_FILE: &str = "state.json";
const EVENTS_FILE: &str = "events.jsonl";
/// How many recent events a snapshot carries to the interface.
const SNAPSHOT_EVENTS: usize = 300;
const BACKUP_DIR: &str = "backups";
/// One backup per day is kept, for this many days (PRD X8).
const BACKUPS_KEPT: usize = 14;
const DAY_MS: u64 = 24 * 60 * 60 * 1000;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Department {
    pub id: String,
    pub name: String,
    pub lead: String,
    pub charter: String,
    /// A paused floor takes no new work (PRD D1, T6).
    #[serde(default)]
    pub paused: bool,
    /// 1 Suggest, 2 Prepare, 3 Act with limits (PRD 14.1). New floors start at 1.
    #[serde(default = "first_level")]
    pub trust: u8,
    /// Kinds of draft the owner chose to "Always allow" (PRD 14.3). Used only at level 3.
    #[serde(default)]
    pub allow: Vec<String>,
    /// Position in the building, set when the owner reorders floors.
    #[serde(default)]
    pub rank: Option<i32>,
    /// Role, tasks and limits of a custom floor (PRD 10.2). Shape owned by the interface.
    #[serde(default)]
    pub spec: Option<Value>,
    /// Which AI this floor uses (PRD A6): {"mode":"none"} keeps its work on this
    /// computer; {"provider","model"} picks one; absent means the company's choice.
    #[serde(default)]
    pub ai: Option<Value>,
    /// This floor's own 30-day token budget (PRD K2), on top of the company's.
    #[serde(default)]
    pub budget: Option<i64>,
}

fn first_level() -> u8 {
    1
}

impl Default for Department {
    fn default() -> Self {
        Self { id: String::new(), name: String::new(), lead: String::new(), charter: String::new(), paused: false, trust: 1, allow: vec![], rank: None, spec: None, ai: None, budget: None }
    }
}

/// Changes the owner can make to a floor.
#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FloorPatch {
    pub name: Option<String>,
    pub lead: Option<String>,
    pub paused: Option<bool>,
    pub trust: Option<u8>,
    /// Null clears the floor's own AI choice.
    #[serde(default, deserialize_with = "some_value")]
    pub ai: Option<Value>,
    /// Tokens per 30 days; null or 0 removes the floor's own budget.
    #[serde(default, deserialize_with = "some_value")]
    pub budget: Option<Value>,
}

/// Tells "absent" (None) from an explicit null (Some(Null)).
fn some_value<'de, D: serde::Deserializer<'de>>(d: D) -> Result<Option<Value>, D::Error> {
    Value::deserialize(d).map(Some)
}

/// Kinds that are never allowed without a fresh approval (PRD 14.2).
const ALWAYS_ASK: [&str; 9] = ["money", "send", "publish", "sign", "delete", "account", "personal", "install", "permission"];

pub fn always_asks(kind: &str) -> bool {
    let k = kind.to_lowercase();
    ALWAYS_ASK.iter().any(|w| k.split([':', '-', ' ']).any(|part| part.starts_with(w)))
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum ApprovalStatus {
    Waiting,
    Approved,
    Rejected,
}

/// Which AI prepared a draft. Absent for drafts made by templates.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiSource {
    pub provider: String,
    pub model: String,
    pub input_tokens: Option<i64>,
    pub output_tokens: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Approval {
    pub id: String,
    pub department_id: String,
    pub title: String,
    /// Why the agent prepared it.
    pub reason: String,
    /// Who it affects, in plain words.
    pub affects: String,
    pub content: String,
    pub can_undo: bool,
    pub status: ApprovalStatus,
    pub created_at: u64,
    pub decided_at: Option<u64>,
    /// Relative path of the file written on approval.
    pub file: Option<String>,
    /// Set when an AI provider prepared it, so the user sees that data left the computer (PRD A8).
    #[serde(default)]
    pub source: Option<AiSource>,
    /// A tool call that runs only when the owner approves (MCP writes).
    #[serde(default)]
    pub action: Option<ToolAction>,
    /// What sort of work this is, for "Always allow this kind" (PRD 14.3).
    #[serde(default)]
    pub kind: Option<String>,
    /// True when the floor's own allowance approved it, not a click (PRD 14.1 level 3).
    #[serde(default)]
    pub auto: bool,
    /// The teammate who decided, when seats are named (PRD D9).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub decided_by: Option<String>,
}

/// One call to a connected tool, waiting for the owner.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ToolAction {
    pub server: String,
    pub tool: String,
    pub args: Value,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct State {
    /// Onboarding answers. Shape is owned by the interface; Rust stores it as-is.
    pub profile: Value,
    pub departments: Vec<Department>,
    pub approvals: Vec<Approval>,
    /// Skills installed in this company's skills/ folder (PRD 12).
    #[serde(default)]
    pub skills: Vec<crate::skills::InstalledSkill>,
    /// Social Desk posts (PRD 10.9).
    #[serde(default)]
    pub posts: Vec<crate::social::Post>,
    /// Potential clients found in open data (PRD 10.6).
    #[serde(default)]
    pub leads: Vec<crate::clients::Lead>,
    /// Invoices and quotes (STRATEGY §4.1).
    #[serde(default)]
    pub docs: Vec<crate::finance::Doc>,
    /// The company's details printed on its documents.
    #[serde(default)]
    pub billing: Option<crate::finance::Billing>,
    /// Work: tasks as a list, board or calendar (PRD 9.2).
    #[serde(default)]
    pub tasks: Vec<crate::team::Task>,
    /// People: teammates, clients, suppliers (PRD 9.2).
    #[serde(default)]
    pub people: Vec<crate::team::Person>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Event {
    pub id: String,
    pub at: u64,
    pub kind: String,
    pub department_id: Option<String>,
    pub summary: String,
    /// The teammate whose computer did it, when seats are named (PRD D9).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub by: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    pub root: String,
    /// company.md as it is on disk, so the user's own edits reach the agents.
    pub brief: String,
    pub state: State,
    pub events: Vec<Event>,
    /// Each floor's memory.md, one line per item (PRD 10.3).
    pub memory: std::collections::BTreeMap<String, Vec<String>>,
    /// Changes when any record changes on disk, so a teammate's work is
    /// picked up without a restart (PRD D9).
    pub stamp: String,
    /// Copies a sync service made when two computers changed the same file.
    pub conflicts: Vec<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewApproval {
    pub department_id: String,
    pub title: String,
    pub reason: String,
    pub affects: String,
    pub content: String,
    pub can_undo: bool,
    #[serde(default)]
    pub source: Option<AiSource>,
    #[serde(default)]
    pub action: Option<ToolAction>,
    #[serde(default)]
    pub kind: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewCompany {
    pub name: String,
    pub profile: Value,
    pub brief: String,
    pub departments: Vec<Department>,
    pub approvals: Vec<NewApproval>,
}

pub fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

/// Ids only need to be unique inside one company folder.
/// A file a sync service wrote beside the real one after a clash, such as
/// "state-LAPTOP.json", "state (conflicted copy).json" or
/// "state.sync-conflict-20260101-120000-ABC.json".
pub fn is_conflict_copy(name: &str) -> bool {
    let lower = name.to_lowercase();
    if lower.contains("conflict") {
        return true;
    }
    lower.starts_with("state") && lower.ends_with(".json") && lower != STATE_FILE && !lower.ends_with(".tmp")
}

fn new_id(prefix: &str, n: usize) -> String {
    format!("{prefix}-{}-{n}", now_ms())
}

/// A folder- and file-safe version of a name. Keeps letters (including
/// accented ones), digits, spaces and dashes.
pub fn safe_name(input: &str) -> String {
    let cleaned: String = input
        .chars()
        .map(|c| if c.is_alphanumeric() || c == ' ' || c == '-' { c } else { ' ' })
        .collect();
    let collapsed = cleaned.split_whitespace().collect::<Vec<_>>().join(" ");
    let trimmed: String = collapsed.chars().take(60).collect();
    if trimmed.is_empty() { "My Company".into() } else { trimmed }
}

fn slug(input: &str) -> String {
    safe_name(input).to_lowercase().replace(' ', "-")
}

pub struct Workspace {
    root: PathBuf,
    /// The key, when the company database is encrypted and unlocked (PRD X9).
    lock: Option<crate::crypt::Lock>,
    /// The name of the person at this computer, when the company is shared (PRD D9).
    seat: Option<String>,
}

/// One company as the City view shows it (PRD T13): no records, only counts.
#[derive(Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CompanySummary {
    pub root: String,
    pub name: String,
    /// Locked with a password: only the folder name is known.
    pub locked: bool,
    pub floors: Vec<String>,
    pub waiting: usize,
    pub current: bool,
}

impl Workspace {
    /// Counts for the City view, without decrypting anything.
    pub fn summary(&self, current: bool) -> CompanySummary {
        let folder = self.root.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
        let state = if self.is_encrypted() && self.lock.is_none() { None } else { self.load_state().ok() };
        match state {
            Some(st) => CompanySummary {
                root: self.root.to_string_lossy().into_owned(),
                name: st.profile.get("name").and_then(Value::as_str).filter(|n| !n.trim().is_empty()).map(str::to_string).unwrap_or(folder),
                locked: false,
                floors: st.departments.iter().map(|d| d.id.clone()).collect(),
                waiting: st.approvals.iter().filter(|a| a.status == ApprovalStatus::Waiting).count(),
                current,
            },
            None => CompanySummary { root: self.root.to_string_lossy().into_owned(), name: folder, locked: true, floors: vec![], waiting: 0, current },
        }
    }

    pub fn open(root: PathBuf) -> Self {
        Self { root, lock: None, seat: None }
    }

    /// Who works at this computer. Their activity goes to a log of their own,
    /// so two computers syncing the folder never write the same file.
    pub fn with_seat(mut self, seat: Option<String>) -> Self {
        self.seat = seat.filter(|s| !s.trim().is_empty());
        self
    }

    fn events_path(&self) -> PathBuf {
        match &self.seat {
            Some(name) => self.data(&format!("events-{}.jsonl", slug(name))),
            None => self.data(EVENTS_FILE),
        }
    }

    /// Every activity log in a folder: the shared one and one per teammate.
    /// Copies a sync service made of a log are read too; lines are merged by id.
    fn event_files(dir: &Path) -> Vec<PathBuf> {
        let mut files: Vec<PathBuf> = fs::read_dir(dir)
            .map(|r| {
                r.flatten()
                    .map(|e| e.path())
                    .filter(|p| p.is_file() && p.file_name().and_then(|n| n.to_str()).is_some_and(|n| n.starts_with("events") && n.ends_with(".jsonl")))
                    .collect()
            })
            .unwrap_or_default();
        files.sort();
        files
    }

    /// A fingerprint of the records on disk: it changes when anyone saves.
    pub fn stamp(&self) -> String {
        let mut parts = vec![self.data(STATE_FILE), self.root.join("company.md")];
        parts.extend(Self::event_files(&self.data_dir()));
        parts
            .iter()
            .map(|p| {
                let m = fs::metadata(p).ok();
                let at = m.as_ref().and_then(|m| m.modified().ok()).and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map_or(0, |d| d.as_millis());
                format!("{at}:{}", m.map_or(0, |m| m.len()))
            })
            .collect::<Vec<_>>()
            .join(",")
    }

    /// Copies of the company state that a sync service (OneDrive, Dropbox,
    /// Syncthing, Google Drive) made because two computers saved at once.
    pub fn conflicts(&self) -> Vec<String> {
        let mut out: Vec<String> = fs::read_dir(self.data_dir())
            .map(|r| {
                r.flatten()
                    .filter_map(|e| e.file_name().to_str().map(str::to_owned))
                    // Copies of an activity log are merged on read, so only state copies need the owner.
                    .filter(|n| is_conflict_copy(n) && !n.starts_with("events"))
                    .collect()
            })
            .unwrap_or_default();
        out.sort();
        out
    }

    pub fn with_lock(mut self, lock: Option<crate::crypt::Lock>) -> Self {
        self.lock = lock;
        self
    }

    pub fn lock(&self) -> Option<&crate::crypt::Lock> {
        self.lock.as_ref()
    }

    /// True when a password protects this company's records.
    pub fn is_encrypted(&self) -> bool {
        self.data(crate::crypt::LOCK_FILE).is_file()
    }

    pub fn lock_file(&self) -> Result<crate::crypt::LockFile, String> {
        let text = fs::read_to_string(self.data(crate::crypt::LOCK_FILE)).map_err(err)?;
        serde_json::from_str(&text).map_err(err)
    }

    /// Every file in .nexart that holds records, including backups.
    fn record_files(&self) -> Vec<PathBuf> {
        let mut files = vec![self.data(STATE_FILE), self.data("usage.jsonl")];
        files.extend(Self::event_files(&self.data_dir()));
        if let Ok(days) = fs::read_dir(self.data_dir().join(BACKUP_DIR)) {
            for day in days.flatten() {
                files.push(day.path().join(STATE_FILE));
                files.extend(Self::event_files(&day.path()));
            }
        }
        files
    }

    /// Encrypts the records with a new password. Saved answers are cleared
    /// rather than converted.
    pub fn enable_lock(&mut self, password: &str) -> Result<crate::crypt::Lock, String> {
        if self.is_encrypted() {
            return Err("This company already has a password.".into());
        }
        let (file, lock) = crate::crypt::create(password)?;
        let _ = crate::saver::cache_clear(&self.data_dir());
        for f in self.record_files() {
            crate::crypt::convert_file(&f, None, Some(&lock))?;
        }
        write(&self.data(crate::crypt::LOCK_FILE), &serde_json::to_string_pretty(&file).map_err(err)?)?;
        self.lock = Some(lock.clone());
        self.append_event("lock_enabled", None, "The company records are now locked with a password")?;
        Ok(lock)
    }

    /// Removes the password; the records become plain files again.
    pub fn disable_lock(&mut self, password: &str) -> Result<(), String> {
        let lock = crate::crypt::unlock(&self.lock_file()?, password)?;
        let _ = crate::saver::cache_clear(&self.data_dir());
        for f in self.record_files() {
            crate::crypt::convert_file(&f, Some(&lock), None)?;
        }
        fs::remove_file(self.data(crate::crypt::LOCK_FILE)).map_err(err)?;
        self.lock = None;
        self.append_event("lock_disabled", None, "The password was removed from the company records")
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    pub fn data_dir(&self) -> PathBuf {
        self.root.join(DATA_DIR)
    }

    fn data(&self, file: &str) -> PathBuf {
        self.root.join(DATA_DIR).join(file)
    }

    pub fn exists(&self) -> bool {
        self.data(STATE_FILE).is_file()
    }

    /// Picks a folder under `parent` that does not exist yet, so a second
    /// company with the same name never overwrites the first.
    pub fn fresh_root(parent: &Path, name: &str) -> PathBuf {
        let base = safe_name(name);
        let mut candidate = parent.join(&base);
        let mut n = 2;
        while candidate.exists() {
            candidate = parent.join(format!("{base} {n}"));
            n += 1;
        }
        candidate
    }

    pub fn create(root: PathBuf, input: NewCompany) -> Result<Self, String> {
        let ws = Self::open(root);
        fs::create_dir_all(ws.root.join(DATA_DIR)).map_err(err)?;
        fs::create_dir_all(ws.root.join("board")).map_err(err)?;
        write(&ws.root.join("company.md"), &input.brief)?;
        write(
            &ws.root.join("board").join("decisions.md"),
            &format!("# Decisions of {}\n\nEvery approval and rejection, newest last.\n", input.name),
        )?;

        ws.append_event("company_opened", None, &format!("{} opened its doors", input.name))?;

        for dept in &input.departments {
            let dir = ws.root.join("departments").join(&dept.id);
            fs::create_dir_all(dir.join("work")).map_err(err)?;
            write(&dir.join("charter.md"), &dept.charter)?;
            ws.append_event("department_created", Some(&dept.id), &format!("{} moved in", dept.name))?;
        }

        let created_at = now_ms();
        let approvals = input
            .approvals
            .into_iter()
            .enumerate()
            .map(|(i, a)| Approval {
                id: new_id("apr", i),
                department_id: a.department_id,
                title: a.title,
                reason: a.reason,
                affects: a.affects,
                content: a.content,
                can_undo: a.can_undo,
                status: ApprovalStatus::Waiting,
                created_at,
                decided_at: None,
                file: None,
                source: a.source,
                action: a.action,
                kind: a.kind,
                auto: false,
                decided_by: None,
            })
            .collect::<Vec<_>>();

        for a in &approvals {
            ws.append_event("approval_requested", Some(&a.department_id), &format!("{} is ready to check", a.title))?;
        }

        ws.save_state(&State { profile: input.profile, departments: input.departments, approvals, skills: vec![], posts: vec![], leads: vec![], docs: vec![], billing: None, tasks: vec![], people: vec![] })?;
        Ok(ws)
    }

    pub fn load_state(&self) -> Result<State, String> {
        let text = crate::crypt::read_text(&self.data(STATE_FILE), self.lock())?;
        serde_json::from_str(&text).map_err(err)
    }

    /// Write to a temporary file, then rename, so a crash never leaves a
    /// half-written state file (PRD 17: a crash loses no approved work).
    pub fn save_state(&self, state: &State) -> Result<(), String> {
        let path = self.data(STATE_FILE);
        self.backup_today();
        let tmp = path.with_extension("json.tmp");
        let text = serde_json::to_string_pretty(state).map_err(err)?;
        crate::crypt::write_text(&tmp, &text, self.lock())?;
        fs::rename(&tmp, &path).map_err(err)
    }

    /// Before the first change of each day, the current state and event log
    /// are copied to .nexart/backups/<day>/. Old days are pruned.
    fn backup_today(&self) {
        let day = now_ms() / DAY_MS;
        let dir = self.data_dir().join(BACKUP_DIR).join(day.to_string());
        if dir.exists() || !self.data(STATE_FILE).exists() {
            return;
        }
        if fs::create_dir_all(&dir).is_err() {
            return;
        }
        let _ = fs::copy(self.data(STATE_FILE), dir.join(STATE_FILE));
        for f in Self::event_files(&self.data_dir()) {
            if let Some(name) = f.file_name() {
                let _ = fs::copy(&f, dir.join(name));
            }
        }
        let _ = fs::copy(self.root.join("company.md"), dir.join("company.md"));
        let mut days = self.backups();
        while days.len() > BACKUPS_KEPT {
            let old = days.remove(0);
            let _ = fs::remove_dir_all(self.data_dir().join(BACKUP_DIR).join(old.to_string()));
        }
    }

    /// Backup days, oldest first (days since 1970).
    pub fn backups(&self) -> Vec<u64> {
        let mut days: Vec<u64> = fs::read_dir(self.data_dir().join(BACKUP_DIR))
            .map(|r| r.flatten().filter_map(|e| e.file_name().to_str()?.parse().ok()).collect())
            .unwrap_or_default();
        days.sort_unstable();
        days
    }

    /// Puts a backup back. The state and log as they are now are kept first
    /// in .nexart/backups/before-restore-<time>/, so a restore can be undone.
    pub fn restore(&self, day: u64) -> Result<(), String> {
        let src = self.data_dir().join(BACKUP_DIR).join(day.to_string());
        if !src.join(STATE_FILE).is_file() {
            return Err("That backup is not there any more.".into());
        }
        let keep = self.data_dir().join(BACKUP_DIR).join(format!("before-restore-{}", now_ms()));
        fs::create_dir_all(&keep).map_err(err)?;
        let mut now = vec![self.data(STATE_FILE)];
        now.extend(Self::event_files(&self.data_dir()));
        for f in now.iter().filter(|f| f.exists()) {
            if let Some(name) = f.file_name() {
                fs::copy(f, keep.join(name)).map_err(err)?;
            }
        }
        // Check it opens and parses before replacing anything.
        let text = crate::crypt::read_text(&src.join(STATE_FILE), self.lock())?;
        let _: State = serde_json::from_str(&text).map_err(|e| format!("That backup is damaged: {e}"))?;
        let tmp = self.data(STATE_FILE).with_extension("json.tmp");
        crate::crypt::write_text(&tmp, &text, self.lock())?;
        fs::rename(&tmp, self.data(STATE_FILE)).map_err(err)?;
        for f in Self::event_files(&src) {
            if let Some(name) = f.file_name() {
                fs::copy(&f, self.data_dir().join(name)).map_err(err)?;
            }
        }
        self.append_event("restored", None, "A backup was put back")
    }

    /// Opens a new floor (PRD D1). Its folder and charter are written first.
    pub fn add_department(&self, dept: Department) -> Result<(), String> {
        let mut state = self.load_state()?;
        if state.departments.iter().any(|d| d.id == dept.id) {
            return Err(format!("{} is already open.", dept.name));
        }
        if !dept.id.chars().all(|c| c.is_ascii_lowercase() || c == '-') || dept.id.is_empty() {
            return Err("Not a valid floor id.".into());
        }
        let dir = self.root.join("departments").join(&dept.id);
        fs::create_dir_all(dir.join("work")).map_err(err)?;
        if !dir.join("charter.md").exists() {
            write(&dir.join("charter.md"), &dept.charter)?;
        }
        let (id, name) = (dept.id.clone(), dept.name.clone());
        state.departments.push(dept);
        self.save_state(&state)?;
        self.append_event("department_created", Some(&id), &format!("{name} moved in"))
    }

    /// Closes a floor in the app. Its folder and approved work stay on disk.
    pub fn remove_department(&self, id: &str) -> Result<(), String> {
        if id == "board" || id == "ceo" {
            return Err("The Board and the CEO floor stay open.".into());
        }
        let mut state = self.load_state()?;
        let Some(pos) = state.departments.iter().position(|d| d.id == id) else {
            return Err(format!("There is no {id} floor."));
        };
        if state.approvals.iter().any(|a| a.department_id == id && a.status == ApprovalStatus::Waiting) {
            return Err("This floor still has drafts waiting on the Approvals desk. Decide them first.".into());
        }
        let dept = state.departments.remove(pos);
        self.save_state(&state)?;
        self.append_event("department_closed", Some(id), &format!("{} moved out; its files stay in the folder", dept.name))
    }

    pub fn append_event(&self, kind: &str, department_id: Option<&str>, summary: &str) -> Result<(), String> {
        let event = Event {
            id: match &self.seat {
                Some(name) => format!("evt-{}-{}", now_ms(), slug(name)),
                None => new_id("evt", 0),
            },
            at: now_ms(),
            kind: kind.into(),
            department_id: department_id.map(str::to_owned),
            summary: summary.into(),
            by: self.seat.clone(),
        };
        let line = serde_json::to_string(&event).map_err(err)?;
        crate::crypt::append_line(&self.events_path(), &line, self.lock())
    }

    /// The whole activity log, for the export (PRD 14.5): every teammate's
    /// log merged in time order. A torn last line after a crash is skipped.
    pub fn read_all_events(&self) -> Result<Vec<Event>, String> {
        // A sync service's copy of a log repeats its lines: a line already
        // read from an earlier file is skipped, but repeats inside one file stay.
        let mut seen = std::collections::HashSet::new();
        let mut events = Vec::new();
        for file in Self::event_files(&self.data_dir()) {
            let lines: Vec<String> = crate::crypt::read_lines(&file, self.lock()).into_iter().filter(|l| !seen.contains(l)).collect();
            events.extend(lines.iter().filter_map(|l| serde_json::from_str::<Event>(l).ok()));
            seen.extend(lines);
        }
        events.sort_by_key(|e| e.at);
        Ok(events)
    }

    pub fn read_events(&self) -> Result<Vec<Event>, String> {
        let mut events = self.read_all_events()?;
        if events.len() > SNAPSHOT_EVENTS {
            events.drain(..events.len() - SNAPSHOT_EVENTS);
        }
        Ok(events)
    }

    pub fn snapshot(&self) -> Result<Snapshot, String> {
        Ok(Snapshot {
            root: self.root.to_string_lossy().into_owned(),
            brief: fs::read_to_string(self.root.join("company.md")).unwrap_or_default(),
            memory: state_memory(self)?,
            state: self.load_state()?,
            events: self.read_events()?,
            stamp: self.stamp(),
            conflicts: self.conflicts(),
        })
    }

    /// Puts a new draft on the Approvals desk.
    pub fn add_draft(&self, a: NewApproval) -> Result<(), String> {
        let mut state = self.load_state()?;
        let Some(floor) = state.departments.iter().find(|d| d.id == a.department_id) else {
            return Err(format!("There is no {} floor in this company.", a.department_id));
        };
        if floor.paused {
            return Err(format!("{} is paused. Resume it to give it work.", floor.name));
        }
        let allowed = floor.trust >= 3
            && a.action.is_none()
            && a.kind.as_deref().is_some_and(|k| !always_asks(k) && floor.allow.iter().any(|x| x == k));
        let approval = Approval {
            id: new_id("apr", state.approvals.len()),
            department_id: a.department_id,
            title: a.title,
            reason: a.reason,
            affects: a.affects,
            content: a.content,
            can_undo: a.can_undo,
            status: ApprovalStatus::Waiting,
            created_at: now_ms(),
            decided_at: None,
            file: None,
            source: a.source,
            action: a.action,
            kind: a.kind,
            auto: false,
            decided_by: None,
        };
        let (dept, title) = (approval.department_id.clone(), approval.title.clone());
        let id = approval.id.clone();
        state.approvals.push(approval);
        self.save_state(&state)?;
        self.append_event("approval_requested", Some(&dept), &format!("{title} is ready to check"))?;
        if allowed {
            // Level 3: a kind the owner already allowed is filed without a click.
            self.decide_inner(&id, true, None, true)?;
        }
        Ok(())
    }

    /// Records one AI call with its tokens (PRD K1). Written by the core, not the interface.
    pub fn log_ai_call(&self, department_id: Option<&str>, provider: &str, model: &str, tokens: Option<i64>) -> Result<(), String> {
        let used = tokens.map(|t| format!("{t} tokens")).unwrap_or_else(|| "tokens not reported".into());
        if tokens == Some(0) {
            return self.append_event("ai_call", department_id, &format!("Answered from the saved copy ({model}): 0 tokens"));
        }
        self.append_event("ai_call", department_id, &format!("Sent to {provider} ({model}): {used}"))
    }

    /// The only way an approval changes status. Approving writes the
    /// (possibly edited) content to the department's work folder.
    pub fn decide(&self, id: &str, approve: bool, edited: Option<String>) -> Result<(), String> {
        self.decide_inner(id, approve, edited, false)
    }

    fn decide_inner(&self, id: &str, approve: bool, edited: Option<String>, auto: bool) -> Result<(), String> {
        let mut state = self.load_state()?;
        let approval = state
            .approvals
            .iter_mut()
            .find(|a| a.id == id)
            .ok_or_else(|| format!("No approval with id {id}"))?;
        if approval.status != ApprovalStatus::Waiting {
            return Err(format!("\"{}\" was already decided", approval.title));
        }

        let corrected = edited.as_ref().is_some_and(|t| t.trim() != approval.content.trim());
        if let Some(text) = edited {
            approval.content = text;
        }
        approval.decided_at = Some(now_ms());
        approval.auto = auto;
        approval.decided_by = if auto { None } else { self.seat.clone() };
        let dept = approval.department_id.clone();
        let title = approval.title.clone();

        if approve {
            let rel = format!("departments/{dept}/work/{}.md", slug(&title));
            let path = self.root.join(&rel);
            if let Some(parent) = path.parent() {
                fs::create_dir_all(parent).map_err(err)?;
            }
            // PRD 9.2 Files "with versions": an earlier approved version is kept, never overwritten.
            if path.is_file() {
                let versions = self.root.join(format!("departments/{dept}/work/versions"));
                fs::create_dir_all(&versions).map_err(err)?;
                fs::rename(&path, versions.join(format!("{}-{}.md", slug(&title), now_ms()))).map_err(err)?;
            }
            write(&path, &format!("# {title}\n\n{}\n", approval.content))?;
            approval.status = ApprovalStatus::Approved;
            approval.file = Some(rel);
        } else {
            approval.status = ApprovalStatus::Rejected;
        }

        let verdict = match (approve, auto) {
            (true, true) => "Approved by its allowance",
            (true, false) => "Approved",
            _ => "Rejected",
        };
        let mut log = OpenOptions::new()
            .append(true)
            .open(self.root.join("board").join("decisions.md"))
            .map_err(err)?;
        writeln!(log, "\n- {verdict}: {title} ({dept}), at {} ms since 1970", now_ms()).map_err(err)?;

        let file = state.approvals.iter().find(|a| a.id == id).and_then(|a| a.file.clone());
        self.save_state(&state)?;
        let kind = if approve { "approval_approved" } else { "approval_rejected" };
        self.append_event(kind, Some(&dept), &format!("{verdict}: {title}"))?;
        if corrected && approve {
            // The owner's edit is something the floor should learn (PRD 10.3).
            let place = file.unwrap_or_default();
            self.remember(&dept, &format!("The owner corrected \"{title}\" before approving. Follow the approved version ({place}) next time."))?;
        }
        Ok(())
    }

    fn memory_path(&self, dept: &str) -> PathBuf {
        self.root.join("departments").join(dept).join("memory.md")
    }

    /// The floor's memory: the bullet lines of its memory.md.
    pub fn memory(&self, dept: &str) -> Vec<String> {
        fs::read_to_string(self.memory_path(dept))
            .unwrap_or_default()
            .lines()
            .filter_map(|l| l.trim().strip_prefix("- "))
            .map(|l| l.trim().to_owned())
            .filter(|l| !l.is_empty())
            .collect()
    }

    /// Replaces the floor's memory. The owner can read, correct and delete every line.
    pub fn set_memory(&self, dept: &str, lines: &[String]) -> Result<(), String> {
        let state = self.load_state()?;
        let floor = state.departments.iter().find(|d| d.id == dept).ok_or_else(|| format!("There is no {dept} floor."))?;
        let mut text = format!("# What {} knows about this company\n\nOne line per item. Edit or delete any line.\n\n", floor.name);
        for l in lines.iter().map(|l| l.replace('\n', " ")).filter(|l| !l.trim().is_empty()) {
            text.push_str(&format!("- {}\n", l.trim()));
        }
        let path = self.memory_path(dept);
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).map_err(err)?;
        }
        write(&path, &text)?;
        self.append_event("memory_changed", Some(dept), &format!("{} memory now has {} line{}", floor.name, lines.len(), if lines.len() == 1 { "" } else { "s" }))
    }

    /// Adds one line to a floor's memory.
    pub fn remember(&self, dept: &str, line: &str) -> Result<(), String> {
        let mut lines = self.memory(dept);
        if lines.iter().any(|l| l == line) {
            return Ok(());
        }
        lines.push(line.to_owned());
        // Memory stays short so it costs few tokens (PRD K).
        if lines.len() > 40 {
            lines.drain(..lines.len() - 40);
        }
        self.set_memory(dept, &lines)
    }

    /// Rename, pause or change the trust level of a floor (PRD D1, 14.1).
    pub fn update_department(&self, id: &str, patch: FloorPatch) -> Result<(), String> {
        let mut state = self.load_state()?;
        let floor = state.departments.iter_mut().find(|d| d.id == id).ok_or_else(|| format!("There is no {id} floor."))?;
        let mut said = vec![];
        if let Some(name) = patch.name.map(|n| n.trim().to_owned()).filter(|n| !n.is_empty() && *n != floor.name) {
            said.push(format!("renamed from {} to {name}", floor.name));
            floor.name = name.chars().take(40).collect();
        }
        if let Some(lead) = patch.lead.map(|n| n.trim().to_owned()).filter(|n| !n.is_empty()) {
            floor.lead = lead.chars().take(40).collect();
        }
        if let Some(paused) = patch.paused.filter(|p| *p != floor.paused) {
            if paused && (id == "board" || id == "ceo") {
                return Err("The Board and the CEO floor cannot be paused.".into());
            }
            floor.paused = paused;
            said.push(if paused { "paused".into() } else { "back at work".into() });
        }
        if let Some(trust) = patch.trust.filter(|t| *t != floor.trust) {
            if !(1..=3).contains(&trust) {
                return Err("Trust goes from 1 to 3.".into());
            }
            floor.trust = trust;
            if trust < 3 {
                floor.allow.clear();
            }
            said.push(format!("trust level {trust}"));
        }
        if let Some(ai) = patch.ai {
            floor.ai = if ai.is_null() { None } else { Some(ai) };
            said.push(match floor.ai.as_ref().and_then(|v| v.get("mode")).and_then(Value::as_str) {
                Some("none") => "keeps its work on this computer (no AI)".into(),
                _ => match floor.ai.as_ref().and_then(|v| v.get("provider")).and_then(Value::as_str) {
                    Some(p) => format!("uses {p}"),
                    None => "uses the company's AI".into(),
                },
            });
        }
        if let Some(b) = patch.budget {
            let tokens = b.as_i64().filter(|n| *n > 0);
            if !b.is_null() && b.as_i64().is_none_or(|n| n < 0) {
                return Err("A budget is a whole number of tokens.".into());
            }
            if tokens != floor.budget {
                floor.budget = tokens;
                said.push(match tokens {
                    Some(n) => format!("budget {n} tokens per 30 days"),
                    None => "no budget of its own".into(),
                });
            }
        }
        let name = floor.name.clone();
        self.save_state(&state)?;
        if said.is_empty() {
            return Ok(());
        }
        self.append_event("department_changed", Some(id), &format!("{name}: {}", said.join(", ")))
    }

    /// Settings → My company (PRD N11): new answers and a new Company Brief.
    /// The old brief is kept in .nexart/backups first by the daily backup.
    pub fn update_company(&self, profile: Option<Value>, brief: Option<String>) -> Result<(), String> {
        let mut state = self.load_state()?;
        if let Some(p) = profile {
            if !p.is_object() {
                return Err("The company answers are not readable.".into());
            }
            state.profile = p;
        }
        self.save_state(&state)?;
        if let Some(b) = brief {
            write(&self.root.join("company.md"), &b)?;
        }
        self.append_event("company_changed", None, "The company answers and brief were updated")
    }

    /// The floor's own 30-day token budget, if the owner set one (PRD K2).
    pub fn floor_budget(&self, id: &str) -> Option<(String, i64)> {
        self.load_state().ok().and_then(|s| s.departments.into_iter().find(|d| d.id == id)).and_then(|d| d.budget.map(|b| (d.name, b)))
    }

    /// True when the owner chose to keep this floor's work off every AI provider.
    pub fn floor_without_ai(&self, id: &str) -> bool {
        self.load_state()
            .ok()
            .and_then(|s| s.departments.into_iter().find(|d| d.id == id))
            .and_then(|d| d.ai)
            .is_some_and(|v| v.get("mode").and_then(Value::as_str) == Some("none"))
    }

    /// Puts the floors in the owner's order. Board and CEO stay on top.
    pub fn reorder_departments(&self, ids: &[String]) -> Result<(), String> {
        let mut state = self.load_state()?;
        for d in state.departments.iter_mut() {
            d.rank = ids.iter().position(|x| *x == d.id).map(|p| p as i32);
        }
        self.save_state(&state)?;
        self.append_event("department_changed", None, "The floors were put in a new order")
    }

    /// "Always allow this kind" (PRD 14.3). Never for the list in 14.2.
    pub fn allow_kind(&self, id: &str, kind: &str, allow: bool) -> Result<(), String> {
        if always_asks(kind) {
            return Err("This kind always needs your approval.".into());
        }
        let mut state = self.load_state()?;
        let floor = state.departments.iter_mut().find(|d| d.id == id).ok_or_else(|| format!("There is no {id} floor."))?;
        if allow && floor.trust < 3 {
            return Err("Set this floor to level 3, Act with limits, first.".into());
        }
        floor.allow.retain(|k| k != kind);
        if allow {
            floor.allow.push(kind.to_owned());
        }
        let name = floor.name.clone();
        self.save_state(&state)?;
        let verb = if allow { "may now file" } else { "will ask again for" };
        self.append_event("department_changed", Some(id), &format!("{name} {verb} \"{kind}\" without asking"))
    }
}

fn state_memory(ws: &Workspace) -> Result<std::collections::BTreeMap<String, Vec<String>>, String> {
    Ok(ws.load_state()?.departments.iter().map(|d| (d.id.clone(), ws.memory(&d.id))).collect())
}

fn write(path: &Path, text: &str) -> Result<(), String> {
    fs::write(path, text).map_err(err)
}

fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn temp_root(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("nexart-test-{name}-{}", now_ms()));
        let _ = fs::remove_dir_all(&dir);
        dir
    }

    fn sample() -> NewCompany {
        NewCompany {
            name: "Lumina Candles".into(),
            profile: json!({ "name": "Lumina Candles" }),
            brief: "# Lumina Candles\n".into(),
            departments: vec![Department {
                id: "marketing".into(),
                name: "Marketing".into(),
                lead: "Marketing agent".into(),
                charter: "# Marketing\n".into(),
                ..Default::default()
            }],
            approvals: vec![NewApproval {
                department_id: "marketing".into(),
                title: "A week of post ideas".into(),
                reason: "You said posting takes time".into(),
                affects: "Only you".into(),
                content: "Mon: behind the scenes".into(),
                can_undo: true,
                source: None,
                action: None,
                kind: None,
            }],
        }
    }

    #[test]
    fn create_writes_plain_files_and_events() {
        let root = temp_root("create");
        let ws = Workspace::create(root.clone(), sample()).unwrap();
        assert!(root.join("company.md").is_file());
        assert!(root.join("departments/marketing/charter.md").is_file());
        let kinds: Vec<_> = ws.read_events().unwrap().into_iter().map(|e| e.kind).collect();
        assert_eq!(kinds, ["company_opened", "department_created", "approval_requested"]);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn approve_writes_edited_file_once() {
        let root = temp_root("approve");
        let ws = Workspace::create(root.clone(), sample()).unwrap();
        let id = ws.load_state().unwrap().approvals[0].id.clone();

        ws.decide(&id, true, Some("Edited text".into())).unwrap();
        let file = root.join("departments/marketing/work/a-week-of-post-ideas.md");
        assert!(fs::read_to_string(file).unwrap().contains("Edited text"));
        assert_eq!(ws.load_state().unwrap().approvals[0].status, ApprovalStatus::Approved);

        // A decided item cannot be decided again.
        assert!(ws.decide(&id, false, None).is_err());
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn teammates_write_their_own_logs_and_see_each_other() {
        let root = temp_root("seats");
        Workspace::create(root.clone(), sample()).unwrap();
        let amira = Workspace::open(root.clone()).with_seat(Some("Amira".into()));
        let sami = Workspace::open(root.clone()).with_seat(Some("Sami".into()));
        let before = amira.stamp();
        amira.append_event("checkin", None, "Amira checked in").unwrap();
        sami.append_event("checkin", None, "Sami checked in").unwrap();
        assert!(root.join(".nexart/events-amira.jsonl").is_file());
        assert!(root.join(".nexart/events-sami.jsonl").is_file());
        assert_ne!(amira.stamp(), before);
        // Both computers see the same merged log, each line with its author.
        let by: Vec<_> = sami.read_events().unwrap().into_iter().filter(|e| e.kind == "checkin").map(|e| e.by).collect();
        assert_eq!(by, [Some("Amira".to_string()), Some("Sami".to_string())]);
        // A sync service's copy of a log is merged without doubles.
        fs::copy(root.join(".nexart/events-sami.jsonl"), root.join(".nexart/events-sami-LAPTOP.jsonl")).unwrap();
        assert_eq!(amira.read_events().unwrap().iter().filter(|e| e.kind == "checkin").count(), 2);
        // Decisions carry who made them.
        let id = sami.load_state().unwrap().approvals[0].id.clone();
        sami.decide(&id, false, None).unwrap();
        assert_eq!(amira.load_state().unwrap().approvals[0].decided_by.as_deref(), Some("Sami"));
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn sync_conflict_copies_are_found() {
        for name in ["state-LAPTOP.json", "state (Sami's conflicted copy 2026-12-25).json", "state.sync-conflict-20261225-101010-ABCD.json", "events.sync-conflict-1.jsonl"] {
            assert!(is_conflict_copy(name), "{name}");
        }
        for name in ["state.json", "state.json.tmp", "events-sami.jsonl", "usage.jsonl", "lock.json"] {
            assert!(!is_conflict_copy(name), "{name}");
        }
        let root = temp_root("conflict");
        let ws = Workspace::create(root.clone(), sample()).unwrap();
        assert!(ws.snapshot().unwrap().conflicts.is_empty());
        fs::write(root.join(".nexart/state-LAPTOP.json"), "{}").unwrap();
        assert_eq!(ws.snapshot().unwrap().conflicts, ["state-LAPTOP.json"]);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn fresh_root_never_reuses_a_folder() {
        let parent = temp_root("fresh");
        fs::create_dir_all(parent.join("Lumina")).unwrap();
        assert_eq!(Workspace::fresh_root(&parent, "Lumina"), parent.join("Lumina 2"));
        fs::remove_dir_all(parent).unwrap();
    }

    #[test]
    fn ai_drafts_join_the_desk_and_calls_are_logged() {
        let root = temp_root("draft");
        let ws = Workspace::create(root.clone(), sample()).unwrap();
        ws.log_ai_call(Some("marketing"), "openrouter", "openrouter/free", Some(1200)).unwrap();
        ws.add_draft(NewApproval {
            department_id: "marketing".into(),
            title: "Spring post".into(),
            reason: "You asked".into(),
            affects: "Only you".into(),
            content: "Text".into(),
            can_undo: true,
            source: Some(AiSource { provider: "openrouter".into(), model: "x".into(), input_tokens: Some(1000), output_tokens: Some(200) }),
            action: None,
            kind: None,
        })
        .unwrap();
        let snap = ws.snapshot().unwrap();
        assert_eq!(snap.state.approvals.len(), 2);
        assert!(snap.state.approvals[1].source.is_some());
        assert!(snap.events.iter().any(|e| e.kind == "ai_call" && e.summary.contains("1200 tokens")));
        assert!(snap.brief.starts_with("# Lumina"));
        // A floor that does not exist is refused.
        let mut bad = NewApproval { department_id: "legal".into(), title: "x".into(), reason: "".into(), affects: "".into(), content: "".into(), can_undo: true, source: None, action: None, kind: None };
        assert!(ws.add_draft(bad).is_err());
        bad = NewApproval { department_id: "marketing".into(), title: "y".into(), reason: "".into(), affects: "".into(), content: "".into(), can_undo: true, source: None, action: None, kind: None };
        assert!(ws.add_draft(bad).is_ok());
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn city_summary_counts_without_records() {
        let root = temp_root("city");
        let ws = Workspace::create(root.clone(), sample()).unwrap();
        let s = ws.summary(true);
        assert_eq!((s.name.as_str(), s.locked, s.floors.len(), s.waiting, s.current), ("Lumina Candles", false, 1, 1, true));
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn trust_pause_memory_and_allowances() {
        let root = temp_root("trust");
        let ws = Workspace::create(root.clone(), sample()).unwrap();
        let draft = |kind: &str| NewApproval { department_id: "marketing".into(), title: format!("Post plan {kind}"), reason: "".into(), affects: "".into(), content: "Plan".into(), can_undo: true, source: None, action: None, kind: Some(kind.into()) };
        // New floors start at level 1 and cannot allow kinds yet.
        assert_eq!(ws.load_state().unwrap().departments[0].trust, 1);
        assert!(ws.allow_kind("marketing", "doc:post-plan", true).is_err());
        ws.update_department("marketing", FloorPatch { trust: Some(3), name: Some("Growth".into()), ..Default::default() }).unwrap();
        // K2: a floor's own budget is set, read back and cleared.
        ws.update_department("marketing", FloorPatch { budget: Some(serde_json::json!(5000)), ..Default::default() }).unwrap();
        assert_eq!(ws.floor_budget("marketing"), Some(("Growth".into(), 5000)));
        assert!(ws.update_department("marketing", FloorPatch { budget: Some(serde_json::json!(-3)), ..Default::default() }).is_err());
        ws.update_department("marketing", FloorPatch { budget: Some(Value::Null), ..Default::default() }).unwrap();
        assert_eq!(ws.floor_budget("marketing"), None);
        assert!(ws.allow_kind("marketing", "send:email", true).is_err(), "14.2 kinds always ask");
        ws.allow_kind("marketing", "doc:post-plan", true).unwrap();
        ws.add_draft(draft("doc:post-plan")).unwrap();
        ws.add_draft(draft("doc:other")).unwrap();
        let st = ws.load_state().unwrap();
        assert_eq!(st.departments[0].name, "Growth");
        let filed = st.approvals.iter().find(|a| a.kind.as_deref() == Some("doc:post-plan")).unwrap();
        assert!(filed.auto && filed.status == ApprovalStatus::Approved);
        assert!(st.approvals.iter().any(|a| a.kind.as_deref() == Some("doc:other") && a.status == ApprovalStatus::Waiting));
        // Pause stops new work; the Board cannot pause.
        ws.update_department("marketing", FloorPatch { paused: Some(true), ..Default::default() }).unwrap();
        assert!(ws.add_draft(draft("doc:x")).is_err());
        // An edited approval teaches the floor.
        let id = ws.load_state().unwrap().approvals[0].id.clone();
        ws.decide(&id, true, Some("Better text".into())).unwrap();
        assert_eq!(ws.memory("marketing").len(), 1);
        ws.set_memory("marketing", &["Prices in euros".into()]).unwrap();
        assert_eq!(ws.snapshot().unwrap().memory["marketing"], vec!["Prices in euros".to_string()]);
        // Lowering trust clears the allowances.
        ws.update_department("marketing", FloorPatch { trust: Some(2), ..Default::default() }).unwrap();
        assert!(ws.load_state().unwrap().departments[0].allow.is_empty());
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn floors_open_and_close_without_losing_files() {
        let root = temp_root("floors");
        let ws = Workspace::create(root.clone(), sample()).unwrap();
        let sales = Department { id: "sales".into(), name: "Sales".into(), lead: "Sales agent".into(), charter: "# Sales\n".into(), ..Default::default() };
        ws.add_department(sales.clone()).unwrap();
        assert!(ws.add_department(sales).is_err(), "no second Sales floor");
        assert!(root.join("departments/sales/charter.md").is_file());
        // Marketing has a waiting draft, so it cannot close yet.
        assert!(ws.remove_department("marketing").is_err());
        ws.remove_department("sales").unwrap();
        assert!(root.join("departments/sales/charter.md").is_file(), "files stay");
        assert!(ws.remove_department("ceo").is_err());
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn backups_restore_and_keep_the_present() {
        let root = temp_root("backup");
        let ws = Workspace::create(root.clone(), sample()).unwrap();
        let id = ws.load_state().unwrap().approvals[0].id.clone();
        // The first save of the day backs up the state as it was.
        ws.decide(&id, true, None).unwrap();
        let days = ws.backups();
        assert_eq!(days.len(), 1);
        ws.restore(days[0]).unwrap();
        assert_eq!(ws.load_state().unwrap().approvals[0].status, ApprovalStatus::Waiting);
        assert!(fs::read_dir(root.join(".nexart/backups")).unwrap().flatten().any(|e| e.file_name().to_string_lossy().starts_with("before-restore")));
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn a_locked_company_keeps_working_and_hides_its_records() {
        let root = temp_root("lock");
        let mut ws = Workspace::create(root.clone(), sample()).unwrap();
        ws.enable_lock("a long password").unwrap();
        let id = ws.load_state().unwrap().approvals[0].id.clone();
        ws.decide(&id, true, None).unwrap();
        let raw = fs::read_to_string(root.join(".nexart/state.json")).unwrap_or_default();
        assert!(!raw.contains("Lumina"), "state is not readable without the key");
        assert!(!fs::read_to_string(root.join(".nexart/events.jsonl")).unwrap().contains("opened its doors"));
        // Without the key, nothing opens.
        assert!(Workspace::open(root.clone()).load_state().unwrap_err().starts_with("LOCKED"));
        // The approved work stays a plain file.
        assert!(fs::read_to_string(root.join("departments/marketing/work/a-week-of-post-ideas.md")).unwrap().contains("behind the scenes"));
        assert!(ws.disable_lock("wrong one!").is_err());
        ws.disable_lock("a long password").unwrap();
        assert!(Workspace::open(root.clone()).read_events().unwrap().len() >= 4);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn safe_name_strips_path_characters() {
        assert_eq!(safe_name("../Café: Lune/"), "Café Lune");
        assert_eq!(safe_name("///"), "My Company");
    }
}
