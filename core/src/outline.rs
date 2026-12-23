// Any's wiki is an ordinary collection. Resolve its space-specific keys at setup.
use super::{segment, Reply};
use serde_json::{json, Value};
use std::sync::Mutex;
static WRITER: Mutex<()> = Mutex::new(());

fn key(v: &Value) -> Result<&str, String> {
    v.as_str()
        .filter(|s| segment(s))
        .ok_or_else(|| "Invalid Any outline ID".into())
}

// Append a lexid using Any's visible ASCII alphabet and 100-step spacing.
fn next(prev: &str) -> String {
    let mut bytes = prev.as_bytes().to_vec();
    if bytes.is_empty()
        || !bytes
            .iter()
            .all(|b| b.is_ascii_graphic() && !matches!(b, 34 | 92))
    {
        bytes = b"!!!#".to_vec()
    }
    if bytes.len() % 4 != 0 {
        bytes.resize(bytes.len().next_multiple_of(4), b'#')
    }
    for _ in 0..100 {
        let last = bytes.len() - 1;
        for i in (0..=last).rev() {
            if bytes[i] < 126 {
                bytes[i] += if matches!(bytes[i], 33 | 91) { 2 } else { 1 };
                break;
            }
            bytes[i] = if i == last { 35 } else { 33 };
            if i == 0 {
                return format!("{prev}!!!#");
            }
        }
    }
    String::from_utf8(bytes).unwrap()
}

pub(super) fn file(
    call: &impl Fn(&str, &str, Value) -> Reply,
    space: &str,
    r: &Value,
    new: Option<(&str, &str)>,
) -> Reply {
    let _guard = WRITER.lock().map_err(|_| "Reopen Lemmahop")?;
    let setup = call("POST", "catalog/wiki/setup", json!({"spaceId":space}))?;
    let bundle = setup["bundles"]
        .as_array()
        .and_then(|a| a.iter().find(|b| b["id"] == "system:wiki/v1"))
        .ok_or("Any wiki unavailable")?;
    let wiki = key(&bundle["collectionId"])?;
    let props = &bundle["properties"];
    let (parent, pos, folder) = (
        key(&props["parentId"])?,
        key(&props["pos"])?,
        key(&props["folder"])?,
    );
    let base = format!("spaces/{space}/objects");
    let children = |id: &str, filter: Value| -> Reply {
        let rows = call(
            "POST",
            &format!("{base}/query"),
            json!({"filter":{"$and":[
            {(format!("{wiki}.{parent}")):id},{"any.collections":wiki},{"any.collections":{"$nin":["bin","template"]}},filter
        ]},"sort":[format!("-{wiki}.{pos}"),"-id"],"limit":1}),
        )?;
        Ok(rows["records"]
            .as_array()
            .ok_or("Invalid Any outline")?
            .first()
            .cloned()
            .unwrap_or_default())
    };
    let placement = |id: &str, is_folder: bool| -> Reply {
        let last = children(id, json!({"any.collections":wiki}))?;
        Ok(
            json!({(parent):id,(pos):next(last[wiki][pos].as_str().unwrap_or("")),(folder):is_folder}),
        )
    };
    let create = |id: &str, name: &str, desc: &str, is_folder: bool| -> Reply {
        call(
            "POST",
            &base,
            json!({"type":"page","collections":[wiki],"initialProperties":{
                "any":{"name":name,"description":desc},(wiki):placement(id,is_folder)?
            }}),
        )
    };
    let directory = |id: &str, name: &str, marker: &str| -> Result<String, String> {
        let row = children(
            id,
            json!({"any.description":marker,(format!("{wiki}.{folder}")):true}),
        )?;
        if !row.is_null() {
            return Ok(key(&row["id"])?.into());
        }
        Ok(key(&create(id, name, marker, true)?["objectId"])?.into())
    };
    let destination = |desc: &str| -> Result<String, String> {
        let (cid, title, group) = match desc {
            // The key is older than the name. Existing folders are found by it.
            "Lemmahop notes" => ("iris", "All courses", "Notes"),
            _ => (
                r["courseId"].as_str().unwrap_or("library"),
                r["courseName"].as_str().unwrap_or("Library"),
                if desc == "Lemmahop concept" {
                    "Concepts"
                } else {
                    "Sources"
                },
            ),
        };
        let root = directory("", "Lemmahop", "Lemmahop library")?;
        let course = directory(&root, title, &format!("Lemmahop course · {cid}"))?;
        directory(&course, group, &format!("Lemmahop · {group}"))
    };
    if let Some((name, desc)) = new {
        return create(&destination(desc)?, name, desc, false);
    }
    // Recheck the live record before filing. The outline may have changed during discovery.
    let mut count = 0;
    let mut ids = r["ids"].as_array().ok_or("Missing page IDs")?.clone();
    let note = if r["courseId"] == "iris" {
        call("GET", &format!("spaces/{space}"), Value::Null)?["settings"]["lemmahopIrisNoteV1"]
            .take()
    } else {
        Value::Null
    };
    if !note.is_null() && r["autoAuthor"].is_null() {
        ids.push(note.clone());
    }
    for item in ids {
        let Ok(id) = key(&item) else { continue };
        let row = call(
            "POST",
            &format!("{base}/query"),
            json!({"filter":{"id":id},"limit":1}),
        )?;
        let obj = &row["records"][0];
        let any = &obj["any"];
        if !r["autoAuthor"].is_null() && (obj["author"] != r["autoAuthor"] || !unfiled(obj)) {
            continue;
        }
        if obj["id"] != item
            || any["type"] != "page"
            || any["collections"].as_array().is_some_and(|cs| {
                cs.iter()
                    .any(|v| v == wiki || v == "bin" || v == "template")
            })
        {
            continue;
        }
        let desc = if item == note {
            "Lemmahop notes"
        } else {
            match any["description"].as_str() {
                Some(d @ ("Lemmahop concept" | "Lemmahop course material")) => d,
                _ => continue,
            }
        };
        let data = placement(&destination(desc)?, false)?;
        let path = format!("spaces/{space}/properties/{id}");
        call("POST", &format!("{path}/collections/{wiki}"), Value::Null)?;
        call("POST", &format!("{path}/set/{wiki}"), json!({"patch":data}))?;
        count += 1;
    }
    Ok(json!(count))
}

// Older releases wrote ordinary pages before the wiki was installed. Only
// consider the signed-in author's explicitly tagged pages and the note pointer.
pub(super) fn migrate(
    call: &impl Fn(&str, &str, Value) -> Reply,
    space: &str,
    account: &str,
) -> Reply {
    use std::collections::BTreeMap;
    let settings = call("GET", &format!("spaces/{space}"), Value::Null)?["settings"].take();
    let progress = match settings["lemmahopIrisV1"].as_str() {
        Some(_) => super::storage::restore(&settings)?,
        None => Value::Null,
    };
    let mut owners = BTreeMap::new();
    for course in progress["courses"].as_array().into_iter().flatten() {
        let (Some(cid), Some(title)) = (course["id"].as_str(), course["name"].as_str()) else {
            continue;
        };
        let pages = course["pages"]
            .as_array()
            .into_iter()
            .flatten()
            .filter(|p| p["text"].is_null())
            .map(|p| &p["id"]);
        let concepts = course["conceptPages"]
            .as_object()
            .into_iter()
            .flat_map(|m| m.values());
        for id in pages.chain(concepts).filter_map(Value::as_str) {
            owners.entry(id).or_insert((cid, title));
        }
    }
    let note = &settings["lemmahopIrisNoteV1"];
    let mut markers =
        vec![json!({"any.description":{"$in":["Lemmahop course material","Lemmahop concept"]}})];
    if key(note).is_ok() {
        markers.push(json!({"id":note}))
    }
    let mut groups = BTreeMap::<_, Vec<Value>>::new();
    let mut offset = 0;
    loop {
        let response = call(
            "POST",
            &format!("spaces/{space}/objects/query"),
            json!({
                "filter":{"author":account,"any.type":"page","$or":markers},
                "sort":["id"],"limit":100,"offset":offset
            }),
        )?;
        let rows = response["records"]
            .as_array()
            .ok_or("Invalid Any migration response")?;
        for row in rows {
            if row["author"] != account || !unfiled(row) {
                continue;
            }
            let id = key(&row["id"])?;
            let group = if row["id"] == *note {
                ("iris", "All courses")
            } else {
                owners
                    .get(id)
                    .copied()
                    .unwrap_or(("legacy-unsorted", "Unsorted"))
            };
            groups.entry(group).or_default().push(json!(id));
        }
        offset += rows.len();
        if rows.len() < 100 {
            break;
        }
    }
    let mut count = 0;
    for ((id, title), ids) in groups {
        let request = json!({"courseId":id,"courseName":title,"ids":ids,"autoAuthor":account});
        count += file(call, space, &request, None)?
            .as_u64()
            .unwrap_or_default();
    }
    Ok(json!(count))
}

fn unfiled(row: &Value) -> bool {
    let collections = &row["any"]["collections"];
    row["any"]["type"] == "page"
        && (collections.is_null() || collections.as_array().is_some_and(Vec::is_empty))
}
