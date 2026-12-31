#![cfg(all(target_os = "linux", feature = "bundled-any"))]
use lemmahop_core::{
    any,
    identity::{self, identity, stop},
};
use serde_json::json;
use std::{path::PathBuf, process::Command};

#[test]
fn managed() {
    if std::env::var_os("LH_TEST_CHILD").is_none() {
        let home = tempfile::tempdir().unwrap();
        for name in ["any", "any-linked"] {
            let dir = home.path().join(".local/share/lemmahop").join(name);
            std::fs::create_dir_all(&dir).unwrap();
            std::fs::write(dir.join("config.yaml"), include_bytes!("../lab.yaml")).unwrap();
        }
        let unavailable = Command::new(std::env::current_exe().unwrap())
            .env_clear()
            .env("HOME", home.path())
            .env("LH_TEST_CHILD", "offline")
            .env(
                "DBUS_SESSION_BUS_ADDRESS",
                "unix:path=/nonexistent/lemmahop-test-bus",
            )
            .status()
            .unwrap();
        assert!(unavailable.success());
        let mut cmd = Command::new("dbus-run-session");
        cmd.env_clear()
            .env("PATH", std::env::var_os("PATH").unwrap())
            .env("HOME", home.path())
            .env("XDG_RUNTIME_DIR", home.path())
            .env("LH_TEST_CHILD", "1");
        if let Some(libs) = std::env::var_os("LD_LIBRARY_PATH") {
            cmd.env("LD_LIBRARY_PATH", libs);
        }
        let status = cmd
            .args([
                "--",
                "sh",
                "-ec",
                r#"
 printf test-only | gnome-keyring-daemon --unlock --components=secrets
 export PATH="$HOME"
 exec "$1"
 "#,
                "sh",
            ])
            .arg(std::env::current_exe().unwrap())
            .status()
            .unwrap();
        assert!(status.success());
        return;
    }
    struct Cleanup;
    impl Drop for Cleanup {
        fn drop(&mut self) {
            stop()
        }
    }
    let _cleanup = Cleanup;
    if std::env::var("LH_TEST_CHILD").unwrap() == "offline" {
        assert!(identity("init").unwrap_err().contains("keyring"));
        assert_eq!(identity("exists").unwrap(), false);
        return;
    }
    service_credentials();
    let base = PathBuf::from(std::env::var_os("HOME").unwrap()).join(".local/share/lemmahop");
    let data = base.join("any");
    assert_eq!(
        std::fs::read(data.join("config.yaml")).unwrap(),
        include_bytes!("../lab.yaml")
    );
    assert_eq!(identity("exists").unwrap(), false);
    let phrase = identity("init").unwrap().as_str().unwrap().to_owned();
    assert_eq!(phrase.split_whitespace().count(), 12);
    let port = identity("start").unwrap();
    let mut info = any(json!({"op":"connect","port":port})).unwrap();
    let account = info["account"].as_str().unwrap().to_owned();
    let dir = data.join(&account);
    assert!(!dir.join("wallet.key").exists());
    // Crash the isolated fixture. Do not call start or sync to trigger recovery.
    let events = identity("diagnostics").unwrap();
    let pid: u32 = events
        .as_array()
        .unwrap()
        .iter()
        .rev()
        .find_map(|e| {
            e["message"]
                .as_str()?
                .strip_prefix("Started Any PID ")?
                .parse()
                .ok()
        })
        .unwrap();
    let status = std::fs::read_to_string(format!("/proc/{pid}/status")).unwrap();
    assert!(status
        .lines()
        .any(|s| s == format!("PPid:\t{}", std::process::id())));
    assert_eq!(unsafe { libc::kill(pid as i32, libc::SIGKILL) }, 0);
    let mut recovered = None;
    for _ in 0..150 {
        std::thread::sleep(std::time::Duration::from_millis(100));
        let events = identity("diagnostics").unwrap();
        if events.to_string().contains("exited unexpectedly") {
            recovered = events.as_array().unwrap().last().unwrap()["message"]
                .as_str()
                .unwrap()
                .strip_prefix("Any ready on local port ")
                .and_then(|s| s.parse::<u16>().ok());
            if recovered.is_some() {
                break;
            }
        }
    }
    let port = json!(recovered.expect("watchdog should restart the fixture"));
    assert_eq!(
        any(json!({"op":"connect","port":port})).unwrap()["account"],
        account
    );
    let device = std::fs::read(dir.join("device.key")).unwrap();
    assert_eq!(identity("custody").unwrap(), "keyring");
    info["op"] = json!("create");
    info["port"] = port;
    info["name"] = json!("Learning");
    let id = any(info.clone()).unwrap()["id"].clone();
    info["space"] = id.clone();
    // This network is not there, so nobody else can have made the place for courses.
    ureq::post(&format!("http://127.0.0.1:{}/v1/spaces", info["port"]))
        .send_json(json!({"name":"Private","anySpaceType":"lemmahop"}))
        .unwrap();
    info["device"] = json!("d1");
    info["op"] = json!("checkpoint");
    info["note"] = json!("");
    info["progress"] = json!({"saves":{"d1":1},"step":0,"score":0,"k":1,"missed":false,"courses":[{"id":"c1","name":"Calculus","pages":[],"done":[]}]});
    // A semester of generated lecture paths should survive a server restart.
    let areas: Vec<_> = (0..20).map(|i|json!({"source":format!("lecture-{i}"), "name":"Probability", "lessons":[{"name":"Prior", "body": ["Example. ".repeat(500)]}]})).collect();
    info["progress"]["courses"][0]["areas"] = json!(areas);
    // High-entropy source material stays above the HTTP limit even compressed.
    use sha2::{Digest, Sha256};
    let text: String = (0..30000u32)
        .map(|i| format!("{:x}", Sha256::digest(i.to_le_bytes())))
        .collect();
    info["progress"]["courses"][0]["source"] = json!(text);
    any(info.clone()).unwrap();
    stop();
    let port = identity("start").unwrap();
    let resumed = any(json!({"op":"connect","port":port})).unwrap();
    assert_eq!(resumed["spaces"][0]["id"], id);
    info["port"] = port;
    info["op"] = json!("resume");
    info["device"] = json!("d2");
    let saved = any(info.clone()).unwrap();
    assert!(saved["progress"] == info["progress"]);
    info["op"] = json!("checkpoint");
    info["device"] = json!("d1");
    info["version"] = saved["version"].clone();
    info["progress"]["courses"] = json!([]);
    info["progress"]["saves"] = json!({"d1":2});
    any(info.clone()).unwrap();
    info["op"] = json!("resume");
    info["device"] = json!("d2");
    assert_eq!(any(info.clone()).unwrap()["progress"], info["progress"]);
    assert!(device == std::fs::read(dir.join("device.key")).unwrap());
    stop();
    let entry =
        keyring::Entry::new("com.devsaur.lemmahop", &format!("any-account-{account}")).unwrap();
    entry.delete_credential().unwrap();
    assert!(identity("start").is_err());
    assert!(!dir.join("wallet.key").exists());
    identity::protect(phrase.clone(), false).unwrap();
    stop();
    // Exercise migration with an actual plaintext wallet and a wrong account.
    let legacy = base.join("any-linked");
    let output = Command::new(env!("LEMMAHOP_ANY_BIN"))
        .args(["init", "--data-dir"])
        .arg(&legacy)
        .output()
        .unwrap();
    assert!(output.status.success());
    let words = String::from_utf8_lossy(&output.stderr)
        .lines()
        .find(|line| line.split_whitespace().count() == 12)
        .unwrap()
        .to_owned();
    let old_port = identity("linked-start").unwrap();
    let old = any(json!({"op":"connect","port":old_port})).unwrap();
    let mut space = old.clone();
    space["op"] = json!("create");
    space["port"] = old_port;
    space["name"] = json!("Before migration");
    let space_id = any(space).unwrap()["id"].clone();
    let wallet = legacy
        .join(old["account"].as_str().unwrap())
        .join("wallet.key");
    let original = std::fs::read(&wallet).unwrap();
    assert!(identity::protect(phrase, true).is_err());
    assert!(std::fs::read(&wallet).unwrap() == original);
    identity::protect(words, true).unwrap();
    assert!(!wallet.exists());
    stop();
    let port = identity("linked-start").unwrap();
    let after = any(json!({"op":"connect","port":port})).unwrap();
    assert_eq!(after["account"], old["account"]);
    assert_eq!(after["spaces"][0]["id"], space_id);
    stop();
    let account = old["account"].as_str().unwrap();

    assert_eq!(identity("linked-exists").unwrap(), true);
    assert!(base
        .join("any-linked")
        .join(account)
        .join("device.key")
        .is_file());
    assert!(!base
        .join("any-linked")
        .join(account)
        .join("wallet.key")
        .exists());
}

fn service_credentials() {
    use std::io::{BufRead, BufReader, Read, Write};
    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let url = format!("http://{}/chat", listener.local_addr().unwrap());
    let run = |request| lemmahop_core::studio::run(request, std::path::Path::new("."));
    run(json!({"op":"saveKey","purpose":"chat","provider":"api","url":url,"key":"sample"}))
        .unwrap();
    let mut request = json!({"op":"chat","provider":"api","url":format!("{url}/other"),"useSaved":true,"model":"demo","prompt":"hello"});
    assert!(run(request.clone()).unwrap_err().contains("No saved key"));
    let server = std::thread::spawn(move || {
        let (mut stream, _) = listener.accept().unwrap();
        let mut reader = BufReader::new(&stream);
        let mut length = 0;
        let mut auth = false;
        loop {
            let mut line = String::new();
            assert!(reader.read_line(&mut line).unwrap() > 0);
            if line == "\r\n" {
                break;
            }
            let lower = line.to_lowercase();
            if let Some(size) = lower.strip_prefix("content-length: ") {
                length = size.trim().parse().unwrap()
            }
            auth |= lower.trim() == "authorization: bearer sample";
        }
        assert!(auth);
        reader.read_exact(&mut vec![0; length]).unwrap();
        let response = json!({"choices":[{"message":{"content":"ok"}}]});
        write!(
            stream,
            "HTTP/1.1 200 OK\r\nConnection: close\r\n\r\n{response}"
        )
        .unwrap();
    });
    request["url"] = json!(url);
    assert_eq!(run(request.clone()).unwrap(), "ok");
    server.join().unwrap();
    run(json!({"op":"forgetKey","purpose":"chat","provider":"api","url":url})).unwrap();
    assert!(run(request).unwrap_err().contains("No saved key"));
}
