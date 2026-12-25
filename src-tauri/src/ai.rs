//! AI providers. Nexart HQ installs no AI engine: it sends a task to the
//! provider the user connected, with the user's own key.
//!
//! - Keys live in the system vault (Windows Credential Manager, macOS
//!   Keychain, Secret Service), never in files or logs (PRD A3).
//! - "Free only" is on by default and enforced here, in code, not in the
//!   interface (PRD A4, 16.2: a rule in code cannot be talked out of it).
//! - Claude goes through Anthropic's official Rust SDK; every other provider
//!   speaks the OpenAI chat format.

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::{BTreeMap, HashSet};
use std::fs;
use std::path::Path;
use std::sync::Mutex;
use std::time::Duration;

const VAULT_SERVICE: &str = "Nexart HQ";
const SETTINGS_FILE: &str = "ai-settings.json";
const TIMEOUT: Duration = Duration::from_secs(180);

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Kind {
    Anthropic,
    OpenAiCompatible,
}

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Cost {
    /// Some models are $0; the provider's live prices say which.
    FreeModels,
    /// A free tier whose limits the provider sets.
    FreeTier,
    /// A router the user runs; it reaches whatever they connect to it.
    SelfHosted,
    Paid,
}

pub struct Provider {
    pub id: &'static str,
    pub name: &'static str,
    pub kind: Kind,
    pub cost: Cost,
    pub default_url: &'static str,
    pub editable_url: bool,
}

// Keep in sync with src/domain/providers.ts.
pub const PROVIDERS: &[Provider] = &[
    Provider { id: "openrouter", name: "OpenRouter", kind: Kind::OpenAiCompatible, cost: Cost::FreeModels, default_url: "https://openrouter.ai/api/v1", editable_url: false },
    Provider { id: "gemini", name: "Google Gemini", kind: Kind::OpenAiCompatible, cost: Cost::FreeTier, default_url: "https://generativelanguage.googleapis.com/v1beta/openai", editable_url: false },
    Provider { id: "groq", name: "Groq", kind: Kind::OpenAiCompatible, cost: Cost::FreeTier, default_url: "https://api.groq.com/openai/v1", editable_url: false },
    Provider { id: "omniroute", name: "OmniRoute", kind: Kind::OpenAiCompatible, cost: Cost::SelfHosted, default_url: "http://localhost:20128/v1", editable_url: true },
    Provider { id: "anthropic", name: "Anthropic", kind: Kind::Anthropic, cost: Cost::Paid, default_url: "https://api.anthropic.com", editable_url: false },
    Provider { id: "openai", name: "OpenAI", kind: Kind::OpenAiCompatible, cost: Cost::Paid, default_url: "https://api.openai.com/v1", editable_url: false },
    Provider { id: "deepseek", name: "DeepSeek", kind: Kind::OpenAiCompatible, cost: Cost::Paid, default_url: "https://api.deepseek.com/v1", editable_url: false },
    Provider { id: "mistral", name: "Mistral", kind: Kind::OpenAiCompatible, cost: Cost::Paid, default_url: "https://api.mistral.ai/v1", editable_url: false },
    Provider { id: "custom", name: "Custom", kind: Kind::OpenAiCompatible, cost: Cost::Paid, default_url: "", editable_url: true },
];

pub fn provider(id: &str) -> Result<&'static Provider, String> {
    PROVIDERS.iter().find(|p| p.id == id).ok_or_else(|| format!("Unknown AI provider: {id}"))
}

/// Settings without secrets, saved as plain JSON in the app's config folder.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    #[serde(default = "yes")]
    pub free_only: bool,
    #[serde(default)]
    pub provider: Option<String>,
    #[serde(default)]
    pub model: Option<String>,
    /// Addresses for providers whose address the user chooses.
    #[serde(default)]
    pub urls: BTreeMap<String, String>,
    /// Token Saver level (PRD 13.4).
    #[serde(default)]
    pub saver: crate::saver::Level,
    /// Most tokens allowed in any 30 days; none means no limit (PRD K2).
    #[serde(default)]
    pub budget: Option<i64>,
    /// An extra Skill Store address the user added (https only).
    #[serde(default)]
    pub store_url: Option<String>,
}

fn yes() -> bool {
    true
}

impl Default for Settings {
    fn default() -> Self {
        Self { free_only: true, provider: None, model: None, urls: BTreeMap::new(), saver: Default::default(), budget: None, store_url: None }
    }
}

/// What the interface sees: settings plus which providers have a key.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    #[serde(flatten)]
    pub settings: Settings,
    pub keys: BTreeMap<String, bool>,
    /// True after the emergency stop, until the user resumes.
    pub stopped: bool,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ModelInfo {
    pub id: String,
    pub name: String,
    /// True only when the provider's own price data says $0.
    pub free: bool,
    pub context_length: Option<i64>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct ChatMessage {
    pub role: String,
    pub content: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatRequest {
    pub provider: String,
    pub model: String,
    pub system: String,
    pub messages: Vec<ChatMessage>,
    /// Set by the core from the saver level, never by the interface.
    #[serde(skip)]
    pub max_tokens: u32,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ChatReply {
    pub text: String,
    pub provider: String,
    /// The model that actually answered (a router may pick another one).
    pub model: String,
    pub input_tokens: Option<i64>,
    pub output_tokens: Option<i64>,
    /// True when the answer came from the company's response cache (no tokens spent).
    #[serde(default)]
    pub cached: bool,
}

/// Remembers which OpenRouter models were listed as $0, so "Free only" can
/// accept them without trusting the interface.
pub struct AiState {
    pub free_models: Mutex<HashSet<String>>,
    pub http: reqwest::Client,
    /// Requests in flight, so the emergency stop can cancel them (PRD X4).
    pub running: Mutex<Vec<tokio::task::AbortHandle>>,
    pub stopped: std::sync::atomic::AtomicBool,
}

impl AiState {
    pub fn new() -> Self {
        let http = reqwest::Client::builder()
            .timeout(TIMEOUT)
            .user_agent("NexartHQ/0.1")
            .build()
            .expect("HTTP client");
        Self { free_models: Mutex::new(HashSet::new()), http, running: Mutex::new(Vec::new()), stopped: Default::default() }
    }
}

// ---------- settings and keys ----------

pub fn load_settings(dir: &Path) -> Settings {
    fs::read_to_string(dir.join(SETTINGS_FILE))
        .ok()
        .and_then(|t| serde_json::from_str(&t).ok())
        .unwrap_or_default()
}

pub fn save_settings(dir: &Path, s: &Settings) -> Result<(), String> {
    for (id, url) in &s.urls {
        if !url.is_empty() {
            check_url(id, url)?;
        }
    }
    if let Some(u) = s.store_url.as_deref().filter(|u| !u.trim().is_empty())
        && !u.trim().starts_with("https://")
    {
        return Err("The store address must start with https://".into());
    }
    fs::create_dir_all(dir).map_err(err)?;
    fs::write(dir.join(SETTINGS_FILE), serde_json::to_string_pretty(s).map_err(err)?).map_err(err)
}

fn vault(provider_id: &str) -> Result<keyring::Entry, String> {
    keyring::Entry::new(VAULT_SERVICE, provider_id).map_err(err)
}

pub fn set_key(provider_id: &str, key: &str) -> Result<(), String> {
    provider(provider_id)?;
    let key = key.trim();
    if key.is_empty() {
        return Err("The key is empty.".into());
    }
    vault(provider_id)?.set_password(key).map_err(err)
}

pub fn forget_key(provider_id: &str) -> Result<(), String> {
    match vault(provider_id)?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(err(e)),
    }
}

fn get_key(provider_id: &str) -> Result<Option<String>, String> {
    match vault(provider_id)?.get_password() {
        Ok(k) => Ok(Some(k)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(err(e)),
    }
}

pub fn status(dir: &Path) -> Status {
    let keys = PROVIDERS
        .iter()
        .map(|p| (p.id.to_string(), matches!(get_key(p.id), Ok(Some(_)))))
        .collect();
    Status { settings: load_settings(dir), keys, stopped: false }
}

/// Plain HTTP would send the key unencrypted, so it is allowed only to this computer.
fn check_url(provider_id: &str, url: &str) -> Result<(), String> {
    let lower = url.to_ascii_lowercase();
    let local = ["http://localhost", "http://127.0.0.1", "http://[::1]"].iter().any(|p| lower.starts_with(p));
    if lower.starts_with("https://") || local {
        Ok(())
    } else {
        Err(format!("The address for {provider_id} must start with https:// (http:// is allowed only for localhost)."))
    }
}

fn base_url(p: &Provider, settings: &Settings) -> Result<String, String> {
    let url = settings
        .urls
        .get(p.id)
        .filter(|u| p.editable_url && !u.trim().is_empty())
        .map(|u| u.trim().to_string())
        .unwrap_or_else(|| p.default_url.to_string());
    if url.is_empty() {
        return Err(format!("Set the address for {} in Settings first.", p.name));
    }
    check_url(p.id, &url)?;
    Ok(url.trim_end_matches('/').to_string())
}

fn require_key(p: &Provider) -> Result<String, String> {
    get_key(p.id)?.ok_or_else(|| format!("Add your {} key in Settings → AI first.", p.name))
}

// ---------- the Free only rule ----------

/// PRD A4: with "Free only" on, a call may go only to a model whose
/// provider is a free tier or self-hosted, or that the provider lists at $0.
pub fn free_only_allows(p: &Provider, model: &str, known_free: &HashSet<String>) -> bool {
    match p.cost {
        Cost::FreeTier | Cost::SelfHosted => true,
        Cost::FreeModels => model == "openrouter/free" || model.ends_with(":free") || known_free.contains(model),
        Cost::Paid => false,
    }
}

// ---------- model lists ----------

pub async fn list_models(state: &AiState, dir: &Path, provider_id: &str) -> Result<Vec<ModelInfo>, String> {
    let p = provider(provider_id)?;
    let settings = load_settings(dir);
    let key = require_key(p)?;
    let models = match p.kind {
        Kind::Anthropic => anthropic_models(&key).await?,
        Kind::OpenAiCompatible => compat_models(state, p, &base_url(p, &settings)?, &key).await?,
    };
    if p.id == "openrouter" {
        let mut free = state.free_models.lock().map_err(err)?;
        free.clear();
        free.extend(models.iter().filter(|m| m.free).map(|m| m.id.clone()));
    }
    Ok(models)
}

async fn anthropic_models(key: &str) -> Result<Vec<ModelInfo>, String> {
    use anthropic::types::models::ModelListParams;
    let client = anthropic::Client::new(key).map_err(err)?;
    let page = client.models().list(ModelListParams::new()).await.map_err(plain_anthropic_error)?;
    Ok(page
        .iter()
        .map(|m| ModelInfo { id: m.id.clone(), name: m.display_name.clone(), free: false, context_length: m.max_input_tokens })
        .collect())
}

/// Models that cannot chat (embeddings, speech, images) are left out.
fn is_chat_model(id: &str) -> bool {
    let id = id.to_ascii_lowercase();
    !["embed", "tts", "whisper", "dall-e", "imagen", "moderation", "transcribe", "realtime", "audio", "veo", "aqa"]
        .iter()
        .any(|w| id.contains(w))
}

/// Prices arrive as strings ("0", "0.000002") or numbers.
fn price_is_zero(v: Option<&Value>) -> bool {
    match v {
        Some(Value::String(s)) => s.trim().parse::<f64>().map(|x| x == 0.0).unwrap_or(false),
        Some(Value::Number(n)) => n.as_f64() == Some(0.0),
        _ => false,
    }
}

pub fn parse_compat_models(provider_id: &str, body: &Value) -> Vec<ModelInfo> {
    let list = body.get("data").and_then(Value::as_array).cloned().unwrap_or_default();
    list.iter()
        .filter_map(|m| {
            // Gemini lists "models/gemini-..."; its chat endpoint wants the bare id.
            let id = m.get("id")?.as_str()?.trim_start_matches("models/").to_string();
            if !is_chat_model(&id) {
                return None;
            }
            // OpenRouter says what each model outputs; skip ones that cannot write text.
            if let Some(out) = m.pointer("/architecture/output_modalities").and_then(Value::as_array)
                && !out.iter().any(|v| v.as_str() == Some("text"))
            {
                return None;
            }
            let pricing = m.get("pricing");
            // Only OpenRouter publishes per-model prices we can trust for the badge.
            let free = provider_id == "openrouter"
                && price_is_zero(pricing.and_then(|p| p.get("prompt")))
                && price_is_zero(pricing.and_then(|p| p.get("completion")));
            let name = m
                .get("name")
                .or_else(|| m.get("display_name"))
                .and_then(Value::as_str)
                .unwrap_or(&id)
                .to_string();
            let context_length = m.get("context_length").and_then(Value::as_i64);
            Some(ModelInfo { id, name, free, context_length })
        })
        .collect()
}

async fn compat_models(state: &AiState, p: &Provider, base: &str, key: &str) -> Result<Vec<ModelInfo>, String> {
    let res = state
        .http
        .get(format!("{base}/models"))
        .bearer_auth(key)
        .send()
        .await
        .map_err(|e| connection_error(p, base, e))?;
    let status = res.status();
    let body: Value = res.json().await.unwrap_or(Value::Null);
    if !status.is_success() {
        return Err(http_error(p, status.as_u16(), &body));
    }
    let mut models = parse_compat_models(p.id, &body);
    if p.id == "openrouter" && !models.iter().any(|m| m.id == "openrouter/free") {
        models.push(ModelInfo { id: "openrouter/free".into(), name: "Free models router (picks a free model)".into(), free: true, context_length: None });
    }
    Ok(models)
}

// ---------- chat ----------

pub async fn chat(state: &AiState, dir: &Path, req: ChatRequest) -> Result<ChatReply, String> {
    let p = provider(&req.provider)?;
    let settings = load_settings(dir);
    if settings.free_only {
        let known = state.free_models.lock().map_err(err)?.clone();
        if !free_only_allows(p, &req.model, &known) {
            return Err(format!(
                "\"Free only\" is on, and {} with {} is not free. Choose a model with the Free badge, or turn off \"Free only\" in Settings → AI.",
                p.name, req.model
            ));
        }
    }
    if req.messages.is_empty() || req.model.trim().is_empty() {
        return Err("Nothing to send: choose a model and write a request.".into());
    }
    let key = require_key(p)?;
    match p.kind {
        Kind::Anthropic => anthropic_chat(&key, req).await,
        Kind::OpenAiCompatible => compat_chat(state, p, &base_url(p, &settings)?, &key, req).await,
    }
}

async fn anthropic_chat(key: &str, req: ChatRequest) -> Result<ChatReply, String> {
    use anthropic::types::beta::messages::{BetaFallbacksParam, BetaMessageParam, MessageCreateParams};

    let client = anthropic::Client::new(key).map_err(err)?;
    let messages: Vec<BetaMessageParam> = req
        .messages
        .iter()
        .map(|m| if m.role == "assistant" { BetaMessageParam::assistant(m.content.as_str()) } else { BetaMessageParam::user(m.content.as_str()) })
        .collect();
    // Server-side fallback: if the model declines, the API retries on a
    // fallback model inside the same call.
    let params = MessageCreateParams::new(req.model.as_str(), messages, req.max_tokens.max(1024) as i64)
        .system(req.system.as_str())
        .add_beta("server-side-fallback-2026-07-01")
        .fallbacks(BetaFallbacksParam::Default);
    let message = client.beta().messages().create(params).await.map_err(plain_anthropic_error)?;
    let text = message.text();
    if text.trim().is_empty() {
        return Err("Claude declined this request or returned nothing. Rephrase it, or try another model.".into());
    }
    Ok(ChatReply {
        text,
        provider: "anthropic".into(),
        model: message.model.to_string(),
        input_tokens: Some(message.usage.input_tokens),
        output_tokens: Some(message.usage.output_tokens),
        cached: false,
    })
}

async fn compat_chat(state: &AiState, p: &Provider, base: &str, key: &str, req: ChatRequest) -> Result<ChatReply, String> {
    let mut messages = vec![json!({ "role": "system", "content": req.system })];
    messages.extend(req.messages.iter().map(|m| {
        let role = if m.role == "assistant" { "assistant" } else { "user" };
        json!({ "role": role, "content": m.content })
    }));
    let mut request = state
        .http
        .post(format!("{base}/chat/completions"))
        .bearer_auth(key)
        .json(&json!({ "model": req.model, "messages": messages, "max_tokens": req.max_tokens.max(1024) }));
    if p.id == "openrouter" {
        request = request.header("X-Title", "Nexart HQ");
    }
    let res = request.send().await.map_err(|e| connection_error(p, base, e))?;
    let status = res.status();
    let body: Value = res.json().await.unwrap_or(Value::Null);
    if !status.is_success() {
        return Err(http_error(p, status.as_u16(), &body));
    }
    let text = body
        .pointer("/choices/0/message/content")
        .and_then(Value::as_str)
        .unwrap_or_default()
        .to_string();
    if text.trim().is_empty() {
        return Err(format!("{} returned an empty answer. Try again, or choose another model.", p.name));
    }
    Ok(ChatReply {
        text,
        provider: p.id.into(),
        model: body.get("model").and_then(Value::as_str).unwrap_or(&req.model).to_string(),
        input_tokens: body.pointer("/usage/prompt_tokens").and_then(Value::as_i64),
        output_tokens: body.pointer("/usage/completion_tokens").and_then(Value::as_i64),
        cached: false,
    })
}

// ---------- speech to text ("Talk to your company") ----------

/// Providers that turn speech into text, in the order they are tried.
/// Groq has a free tier; OpenAI is paid.
pub const TRANSCRIBERS: [(&str, &str); 2] = [("groq", "whisper-large-v3-turbo"), ("openai", "gpt-4o-mini-transcribe")];
/// Both providers refuse files above 25 MB; a few minutes of speech is far less.
pub const MAX_AUDIO: usize = 20 * 1024 * 1024;

/// The first provider with a key; with "Free only" on, only the free one.
pub fn pick_transcriber(has_key: impl Fn(&str) -> bool, free_only: bool) -> Result<(&'static str, &'static str), String> {
    TRANSCRIBERS
        .iter()
        .copied()
        .filter(|(id, _)| !free_only || provider(id).map(|p| p.cost == Cost::FreeTier).unwrap_or(false))
        .find(|(id, _)| has_key(id))
        .ok_or_else(|| {
            if free_only {
                "Voice needs a Groq key (free) while \"Free only\" is on. Add one in Settings → AI.".into()
            } else {
                "Voice needs a Groq key (free) or an OpenAI key. Add one in Settings → AI.".into()
            }
        })
}

/// Sends the recording to the provider and returns the words. The audio is
/// not saved anywhere on this computer.
pub async fn transcribe(state: &AiState, dir: &Path, audio: Vec<u8>, mime: &str, language: Option<&str>) -> Result<String, String> {
    if audio.is_empty() {
        return Err("Nothing was recorded. Check the microphone and try again.".into());
    }
    if audio.len() > MAX_AUDIO {
        return Err("The recording is too long. Keep it under a few minutes.".into());
    }
    let settings = load_settings(dir);
    let (id, model) = pick_transcriber(|id| matches!(get_key(id), Ok(Some(_))), settings.free_only)?;
    let p = provider(id)?;
    let key = require_key(p)?;
    let base = base_url(p, &settings)?;
    let ext = if mime.contains("ogg") { "ogg" } else if mime.contains("mp4") || mime.contains("m4a") { "m4a" } else if mime.contains("wav") { "wav" } else { "webm" };
    let part = reqwest::multipart::Part::bytes(audio).file_name(format!("speech.{ext}")).mime_str(mime.split(';').next().unwrap_or("audio/webm")).map_err(err)?;
    let mut form = reqwest::multipart::Form::new().text("model", model).text("response_format", "json").part("file", part);
    if let Some(lang) = language.filter(|l| l.len() == 2) {
        form = form.text("language", lang.to_string());
    }
    let res = state
        .http
        .post(format!("{base}/audio/transcriptions"))
        .bearer_auth(key)
        .multipart(form)
        .send()
        .await
        .map_err(|e| connection_error(p, &base, e))?;
    let status = res.status();
    let body: Value = res.json().await.unwrap_or(Value::Null);
    if !status.is_success() {
        return Err(http_error(p, status.as_u16(), &body));
    }
    let text = body.get("text").and_then(Value::as_str).unwrap_or_default().trim().to_string();
    if text.is_empty() {
        return Err("No words were heard. Speak a little closer to the microphone.".into());
    }
    Ok(text)
}

// ---------- plain error messages (PRD 9.3: what happened, what is safe, what to do) ----------

fn provider_message(body: &Value) -> String {
    body.pointer("/error/message")
        .or_else(|| body.pointer("/0/error/message"))
        .or_else(|| body.get("message"))
        .and_then(Value::as_str)
        .map(|m| format!(" ({})", m.chars().take(200).collect::<String>()))
        .unwrap_or_default()
}

pub fn http_error(p: &Provider, status: u16, body: &Value) -> String {
    let detail = provider_message(body);
    match status {
        401 | 403 => format!("{} refused the key. Check it in Settings → AI.{detail}", p.name),
        402 => format!("{} says the account needs credits for this model. Choose a model with the Free badge, or add credits with {}.{detail}", p.name, p.name),
        404 => format!("{} does not know this model. Choose another one from the list.{detail}", p.name),
        429 => format!("{} limit reached. Free models have per-minute and daily limits. Try again later or choose another model.{detail}", p.name),
        500..=599 => format!("{} had a problem on its side. Nothing was lost; try again in a moment.{detail}", p.name),
        _ => format!("{} answered with error {status}.{detail}", p.name),
    }
}

fn connection_error(p: &Provider, base: &str, e: reqwest::Error) -> String {
    if p.id == "omniroute" {
        format!("Could not reach OmniRoute at {base}. Is it running? Start it, then try again.")
    } else if e.is_timeout() {
        format!("{} took too long to answer. Try again, or choose a faster model.", p.name)
    } else {
        format!("Could not reach {}. Check the internet connection.", p.name)
    }
}

fn plain_anthropic_error(e: impl std::fmt::Display) -> String {
    let text = e.to_string();
    let lower = text.to_ascii_lowercase();
    if lower.contains("401") || lower.contains("authentication") {
        "Anthropic refused the key. Check it in Settings → AI.".into()
    } else if lower.contains("429") || lower.contains("rate") {
        "Anthropic rate limit reached. Try again in a moment.".into()
    } else {
        format!("Anthropic: {text}")
    }
}

fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn free_badge_comes_only_from_openrouter_prices() {
        let body = json!({ "data": [
            { "id": "a/b:free", "name": "B free", "pricing": { "prompt": "0", "completion": "0" }, "context_length": 128000 },
            { "id": "a/c", "name": "C", "pricing": { "prompt": "0.000002", "completion": "0.000004" } },
            { "id": "text-embedding-3", "pricing": { "prompt": "0", "completion": "0" } },
            { "id": "g/music", "pricing": { "prompt": "0", "completion": "0" }, "architecture": { "output_modalities": ["audio"] } }
        ]});
        let models = parse_compat_models("openrouter", &body);
        assert_eq!(models.len(), 2, "embedding and music models are left out");
        assert!(models[0].free && !models[1].free);
        assert_eq!(models[0].context_length, Some(128000));

        // Another provider with the same data never gets a Free badge.
        assert!(parse_compat_models("openai", &body).iter().all(|m| !m.free));
    }

    #[test]
    fn gemini_ids_lose_their_prefix() {
        let body = json!({ "data": [{ "id": "models/gemini-x-flash" }] });
        assert_eq!(parse_compat_models("gemini", &body)[0].id, "gemini-x-flash");
    }

    #[test]
    fn free_only_rule() {
        let known: HashSet<String> = ["vendor/listed-free".to_string()].into();
        let or = provider("openrouter").unwrap();
        assert!(free_only_allows(or, "openrouter/free", &known));
        assert!(free_only_allows(or, "x/y:free", &known));
        assert!(free_only_allows(or, "vendor/listed-free", &known));
        assert!(!free_only_allows(or, "vendor/paid", &known));
        assert!(free_only_allows(provider("gemini").unwrap(), "any", &known));
        assert!(free_only_allows(provider("omniroute").unwrap(), "any", &known));
        assert!(!free_only_allows(provider("anthropic").unwrap(), "claude-opus-5-6", &known));
        assert!(!free_only_allows(provider("openai").unwrap(), "any", &known));
    }

    #[test]
    fn plain_http_only_to_this_computer() {
        assert!(check_url("omniroute", "http://localhost:20128/v1").is_ok());
        assert!(check_url("custom", "https://example.com/v1").is_ok());
        assert!(check_url("custom", "http://example.com/v1").is_err());
    }

    #[test]
    fn errors_say_what_to_do() {
        let p = provider("openrouter").unwrap();
        assert!(http_error(p, 429, &Value::Null).contains("Try again later"));
        assert!(http_error(p, 401, &json!({"error": {"message": "bad key"}})).contains("bad key"));
    }

    #[test]
    fn transcriber_prefers_free_and_respects_free_only() {
        assert_eq!(pick_transcriber(|_| true, false).unwrap().0, "groq");
        assert_eq!(pick_transcriber(|id| id == "openai", false).unwrap().0, "openai");
        assert!(pick_transcriber(|id| id == "openai", true).is_err());
        assert!(pick_transcriber(|_| false, false).unwrap_err().contains("Groq"));
    }
}
