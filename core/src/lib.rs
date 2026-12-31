mod chatgpt;
pub mod connect;
#[cfg(all(target_os = "ios", feature = "bundled-any"))]
mod embedded;
pub mod feedback;
#[cfg(target_os = "linux")]
pub mod mic;
pub mod notebook;
mod outline;
pub mod python;
pub mod records;
mod saves;
mod storage;
pub mod studio;
pub mod tutor;
mod vault;
mod whisper;
use serde_json::{json, Value};
use std::time::Duration;

pub mod identity;
pub mod live;
pub mod material;

type Reply = Result<Value, String>;

// Every program the app calls starts here. Windows would open a console for each.
pub(crate) fn command(program: impl AsRef<std::ffi::OsStr>) -> std::process::Command {
    #[allow(unused_mut)]
    let mut cmd = std::process::Command::new(program);
    #[cfg(windows)]
    std::os::windows::process::CommandExt::creation_flags(&mut cmd, 0x0800_0000);
    cmd
}

fn segment(s: &str) -> bool {
    !s.is_empty()
        && !s.starts_with('.')
        && s.bytes()
            .all(|b| b.is_ascii_alphanumeric() || b".-_".contains(&b))
}

// How far the changes of this device have come, from good to bad, in the words of Any.
const STATES: [&str; 6] = [
    "synced",
    "unknown",
    "syncing",
    "offline",
    "plan_required",
    "error",
];

pub fn any(request: Value) -> Reply {
    let port = request["port"]
        .as_u64()
        .filter(|n| (1024..=65535).contains(n))
        .ok_or("Enter a local Any port")?;
    let api = format!("http://127.0.0.1:{port}/v1");
    let client = ureq::AgentBuilder::new()
        .redirects(0)
        .timeout(Duration::from_secs(20))
        .build();
    let call = |method: &str, path: &str, data: Value| -> Reply {
        let req = client.request(method, &format!("{api}/{path}"));
        let result = if data.is_null() {
            req.call()
        } else {
            req.send_json(&data)
        };
        if let Err(ref failure) = result {
            let category = match failure {
                ureq::Error::Status(code, _) => format!("HTTP {code}"),
                ureq::Error::Transport(t) => format!("{:?}", t.kind()),
            };
            let stage = if path == "health" {
                "health"
            } else if path.ends_with("/settings") {
                "settings"
            } else {
                "workspace"
            };
            identity::log(format!(
                "Any {method} {stage} · {category} · {} bytes",
                if data.is_null() {
                    0
                } else {
                    data.to_string().len()
                }
            ));
        }
        match result {
            Ok(r) if r.status() == 204 => Ok(Value::Null),
            Ok(r) => r.into_json().map_err(|_| "Unexpected Any response".into()),
            Err(ureq::Error::Status(413, _)) => {
                Err("Any rejected an oversized request. Your changes are still local.".into())
            }
            Err(ureq::Error::Status(_, r)) => Err(r.into_json::<Value>().unwrap_or_default()
                ["error"]["message"]
                .as_str()
                .unwrap_or("Any rejected request")
                .to_owned()),
            Err(_) => Err(format!(
                "Cannot reach Any on port {port}. Check that the server is running."
            )),
        }
    };
    let get = |path: &str| call("GET", path, Value::Null);
    let health = get("health")?;
    let account = health["account"]
        .as_str()
        .filter(|a| segment(a))
        .ok_or("Sign in to Any first")?;
    let op = request["op"].as_str().unwrap_or_default();
    if op == "connect" {
        let list = get("spaces")?;
        let spaces: Vec<_> = list["spaces"]
            .as_array()
            .ok_or("Unable to list spaces")?
            .iter()
            // Nobody studies in the one that Lemmahop keeps for itself.
            .filter(|s| s["status"] == "active" && s["anySpaceType"] != records::USE)
            .map(|s| json!({"id":s["id"],"name":s["name"],"role":s["ownRole"]}))
            .collect();
        return Ok(json!({"account":account,"network":health["networkId"],"spaces":spaces}));
    }
    if request["account"] != account || request["network"] != health["networkId"] {
        return Err("Identity or network changed. Reconnect in Workspace.".into());
    }
    if op == "create" {
        let name = request["name"]
            .as_str()
            .map(str::trim)
            .filter(|s| !s.is_empty() && s.len() < 256)
            .ok_or("Enter a space name")?;
        let s = call("POST", "spaces", json!({"name":name}))?;
        return Ok(json!({"name":name,"id":s["id"]}));
    }
    let space = request["space"]
        .as_str()
        .filter(|s| segment(s))
        .ok_or("Choose a space")?;
    if matches!(op, "records" | "record" | "typing") {
        return records::run(op, &request, &call, &api, account);
    }
    if op == "place" {
        let place = saves::place(&call, &api, account)?;
        return Ok(json!([place.space, place.root]));
    }
    if op == "status" {
        // Courses and open lessons are in the private space of Lemmahop, and the list of spaces
        // in one of the account. Notes and material are in the space itself. Only the worst of
        // them counts. This is about what this device has sent, Any cannot say what is missing.
        let own = get("account")?["techSpaceId"].take();
        let own = own
            .as_str()
            .filter(|id| segment(id))
            .ok_or("No sync state")?;
        let mut worst = 0;
        let spaces = get("spaces")?;
        for id in [Some(own), Some(space), records::own(&spaces)]
            .into_iter()
            .flatten()
        {
            let state = get(&format!("spaces/{id}/sync-status"))?["state"].take();
            let state = state.as_str().unwrap_or_default();
            worst = worst.max(STATES.iter().position(|s| *s == state).unwrap_or(1));
        }
        return Ok(json!(STATES[worst]));
    }
    let base = format!("spaces/{space}/objects");
    let path = |id: &str| format!("{base}/{id}/editor/editor_blocks/markdown");
    if matches!(op, "resume" | "checkpoint" | "attach" | "image") {
        use base64::{engine::general_purpose::STANDARD, Engine};
        use std::io::Read;
        const MAX: usize = 6 * 1024 * 1024;
        let space_path = format!("spaces/{space}");
        // This is an account-private pointer, never shared progress on the note.
        let settings = get(&space_path)?["settings"].take();
        let pointer = &settings["lemmahopIrisNoteV1"];
        let page = pointer.as_str().filter(|id| segment(id));
        if !pointer.is_null() && page.is_none() {
            return Err("Invalid note pointer".into());
        }
        let set = |values: Value| {
            call(
                "PATCH",
                &format!("{space_path}/settings"),
                json!({"set":values}),
            )
        };
        let ensure_page = || -> Result<String, String> {
            if let Some(id) = page {
                return Ok(id.to_owned());
            }
            let created = outline::file(
                &call,
                space,
                &request,
                Some(("Field notes", "Lemmahop notes")),
            )?;
            let id = created["objectId"]
                .as_str()
                .filter(|id| segment(id))
                .ok_or("Missing note ID")?;
            set(json!({"lemmahopIrisNoteV1":id}))?;
            Ok(id.to_owned())
        };
        if op == "attach" {
            let encoded = request["png"]
                .as_str()
                .filter(|s| s.len() <= MAX * 4 / 3)
                .ok_or("Maximum PNG size is 6 MiB")?;
            let bytes = STANDARD.decode(encoded).map_err(|_| "Invalid image")?;
            if !bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
                return Err("Expected PNG".into());
            }
            let id = ensure_page()?;
            let file: Value = client
                .post(&format!("{api}/{base}/{id}/files?name=notes.png"))
                .set("Content-Type", "image/png")
                .send_bytes(&bytes)
                .map_err(|e| e.to_string())?
                .into_json()
                .map_err(|_| "Missing attachment receipt")?;
            let fid = file["fileId"]
                .as_str()
                .filter(|s| segment(s))
                .ok_or("Invalid attachment ID")?;
            return Ok(json!(format!("any://f/{space}/{fid}")));
        }
        if op == "image" {
            let fid = request["file"]
                .as_str()
                .filter(|s| segment(s))
                .ok_or("Invalid file")?;
            let info = get(&format!("{space_path}/files/{fid}"))?;
            if page.is_none() || info["objectId"] != *pointer {
                return Err("Not a field note attachment".into());
            }
            let mut bytes = Vec::new();
            client
                .get(&format!("{api}/{space_path}/files/{fid}/content"))
                .call()
                .map_err(|e| e.to_string())?
                .into_reader()
                .take(MAX as u64 + 1)
                .read_to_end(&mut bytes)
                .map_err(|_| "Image read failed")?;
            if bytes.len() > MAX || !bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
                return Err("Unsupported preview".into());
            }
            return Ok(json!(format!(
                "data:image/png;base64,{}",
                STANDARD.encode(bytes)
            )));
        }
        let note = match page {
            Some(id) => get(&path(id))?,
            None => Value::Null,
        };
        let version = |note: &Value, content: &str| {
            if content.is_empty() {
                Value::Null
            } else {
                note.clone()
            }
        };
        let old = note["content"].as_str().unwrap_or("").to_owned();
        let seen = version(&note["version"], &old);
        if op == "resume" {
            let (own, saves) = saves::checked(&request)?;
            let place = saves::place(&call, &api, account)?;
            // Earlier versions keep everything in the settings. They are only read, because
            // what one of them has not sent yet may still arrive there.
            let legacy = settings["lemmahopIrisV1"].as_str().map(storage::mark);
            let found = match &legacy {
                Some(mark) if request["legacy"] != **mark => storage::restore(&settings).ok(),
                _ => None,
            };
            let (progress, kept) = match found {
                Some(progress) => {
                    return Ok(json!({"version":seen,"note":old,"progress":progress,
                        "legacy":legacy,"kept":false}))
                }
                None => place.news(&call, space, own, &saves)?,
            };
            return Ok(json!({"version":seen,"note":old,"progress":progress,"kept":kept}));
        }
        let (own, _) = saves::checked(&request)?;
        let place = saves::place(&call, &api, account)?;
        if request["version"] != seen {
            return Err("Any changed. Checking again shortly.".into());
        }
        let data = &request["progress"];
        let step = data["step"]
            .as_u64()
            .filter(|v| *v <= 2)
            .ok_or("Invalid lesson step")?;
        let score = data["score"]
            .as_u64()
            .filter(|v| *v <= step)
            .ok_or("Invalid score")?;
        let k = data["k"]
            .as_u64()
            .filter(|v| matches!(v, 1 | 3 | 5))
            .ok_or("Invalid progress")?;
        let mut snapshot = json!({"step":step,"score":score,"k":k,"missed":data["missed"].as_bool().unwrap_or(false)});
        if let Some(reviews) = data.get("reviews") {
            if !reviews.is_array() || reviews.to_string().len() > 32000 {
                return Err("Review history too large".into());
            }
            snapshot["reviews"] = reviews.clone();
        }
        if let Some(courses) = data.get("courses") {
            if !courses.is_array() || courses.to_string().len() > 8_010_000 {
                return Err("Course index exceeds 8 MB".into());
            }
            snapshot["courses"] = courses.clone();
        }
        if let Some(pace) = data.get("pace") {
            let n = |key: &str, most: u64| pace[key].as_u64().filter(|v| (1..=most).contains(v));
            if let (Some(days), Some(minutes), Some(time)) =
                (n("days", 7), n("minutes", 600), n("time", u64::MAX))
            {
                snapshot["pace"] = json!({"days":days,"minutes":minutes,"time":time});
            }
        }
        // Which saves of which device this one contains.
        if let Some(saves) = data["saves"].as_object().filter(|s| s.len() <= 200) {
            snapshot["saves"] = json!(saves);
        }
        let content = request["note"]
            .as_str()
            .filter(|s| s.len() <= 64000)
            .ok_or("Field notes exceed 64 KB")?;
        let mut v = note["version"].clone();
        if old != content {
            let id = ensure_page()?;
            if v.is_null() {
                v = get(&path(&id))?["version"].clone()
            }
            if !v.is_string() {
                return Err("Missing note version".into());
            }
            v = call("PUT", &path(&id), json!({"content":content,"ifVersion":v}))?["version"]
                .clone();
        }
        place.save(&call, space, own, snapshot)?;
        return Ok(json!({"version":version(&v, content)}));
    }
    if op == "migrateOutline" {
        return outline::migrate(&call, space, account);
    }
    if op == "organize" {
        return outline::file(&call, space, &request, None);
    }
    if op == "list" {
        let rows = call(
            "POST",
            &format!("{base}/query"),
            json!({"filter":{"any.description":"Lemmahop course material"},"sort":["-modifiedAt","-id"],"limit":100}),
        )?;
        return Ok(Value::Array(
            rows["records"]
                .as_array()
                .ok_or("Invalid list")?
                .iter()
                .map(|s| json!({"name":s["any"]["name"],"id":s["id"]}))
                .collect(),
        ));
    }
    if op == "read" {
        let id = request["id"]
            .as_str()
            .filter(|s| segment(s))
            .ok_or("Invalid page")?;
        return Ok(get(&path(id))?["content"].clone());
    }
    let text = request["text"]
        .as_str()
        .filter(|s| s.len() <= 1_000_000)
        .ok_or("Text must fit in 1 MB")?;
    let (name, summary) = match op {
        "import" | "concept" if !text.trim().is_empty() => (
            request["name"]
                .as_str()
                .filter(|s| !s.trim().is_empty() && s.len() < 512)
                .ok_or("Enter a title")?,
            if op == "concept" {
                "Lemmahop concept"
            } else {
                "Lemmahop course material"
            }
            .to_string(),
        ),
        _ => return Err("Invalid material".into()),
    };
    let created = outline::file(&call, space, &request, Some((name, &summary)))?;
    let id = created["objectId"]
        .as_str()
        .filter(|s| segment(s))
        .ok_or("Missing page ID")?;
    call("PUT", &path(id), json!({"content":text}))
        .map_err(|e| format!("Created empty page {id}. {e}"))?;
    let page = get(&path(id))?;
    if page["content"].as_str().unwrap_or("").trim().is_empty() {
        return Err(format!("Check empty page {id}"));
    }
    Ok(json!(id))
}

#[test]
#[ignore = "writes to a local Any fixture"]
fn round_trip() {
    let mut r = any(json!({"op":"connect","port":21461})).unwrap();
    assert_eq!(
        r["network"],
        "N9DU6hLkTAbvcpji3TCKPPd3UQWKGyzUxGmgJEyvhByqAjfD"
    );
    r["port"] = json!(21461);
    r["space"] = json!(std::env::var("LEMMAHOP_SPACE").unwrap());
    r["text"] = json!("Test");
    r["op"] = json!("import");
    r["courseId"] = json!("fixture");
    r["courseName"] = json!("Machine learning");
    r["name"] = json!("Sample notes");
    let id = any(r.clone()).unwrap();
    r["op"] = json!("list");
    assert!(any(r.clone())
        .unwrap()
        .as_array()
        .unwrap()
        .iter()
        .any(|x| x["id"] == id));
    r["op"] = json!("read");
    r["id"] = id;
    assert_eq!(any(r.clone()).unwrap().as_str().unwrap().trim(), "Test");
    r["op"] = json!("concept");
    r["id"] = any(r.clone()).unwrap();
    r["op"] = json!("read");
    assert_eq!(any(r.clone()).unwrap().as_str().unwrap().trim(), "Test");
    let base = format!(
        "http://127.0.0.1:21461/v1/spaces/{}/objects",
        r["space"].as_str().unwrap()
    );
    let legacy = |desc: &str| -> Value {
        ureq::post(&base).send_json(json!({"type":"page","initialProperties":{"any":{"name":"Old page","description":desc}}})).unwrap().into_json::<Value>().unwrap()["objectId"].take()
    };
    r["op"] = json!("organize");
    r["ids"] = json!([
        r["id"],
        legacy("Lemmahop course material"),
        legacy("Unrelated")
    ]);
    assert_eq!(any(r.clone()).unwrap(), json!(1));
    assert_eq!(any(r.clone()).unwrap(), json!(0));
    r["account"] = json!("other");
    assert!(any(r).is_err());
}

#[test]
#[ignore = "asks a running Any: LEMMAHOP_PORT and LEMMAHOP_SPACE"]
fn sync_state() {
    let port: u64 = std::env::var("LEMMAHOP_PORT").unwrap().parse().unwrap();
    let mut r = any(json!({"op":"connect","port":port})).unwrap();
    r["port"] = json!(port);
    r["space"] = json!(std::env::var("LEMMAHOP_SPACE").unwrap());
    r["op"] = json!("status");
    let state = any(r).unwrap();
    println!("{state}");
    assert!(STATES.contains(&state.as_str().unwrap()));
}

#[test]
#[ignore = "creates a new space on the local fixture"]
fn progress_versions() {
    let mut r = any(json!({"op":"connect","port":21461})).unwrap();
    assert_eq!(
        r["network"],
        "N9DU6hLkTAbvcpji3TCKPPd3UQWKGyzUxGmgJEyvhByqAjfD"
    );
    r["port"] = json!(21461);
    r["op"] = json!("create");
    r["name"] = json!("Checkpoint test");
    r["space"] = any(r.clone()).unwrap()["id"].clone();
    // This network is not there, so nobody else can have made the place for courses.
    ureq::post("http://127.0.0.1:21461/v1/spaces")
        .send_json(json!({"name":"Private","anySpaceType":records::USE}))
        .unwrap();
    r["device"] = json!("d1");
    r["op"] = json!("resume");
    assert!(any(r.clone()).unwrap()["version"].is_null());
    r["op"] = json!("checkpoint");
    r["progress"] = json!({
        "step":1, "score":1, "missed":false, "k":3,
        "courses":[{
            "id":"chance", "name":"Chances", "pages":[],
            "areas":[{"source":"branch","parent":"chance-1-4","lessons":[{
                "id":"demo", "name":"Example", "place":"Garden", "asset":"grove"
            }]}],
            "started":["demo"], "done":["chance-1-1"], "scenery":{"demo":"library"},
            "owls":{"cards":{"chance-1-1":{"interval":2,"due":1000}}}
        }],
        "saves":{"a1b2c3d4":7},
        "pace":{"days":3,"minutes":15,"time":1000},
        "reviews":[{"question":"Why?","level":1,"due":1000,"topic":"Iris"}]
    });
    r["progress"]["courses"][0]["semester"] = json!("Evidence and likelihood ".repeat(60000));
    r["note"] = json!("");
    assert!(any(r.clone()).unwrap()["version"].is_null());
    r["note"] = json!("Iris notes");
    let saved = any(r.clone()).unwrap();
    assert!(saved["version"].is_string());
    assert!(any(r.clone()).is_err());
    r["op"] = json!("resume");
    assert!(any(r.clone()).unwrap()["progress"].is_null());
    r["device"] = json!("d2");
    let restored = any(r.clone()).unwrap();
    assert_eq!(restored["version"], saved["version"]);
    assert_eq!(restored["note"], "Iris notes");
    assert_eq!(restored["progress"], r["progress"]);
    use base64::{engine::general_purpose::STANDARD, Engine};
    r["op"] = json!("attach");
    r["png"] = json!(STANDARD.encode(include_bytes!("../../src-tauri/icons/icon.png")));
    let url = any(r.clone()).unwrap();
    r["file"] = json!(url.as_str().unwrap().rsplit('/').next().unwrap());
    r["op"] = json!("image");
    assert!(any(r.clone())
        .unwrap()
        .as_str()
        .unwrap()
        .ends_with(r["png"].as_str().unwrap()));
}

#[test]
#[ignore = "creates legacy pages in a disposable local Any space"]
fn migrate_pre_outline_library() {
    let mut r = any(json!({"op":"connect","port":21461})).unwrap();
    assert_eq!(
        r["network"],
        "N9DU6hLkTAbvcpji3TCKPPd3UQWKGyzUxGmgJEyvhByqAjfD"
    );
    r["port"] = json!(21461);
    r["op"] = json!("create");
    r["name"] = json!("Pre-outline library");
    r["space"] = any(r.clone()).unwrap()["id"].clone();
    let base = format!(
        "http://127.0.0.1:21461/v1/spaces/{}",
        r["space"].as_str().unwrap()
    );
    let legacy = |name: &str, desc: &str| -> Value {
        ureq::post(&format!("{base}/objects"))
            .send_json(
                json!({"type":"page","initialProperties":{"any":{"name":name,"description":desc}}}),
            )
            .unwrap()
            .into_json::<Value>()
            .unwrap()["objectId"]
            .take()
    };
    let source = legacy("Lecture", "Lemmahop course material");
    let concept = legacy("Bayes", "Lemmahop concept");
    let note = legacy("Field notes", "");
    let body = format!(
        "{base}/objects/{}/editor/editor_blocks/markdown",
        note.as_str().unwrap()
    );
    ureq::put(&body)
        .send_json(json!({"content":"Original field notes"}))
        .unwrap();
    let orphan = legacy("Old import", "Lemmahop course material");
    let unrelated = legacy("Untitled", "");
    let progress = json!({"step":0,"k":1,"score":0,"missed":false,"courses":[
        {"id":"a","name":"Chances","pages":[{"id":source}]},
        {"id":"b","name":"Statistics","conceptPages":{"bayes":concept}}
    ]});
    ureq::patch(&format!("{base}/settings"))
        .send_json(json!({"set":{"lemmahopIrisV1":progress.to_string(),"lemmahopIrisNoteV1":note}}))
        .unwrap();
    r["op"] = json!("migrateOutline");
    assert_eq!(any(r.clone()).unwrap(), json!(4));
    assert_eq!(any(r.clone()).unwrap(), json!(0));
    let setup: Value = ureq::post("http://127.0.0.1:21461/v1/catalog/wiki/setup")
        .send_json(json!({"spaceId":r["space"]}))
        .unwrap()
        .into_json()
        .unwrap();
    let wiki = setup["bundles"]
        .as_array()
        .unwrap()
        .iter()
        .find(|b| b["id"] == "system:wiki/v1")
        .unwrap();
    let row = |id: &Value| -> Value {
        ureq::post(&format!("{base}/objects/query"))
            .send_json(json!({"filter":{"id":id}}))
            .unwrap()
            .into_json::<Value>()
            .unwrap()["records"][0]
            .take()
    };
    let parent = |id: &Value| {
        row(id)[wiki["collectionId"].as_str().unwrap()]
            [wiki["properties"]["parentId"].as_str().unwrap()]
        .clone()
    };
    for (id, group, title) in [
        (source, "Sources", "Chances"),
        (concept, "Concepts", "Statistics"),
        (note, "Notes", "All courses"),
        (orphan, "Sources", "Unsorted"),
    ] {
        let folder = parent(&id);
        assert_eq!(row(&folder)["any"]["name"], group);
        assert_eq!(row(&parent(&folder))["any"]["name"], title);
    }
    assert!(parent(&unrelated).is_null());
    r["op"] = json!("resume");
    r["device"] = json!("d1");
    let resumed = any(r).unwrap();
    assert_eq!(resumed["progress"], progress);
    assert_eq!(
        resumed["note"].as_str().unwrap().trim(),
        "Original field notes"
    );
}
