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
use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

const DATA_DIR: &str = ".nexart";
const STATE_FILE: &str = "state.json";
const EVENTS_FILE: &str = "events.jsonl";
/// How many recent events a snapshot carries to the interface.
const SNAPSHOT_EVENTS: usize = 300;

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
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct State {
    /// Onboarding answers. Shape is owned by the interface; Rust stores it as-is.
    pub profile: Value,
    pub departments: Vec<Department>,
    pub approvals: Vec<Approval>,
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
}

impl Workspace {
    pub fn open(root: PathBuf) -> Self {
        Self { root }
    }

    pub fn root(&self) -> &Path {
        &self.root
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
            })
            .collect::<Vec<_>>();

        for a in &approvals {
            ws.append_event("approval_requested", Some(&a.department_id), &format!("{} is ready to check", a.title))?;
        }

        ws.save_state(&State { profile: input.profile, departments: input.departments, approvals })?;
        Ok(ws)
    }

    pub fn load_state(&self) -> Result<State, String> {
        let text = fs::read_to_string(self.data(STATE_FILE)).map_err(err)?;
        serde_json::from_str(&text).map_err(err)
    }

    /// Write to a temporary file, then rename, so a crash never leaves a
    /// half-written state file (PRD 17: a crash loses no approved work).
    fn save_state(&self, state: &State) -> Result<(), String> {
        let path = self.data(STATE_FILE);
        let tmp = path.with_extension("json.tmp");
        let text = serde_json::to_string_pretty(state).map_err(err)?;
        write(&tmp, &text)?;
        fs::rename(&tmp, &path).map_err(err)
    }

    fn append_event(&self, kind: &str, department_id: Option<&str>, summary: &str) -> Result<(), String> {
        let event = Event {
            id: new_id("evt", 0),
            at: now_ms(),
            kind: kind.into(),
            department_id: department_id.map(str::to_owned),
            summary: summary.into(),
        };
        let mut file = OpenOptions::new()
            .create(true)
            .append(true)
            .open(self.data(EVENTS_FILE))
            .map_err(err)?;
        let line = serde_json::to_string(&event).map_err(err)?;
        writeln!(file, "{line}").map_err(err)
    }

    pub fn read_events(&self) -> Result<Vec<Event>, String> {
        let path = self.data(EVENTS_FILE);
        if !path.exists() {
            return Ok(vec![]);
        }
        let file = fs::File::open(path).map_err(err)?;
        let mut events: Vec<Event> = BufReader::new(file)
            .lines()
            .map_while(Result::ok)
            // A torn last line after a crash is skipped, not fatal.
            .filter_map(|l| serde_json::from_str(&l).ok())
            .collect();
        if events.len() > SNAPSHOT_EVENTS {
            events.drain(..events.len() - SNAPSHOT_EVENTS);
        }
        Ok(events)
    }

    pub fn snapshot(&self) -> Result<Snapshot, String> {
        Ok(Snapshot {
            root: self.root.to_string_lossy().into_owned(),
            state: self.load_state()?,
            events: self.read_events()?,
        })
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
    fn safe_name_strips_path_characters() {
        assert_eq!(safe_name("../Café: Lune/"), "Café Lune");
        assert_eq!(safe_name("///"), "My Company");
    }
}
