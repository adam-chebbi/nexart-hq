//! Encryption of the company database with a password (PRD X9).
//!
//! What is encrypted: the files in `.nexart/` that hold the company's
//! records (state, event log, usage ledger, saved answers, backups).
//! What stays plain on purpose: the Markdown files the user reads and edits
//! (company.md, charters, approved work, skills), so they open in any app
//! (principle 6). The Settings screen says this in plain words.
//!
//! - Key: Argon2id (default parameters) from the password and a random salt.
//! - Cipher: XChaCha20-Poly1305 with a random 192-bit nonce per write.
//! - Whole files start with `NXENC1\n`; log lines start with `enc:`.
//! - There is no recovery: a forgotten password means the records are lost.

use argon2::Argon2;
use base64::{Engine as _, engine::general_purpose::STANDARD as B64};
use chacha20poly1305::aead::{Aead, Generate, KeyInit};
use chacha20poly1305::{Key, XChaCha20Poly1305, XNonce};
use serde::{Deserialize, Serialize};
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::Path;

const MAGIC: &[u8] = b"NXENC1\n";
const LINE: &str = "enc:";
const CHECK: &[u8] = b"nexart-hq-lock-ok";
pub const LOCK_FILE: &str = "lock.json";
const NONCE_LEN: usize = 24;

#[derive(Clone)]
pub struct Lock {
    cipher: XChaCha20Poly1305,
    raw: [u8; 32],
}

impl Lock {
    pub fn from_raw(raw: [u8; 32]) -> Self {
        let key = Key::from(raw);
        Self { cipher: XChaCha20Poly1305::new(&key), raw }
    }

    pub fn raw_b64(&self) -> String {
        B64.encode(self.raw)
    }

    pub fn from_b64(text: &str) -> Option<Self> {
        let bytes = B64.decode(text.trim()).ok()?;
        Some(Self::from_raw(bytes.try_into().ok()?))
    }

    fn seal_raw(&self, plain: &[u8]) -> Vec<u8> {
        let nonce = XNonce::generate();
        let ct = self.cipher.encrypt(&nonce, plain).expect("encryption of an in-memory buffer");
        let mut out = nonce.to_vec();
        out.extend(ct);
        out
    }

    fn open_raw(&self, data: &[u8]) -> Result<Vec<u8>, String> {
        if data.len() < NONCE_LEN {
            return Err(damaged());
        }
        let nonce = XNonce::try_from(&data[..NONCE_LEN]).map_err(|_| damaged())?;
        self.cipher.decrypt(&nonce, &data[NONCE_LEN..]).map_err(|_| "The password does not open this file.".to_string())
    }

    pub fn seal(&self, plain: &[u8]) -> Vec<u8> {
        let mut out = MAGIC.to_vec();
        out.extend(self.seal_raw(plain));
        out
    }

    pub fn seal_line(&self, line: &str) -> String {
        format!("{LINE}{}", B64.encode(self.seal_raw(line.as_bytes())))
    }
}

fn damaged() -> String {
    "An encrypted file is damaged. Restore a backup from Settings.".into()
}

#[derive(Serialize, Deserialize)]
pub struct LockFile {
    pub version: u32,
    pub salt: String,
    /// A known text sealed with the key, to tell a wrong password from damage.
    pub check: String,
}

pub fn derive(password: &str, salt: &[u8]) -> Result<Lock, String> {
    if password.chars().count() < 8 {
        return Err("Use a password of at least 8 characters.".into());
    }
    let mut raw = [0u8; 32];
    Argon2::default().hash_password_into(password.as_bytes(), salt, &mut raw).map_err(|e| e.to_string())?;
    Ok(Lock::from_raw(raw))
}

/// A new lock file and its key.
pub fn create(password: &str) -> Result<(LockFile, Lock), String> {
    let salt: [u8; 16] = Key::generate()[..16].try_into().map_err(|_| "salt".to_string())?;
    let lock = derive(password, &salt)?;
    let file = LockFile { version: 1, salt: B64.encode(salt), check: B64.encode(lock.seal(CHECK)) };
    Ok((file, lock))
}

/// The key for an existing lock file, or an error for a wrong password.
pub fn unlock(file: &LockFile, password: &str) -> Result<Lock, String> {
    let salt = B64.decode(&file.salt).map_err(|_| damaged())?;
    let lock = derive(password, &salt)?;
    verify(file, &lock)?;
    Ok(lock)
}

pub fn verify(file: &LockFile, lock: &Lock) -> Result<(), String> {
    let check = B64.decode(&file.check).map_err(|_| damaged())?;
    match open_bytes(&check, Some(lock)) {
        Ok(v) if v == CHECK => Ok(()),
        _ => Err("That password is not right.".into()),
    }
}

pub fn is_sealed(bytes: &[u8]) -> bool {
    bytes.starts_with(MAGIC)
}

/// Plain bytes pass through; sealed bytes need the key.
pub fn open_bytes(bytes: &[u8], lock: Option<&Lock>) -> Result<Vec<u8>, String> {
    if !is_sealed(bytes) {
        return Ok(bytes.to_vec());
    }
    let lock = lock.ok_or_else(|| "LOCKED: this company is locked with a password.".to_string())?;
    lock.open_raw(&bytes[MAGIC.len()..])
}

pub fn read_text(path: &Path, lock: Option<&Lock>) -> Result<String, String> {
    let bytes = fs::read(path).map_err(|e| e.to_string())?;
    String::from_utf8(open_bytes(&bytes, lock)?).map_err(|_| damaged())
}

pub fn write_text(path: &Path, text: &str, lock: Option<&Lock>) -> Result<(), String> {
    let bytes = match lock {
        Some(l) => l.seal(text.as_bytes()),
        None => text.as_bytes().to_vec(),
    };
    fs::write(path, bytes).map_err(|e| e.to_string())
}

pub fn append_line(path: &Path, line: &str, lock: Option<&Lock>) -> Result<(), String> {
    let mut f = OpenOptions::new().create(true).append(true).open(path).map_err(|e| e.to_string())?;
    let out = match lock {
        Some(l) => l.seal_line(line),
        None => line.to_string(),
    };
    writeln!(f, "{out}").map_err(|e| e.to_string())
}

/// Lines of a log file. Sealed lines are opened; a line that cannot be read
/// (torn by a crash, or damaged) is skipped, as with plain logs.
pub fn read_lines(path: &Path, lock: Option<&Lock>) -> Vec<String> {
    let Ok(text) = fs::read_to_string(path) else { return vec![] };
    text.lines()
        .filter_map(|l| match l.strip_prefix(LINE) {
            Some(b) => {
                let lock = lock?;
                let raw = B64.decode(b).ok()?;
                String::from_utf8(lock.open_raw(&raw).ok()?).ok()
            }
            None => Some(l.to_string()),
        })
        .collect()
}

/// Rewrites one data file from one form to the other (plain → sealed or back).
pub fn convert_file(path: &Path, from: Option<&Lock>, to: Option<&Lock>) -> Result<(), String> {
    if !path.is_file() {
        return Ok(());
    }
    let is_log = path.extension().is_some_and(|e| e == "jsonl");
    let tmp = path.with_extension("convert.tmp");
    if is_log {
        let lines = read_lines(path, from);
        let mut out = String::new();
        for l in lines {
            out.push_str(&match to {
                Some(k) => k.seal_line(&l),
                None => l,
            });
            out.push('\n');
        }
        fs::write(&tmp, out).map_err(|e| e.to_string())?;
    } else {
        let text = read_text(path, from)?;
        write_text(&tmp, &text, to)?;
    }
    fs::rename(&tmp, path).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn wrong_password_is_refused_and_right_one_opens() {
        let (file, lock) = create("correct horse").unwrap();
        assert!(unlock(&file, "wrong password").is_err());
        let again = unlock(&file, "correct horse").unwrap();
        let sealed = lock.seal(b"hello");
        assert!(is_sealed(&sealed));
        assert_eq!(open_bytes(&sealed, Some(&again)).unwrap(), b"hello");
        assert!(open_bytes(&sealed, None).unwrap_err().starts_with("LOCKED"));
        assert!(create("short").is_err());
    }

    #[test]
    fn files_and_logs_convert_both_ways() {
        let dir = std::env::temp_dir().join(format!("nexart-crypt-{}", crate::workspace::now_ms()));
        fs::create_dir_all(&dir).unwrap();
        let (_, lock) = create("a long password").unwrap();
        let state = dir.join("state.json");
        let log = dir.join("events.jsonl");
        fs::write(&state, "{\"a\":1}").unwrap();
        append_line(&log, "{\"n\":1}", None).unwrap();
        convert_file(&state, None, Some(&lock)).unwrap();
        convert_file(&log, None, Some(&lock)).unwrap();
        append_line(&log, "{\"n\":2}", Some(&lock)).unwrap();
        assert!(!fs::read_to_string(&log).unwrap().contains("\"n\""), "nothing readable on disk");
        assert_eq!(read_lines(&log, Some(&lock)).len(), 2);
        convert_file(&state, Some(&lock), None).unwrap();
        convert_file(&log, Some(&lock), None).unwrap();
        assert_eq!(fs::read_to_string(&state).unwrap(), "{\"a\":1}");
        assert_eq!(read_lines(&log, None), ["{\"n\":1}", "{\"n\":2}"]);
        let _ = fs::remove_dir_all(dir);
    }
}
