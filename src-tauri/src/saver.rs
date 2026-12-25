//! Token Saver (PRD 13.4). Every rule here runs in code before a request
//! leaves the computer:
//!
//! 1. Input cleaning: extra blank lines and trailing spaces are removed.
//! 2. Short memory: only the most recent turns are sent, by saver level.
//! 3. Answer length cap, by saver level.
//! 4. Response cache: the same question to the same model with the same
//!    brief and charter is answered from the company folder for free. A
//!    changed brief or charter changes the system prompt, so the old answer
//!    is never reused (K7, K8).
//! 5. Usage ledger and a 30-day token budget the core enforces (K1, K2).

use crate::ai::{ChatMessage, ChatReply};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use crate::crypt::{self, Lock};
use std::fs;
use std::path::Path;

const CACHE_DIR: &str = "cache";
const USAGE_FILE: &str = "usage.jsonl";
const CACHE_TTL_MS: u64 = 7 * 24 * 60 * 60 * 1000;
pub const WINDOW_MS: u64 = 30 * 24 * 60 * 60 * 1000;

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum Level {
    Maximum,
    #[default]
    Balanced,
    Quality,
}

impl Level {
    /// How many recent messages are sent.
    pub fn memory(self) -> usize {
        match self {
            Level::Maximum => 3,
            Level::Balanced => 7,
            Level::Quality => 40,
        }
    }
    /// Cap on the answer length, in tokens.
    pub fn max_output(self) -> u32 {
        match self {
            Level::Maximum => 2000,
            Level::Balanced => 4000,
            Level::Quality => 16000,
        }
    }
}

/// Removes trailing spaces and runs of blank lines. Words are never changed.
pub fn clean(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut blank = 0;
    for line in text.replace("\r\n", "\n").lines() {
        let line = line.trim_end();
        if line.is_empty() {
            blank += 1;
            if blank > 1 {
                continue;
            }
        } else {
            blank = 0;
        }
        out.push_str(line);
        out.push('\n');
    }
    out.trim().to_string()
}

/// Keeps the newest messages, always starting on a user turn.
pub fn trim_history(messages: Vec<ChatMessage>, keep: usize) -> Vec<ChatMessage> {
    let mut msgs: Vec<ChatMessage> = messages
        .into_iter()
        .map(|m| ChatMessage { role: m.role, content: clean(&m.content) })
        .collect();
    if msgs.len() > keep {
        msgs.drain(..msgs.len() - keep);
    }
    while msgs.first().is_some_and(|m| m.role == "assistant") {
        msgs.remove(0);
    }
    msgs
}

/// A rough token estimate (about 4 characters per token), used only for
/// the "about" figures in the usage view, never for billing.
pub fn estimate(chars: usize) -> i64 {
    (chars as i64 + 3) / 4
}

pub fn cache_key(provider: &str, model: &str, system: &str, messages: &[ChatMessage]) -> String {
    let mut h = Sha256::new();
    for part in [provider, model, system] {
        h.update(part.as_bytes());
        h.update([0]);
    }
    for m in messages {
        h.update(m.role.as_bytes());
        h.update([0]);
        h.update(m.content.as_bytes());
        h.update([0]);
    }
    h.finalize().iter().map(|b| format!("{b:02x}")).collect()
}

#[derive(Serialize, Deserialize)]
struct Cached {
    at: u64,
    reply: ChatReply,
}

pub fn cache_get(data_dir: &Path, key: &str, now: u64, lock: Option<&Lock>) -> Option<ChatReply> {
    let text = crypt::read_text(&data_dir.join(CACHE_DIR).join(format!("{key}.json")), lock).ok()?;
    let c: Cached = serde_json::from_str(&text).ok()?;
    (now.saturating_sub(c.at) < CACHE_TTL_MS).then_some(c.reply)
}

pub fn cache_put(data_dir: &Path, key: &str, reply: &ChatReply, now: u64, lock: Option<&Lock>) -> Result<(), String> {
    let dir = data_dir.join(CACHE_DIR);
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let text = serde_json::to_string(&Cached { at: now, reply: reply.clone() }).map_err(|e| e.to_string())?;
    crypt::write_text(&dir.join(format!("{key}.json")), &text, lock)
}

/// Empties the cache, for example after the user asks for fresh answers.
pub fn cache_clear(data_dir: &Path) -> Result<usize, String> {
    let dir = data_dir.join(CACHE_DIR);
    let Ok(entries) = fs::read_dir(&dir) else { return Ok(0) };
    let mut n = 0;
    for e in entries.flatten() {
        if fs::remove_file(e.path()).is_ok() {
            n += 1;
        }
    }
    Ok(n)
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct UsageLine {
    pub at: u64,
    pub department_id: Option<String>,
    pub provider: String,
    pub model: String,
    pub input_tokens: i64,
    pub output_tokens: i64,
    /// About how many input tokens the same request would have used without the saver.
    pub baseline_tokens: i64,
    pub cached: bool,
}

pub fn record(data_dir: &Path, line: &UsageLine, lock: Option<&Lock>) -> Result<(), String> {
    crypt::append_line(&data_dir.join(USAGE_FILE), &serde_json::to_string(line).map_err(|e| e.to_string())?, lock)
}

pub fn read_usage(data_dir: &Path, since: u64, lock: Option<&Lock>) -> Vec<UsageLine> {
    crypt::read_lines(&data_dir.join(USAGE_FILE), lock)
        .iter()
        .filter_map(|l| serde_json::from_str::<UsageLine>(l).ok())
        .filter(|u| u.at >= since)
        .collect()
}

#[derive(Serialize, Default, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Bucket {
    pub key: String,
    pub calls: u32,
    pub used: i64,
}

#[derive(Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Summary {
    pub since: u64,
    pub calls: u32,
    pub cached_calls: u32,
    pub used: i64,
    /// About how many tokens the same work would have used without the saver.
    pub baseline: i64,
    pub budget: Option<i64>,
    pub by_department: Vec<Bucket>,
    pub by_model: Vec<Bucket>,
}

fn add(buckets: &mut Vec<Bucket>, key: &str, used: i64) {
    match buckets.iter_mut().find(|b| b.key == key) {
        Some(b) => {
            b.calls += 1;
            b.used += used;
        }
        None => buckets.push(Bucket { key: key.into(), calls: 1, used }),
    }
}

pub fn summarize(lines: &[UsageLine], since: u64, budget: Option<i64>) -> Summary {
    let mut s = Summary { since, budget, ..Default::default() };
    for u in lines {
        let used = u.input_tokens + u.output_tokens;
        s.calls += 1;
        s.cached_calls += u.cached as u32;
        s.used += used;
        // Without the saver: the full input, plus the answer (paid again on a cache hit).
        s.baseline += u.baseline_tokens.max(u.input_tokens) + u.output_tokens;
        add(&mut s.by_department, u.department_id.as_deref().unwrap_or("general"), used);
        add(&mut s.by_model, &u.model, used);
    }
    s.by_department.sort_by_key(|b| -b.used);
    s.by_model.sort_by_key(|b| -b.used);
    s
}

/// K2: the core refuses to send once the 30-day budget is spent.
pub fn check_budget(used: i64, budget: Option<i64>) -> Result<(), String> {
    match budget {
        Some(b) if b > 0 && used >= b => Err(format!(
            "The token budget is spent: {used} of {b} tokens in the last 30 days. Raise it in Settings → AI, or wait for older calls to leave the 30-day window."
        )),
        _ => Ok(()),
    }
}

/// K2: a floor with its own budget stops when that budget is spent, even if
/// the company still has tokens left.
pub fn check_floor_budget(used: i64, budget: Option<i64>, floor: &str) -> Result<(), String> {
    match budget {
        Some(b) if b > 0 && used >= b => Err(format!(
            "{floor} has spent its own budget: {used} of {b} tokens in the last 30 days. Raise it in the floor's settings."
        )),
        _ => Ok(()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn m(role: &str, c: &str) -> ChatMessage {
        ChatMessage { role: role.into(), content: c.into() }
    }

    #[test]
    fn clean_keeps_words_and_drops_padding() {
        assert_eq!(clean("Hi  \r\n\r\n\r\n\r\nthere \n"), "Hi\n\nthere");
    }

    #[test]
    fn history_keeps_newest_and_starts_with_user() {
        let msgs = vec![m("user", "1"), m("assistant", "2"), m("user", "3"), m("assistant", "4"), m("user", "5")];
        let kept = trim_history(msgs, 4);
        assert_eq!(kept.len(), 3);
        assert_eq!(kept[0].content, "3");
    }

    #[test]
    fn cache_key_changes_with_the_brief() {
        let msgs = vec![m("user", "Plan my week")];
        let a = cache_key("openrouter", "x", "brief v1", &msgs);
        let b = cache_key("openrouter", "x", "brief v2", &msgs);
        assert_ne!(a, b);
        assert_eq!(a, cache_key("openrouter", "x", "brief v1", &msgs));
    }

    #[test]
    fn cache_round_trip_and_expiry() {
        let dir = std::env::temp_dir().join(format!("nexart-cache-{}", crate::workspace::now_ms()));
        let reply = ChatReply { text: "ok".into(), provider: "p".into(), model: "m".into(), input_tokens: Some(1), output_tokens: Some(1), cached: false };
        cache_put(&dir, "k", &reply, 1000, None).unwrap();
        assert!(cache_get(&dir, "k", 2000, None).is_some());
        assert!(cache_get(&dir, "k", 1000 + CACHE_TTL_MS + 1, None).is_none());
        assert_eq!(cache_clear(&dir).unwrap(), 1);
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn budget_and_summary() {
        assert!(check_budget(900, Some(1000)).is_ok());
        assert!(check_budget(1000, Some(1000)).is_err());
        assert!(check_budget(5, None).is_ok());
        assert!(check_floor_budget(400, Some(500), "Marketing").is_ok());
        assert!(check_floor_budget(500, Some(500), "Marketing").unwrap_err().contains("Marketing"));
        assert!(check_floor_budget(9_999, None, "Marketing").is_ok());
        let lines = vec![
            UsageLine { model: "a".into(), input_tokens: 100, output_tokens: 50, baseline_tokens: 400, ..Default::default() },
            UsageLine { model: "a".into(), cached: true, baseline_tokens: 400, ..Default::default() },
        ];
        let s = summarize(&lines, 0, Some(10_000));
        assert_eq!((s.calls, s.cached_calls, s.used, s.baseline), (2, 1, 150, 850));
    }
}
