use super::{
    vault::{self, Secret},
    Reply,
};
use serde_json::json;
use serde_json::Value;
use std::io::Write;
#[cfg(not(target_os = "ios"))]
use std::io::{BufRead, BufReader};
use std::path::Path;
#[cfg(not(target_os = "ios"))]
use std::process::{Child, Command, Stdio};
use std::{path::PathBuf, sync::Mutex, time::Duration};

#[cfg(target_os = "ios")]
pub use super::embedded::front;
#[cfg(target_os = "ios")]
use super::embedded::{stop as stop_child, Child};

use std::collections::VecDeque;
use std::time::Instant;
static EVENTS: Mutex<VecDeque<Value>> = Mutex::new(VecDeque::new());
pub(crate) fn log(message: impl AsRef<str>) {
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs();
    let mut list = EVENTS.lock().unwrap();
    if list.len() == 100 {
        list.pop_front();
    }
    list.push_back(json!({"time":now,"message":message.as_ref()}));
}

// Never retain stderr text. It may contain credentials, request data or file paths.
#[cfg(any(test, not(target_os = "ios")))]
fn diagnostic(line: &str) -> Option<&'static str> {
    let s = line.to_ascii_lowercase();
    [
        "out of memory",
        "no space left on device",
        "permission denied",
        "address already in use",
        "database is locked",
        "too many open files",
        "segmentation violation",
        "fatal error",
        "panic:",
    ]
    .into_iter()
    .find(|msg| s.contains(msg))
}

#[derive(Default)]
struct Restarts {
    attempts: VecDeque<Instant>,
    reported: bool,
}
impl Restarts {
    fn allow(&mut self, now: Instant) -> bool {
        self.attempts
            .retain(|t| now.duration_since(*t) < Duration::from_secs(60));
        if self.attempts.len() >= 3 {
            return false;
        }
        self.attempts.push_back(now);
        true
    }
}
static WATCH: [std::sync::Once; 2] = [const { std::sync::Once::new() }; 2];
fn watch(linked: bool) {
    // There it ends only with the app, and the next request opens it again when needed.
    if cfg!(target_os = "ios") {
        return;
    }
    WATCH[linked as usize].call_once(|| {
        std::thread::spawn(move || loop {
            std::thread::sleep(Duration::from_secs(2));
            let _ = run("monitor", linked, None);
        });
    });
}

struct Server {
    restarts: Restarts,
    child: Child,
    port: u16,
    account: String,
    // Only a managed server has one. It allows to stop it.
    token: Option<Secret>,
    #[cfg(all(unix, not(target_os = "ios")))]
    _guard: Option<Guard>,
    // Dropped after Drop::drop has stopped the child.
    #[cfg(not(target_os = "ios"))]
    _exe: Option<tempfile::TempPath>,
}

impl Drop for Server {
    fn drop(&mut self) {
        #[cfg(not(unix))]
        self.ask_to_stop();
        stop_child(&mut self.child)
    }
}

#[cfg(not(unix))]
impl Server {
    // Windows has no signal for this. The server finishes what it is writing, and only
    // if it does not end by itself is it ended.
    fn ask_to_stop(&mut self) {
        if let (Some(token), Ok(None)) = (&self.token, self.child.try_wait()) {
            let _ = ureq::AgentBuilder::new()
                .redirects(0)
                .timeout(Duration::from_secs(2))
                .build()
                .post(&format!("http://127.0.0.1:{}/v1/shutdown", self.port))
                .set("X-Any-Control-Token", token)
                .call();
        }
    }
}

// Whatever ends this app, its servers end with it. One that stays behind would lock the
// account, and the app could not open it again. Here a shell waits for the end of a pipe
// that only this app holds.
#[cfg(all(unix, not(target_os = "ios")))]
struct Guard(Child);
#[cfg(all(unix, not(target_os = "ios")))]
impl Guard {
    fn new(pid: u32) -> Option<Self> {
        crate::command("/bin/sh")
            .args(["-c", r#"read _; kill -INT "$1""#, "sh", &pid.to_string()])
            .stdin(Stdio::piped())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .ok()
            .map(Self)
    }
}
#[cfg(all(unix, not(target_os = "ios")))]
impl Drop for Guard {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}
// Windows does it by itself for everything in a job.
#[cfg(windows)]
fn end_with_app(child: &Child) {
    use std::os::windows::io::AsRawHandle;
    use windows_sys::Win32::System::JobObjects::*;
    static JOB: std::sync::OnceLock<usize> = std::sync::OnceLock::new();
    // SAFETY: plain calls with owned values. The job stays open until the app ends.
    unsafe {
        let job = *JOB.get_or_init(|| {
            let job = CreateJobObjectW(std::ptr::null(), std::ptr::null());
            let mut limits: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = std::mem::zeroed();
            limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
            SetInformationJobObject(
                job,
                JobObjectExtendedLimitInformation,
                (&raw const limits).cast(),
                size_of_val(&limits) as u32,
            );
            job as usize
        });
        if AssignProcessToJobObject(job as _, child.as_raw_handle()) == 0 {
            log("Any could not be tied to the app");
        }
    }
}

static CHILDREN: [Mutex<Option<Server>>; 2] = [const { Mutex::new(None) }; 2];

pub fn stop() {
    for slot in &CHILDREN {
        slot.lock().unwrap().take();
    }
}

#[cfg(not(target_os = "ios"))]
fn stop_child(child: &mut Child) {
    if let Ok(None) = child.try_wait() {
        #[cfg(unix)]
        {
            // SAFETY: this is our own unreaped child, so its PID cannot be reused.
            unsafe {
                libc::kill(child.id() as libc::pid_t, libc::SIGINT);
            }
        }
        for _ in 0..30 {
            if matches!(child.try_wait(), Ok(Some(_))) {
                return;
            }
            std::thread::sleep(Duration::from_millis(100));
        }
        let _ = child.kill();
        let _ = child.wait();
    }
}

fn home() -> Result<PathBuf, String> {
    std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" })
        .map(PathBuf::from)
        .ok_or("Missing home directory".into())
}

// On Windows next to the other data of the app. The installer uses Local\Lemmahop, and
// Windows does not tell that apart from Local\lemmahop.
fn root() -> Result<PathBuf, String> {
    #[cfg(windows)]
    let dir = PathBuf::from(std::env::var_os("LOCALAPPDATA").ok_or("Missing home directory")?)
        .join("com.devsaur.lemmahop");
    // The only place there that lasts and that the learner does not see.
    #[cfg(target_os = "ios")]
    let dir = home()?.join("Library/Application Support/lemmahop");
    #[cfg(not(any(windows, target_os = "ios")))]
    let dir = home()?.join(".local/share/lemmahop");
    Ok(dir.join("any"))
}

// The caller keeps the file until the child exits. macOS kills a process whose
// executable is unlinked while it runs, because code pages are checked against
// the signature as they load. Never reuse a cached executable.
#[cfg(all(feature = "bundled-any", unix, not(target_os = "ios")))]
fn executable() -> Result<(Command, Option<tempfile::TempPath>), String> {
    use std::{io::Write, os::unix::fs::PermissionsExt};
    let dir = root()?.with_file_name("runtime");
    let unpack = || -> std::io::Result<_> {
        std::fs::create_dir_all(&dir)?;
        let mut file = tempfile::Builder::new().prefix("any-").tempfile_in(dir)?;
        file.write_all(include_bytes!(env!("LEMMAHOP_ANY_BIN")))?;
        file.as_file()
            .set_permissions(std::fs::Permissions::from_mode(0o700))?;
        Ok(file.into_temp_path())
    };
    let path = unpack().map_err(|e| format!("Cannot prepare the included Any server. {e}"))?;
    Ok((crate::command(path.as_os_str()), Some(path)))
}

// Windows checks a program it has not seen before, and its firewall remembers programs
// by their place. So there is one place, and the content is compared before each start.
#[cfg(all(feature = "bundled-any", windows))]
fn executable() -> Result<(Command, Option<tempfile::TempPath>), String> {
    const ANY: &[u8] = include_bytes!(env!("LEMMAHOP_ANY_BIN"));
    // Both accounts may start at the same moment.
    static ONE: Mutex<()> = Mutex::new(());
    let _one = ONE.lock().unwrap();
    let dir = root()?.with_file_name("runtime");
    let path = dir.join("any-0.8.0.exe");
    let ready = || std::fs::read(&path).is_ok_and(|file| file == ANY);
    let unpack = || -> std::io::Result<()> {
        std::fs::create_dir_all(&dir)?;
        // Those of earlier versions. One that still runs cannot be removed.
        for old in std::fs::read_dir(&dir)?.flatten() {
            let _ = std::fs::remove_file(old.path());
        }
        let mut file = tempfile::Builder::new().prefix("any-").tempfile_in(&dir)?;
        file.write_all(ANY)?;
        file.persist(&path)?;
        Ok(())
    };
    if !ready() {
        let result = unpack();
        // Another window of the app may have been faster.
        if !ready() {
            let reason = result.err().map(|e| e.to_string()).unwrap_or_default();
            return Err(format!("Cannot prepare the included Any server. {reason}"));
        }
    }
    Ok((crate::command(&path), None))
}

#[cfg(not(target_os = "ios"))]
fn cli(cmd: &str, dir: &std::path::Path) -> Result<(Command, Option<tempfile::TempPath>), String> {
    #[cfg(feature = "bundled-any")]
    let (mut c, path) = executable()?;
    #[cfg(not(feature = "bundled-any"))]
    let (mut c, path) = (crate::command("any"), None);
    for (name, _) in std::env::vars_os() {
        if name.to_string_lossy().starts_with("ANY_") {
            c.env_remove(name);
        }
    }
    c.arg(cmd)
        .arg("--data-dir")
        .arg(dir)
        .env("ANY_INDEX_EMBEDDER", "none")
        .env("XDG_CONFIG_HOME", dir.join("config"))
        .env("HOME", dir);
    #[cfg(windows)]
    c.env("USERPROFILE", dir)
        .env("APPDATA", dir.join("config"))
        .env("LOCALAPPDATA", dir.join("cache"));
    // Keep an unrelated ~/.config/any/config.yaml from overriding this device.
    let config = dir.join("config.yaml");
    if config.is_file() {
        c.arg("--config").arg(config);
    } else if cfg!(windows) {
        // Any also listens for devices in the same network. The firewall would ask about
        // that with the name of a program nobody knows. Its servers sync without it.
        let config = dir.join("no-listener.yaml");
        std::fs::create_dir_all(dir)
            .and_then(|()| std::fs::write(&config, "p2p:\n  enabled: false\n"))
            .map_err(|e| e.to_string())?;
        c.arg("--config").arg(config);
    }
    Ok((c, path))
}

fn read_port(file: &std::path::Path) -> Option<u16> {
    let addr = std::fs::read_to_string(file).ok()?;
    addr.trim()
        .strip_prefix("127.0.0.1:")?
        .parse()
        .ok()
        .filter(|p| *p >= 1024)
}

// Only inspect Any's own address hints. No wallet access or network scan.
fn discover() -> Reply {
    let mut ports = std::collections::BTreeSet::from([2046u16]);
    let mut roots = vec![home()?.join(".any")];
    if let Some(dir) = std::env::var_os("ANY_DATA_DIR")
        .map(PathBuf::from)
        .filter(|p| p.is_absolute())
    {
        roots.push(dir)
    }
    for dir in roots {
        if let Some(p) = read_port(&dir.join("server.addr")) {
            ports.insert(p);
        }
        for entry in std::fs::read_dir(dir).into_iter().flatten().flatten() {
            if entry.file_type().is_ok_and(|t| t.is_dir()) {
                if let Some(p) = read_port(&entry.path().join("server.addr")) {
                    ports.insert(p);
                }
            }
        }
    }
    let client = ureq::AgentBuilder::new()
        .redirects(0)
        .timeout(Duration::from_millis(650))
        .build();
    let mut found = Vec::new();
    for port in ports.into_iter().take(16) {
        let url = format!("http://127.0.0.1:{port}/v1/health");
        let Ok(response) = client.get(&url).call() else {
            continue;
        };
        let Ok(info) = response.into_json::<serde_json::Value>() else {
            continue;
        };
        if let Some(account) = info["account"].as_str().filter(|s| super::segment(s)) {
            found.push(json!({"port":port,"account":account,"network":info["networkId"]}));
        }
    }
    Ok(json!(found))
}

const START_ERROR: &str = "Could not start the included Any server.";
const MISSING: &str =
    "Account credential missing. Open Workspace and sign in again with your recovery words.";
const PENDING:&str="Waiting for the first sync. Check your connection, then reopen your Any account to retry. Your sign-in is saved.";

#[cfg(target_os = "ios")]
fn spawn(dir: &Path, managed: bool) -> Result<Server, String> {
    // Only tests have one, with a network that does not exist.
    let network = if cfg!(test) {
        std::fs::read_to_string(dir.join("network.yaml")).ok()
    } else {
        None
    };
    std::fs::create_dir_all(dir).map_err(|_| START_ERROR)?;
    let (child, port, token) =
        super::embedded::start(dir, network.as_deref(), managed).map_err(|code| {
            log(format!("Any launch failed (code {code})"));
            match code {
                6 => "There is too little space on this device to open Any.",
                _ => START_ERROR,
            }
        })?;
    log(format!("Started Any {}", child.id()));
    // Searching the local network makes iOS ask for a permission, which only the app could
    // explain. The servers of Any sync without it.
    if let Some(token) = &token {
        let quiet = ureq::AgentBuilder::new()
            .redirects(0)
            .timeout(Duration::from_secs(5))
            .build()
            .put(&format!("http://127.0.0.1:{port}/v1/local-discovery"))
            .set("X-Any-Control-Token", token)
            .send_json(json!({"enabled":false}));
        if quiet.is_err() {
            log("Any could not be kept from searching the local network");
        }
    }
    Ok(Server {
        restarts: Restarts::default(),
        child,
        port,
        account: String::new(),
        token,
    })
}
#[cfg(target_os = "ios")]
fn handshake(server: &mut Server, managed: bool) -> Result<Secret, String> {
    match (&server.token, managed) {
        (Some(token), true) => Ok(token.clone()),
        (None, false) => Ok(Secret::default()),
        _ => Err(START_ERROR.into()),
    }
}

#[cfg(not(target_os = "ios"))]
fn spawn(dir: &Path, managed: bool) -> Result<Server, String> {
    let (mut cmd, exe) = cli("run", dir)?;
    if managed {
        cmd.args(["--mode", "managed"]);
    }
    let mut child = cmd
        .args(["--addr", "127.0.0.1:0"])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| {
            log(format!("Any launch failed ({:?})", e.kind()));
            START_ERROR
        })?;
    let pid = child.id();
    log(format!("Started Any PID {pid}"));
    #[cfg(windows)]
    end_with_app(&child);
    if let Some(pipe) = child.stderr.take() {
        std::thread::spawn(move || {
            for line in BufReader::new(pipe).lines().map_while(Result::ok) {
                if let Some(category) = diagnostic(&line) {
                    log(format!("Any PID {pid} · {category}"))
                }
            }
        });
    }
    Ok(Server {
        restarts: Restarts::default(),
        child,
        port: 0,
        account: String::new(),
        token: None,
        #[cfg(all(unix, not(target_os = "ios")))]
        _guard: Guard::new(pid),
        _exe: exe,
    })
}

// Read the address and control token only from our own child's pipe. Never
// send account credentials to a port from the webview or a server.addr file.
#[cfg(not(target_os = "ios"))]
fn handshake(server: &mut Server, managed: bool) -> Result<Secret, String> {
    let pipe = server.child.stdout.take().ok_or(START_ERROR)?;
    let (send, recv) = std::sync::mpsc::channel();
    std::thread::spawn(move || {
        let mut lines = BufReader::new(pipe).lines();
        if let Some(Ok(line)) = lines.next() {
            let token = if managed {
                lines.next().and_then(Result::ok).unwrap_or_default()
            } else {
                String::new()
            };
            let _ = send.send((line, Secret::new(token)));
        }
        // Drain any further output without logging sensitive material.
        for line in lines {
            if line.is_err() {
                break;
            }
        }
    });
    let (addr, token) = recv
        .recv_timeout(Duration::from_secs(30))
        .map_err(|_| START_ERROR)?;
    server.port = addr
        .strip_prefix("LISTENING 127.0.0.1:")
        .and_then(|s| s.parse::<u16>().ok())
        .filter(|p| *p >= 1024)
        .ok_or(START_ERROR)?;
    if !managed {
        return Ok(token);
    }
    let token = token
        .strip_prefix("CONTROL_TOKEN ")
        .filter(|s| !s.is_empty() && s.bytes().all(|c| c.is_ascii_hexdigit()))
        .ok_or(START_ERROR)?;
    Ok(Secret::new(token.to_owned()))
}

fn authorize(
    dir: &Path,
    words: Option<&str>,
    expected: Option<&str>,
) -> Result<(Server, Option<Secret>), String> {
    let mut server = spawn(dir, true)?;
    let token = handshake(&mut server, true)?;
    server.token = Some(token.clone());
    let url = format!("http://127.0.0.1:{}/v1/auth", server.port);
    let agent = ureq::AgentBuilder::new()
        .redirects(0)
        .timeout(Duration::from_secs(60))
        .build();
    let mut request = json!({});
    if let Some(words) = words {
        request["mnemonic"] = json!(words)
    }
    let mut response:Value=agent.post(&url).set("X-Any-Control-Token",&token)
        .send_json(request).map_err(|_|"Any could not open this account. Check the recovery words and close other Lemmahop windows.")?
        .into_json().map_err(|_|START_ERROR)?;
    let account = response["accountId"]
        .as_str()
        .filter(|id| super::segment(id))
        .ok_or(START_ERROR)?;
    if expected.is_some_and(|id| id != account) {
        return Err(
            "These words belong to a different account. Your original wallet is unchanged.".into(),
        );
    }
    server.account = account.to_owned();
    let generated = if words.is_none() {
        Some(Secret::new(
            response["mnemonic"]
                .as_str()
                .filter(|s| !s.is_empty())
                .ok_or(START_ERROR)?
                .to_owned(),
        ))
    } else {
        None
    };
    response["mnemonic"] = Value::Null;
    Ok((server, generated))
}

fn wait_ready(server: &mut Server) -> Reply {
    for _ in 0..150 {
        if !matches!(server.child.try_wait(), Ok(None)) {
            return Err(START_ERROR.into());
        }
        if let Ok(info) = super::any(json!({"op":"connect","port":server.port})) {
            if info["account"] == server.account {
                return Ok(json!(server.port));
            }
            return Err("Any account changed. Reopen Workspace.".into());
        }
        std::thread::sleep(Duration::from_millis(100))
    }
    Err(PENDING.into())
}

fn credential(account: &str) -> String {
    format!("any-account-{account}")
}

fn read_marker(dir: &Path) -> Result<Option<String>, String> {
    match std::fs::read_to_string(dir.join("managed-account")) {
        Ok(id) if super::segment(&id) => Ok(Some(id)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        _ => Err("Cannot read the local Any account ID.".into()),
    }
}
fn mark(dir: &Path, account: &str) -> Result<(), String> {
    let error = "Could not save the Any account ID.";
    let mut file = tempfile::NamedTempFile::new_in(dir).map_err(|_| error)?;
    file.write_all(account.as_bytes()).map_err(|_| error)?;
    file.as_file().sync_all().map_err(|_| error)?;
    file.persist_noclobber(dir.join("managed-account"))
        .map_err(|_| error)?;
    Ok(())
}

// A new account's words are the only copy of its key. So the app can show them again
// until the learner has said, and proved, that they are stored somewhere else.
fn unstored(dir: &Path) -> PathBuf {
    dir.join("words-unstored")
}

pub fn identity(action: &str) -> Reply {
    if action == "diagnostics" {
        return Ok(json!(&*EVENTS.lock().unwrap()));
    }
    if action == "clear-diagnostics" {
        EVENTS.lock().unwrap().clear();
        return Ok(Value::Null);
    }
    if action == "discover" {
        return discover();
    }
    if action == "bundled" {
        return Ok(json!(cfg!(feature = "bundled-any")));
    }
    run(
        action.strip_prefix("linked-").unwrap_or(action),
        action.starts_with("linked-"),
        None,
    )
}
pub fn link(words: String) -> Reply {
    run("link", true, Some(Secret::new(words)))
}
pub fn protect(words: String, linked: bool) -> Reply {
    run("protect", linked, Some(Secret::new(words)))
}

fn run(action: &str, linked: bool, words: Option<Secret>) -> Reply {
    let mut slot = CHILDREN[usize::from(linked)].lock().unwrap();
    let monitoring = action == "monitor";
    let action = if monitoring {
        match slot.as_mut() {
            Some(s) => {
                if !matches!(s.child.try_wait(), Ok(Some(_))) {
                    return Ok(Value::Null);
                }
            }
            _ => return Ok(Value::Null),
        }
        "start"
    } else {
        action
    };
    let dir = if linked {
        root()?.with_file_name("any-linked")
    } else {
        root()?
    };
    let managed = read_marker(&dir)?;
    let legacy = std::fs::read_dir(&dir)
        .into_iter()
        .flatten()
        .flatten()
        .filter(|e| {
            e.file_type().is_ok_and(|t| t.is_dir()) && e.path().join("wallet.key").is_file()
        })
        .filter_map(|e| e.file_name().into_string().ok())
        .find(|id| super::segment(id));
    let expected = managed.as_deref().or(legacy.as_deref());
    match action {
        "exists" => return Ok(json!(expected.is_some())),
        "custody" => {
            return Ok(json!(if legacy.is_some() {
                "legacy"
            } else if managed.is_some() {
                "keyring"
            } else {
                "none"
            }))
        }
        "stored" => {
            return match std::fs::remove_file(unstored(&dir)) {
                Err(e) if e.kind() != std::io::ErrorKind::NotFound => {
                    Err("Could not save that the words are stored.".into())
                }
                _ => Ok(Value::Null),
            }
        }
        "unstored" => {
            return match managed.filter(|_| unstored(&dir).is_file()) {
                Some(id) => Ok(json!(vault::read(&credential(&id))?.map(|w| w.to_string()))),
                None => Ok(Value::Null),
            }
        }
        "init" if !linked && expected.is_none() => {}
        "link" if words.is_some() && linked && expected.is_none() => {}
        "protect" if words.is_some() && expected.is_some() => {}
        "start" if expected.is_some() => {}
        _ => return Err("Reopen Workspace to check the current account.".into()),
    }
    if action == "start" {
        watch(linked);
        let mut history = VecDeque::new();
        if let Some(server) = slot.as_mut() {
            if Some(server.account.as_str()) != expected {
                return Err("Any account changed. Reopen Workspace.".into());
            }
            let Some(status) = server.child.try_wait().map_err(|_| START_ERROR)? else {
                #[cfg(target_os = "ios")]
                {
                    server.port = server.child.port();
                }
                return wait_ready(server);
            };
            let pid = server.child.id();
            if !server.restarts.reported {
                log(format!("Any PID {pid} exited unexpectedly ({status})"));
                server.restarts.reported = true;
            }
            // On iOS this is no crash. The app was in the background, or used the other account.
            if !cfg!(target_os = "ios") && !server.restarts.allow(Instant::now()) {
                return Err(
                    "Built-in Any keeps stopping. Retrying after a one-minute cooldown.".into(),
                );
            }
            history = server.restarts.attempts.clone();
            log(format!(
                "Restarting Any (attempt {} of 3 in one minute)",
                history.len()
            ));
        }
        // Keep the exited handle on failure. The monitor can retry without
        // ever starting an account that was deliberately stopped.
        let launch = || -> Result<Server, String> {
            let server = if let Some(id) = managed {
                let phrase = vault::read(&credential(&id))?.ok_or(MISSING)?;
                authorize(&dir, Some(&phrase), Some(&id))?.0
            } else {
                // Compatibility only. Never create a new standalone wallet.
                let mut s = spawn(&dir, false)?;
                handshake(&mut s, false)?;
                s.account = legacy.ok_or(MISSING)?;
                s
            };
            Ok(server)
        };
        let mut server = launch().inspect_err(|err| {
            log(match err.as_str() {
                MISSING => "Cannot reopen Any · keyring entry missing",
                START_ERROR => "Any startup handshake failed",
                _ => "Could not unlock or authorize Any",
            })
        })?;
        server.restarts.attempts = history;
        let result = wait_ready(slot.insert(server));
        match &result {
            Ok(port) => log(format!("Any ready on local port {port}")),
            Err(_) => log("Any has not passed the startup check"),
        }
        return result;
    }
    if !cfg!(feature = "bundled-any") {
        return Err("Sign-in requires the bundled Any server.".into());
    }
    let phrase = words.map(|s| Secret::new(s.split_whitespace().collect::<Vec<_>>().join(" ")));
    if phrase.as_ref().is_some_and(|w| {
        w.len() > 512 || !matches!(w.split_whitespace().count(), 12 | 15 | 18 | 21 | 24)
    }) {
        return Err("Check the recovery words and try again.".into());
    }
    // Fail before generating a new identity if no system keyring is available.
    vault::read("any-availability")?;
    slot.take();
    let (mut server, generated) = authorize(&dir, phrase.as_deref().map(String::as_str), expected)?;
    let value = generated.as_ref().or(phrase.as_ref()).ok_or(START_ERROR)?;
    vault::save(&credential(&server.account), value)?;
    if action == "protect" && legacy.is_some() {
        // Only retire the old key after verifying an actual restart from the
        // keyring, with the same account and a readable list of spaces.
        let id = server.account.clone();
        drop(server);
        let saved = vault::read(&credential(&id))?.ok_or(MISSING)?;
        server = authorize(&dir, Some(&saved), Some(&id))?.0;
        wait_ready(&mut server)?;
    }
    if managed.is_none() {
        if generated.is_some() {
            std::fs::write(unstored(&dir), "").map_err(|_| "Could not save the Any account ID.")?;
        }
        mark(&dir, &server.account)?
    }
    if action == "protect" && legacy.as_deref() == Some(server.account.as_str()) {
        std::fs::remove_file(dir.join(&server.account).join("wallet.key"))
            .map_err(|_| "Keyring verified, but the old wallet file remains. Retry migration.")?;
    }
    *slot = Some(server);
    watch(linked);
    match generated {
        Some(s) => Ok(json!(s.as_str())),
        None => Ok(json!(true)),
    }
}

#[cfg(all(
    test,
    feature = "bundled-any",
    any(target_os = "linux", target_vendor = "apple", windows)
))]
#[test]
fn bundled_server_opens_and_reopens_a_disposable_account() {
    // Loopback fixture only. Never access the developer's keychain or account.
    let dir = tempfile::tempdir().unwrap();
    std::fs::write(
        dir.path().join("config.yaml"),
        include_bytes!("../lab.yaml"),
    )
    .unwrap();
    // The library takes only the network from it.
    let network: String = include_str!("../lab.yaml")
        .lines()
        .skip(2)
        .take_while(|l| l.starts_with("    "))
        .map(|l| format!("{}\n", &l[4..]))
        .collect();
    std::fs::write(dir.path().join("network.yaml"), network).unwrap();
    let (mut first, words) = authorize(dir.path(), None, None).unwrap();
    wait_ready(&mut first).unwrap();
    let account = first.account.clone();
    drop(first);
    let words = words.unwrap();
    let (mut reopened, _) = authorize(dir.path(), Some(&words), Some(&account)).unwrap();
    wait_ready(&mut reopened).unwrap();
}

// Needs an unlocked keyring, best an empty one in a session of its own, and HOME (on
// Windows LOCALAPPDATA) set to an empty directory, so that it never touches an account
// of the developer.
#[cfg(all(test, feature = "bundled-any", any(target_os = "linux", windows)))]
#[test]
#[ignore]
fn a_new_account_shows_its_words_until_they_are_stored() {
    let dir = root().unwrap();
    assert!(!dir.exists(), "The directory must be empty");
    std::fs::create_dir_all(&dir).unwrap();
    std::fs::write(dir.join("config.yaml"), include_bytes!("../lab.yaml")).unwrap();
    assert_eq!(identity("unstored").unwrap(), Value::Null);
    let words = identity("init").unwrap();
    assert_eq!(words.as_str().unwrap().split_whitespace().count(), 12);
    // Also after a restart of the app.
    stop();
    assert_eq!(identity("unstored").unwrap(), words);
    assert!(identity("start").unwrap().is_u64());
    identity("stored").unwrap();
    assert_eq!(identity("unstored").unwrap(), Value::Null);
    identity("stored").unwrap();
    // The account still opens from the keyring.
    stop();
    assert!(identity("start").unwrap().is_u64());
    stop();
}

#[cfg(all(unix, not(target_os = "ios")))]
#[test]
fn a_server_ends_with_the_app_and_not_before() {
    let sleep = || crate::command("sleep").arg("30").spawn().unwrap();
    let lives = |child: &mut Child| {
        std::thread::sleep(Duration::from_millis(400));
        child.try_wait().unwrap().is_none()
    };
    // The app has stopped it as usual, so the guard goes without doing anything.
    let mut child = sleep();
    drop(Guard::new(child.id()));
    assert!(lives(&mut child));
    // The app is gone, and with it the other end of the pipe.
    let mut guard = Guard::new(child.id()).unwrap();
    assert!(lives(&mut child));
    drop(guard.0.stdin.take());
    // A busy computer may take a moment.
    let end = Instant::now() + Duration::from_secs(10);
    while child.try_wait().unwrap().is_none() {
        assert!(Instant::now() < end, "the server is still there");
        std::thread::sleep(Duration::from_millis(20));
    }
}

#[test]
fn bounded_restarts_and_diagnostics() {
    let mut policy = Restarts::default();
    let now = Instant::now();
    for _ in 0..3 {
        assert!(policy.allow(now));
    }
    assert!(!policy.allow(now + Duration::from_secs(59)));
    assert!(policy.allow(now + Duration::from_secs(60)));
    assert_eq!(diagnostic("panic: private details"), Some("panic:"));
    assert_eq!(diagnostic("CONTROL_TOKEN secret"), None);
}
