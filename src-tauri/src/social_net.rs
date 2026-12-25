//! Talking to the networks (PRD M6–M9), only with the owner's own access:
//! an app password, a token or a webhook they created and pasted in. No
//! shared app, no server, no fake clicks.
//!
//! - Publish (M6, M7): Bluesky, Mastodon, a Facebook Page, Threads, LinkedIn,
//!   Pinterest (with a picture), a Telegram channel, a Discord channel.
//! - Comments (M8): where the network lists them for the owner's own posts:
//!   Bluesky, Mastodon, Facebook, Threads. Replies go out only when the owner
//!   presses Send.
//! - Results (M9): only numbers the network gives. Anything else is `None`,
//!   shown as "not available", never estimated.

use crate::social::{Account, Post, rfc3339};
use serde::Serialize;
use serde_json::{Value, json};
use std::path::Path;

pub struct Sent {
    pub url: Option<String>,
    /// What the network calls the post, to read its comments and results later.
    pub remote: Option<String>,
}

#[derive(Debug, Serialize, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Comment {
    pub network: String,
    pub post_id: String,
    /// Opaque to the interface; handed back to `reply`.
    pub id: String,
    pub author: String,
    pub text: String,
    pub at: String,
    pub url: Option<String>,
}

#[derive(Debug, Serialize, Default, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Metrics {
    pub likes: Option<i64>,
    pub reposts: Option<i64>,
    pub replies: Option<i64>,
    pub views: Option<i64>,
}

fn short(body: &Value) -> String {
    body.pointer("/error/message")
        .or_else(|| body.get("message"))
        .or_else(|| body.get("description"))
        .or_else(|| body.get("error"))
        .and_then(Value::as_str)
        .unwrap_or("")
        .chars()
        .take(200)
        .collect()
}

async fn read(res: reqwest::Response, name: &str) -> Result<(reqwest::header::HeaderMap, Value), String> {
    let status = res.status();
    let headers = res.headers().clone();
    let body: Value = res.json().await.unwrap_or(Value::Null);
    if status.is_success() {
        Ok((headers, body))
    } else if status.as_u16() == 401 || status.as_u16() == 403 {
        Err(format!("{name} refused the access. Check the token and its permissions in Social Desk → Accounts. {}", short(&body)))
    } else {
        Err(format!("{name} answered with an error. {}", short(&body)))
    }
}

fn unreachable(name: &str) -> impl Fn(reqwest::Error) -> String + '_ {
    move |_| format!("Could not reach {name}. Check the internet connection.")
}

/// Mastodon sends HTML; the inbox shows plain words.
pub fn plain(html: &str) -> String {
    let mut out = String::new();
    let mut in_tag = false;
    for c in html.replace("<br>", "\n").replace("<br/>", "\n").replace("<br />", "\n").replace("</p>", "\n").chars() {
        match c {
            '<' => in_tag = true,
            '>' => in_tag = false,
            _ if !in_tag => out.push(c),
            _ => {}
        }
    }
    out.replace("&amp;", "&").replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", "\"").replace("&#39;", "'").trim().to_string()
}

/// LinkedIn wants a dated API version; a version from two months ago is always live.
pub fn linkedin_version(now_ms: u64) -> String {
    let d = rfc3339(now_ms);
    let (y, m): (i32, i32) = (d[0..4].parse().unwrap_or(2026), d[5..7].parse().unwrap_or(1));
    let total = y * 12 + (m - 1) - 2;
    format!("{:04}{:02}", total / 12, total % 12 + 1)
}

// ---------- publishing ----------

pub async fn publish(http: &reqwest::Client, root: &Path, post: &Post, network: &str, acc: &Account, text: &str, now: u64) -> Result<Sent, String> {
    match network {
        "bluesky" => bluesky_post(http, acc, text, now, None).await,
        "mastodon" => mastodon_post(http, acc, text, None, &format!("{}-{network}", post.id)).await,
        "facebook" => facebook_post(http, acc, text).await,
        "threads" => threads_post(http, acc, text, None).await,
        "linkedin" => linkedin_post(http, acc, text, now).await,
        "pinterest" => pinterest_post(http, root, post, acc, text).await,
        "telegram" => telegram_post(http, acc, text).await,
        "discord" => discord_post(http, acc, text).await,
        _ => Err("This network is published with assistance: open it and press Publish there.".into()),
    }
}

async fn bluesky_session(http: &reqwest::Client, acc: &Account) -> Result<(String, String, String), String> {
    let res = http
        .post("https://bsky.social/xrpc/com.atproto.server.createSession")
        .json(&json!({ "identifier": acc.who, "password": acc.secret }))
        .send()
        .await
        .map_err(unreachable("Bluesky"))?;
    let (_, s) = read(res, "Bluesky").await.map_err(|e| format!("{e} Check the handle and the app password."))?;
    let jwt = s.get("accessJwt").and_then(Value::as_str).ok_or("Bluesky sent no session.")?.to_string();
    let did = s.get("did").and_then(Value::as_str).ok_or("Bluesky sent no account id.")?.to_string();
    let handle = s.get("handle").and_then(Value::as_str).unwrap_or(&acc.who).to_string();
    Ok((jwt, did, handle))
}

/// `reply`: (parent uri, parent cid, root uri, root cid).
async fn bluesky_post(http: &reqwest::Client, acc: &Account, text: &str, now: u64, reply: Option<[&str; 4]>) -> Result<Sent, String> {
    let (jwt, did, handle) = bluesky_session(http, acc).await?;
    let mut record = json!({ "$type": "app.bsky.feed.post", "text": text, "createdAt": rfc3339(now) });
    if let Some([pu, pc, ru, rc]) = reply {
        record["reply"] = json!({ "parent": { "uri": pu, "cid": pc }, "root": { "uri": ru, "cid": rc } });
    }
    let res = http
        .post("https://bsky.social/xrpc/com.atproto.repo.createRecord")
        .bearer_auth(jwt)
        .json(&json!({ "repo": did, "collection": "app.bsky.feed.post", "record": record }))
        .send()
        .await
        .map_err(unreachable("Bluesky"))?;
    let (_, body) = read(res, "Bluesky").await?;
    let uri = body.get("uri").and_then(Value::as_str).unwrap_or_default();
    let cid = body.get("cid").and_then(Value::as_str).unwrap_or_default();
    let url = uri.rsplit('/').next().filter(|k| !k.is_empty()).map(|k| format!("https://bsky.app/profile/{handle}/post/{k}"));
    Ok(Sent { url, remote: (!uri.is_empty()).then(|| format!("{uri}|{cid}")) })
}

async fn mastodon_post(http: &reqwest::Client, acc: &Account, text: &str, reply_to: Option<&str>, idem: &str) -> Result<Sent, String> {
    let mut body = json!({ "status": text, "visibility": "public" });
    if let Some(id) = reply_to {
        body["in_reply_to_id"] = json!(id);
    }
    let res = http
        .post(format!("{}/api/v1/statuses", acc.who))
        .bearer_auth(&acc.secret)
        .header("Idempotency-Key", idem)
        .json(&body)
        .send()
        .await
        .map_err(unreachable("Mastodon"))?;
    let (_, b) = read(res, "Mastodon").await?;
    Ok(Sent { url: b.get("url").and_then(Value::as_str).map(str::to_string), remote: b.get("id").and_then(Value::as_str).map(str::to_string) })
}

/// A post on a Facebook Page, with the Page's own access token. Unversioned
/// Graph calls use the oldest version still live for that token.
async fn facebook_post(http: &reqwest::Client, acc: &Account, text: &str) -> Result<Sent, String> {
    let res = http
        .post(format!("https://graph.facebook.com/{}/feed", acc.who))
        .form(&[("message", text), ("access_token", acc.secret.as_str())])
        .send()
        .await
        .map_err(unreachable("Facebook"))?;
    let (_, b) = read(res, "Facebook").await?;
    let id = b.get("id").and_then(Value::as_str).map(str::to_string);
    Ok(Sent { url: id.as_ref().map(|i| format!("https://www.facebook.com/{i}")), remote: id })
}

/// Threads: make a text container, then publish it.
async fn threads_post(http: &reqwest::Client, acc: &Account, text: &str, reply_to: Option<&str>) -> Result<Sent, String> {
    let base = format!("https://graph.threads.net/v1.0/{}", acc.who);
    let mut form = vec![("media_type", "TEXT"), ("text", text), ("access_token", acc.secret.as_str())];
    if let Some(r) = reply_to {
        form.push(("reply_to_id", r));
    }
    let res = http.post(format!("{base}/threads")).form(&form).send().await.map_err(unreachable("Threads"))?;
    let (_, made) = read(res, "Threads").await?;
    let creation = made.get("id").and_then(Value::as_str).ok_or("Threads did not prepare the post.")?.to_string();
    let res = http
        .post(format!("{base}/threads_publish"))
        .form(&[("creation_id", creation.as_str()), ("access_token", acc.secret.as_str())])
        .send()
        .await
        .map_err(unreachable("Threads"))?;
    let (_, done) = read(res, "Threads").await?;
    let id = done.get("id").and_then(Value::as_str).map(str::to_string);
    let mut url = None;
    if let Some(i) = &id
        && let Ok(res) = http.get(format!("https://graph.threads.net/v1.0/{i}")).query(&[("fields", "permalink"), ("access_token", acc.secret.as_str())]).send().await
        && let Ok((_, b)) = read(res, "Threads").await
    {
        url = b.get("permalink").and_then(Value::as_str).map(str::to_string);
    }
    Ok(Sent { url, remote: id })
}

async fn linkedin_post(http: &reqwest::Client, acc: &Account, text: &str, now: u64) -> Result<Sent, String> {
    let res = http
        .post("https://api.linkedin.com/rest/posts")
        .bearer_auth(&acc.secret)
        .header("LinkedIn-Version", linkedin_version(now))
        .header("X-Restli-Protocol-Version", "2.0.0")
        .json(&json!({
            "author": acc.who,
            "commentary": text,
            "visibility": "PUBLIC",
            "distribution": { "feedDistribution": "MAIN_FEED", "targetEntities": [], "thirdPartyDistributionChannels": [] },
            "lifecycleState": "PUBLISHED",
            "isReshareDisabledByAuthor": false
        }))
        .send()
        .await
        .map_err(unreachable("LinkedIn"))?;
    let (headers, _) = read(res, "LinkedIn").await?;
    let urn = headers.get("x-restli-id").and_then(|v| v.to_str().ok()).map(str::to_string);
    Ok(Sent { url: urn.as_ref().map(|u| format!("https://www.linkedin.com/feed/update/{u}/")), remote: urn })
}

/// Pinterest pins need a picture: the first one attached from the media library.
async fn pinterest_post(http: &reqwest::Client, root: &Path, post: &Post, acc: &Account, text: &str) -> Result<Sent, String> {
    use base64::Engine as _;
    let pic = post
        .media
        .iter()
        .find(|m| {
            let l = m.to_ascii_lowercase();
            l.ends_with(".png") || l.ends_with(".jpg") || l.ends_with(".jpeg")
        })
        .ok_or("Pinterest needs a picture. Attach a PNG or JPG from the media library first.")?;
    if pic.split(['/', '\\']).any(|p| p == "..") {
        return Err("That picture is outside the company folder.".into());
    }
    let bytes = std::fs::read(root.join(pic)).map_err(|_| "The attached picture could not be read.".to_string())?;
    let kind = if pic.to_ascii_lowercase().ends_with(".png") { "image/png" } else { "image/jpeg" };
    let title: String = post.title.chars().take(100).collect();
    let description: String = text.chars().take(800).collect();
    let res = http
        .post("https://api.pinterest.com/v5/pins")
        .bearer_auth(&acc.secret)
        .json(&json!({
            "board_id": acc.who,
            "title": title,
            "description": description,
            "media_source": { "source_type": "image_base64", "content_type": kind, "data": base64::engine::general_purpose::STANDARD.encode(bytes) }
        }))
        .send()
        .await
        .map_err(unreachable("Pinterest"))?;
    let (_, b) = read(res, "Pinterest").await?;
    let id = b.get("id").and_then(Value::as_str).map(str::to_string);
    Ok(Sent { url: id.as_ref().map(|i| format!("https://www.pinterest.com/pin/{i}/")), remote: id })
}

async fn telegram_post(http: &reqwest::Client, acc: &Account, text: &str) -> Result<Sent, String> {
    let res = http
        .post(format!("https://api.telegram.org/bot{}/sendMessage", acc.secret))
        .json(&json!({ "chat_id": acc.who, "text": text }))
        .send()
        .await
        .map_err(unreachable("Telegram"))?;
    let (_, b) = read(res, "Telegram").await?;
    let id = b.pointer("/result/message_id").and_then(Value::as_i64);
    let url = match (id, acc.who.strip_prefix('@')) {
        (Some(i), Some(name)) => Some(format!("https://t.me/{name}/{i}")),
        _ => None,
    };
    Ok(Sent { url, remote: id.map(|i| i.to_string()) })
}

async fn discord_post(http: &reqwest::Client, acc: &Account, text: &str) -> Result<Sent, String> {
    let res = http
        .post(&acc.secret)
        .query(&[("wait", "true")])
        .json(&json!({ "content": text, "allowed_mentions": { "parse": [] } }))
        .send()
        .await
        .map_err(unreachable("Discord"))?;
    let (_, b) = read(res, "Discord").await?;
    Ok(Sent { url: None, remote: b.get("id").and_then(Value::as_str).map(str::to_string) })
}

// ---------- comments (M8) ----------

/// Comments on one published post. Networks that do not list them give an empty list.
pub async fn comments(http: &reqwest::Client, acc: &Account, network: &str, post_id: &str, remote: &str) -> Result<Vec<Comment>, String> {
    let mk = |id: String, author: String, text: String, at: String, url: Option<String>| Comment { network: network.into(), post_id: post_id.into(), id, author, text, at, url };
    match network {
        "bluesky" => {
            let (uri, cid) = remote.split_once('|').ok_or("This Bluesky post was saved without its address.")?;
            let res = http
                .get("https://public.api.bsky.app/xrpc/app.bsky.feed.getPostThread")
                .query(&[("uri", uri), ("depth", "1")])
                .send()
                .await
                .map_err(unreachable("Bluesky"))?;
            let (_, b) = read(res, "Bluesky").await?;
            Ok(b.pointer("/thread/replies")
                .and_then(Value::as_array)
                .into_iter()
                .flatten()
                .filter_map(|r| {
                    let p = r.get("post")?;
                    let (ru, rc) = (p.get("uri")?.as_str()?, p.get("cid")?.as_str()?);
                    let handle = p.pointer("/author/handle").and_then(Value::as_str).unwrap_or("");
                    let url = ru.rsplit('/').next().map(|k| format!("https://bsky.app/profile/{handle}/post/{k}"));
                    Some(mk(
                        format!("{ru}|{rc}|{uri}|{cid}"),
                        p.pointer("/author/displayName").and_then(Value::as_str).filter(|n| !n.is_empty()).unwrap_or(handle).to_string(),
                        p.pointer("/record/text").and_then(Value::as_str).unwrap_or("").to_string(),
                        p.get("indexedAt").and_then(Value::as_str).unwrap_or("").to_string(),
                        url,
                    ))
                })
                .collect())
        }
        "mastodon" => {
            let res = http.get(format!("{}/api/v1/statuses/{remote}/context", acc.who)).bearer_auth(&acc.secret).send().await.map_err(unreachable("Mastodon"))?;
            let (_, b) = read(res, "Mastodon").await?;
            Ok(b.get("descendants")
                .and_then(Value::as_array)
                .into_iter()
                .flatten()
                .filter_map(|s| {
                    let acct = s.pointer("/account/acct").and_then(Value::as_str).unwrap_or("");
                    Some(mk(
                        format!("{}|{acct}", s.get("id")?.as_str()?),
                        s.pointer("/account/display_name").and_then(Value::as_str).filter(|n| !n.is_empty()).unwrap_or(acct).to_string(),
                        plain(s.get("content").and_then(Value::as_str).unwrap_or("")),
                        s.get("created_at").and_then(Value::as_str).unwrap_or("").to_string(),
                        s.get("url").and_then(Value::as_str).map(str::to_string),
                    ))
                })
                .collect())
        }
        "facebook" => {
            let res = http
                .get(format!("https://graph.facebook.com/{remote}/comments"))
                .query(&[("fields", "id,from,message,created_time,permalink_url"), ("access_token", acc.secret.as_str())])
                .send()
                .await
                .map_err(unreachable("Facebook"))?;
            let (_, b) = read(res, "Facebook").await?;
            Ok(b.get("data")
                .and_then(Value::as_array)
                .into_iter()
                .flatten()
                .filter_map(|c| {
                    Some(mk(
                        c.get("id")?.as_str()?.to_string(),
                        c.pointer("/from/name").and_then(Value::as_str).unwrap_or("Someone").to_string(),
                        c.get("message").and_then(Value::as_str).unwrap_or("").to_string(),
                        c.get("created_time").and_then(Value::as_str).unwrap_or("").to_string(),
                        c.get("permalink_url").and_then(Value::as_str).map(str::to_string),
                    ))
                })
                .collect())
        }
        "threads" => {
            let res = http
                .get(format!("https://graph.threads.net/v1.0/{remote}/replies"))
                .query(&[("fields", "id,text,username,timestamp,permalink"), ("access_token", acc.secret.as_str())])
                .send()
                .await
                .map_err(unreachable("Threads"))?;
            let (_, b) = read(res, "Threads").await?;
            Ok(b.get("data")
                .and_then(Value::as_array)
                .into_iter()
                .flatten()
                .filter_map(|c| {
                    Some(mk(
                        c.get("id")?.as_str()?.to_string(),
                        c.get("username").and_then(Value::as_str).unwrap_or("").to_string(),
                        c.get("text").and_then(Value::as_str).unwrap_or("").to_string(),
                        c.get("timestamp").and_then(Value::as_str).unwrap_or("").to_string(),
                        c.get("permalink").and_then(Value::as_str).map(str::to_string),
                    ))
                })
                .collect())
        }
        _ => Ok(vec![]),
    }
}

/// Sends the owner's reply to one comment. Called only from the owner's Send click.
pub async fn reply(http: &reqwest::Client, acc: &Account, network: &str, comment_id: &str, text: &str, now: u64) -> Result<Option<String>, String> {
    if text.trim().is_empty() {
        return Err("Write the reply first.".into());
    }
    let sent = match network {
        "bluesky" => {
            let p: Vec<&str> = comment_id.split('|').collect();
            let [pu, pc, ru, rc] = p[..] else { return Err("That comment can no longer be answered.".into()) };
            if text.chars().count() > 300 {
                return Err("A Bluesky reply holds up to 300 characters.".into());
            }
            bluesky_post(http, acc, text, now, Some([pu, pc, ru, rc])).await?
        }
        "mastodon" => {
            let (id, acct) = comment_id.split_once('|').unwrap_or((comment_id, ""));
            let body = if acct.is_empty() || text.contains(&format!("@{acct}")) { text.to_string() } else { format!("@{acct} {text}") };
            mastodon_post(http, acc, &body, Some(id), &format!("reply-{id}")).await?
        }
        "facebook" => {
            let res = http
                .post(format!("https://graph.facebook.com/{comment_id}/comments"))
                .form(&[("message", text), ("access_token", acc.secret.as_str())])
                .send()
                .await
                .map_err(unreachable("Facebook"))?;
            read(res, "Facebook").await?;
            Sent { url: None, remote: None }
        }
        "threads" => threads_post(http, acc, text, Some(comment_id)).await?,
        _ => return Err("Replies cannot be sent to this network from the app.".into()),
    };
    Ok(sent.url)
}

// ---------- results (M9) ----------

fn num(v: &Value, path: &str) -> Option<i64> {
    v.pointer(path).and_then(Value::as_i64)
}

/// Numbers one network gives for one post. Missing means "not available".
pub async fn results(http: &reqwest::Client, acc: &Account, network: &str, remote: &str) -> Result<Metrics, String> {
    match network {
        "bluesky" => {
            let uri = remote.split('|').next().unwrap_or(remote);
            let res = http.get("https://public.api.bsky.app/xrpc/app.bsky.feed.getPosts").query(&[("uris", uri)]).send().await.map_err(unreachable("Bluesky"))?;
            let (_, b) = read(res, "Bluesky").await?;
            let p = b.pointer("/posts/0").cloned().unwrap_or(Value::Null);
            Ok(Metrics { likes: num(&p, "/likeCount"), reposts: num(&p, "/repostCount").map(|r| r + num(&p, "/quoteCount").unwrap_or(0)), replies: num(&p, "/replyCount"), views: None })
        }
        "mastodon" => {
            let res = http.get(format!("{}/api/v1/statuses/{remote}", acc.who)).bearer_auth(&acc.secret).send().await.map_err(unreachable("Mastodon"))?;
            let (_, s) = read(res, "Mastodon").await?;
            Ok(Metrics { likes: num(&s, "/favourites_count"), reposts: num(&s, "/reblogs_count"), replies: num(&s, "/replies_count"), views: None })
        }
        "facebook" => {
            let res = http
                .get(format!("https://graph.facebook.com/{remote}"))
                .query(&[("fields", "reactions.summary(total_count).limit(0),comments.summary(total_count).limit(0),shares"), ("access_token", acc.secret.as_str())])
                .send()
                .await
                .map_err(unreachable("Facebook"))?;
            let (_, b) = read(res, "Facebook").await?;
            // A post nobody shared has no "shares" field: that is a real zero.
            Ok(Metrics { likes: num(&b, "/reactions/summary/total_count"), reposts: Some(num(&b, "/shares/count").unwrap_or(0)), replies: num(&b, "/comments/summary/total_count"), views: None })
        }
        "threads" => {
            let res = http
                .get(format!("https://graph.threads.net/v1.0/{remote}/insights"))
                .query(&[("metric", "views,likes,replies,reposts,quotes"), ("access_token", acc.secret.as_str())])
                .send()
                .await
                .map_err(unreachable("Threads"))?;
            let (_, b) = read(res, "Threads").await?;
            let pick = |name: &str| {
                b.get("data").and_then(Value::as_array).and_then(|d| d.iter().find(|m| m.get("name").and_then(Value::as_str) == Some(name))).and_then(|m| num(m, "/values/0/value").or_else(|| num(m, "/total_value/value")))
            };
            Ok(Metrics { likes: pick("likes"), reposts: pick("reposts").map(|r| r + pick("quotes").unwrap_or(0)), replies: pick("replies"), views: pick("views") })
        }
        "pinterest" => {
            let res = http.get(format!("https://api.pinterest.com/v5/pins/{remote}")).query(&[("pin_metrics", "true")]).bearer_auth(&acc.secret).send().await.map_err(unreachable("Pinterest"))?;
            let (_, b) = read(res, "Pinterest").await?;
            let m = b.pointer("/pin_metrics/lifetime_metrics").or_else(|| b.pointer("/pin_metrics/all_time")).cloned().unwrap_or(Value::Null);
            Ok(Metrics { likes: num(&m, "/reaction"), reposts: num(&m, "/save"), replies: num(&m, "/comment"), views: num(&m, "/impression") })
        }
        _ => Ok(Metrics::default()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mastodon_html_becomes_plain_words() {
        assert_eq!(plain("<p><span class=\"h-card\">@<a>lina</a></span> Thanks &amp; see you!</p>"), "@lina Thanks & see you!");
        assert_eq!(plain("<p>One</p><p>Two</p>"), "One\nTwo");
    }

    #[test]
    fn linkedin_version_is_two_months_back() {
        // 2026-12-24 → 202610; 2027-01-05 → 202611.
        assert_eq!(linkedin_version(1_798_070_400_000), "202610");
        assert_eq!(linkedin_version(1_799_107_200_000), "202611");
        assert_eq!(linkedin_version(1_772_323_200_000), "202601");
    }
}
