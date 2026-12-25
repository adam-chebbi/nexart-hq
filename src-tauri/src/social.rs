//! Social Desk (PRD 10.9, M1–M4, M6, M10).
//!
//! - Write once; one text per network, each checked against its length limit.
//! - Nothing is published without approval, and editing an approved post
//!   puts it back to draft, so the approval is always for the final text (M4).
//! - Assisted publishing for every network: the app opens the network's own
//!   page and the user presses Publish (M3). Direct publishing where the owner
//!   can give their own access for free (M6, M7): see `social_net`.
//! - Never fake clicks, shared passwords or hidden browsers.

use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

pub struct Network {
    pub id: &'static str,
    pub name: &'static str,
    pub limit: usize,
    pub direct: bool,
}

// Keep in sync with src/domain/social.ts.
pub const NETWORKS: &[Network] = &[
    Network { id: "instagram", name: "Instagram", limit: 2200, direct: false },
    Network { id: "facebook", name: "Facebook", limit: 63206, direct: true },
    Network { id: "linkedin", name: "LinkedIn", limit: 3000, direct: true },
    Network { id: "x", name: "X", limit: 280, direct: false },
    Network { id: "threads", name: "Threads", limit: 500, direct: true },
    Network { id: "tiktok", name: "TikTok", limit: 2200, direct: false },
    Network { id: "bluesky", name: "Bluesky", limit: 300, direct: true },
    Network { id: "mastodon", name: "Mastodon", limit: 500, direct: true },
    Network { id: "pinterest", name: "Pinterest", limit: 800, direct: true },
    Network { id: "telegram", name: "Telegram", limit: 4096, direct: true },
    Network { id: "discord", name: "Discord", limit: 2000, direct: true },
];

pub fn network(id: &str) -> Result<&'static Network, String> {
    NETWORKS.iter().find(|n| n.id == id).ok_or_else(|| format!("Unknown network: {id}"))
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum PostStatus {
    Draft,
    Approved,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Published {
    pub at: u64,
    /// "direct" or "assisted".
    pub how: String,
    pub url: Option<String>,
    /// The network's own id for the post, to read comments and results (M8, M9).
    #[serde(default)]
    pub remote: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Post {
    pub id: String,
    pub title: String,
    pub text: String,
    /// Text adapted for each network; a missing entry uses `text`.
    #[serde(default)]
    pub variants: BTreeMap<String, String>,
    pub networks: Vec<String>,
    /// Day in YYYY-MM-DD, in the user's own calendar.
    pub date: String,
    #[serde(default)]
    pub time: Option<String>,
    pub status: PostStatus,
    #[serde(default)]
    pub published: BTreeMap<String, Published>,
    pub created_at: u64,
    /// Files from the media library to attach, as media/<name> (PRD M5).
    #[serde(default)]
    pub media: Vec<String>,
}

impl Post {
    pub fn text_for(&self, network: &str) -> &str {
        self.variants.get(network).filter(|t| !t.trim().is_empty()).map(String::as_str).unwrap_or(&self.text)
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PostInput {
    pub id: Option<String>,
    pub title: String,
    pub text: String,
    #[serde(default)]
    pub variants: BTreeMap<String, String>,
    pub networks: Vec<String>,
    pub date: String,
    #[serde(default)]
    pub time: Option<String>,
    #[serde(default)]
    pub media: Vec<String>,
}

fn valid_date(d: &str) -> bool {
    let b = d.as_bytes();
    d.len() == 10 && b[4] == b'-' && b[7] == b'-' && d.chars().enumerate().all(|(i, c)| i == 4 || i == 7 || c.is_ascii_digit())
}

/// Checks a post before it is saved. Over-long texts may be saved as drafts,
/// but cannot be approved.
pub fn check(input: &PostInput) -> Result<(), String> {
    if input.text.trim().is_empty() {
        return Err("Write the post first.".into());
    }
    if !valid_date(&input.date) {
        return Err("Choose a day for the post.".into());
    }
    if input.networks.is_empty() {
        return Err("Choose at least one network.".into());
    }
    for n in &input.networks {
        network(n)?;
    }
    Ok(())
}

pub fn too_long(post: &Post) -> Vec<String> {
    post.networks
        .iter()
        .filter_map(|n| {
            let net = network(n).ok()?;
            let len = post.text_for(n).chars().count();
            (len > net.limit).then(|| format!("{} ({len} of {} characters)", net.name, net.limit))
        })
        .collect()
}

/// RFC 3339 time in UTC without a date library.
pub fn rfc3339(ms: u64) -> String {
    let secs = ms / 1000;
    let (days, rem) = ((secs / 86_400) as i64, secs % 86_400);
    // Civil date from days since 1970-01-01 (Howard Hinnant's algorithm).
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = yoe + era * 400 + i64::from(m <= 2);
    format!("{y:04}-{m:02}-{d:02}T{:02}:{:02}:{:02}.{:03}Z", rem / 3600, rem % 3600 / 60, rem % 60, ms % 1000)
}

// ---------- accounts (secrets stay in the system vault) ----------

const VAULT_SERVICE: &str = "Nexart HQ";

#[derive(Serialize, Deserialize)]
pub struct Account {
    /// Who or where: a handle, a server, a Page, board or chat id, an author URN.
    pub who: String,
    /// An app password, an access token, a bot token or a webhook address.
    pub secret: String,
}

fn entry(network: &str) -> Result<keyring::Entry, String> {
    keyring::Entry::new(VAULT_SERVICE, &format!("social-{network}")).map_err(|e| e.to_string())
}

pub fn connect(network_id: &str, who: &str, secret: &str) -> Result<(), String> {
    let net = network(network_id)?;
    if !net.direct {
        return Err(format!("{} is published with assistance; no account is needed.", net.name));
    }
    let who = who.trim().trim_end_matches('/').to_string();
    let secret = secret.trim();
    if who.is_empty() || secret.is_empty() {
        return Err("Fill in both fields.".into());
    }
    check_account(network_id, &who, secret)?;
    let text = serde_json::to_string(&Account { who, secret: secret.into() }).map_err(|e| e.to_string())?;
    entry(network_id)?.set_password(&text).map_err(|e| e.to_string())
}

/// Each field is checked so nothing typed can change where a request goes.
pub fn check_account(network_id: &str, who: &str, secret: &str) -> Result<(), String> {
    let digits = |s: &str| !s.is_empty() && s.chars().all(|c| c.is_ascii_digit());
    let token = |s: &str| s.chars().all(|c| c.is_ascii_alphanumeric() || "-_.~+/=:".contains(c));
    match network_id {
        "mastodon" if !who.starts_with("https://") || who.contains(['?', '#', ' ']) => Err("Write the Mastodon server address, starting with https://".into()),
        "facebook" if !digits(who) => Err("Write the Page ID: a number, found in the Page's About section.".into()),
        "threads" if who != "me" && !digits(who) => Err("Write me, or your Threads user ID.".into()),
        "linkedin" if !(who.starts_with("urn:li:person:") || who.starts_with("urn:li:organization:")) => Err("Write the author as urn:li:person:… or urn:li:organization:…".into()),
        "pinterest" if !digits(who) => Err("Write the board ID: a number.".into()),
        "telegram" if !(digits(who.trim_start_matches('-')) || (who.starts_with('@') && who.len() > 5 && who[1..].chars().all(|c| c.is_ascii_alphanumeric() || c == '_'))) => {
            Err("Write the channel as @name, or its chat ID.".into())
        }
        "telegram" if !secret.split_once(':').is_some_and(|(a, b)| digits(a) && !b.is_empty() && b.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')) => {
            Err("That does not look like a bot token from @BotFather.".into())
        }
        "discord" if !(secret.starts_with("https://discord.com/api/webhooks/") || secret.starts_with("https://discordapp.com/api/webhooks/")) || secret.contains(['?', '#', ' ']) => {
            Err("Paste the webhook address from the channel's Integrations settings.".into())
        }
        "facebook" | "threads" | "linkedin" | "pinterest" if !token(secret) => Err("That access token has characters a token never has.".into()),
        _ => Ok(()),
    }
}

pub fn disconnect(network_id: &str) -> Result<(), String> {
    match entry(network_id)?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(e.to_string()),
    }
}

pub fn account(network_id: &str) -> Result<Option<Account>, String> {
    match entry(network_id)?.get_password() {
        Ok(t) => Ok(serde_json::from_str(&t).ok()),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

/// Which direct accounts are connected, without their secrets.
pub fn accounts() -> BTreeMap<String, String> {
    NETWORKS
        .iter()
        .filter(|n| n.direct)
        .filter_map(|n| account(n.id).ok().flatten().map(|a| (n.id.to_string(), a.who)))
        .collect()
}

// ---------- direct publishing ----------

/// Publishes an approved post to one direct network.
pub async fn publish(http: &reqwest::Client, root: &std::path::Path, post: &Post, network_id: &str, now: u64) -> Result<Published, String> {
    let net = network(network_id)?;
    if post.status != PostStatus::Approved {
        return Err("Approve the post first. Nothing is published without your approval.".into());
    }
    if !post.networks.iter().any(|n| n == network_id) {
        return Err(format!("This post is not planned for {}.", net.name));
    }
    if post.published.contains_key(network_id) {
        return Err(format!("This post is already on {}.", net.name));
    }
    let text = post.text_for(network_id);
    if text.chars().count() > net.limit {
        return Err(format!("The {} text is longer than {} characters.", net.name, net.limit));
    }
    let acc = account(network_id)?.ok_or_else(|| format!("Connect your {} account in the Social Desk first.", net.name))?;
    if !net.direct {
        return Err(format!("{} is published with assistance: open it and press Publish there.", net.name));
    }
    let sent = crate::social_net::publish(http, root, post, network_id, &acc, text, now).await?;
    Ok(Published { at: now, how: "direct".into(), url: sent.url, remote: sent.remote })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn post(text: &str) -> Post {
        Post {
            id: "p1".into(),
            title: "t".into(),
            text: text.into(),
            variants: BTreeMap::new(),
            networks: vec!["x".into(), "instagram".into()],
            date: "2026-12-24".into(),
            time: None,
            status: PostStatus::Draft,
            published: BTreeMap::new(),
            created_at: 0,
            media: vec![],
        }
    }

    #[test]
    fn length_limits_per_network() {
        let mut p = post(&"a".repeat(300));
        assert_eq!(too_long(&p).len(), 1, "too long for X only");
        p.variants.insert("x".into(), "short".into());
        assert!(too_long(&p).is_empty());
    }

    #[test]
    fn account_fields_cannot_redirect_requests() {
        assert!(check_account("telegram", "@lina_shop", "123456:ABC-def_1").is_ok());
        assert!(check_account("telegram", "@lina", "123:abc").is_err(), "short channel names are not real");
        assert!(check_account("telegram", "-1001234", "123/evil:x").is_err());
        assert!(check_account("discord", "shop", "https://discord.com/api/webhooks/1/abc").is_ok());
        assert!(check_account("discord", "shop", "https://evil.example/hook").is_err());
        assert!(check_account("facebook", "1234567890", "EAAB...").is_ok());
        assert!(check_account("facebook", "../me", "EAAB").is_err());
        assert!(check_account("linkedin", "urn:li:person:abc", "AQV").is_ok());
        assert!(check_account("threads", "me", "THQ 1").is_err());
        assert!(check_account("mastodon", "http://x.social", "t").is_err());
    }

    #[test]
    fn dates_are_checked() {
        assert!(valid_date("2026-12-24"));
        assert!(!valid_date("24/12/2026"));
    }

    #[test]
    fn rfc3339_from_ms() {
        assert_eq!(rfc3339(0), "1970-01-01T00:00:00.000Z");
        assert_eq!(rfc3339(1_798_070_400_123), "2026-12-24T00:00:00.123Z");
    }

    #[test]
    fn an_unapproved_post_is_never_published() {
        let http = reqwest::Client::new();
        let mut p = post("hello");
        p.networks.push("bluesky".into());
        let e = tauri::async_runtime::block_on(publish(&http, std::path::Path::new("."), &p, "bluesky", 0)).unwrap_err();
        assert!(e.contains("Approve"));
    }
}
