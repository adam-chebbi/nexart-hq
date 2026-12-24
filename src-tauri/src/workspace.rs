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
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Event {
    pub id: String,
    pub at: u64,
    pub kind: String,
    pub department_id: Option<String>,
    pub summary: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    pub root: String,
    /// company.md as it is on disk, so the user's own edits reach the agents.
    pub brief: String,
    pub state: State,
    pub events: Vec<Event>,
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
}

impl Workspace {
    pub fn open(root: PathBuf) -> Self {
        Self { root, lock: None }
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
        let mut files = vec![self.data(STATE_FILE), self.data(EVENTS_FILE), self.data("usage.jsonl")];
        if let Ok(days) = fs::read_dir(self.data_dir().join(BACKUP_DIR)) {
            for day in days.flatten() {
                files.push(day.path().join(STATE_FILE));
                files.push(day.path().join(EVENTS_FILE));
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
            })
            .collect::<Vec<_>>();

        for a in &approvals {
            ws.append_event("approval_requested", Some(&a.department_id), &format!("{} is ready to check", a.title))?;
        }

        ws.save_state(&State { profile: input.profile, departments: input.departments, approvals, skills: vec![], posts: vec![], leads: vec![], docs: vec![], billing: None })?;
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
        let _ = fs::copy(self.data(EVENTS_FILE), dir.join(EVENTS_FILE));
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
        for f in [STATE_FILE, EVENTS_FILE] {
            if self.data(f).exists() {
                fs::copy(self.data(f), keep.join(f)).map_err(err)?;
            }
        }
        // Check it opens and parses before replacing anything.
        let text = crate::crypt::read_text(&src.join(STATE_FILE), self.lock())?;
        let _: State = serde_json::from_str(&text).map_err(|e| format!("That backup is damaged: {e}"))?;
        let tmp = self.data(STATE_FILE).with_extension("json.tmp");
        crate::crypt::write_text(&tmp, &text, self.lock())?;
        fs::rename(&tmp, self.data(STATE_FILE)).map_err(err)?;
        if src.join(EVENTS_FILE).is_file() {
            fs::copy(src.join(EVENTS_FILE), self.data(EVENTS_FILE)).map_err(err)?;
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
            id: new_id("evt", 0),
            at: now_ms(),
            kind: kind.into(),
            department_id: department_id.map(str::to_owned),
            summary: summary.into(),
        };
        let line = serde_json::to_string(&event).map_err(err)?;
        crate::crypt::append_line(&self.data(EVENTS_FILE), &line, self.lock())
    }

    pub fn read_events(&self) -> Result<Vec<Event>, String> {
        // A torn last line after a crash is skipped, not fatal.
        let mut events: Vec<Event> = crate::crypt::read_lines(&self.data(EVENTS_FILE), self.lock())
            .iter()
            .filter_map(|l| serde_json::from_str(l).ok())
            .collect();
        if events.len() > SNAPSHOT_EVENTS {
            events.drain(..events.len() - SNAPSHOT_EVENTS);
        }
        Ok(events)
    }

    pub fn snapshot(&self) -> Result<Snapshot, String> {
        Ok(Snapshot {
            root: self.root.to_string_lossy().into_owned(),
            brief: fs::read_to_string(self.root.join("company.md")).unwrap_or_default(),
            state: self.load_state()?,
            events: self.read_events()?,
        })
    }

    /// Puts a new draft on the Approvals desk.
    pub fn add_draft(&self, a: NewApproval) -> Result<(), String> {
        let mut state = self.load_state()?;
        if !state.departments.iter().any(|d| d.id == a.department_id) {
            return Err(format!("There is no {} floor in this company.", a.department_id));
        }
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
        };
        let (dept, title) = (approval.department_id.clone(), approval.title.clone());
        state.approvals.push(approval);
        self.save_state(&state)?;
        self.append_event("approval_requested", Some(&dept), &format!("{title} is ready to check"))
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
        let mut state = self.load_state()?;
        let approval = state
            .approvals
            .iter_mut()
            .find(|a| a.id == id)
            .ok_or_else(|| format!("No approval with id {id}"))?;
        if approval.status != ApprovalStatus::Waiting {
            return Err(format!("\"{}\" was already decided", approval.title));
        }

        if let Some(text) = edited {
            approval.content = text;
        }
        approval.decided_at = Some(now_ms());
        let dept = approval.department_id.clone();
        let title = approval.title.clone();

        if approve {
            let rel = format!("departments/{dept}/work/{}.md", slug(&title));
            let path = self.root.join(&rel);
            if let Some(parent) = path.parent() {
                fs::create_dir_all(parent).map_err(err)?;
            }
            write(&path, &format!("# {title}\n\n{}\n", approval.content))?;
            approval.status = ApprovalStatus::Approved;
            approval.file = Some(rel);
        } else {
            approval.status = ApprovalStatus::Rejected;
        }

        let verdict = if approve { "Approved" } else { "Rejected" };
        let mut log = OpenOptions::new()
            .append(true)
            .open(self.root.join("board").join("decisions.md"))
            .map_err(err)?;
        writeln!(log, "\n- {verdict}: {title} ({dept}), at {} ms since 1970", now_ms()).map_err(err)?;

        self.save_state(&state)?;
        let kind = if approve { "approval_approved" } else { "approval_rejected" };
        self.append_event(kind, Some(&dept), &format!("{verdict}: {title}"))
    }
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
        })
        .unwrap();
        let snap = ws.snapshot().unwrap();
        assert_eq!(snap.state.approvals.len(), 2);
        assert!(snap.state.approvals[1].source.is_some());
        assert!(snap.events.iter().any(|e| e.kind == "ai_call" && e.summary.contains("1200 tokens")));
        assert!(snap.brief.starts_with("# Lumina"));
        // A floor that does not exist is refused.
        let mut bad = NewApproval { department_id: "legal".into(), title: "x".into(), reason: "".into(), affects: "".into(), content: "".into(), can_undo: true, source: None, action: None };
        assert!(ws.add_draft(bad).is_err());
        bad = NewApproval { department_id: "marketing".into(), title: "y".into(), reason: "".into(), affects: "".into(), content: "".into(), can_undo: true, source: None, action: None };
        assert!(ws.add_draft(bad).is_ok());
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn floors_open_and_close_without_losing_files() {
        let root = temp_root("floors");
        let ws = Workspace::create(root.clone(), sample()).unwrap();
        let sales = Department { id: "sales".into(), name: "Sales".into(), lead: "Sales agent".into(), charter: "# Sales\n".into() };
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
