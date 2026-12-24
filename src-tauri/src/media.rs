//! PRD M5: the media library. Plain files in <company>/media/, with the sizes
//! the interface makes for each network and a subtitle or alt-text file the
//! owner writes (name.srt for video, name.alt.txt for images).

use base64::{Engine as _, engine::general_purpose::STANDARD as B64};
use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};

/// Big enough for photos and short clips; the library is not a video archive.
pub const MAX_BYTES: usize = 60 * 1024 * 1024;
const KINDS: [(&str, &str); 9] = [("png", "image"), ("jpg", "image"), ("jpeg", "image"), ("webp", "image"), ("gif", "image"), ("mp4", "video"), ("mov", "video"), ("webm", "video"), ("m4v", "video")];

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaItem {
    pub name: String,
    /// Relative to the company folder.
    pub rel: String,
    pub kind: String,
    pub bytes: u64,
    pub at: u64,
    /// Alt text (images) or subtitles (videos), when written.
    pub caption: Option<String>,
}

fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

pub fn dir(root: &Path) -> PathBuf {
    root.join("media")
}

fn kind_of(name: &str) -> Option<&'static str> {
    let ext = name.rsplit('.').next()?.to_lowercase();
    KINDS.iter().find(|(e, _)| *e == ext).map(|(_, k)| *k)
}

/// A file name that stays inside media/ and keeps its extension.
pub fn safe(name: &str) -> Result<String, String> {
    let base = name.rsplit(['/', '\\']).next().unwrap_or("");
    let clean: String = base.chars().map(|c| if c.is_alphanumeric() || c == '.' || c == '-' || c == '_' { c } else { '-' }).collect();
    let clean = clean.trim_matches(['.', '-']).to_string();
    if clean.is_empty() || kind_of(&clean).is_none() {
        return Err("Add a picture (png, jpg, webp, gif) or a video (mp4, mov, webm).".into());
    }
    Ok(clean.chars().take(100).collect())
}

fn caption_path(dir: &Path, name: &str) -> PathBuf {
    let stem = name.rsplit_once('.').map(|(s, _)| s).unwrap_or(name);
    if kind_of(name) == Some("video") { dir.join(format!("{stem}.srt")) } else { dir.join(format!("{stem}.alt.txt")) }
}

pub fn list(root: &Path) -> Vec<MediaItem> {
    let d = dir(root);
    let mut out: Vec<MediaItem> = fs::read_dir(&d)
        .map(|r| {
            r.flatten()
                .filter_map(|e| {
                    let name = e.file_name().to_string_lossy().into_owned();
                    let kind = kind_of(&name)?;
                    let meta = e.metadata().ok()?;
                    let at = meta.modified().ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map(|d| d.as_millis() as u64).unwrap_or(0);
                    Some(MediaItem { rel: format!("media/{name}"), caption: fs::read_to_string(caption_path(&d, &name)).ok().filter(|c| !c.trim().is_empty()), name, kind: kind.into(), bytes: meta.len(), at })
                })
                .collect()
        })
        .unwrap_or_default();
    out.sort_by(|a, b| b.at.cmp(&a.at).then(a.name.cmp(&b.name)));
    out
}

/// Saves a file sent by the interface as base64. Never overwrites: a copy gets a number.
pub fn add(root: &Path, name: &str, data_b64: &str) -> Result<String, String> {
    let name = safe(name)?;
    let bytes = B64.decode(data_b64.split(',').next_back().unwrap_or("")).map_err(|_| "That file could not be read.".to_string())?;
    if bytes.is_empty() || bytes.len() > MAX_BYTES {
        return Err("Files up to 60 MB can go in the library.".into());
    }
    let d = dir(root);
    fs::create_dir_all(&d).map_err(err)?;
    let (stem, ext) = name.rsplit_once('.').unwrap_or((&name, ""));
    let mut target = name.clone();
    let mut n = 2;
    while d.join(&target).exists() {
        target = format!("{stem}-{n}.{ext}");
        n += 1;
    }
    fs::write(d.join(&target), bytes).map_err(err)?;
    Ok(target)
}

pub fn set_caption(root: &Path, name: &str, text: &str) -> Result<(), String> {
    let name = safe(name)?;
    let d = dir(root);
    if !d.join(&name).is_file() {
        return Err("That file is not in the library.".into());
    }
    let p = caption_path(&d, &name);
    if text.trim().is_empty() {
        let _ = fs::remove_file(p);
        Ok(())
    } else {
        fs::write(p, text).map_err(err)
    }
}

pub fn remove(root: &Path, name: &str) -> Result<(), String> {
    let name = safe(name)?;
    let d = dir(root);
    fs::remove_file(d.join(&name)).map_err(|_| "That file is not in the library.".to_string())?;
    let _ = fs::remove_file(caption_path(&d, &name));
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn library_round_trip() {
        let root = std::env::temp_dir().join(format!("nexart-media-{}", crate::workspace::now_ms()));
        assert!(safe("../../etc/passwd").is_err());
        assert_eq!(safe("../My photo!.PNG").unwrap(), "My-photo-.PNG");
        let a = add(&root, "shop.png", &B64.encode([1u8, 2, 3])).unwrap();
        let b = add(&root, "shop.png", &format!("data:image/png;base64,{}", B64.encode([4u8]))).unwrap();
        assert_eq!((a.as_str(), b.as_str()), ("shop.png", "shop-2.png"));
        set_caption(&root, "shop.png", "Candles on a shelf").unwrap();
        let items = list(&root);
        assert_eq!(items.len(), 2);
        assert_eq!(items.iter().find(|i| i.name == "shop.png").unwrap().caption.as_deref(), Some("Candles on a shelf"));
        remove(&root, "shop.png").unwrap();
        assert_eq!(list(&root).len(), 1);
        fs::remove_dir_all(root).unwrap();
    }
}
