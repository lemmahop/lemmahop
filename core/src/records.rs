//! What a learner does, one record at a time, in a private space that only Lemmahop uses.
//! Every device of the account has the same records, and Any brings them together by itself.
//! What somebody is typing also goes straight to the other devices, without being stored.
use crate::{live, segment, Reply};
use serde_json::{json, Value};
use std::sync::{
    atomic::{AtomicU64, Ordering},
    mpsc, Mutex,
};
use std::time::Duration;

// The ID and the fields can never change. Something different needs another ID.
const BUNDLE: &str = "lemmahop.learning/v1";
const DATASET: &str = "lessons";
const TYPING: &str = "lemmahop.typing";
// Any limits an event to 64 KiB, with its envelope.
const MESSAGE: usize = 60_000;

// Only the last lesson that was opened counts.
static TURN: AtomicU64 = AtomicU64::new(0);
// Where the records of an account are: server, account, space, object.
static HOME: Mutex<Option<[String; 4]>> = Mutex::new(None);
// What the account uses this space for. Nobody but the account sees it.
pub(crate) const USE: &str = "lemmahop";

pub fn stop() {
    TURN.fetch_add(1, Ordering::SeqCst);
}

fn text<'a>(v: &'a Value, what: &str) -> Result<&'a str, String> {
    v.as_str()
        .filter(|s| segment(s) && s.len() <= 128)
        .ok_or_else(|| format!("Invalid {what}"))
}

type Call<'a> = &'a dyn Fn(&str, &str, Value) -> Reply;

/// The space of the records in the list of spaces. Two devices may have made one each before
/// they knew of each other. Then all of them choose the same.
pub(crate) fn own(spaces: &Value) -> Option<&str> {
    let made = |s: &Value| {
        let text = |key: &str| s[key].as_str().unwrap_or_default().to_owned();
        (text("createdAt"), text("id"))
    };
    spaces["spaces"]
        .as_array()?
        .iter()
        .filter(|s| s["status"] == "active" && s["anySpaceType"] == USE)
        .min_by_key(|s| made(s))?["id"]
        .as_str()
        .filter(|id| segment(id))
}

// Not in the space where Any keeps the list of spaces, because every device has to load all
// of that, with its history, before anything works.
pub(crate) fn private(call: Call) -> Result<String, String> {
    let spaces = call("GET", "spaces", Value::Null)?;
    Ok(match own(&spaces) {
        Some(id) => id.to_owned(),
        None => {
            // Another device may have made it already. The list of this one says so only
            // after it has been synced.
            let list = call("GET", "account", Value::Null)?["techSpaceId"].take();
            let list = text(&list, "list of spaces")?;
            let state = call("GET", &format!("spaces/{list}/sync-status"), Value::Null)?;
            if state["state"] != "synced" {
                return Err("Waiting for the first sync".into());
            }
            let made = call(
                "POST",
                "spaces",
                json!({"name":"Lemmahop · private","anySpaceType":USE,
                    "description":"Where you are in your lessons. Lemmahop needs this space. Do not share it."}),
            )?;
            text(&made["id"], "space")?.to_owned()
        }
    })
}

fn home(call: Call, server: &str, account: &str) -> Result<(String, String), String> {
    let space = private(call)?;
    if let Some([s, a, known, root]) = &*HOME.lock().unwrap() {
        if s == server && a == account && *known == space {
            return Ok((space, root.clone()));
        }
    }
    // Two devices that do this at the same time get the same object.
    let field = |key: &str| json!({"key":key,"kind":"string","mutableBy":"any"});
    let made = call(
        "POST",
        &format!("spaces/{space}/bundles"),
        json!({"id":BUNDLE,"name":"Lemmahop","derived":true,"hidden":true,"parts":[{
            "key":"learning","name":"Learning","datasets":[{
                "key":DATASET,"idRule":"user","deleteBy":"none",
                "fields":[field("about"),field("data")]}]}]}),
    )?;
    let root = text(&made["bundle"]["rootId"], "place for records")?.to_owned();
    *HOME.lock().unwrap() = Some([
        server.to_owned(),
        account.to_owned(),
        space.clone(),
        root.clone(),
    ]);
    Ok((space, root))
}

pub(crate) fn run(op: &str, request: &Value, call: Call, server: &str, account: &str) -> Reply {
    let about = text(&request["about"], "lesson")?;
    if op == "typing" {
        let data = json!({"from":text(&request["device"], "device")?,"text":request["data"]});
        if data.to_string().len() > MESSAGE {
            return Err("Too long to send while typing".into());
        }
        return call(
            "POST",
            "events",
            json!({"type":TYPING,"scope":"account","target":about,"data":data}),
        );
    }
    let (space, root) = home(call, server, account)?;
    let dataset = format!("{root}_{DATASET}");
    if op == "records" {
        let found = call(
            "POST",
            &format!("spaces/{space}/query"),
            json!({"objectId":root,"dataset":dataset,"filter":{"about":about},"sort":["id"],"limit":1000}),
        )?;
        let rows = found["records"].as_array().ok_or("Invalid records")?;
        let rows: Value = rows
            .iter()
            .map(|r| json!({"id":r["id"],"data":r["data"]}))
            .collect();
        return Ok(json!({"home":space,"records":rows}));
    }
    let rows = request["records"]
        .as_array()
        .filter(|r| !r.is_empty() && r.len() <= 500)
        .ok_or("Nothing to save")?;
    let rows = rows
        .iter()
        .map(|r| {
            let data = r["data"]
                .as_str()
                .filter(|s| s.len() <= 200_000)
                .ok_or("This record is too large")?;
            Ok(json!({"id":text(&r["id"], "record")?,"fields":{"about":about,"data":data}}))
        })
        .collect::<Result<Vec<_>, String>>()?;
    let saved = call(
        "POST",
        &format!("spaces/{space}/upsert"),
        json!({"objectId":root,"dataset":dataset,"records":rows}),
    )?;
    match saved["rejections"].as_array().and_then(|r| r.first()) {
        Some(r) => Err(format!(
            "Any did not take a record: {}",
            r["code"].as_str().unwrap_or("unknown")
        )),
        // Whoever has sent something to another space sends it again.
        None => Ok(json!({"home":space})),
    }
}

/// Reports what happens to a lesson on any device of the account: `null` when records have
/// changed, also once at the beginning, and what is being typed as `{from, text}`. Returns
/// when Any has closed one of the two connections.
pub fn watch(request: &Value, mut told: impl FnMut(Value)) -> Result<(), String> {
    let turn = TURN.fetch_add(1, Ordering::SeqCst) + 1;
    let mut ask = request.clone();
    ask["op"] = json!("records");
    // Checks the account, and there is a place for the records afterwards.
    let space = text(&crate::any(ask)?["home"], "space")?.to_owned();
    let about = text(&request["about"], "lesson")?.to_owned();
    let (server, account) = (
        format!("http://127.0.0.1:{}/v1", request["port"]),
        request["account"].as_str().unwrap_or_default().to_owned(),
    );
    let root = match &*HOME.lock().unwrap() {
        Some([s, a, known, root]) if *s == server && *a == account && *known == space => {
            root.clone()
        }
        _ => return Err("The records have moved".into()),
    };
    let (tell, news) = mpsc::channel();
    let wanted = move || TURN.load(Ordering::SeqCst) == turn;
    let agent = live::agent();
    let changes = agent
        .post(&format!("{server}/spaces/{space}/query/subscribe"))
        .send_json(
            json!({"objectId":root,"dataset":format!("{root}_{DATASET}"),
            "filter":{"about":about},"sort":["id"],"limit":1000,"projection":{"id":1}}),
        )
        .map_err(|_| "Any does not report changes")?;
    let typing = agent
        .get(&format!("{server}/events/subscribe"))
        .query("scope", "account")
        .query("type", TYPING)
        .query("target", &about)
        .call();
    let end = tell.clone();
    let row = tell.clone();
    std::thread::spawn(move || {
        let _ = live::frames(changes.into_reader(), wanted, |event, _| {
            if matches!(event, "ready" | "changes") {
                let _ = row.send(Some(Value::Null));
            }
        });
        let _ = end.send(None);
    });
    // Without it the records still arrive, only not letter by letter.
    if let Ok(typing) = typing {
        std::thread::spawn(move || {
            let _ = live::frames(typing.into_reader(), wanted, |event, data| {
                if event != "event" {
                    return;
                }
                let Ok(mut e) = serde_json::from_str::<Value>(data) else {
                    return;
                };
                if e["sender"]["self"] == true {
                    let _ = tell.send(Some(e["data"].take()));
                }
            });
            let _ = tell.send(None);
        });
    }
    // Whoever no longer listens is let go soon, not only with the next sign of life.
    while wanted() {
        match news.recv_timeout(Duration::from_millis(500)) {
            Ok(Some(what)) => told(what),
            Ok(None) | Err(mpsc::RecvTimeoutError::Disconnected) => break,
            Err(mpsc::RecvTimeoutError::Timeout) => {}
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::RefCell;

    fn with(
        op: &str,
        request: Value,
        reply: impl Fn(&str) -> Reply,
        account: &str,
    ) -> (Reply, Vec<(String, Value)>) {
        let seen = RefCell::new(vec![]);
        let call = |_: &str, path: &str, data: Value| {
            seen.borrow_mut().push((path.to_owned(), data));
            reply(path)
        };
        let end = run(op, &request, &call, "server", account);
        (end, seen.into_inner())
    }
    fn row(id: &str, time: &str) -> Value {
        json!({"id":id,"status":"active","anySpaceType":USE,"createdAt":time})
    }
    fn any(path: &str) -> Reply {
        Ok(match path {
            "spaces" => {
                json!({"spaces":[{"id":"study","status":"active"},row("own.1", "2026-01-01")]})
            }
            "spaces/own.1/bundles" => json!({"bundle":{"rootId":"root"}}),
            "spaces/own.1/query" => {
                json!({"records":[{"id":"a","data":"{}","about":"l","_ver":{}}]})
            }
            _ => json!({"rejections":[]}),
        })
    }
    fn paths(seen: &[(String, Value)]) -> Vec<&str> {
        seen.iter().map(|(p, _)| p.as_str()).collect()
    }

    // One test, because the place of the records is remembered for the whole process.
    #[test]
    fn records_go_into_the_private_space() {
        let one = json!({"about":"l","records":[{"id":"a","data":"{}"}]});
        let (end, seen) = with("record", one.clone(), any, "one");
        assert_eq!(end, Ok(json!({"home":"own.1"})));
        assert_eq!(
            paths(&seen),
            ["spaces", "spaces/own.1/bundles", "spaces/own.1/upsert"]
        );
        assert_eq!(seen[2].1["dataset"], "root_lessons");
        assert_eq!(
            seen[2].1["records"],
            json!([{"id":"a","fields":{"about":"l","data":"{}"}}])
        );
        // The place is known now, but another account has its own.
        assert_eq!(with("record", one.clone(), any, "one").1.len(), 2);
        assert_eq!(with("record", one.clone(), any, "two").1.len(), 3);
        let (rows, seen) = with("records", json!({"about":"l"}), any, "two");
        assert_eq!(
            rows,
            Ok(json!({"home":"own.1","records":[{"id":"a","data":"{}"}]}))
        );
        assert_eq!(seen[1].1["filter"], json!({"about":"l"}));
        // Nothing is lost without a word.
        let refuse = |p: &str| {
            if p.ends_with("upsert") {
                Ok(json!({"rejections":[{"code":"upsert.rejected"}]}))
            } else {
                any(p)
            }
        };
        assert!(with("record", one.clone(), refuse, "two")
            .0
            .unwrap_err()
            .contains("upsert.rejected"));
        // There is none yet. It is made once this device knows what the others have.
        let none = |state: &'static str| {
            move |p: &str| {
                Ok(match p {
                    "spaces" => json!({"spaces":[],"id":"own.1"}),
                    "account" => json!({"techSpaceId":"list"}),
                    "spaces/list/sync-status" => json!({"state":state}),
                    _ => return any(p),
                })
            }
        };
        for state in ["offline", "unknown", "plan_required"] {
            let (end, seen) = with("record", one.clone(), none(state), "three");
            assert!(end.is_err());
            assert_eq!(
                paths(&seen),
                ["spaces", "account", "spaces/list/sync-status"]
            );
        }
        let (end, seen) = with("record", one, none("synced"), "three");
        assert_eq!(end, Ok(json!({"home":"own.1"})));
        assert_eq!(seen[3].1["anySpaceType"], USE);
        let bad = json!({"about":"l","records":[{"id":"a/b","data":""}]});
        assert!(with("record", bad, any, "four").0.is_err());
    }
    #[test]
    fn every_device_chooses_the_same_space() {
        let mut gone = row("a", "2025-01-01");
        gone["status"] = json!("deleted");
        let mut list = vec![
            gone,
            row("z", "2026-01-01"),
            row("c", "2026-01-02"),
            row("d", "2026-01-01"),
            json!({"id":"b","status":"active","createdAt":"2024-01-01"}),
        ];
        assert_eq!(own(&json!({"spaces":list})), Some("d"));
        list.reverse();
        assert_eq!(own(&json!({"spaces":list})), Some("d"));
        assert_eq!(own(&json!({"spaces":[]})), None);
    }
    #[test]
    fn typing_is_sent_and_not_stored() {
        let ask = json!({"about":"l","device":"d","data":{"text":"half"}});
        let (end, seen) = with("typing", ask, any, "three");
        assert!(end.is_ok());
        assert_eq!(seen.len(), 1);
        assert_eq!(seen[0].0, "events");
        assert_eq!(seen[0].1["scope"], "account");
        assert_eq!(
            seen[0].1["data"],
            json!({"from":"d","text":{"text":"half"}})
        );
        let long = json!({"about":"l","device":"d","data":"a".repeat(MESSAGE)});
        let (end, seen) = with("typing", long, any, "three");
        assert!(end.is_err() && seen.is_empty());
    }
    #[test]
    fn names_cannot_leave_their_place() {
        for about in [
            json!("../x"),
            json!(""),
            Value::Null,
            json!("a b"),
            json!("x".repeat(129)),
        ] {
            assert!(with("records", json!({"about":about}), any, "four")
                .0
                .is_err());
        }
    }
    #[test]
    #[ignore = "asks two running Any of one account: LEMMAHOP_PORT, LEMMAHOP_OTHER"]
    fn another_device_is_there_at_once() {
        let port = |name: &str| std::env::var(name).unwrap().parse::<u64>().unwrap();
        let ask = |port: u64| {
            let mut r = crate::any(json!({"op":"connect","port":port})).unwrap();
            r["port"] = json!(port);
            r["space"] = json!("unused");
            r["about"] = json!("lesson-1");
            r
        };
        let (mut here, there) = (ask(port("LEMMAHOP_PORT")), ask(port("LEMMAHOP_OTHER")));
        let (tell, told) = mpsc::channel();
        let far = there.clone();
        let listening = std::thread::spawn(move || {
            watch(&far, |v| {
                let _ = tell.send(v);
            })
        });
        let wait = Duration::from_secs(10);
        assert_eq!(told.recv_timeout(wait), Ok(Value::Null));
        std::thread::sleep(Duration::from_millis(1500));
        while told.try_recv().is_ok() {}
        let start = std::time::Instant::now();
        here["op"] = json!("typing");
        here["device"] = json!("d");
        here["data"] = json!("half an ans");
        crate::any(here.clone()).unwrap();
        assert_eq!(
            told.recv_timeout(wait),
            Ok(json!({"from":"d","text":"half an ans"}))
        );
        println!("typing after {:?}", start.elapsed());
        let start = std::time::Instant::now();
        here["op"] = json!("record");
        here["records"] = json!([{"id":"a1","data":"{\"n\":1}"}]);
        crate::any(here).unwrap();
        assert_eq!(told.recv_timeout(wait), Ok(Value::Null));
        println!("record after {:?}", start.elapsed());
        let mut read = there;
        read["op"] = json!("records");
        assert_eq!(
            crate::any(read).map(|mut r| r["records"].take()),
            Ok(json!([{"id":"a1","data":"{\"n\":1}"}]))
        );
        stop();
        assert_eq!(listening.join().unwrap(), Ok(()));
    }
}
