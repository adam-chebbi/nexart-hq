//! The Skill Store (PRD 12, S1, S3, S6, S9).
//!
//! The catalog is a list of static files in a public Git repository:
//! `catalog.json`, its Ed25519 signature `catalog.json.sig`, and one
//! `SKILL.md` per skill. The app keeps a local copy of the last good catalog,
//! so the store keeps working when the host is down, and tries a mirror.
//!
//! - The signature is checked with the public key built into the app
//!   (`store-public-key.txt`). A catalog that fails is not used.
//! - Each skill is pinned to a version and a SHA-256 in the signed catalog;
//!   the downloaded text must match before it is installed.
//! - A skill from any other link is shown in full with its checksum and
//!   scan result, and installed only after the user confirms that exact text.

use crate::skills::{self, CatalogEntry};
use base64::{Engine as _, engine::general_purpose::STANDARD as B64};
use ed25519_dalek::{Signature, VerifyingKey};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::Path;

const PUBLIC_KEY: &str = include_str!("../store-public-key.txt");
const CACHE_DIR: &str = "store-cache";
const MAX_SKILL_BYTES: usize = 64 * 1024;
const MAX_CATALOG_BYTES: usize = 2 * 1024 * 1024;

/// Where the official catalog lives. Set at build time by the release
/// workflow (the repository's own address); the user can add another.
pub fn official_sources() -> Vec<String> {
    [option_env!("NEXART_STORE_URL"), option_env!("NEXART_STORE_MIRROR")]
        .into_iter()
        .flatten()
        .filter(|u| !u.trim().is_empty())
        .map(|u| u.trim().trim_end_matches('/').to_string())
        .collect()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StoreSkill {
    #[serde(flatten)]
    pub entry: CatalogEntry,
    /// Relative to the catalog address, e.g. "skills/review-reply/SKILL.md".
    pub path: String,
    #[serde(default)]
    pub license: String,
    #[serde(default)]
    pub category: String,
    /// What changed in this version, shown before an update (S6).
    #[serde(default)]
    pub changes: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CatalogFile {
    format: u32,
    #[serde(default)]
    name: String,
    #[serde(default)]
    updated: String,
    skills: Vec<StoreSkill>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StoreCatalog {
    pub name: String,
    pub updated: String,
    /// The address the catalog came from, or "saved copy".
    pub source: String,
    /// Signed with the key built into this app.
    pub verified: bool,
    /// Shown when the store could not be reached and the saved copy is used.
    pub note: Option<String>,
    pub skills: Vec<StoreSkill>,
}

pub fn verify_signature(body: &[u8], sig_b64: &str) -> Result<(), String> {
    let key_bytes: [u8; 32] = B64
        .decode(PUBLIC_KEY.trim())
        .ok()
        .and_then(|v| v.try_into().ok())
        .ok_or("The store key inside the app is damaged.")?;
    let key = VerifyingKey::from_bytes(&key_bytes).map_err(|_| "The store key inside the app is damaged.")?;
    let sig_bytes = B64.decode(sig_b64.trim()).map_err(|_| "The catalog signature is not readable.")?;
    let sig = Signature::from_slice(&sig_bytes).map_err(|_| "The catalog signature is not readable.")?;
    key.verify_strict(body, &sig).map_err(|_| "The catalog signature does not match. It was not used.".to_string())
}

fn parse(body: &[u8]) -> Result<CatalogFile, String> {
    let c: CatalogFile = serde_json::from_slice(body).map_err(|e| format!("The catalog is not readable: {e}"))?;
    if c.format != 1 {
        return Err("This catalog needs a newer version of Nexart HQ.".into());
    }
    for s in &c.skills {
        if !skills::valid_id(&s.entry.id) || s.path.contains("..") || s.path.starts_with('/') {
            return Err(format!("The catalog lists an unsafe skill path: {}", s.path));
        }
    }
    Ok(c)
}

async fn get(http: &reqwest::Client, url: &str, limit: usize) -> Result<Vec<u8>, String> {
    if !url.starts_with("https://") {
        return Err("Store addresses must start with https://".into());
    }
    let res = http.get(url).send().await.map_err(|_| format!("Could not reach {url}."))?;
    if !res.status().is_success() {
        return Err(format!("{url} answered with error {}.", res.status().as_u16()));
    }
    let bytes = res.bytes().await.map_err(|e| e.to_string())?;
    if bytes.len() > limit {
        return Err(format!("{url} is larger than expected and was not used."));
    }
    Ok(bytes.to_vec())
}

/// Loads the catalog from the official address, then the mirror, then the
/// saved copy. A user-added address is used too, marked unverified unless
/// its signature matches the built-in key.
pub async fn load(http: &reqwest::Client, config_dir: &Path, extra: Option<&str>) -> Result<StoreCatalog, String> {
    let cache = config_dir.join(CACHE_DIR);
    let mut sources = official_sources();
    if let Some(e) = extra.map(str::trim).filter(|e| !e.is_empty()) {
        sources.push(e.trim_end_matches('/').to_string());
    }
    let mut problems = Vec::new();
    for base in &sources {
        let body = match get(http, &format!("{base}/catalog.json"), MAX_CATALOG_BYTES).await {
            Ok(b) => b,
            Err(e) => {
                problems.push(e);
                continue;
            }
        };
        let sig = get(http, &format!("{base}/catalog.json.sig"), 1024).await.ok();
        let verified = sig.as_deref().map(|s| verify_signature(&body, &String::from_utf8_lossy(s)).is_ok()).unwrap_or(false);
        let official = official_sources().contains(base);
        if official && !verified {
            problems.push("The official catalog failed its signature check and was not used.".into());
            continue;
        }
        let c = parse(&body)?;
        if verified {
            fs::create_dir_all(&cache).map_err(|e| e.to_string())?;
            fs::write(cache.join("catalog.json"), &body).map_err(|e| e.to_string())?;
            fs::write(cache.join("catalog.json.sig"), sig.unwrap_or_default()).map_err(|e| e.to_string())?;
            fs::write(cache.join("source.txt"), base).map_err(|e| e.to_string())?;
        }
        return Ok(StoreCatalog { name: c.name, updated: c.updated, source: base.clone(), verified, note: None, skills: c.skills });
    }
    // Offline or unreachable: the last good copy, checked again.
    if let (Ok(body), Ok(sig)) = (fs::read(cache.join("catalog.json")), fs::read_to_string(cache.join("catalog.json.sig"))) {
        verify_signature(&body, &sig)?;
        let c = parse(&body)?;
        let src = fs::read_to_string(cache.join("source.txt")).unwrap_or_default();
        return Ok(StoreCatalog {
            name: c.name,
            updated: c.updated,
            source: src,
            verified: true,
            note: Some("The store could not be reached. This is the last saved copy; installing needs the connection.".into()),
            skills: c.skills,
        });
    }
    if sources.is_empty() {
        return Err("No store address is set in this build. Add one under Skills → Store address.".into());
    }
    Err(problems.join(" "))
}

/// Downloads one skill and checks it against the pinned checksum.
pub async fn download(http: &reqwest::Client, source: &str, skill: &StoreSkill) -> Result<String, String> {
    let bytes = get(http, &format!("{}/{}", source.trim_end_matches('/'), skill.path), MAX_SKILL_BYTES).await?;
    let text = String::from_utf8(bytes).map_err(|_| "The skill is not plain text.".to_string())?;
    if skills::checksum(&text) != skill.entry.sha256 {
        return Err(format!("\"{}\" does not match the checksum in the signed catalog. It was not installed.", skill.entry.title));
    }
    Ok(text)
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LinkPreview {
    pub url: String,
    pub id: String,
    pub title: String,
    pub description: String,
    pub sha256: String,
    pub risks: Vec<String>,
    pub text: String,
}

/// S9: fetch a SKILL.md from any https link for the user to read first.
pub async fn preview_link(http: &reqwest::Client, url: &str) -> Result<LinkPreview, String> {
    let bytes = get(http, url.trim(), MAX_SKILL_BYTES).await?;
    let text = String::from_utf8(bytes).map_err(|_| "That link is not a plain-text skill.".to_string())?;
    let (name, desc) = skills::frontmatter(&text);
    let name = name.ok_or("That file has no skill frontmatter (name and description).")?;
    let id: String = name.to_lowercase().chars().map(|c| if c.is_ascii_alphanumeric() { c } else { '-' }).collect();
    let id = id.trim_matches('-').to_string();
    if !skills::valid_id(&id) {
        return Err("The skill name cannot be used as a folder name.".into());
    }
    Ok(LinkPreview {
        url: url.trim().into(),
        title: name.replace('-', " "),
        id,
        description: desc.unwrap_or_default(),
        sha256: skills::checksum(&text),
        risks: skills::scan(&text).into_iter().map(String::from).collect(),
        text,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_shipped_store_catalog_is_signed_and_safe() {
        let dir = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("..").join("store");
        let body = fs::read(dir.join("catalog.json")).unwrap();
        let sig = fs::read_to_string(dir.join("catalog.json.sig")).unwrap();
        verify_signature(&body, &sig).unwrap();
        let c = parse(&body).unwrap();
        assert!(!c.skills.is_empty());
        for s in &c.skills {
            let text = fs::read_to_string(dir.join(&s.path)).unwrap();
            assert_eq!(skills::checksum(&text), s.entry.sha256, "{}", s.entry.id);
            assert!(skills::scan(&text).is_empty(), "{}", s.entry.id);
        }
        // One changed byte breaks the signature.
        let mut bad = body.clone();
        bad[10] ^= 1;
        assert!(verify_signature(&bad, &sig).is_err());
    }
}
