//! PRD 14.5: export everything as normal files, and delete everything with one action.
//!
//! The export is a plain folder next to the company folder: every Markdown
//! file as it is, plus CSV tables of the records that live in .nexart (readable
//! even when the company is locked with a password, because the owner unlocked it).

use crate::workspace::{now_ms, Workspace};
use serde_json::Value;
use std::collections::BTreeSet;
use std::fs;
use std::path::{Path, PathBuf};

fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

/// One CSV cell: quoted when needed; nested values as JSON.
fn cell(v: &Value) -> String {
    let raw = match v {
        Value::Null => String::new(),
        Value::String(s) => s.clone(),
        Value::Bool(_) | Value::Number(_) => v.to_string(),
        _ => v.to_string(),
    };
    // A cell that starts with = + - @ is kept as text in spreadsheets.
    let safe = if raw.starts_with(['=', '+', '-', '@']) { format!("'{raw}") } else { raw };
    if safe.contains([',', '"', '\n', '\r']) { format!("\"{}\"", safe.replace('"', "\"\"")) } else { safe }
}

/// A table of objects: one column per field seen, in first-seen order.
pub fn csv(rows: &[Value]) -> String {
    let mut cols: Vec<String> = vec![];
    let mut seen = BTreeSet::new();
    for r in rows {
        if let Some(o) = r.as_object() {
            for k in o.keys() {
                if seen.insert(k.clone()) {
                    cols.push(k.clone());
                }
            }
        }
    }
    let mut out = cols.iter().map(|c| cell(&Value::String(c.clone()))).collect::<Vec<_>>().join(",");
    out.push('\n');
    for r in rows {
        let line = cols.iter().map(|c| cell(r.get(c).unwrap_or(&Value::Null))).collect::<Vec<_>>().join(",");
        out.push_str(&line);
        out.push('\n');
    }
    out
}

fn copy_tree(from: &Path, to: &Path) -> Result<usize, String> {
    let mut n = 0;
    fs::create_dir_all(to).map_err(err)?;
    for entry in fs::read_dir(from).map_err(err)?.flatten() {
        let name = entry.file_name();
        if name == ".nexart" {
            continue;
        }
        let path = entry.path();
        if path.is_dir() {
            n += copy_tree(&path, &to.join(&name))?;
        } else {
            fs::copy(&path, to.join(&name)).map_err(err)?;
            n += 1;
        }
    }
    Ok(n)
}

/// Writes the export folder and returns its path.
pub fn export_all(ws: &Workspace) -> Result<PathBuf, String> {
    let root = ws.root();
    let parent = root.parent().ok_or("The company folder has no parent folder.")?;
    let name = root.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| "Company".into());
    let day = chrono_day(now_ms());
    let mut dest = parent.join(format!("{name} export {day}"));
    let mut i = 2;
    while dest.exists() {
        dest = parent.join(format!("{name} export {day} ({i})"));
        i += 1;
    }
    let files = copy_tree(root, &dest)?;
    let state = serde_json::to_value(ws.load_state()?).map_err(err)?;
    let tables = dest.join("tables");
    fs::create_dir_all(&tables).map_err(err)?;
    for (key, file) in [("approvals", "approvals.csv"), ("leads", "clients.csv"), ("docs", "invoices-and-quotes.csv"), ("posts", "posts.csv"), ("skills", "skills.csv"), ("departments", "floors.csv")] {
        let rows = state.get(key).and_then(Value::as_array).cloned().unwrap_or_default();
        fs::write(tables.join(file), csv(&rows)).map_err(err)?;
    }
    let events: Vec<Value> = ws.read_all_events()?.into_iter().filter_map(|e| serde_json::to_value(e).ok()).collect();
    fs::write(tables.join("activity-log.csv"), csv(&events)).map_err(err)?;
    fs::write(tables.join("company.json"), serde_json::to_string_pretty(&state).map_err(err)?).map_err(err)?;
    fs::write(
        dest.join("README.txt"),
        format!(
            "Export of {name}, made by Nexart HQ.\n\n{files} files copied as they are (Markdown you can open anywhere).\nThe tables folder has CSV files for spreadsheets and the full records as JSON.\nThis export is not password-protected: keep it somewhere safe.\nInvoices are in departments/finance/; print one to PDF from Nexart HQ or any Markdown viewer.\n"
        ),
    )
    .map_err(err)?;
    ws.append_event("exported", None, &format!("Everything was exported to {}", dest.display()))?;
    Ok(dest)
}

/// "2026-12-24" from milliseconds, without a date crate.
fn chrono_day(ms: u64) -> String {
    let days = (ms / 86_400_000) as i64;
    // Civil-from-days (Howard Hinnant), proleptic Gregorian.
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    format!("{:04}-{:02}-{:02}", if m <= 2 { y + 1 } else { y }, m, d)
}

/// Deletes the whole company folder. The caller checks the typed name first.
pub fn delete_all(ws: &Workspace, typed: &str) -> Result<(), String> {
    let name = ws.root().file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    if typed.trim() != name {
        return Err(format!("Type the folder name exactly: {name}"));
    }
    if !ws.root().join(".nexart").join("state.json").is_file() {
        return Err("That folder does not look like a Nexart HQ company; nothing was deleted.".into());
    }
    fs::remove_dir_all(ws.root()).map_err(err)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn csv_quotes_and_guards_cells() {
        let rows = vec![serde_json::json!({"a": "x,y", "b": "=SUM(1)"}), serde_json::json!({"a": "say \"hi\"", "c": 3})];
        let out = csv(&rows);
        assert_eq!(out.lines().next().unwrap(), "a,b,c");
        assert!(out.contains("\"x,y\""));
        assert!(out.contains("'=SUM(1)"));
        assert!(out.contains("\"say \"\"hi\"\"\""));
    }

    #[test]
    fn days_print_as_dates() {
        assert_eq!(chrono_day(0), "1970-01-01");
        assert_eq!(chrono_day(1_766_534_400_000), "2025-12-24");
    }
}
