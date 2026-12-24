//! PRD 9.2: Work (tasks as a list, board or calendar) and People (agents,
//! real teammates, clients, suppliers). Plain records in the company state.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum TaskStatus {
    Todo,
    Doing,
    Done,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Task {
    pub id: String,
    pub title: String,
    #[serde(default)]
    pub notes: String,
    /// The floor responsible, or none for the owner.
    #[serde(default)]
    pub department_id: Option<String>,
    pub status: TaskStatus,
    /// YYYY-MM-DD
    #[serde(default)]
    pub due: Option<String>,
    pub created_at: u64,
    #[serde(default)]
    pub done_at: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum PersonKind {
    Teammate,
    Client,
    Supplier,
    Other,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Person {
    pub id: String,
    pub name: String,
    pub kind: PersonKind,
    #[serde(default)]
    pub role: String,
    #[serde(default)]
    pub email: Option<String>,
    #[serde(default)]
    pub phone: Option<String>,
    #[serde(default)]
    pub notes: String,
    pub created_at: u64,
}

pub fn valid_day(d: &str) -> bool {
    let b = d.as_bytes();
    d.len() == 10 && b[4] == b'-' && b[7] == b'-' && d.chars().enumerate().all(|(i, c)| i == 4 || i == 7 || c.is_ascii_digit())
}

pub fn check_task(t: &Task) -> Result<(), String> {
    if t.title.trim().is_empty() {
        return Err("Give the task a title.".into());
    }
    if t.due.as_deref().is_some_and(|d| !valid_day(d)) {
        return Err("The due day is not a date.".into());
    }
    Ok(())
}

pub fn check_person(p: &Person) -> Result<(), String> {
    if p.name.trim().is_empty() {
        return Err("Write a name.".into());
    }
    if p.email.as_deref().is_some_and(|e| !e.is_empty() && (!e.contains('@') || e.contains(' '))) {
        return Err("That email address does not look right.".into());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn checks() {
        let mut t = Task { id: "t".into(), title: " ".into(), notes: "".into(), department_id: None, status: TaskStatus::Todo, due: None, created_at: 0, done_at: None };
        assert!(check_task(&t).is_err());
        t.title = "Call the bakery".into();
        t.due = Some("2026-13".into());
        assert!(check_task(&t).is_err());
        t.due = Some("2026-12-28".into());
        assert!(check_task(&t).is_ok());
        let p = Person { id: "p".into(), name: "Sara".into(), kind: PersonKind::Supplier, role: "".into(), email: Some("sara at x".into()), phone: None, notes: "".into(), created_at: 0 };
        assert!(check_person(&p).is_err());
    }
}
