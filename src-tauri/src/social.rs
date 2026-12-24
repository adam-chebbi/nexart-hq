//! Social Desk (PRD 10.9, M1–M4, M6, M10).
//!
//! - Write once; one text per network, each checked against its length limit.
//! - Nothing is published without approval, and editing an approved post
//!   puts it back to draft, so the approval is always for the final text (M4).
//! - Assisted publishing for every network: the app opens the network's own
//!   page and the user presses Publish (M3). Direct publishing only where it
//!   is free and allowed: Bluesky and Mastodon (M6).
//! - Never fake clicks, shared passwords or hidden browsers.

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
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
    Network { id: "facebook", name: "Facebook", limit: 63206, direct: false },
    Network { id: "linkedin", name: "LinkedIn", limit: 3000, direct: false },
    Network { id: "x", name: "X", limit: 280, direct: false },
    Network { id: "threads", name: "Threads", limit: 500, direct: false },
    Network { id: "tiktok", name: "TikTok", limit: 2200, direct: false },
    Network { id: "bluesky", name: "Bluesky", limit: 300, direct: true },
    Network { id: "mastodon", name: "Mastodon", limit: 500, direct: true },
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
struct Account {
    /// Bluesky handle, or Mastodon server address.
    who: String,
    /// Bluesky app password, or Mastodon access token.
    secret: String,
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
    if who.is_empty() || secret.trim().is_empty() {
        return Err("Fill in both fields.".into());
    }
    if network_id == "mastodon" && !who.starts_with("https://") {
        return Err("Write the Mastodon server address, starting with https://".into());
    }
    let text = serde_json::to_string(&Account { who, secret: secret.trim().into() }).map_err(|e| e.to_string())?;
    entry(network_id)?.set_password(&text).map_err(|e| e.to_string())
}

pub fn disconnect(network_id: &str) -> Result<(), String> {
    match entry(network_id)?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(e.to_string()),
    }
}

fn account(network_id: &str) -> Result<Option<Account>, String> {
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

fn message(body: &Value) -> String {
    body.get("message").or_else(|| body.get("error")).and_then(Value::as_str).unwrap_or("").chars().take(200).collect()
}

async fn bluesky(http: &reqwest::Client, acc: &Account, text: &str, now: u64) -> Result<Option<String>, String> {
    let base = "https://bsky.social/xrpc";
    let res = http
        .post(format!("{base}/com.atproto.server.createSession"))
        .json(&json!({ "identifier": acc.who, "password": acc.secret }))
        .send()
        .await
        .map_err(|_| "Could not reach Bluesky.".to_string())?;
    let status = res.status();
    let session: Value = res.json().await.unwrap_or(Value::Null);
    if !status.is_success() {
        return Err(format!("Bluesky refused the login. Check the handle and the app password. {}", message(&session)));
    }
    let jwt = session.get("accessJwt").and_then(Value::as_str).ok_or("Bluesky sent no session.")?;
    let did = session.get("did").and_then(Value::as_str).ok_or("Bluesky sent no account id.")?;
    let handle = session.get("handle").and_then(Value::as_str).unwrap_or(&acc.who).to_string();
    let res = http
        .post(format!("{base}/com.atproto.repo.createRecord"))
        .bearer_auth(jwt)
        .json(&json!({
            "repo": did,
            "collection": "app.bsky.feed.post",
            "record": { "$type": "app.bsky.feed.post", "text": text, "createdAt": rfc3339(now) }
        }))
        .send()
        .await
        .map_err(|_| "Could not reach Bluesky.".to_string())?;
    let status = res.status();
    let body: Value = res.json().await.unwrap_or(Value::Null);
    if !status.is_success() {
        return Err(format!("Bluesky did not publish the post. {}", message(&body)));
    }
    let rkey = body.get("uri").and_then(Value::as_str).and_then(|u| u.rsplit('/').next()).map(str::to_string);
    Ok(rkey.map(|k| format!("https://bsky.app/profile/{handle}/post/{k}")))
}

async fn mastodon(http: &reqwest::Client, acc: &Account, text: &str, idempotency: &str) -> Result<Option<String>, String> {
    let res = http
        .post(format!("{}/api/v1/statuses", acc.who))
        .bearer_auth(&acc.secret)
        .header("Idempotency-Key", idempotency)
        .json(&json!({ "status": text, "visibility": "public" }))
        .send()
        .await
        .map_err(|_| format!("Could not reach {}.", acc.who))?;
    let status = res.status();
    let body: Value = res.json().await.unwrap_or(Value::Null);
    if !status.is_success() {
        return Err(match status.as_u16() {
            401 | 403 => "Mastodon refused the access token. It needs the write:statuses permission.".into(),
            _ => format!("Mastodon did not publish the post. {}", message(&body)),
        });
    }
    Ok(body.get("url").and_then(Value::as_str).map(str::to_string))
}

/// Publishes an approved post to one direct network.
pub async fn publish(http: &reqwest::Client, post: &Post, network_id: &str, now: u64) -> Result<Published, String> {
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
    let url = match network_id {
        "bluesky" => bluesky(http, &acc, text, now).await?,
        "mastodon" => mastodon(http, &acc, text, &format!("{}-{network_id}", post.id)).await?,
        _ => return Err(format!("{} is published with assistance: open it and press Publish there.", net.name)),
    };
    Ok(Published { at: now, how: "direct".into(), url })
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
        let e = tauri::async_runtime::block_on(publish(&http, &p, "bluesky", 0)).unwrap_err();
        assert!(e.contains("Approve"));
    }
}
