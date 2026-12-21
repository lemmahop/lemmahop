// The Any settings endpoint is account-private. Keep ordinary snapshots readable
// by older clients. Large snapshots use a tagged, bounded compressed payload.
use base64::{engine::general_purpose::STANDARD, Engine};
use flate2::{read::ZlibDecoder, write::ZlibEncoder, Compression};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::io::{Read, Write};

const LIMIT: usize = 8_500_000;
const PREFIX: &str = "lemmahop-z1:";

pub fn encode(snapshot: &Value) -> Result<Value, String> {
    let raw = snapshot.to_string();
    if raw.len() < 450_000 {
        return Ok(Value::String(raw));
    }
    if raw.len() > LIMIT {
        return Err("Workspace is too large.".into());
    }
    let mut z = ZlibEncoder::new(Vec::new(), Compression::fast());
    z.write_all(raw.as_bytes())
        .map_err(|_| "Cannot compress workspace")?;
    let data = z.finish().map_err(|_| "Cannot compress workspace")?;
    Ok(json!(format!("{PREFIX}{}", STANDARD.encode(data))))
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

pub fn revision(progress: &Value, note: &Value) -> Value {
    if progress.is_null() && note.is_null() {
        return Value::Null;
    }
    let value = json!([progress, note]).to_string();
    if value.len() < 450_000 && !progress.as_str().is_some_and(|s| s.starts_with(PREFIX)) {
        return Value::String(value);
    }
    json!(format!("v2:{:x}", Sha256::digest(value.as_bytes())))
}

#[test]
fn semester_snapshot() {
    let a = json!({"courses":[{"text":"Learning 🌱".repeat(90000)}]});
    let packed = encode(&a).unwrap();
    assert!(packed.as_str().unwrap().starts_with(PREFIX));
    assert_eq!(decode(packed.as_str().unwrap()).unwrap(), a);
    assert_ne!(
        revision(&packed, &json!("1")),
        revision(&packed, &json!("2"))
    );
    assert!(decode("lemmahop-z1:abc").is_err());
}

// Any caps each JSON request at 1M. Stage immutable pieces in account-private
// settings. Only the last patch changes the pointer read by other devices.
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
pub fn publish(
    settings: &Value,
    value: Value,
    read: impl Fn() -> super::Reply,
    patch: impl Fn(Value) -> super::Reply,
) -> super::Reply {
    let old = &settings["lemmahopIrisV1"];
    let mut head = value;
    if let Some(s) = head
        .as_str()
        .filter(|s| s.starts_with(PREFIX) && s.len() > PIECE)
    {
        let marker = format!("{PARTS}{}:{}", digest(s), s.len().div_ceil(PIECE));
        for (key, part) in keys(&marker)?.iter().zip(s.as_bytes().chunks(PIECE)) {
            let text = std::str::from_utf8(part).map_err(|_| INCOMPLETE)?;
            if settings[key].as_str() != Some(text) {
                patch(json!({"set":{(key):text}}))?;
            }
        }
        // An upload spans several HTTP calls. Refuse to publish over a
        // newer remote snapshot or point at unconfirmed pieces.
        let current = read()?;
        if &current["lemmahopIrisV1"] != old {
            return Err("Any changed. Checking again shortly.".into());
        }
        for (key, part) in keys(&marker)?.iter().zip(s.as_bytes().chunks(PIECE)) {
            if current[key].as_str().map(str::as_bytes) != Some(part) {
                return Err(INCOMPLETE.into());
            }
        }
        head = Value::String(marker);
    }
    if old != &head {
        let remove = keys(old.as_str().unwrap_or(""))?;
        patch(json!({"set":{"lemmahopIrisV1":head},"unset":remove}))?;
    }
    Ok(head)
}

#[test]
fn staged_save_survives_interruption() {
    use std::cell::RefCell;
    let snapshot = json!({"text":(0..30000u32).map(|i|digest(&i.to_string())).collect::<String>()});
    let packed = encode(&snapshot).unwrap();
    assert!(packed.as_str().unwrap().len() > 1_000_000);
    let initial = json!({"lemmahopIrisV1":"{\"step\":1}"});
    let server = RefCell::new(initial.clone());
    let patch = |body: Value| {
        assert!(body.to_string().len() < 950_000);
        let mut current = server.borrow_mut();
        for (k, v) in body["set"].as_object().unwrap() {
            current[k] = v.clone();
        }
        if let Some(keys) = body["unset"].as_array() {
            for k in keys {
                current.as_object_mut().unwrap().remove(k.as_str().unwrap());
            }
        }
        Ok(Value::Null)
    };
    let read = || Ok(server.borrow().clone());
    assert!(publish(&initial, packed.clone(), read, |body| {
        if server.borrow().as_object().unwrap().len() > 1 {
            return Err("offline".into());
        }
        patch(body)
    })
    .is_err());
    let partial = server.borrow().clone();
    assert_eq!(restore(&partial).unwrap(), json!({"step":1}));
    let concurrent = || Ok(json!({"lemmahopIrisV1":"newer"}));
    assert!(publish(&partial, packed.clone(), concurrent, &patch)
        .unwrap_err()
        .contains("changed"));
    assert_eq!(restore(&server.borrow()).unwrap(), json!({"step":1}));
    let head = publish(&partial, packed, read, &patch).unwrap();
    let saved = server.borrow().clone();
    assert!(restore(&saved).unwrap() == snapshot);
    let mut broken = saved.clone();
    broken[keys(head.as_str().unwrap()).unwrap()[0].as_str()] = json!("bad");
    assert!(restore(&broken).is_err());
    publish(&saved, initial["lemmahopIrisV1"].clone(), read, patch).unwrap();
    assert_eq!(server.into_inner(), initial);
}
