//! PRD N9: fill in the company from its website. The page is read once, on
//! the owner's request, and turned into plain text; nothing runs from it and
//! nothing is kept except what the owner confirms.

use serde::Serialize;

/// Enough for a home page; bigger pages are cut.
const MAX_BYTES: usize = 2 * 1024 * 1024;
/// What is handed on, so the AI call stays small.
const MAX_TEXT: usize = 8000;

#[derive(Serialize, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SiteText {
    pub url: String,
    pub title: String,
    pub site_name: String,
    pub description: String,
    pub language: String,
    pub text: String,
}

/// Adds https:// when the owner typed only the address, and refuses anything
/// that is not a web page.
pub fn normalize(url: &str) -> Result<String, String> {
    let u = url.trim();
    if u.is_empty() {
        return Err("Write the address of your website.".into());
    }
    let lower = u.to_ascii_lowercase();
    let full = if lower.starts_with("https://") || lower.starts_with("http://") {
        u.to_string()
    } else if lower.contains("://") {
        return Err("Only web addresses (https://…) can be read.".into());
    } else {
        format!("https://{u}")
    };
    let host = full.split("://").nth(1).unwrap_or("").split(['/', '?', '#']).next().unwrap_or("");
    if host.is_empty() || !host.contains('.') || host.contains('@') {
        return Err("That does not look like a website address.".into());
    }
    Ok(full)
}

pub async fn read(http: &reqwest::Client, url: &str) -> Result<SiteText, String> {
    let url = normalize(url)?;
    let mut res = http
        .get(&url)
        .header("Accept", "text/html,application/xhtml+xml")
        .send()
        .await
        .map_err(|e| if e.is_timeout() { "The website took too long to answer.".to_string() } else { "Could not reach the website. Check the address and the internet connection.".to_string() })?;
    if !res.status().is_success() {
        return Err(format!("The website answered with an error ({}).", res.status().as_u16()));
    }
    let kind = res.headers().get("content-type").and_then(|v| v.to_str().ok()).unwrap_or("").to_ascii_lowercase();
    if !kind.is_empty() && !kind.contains("html") && !kind.contains("text") {
        return Err("That address is not a web page.".into());
    }
    let mut body = Vec::new();
    while let Some(chunk) = res.chunk().await.map_err(|_| "The website stopped answering.".to_string())? {
        body.extend_from_slice(&chunk);
        if body.len() >= MAX_BYTES {
            break;
        }
    }
    let html = String::from_utf8_lossy(&body);
    let mut site = parse(&html);
    site.url = res.url().to_string();
    Ok(site)
}

/// Pulls the title, the description and the visible words out of a page.
pub fn parse(html: &str) -> SiteText {
    let lower = html.to_ascii_lowercase();
    let title = between(html, &lower, "<title", "</title>").map(|t| after_tag(&t)).map(|t| decode(&t)).unwrap_or_default();
    let meta = |key: &str| meta_content(html, &lower, key).map(|t| decode(&t)).unwrap_or_default();
    let description = {
        let d = meta("description");
        if d.is_empty() { meta("og:description") } else { d }
    };
    let language = attr_of(&lower, "<html", "lang").map(|l| l.chars().take(2).collect()).unwrap_or_default();
    let mut text = visible_text(html);
    if text.len() > MAX_TEXT {
        let mut cut = MAX_TEXT;
        while !text.is_char_boundary(cut) {
            cut -= 1;
        }
        text.truncate(cut);
    }
    SiteText { url: String::new(), title: squash(&title), site_name: squash(&meta("og:site_name")), description: squash(&description), language, text }
}

fn between(html: &str, lower: &str, open: &str, close: &str) -> Option<String> {
    let a = lower.find(open)?;
    let b = lower[a..].find(close)? + a;
    Some(html[a + open.len()..b].to_string())
}

fn after_tag(s: &str) -> String {
    s.split_once('>').map(|(_, rest)| rest.to_string()).unwrap_or_default()
}

/// The content of `<meta name|property="key" content="…">`, in either order.
fn meta_content(html: &str, lower: &str, key: &str) -> Option<String> {
    let mut from = 0;
    while let Some(i) = lower[from..].find("<meta") {
        let start = from + i;
        let end = lower[start..].find('>').map(|e| start + e)?;
        let tag_lower = &lower[start..end];
        let tag = &html[start..end];
        let named = [format!("name=\"{key}\""), format!("property=\"{key}\""), format!("name='{key}'"), format!("property='{key}'")];
        if named.iter().any(|n| tag_lower.contains(n.as_str())) {
            return attr_value(tag, tag_lower, "content");
        }
        from = end;
    }
    None
}

fn attr_of(lower: &str, tag: &str, attr: &str) -> Option<String> {
    let start = lower.find(tag)?;
    let end = lower[start..].find('>')? + start;
    attr_value(&lower[start..end], &lower[start..end], attr)
}

fn attr_value(tag: &str, tag_lower: &str, attr: &str) -> Option<String> {
    let needle = format!("{attr}=");
    let mut from = 0;
    while let Some(i) = tag_lower[from..].find(&needle) {
        let at = from + i;
        // A whole attribute name, not the end of another one (data-content=).
        let ok = at == 0 || tag_lower.as_bytes()[at - 1].is_ascii_whitespace();
        let v = at + needle.len();
        if ok {
            let quote = tag.as_bytes().get(v).copied()?;
            if quote == b'"' || quote == b'\'' {
                let rest = &tag[v + 1..];
                return rest.find(quote as char).map(|e| rest[..e].to_string());
            }
            return Some(tag[v..].split_whitespace().next().unwrap_or("").to_string());
        }
        from = v;
    }
    None
}

/// The words a visitor sees: scripts, styles and tags removed.
fn visible_text(html: &str) -> String {
    let mut out = String::new();
    let lower = html.to_ascii_lowercase();
    let bytes = html.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'<' {
            let rest = &lower[i..];
            let skip = ["<script", "<style", "<noscript", "<svg", "<template", "<title", "<head>", "<head ", "<!--"].iter().find(|t| rest.starts_with(**t)).copied();
            let close = match skip {
                Some("<!--") => Some("-->"),
                Some("<script") => Some("</script>"),
                Some("<style") => Some("</style>"),
                Some("<noscript") => Some("</noscript>"),
                Some("<svg") => Some("</svg>"),
                Some("<template") => Some("</template>"),
                Some("<title") => Some("</title>"),
                Some("<head>") | Some("<head ") => Some("</head>"),
                _ => None,
            };
            let end = match close {
                Some(c) => rest.find(c).map(|e| i + e + c.len()),
                None => rest.find('>').map(|e| i + e + 1),
            };
            let block = ["<p", "<br", "<div", "<li", "<h1", "<h2", "<h3", "<h4", "<section", "<tr", "</p", "</div", "</li", "</h"].iter().any(|t| rest.starts_with(t));
            out.push(if block { '\n' } else { ' ' });
            i = end.unwrap_or(bytes.len());
        } else {
            let next = lower[i..].find('<').map(|e| i + e).unwrap_or(bytes.len());
            out.push_str(&html[i..next]);
            i = next;
        }
    }
    decode(&out).lines().map(squash).filter(|l| !l.is_empty()).collect::<Vec<_>>().join("\n")
}

fn squash(s: &str) -> String {
    s.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn decode(s: &str) -> String {
    s.replace("&nbsp;", " ")
        .replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&#x27;", "'")
        .replace("&rsquo;", "’")
        .replace("&eacute;", "é")
        .replace("&egrave;", "è")
        .replace("&agrave;", "à")
        .replace("&ccedil;", "ç")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_title_meta_and_visible_words() {
        let html = r#"<!doctype html><html lang="fr-FR"><head><title> Atelier Lina &amp; Co </title>
            <meta property="og:site_name" content="Atelier Lina">
            <meta content="Céramiques faites main à Tunis" name="description">
            <style>body{color:red}</style><script>var x = "<p>no</p>";</script></head>
            <body><!-- hidden --><h1>Bienvenue</h1><p>Nous faisons des   bols.</p><svg><text>logo</text></svg></body></html>"#;
        let s = parse(html);
        assert_eq!(s.title, "Atelier Lina & Co");
        assert_eq!(s.site_name, "Atelier Lina");
        assert_eq!(s.description, "Céramiques faites main à Tunis");
        assert_eq!(s.language, "fr");
        assert_eq!(s.text, "Bienvenue\nNous faisons des bols.");
    }

    #[test]
    fn falls_back_to_og_description_and_cuts_long_pages() {
        let long = "word ".repeat(5000);
        let s = parse(&format!(r#"<meta property="og:description" content='Short'><p>{long}</p>"#));
        assert_eq!(s.description, "Short");
        assert!(s.text.len() <= MAX_TEXT);
    }

    #[test]
    fn normalizes_addresses() {
        assert_eq!(normalize("lina.tn").unwrap(), "https://lina.tn");
        assert_eq!(normalize(" http://lina.tn/a ").unwrap(), "http://lina.tn/a");
        assert!(normalize("file:///etc/passwd").is_err());
        assert!(normalize("localhost").is_err());
        assert!(normalize("").is_err());
        assert!(normalize("https://user@lina.tn").is_err());
    }
}
