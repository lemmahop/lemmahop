// Compressed JSON, tagged and bounded. Until version 0.1.0 all courses were one such text in
// the account-private settings of the space. That is still read, and never written.
use base64::{engine::general_purpose::STANDARD, Engine};
use flate2::{read::ZlibDecoder, write::ZlibEncoder, Compression};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::io::{Read, Write};

const LIMIT: usize = 8_500_000;
const PREFIX: &str = "lemmahop-z1:";

/// Compresses JSON for decode.
pub fn pack(raw: &str) -> Result<String, String> {
    let mut z = ZlibEncoder::new(Vec::new(), Compression::default());
    z.write_all(raw.as_bytes())
        .map_err(|_| "Cannot compress workspace")?;
    let data = z.finish().map_err(|_| "Cannot compress workspace")?;
    Ok(format!("{PREFIX}{}", STANDARD.encode(data)))
}

pub fn decode(text: &str) -> Result<Value, String> {
    let bad = "Unreadable progress";
    if let Some(payload) = text.strip_prefix(PREFIX) {
        let bytes = STANDARD.decode(payload).map_err(|_| bad)?;
        let mut raw = Vec::new();
        ZlibDecoder::new(bytes.as_slice())
            .take((LIMIT + 1) as u64)
            .read_to_end(&mut raw)
            .map_err(|_| bad)?;
        if raw.len() > LIMIT {
            return Err("Workspace exceeds safe size".into());
        }
        serde_json::from_slice(&raw).map_err(|_| bad.into())
    } else {
        serde_json::from_str(text).map_err(|_| bad.into())
    }
}

/// A short name for what is in the settings, to see whether it is still the same.
pub fn mark(progress: &str) -> String {
    digest(progress)[..24].to_owned()
}

// Large ones were in several pieces, because Any caps each JSON request at 1M.
const PIECE: usize = 512_000;
const PARTS: &str = "lemmahop-p1:";
const INCOMPLETE: &str = "Any is missing part of the save. Waiting for sync.";
fn digest(s: &str) -> String {
    format!("{:x}", Sha256::digest(s.as_bytes()))
}
fn keys(s: &str) -> Result<Vec<String>, String> {
    let Some(rest) = s.strip_prefix(PARTS) else {
        return Ok(vec![]);
    };
    let (id, count) = rest.split_once(':').ok_or(INCOMPLETE)?;
    if id.len() != 64 || !id.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err(INCOMPLETE.into());
    }
    let n = count
        .parse::<usize>()
        .ok()
        .filter(|n| (1..=24).contains(n))
        .ok_or(INCOMPLETE)?;
    Ok((0..n).map(|i| format!("lemmahopPart_{id}_{i}")).collect())
}
pub fn restore(settings: &Value) -> Result<Value, String> {
    let s = settings["lemmahopIrisV1"].as_str().ok_or(INCOMPLETE)?;
    let names = keys(s)?;
    if names.is_empty() {
        return decode(s);
    }
    let mut packed = String::new();
    for key in &names {
        packed.push_str(
            settings[key]
                .as_str()
                .filter(|p| p.len() <= PIECE)
                .ok_or(INCOMPLETE)?,
        );
    }
    if !packed.starts_with(PREFIX) || format!("{PARTS}{}:{}", digest(&packed), names.len()) != s {
        return Err(INCOMPLETE.into());
    }
    decode(&packed)
}

#[test]
fn earlier_saves_stay_readable() {
    use serde_json::json;
    let small = json!({"lemmahopIrisV1":"{\"step\":1}"});
    assert_eq!(restore(&small).unwrap(), json!({"step":1}));
    let snapshot =
        json!({"text":(0..30000u32).map(|i| digest(&i.to_string())).collect::<String>()});
    let packed = pack(&snapshot.to_string()).unwrap();
    assert!(packed.len() > 2 * PIECE);
    let marker = format!(
        "{PARTS}{}:{}",
        digest(&packed),
        packed.len().div_ceil(PIECE)
    );
    let mut settings = json!({"lemmahopIrisV1":marker});
    let names = keys(&marker).unwrap();
    for (key, part) in names.iter().zip(packed.as_bytes().chunks(PIECE)) {
        settings[key] = json!(std::str::from_utf8(part).unwrap());
    }
    assert!(restore(&settings).unwrap() == snapshot);
    settings[&names[0]] = json!("bad");
    assert!(restore(&settings).is_err());
    assert!(decode("lemmahop-z1:abc").is_err());
}
