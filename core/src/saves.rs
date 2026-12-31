//! Courses and progress of every device, each in rows of its own, in the private space of
//! Lemmahop. A device only ever writes its own rows, so two of them never overwrite each
//! other, and it only writes the parts that have changed. Any keeps the history of all
//! that was ever written, so a whole copy for every answer would grow without end.
use crate::{live, records, segment, storage, Reply};
use serde_json::{json, Map, Value};
use sha2::{Digest, Sha256};
use std::{
    collections::{BTreeMap, BTreeSet},
    sync::Mutex,
};

// The ID and the fields can never change. Something different needs another ID.
const BUNDLE: &str = "lemmahop.courses/v1";
const DATASET: &str = "saves";
// From this size on something is a part of its own, in bytes of JSON.
const PART: usize = 16_000;
// Any takes 1 MB per request.
const PIECE: usize = 512_000;
const BATCH: usize = 900_000;
const PAGE: usize = 200;

type Call<'a> = &'a dyn Fn(&str, &str, Value) -> Reply;
/// Where a part belongs in the whole, what it is, and the rows that have it.
type Index = BTreeMap<String, (String, Vec<usize>)>;

// Where the rows of an account are: server, account, space, object.
static HOME: Mutex<Option<[String; 4]>> = Mutex::new(None);

pub(crate) struct Place {
    pub(crate) space: String,
    pub(crate) root: String,
}

/// The place for whoever has no connection of their own.
pub(crate) fn of(request: &Value) -> Result<Place, String> {
    let mut ask = request.clone();
    ask["op"] = json!("place");
    let (space, root) = serde_json::from_value(crate::any(ask)?).map_err(|_| "Invalid place")?;
    Ok(Place { space, root })
}

pub(crate) fn place(call: Call, server: &str, account: &str) -> Result<Place, String> {
    let space = records::private(call)?;
    if let Some([s, a, known, root]) = &*HOME.lock().unwrap() {
        if s == server && a == account && *known == space {
            return Ok(Place {
                space,
                root: root.clone(),
            });
        }
    }
    // Two devices that do this at the same time get the same object.
    let field = |key: &str| json!({"key":key,"kind":"string","mutableBy":"any"});
    let made = call(
        "POST",
        &format!("spaces/{space}/bundles"),
        json!({"id":BUNDLE,"name":"Lemmahop courses","derived":true,"hidden":true,"parts":[{
            "key":"courses","name":"Courses","datasets":[{
                "key":DATASET,"idRule":"user","deleteBy":"none","skipHistory":true,
                "fields":[field("about"),field("data")]}]}]}),
    )?;
    let root = made["bundle"]["rootId"]
        .as_str()
        .filter(|s| segment(s))
        .ok_or("Invalid place for courses")?
        .to_owned();
    *HOME.lock().unwrap() = Some([
        server.to_owned(),
        account.to_owned(),
        space.clone(),
        root.clone(),
    ]);
    Ok(Place { space, root })
}

fn digest(s: &str) -> String {
    format!("{:x}", Sha256::digest(s.as_bytes()))[..24].to_owned()
}
fn device(v: &Value) -> Result<&str, String> {
    v.as_str()
        .filter(|s| segment(s) && s.len() <= 32)
        .ok_or("Invalid device".into())
}
/// Whether the counts of one save include all of another.
fn contains(all: &Value, part: &Value) -> bool {
    part.as_object().is_none_or(|p| {
        p.iter()
            .all(|(id, n)| all[id].as_u64().unwrap_or(0) >= n.as_u64().unwrap_or(0))
    })
}

// Takes everything large out of a value and leaves nothing in its place.
fn split(value: &mut Value, at: &str, parts: &mut BTreeMap<String, String>) {
    let mut each = |key: &str, child: &mut Value| {
        if child.to_string().len() >= PART {
            let at = format!("{at}/{}", key.replace('~', "~0").replace('/', "~1"));
            split(child, &at, parts);
            *child = Value::Null;
        }
    };
    match value {
        Value::Object(o) => o.iter_mut().for_each(|(k, v)| each(k, v)),
        Value::Array(a) => a
            .iter_mut()
            .enumerate()
            .for_each(|(i, v)| each(&i.to_string(), v)),
        _ => {}
    }
    parts.insert(at.to_owned(), value.to_string());
}
// What contains something comes before it, because its name is shorter.
fn join(parts: BTreeMap<String, Value>) -> Option<Value> {
    let mut whole = Value::Null;
    for (at, value) in parts {
        *whole.pointer_mut(&at)? = value;
    }
    Some(whole)
}

impl Place {
    fn dataset(&self) -> String {
        format!("{}_{DATASET}", self.root)
    }
    fn rows(&self, call: Call, about: &str) -> Result<BTreeMap<String, String>, String> {
        let mut all = BTreeMap::new();
        for page in 0.. {
            let found = call(
                "POST",
                &format!("spaces/{}/query", self.space),
                json!({"objectId":self.root,"dataset":self.dataset(),"filter":{"about":about},
                    "sort":["id"],"limit":PAGE,"offset":page * PAGE}),
            )?;
            let rows = found["records"].as_array().ok_or("Invalid saves")?;
            for r in rows {
                if let (Some(id), Some(data)) = (r["id"].as_str(), r["data"].as_str()) {
                    all.insert(id.to_owned(), data.to_owned());
                }
            }
            if rows.len() < PAGE {
                break;
            }
        }
        Ok(all)
    }
    fn write(&self, call: Call, rows: &[Value]) -> Result<(), String> {
        let saved = call(
            "POST",
            &format!("spaces/{}/upsert", self.space),
            json!({"objectId":self.root,"dataset":self.dataset(),"records":rows}),
        )?;
        match saved["rejections"].as_array().and_then(|r| r.first()) {
            Some(r) => Err(format!(
                "Any did not take a save: {}",
                r["code"].as_str().unwrap_or("unknown")
            )),
            None => Ok(()),
        }
    }
    /// The latest save of every device: which saves it contains, and where its parts are.
    fn heads(&self, call: Call, study: &str) -> Result<BTreeMap<String, (Value, Index)>, String> {
        Ok(self
            .rows(call, study)?
            .into_iter()
            .filter_map(|(id, data)| {
                let mut head = storage::decode(&data).ok()?;
                let index = serde_json::from_value(head["parts"].take()).ok()?;
                Some((
                    id.split('.').next()?.to_owned(),
                    (head["saves"].take(), index),
                ))
            })
            .collect())
    }
    // Nothing if not all of it has arrived yet.
    fn whole(
        &self,
        call: Call,
        study: &str,
        from: &str,
        index: &Index,
    ) -> Result<Option<Value>, String> {
        let rows = self.rows(call, &format!("{study}/{from}"))?;
        let mut parts = BTreeMap::new();
        for (at, (hash, slots)) in index {
            let packed: Option<String> = slots
                .iter()
                .map(|n| rows.get(&row(study, from, *n)).map(String::as_str))
                .collect();
            let Some(value) = packed.and_then(|p| storage::decode(&p).ok()) else {
                return Ok(None);
            };
            if digest(&value.to_string()) != *hash {
                return Ok(None);
            }
            parts.insert(at.clone(), value);
        }
        Ok(join(parts))
    }
    /// The progress of another device that the one who asks does not have yet, if there is
    /// any, and whether somebody has everything that they have.
    pub(crate) fn news(
        &self,
        call: Call,
        study: &str,
        own: &str,
        saves: &Value,
    ) -> Result<(Value, bool), String> {
        let mut heads: Vec<_> = self.heads(call, study)?.into_iter().collect();
        let kept = heads.iter().any(|(_, (theirs, _))| contains(theirs, saves));
        // Whoever has seen most first. That often includes the others.
        heads.sort_by_key(|(_, (theirs, _))| {
            std::cmp::Reverse(
                theirs
                    .as_object()
                    .map_or(0, |s| s.values().filter_map(Value::as_u64).sum::<u64>()),
            )
        });
        for (from, (theirs, index)) in heads {
            if from == own || contains(saves, &theirs) {
                continue;
            }
            if let Some(mut progress) = self.whole(call, study, &from, &index)? {
                progress["saves"] = theirs;
                return Ok((progress, kept));
            }
        }
        Ok((Value::Null, kept))
    }
    /// Saves what this device has. The save before stays whole until the new one is.
    pub(crate) fn save(
        &self,
        call: Call,
        study: &str,
        own: &str,
        mut progress: Value,
    ) -> Result<(), String> {
        let saves = progress
            .as_object_mut()
            .and_then(|p| p.remove("saves"))
            .filter(|s| s.as_object().is_some_and(|s| !s.is_empty()))
            .ok_or("Missing count of saves")?;
        let before = self
            .heads(call, study)?
            .remove(own)
            .map(|(_, index)| index)
            .unwrap_or_default();
        let known: BTreeMap<&String, &Vec<usize>> =
            before.values().map(|(hash, slots)| (hash, slots)).collect();
        let used: BTreeSet<usize> = before.values().flat_map(|(_, s)| s.clone()).collect();
        let mut free = (0..).filter(|n| !used.contains(n));
        let about = format!("{study}/{own}");
        let line = |n: usize, data: &str| json!({"id":row(study, own, n),"fields":{"about":about,"data":data}});
        let mut parts = BTreeMap::new();
        split(&mut progress, "", &mut parts);
        let (mut index, mut rows, mut size) = (Index::new(), vec![], 0);
        let mut fresh: BTreeMap<String, Vec<usize>> = BTreeMap::new();
        for (at, text) in parts {
            let hash = digest(&text);
            // Something that only moved, or that is there twice, is not written again.
            let slots = match known.get(&hash).copied().or(fresh.get(&hash)) {
                Some(slots) => slots.clone(),
                None => {
                    let packed = storage::pack(&text)?;
                    let mut slots = vec![];
                    for piece in packed.as_bytes().chunks(PIECE) {
                        let n = free.next().unwrap();
                        slots.push(n);
                        if size + piece.len() > BATCH {
                            self.write(call, &rows)?;
                            (rows, size) = (vec![], 0);
                        }
                        size += piece.len() + 300;
                        rows.push(line(
                            n,
                            std::str::from_utf8(piece).map_err(|_| "Invalid save")?,
                        ));
                    }
                    fresh.insert(hash.clone(), slots.clone());
                    slots
                }
            };
            index.insert(at, (hash, slots));
        }
        let now: BTreeSet<usize> = index.values().flat_map(|(_, s)| s.clone()).collect();
        let head = storage::pack(&json!({"saves":saves,"parts":index}).to_string())?;
        if head.len() > PIECE {
            return Err("Workspace is too large.".into());
        }
        let gone: Vec<_> = used.difference(&now).map(|n| line(*n, "")).collect();
        if size + head.len() + gone.len() * 300 > BATCH {
            self.write(call, &rows)?;
            rows.clear();
        }
        rows.push(json!({"id":format!("{own}.{}.head", digest(study)),"fields":{"about":study,"data":head}}));
        // Nobody needs these any more once the new head is there, and that is in the same change.
        rows.extend(gone);
        self.write(call, &rows)
    }
    /// Reports every change to the saves for this space.
    pub(crate) fn listen(&self, server: &str, study: &str) -> Result<impl std::io::Read, String> {
        Ok(live::agent()
            .post(&format!("{server}/spaces/{}/query/subscribe", self.space))
            .send_json(
                json!({"objectId":self.root,"dataset":self.dataset(),"filter":{"about":study},
                "sort":["id"],"limit":1000,"projection":{"id":1}}),
            )
            .map_err(|_| "Any does not report changes")?
            .into_reader())
    }
}
fn row(study: &str, device: &str, n: usize) -> String {
    format!("{device}.{}.{n}", digest(study))
}

pub(crate) fn checked(request: &Value) -> Result<(&str, Value), String> {
    let saves: Map<String, Value> = request["saves"]
        .as_object()
        .filter(|s| s.len() <= 200)
        .cloned()
        .unwrap_or_default();
    Ok((device(&request["device"])?, json!(saves)))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::{Cell, RefCell};

    // An Any with one object, like the real one as far as it matters here.
    #[derive(Default)]
    struct Any {
        rows: RefCell<BTreeMap<String, Value>>,
        sent: Cell<usize>,
        // After how many writes the connection is gone.
        left: Cell<Option<usize>>,
    }
    impl Any {
        fn call(&self, path: &str, data: Value) -> Reply {
            assert!(data.to_string().len() < 1_000_000, "Any takes 1 MB");
            let mut rows = self.rows.borrow_mut();
            if path.ends_with("/query") {
                let (skip, n) = (
                    data["offset"].as_u64().unwrap(),
                    data["limit"].as_u64().unwrap(),
                );
                let found: Vec<_> = rows
                    .iter()
                    .filter(|(_, f)| f["about"] == data["filter"]["about"])
                    .skip(skip as usize)
                    .take(n as usize)
                    .map(|(id, f)| json!({"id":id,"data":f["data"]}))
                    .collect();
                return Ok(json!({"records":found}));
            }
            if let Some(n) = self.left.get() {
                if n == 0 {
                    return Err("offline".into());
                }
                self.left.set(Some(n - 1));
            }
            self.sent.set(self.sent.get() + data.to_string().len());
            for r in data["records"].as_array().unwrap() {
                let id = r["id"].as_str().unwrap();
                assert!(id.len() <= 128 && segment(id));
                rows.insert(id.to_owned(), r["fields"].clone());
            }
            Ok(json!({"rejections":[]}))
        }
        fn save(&self, own: &str, progress: &Value) -> Result<(), String> {
            here().save(&|_, p, d| self.call(p, d), "study.1", own, progress.clone())
        }
        fn news(&self, own: &str, saves: Value) -> (Value, bool) {
            here()
                .news(&|_, p, d| self.call(p, d), "study.1", own, &saves)
                .unwrap()
        }
        fn cost(&self, own: &str, progress: &Value) -> usize {
            self.sent.set(0);
            self.save(own, progress).unwrap();
            self.sent.get()
        }
    }
    fn here() -> Place {
        Place {
            space: "own.1".into(),
            root: "root".into(),
        }
    }
    // Text that cannot be compressed much, like a book.
    fn book(seed: usize, size: usize) -> String {
        (0..size / 24)
            .map(|i| digest(&format!("{seed} {i}")))
            .collect()
    }
    fn semester(pages: usize) -> Value {
        let pages: Vec<_> = (0..pages)
            .map(|i| json!({"id":format!("p{i}"),"text":book(i, 32_000)}))
            .collect();
        json!({"step":0,"score":0,"k":1,"missed":false,"saves":{"a":1},"courses":[
            {"id":"m/~l","name":"ML","done":[],"pages":pages},{"id":"x","done":["y"],"areas":[{"source":"s","lessons":[]}]}]})
    }

    #[test]
    fn an_answer_is_small_however_large_the_course() {
        let (any, mut p) = (Any::default(), semester(60));
        assert!(any.cost("a", &p) > 1_000_000);
        assert_eq!(any.news("b", json!({})), (p.clone(), true));
        let rows = any.rows.borrow().len();
        for n in 2..7 {
            p["saves"] = json!({"a":n});
            p["courses"][0]["done"]
                .as_array_mut()
                .unwrap()
                .push(json!(n));
            let cost = any.cost("a", &p);
            assert!(cost < 25_000, "{cost}");
        }
        assert_eq!(any.news("b", json!({"a":1})), (p.clone(), true));
        // Nor do the rows become more and more.
        assert!(any.rows.borrow().len() <= rows + 5);
        // A course that moves is not written again, and one that is deleted leaves nothing.
        p["courses"].as_array_mut().unwrap().reverse();
        assert!(any.cost("a", &p) < 25_000);
        assert_eq!(any.news("b", json!({})).0, p);
        p["courses"] = json!([]);
        any.save("a", &p).unwrap();
        assert_eq!(any.news("b", json!({})).0, p);
        let kept: usize = any
            .rows
            .borrow()
            .values()
            .map(|f| f["data"].as_str().unwrap().len())
            .sum();
        assert!(kept < 2_000, "{kept}");
    }
    #[test]
    fn devices_do_not_overwrite_each_other() {
        let any = Any::default();
        let one = |id: &str, saves: Value| json!({"step":0,"courses":[{"id":id}],"saves":saves});
        let (a, b) = (one("a", json!({"a":3})), one("b", json!({"b":9})));
        any.save("a", &a).unwrap();
        any.save("b", &b).unwrap();
        assert_eq!(any.news("a", json!({"a":3})), (b.clone(), true));
        assert_eq!(any.news("b", json!({"b":9})), (a.clone(), true));
        assert_eq!(any.news("c", json!({"a":3})).0, b);
        // Whoever has both has no news. That nobody else has both is worth a save.
        assert_eq!(any.news("c", json!({"a":3,"b":9})), (Value::Null, false));
        any.save("c", &one("ab", json!({"a":3,"b":9,"c":1})))
            .unwrap();
        assert_eq!(any.news("d", json!({})).0["courses"][0]["id"], "ab");
        assert_eq!(
            any.news("d", json!({"a":3,"b":9,"c":1})),
            (Value::Null, true)
        );
    }
    #[test]
    fn a_save_that_breaks_off_leaves_the_one_before() {
        let (any, p) = (Any::default(), semester(75));
        any.save("a", &p).unwrap();
        let mut next = p.clone();
        next["saves"] = json!({"a":2});
        for page in next["courses"][0]["pages"].as_array_mut().unwrap() {
            page["text"] = json!(page["text"].as_str().unwrap().replace('a', "b"));
        }
        for writes in 0..2 {
            any.left.set(Some(writes));
            assert!(any.save("a", &next).is_err());
            assert_eq!(any.news("b", json!({})).0, p);
        }
        any.left.set(None);
        any.save("a", &next).unwrap();
        assert_eq!(any.news("b", json!({})).0, next);
        // What has not arrived whole is no news yet.
        let used = |id: &String, f: &Value| !id.ends_with(".head") && f["data"] != "";
        let one = any
            .rows
            .borrow()
            .iter()
            .find(|(id, f)| used(id, f))
            .unwrap()
            .0
            .clone();
        any.rows.borrow_mut().remove(&one);
        assert_eq!(any.news("b", json!({})), (Value::Null, true));
    }
    #[test]
    fn one_huge_text_fits_as_well() {
        let any = Any::default();
        let p = json!({"saves":{"a":1},"courses":[{"id":"c","source":book(1, 1_500_000)}]});
        any.save("a", &p).unwrap();
        assert_eq!(any.news("b", json!({})).0, p);
        assert!(any.save("a", &json!({"courses":[]})).is_err());
    }
    #[test]
    #[ignore = "writes to a local Any fixture: LEMMAHOP_PORT, and progress as JSON in LEMMAHOP_STATE"]
    fn a_real_any_keeps_it() {
        let var = |name: &str| std::env::var(name).unwrap();
        let port: u64 = var("LEMMAHOP_PORT").parse().unwrap();
        let mut r = crate::any(json!({"op":"connect","port":port})).unwrap();
        assert_eq!(
            r["network"],
            "N9DU6hLkTAbvcpji3TCKPPd3UQWKGyzUxGmgJEyvhByqAjfD"
        );
        r["port"] = json!(port);
        r["op"] = json!("create");
        r["name"] = json!("Saves");
        r["space"] = crate::any(r.clone()).unwrap()["id"].clone();
        let mut p: Value =
            serde_json::from_slice(&std::fs::read(var("LEMMAHOP_STATE")).unwrap()).unwrap();
        let ask = |op: &str, device: &str, more: Value| {
            let mut r = r.clone();
            r["op"] = json!(op);
            r["device"] = json!(device);
            r.as_object_mut()
                .unwrap()
                .extend(more.as_object().unwrap().clone());
            crate::any(r)
        };
        for n in 1..=21 {
            p["saves"] = json!({"a":n});
            p["courses"][0]["done"]
                .as_array_mut()
                .unwrap()
                .push(json!(format!("lesson-{n}")));
            let start = std::time::Instant::now();
            ask(
                "checkpoint",
                "a",
                json!({"progress":p,"note":"","version":null}),
            )
            .unwrap();
            if n < 3 || n == 21 {
                println!("SAVE {n} {:?}", start.elapsed());
                std::thread::sleep(std::time::Duration::from_secs(3));
            }
        }
        let start = std::time::Instant::now();
        let got = ask("resume", "b", json!({"saves":{}})).unwrap();
        println!("READ {:?}", start.elapsed());
        assert!(got["progress"]["courses"] == p["courses"]);
        assert_eq!(got["progress"]["saves"], json!({"a":21}));
        assert!(ask("resume", "b", json!({"saves":{"a":21}})).unwrap()["progress"].is_null());
    }
}
