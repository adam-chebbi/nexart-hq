//! Pro licenses, offline (STRATEGY §6.1). A key is a small signed note made
//! by scripts/issue-license.mjs after a sale on Gumroad or Contra. The app
//! checks the signature with the public key built in. No server is asked.

use std::fs;
use std::path::Path;

use base64::Engine;
use base64::engine::general_purpose::{STANDARD, URL_SAFE_NO_PAD};
use ed25519_dalek::{Signature, VerifyingKey};
use serde::{Deserialize, Serialize};

const PUBLIC_KEY: &str = include_str!("../license-public-key.txt");
const FILE: &str = "license.key";
const PREFIX: &str = "NEXART-PRO.";

/// What the free plan allows. Everything else is open to all.
pub const FREE_DOCS_PER_MONTH: usize = 10;
pub const FREE_CONNECTIONS: usize = 2;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct License {
    pub v: u32,
    /// "year" or "lifetime".
    pub plan: String,
    pub name: String,
    pub order: String,
    pub issued: String,
    /// Last day of Pro for a yearly plan. None for lifetime.
    pub until: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    pub pro: bool,
    pub license: Option<License>,
    /// The key is valid but its year is over.
    pub expired: bool,
    pub free_docs_per_month: usize,
    pub free_connections: usize,
}

pub fn verify_with(key_b64: &str, text: &str) -> Result<License, String> {
    let bad = || "That is not a Nexart HQ Pro key. Copy it again from your purchase email.".to_string();
    let rest = text.trim().strip_prefix(PREFIX).ok_or_else(bad)?;
    let (body_b64, sig_b64) = rest.split_once('.').ok_or_else(bad)?;
    let body = URL_SAFE_NO_PAD.decode(body_b64).map_err(|_| bad())?;
    let sig = URL_SAFE_NO_PAD.decode(sig_b64).map_err(|_| bad())?;
    let sig = Signature::from_slice(&sig).map_err(|_| bad())?;
    let pk: [u8; 32] = STANDARD.decode(key_b64.trim()).ok().and_then(|b| b.try_into().ok()).ok_or("The license key inside the app is damaged.")?;
    let pk = VerifyingKey::from_bytes(&pk).map_err(|_| "The license key inside the app is damaged.")?;
    pk.verify_strict(&body, &sig).map_err(|_| bad())?;
    let lic: License = serde_json::from_slice(&body).map_err(|_| bad())?;
    if lic.v != 1 {
        return Err("This key is for a newer version of Nexart HQ. Update the app first.".into());
    }
    Ok(lic)
}

pub fn verify(text: &str) -> Result<License, String> {
    verify_with(PUBLIC_KEY, text)
}

pub fn status_of(lic: Option<License>, today: &str) -> Status {
    let expired = lic.as_ref().and_then(|l| l.until.as_deref()).is_some_and(|u| u < today);
    Status { pro: lic.is_some() && !expired, license: lic, expired, free_docs_per_month: FREE_DOCS_PER_MONTH, free_connections: FREE_CONNECTIONS }
}

pub fn load(dir: &Path) -> Option<License> {
    fs::read_to_string(dir.join(FILE)).ok().and_then(|t| verify(&t).ok())
}

pub fn status(dir: &Path) -> Status {
    status_of(load(dir), &crate::finance::today())
}

pub fn activate(dir: &Path, text: &str) -> Result<Status, String> {
    let lic = verify(text)?;
    fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    fs::write(dir.join(FILE), text.trim()).map_err(|e| e.to_string())?;
    Ok(status_of(Some(lic), &crate::finance::today()))
}

pub fn remove(dir: &Path) -> Result<Status, String> {
    let f = dir.join(FILE);
    if f.exists() {
        fs::remove_file(f).map_err(|e| e.to_string())?;
    }
    Ok(status(dir))
}

/// The free plan's monthly limit on issued invoices and quotes.
pub fn check_docs(pro: bool, issued_this_month: usize) -> Result<(), String> {
    if pro || issued_this_month < FREE_DOCS_PER_MONTH {
        return Ok(());
    }
    Err(format!("The free plan issues {FREE_DOCS_PER_MONTH} invoices and quotes a month. Pro removes the limit (Settings → Plan)."))
}

pub fn check_connections(pro: bool, existing: usize) -> Result<(), String> {
    if pro || existing < FREE_CONNECTIONS {
        return Ok(());
    }
    Err(format!("The free plan has {FREE_CONNECTIONS} connections. Pro removes the limit (Settings → Plan)."))
}

#[cfg(test)]
mod tests {
    use super::*;
    use ed25519_dalek::{Signer, SigningKey};

    fn key(payload: &str) -> (String, String) {
        let sk = SigningKey::from_bytes(&[7u8; 32]);
        let pk = STANDARD.encode(sk.verifying_key().to_bytes());
        let sig = sk.sign(payload.as_bytes());
        (pk, format!("{PREFIX}{}.{}", URL_SAFE_NO_PAD.encode(payload), URL_SAFE_NO_PAD.encode(sig.to_bytes())))
    }

    #[test]
    fn accepts_a_signed_key_and_refuses_a_changed_one() {
        let (pk, k) = key(r#"{"v":1,"plan":"year","name":"Sara","order":"G-1","issued":"2026-12-24","until":"2027-12-25"}"#);
        let lic = verify_with(&pk, &k).unwrap();
        assert_eq!(lic.name, "Sara");
        // Changing one letter of the note breaks the signature.
        let (_, other) = key(r#"{"v":1,"plan":"lifetime","name":"Sara","order":"G-1","issued":"2026-12-24","until":null}"#);
        let forged = format!("{}.{}", other.rsplit_once('.').unwrap().0, k.rsplit_once('.').unwrap().1);
        assert!(verify_with(&pk, &forged).is_err());
        assert!(verify_with(&pk, "hello").is_err());
    }

    #[test]
    fn a_year_ends() {
        let (pk, k) = key(r#"{"v":1,"plan":"year","name":"S","order":"1","issued":"2026-01-01","until":"2026-12-31"}"#);
        let lic = verify_with(&pk, &k).unwrap();
        assert!(status_of(Some(lic.clone()), "2026-12-31").pro);
        let later = status_of(Some(lic), "2027-01-01");
        assert!(!later.pro && later.expired);
        assert!(!status_of(None, "2026-01-01").pro);
    }

    #[test]
    fn free_limits() {
        assert!(check_docs(false, 9).is_ok());
        assert!(check_docs(false, 10).is_err());
        assert!(check_docs(true, 500).is_ok());
        assert!(check_connections(false, 1).is_ok());
        assert!(check_connections(false, 2).is_err());
    }

    #[test]
    fn the_built_in_key_is_valid() {
        let pk: Vec<u8> = STANDARD.decode(PUBLIC_KEY.trim()).unwrap();
        assert_eq!(pk.len(), 32);
    }
}
