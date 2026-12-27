// Getting a tutor without a terminal and without copying a key: find the CLIs and
// who is signed in, start their own sign-in, run their official installer, or let
// OpenRouter create a key in the browser. Every step begins with a click. The direct
// sign-in with ChatGPT is in chatgpt.rs.
use crate::chatgpt::PLANS;
use crate::studio::{field, key_name, service_url};
use crate::tutor::{fail, Fail, Setup, Ticket, CANCELLED, DISK, OFFLINE, TICK, TIMEOUT};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    io::{BufRead, BufReader, Read, Write},
    net::{TcpListener, TcpStream},
    process::{Command, Stdio},
    sync::{
        atomic::{AtomicBool, Ordering},
        mpsc,
    },
    time::{Duration, Instant},
};

const LOGIN_TIME: Duration = Duration::from_secs(600);
const INSTALL_TIME: Duration = Duration::from_secs(900);
const SCRIPT_LIMIT: u64 = 1_000_000;
const INPUT: Fail = fail("input", "Lemmahop does not know this tutor.");
const MISSING: Fail = fail("missing", "The program is not installed.");
const NO_LOGIN: Fail = fail("login", "The sign-in was not finished. Try again.");
const DENIED: Fail = fail("cancelled", "OpenRouter was not connected.");
const INSTALLER: Fail = fail(
    "failed",
    "The installer did not finish. Its website shows other ways to install it.",
);

// ---- Who is here ----

/// Which CLIs are installed and who is signed in. "signed" is null when the CLI
/// does not say.
pub fn tools() -> Value {
    look(&Setup::system(), || PLANS.who())
}

fn look(setup: &Setup, plans: impl FnOnce() -> Value + Send) -> Value {
    std::thread::scope(|s| {
        let claude = s.spawn(|| account(setup, "claude"));
        let codex = s.spawn(|| account(setup, "codex"));
        let [claude, codex, plans] =
            [claude, codex, s.spawn(plans)].map(|t| t.join().unwrap_or_default());
        json!({
            "claude": claude["installed"] == true,
            "codex": codex["installed"] == true,
            "accounts": {"claude": claude, "codex": codex},
            "plans": plans,
        })
    })
}

fn account(setup: &Setup, name: &str) -> Value {
    let Some(program) = setup.find(name) else {
        return json!({"installed": false, "signed": false});
    };
    let mut cmd = setup.command(&program);
    if name == "claude" {
        cmd.args(["auth", "status", "--json"]);
    } else {
        cmd.args(["login", "status"]);
    }
    let Some((ok, text)) = short(cmd, Duration::from_secs(5)) else {
        return json!({"installed": true, "signed": null});
    };
    if name == "codex" {
        // "Logged in using ChatGPT" or "Not logged in".
        let signed = if text.to_lowercase().contains("not logged in") {
            Some(false)
        } else {
            ok.then_some(true)
        };
        return json!({"installed": true, "signed": signed});
    }
    let v: Value = serde_json::from_str(&text).unwrap_or_default();
    json!({
        "installed": true,
        "signed": v["loggedIn"].as_bool(),
        "email": v["email"].as_str(),
        "plan": v["subscriptionType"].as_str(),
    })
}

// The CLI may be replacing itself with an update right now.
pub(crate) fn start(cmd: &mut Command) -> std::io::Result<std::process::Child> {
    let mut tries = 0;
    loop {
        match cmd.spawn() {
            Err(e) if e.kind() == std::io::ErrorKind::ExecutableFileBusy && tries < 20 => {
                tries += 1;
                std::thread::sleep(TICK);
            }
            other => return other,
        }
    }
}

// Output of a quick command. None when it does not end in time.
fn short(mut cmd: Command, limit: Duration) -> Option<(bool, String)> {
    cmd.stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    let mut child = start(&mut cmd).ok()?;
    let (tx, rx) = mpsc::channel();
    for pipe in pipes(&mut child) {
        let tx = tx.clone();
        std::thread::spawn(move || {
            let mut text = String::new();
            let _ = pipe.take(100_000).read_to_string(&mut text);
            let _ = tx.send(text);
        });
    }
    drop(tx);
    let since = Instant::now();
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status,
            Ok(None) if since.elapsed() < limit => std::thread::sleep(TICK),
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                return None;
            }
        }
    };
    let mut text = String::new();
    while let Ok(part) = rx.recv_timeout(Duration::from_millis(300)) {
        text += &part;
    }
    Some((status.success(), text))
}

fn pipes(child: &mut std::process::Child) -> Vec<Box<dyn Read + Send>> {
    let mut list: Vec<Box<dyn Read + Send>> = vec![];
    if let Some(p) = child.stdout.take() {
        list.push(Box::new(p));
    }
    if let Some(p) = child.stderr.take() {
        list.push(Box::new(p));
    }
    list
}

/// Model servers on this computer that are running right now.
fn local() -> Value {
    let list: Vec<Value> = [("Ollama", 11434), ("LM Studio", 1234)]
        .into_iter()
        .filter_map(|(name, port)| served(name, port))
        .collect();
    json!(list)
}
fn served(name: &str, port: u16) -> Option<Value> {
    let address = ([127, 0, 0, 1], port).into();
    TcpStream::connect_timeout(&address, Duration::from_millis(300)).ok()?;
    let base = format!("http://127.0.0.1:{port}/v1");
    let reply: Value = ureq::AgentBuilder::new()
        .timeout(Duration::from_secs(3))
        .redirects(0)
        .build()
        .get(&format!("{base}/models"))
        .call()
        .ok()?
        .into_json()
        .ok()?;
    let models: Vec<&str> = reply["data"]
        .as_array()?
        .iter()
        .filter_map(|m| m["id"].as_str())
        // They turn text into numbers and cannot answer.
        .filter(|id| id.len() <= 160 && !id.to_lowercase().contains("embed"))
        .take(50)
        .collect();
    (!models.is_empty())
        .then(|| json!({"name": name, "url": format!("{base}/chat/completions"), "models": models}))
}

// ---- Steps ----

pub fn run(request: Value, mut emit: impl FnMut(Value)) -> Result<Value, Value> {
    let ticket = Ticket::new(field(&request, "id"));
    let setup = Setup::system();
    let provider = field(&request, "provider");
    match field(&request, "op") {
        "local" => Ok(local()),
        op if provider == "chatgpt" => {
            let (place, other) = (field(&request, "account"), request["other"] == true);
            crate::chatgpt::step(op, place, other, &ticket.0, &mut emit)
        }
        "login" => login(&setup, provider, &ticket.0, &mut emit),
        "install" => install(&setup, provider, &ticket.0, script_url(provider)),
        "router" => {
            let end = router(
                "https://openrouter.ai",
                &ticket.0,
                &mut |url| {
                    open_page(url);
                    emit(json!({"url": url}));
                },
                crate::vault::save,
            );
            close_page();
            end
        }
        _ => Err(INPUT),
    }
    .map_err(|e| json!({"code": e.code, "message": e.message}))
}

// The CLI opens its own page in the browser and waits for the answer there.
fn login(
    setup: &Setup,
    provider: &str,
    cancelled: &AtomicBool,
    emit: &mut dyn FnMut(Value),
) -> Result<Value, Fail> {
    let args: &[&str] = match provider {
        "claude" => &["auth", "login"],
        "codex" => &["login"],
        _ => return Err(INPUT),
    };
    let program = setup.find(provider).ok_or(MISSING)?;
    // No process group here. The browser may be a child of the CLI and stays open.
    let mut cmd = setup.command(&program);
    cmd.args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    let mut child = start(&mut cmd).map_err(|_| MISSING)?;
    let (tx, rx) = mpsc::channel();
    for pipe in pipes(&mut child) {
        let tx = tx.clone();
        std::thread::spawn(move || {
            for line in BufReader::new(pipe).split(b'\n').map_while(Result::ok) {
                if let Some(url) = page(&String::from_utf8_lossy(&line)) {
                    let _ = tx.send(url);
                }
            }
        });
    }
    let since = Instant::now();
    let mut told = false;
    loop {
        // Claude's printed page asks for a code that only a terminal can take.
        if let (Ok(url), "codex", false) = (rx.try_recv(), provider, told) {
            told = true;
            emit(json!({"url": url}));
        }
        let end = match child.try_wait() {
            Ok(Some(_)) => break,
            Ok(None) if cancelled.load(Ordering::SeqCst) => CANCELLED,
            Ok(None) if since.elapsed() > LOGIN_TIME => TIMEOUT,
            Ok(None) => {
                std::thread::sleep(TICK);
                continue;
            }
            Err(_) => NO_LOGIN,
        };
        let _ = child.kill();
        let _ = child.wait();
        return Err(end);
    }
    let who = account(setup, provider);
    if who["signed"] == false {
        return Err(NO_LOGIN);
    }
    Ok(who)
}

// The sign-in page in a line of output. Only pages of the two providers count.
fn page(line: &str) -> Option<String> {
    let at = line.find("https://")?;
    let url: String = line[at..]
        .chars()
        .take_while(|c| !c.is_whitespace() && !c.is_control())
        .collect();
    let host = url::Url::parse(&url).ok()?.host_str()?.to_owned();
    ["claude.ai", "claude.com", "auth.openai.com"]
        .contains(&host.as_str())
        .then_some(url)
}

fn script_url(provider: &str) -> &'static str {
    match (provider, cfg!(windows)) {
        ("claude", false) => "https://claude.ai/install.sh",
        ("claude", true) => "https://claude.ai/install.ps1",
        ("codex", false) => "https://chatgpt.com/codex/install.sh",
        _ => "",
    }
}

// Runs the provider's own installer. It checks what it downloads and puts the
// program into the home folder, so no administrator is needed.
fn install(
    setup: &Setup,
    provider: &str,
    cancelled: &AtomicBool,
    url: &str,
) -> Result<Value, Fail> {
    if url.is_empty() {
        return Err(INPUT);
    }
    let shell = if provider == "codex" { "sh" } else { "bash" };
    let none = ("CODEX_NON_INTERACTIVE", "1".into());
    if !script(url, shell, &[none], cancelled)? || setup.find(provider).is_none() {
        return Err(INSTALLER);
    }
    Ok(account(setup, provider))
}

/// Loads an official install script and runs it. False when it reports a problem.
pub(crate) fn script(
    url: &str,
    shell: &str,
    env: &[(&str, std::ffi::OsString)],
    cancelled: &AtomicBool,
) -> Result<bool, Fail> {
    let mut script = String::new();
    ureq::AgentBuilder::new()
        .timeout(Duration::from_secs(30))
        .build()
        .get(url)
        .call()
        .map_err(|_| OFFLINE)?
        .into_reader()
        .take(SCRIPT_LIMIT)
        .read_to_string(&mut script)
        .map_err(|_| OFFLINE)?;
    // A sign-in page of a hotel network is not an installer.
    if !cfg!(windows) && !script.starts_with("#!") {
        return Err(OFFLINE);
    }
    let dir = tempfile::tempdir().map_err(|_| DISK)?;
    let file = dir.path().join(if cfg!(windows) {
        "install.ps1"
    } else {
        "install.sh"
    });
    std::fs::write(&file, script).map_err(|_| DISK)?;
    let mut cmd = Command::new(if cfg!(windows) { "powershell" } else { shell });
    if cfg!(windows) {
        cmd.args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-File"]);
    }
    cmd.arg(&file)
        .current_dir(dir.path())
        .envs(env.iter().map(|(k, v)| (k, v)))
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    let mut child = group(&mut cmd).spawn().map_err(|_| INSTALLER)?;
    let since = Instant::now();
    loop {
        match child.try_wait() {
            Ok(Some(status)) => return Ok(status.success()),
            Ok(None) if cancelled.load(Ordering::SeqCst) || since.elapsed() > INSTALL_TIME => {
                end(&mut child);
                return Err(if cancelled.load(Ordering::SeqCst) {
                    CANCELLED
                } else {
                    TIMEOUT
                });
            }
            Ok(None) => std::thread::sleep(TICK),
            Err(_) => return Err(INSTALLER),
        }
    }
}

// A group of its own, so everything the program starts ends with it.
pub(crate) fn group(cmd: &mut Command) -> &mut Command {
    #[cfg(unix)]
    std::os::unix::process::CommandExt::process_group(cmd, 0);
    #[cfg(windows)]
    std::os::windows::process::CommandExt::creation_flags(cmd, 0x0800_0000);
    cmd
}
pub(crate) fn end(child: &mut std::process::Child) {
    #[cfg(unix)]
    unsafe {
        libc::kill(-(child.id() as libc::pid_t), libc::SIGKILL);
    }
    let _ = child.kill();
    let _ = child.wait();
}

// ---- Pay per use: OpenRouter creates a key after a click in the browser (PKCE) ----

pub(crate) fn random() -> Result<String, Fail> {
    let mut bytes = [0; 32];
    getrandom::getrandom(&mut bytes).map_err(|_| DISK)?;
    Ok(URL_SAFE_NO_PAD.encode(bytes))
}

fn router(
    base: &str,
    cancelled: &AtomicBool,
    open: &mut dyn FnMut(&str),
    save: impl Fn(&str, &str) -> Result<(), String>,
) -> Result<Value, Fail> {
    const PORT: Fail = fail("failed", "The browser could not report back. Try again.");
    let listener = TcpListener::bind("127.0.0.1:0").map_err(|_| PORT)?;
    let port = listener.local_addr().map_err(|_| PORT)?.port();
    // "localhost" can also mean the newer address. Not every computer has it.
    let mut doors = vec![listener];
    doors.extend(TcpListener::bind(("::1", port)));
    for door in &doors {
        door.set_nonblocking(true).map_err(|_| PORT)?;
    }
    let (verifier, state) = (random()?, random()?);
    let mut url = url::Url::parse(&format!("{base}/auth")).map_err(|_| PORT)?;
    url.query_pairs_mut()
        .append_pair("callback_url", &format!("http://localhost:{port}/callback"))
        .append_pair(
            "code_challenge",
            &URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes())),
        )
        .append_pair("code_challenge_method", "S256")
        .append_pair("key_label", "Lemmahop")
        .append_pair("limit", "10")
        .append_pair("state", &state);
    open(url.as_str());
    let since = Instant::now();
    let code = loop {
        if cancelled.load(Ordering::SeqCst) {
            return Err(CANCELLED);
        }
        if since.elapsed() > LOGIN_TIME {
            return Err(TIMEOUT);
        }
        let Some(stream) = doors
            .iter()
            .find_map(|door| door.accept().ok().map(|(stream, _)| stream))
        else {
            std::thread::sleep(TICK);
            continue;
        };
        match visitor(stream, &state) {
            Visit::Code(code) => break code,
            Visit::Denied => return Err(DENIED),
            Visit::Other => {}
        }
    };
    let reply: Value = ureq::AgentBuilder::new()
        .timeout(Duration::from_secs(30))
        .redirects(0)
        .build()
        .post(&format!("{base}/api/v1/auth/keys"))
        .send_json(json!({
            "code": code,
            "code_verifier": verifier,
            "code_challenge_method": "S256",
        }))
        .map_err(|e| match e {
            ureq::Error::Status(..) => NO_LOGIN,
            _ => OFFLINE,
        })?
        .into_json()
        .map_err(|_| NO_LOGIN)?;
    let key = field(&reply, "key");
    if key.is_empty() || crate::studio::validate_key(key).is_err() {
        return Err(NO_LOGIN);
    }
    let name = key_name(
        "chat",
        &service_url("chat", "router", "").map_err(|_| INPUT)?,
    );
    // Without a keyring the page keeps the key until the app closes, as if typed.
    Ok(match save(&name, key) {
        Ok(()) => json!({"saved": true}),
        Err(_) => json!({"saved": false, "key": key}),
    })
}

enum Visit {
    Code(String),
    Denied,
    Other,
}
// One request from the browser. Anything but our own callback is turned away.
fn visitor(stream: TcpStream, state: &str) -> Visit {
    let url = door(&stream).filter(|u| u.path() == "/callback");
    let get = |name: &str| {
        url.as_ref()?
            .query_pairs()
            .find(|(k, _)| k == name)
            .map(|(_, v)| v.into_owned())
    };
    let (visit, text) = match (get("code"), get("state")) {
        (Some(code), Some(s)) if s == state => (
            Visit::Code(code),
            "Connected. Close this page and go back to Lemmahop.",
        ),
        (Some(_), _) => (Visit::Other, "This page belongs to another sign-in."),
        (None, _) if url.is_some() => (
            Visit::Denied,
            "Not connected. Close this page and go back to Lemmahop.",
        ),
        _ => (Visit::Other, "Nothing here."),
    };
    tell(&stream, text);
    visit
}
// Reads which page the browser wants. Its host is of no interest.
pub(crate) fn door(stream: &TcpStream) -> Option<url::Url> {
    let _ = stream.set_nonblocking(false);
    let _ = stream.set_read_timeout(Some(Duration::from_secs(2)));
    let mut line = String::new();
    let _ = BufReader::new(stream.take(8192)).read_line(&mut line);
    let path = line.strip_prefix("GET ")?.split(' ').next()?;
    url::Url::parse("http://localhost").unwrap().join(path).ok()
}
pub(crate) fn tell(mut stream: &TcpStream, text: &str) {
    let body = format!("<!doctype html><meta charset=utf-8><meta name=viewport content=\"width=device-width\"><title>Lemmahop</title><body style=\"font:20px system-ui;display:grid;place-content:center;min-height:90vh;margin:0 20px;background:#101817;color:#ecf1e8\"><p>{text}");
    let _ = write!(stream, "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\nReferrer-Policy: no-referrer\r\n\r\n{body}", body.len());
}

/// Opens a link that the learner clicked. Only real web addresses.
pub fn open_link(link: &str) -> Result<(), String> {
    let url = web(link).ok_or("This is not a web address.")?;
    open_page(url.as_str());
    Ok(())
}
fn web(link: &str) -> Option<url::Url> {
    let url = url::Url::parse(link).ok()?;
    (matches!(url.scheme(), "https" | "http")
        && url.has_host()
        && url.username().is_empty()
        && url.password().is_none()
        && link.len() <= 4000)
        .then_some(url)
}
// iOS starts no programs. The app shows the page itself there, and closes it for None.
type Browser = fn(Option<&str>);
static BROWSER: std::sync::OnceLock<Browser> = std::sync::OnceLock::new();
pub fn browser(show: Browser) {
    let _ = BROWSER.set(show);
}
/// A sign-in has ended. Only a page inside the app can be closed from here.
pub(crate) fn close_page() {
    if let Some(show) = BROWSER.get() {
        show(None)
    }
}
pub(crate) fn open_page(url: &str) {
    if let Some(show) = BROWSER.get() {
        return show(Some(url));
    }
    let mut cmd = if cfg!(target_os = "macos") {
        Command::new("open")
    } else if cfg!(windows) {
        let mut cmd = Command::new("rundll32");
        cmd.arg("url.dll,FileProtocolHandler");
        cmd
    } else {
        Command::new("xdg-open")
    };
    cmd.arg(url)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    if let Ok(mut child) = cmd.spawn() {
        std::thread::spawn(move || child.wait());
    }
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use std::os::unix::fs::PermissionsExt;
    use std::sync::Mutex;

    struct Lab {
        dir: tempfile::TempDir,
        setup: Setup,
    }
    impl Lab {
        fn new() -> Self {
            let dir = tempfile::tempdir().unwrap();
            let mut setup = Setup::system();
            // Only the fake programs count, never the real ones of this computer.
            setup.path = dir.path().as_os_str().to_owned();
            setup.places = vec![];
            Lab { dir, setup }
        }
        fn file(&self, name: &str, text: &str) {
            let path = self.dir.path().join(name);
            let head = format!(
                "#!/bin/sh\nPATH='{}'\nLAB='{}'\n",
                std::env::var("PATH").unwrap(),
                self.dir.path().display()
            );
            std::fs::write(&path, head + text).unwrap();
            std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).unwrap();
        }
    }
    // Answers each connection with the next reply and keeps what was sent.
    fn server(replies: Vec<&'static str>) -> (String, mpsc::Receiver<String>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        let (tx, rx) = mpsc::channel();
        std::thread::spawn(move || {
            for (reply, stream) in replies.into_iter().zip(listener.incoming()) {
                let mut stream = stream.unwrap();
                stream
                    .set_read_timeout(Some(Duration::from_millis(200)))
                    .unwrap();
                let mut text = String::new();
                let _ = stream.read_to_string(&mut text);
                let _ = tx.send(text);
                let _ = write!(
                    stream,
                    "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{reply}",
                    reply.len()
                );
            }
        });
        (base, rx)
    }

    #[test]
    fn accounts_are_recognised() {
        let lab = Lab::new();
        let nobody = look(&lab.setup, || Value::Null);
        assert_eq!(nobody["claude"], false);
        assert_eq!(nobody["accounts"]["codex"]["signed"], false);
        lab.file("claude", r#"[ "$*" = "auth status --json" ] && echo '{"loggedIn":true,"email":"a@example.org","subscriptionType":"max"}'"#);
        lab.file("codex", "echo 'Not logged in' >&2; exit 1");
        let v = look(&lab.setup, || Value::Null);
        assert_eq!(v["claude"], true);
        assert_eq!(
            v["accounts"]["claude"],
            json!({"installed":true,"signed":true,"email":"a@example.org","plan":"max"})
        );
        assert_eq!(
            v["accounts"]["codex"],
            json!({"installed":true,"signed":false})
        );
        lab.file("codex", "echo 'Logged in using ChatGPT'");
        lab.file("claude", "echo '{\"loggedIn\":false}'; exit 1");
        let v = look(&lab.setup, || Value::Null);
        assert_eq!(v["accounts"]["codex"]["signed"], true);
        assert_eq!(v["accounts"]["claude"]["signed"], false);
        // An old version that does not know the question is not "signed out".
        lab.file("claude", "echo 'unknown command'; exit 1");
        assert_eq!(
            look(&lab.setup, || Value::Null)["accounts"]["claude"]["signed"],
            Value::Null
        );
    }

    #[test]
    fn signing_in_waits_for_the_browser() {
        let lab = Lab::new();
        let go = AtomicBool::new(false);
        let mut seen = vec![];
        assert_eq!(
            login(&lab.setup, "codex", &go, &mut |_| {}).unwrap_err(),
            MISSING
        );
        lab.file(
            "codex",
            r#"if [ "$*" = "login" ]; then echo "Open https://auth.openai.com/oauth?x=1" >&2; sleep 0.2; touch "$LAB/in"; exit; fi
[ -e "$LAB/in" ] && echo "Logged in using ChatGPT" || { echo "Not logged in"; exit 1; }"#,
        );
        let who = login(&lab.setup, "codex", &go, &mut |e| seen.push(e)).unwrap();
        assert_eq!(who["signed"], true);
        assert_eq!(seen, [json!({"url":"https://auth.openai.com/oauth?x=1"})]);
        // Closing the page ends the CLI without a sign-in.
        lab.file("claude", "echo '{\"loggedIn\":false}'");
        assert_eq!(
            login(&lab.setup, "claude", &go, &mut |_| {}).unwrap_err(),
            NO_LOGIN
        );
        lab.file("claude", "exec sleep 30");
        let since = Instant::now();
        std::thread::scope(|s| {
            s.spawn(|| {
                std::thread::sleep(Duration::from_millis(150));
                go.store(true, Ordering::SeqCst);
            });
            assert_eq!(
                login(&lab.setup, "claude", &go, &mut |_| {}).unwrap_err(),
                CANCELLED
            );
        });
        assert!(since.elapsed() < Duration::from_secs(3));
    }

    #[test]
    fn only_sign_in_pages_are_shown() {
        let osc = "\u{1b}]8;;https://claude.ai/oauth?a=1\u{7}https://claude.ai/oauth?a=1";
        assert_eq!(page(osc).as_deref(), Some("https://claude.ai/oauth?a=1"));
        assert_eq!(page("see https://example.org/login"), None);
        assert_eq!(page("https://claude.ai.example.org/"), None);
        assert_eq!(page("Starting local login server"), None);
    }

    #[test]
    fn installer_runs_and_the_program_is_found() {
        let lab = Lab::new();
        let go = AtomicBool::new(false);
        let script: &'static str = Box::leak(
            format!(
                "#!/bin/sh\nprintf '#!/bin/sh\\necho Not logged in' > '{0}/codex'\nchmod +x '{0}/codex'\n",
                lab.dir.path().display()
            )
            .into_boxed_str(),
        );
        let (base, _) = server(vec![
            script,
            "<html>Welcome to the hotel",
            "#!/bin/sh\nexit 3\n",
        ]);
        let who = install(&lab.setup, "codex", &go, &base).unwrap();
        assert_eq!(who, json!({"installed":true,"signed":false}));
        assert_eq!(
            install(&lab.setup, "codex", &go, &base).unwrap_err(),
            OFFLINE
        );
        assert_eq!(
            install(&lab.setup, "codex", &go, &base).unwrap_err(),
            INSTALLER
        );
        assert_eq!(
            install(&lab.setup, "other", &go, script_url("other")).unwrap_err(),
            INPUT
        );
    }

    // Downloads both programs. Run it with an empty HOME, never with your own:
    // env -u CODEX_HOME -u CLAUDE_CONFIG_DIR HOME=/tmp/empty cargo test real_installers -- --ignored
    #[test]
    #[ignore = "downloads the real programs into HOME"]
    fn real_installers() {
        let home = std::path::PathBuf::from(std::env::var("HOME").unwrap());
        assert!(home.starts_with(std::env::temp_dir()), "use an empty HOME");
        let mut setup = Setup::system();
        setup.path = Default::default();
        setup.places.retain(|dir| dir.starts_with(&home));
        let go = AtomicBool::new(false);
        std::thread::scope(|s| {
            for name in ["claude", "codex"] {
                let (setup, go) = (&setup, &go);
                s.spawn(move || {
                    let who = install(setup, name, go, script_url(name)).unwrap();
                    println!("{name}: {who}");
                    assert_eq!(who["installed"], true);
                    assert_eq!(who["signed"], false);
                });
            }
        });
    }

    #[test]
    fn openrouter_gives_a_key_after_a_click() {
        let go = AtomicBool::new(false);
        let saved = Mutex::new(vec![]);
        let get = |url: &str| {
            let mut s = TcpStream::connect(
                url.strip_prefix("http://")
                    .unwrap()
                    .split('/')
                    .next()
                    .unwrap(),
            )
            .unwrap();
            write!(
                s,
                "GET /{} HTTP/1.1\r\nHost: localhost\r\n\r\n",
                url.splitn(4, '/').nth(3).unwrap()
            )
            .unwrap();
            let mut text = String::new();
            let _ = s.read_to_string(&mut text);
            text
        };
        let query = |url: &str, name: &str| {
            url::Url::parse(url)
                .unwrap()
                .query_pairs()
                .find(|(k, _)| k == name)
                .map(|(_, v)| v.into_owned())
                .unwrap()
        };
        let (base, asked) = server(vec![r#"{"key":"sk-test"}"#]);
        let mut challenge = String::new();
        std::thread::scope(|s| {
            let result = router(
                &base,
                &go,
                &mut |url| {
                    challenge = query(url, "code_challenge");
                    assert_eq!(query(url, "code_challenge_method"), "S256");
                    let (back, state) = (query(url, "callback_url"), query(url, "state"));
                    let back = back.replace("localhost", "127.0.0.1");
                    s.spawn(move || {
                        // A page that guesses the port cannot slip in its own code.
                        assert!(get(&format!("{back}?code=evil&state=no")).contains("another"));
                        assert!(get(&back.replace("callback", "favicon.ico")).contains("Nothing"));
                        assert!(
                            get(&format!("{back}?code=good&state={state}")).contains("Connected")
                        );
                    });
                },
                |name, key| {
                    saved
                        .lock()
                        .unwrap()
                        .push((name.to_owned(), key.to_owned()));
                    Ok(())
                },
            );
            assert_eq!(result.unwrap(), json!({"saved":true}));
        });
        let sent = asked.recv().unwrap();
        assert!(sent.starts_with("POST /api/v1/auth/keys"));
        let body: Value = serde_json::from_str(sent.split("\r\n\r\n").nth(1).unwrap()).unwrap();
        assert_eq!(body["code"], "good");
        let proof = Sha256::digest(field(&body, "code_verifier").as_bytes());
        assert_eq!(URL_SAFE_NO_PAD.encode(proof), challenge);
        let saved = saved.into_inner().unwrap();
        assert_eq!(saved[0].1, "sk-test");
        // The tutor looks for the key under exactly this name.
        assert_eq!(
            saved[0].0,
            key_name("chat", "https://openrouter.ai/api/v1/chat/completions")
        );

        // Saying no in the browser ends the wait, and so does a cancel in the app.
        std::thread::scope(|s| {
            let result = router(
                &base,
                &go,
                &mut |url| {
                    let back = query(url, "callback_url").replace("localhost", "127.0.0.1");
                    s.spawn(move || get(&back));
                },
                |_, _| Ok(()),
            );
            assert_eq!(result.unwrap_err(), DENIED);
        });
        go.store(true, Ordering::SeqCst);
        assert_eq!(
            router(&base, &go, &mut |_| {}, |_, _| Ok(())).unwrap_err(),
            CANCELLED
        );
    }

    #[test]
    fn local_models_are_listed_without_embeddings() {
        let (base, _) = server(vec![
            "",
            r#"{"data":[{"id":"llama3.2"},{"id":"nomic-embed-text"}]}"#,
        ]);
        let port = base.rsplit(':').next().unwrap().parse().unwrap();
        let v = served("Ollama", port).unwrap();
        assert_eq!(v["models"], json!(["llama3.2"]));
        assert_eq!(served("Ollama", 1), None);
    }

    #[test]
    fn only_web_addresses_open() {
        for good in ["https://example.org/a?b=c#d", "http://example.org"] {
            assert!(web(good).is_some(), "{good}");
        }
        for bad in [
            "file:///etc/passwd",
            "javascript:alert(1)",
            "https://user:word@example.org",
            "-a",
            "",
        ] {
            assert!(web(bad).is_none(), "{bad}");
        }
        assert!(web(&format!("https://example.org/{}", "a".repeat(4000))).is_none());
    }
}
