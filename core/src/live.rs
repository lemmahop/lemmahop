//! Any says when something in a space has changed, also when another device did it. So
//! what was learned there is here at once and not only with the next look.
use serde_json::{json, Value};
use std::{
    io::{BufRead, BufReader, Read},
    sync::{
        atomic::{AtomicU64, Ordering},
        mpsc,
    },
    time::Duration,
};

// Only the last one that listens counts. The page may have been loaded again.
static TURN: AtomicU64 = AtomicU64::new(0);

pub fn stop() {
    TURN.fetch_add(1, Ordering::SeqCst);
}

/// Calls "told" once when it begins to listen, because something may have changed before,
/// and then after every change. Returns when Any has closed the connection.
pub fn watch(request: &Value, mut told: impl FnMut()) -> Result<(), String> {
    let turn = TURN.fetch_add(1, Ordering::SeqCst) + 1;
    let port = &request["port"];
    let now = crate::any(json!({"op":"connect","port":port}))?;
    if request["account"] != now["account"] || request["network"] != now["network"] {
        return Err("Identity or network changed. Reconnect in Workspace.".into());
    }
    let space = request["space"]
        .as_str()
        .filter(|s| crate::segment(s))
        .ok_or("Choose a space")?;
    let server = format!("http://127.0.0.1:{port}");
    let saves = crate::saves::of(request)?;
    let courses = saves.listen(&format!("{server}/v1"), space)?;
    let wanted = move || TURN.load(Ordering::SeqCst) == turn;
    let (tell, news) = mpsc::channel();
    let (row, space) = (tell.clone(), space.to_owned());
    std::thread::spawn(move || {
        let _ = frames(courses, wanted, |event, _| {
            if matches!(event, "ready" | "changes") {
                let _ = tell.send(true);
            }
        });
        let _ = tell.send(false);
    });
    std::thread::spawn(move || {
        let heard = || {
            let _ = row.send(true);
        };
        let _ = listen(&server, &space, heard, wanted);
        let _ = row.send(false);
    });
    // Whoever no longer listens is let go soon, not only with the next sign of life.
    while wanted() {
        match news.recv_timeout(Duration::from_millis(500)) {
            Ok(true) => told(),
            Ok(false) | Err(mpsc::RecvTimeoutError::Disconnected) => break,
            Err(mpsc::RecvTimeoutError::Timeout) => {}
        }
    }
    Ok(())
}

fn listen(
    server: &str,
    space: &str,
    mut told: impl FnMut(),
    wanted: impl Fn() -> bool,
) -> Result<(), String> {
    // Earlier versions save in the settings of this row. What changed there does not matter,
    // whoever is told reads it anyway. So only the ID is sent.
    let stream = agent()
        .post(&format!("{server}/v1/spaces/query/subscribe"))
        .send_json(json!({"filter":{"id":space},"projection":{"id":1}}))
        .map_err(|_| "Any does not report changes")?
        .into_reader();
    frames(stream, wanted, |event, _| {
        if matches!(event, "ready" | "changes") {
            told()
        }
    })
}

// Any sends a sign of life every 25 seconds.
pub(crate) fn agent() -> ureq::Agent {
    ureq::AgentBuilder::new()
        .redirects(0)
        .timeout_connect(Duration::from_secs(5))
        .timeout_read(Duration::from_secs(60))
        .build()
}

/// Reads what Any reports, each with its name and its data, until somebody ends it.
pub(crate) fn frames(
    stream: impl Read,
    wanted: impl Fn() -> bool,
    mut on: impl FnMut(&str, &str),
) -> Result<(), String> {
    let (mut event, mut data) = (String::new(), String::new());
    for line in BufReader::new(stream).lines() {
        let line = line.map_err(|_| "The connection to Any was closed")?;
        if !wanted() {
            break;
        }
        if let Some(name) = line.strip_prefix("event:") {
            event = name.trim().to_owned();
        } else if let Some(part) = line.strip_prefix("data:") {
            data.push_str(part.trim_start());
        } else if line.is_empty() && !event.is_empty() {
            if event == "closed" {
                break;
            }
            on(&event, &data);
            event.clear();
            data.clear();
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    fn heard(status: &str, body: &str, wanted: impl Fn() -> bool) -> (Result<(), String>, usize) {
        let door = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let server = format!("http://{}", door.local_addr().unwrap());
        let reply = format!("HTTP/1.1 {status}\r\nContent-Type: text/event-stream\r\nConnection: close\r\n\r\n{body}");
        let any = std::thread::spawn(move || {
            let (mut s, _) = door.accept().unwrap();
            let mut got = vec![0; 4096];
            let mut n = 0;
            while !String::from_utf8_lossy(&got[..n]).contains("projection") {
                n += s.read(&mut got[n..]).unwrap();
            }
            let _ = s.write_all(reply.as_bytes());
            String::from_utf8_lossy(&got[..n]).into_owned()
        });
        let mut n = 0;
        let end = listen(&server, "space.1", || n += 1, wanted);
        let asked = any.join().unwrap();
        assert!(asked.starts_with("POST /v1/spaces/query/subscribe "));
        assert!(asked.contains(r#""filter":{"id":"space.1"}"#), "{asked}");
        (end, n)
    }
    const NEWS: &str = "event: ready\ndata: {}\n\nevent: snapshot\ndata: {\"records\":[]}\n\n: keepalive\n\nevent: changes\ndata: [{}]\n\nevent: changes\ndata: [{}]\n\n";

    #[test]
    fn every_change_is_reported_until_any_ends() {
        let closed = format!("{NEWS}event: closed\ndata: {{}}\n\nevent: changes\ndata: []\n\n");
        assert_eq!(heard("200 OK", &closed, || true), (Ok(()), 3));
        assert_eq!(heard("200 OK", NEWS, || true), (Ok(()), 3));
    }
    #[test]
    fn nobody_is_told_who_no_longer_listens() {
        assert_eq!(heard("200 OK", NEWS, || false), (Ok(()), 0));
    }
    #[test]
    fn an_any_that_cannot_do_it_is_an_error() {
        let (end, n) = heard("404 Not Found", "{}", || true);
        assert!(end.is_err() && n == 0);
    }
    #[test]
    #[ignore = "asks a running Any: LEMMAHOP_PORT and LEMMAHOP_SPACE"]
    fn a_real_any_reports_a_save() {
        let port: u64 = std::env::var("LEMMAHOP_PORT").unwrap().parse().unwrap();
        let mut r = crate::any(json!({"op":"connect","port":port})).unwrap();
        r["port"] = json!(port);
        r["space"] = json!(std::env::var("LEMMAHOP_SPACE").unwrap());
        let (tell, told) = std::sync::mpsc::channel();
        let asked = r.clone();
        std::thread::spawn(move || {
            watch(&asked, || {
                let _ = tell.send(());
            })
        });
        let wait = Duration::from_secs(5);
        told.recv_timeout(wait).unwrap();
        r["device"] = json!("test");
        r["op"] = json!("resume");
        let version = crate::any(r.clone()).unwrap()["version"].take();
        r["op"] = json!("checkpoint");
        r["version"] = version;
        r["note"] = json!("");
        r["progress"] = json!({"step":0,"score":0,"k":1,"saves":{"test":1}});
        crate::any(r).unwrap();
        told.recv_timeout(wait).unwrap();
    }
}
