//! Find potential clients (PRD 10.6) from open data.
//!
//! - Source: OpenStreetMap, through Nominatim (to find the place) and the
//!   Overpass API (to find businesses). Data © OpenStreetMap contributors,
//!   under the ODbL; the attribution is kept on every record.
//! - Only public business details that are already in the map. No scraping
//!   of Google Maps or LinkedIn, no private profiles, no bought lists.
//! - Every fact keeps its source and the date it was fetched. Unknown stays
//!   unknown (None), never guessed.
//! - An opt-out is permanent: there is no command that removes it, and a
//!   business that opted out keeps that mark if it is found again.

use serde::{Deserialize, Serialize};
use serde_json::Value;

const NOMINATIM: &str = "https://nominatim.openstreetmap.org/search";
const OVERPASS: &[&str] = &["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter"];
pub const ATTRIBUTION: &str = "© OpenStreetMap contributors, ODbL";

/// Business kinds and their OpenStreetMap tags. Keep in sync with src/domain/clients.ts.
pub const CATEGORIES: &[(&str, &str, &str)] = &[
    ("dentist", "amenity", "dentist"),
    ("doctor", "amenity", "doctors"),
    ("pharmacy", "amenity", "pharmacy"),
    ("hairdresser", "shop", "hairdresser"),
    ("beauty", "shop", "beauty"),
    ("restaurant", "amenity", "restaurant"),
    ("cafe", "amenity", "cafe"),
    ("bakery", "shop", "bakery"),
    ("hotel", "tourism", "hotel"),
    ("gym", "leisure", "fitness_centre"),
    ("florist", "shop", "florist"),
    ("clothes", "shop", "clothes"),
    ("accountant", "office", "accountant"),
    ("lawyer", "office", "lawyer"),
    ("estate_agent", "office", "estate_agent"),
    ("architect", "office", "architect"),
    ("it", "office", "it"),
    ("car_repair", "shop", "car_repair"),
];

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Query {
    pub category: String,
    pub place: String,
    /// Two-letter country code, to find the right place.
    pub country: Option<String>,
    #[serde(default)]
    pub without_website: bool,
    #[serde(default = "fifty")]
    pub limit: u32,
}

fn fifty() -> u32 {
    50
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum LeadStatus {
    New,
    Contacted,
    Replied,
    Client,
    No,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Lead {
    /// "osm:node/123": stable across searches.
    pub id: String,
    pub name: String,
    pub category: String,
    pub address: Option<String>,
    pub phone: Option<String>,
    pub email: Option<String>,
    pub website: Option<String>,
    pub opening_hours: Option<String>,
    pub lat: Option<f64>,
    pub lon: Option<f64>,
    /// Where every fact above came from.
    pub source: String,
    pub source_url: String,
    pub fetched_at: u64,
    pub license: String,
    pub status: LeadStatus,
    #[serde(default)]
    pub opted_out: bool,
    #[serde(default)]
    pub notes: String,
    /// When the status last changed (ms). 0 for leads saved before this existed.
    #[serde(default)]
    pub status_at: u64,
}

fn tag(tags: &Value, keys: &[&str]) -> Option<String> {
    keys.iter().find_map(|k| tags.get(*k).and_then(Value::as_str)).map(|s| s.trim().to_string()).filter(|s| !s.is_empty())
}

fn address(tags: &Value) -> Option<String> {
    let street = [tag(tags, &["addr:housenumber"]), tag(tags, &["addr:street"])].into_iter().flatten().collect::<Vec<_>>().join(" ");
    let town = [tag(tags, &["addr:postcode"]), tag(tags, &["addr:city"])].into_iter().flatten().collect::<Vec<_>>().join(" ");
    let parts: Vec<String> = [street, town].into_iter().filter(|s| !s.is_empty()).collect();
    (!parts.is_empty()).then(|| parts.join(", "))
}

pub fn parse_overpass(body: &Value, category: &str, now: u64) -> Vec<Lead> {
    let list = body.get("elements").and_then(Value::as_array).cloned().unwrap_or_default();
    list.iter()
        .filter_map(|e| {
            let kind = e.get("type")?.as_str()?;
            let id = e.get("id")?.as_i64()?;
            let tags = e.get("tags")?;
            let name = tag(tags, &["name"])?;
            let (lat, lon) = match (e.get("lat"), e.get("center")) {
                (Some(lat), _) => (lat.as_f64(), e.get("lon").and_then(Value::as_f64)),
                (None, Some(c)) => (c.get("lat").and_then(Value::as_f64), c.get("lon").and_then(Value::as_f64)),
                _ => (None, None),
            };
            Some(Lead {
                id: format!("osm:{kind}/{id}"),
                name,
                category: category.into(),
                address: address(tags),
                phone: tag(tags, &["phone", "contact:phone"]),
                email: tag(tags, &["email", "contact:email"]),
                website: tag(tags, &["website", "contact:website", "url"]),
                opening_hours: tag(tags, &["opening_hours"]),
                lat,
                lon,
                source: "OpenStreetMap".into(),
                source_url: format!("https://www.openstreetmap.org/{kind}/{id}"),
                fetched_at: now,
                license: ATTRIBUTION.into(),
                status: LeadStatus::New,
                opted_out: false,
                notes: String::new(),
                status_at: 0,
            })
        })
        .collect()
}

/// The Overpass filter for a place found by Nominatim.
fn area_filter(place: &Value) -> Result<String, String> {
    let osm_type = place.get("osm_type").and_then(Value::as_str).unwrap_or("");
    let osm_id = place.get("osm_id").and_then(Value::as_i64).unwrap_or(0);
    match osm_type {
        "relation" => Ok(format!("area(id:{})->.a;", 3_600_000_000_i64 + osm_id)),
        "way" => Ok(format!("area(id:{})->.a;", 2_400_000_000_i64 + osm_id)),
        _ => {
            let lat = place.get("lat").and_then(Value::as_str).ok_or("The place has no position.")?;
            let lon = place.get("lon").and_then(Value::as_str).ok_or("The place has no position.")?;
            Ok(format!("(around:5000,{lat},{lon})->.p;"))
        }
    }
}

pub fn overpass_query(key: &str, value: &str, filter: &str, without_website: bool, limit: u32) -> String {
    let scope = if filter.starts_with("area") { "(area.a)" } else { "" };
    let around = if filter.starts_with("(around") { filter.trim_end_matches("->.p;").to_string() } else { String::new() };
    let head = if filter.starts_with("area") { filter.to_string() } else { String::new() };
    let no_site = if without_website { "[!\"website\"][!\"contact:website\"]" } else { "" };
    format!("[out:json][timeout:30];{head}nwr[\"{key}\"=\"{value}\"][\"name\"]{no_site}{scope}{around};out center tags {limit};")
}

pub async fn search(http: &reqwest::Client, q: &Query, now: u64) -> Result<Vec<Lead>, String> {
    let (_, key, value) = CATEGORIES.iter().find(|c| c.0 == q.category).ok_or("Choose a kind of business.")?;
    let place = q.place.trim();
    if place.is_empty() {
        return Err("Write a city or an area.".into());
    }
    let mut req = http.get(NOMINATIM).query(&[("q", place), ("format", "jsonv2"), ("limit", "1")]);
    if let Some(c) = q.country.as_deref().filter(|c| c.len() == 2) {
        req = req.query(&[("countrycodes", c.to_ascii_lowercase())]);
    }
    let found: Value = req
        .send()
        .await
        .map_err(|_| "Could not reach OpenStreetMap to find the place.".to_string())?
        .json()
        .await
        .map_err(|_| "OpenStreetMap sent an answer that could not be read.".to_string())?;
    let place_hit = found.as_array().and_then(|a| a.first()).ok_or_else(|| format!("No place called \"{place}\" was found."))?;
    let filter = area_filter(place_hit)?;
    let query = overpass_query(key, value, &filter, q.without_website, q.limit.clamp(1, 200));
    let mut last = String::new();
    for endpoint in OVERPASS {
        let res = match http.post(*endpoint).form(&[("data", query.as_str())]).send().await {
            Ok(r) => r,
            Err(_) => {
                last = "Could not reach the OpenStreetMap search service.".into();
                continue;
            }
        };
        if res.status().as_u16() == 429 || res.status().is_server_error() {
            last = "The OpenStreetMap search service is busy. Try again in a minute.".into();
            continue;
        }
        let body: Value = res.json().await.map_err(|_| "The search answer could not be read.".to_string())?;
        return Ok(parse_overpass(&body, &q.category, now));
    }
    Err(last)
}

/// Adds new leads, keeps what the user already wrote, and never lifts an opt-out.
pub fn merge(existing: &mut Vec<Lead>, found: Vec<Lead>) -> usize {
    let mut added = 0;
    for mut lead in found {
        match existing.iter_mut().find(|l| l.id == lead.id) {
            Some(old) => {
                // Fresh facts, same history.
                lead.status = old.status.clone();
                lead.notes = std::mem::take(&mut old.notes);
                lead.opted_out = old.opted_out;
                *old = lead;
            }
            None => {
                existing.push(lead);
                added += 1;
            }
        }
    }
    added
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn every_fact_keeps_its_source_and_unknowns_stay_unknown() {
        let body = json!({ "elements": [
            { "type": "node", "id": 42, "lat": 45.7, "lon": 4.8, "tags": { "name": "Cabinet Dentaire Lune", "amenity": "dentist", "phone": "+33 4 00 00 00 00", "addr:street": "Rue Neuve", "addr:housenumber": "3", "addr:city": "Lyon" } },
            { "type": "way", "id": 7, "center": { "lat": 45.75, "lon": 4.85 }, "tags": { "name": "Dr Sol", "website": "https://example.org" } },
            { "type": "node", "id": 9, "tags": { "amenity": "dentist" } }
        ]});
        let leads = parse_overpass(&body, "dentist", 1000);
        assert_eq!(leads.len(), 2, "a place without a name is not a lead");
        assert_eq!(leads[0].source_url, "https://www.openstreetmap.org/node/42");
        assert_eq!(leads[0].address.as_deref(), Some("3 Rue Neuve, Lyon"));
        assert!(leads[0].email.is_none() && leads[0].website.is_none());
        assert_eq!(leads[1].lat, Some(45.75));
        assert!(leads.iter().all(|l| l.fetched_at == 1000 && l.license == ATTRIBUTION));
    }

    #[test]
    fn query_shapes() {
        let q = overpass_query("amenity", "dentist", "area(id:3600000001)->.a;", true, 50);
        assert!(q.contains("(area.a)") && q.contains("[!\"website\"]") && q.ends_with("out center tags 50;"));
        let q = overpass_query("shop", "bakery", "(around:5000,1,2)->.p;", false, 10);
        assert!(q.contains("(around:5000,1,2)") && !q.contains("area"));
    }

    #[test]
    fn an_opt_out_survives_a_new_search() {
        let body = json!({ "elements": [{ "type": "node", "id": 1, "tags": { "name": "A" } }] });
        let mut list = parse_overpass(&body, "cafe", 1);
        list[0].opted_out = true;
        list[0].notes = "said no".into();
        assert_eq!(merge(&mut list, parse_overpass(&body, "cafe", 2)), 0);
        assert!(list[0].opted_out && list[0].notes == "said no" && list[0].fetched_at == 2);
    }
}
