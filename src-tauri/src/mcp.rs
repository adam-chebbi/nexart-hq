//! MCP, both ways (STRATEGY §5), with no server of ours.
//!
//! Client: the owner connects MCP servers (local programs speaking JSON-RPC
//! over stdio). Floors may use their tools. A tool that only reads runs by
//! itself; anything else waits on the Approvals desk. Every call is logged and
//! the emergency stop closes every connection.
//!
//! Server: `nexart-hq --mcp` lets an outside AI app (Claude Desktop and
//! others) read the company and add drafts. Drafts only: it can never approve,
//! send, publish or delete. It is off until the owner turns it on.

use std::collections::HashMap;
use std::fs;
use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::mpsc::{self, Receiver, RecvTimeoutError};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

const CONFIG_FILE: &str = "mcp-servers.json";
const SERVER_FLAG: &str = "mcp-server-on";
const PROTOCOL: &str = "2025-06-18";
const START_TIMEOUT: Duration = Duration::from_secs(60);
const CALL_TIMEOUT: Duration = Duration::from_secs(90);
/// What reaches the AI from one tool result. Keeps the token bill small.
pub const MAX_RESULT: usize = 8_000;
const MAX_FILE: u64 = 200 * 1024;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Mode {
    /// Runs when a floor asks, without asking the owner. Read-only tools.
    Auto,
    /// Goes to the Approvals desk first.
    Ask,
    Off,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ToolMeta {
    pub name: String,
    #[serde(default)]
    pub description: String,
    /// The server says the tool changes nothing.
    #[serde(default)]
    pub read_only: bool,
    #[serde(default)]
    pub input_schema: Value,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ServerConfig {
    pub id: String,
    pub name: String,
    pub command: String,
    #[serde(default)]
    pub args: Vec<String>,
    /// Names of the environment values; the values stay in the vault.
    #[serde(default)]
    pub env_keys: Vec<String>,
    #[serde(default = "yes")]
    pub enabled: bool,
    /// The owner's choice per tool. Missing means the default for its kind.
    #[serde(default)]
    pub tool_modes: HashMap<String, Mode>,
    /// The last tool list, so a floor knows the tools without starting the server.
    #[serde(default)]
    pub tools: Vec<ToolMeta>,
}

fn yes() -> bool {
    true
}

impl ServerConfig {
    pub fn mode(&self, tool: &str) -> Mode {
        if let Some(m) = self.tool_modes.get(tool) {
            return *m;
        }
        match self.tools.iter().find(|t| t.name == tool) {
            Some(t) if t.read_only => Mode::Auto,
            Some(_) => Mode::Ask,
            None => Mode::Off,
        }
    }
}

// ---------- configuration ----------

pub fn load_config(dir: &Path) -> Vec<ServerConfig> {
    fs::read_to_string(dir.join(CONFIG_FILE)).ok().and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default()
}

pub fn save_config(dir: &Path, list: &[ServerConfig]) -> Result<(), String> {
    fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let text = serde_json::to_string_pretty(list).map_err(|e| e.to_string())?;
    fs::write(dir.join(CONFIG_FILE), text).map_err(|e| e.to_string())
}

fn env_entry(id: &str) -> Result<keyring::Entry, String> {
    keyring::Entry::new(crate::VAULT_SERVICE, &format!("mcp-{id}")).map_err(|e| e.to_string())
}

pub fn load_env(id: &str) -> HashMap<String, String> {
    env_entry(id).ok().and_then(|e| e.get_password().ok()).and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default()
}

pub fn save_env(id: &str, env: &HashMap<String, String>) -> Result<(), String> {
    let entry = env_entry(id)?;
    if env.is_empty() {
        return match entry.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(e) => Err(e.to_string()),
        };
    }
    entry.set_password(&serde_json::to_string(env).map_err(|e| e.to_string())?).map_err(|e| e.to_string())
}

pub fn check(cfg: &ServerConfig) -> Result<(), String> {
    if cfg.name.trim().is_empty() || cfg.command.trim().is_empty() {
        return Err("Give the connection a name and a command.".into());
    }
    if !cfg.id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') || cfg.id.is_empty() || cfg.id.len() > 40 {
        return Err("The connection id may use only letters, digits and dashes.".into());
    }
    if cfg.env_keys.iter().any(|k| k.is_empty() || !k.chars().all(|c| c.is_ascii_alphanumeric() || c == '_')) {
        return Err("Environment names use only letters, digits and _.".into());
    }
    Ok(())
}

// ---------- client ----------

struct Conn {
    child: Child,
    stdin: ChildStdin,
    rx: Receiver<String>,
    next: u64,
}

impl Drop for Conn {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

fn command(cfg: &ServerConfig) -> Command {
    // npx, uvx and friends are .cmd scripts on Windows, which only cmd can start.
    #[cfg(windows)]
    let mut cmd = {
        use std::os::windows::process::CommandExt;
        let plain_exe = cfg.command.to_lowercase().ends_with(".exe");
        let mut c = if plain_exe {
            Command::new(&cfg.command)
        } else {
            let mut c = Command::new("cmd");
            c.arg("/C").arg(&cfg.command);
            c
        };
        c.creation_flags(0x0800_0000); // no console window
        c
    };
    #[cfg(not(windows))]
    let mut cmd = Command::new(&cfg.command);
    cmd.args(&cfg.args);
    cmd
}

impl Conn {
    fn start(cfg: &ServerConfig, env: &HashMap<String, String>) -> Result<Conn, String> {
        let mut cmd = command(cfg);
        cmd.envs(env).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null());
        let mut child = cmd.spawn().map_err(|e| format!("Could not start “{}”: {e}. Is it installed?", cfg.command))?;
        let stdin = child.stdin.take().ok_or("No input pipe.")?;
        let stdout = child.stdout.take().ok_or("No output pipe.")?;
        let (tx, rx) = mpsc::channel();
        std::thread::spawn(move || {
            for line in BufReader::new(stdout).lines() {
                let Ok(line) = line else { break };
                if tx.send(line).is_err() {
                    break;
                }
            }
        });
        let mut conn = Conn { child, stdin, rx, next: 1 };
        conn.request(
            "initialize",
            json!({ "protocolVersion": PROTOCOL, "capabilities": {}, "clientInfo": { "name": "Nexart HQ", "version": env!("CARGO_PKG_VERSION") } }),
            START_TIMEOUT,
        )?;
        conn.send(&json!({ "jsonrpc": "2.0", "method": "notifications/initialized" }))?;
        Ok(conn)
    }

    fn send(&mut self, msg: &Value) -> Result<(), String> {
        let mut line = serde_json::to_string(msg).map_err(|e| e.to_string())?;
        line.push('\n');
        self.stdin.write_all(line.as_bytes()).and_then(|_| self.stdin.flush()).map_err(|_| "The connection closed.".to_string())
    }

    fn request(&mut self, method: &str, params: Value, timeout: Duration) -> Result<Value, String> {
        let id = self.next;
        self.next += 1;
        self.send(&json!({ "jsonrpc": "2.0", "id": id, "method": method, "params": params }))?;
        let deadline = Instant::now() + timeout;
        loop {
            let left = deadline.saturating_duration_since(Instant::now());
            let line = match self.rx.recv_timeout(left) {
                Ok(l) => l,
                Err(RecvTimeoutError::Timeout) => return Err("The connection did not answer in time.".into()),
                Err(RecvTimeoutError::Disconnected) => return Err("The connection closed.".into()),
            };
            let Ok(msg) = serde_json::from_str::<Value>(&line) else { continue };
            // A request from the server (ping, roots…): answer and keep waiting.
            if msg.get("method").is_some() {
                if let Some(rid) = msg.get("id").cloned() {
                    let reply = if msg["method"] == "ping" {
                        json!({ "jsonrpc": "2.0", "id": rid, "result": {} })
                    } else {
                        json!({ "jsonrpc": "2.0", "id": rid, "error": { "code": -32601, "message": "Not supported" } })
                    };
                    self.send(&reply)?;
                }
                continue;
            }
            if msg.get("id").and_then(Value::as_u64) != Some(id) {
                continue;
            }
            if let Some(e) = msg.get("error") {
                return Err(format!("The tool refused: {}", e.get("message").and_then(Value::as_str).unwrap_or("unknown error")));
            }
            return Ok(msg.get("result").cloned().unwrap_or(Value::Null));
        }
    }
}

/// Open connections, by server id.
#[derive(Default, Clone)]
pub struct McpState {
    conns: Arc<Mutex<HashMap<String, Conn>>>,
}

impl McpState {
    fn with<T>(&self, cfg: &ServerConfig, f: impl FnOnce(&mut Conn) -> Result<T, String>) -> Result<T, String> {
        let mut conns = self.conns.lock().map_err(|e| e.to_string())?;
        if !conns.contains_key(&cfg.id) {
            let conn = Conn::start(cfg, &load_env(&cfg.id))?;
            conns.insert(cfg.id.clone(), conn);
        }
        let out = f(conns.get_mut(&cfg.id).expect("just inserted"));
        if out.is_err() && conns.get_mut(&cfg.id).is_some_and(|c| c.child.try_wait().ok().flatten().is_some()) {
            conns.remove(&cfg.id);
        }
        out
    }

    pub fn close(&self, id: &str) {
        if let Ok(mut c) = self.conns.lock() {
            c.remove(id);
        }
    }

    /// The emergency stop: every connection is closed at once.
    pub fn close_all(&self) {
        if let Ok(mut c) = self.conns.lock() {
            c.clear();
        }
    }

    pub fn list_tools(&self, cfg: &ServerConfig) -> Result<Vec<ToolMeta>, String> {
        self.with(cfg, |conn| {
            let mut out = Vec::new();
            let mut cursor: Option<String> = None;
            for _ in 0..20 {
                let params = match &cursor {
                    Some(c) => json!({ "cursor": c }),
                    None => json!({}),
                };
                let res = conn.request("tools/list", params, START_TIMEOUT)?;
                out.extend(parse_tools(&res));
                cursor = res.get("nextCursor").and_then(Value::as_str).map(str::to_string);
                if cursor.is_none() {
                    break;
                }
            }
            Ok(out)
        })
    }

    pub fn call(&self, cfg: &ServerConfig, tool: &str, args: Value) -> Result<String, String> {
        let res = self.with(cfg, |conn| conn.request("tools/call", json!({ "name": tool, "arguments": args }), CALL_TIMEOUT))?;
        let text = result_text(&res);
        if res.get("isError").and_then(Value::as_bool) == Some(true) {
            return Err(format!("The tool reported a problem: {}", clip(&text, 500)));
        }
        Ok(clip(&text, MAX_RESULT))
    }
}

pub fn parse_tools(res: &Value) -> Vec<ToolMeta> {
    res.get("tools")
        .and_then(Value::as_array)
        .map(|list| {
            list.iter()
                .filter_map(|t| {
                    Some(ToolMeta {
                        name: t.get("name")?.as_str()?.to_string(),
                        description: clip(t.get("description").and_then(Value::as_str).unwrap_or(""), 400),
                        read_only: t.pointer("/annotations/readOnlyHint").and_then(Value::as_bool).unwrap_or(false),
                        input_schema: t.get("inputSchema").cloned().unwrap_or(json!({})),
                    })
                })
                .collect()
        })
        .unwrap_or_default()
}

pub fn result_text(res: &Value) -> String {
    let mut parts = Vec::new();
    for item in res.get("content").and_then(Value::as_array).into_iter().flatten() {
        match item.get("type").and_then(Value::as_str) {
            Some("text") => parts.push(item.get("text").and_then(Value::as_str).unwrap_or("").to_string()),
            Some("resource") => parts.push(item.pointer("/resource/text").and_then(Value::as_str).unwrap_or("[a file]").to_string()),
            Some(other) => parts.push(format!("[{other}]")),
            None => {}
        }
    }
    if parts.is_empty()
        && let Some(s) = res.get("structuredContent")
    {
        parts.push(s.to_string());
    }
    parts.join("\n")
}

pub fn clip(s: &str, max: usize) -> String {
    if s.chars().count() <= max {
        return s.to_string();
    }
    let mut out: String = s.chars().take(max).collect();
    out.push_str("\n[…cut]");
    out
}

// ---------- server: `nexart-hq --mcp` ----------

/// Where Tauri keeps this app's settings, found without starting the app.
pub fn app_config_dir() -> Option<PathBuf> {
    const ID: &str = "tn.nexart.hq";
    #[cfg(windows)]
    let base = std::env::var_os("APPDATA").map(PathBuf::from);
    #[cfg(target_os = "macos")]
    let base = std::env::var_os("HOME").map(|h| PathBuf::from(h).join("Library").join("Application Support"));
    #[cfg(all(unix, not(target_os = "macos")))]
    let base = std::env::var_os("XDG_CONFIG_HOME").map(PathBuf::from).or_else(|| std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".config")));
    base.map(|b| b.join(ID))
}

pub fn server_on(dir: &Path) -> bool {
    dir.join(SERVER_FLAG).is_file()
}

pub fn set_server(dir: &Path, on: bool) -> Result<(), String> {
    fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let flag = dir.join(SERVER_FLAG);
    if on {
        fs::write(flag, b"on").map_err(|e| e.to_string())
    } else if flag.exists() {
        fs::remove_file(flag).map_err(|e| e.to_string())
    } else {
        Ok(())
    }
}

/// Where Claude Desktop keeps its MCP list.
pub fn claude_config_path() -> Option<PathBuf> {
    #[cfg(windows)]
    let base = std::env::var_os("APPDATA").map(PathBuf::from);
    #[cfg(target_os = "macos")]
    let base = std::env::var_os("HOME").map(|h| PathBuf::from(h).join("Library").join("Application Support"));
    #[cfg(all(unix, not(target_os = "macos")))]
    let base = std::env::var_os("XDG_CONFIG_HOME").map(PathBuf::from).or_else(|| std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".config")));
    base.map(|b| b.join("Claude").join("claude_desktop_config.json"))
}

pub fn server_entry(exe: &Path) -> Value {
    json!({ "command": exe.to_string_lossy(), "args": ["--mcp"] })
}

/// Adds (or updates) our entry and keeps everything else in the file.
pub fn add_to_claude(path: &Path, exe: &Path) -> Result<(), String> {
    let mut doc: Value = match fs::read_to_string(path) {
        Ok(text) if !text.trim().is_empty() => serde_json::from_str(&text).map_err(|_| "Claude Desktop's settings file is not valid JSON, so it was left alone.".to_string())?,
        _ => json!({}),
    };
    let obj = doc.as_object_mut().ok_or("Claude Desktop's settings file has an unexpected shape.")?;
    let servers = obj.entry("mcpServers").or_insert_with(|| json!({}));
    servers.as_object_mut().ok_or("mcpServers has an unexpected shape.")?.insert("nexart-hq".into(), server_entry(exe));
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    fs::write(path, serde_json::to_string_pretty(&doc).map_err(|e| e.to_string())?).map_err(|e| e.to_string())
}

pub fn claude_has_it(path: &Path) -> bool {
    fs::read_to_string(path).ok().and_then(|t| serde_json::from_str::<Value>(&t).ok()).is_some_and(|d| d.pointer("/mcpServers/nexart-hq").is_some())
}

fn server_tools() -> Value {
    let ro = json!({ "readOnlyHint": true });
    json!([
        { "name": "company_brief", "description": "The Company Brief (company.md): what the business is, sells and how it talks.", "inputSchema": { "type": "object", "properties": {} }, "annotations": ro },
        { "name": "list_floors", "description": "The departments (floors) of the company and their charters.", "inputSchema": { "type": "object", "properties": {} }, "annotations": ro },
        { "name": "waiting_approvals", "description": "Drafts waiting for the owner on the Approvals desk.", "inputSchema": { "type": "object", "properties": {} }, "annotations": ro },
        { "name": "recent_activity", "description": "The latest entries of the company log.", "inputSchema": { "type": "object", "properties": { "limit": { "type": "integer", "minimum": 1, "maximum": 200 } } }, "annotations": ro },
        { "name": "money_summary", "description": "Invoices and quotes: number, client, total, status and due date.", "inputSchema": { "type": "object", "properties": {} }, "annotations": ro },
        { "name": "list_files", "description": "Files in the company folder (relative paths).", "inputSchema": { "type": "object", "properties": { "folder": { "type": "string", "description": "Optional sub-folder, for example departments/marketing" } } }, "annotations": ro },
        { "name": "read_file", "description": "Reads one text file from the company folder.", "inputSchema": { "type": "object", "properties": { "path": { "type": "string" } }, "required": ["path"] }, "annotations": ro },
        { "name": "add_draft", "description": "Puts a draft on the owner's Approvals desk. It is not sent or used until the owner approves it.", "inputSchema": { "type": "object", "properties": { "floor": { "type": "string", "description": "Floor id from list_floors, for example marketing" }, "title": { "type": "string" }, "content": { "type": "string", "description": "The draft, in Markdown" }, "reason": { "type": "string", "description": "Why you prepared it" } }, "required": ["floor", "title", "content"] }, "annotations": { "readOnlyHint": false, "destructiveHint": false } }
    ])
}

/// Paths that stay private: the app's own data and anything outside the folder.
pub fn safe_rel(rel: &str) -> Result<PathBuf, String> {
    let p = Path::new(rel.trim_start_matches(['/', '\\']));
    if rel.contains(':') || p.components().any(|c| !matches!(c, std::path::Component::Normal(_))) {
        return Err("That path leaves the company folder.".into());
    }
    if p.components().next().is_some_and(|c| c.as_os_str() == ".nexart") {
        return Err("The app's own data is not shared.".into());
    }
    Ok(p.to_path_buf())
}

fn walk(root: &Path, dir: &Path, out: &mut Vec<String>) {
    let Ok(entries) = fs::read_dir(dir) else { return };
    for e in entries.flatten() {
        if out.len() >= 300 {
            return;
        }
        let path = e.path();
        let name = e.file_name().to_string_lossy().into_owned();
        if name.starts_with('.') {
            continue;
        }
        if path.is_dir() {
            walk(root, &path, out);
        } else if let Ok(rel) = path.strip_prefix(root) {
            out.push(rel.to_string_lossy().replace('\\', "/"));
        }
    }
}

fn open_company(dir: &Path) -> Result<crate::workspace::Workspace, String> {
    let text = fs::read_to_string(dir.join("current-company.txt")).map_err(|_| "No company is open in Nexart HQ yet.".to_string())?;
    let ws = crate::workspace::Workspace::open(PathBuf::from(text.trim()));
    if !ws.exists() {
        return Err("The company folder is missing.".into());
    }
    if !ws.is_encrypted() {
        return Ok(ws);
    }
    let lock = crate::key_entry(ws.root())
        .ok()
        .and_then(|e| e.get_password().ok())
        .and_then(|s| crate::crypt::Lock::from_b64(&s))
        .filter(|l| ws.lock_file().and_then(|f| crate::crypt::verify(&f, l)).is_ok())
        .ok_or("The company is locked. Unlock it in Nexart HQ with “Remember on this computer” ticked.")?;
    Ok(ws.with_lock(Some(lock)))
}

fn run_server_tool(dir: &Path, name: &str, args: &Value) -> Result<String, String> {
    let ws = open_company(dir)?;
    let text = match name {
        "company_brief" => fs::read_to_string(ws.root().join("company.md")).unwrap_or_default(),
        "list_floors" => {
            let st = ws.load_state()?;
            st.departments.iter().map(|d| format!("## {} (id: {}, lead: {})\n{}", d.name, d.id, d.lead, d.charter)).collect::<Vec<_>>().join("\n\n")
        }
        "waiting_approvals" => {
            let st = ws.load_state()?;
            let list: Vec<String> = st
                .approvals
                .iter()
                .filter(|a| a.status == crate::workspace::ApprovalStatus::Waiting)
                .map(|a| format!("- [{}] {} — {}", a.department_id, a.title, a.reason))
                .collect();
            if list.is_empty() { "Nothing is waiting.".into() } else { list.join("\n") }
        }
        "recent_activity" => {
            let limit = args.get("limit").and_then(Value::as_u64).unwrap_or(30).clamp(1, 200) as usize;
            let ev = ws.read_events()?;
            ev.iter().rev().take(limit).map(|e| format!("- {} {}: {}", e.at, e.department_id.as_deref().unwrap_or("company"), e.summary)).collect::<Vec<_>>().join("\n")
        }
        "money_summary" => {
            let st = ws.load_state()?;
            let rows: Vec<String> = st
                .docs
                .iter()
                .map(|d| {
                    let t = crate::finance::totals(&d.items, d.vat_rate).total;
                    format!("- {:?} {} · {} · {t:.2} {} · {:?} · due {}", d.kind, if d.number.is_empty() { "(draft)" } else { &d.number }, d.client.name, d.currency, d.status, d.due)
                })
                .collect();
            if rows.is_empty() { "No invoices or quotes yet.".into() } else { rows.join("\n") }
        }
        "list_files" => {
            let folder = args.get("folder").and_then(Value::as_str).unwrap_or("");
            let start = if folder.is_empty() { ws.root().to_path_buf() } else { ws.root().join(safe_rel(folder)?) };
            let mut out = Vec::new();
            walk(ws.root(), &start, &mut out);
            out.sort();
            out.join("\n")
        }
        "read_file" => {
            let rel = safe_rel(args.get("path").and_then(Value::as_str).ok_or("Give a path.")?)?;
            let path = ws.root().join(rel);
            let meta = fs::metadata(&path).map_err(|_| "That file is not there.".to_string())?;
            if meta.len() > MAX_FILE {
                return Err("That file is too large to share (over 200 KB).".into());
            }
            fs::read_to_string(&path).map_err(|_| "That file is not text.".to_string())?
        }
        "add_draft" => {
            let get = |k: &str| args.get(k).and_then(Value::as_str).map(str::trim).unwrap_or("").to_string();
            let (floor, title, content) = (get("floor"), get("title"), get("content"));
            if title.is_empty() || content.is_empty() {
                return Err("A draft needs a title and content.".into());
            }
            let reason = get("reason");
            ws.add_draft(crate::workspace::NewApproval {
                department_id: floor,
                title: clip(&title, 140),
                reason: if reason.is_empty() { "Prepared by an outside AI app over MCP".into() } else { clip(&format!("From an outside AI app: {reason}"), 400) },
                affects: "Only you, until you approve it and use it.".into(),
                content: clip(&content, 40_000),
                can_undo: true,
                source: None,
                action: None,
                kind: Some("mcp-draft".into()),
            })?;
            "The draft is on the owner's Approvals desk. It is not used until they approve it.".into()
        }
        _ => return Err(format!("Unknown tool {name}")),
    };
    Ok(text)
}

/// Answers one JSON-RPC message. None for notifications.
pub fn handle(dir: &Path, msg: &Value) -> Option<Value> {
    let id = msg.get("id").cloned()?;
    let method = msg.get("method").and_then(Value::as_str).unwrap_or("");
    let ok = |result: Value| Some(json!({ "jsonrpc": "2.0", "id": id, "result": result }));
    match method {
        "initialize" => {
            let asked = msg.pointer("/params/protocolVersion").and_then(Value::as_str).unwrap_or(PROTOCOL);
            if let (Ok(ws), Some(client)) = (open_company(dir), msg.pointer("/params/clientInfo/name").and_then(Value::as_str)) {
                let _ = ws.append_event("mcp_session", None, &format!("An outside app connected over MCP: {}", clip(client, 60)));
            }
            ok(json!({
                "protocolVersion": asked,
                "capabilities": { "tools": {} },
                "serverInfo": { "name": "nexart-hq", "version": env!("CARGO_PKG_VERSION") },
                "instructions": "Nexart HQ is the owner's company on their computer. Read the brief and files to help. You can only add drafts; the owner approves everything."
            }))
        }
        "ping" => ok(json!({})),
        "tools/list" => ok(json!({ "tools": server_tools() })),
        "tools/call" => {
            let name = msg.pointer("/params/name").and_then(Value::as_str).unwrap_or("");
            let args = msg.pointer("/params/arguments").cloned().unwrap_or(json!({}));
            let res = if server_on(dir) { run_server_tool(dir, name, &args) } else { Err("The owner has not turned on the MCP connection in Nexart HQ (Settings → Connections).".into()) };
            match res {
                Ok(text) => ok(json!({ "content": [{ "type": "text", "text": text }] })),
                Err(e) => ok(json!({ "content": [{ "type": "text", "text": e }], "isError": true })),
            }
        }
        _ => Some(json!({ "jsonrpc": "2.0", "id": id, "error": { "code": -32601, "message": format!("Method not found: {method}") } })),
    }
}

/// `nexart-hq --mcp`: JSON-RPC over stdin/stdout, one message per line.
pub fn serve() {
    let Some(dir) = app_config_dir() else { return };
    let stdin = std::io::stdin();
    let mut stdout = std::io::stdout();
    for line in stdin.lock().lines() {
        let Ok(line) = line else { break };
        if line.trim().is_empty() {
            continue;
        }
        let reply = match serde_json::from_str::<Value>(&line) {
            Ok(msg) => handle(&dir, &msg),
            Err(_) => Some(json!({ "jsonrpc": "2.0", "id": null, "error": { "code": -32700, "message": "Parse error" } })),
        };
        if let Some(r) = reply {
            let _ = writeln!(stdout, "{r}");
            let _ = stdout.flush();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_tool_lists_and_results() {
        let tools = parse_tools(&json!({ "tools": [
            { "name": "fetch", "description": "Fetch a page", "inputSchema": { "type": "object" }, "annotations": { "readOnlyHint": true } },
            { "name": "write_file", "inputSchema": {} }
        ]}));
        assert_eq!(tools.len(), 2);
        assert!(tools[0].read_only && !tools[1].read_only);
        let text = result_text(&json!({ "content": [{ "type": "text", "text": "a" }, { "type": "image", "data": "x" }] }));
        assert_eq!(text, "a\n[image]");
    }

    #[test]
    fn writes_wait_for_the_owner_by_default() {
        let cfg = ServerConfig {
            id: "files".into(),
            name: "Files".into(),
            command: "npx".into(),
            args: vec![],
            env_keys: vec![],
            enabled: true,
            tool_modes: HashMap::from([("delete".to_string(), Mode::Off)]),
            tools: parse_tools(&json!({ "tools": [{ "name": "read", "annotations": { "readOnlyHint": true } }, { "name": "write" }, { "name": "delete" }] })),
        };
        assert_eq!(cfg.mode("read"), Mode::Auto);
        assert_eq!(cfg.mode("write"), Mode::Ask);
        assert_eq!(cfg.mode("delete"), Mode::Off);
        assert_eq!(cfg.mode("unknown"), Mode::Off);
    }

    #[test]
    fn keeps_files_inside_the_folder() {
        assert!(safe_rel("departments/marketing/work/a.md").is_ok());
        assert!(safe_rel("../secret").is_err());
        assert!(safe_rel("C:/Windows").is_err());
        assert!(safe_rel(".nexart/state.json").is_err());
    }

    #[test]
    fn the_server_is_off_until_turned_on() {
        let dir = std::env::temp_dir().join(format!("nexart-mcp-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        let list = handle(&dir, &json!({ "jsonrpc": "2.0", "id": 1, "method": "tools/list" })).unwrap();
        assert!(list.pointer("/result/tools/7/name").is_some());
        let call = handle(&dir, &json!({ "jsonrpc": "2.0", "id": 2, "method": "tools/call", "params": { "name": "company_brief" } })).unwrap();
        assert_eq!(call.pointer("/result/isError"), Some(&json!(true)));
        assert!(handle(&dir, &json!({ "jsonrpc": "2.0", "method": "notifications/initialized" })).is_none());
    }

    #[test]
    fn adds_itself_to_claude_desktop_without_losing_other_servers() {
        let dir = std::env::temp_dir().join(format!("nexart-claude-{}", std::process::id()));
        let path = dir.join("claude_desktop_config.json");
        fs::create_dir_all(&dir).unwrap();
        fs::write(&path, r#"{"mcpServers":{"other":{"command":"x"}},"theme":"dark"}"#).unwrap();
        add_to_claude(&path, Path::new("/apps/nexart-hq")).unwrap();
        let doc: Value = serde_json::from_str(&fs::read_to_string(&path).unwrap()).unwrap();
        assert_eq!(doc.pointer("/mcpServers/other/command"), Some(&json!("x")));
        assert_eq!(doc.pointer("/mcpServers/nexart-hq/args/0"), Some(&json!("--mcp")));
        assert_eq!(doc["theme"], "dark");
        assert!(claude_has_it(&path));
        let _ = fs::remove_dir_all(&dir);
    }

    /// Our client against our own server: `cargo build` first, then
    /// `cargo test -- --ignored round_trip`.
    #[test]
    #[ignore]
    fn round_trip_with_our_own_server() {
        let exe = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("target").join("debug").join(if cfg!(windows) { "nexart-hq.exe" } else { "nexart-hq" });
        let cfg = ServerConfig { id: "self".into(), name: "Self".into(), command: exe.to_string_lossy().into(), args: vec!["--mcp".into()], env_keys: vec![], enabled: true, tool_modes: HashMap::new(), tools: vec![] };
        let st = McpState::default();
        let tools = st.list_tools(&cfg).unwrap();
        assert_eq!(tools.len(), 8);
        assert!(tools.iter().find(|t| t.name == "add_draft").is_some_and(|t| !t.read_only));
        // Off until the owner turns it on, so the call reports a problem.
        assert!(st.call(&cfg, "company_brief", json!({})).is_err());
        st.close_all();
    }
}
