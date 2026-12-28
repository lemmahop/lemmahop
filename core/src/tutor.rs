// One tutor call: Claude Code CLI, a ChatGPT plan, Codex CLI, OpenRouter or an
// OpenAI-compatible server.
// Prompts travel through private files or HTTPS, never through command line arguments.
// Provider output is only used to pick an error code. It never reaches an error message.
use crate::chatgpt::{Plan, PLANS};
use crate::studio::{
    agent_network_error, cli_model, field, key_name, metered, service_url, validate_key,
};
use base64::{engine::general_purpose::STANDARD, Engine};
use serde_json::{json, Value};
use std::{
    collections::VecDeque,
    ffi::{OsStr, OsString},
    io::Read,
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    sync::{
        atomic::{AtomicBool, Ordering},
        mpsc::{self, RecvTimeoutError},
        Arc, Mutex, MutexGuard,
    },
    time::{Duration, Instant},
};

const SYSTEM_LIMIT: usize = 60_000;
const PROMPT_LIMIT: usize = 600_000;
const SCHEMA_LIMIT: usize = 100_000; // Linux refuses single arguments above 128 KiB.
const REPLY_LIMIT: usize = 32_000_000;
const LOG_LIMIT: usize = 64_000;
pub(crate) const TICK: Duration = Duration::from_millis(20);
#[cfg(unix)]
const TERM_GRACE: Duration = Duration::from_millis(100);
const EXIT_GRACE: Duration = Duration::from_secs(1);

type Emit<'a> = &'a mut dyn FnMut(Value);

// Messages are fixed text, so nothing from a provider can leak through them. What a
// service said itself travels beside them, see said().
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) struct Fail {
    pub(crate) code: &'static str,
    pub(crate) message: &'static str,
}

pub(crate) const fn fail(code: &'static str, message: &'static str) -> Fail {
    Fail { code, message }
}
pub(crate) const LOGIN: Fail = fail(
    "login",
    "The tutor did not accept your sign-in. Sign in again or check the key in Settings.",
);
pub(crate) const LIMIT: Fail = fail(
    "limit",
    "Your tutor's usage limit is reached. Wait a while or choose another tutor in Settings.",
);
pub(crate) const OFFLINE: Fail = fail(
    "offline",
    "The tutor could not be reached. Check your connection and try again.",
);
pub(crate) const TIMEOUT: Fail = fail("timeout", "The tutor took too long. Try again.");
pub(crate) const CANCELLED: Fail = fail("cancelled", "Stopped.");
const MODEL: Fail = fail(
    "model",
    "This model is not available. Choose another model in Settings.",
);
// Nobody knows why, except perhaps the service.
pub(crate) const REFUSED: Fail = fail(
    "refused",
    "The tutor service refused the request. Check the connection in Settings.",
);
const FAILED: Fail = fail("failed", "The tutor could not answer. Try again.");
pub(crate) const BUSY: Fail = fail(
    "failed",
    "The tutor service is busy. Try again in a few minutes.",
);
const EMPTY: Fail = fail("failed", "The tutor sent an empty answer. Try again.");
const TOO_LONG: Fail = fail("input", "This is too long for the tutor. Shorten it.");
const SCHEMA: Fail = fail(
    "input",
    "The tutor does not accept this answer format. Update Lemmahop and your tutor.",
);
pub(crate) const DISK: Fail = fail(
    "failed",
    "Lemmahop could not write a temporary file. Check your free disk space.",
);

// ---- Cancelling ----

#[derive(Default)]
struct Calls {
    active: Vec<(String, Arc<AtomicBool>)>,
    // Cancels that overtook their request. They expire, so that a late cancel
    // for a finished call cannot stop an unrelated call much later.
    early: VecDeque<(String, Instant)>,
}
static CALLS: Mutex<Calls> = Mutex::new(Calls {
    active: vec![],
    early: VecDeque::new(),
});
const EARLY_LIFE: Duration = Duration::from_secs(30);

fn calls() -> MutexGuard<'static, Calls> {
    CALLS.lock().unwrap_or_else(|e| e.into_inner())
}

pub(crate) struct Ticket(pub(crate) Arc<AtomicBool>);
impl Ticket {
    pub(crate) fn new(id: &str) -> Self {
        let mut calls = calls();
        calls.early.retain(|(_, at)| at.elapsed() < EARLY_LIFE);
        let before = calls.early.len();
        calls.early.retain(|(name, _)| name != id);
        let flag = Arc::new(AtomicBool::new(calls.early.len() < before));
        calls.active.push((id.into(), flag.clone()));
        Ticket(flag)
    }
}
impl Drop for Ticket {
    fn drop(&mut self) {
        calls()
            .active
            .retain(|(_, flag)| !Arc::ptr_eq(flag, &self.0));
    }
}

/// Ends the call with this id. Unknown ids are remembered briefly, because a
/// cancel can arrive before its request.
pub fn cancel(id: &str) {
    if id.is_empty() || id.chars().count() > 64 {
        return;
    }
    let mut calls = calls();
    let mut found = false;
    for (name, flag) in &calls.active {
        if name == id {
            flag.store(true, Ordering::SeqCst);
            found = true;
        }
    }
    if !found {
        if calls.early.len() >= 64 {
            calls.early.pop_front();
        }
        calls.early.push_back((id.into(), Instant::now()));
    }
}

/// Ends every call and waits briefly for the child processes. For app exit.
pub fn stop() {
    for (_, flag) in &calls().active {
        flag.store(true, Ordering::SeqCst);
    }
    let start = Instant::now();
    while start.elapsed() < Duration::from_secs(1) && !calls().active.is_empty() {
        std::thread::sleep(TICK);
    }
}

// ---- Time limits ----

#[derive(Clone, Copy)]
pub(crate) struct Limits {
    idle: Duration,
    total: Duration,
    whole: Duration, // for answers that arrive in one piece
}

struct Clock {
    cancelled: Arc<AtomicBool>,
    limits: Limits,
    streaming: bool,
    start: Instant,
    last: Instant,
}
impl Clock {
    fn touch(&mut self) {
        self.last = Instant::now();
    }
    fn check(&self) -> Result<(), Fail> {
        if self.cancelled.load(Ordering::SeqCst) {
            return Err(CANCELLED);
        }
        let late = if self.streaming {
            self.start.elapsed() > self.limits.total || self.last.elapsed() > self.limits.idle
        } else {
            self.start.elapsed() > self.limits.whole
        };
        if late {
            return Err(TIMEOUT);
        }
        Ok(())
    }
}

// ---- Finding the CLIs ----

pub(crate) struct Setup {
    pub(crate) path: OsString,
    pub(crate) places: Vec<PathBuf>,
    pub(crate) limits: Limits,
}
impl Setup {
    pub(crate) fn system() -> Self {
        let home = std::env::var_os("HOME")
            .or_else(|| std::env::var_os("USERPROFILE"))
            .map(PathBuf::from)
            .unwrap_or_default();
        Setup {
            path: std::env::var_os("PATH").unwrap_or_default(),
            places: places(&home, std::env::var_os("USER").as_deref()),
            limits: Limits {
                idle: Duration::from_secs(150),
                // A practice tool is a whole program, and some models think long.
                total: Duration::from_secs(1200),
                whole: Duration::from_secs(300),
            },
        }
    }
    pub(crate) fn find(&self, name: &str) -> Option<PathBuf> {
        std::env::split_paths(&self.path)
            .chain(self.places.iter().cloned())
            .filter(|dir| dir.is_absolute())
            .flat_map(|dir| {
                let suffixes: &[&str] = if cfg!(windows) {
                    &[".exe", ".cmd"]
                } else {
                    &[""]
                };
                suffixes.iter().map(move |s| dir.join(format!("{name}{s}")))
            })
            .find(|file| runnable(file))
    }
    // Many CLIs are Node scripts, so node must be reachable as well.
    pub(crate) fn command(&self, program: &Path) -> Command {
        let mut cmd = crate::command(program);
        let dirs = program
            .parent()
            .map(Path::to_path_buf)
            .into_iter()
            .chain(std::env::split_paths(&self.path))
            .chain(self.places.iter().cloned());
        if let Ok(path) = std::env::join_paths(dirs) {
            cmd.env("PATH", path);
        }
        cmd
    }
}

fn places(home: &Path, user: Option<&OsStr>) -> Vec<PathBuf> {
    let mut list: Vec<PathBuf> = [
        ".local/bin",
        ".claude/local",
        ".npm-global/bin",
        ".bun/bin",
        ".volta/bin",
    ]
    .iter()
    .map(|dir| home.join(dir))
    .collect();
    let mut nodes: Vec<PathBuf> = std::fs::read_dir(home.join(".nvm/versions/node"))
        .into_iter()
        .flatten()
        .flatten()
        .map(|entry| entry.path())
        .collect();
    nodes.sort_by_key(|dir| {
        let name = dir.file_name().unwrap_or_default().to_string_lossy();
        let version: Vec<u32> = name
            .trim_start_matches('v')
            .split('.')
            .map(|n| n.parse().unwrap_or(0))
            .collect();
        std::cmp::Reverse(version)
    });
    list.extend(nodes.into_iter().map(|dir| dir.join("bin")));
    list.extend(["/opt/homebrew/bin", "/usr/local/bin"].map(PathBuf::from));
    list.push(home.join(".nix-profile/bin"));
    if let Some(user) = user.filter(|user| !user.is_empty()) {
        list.push(Path::new("/etc/profiles/per-user").join(user).join("bin"));
    }
    list.push("/run/current-system/sw/bin".into());
    list
}

fn runnable(file: &Path) -> bool {
    let Ok(meta) = std::fs::metadata(file) else {
        return false;
    };
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        meta.is_file() && meta.permissions().mode() & 0o111 != 0
    }
    #[cfg(not(unix))]
    meta.is_file()
}

// ---- Child processes ----

// Owns a CLI and everything it starts. Dropping it ends the whole process group.
struct Running {
    child: Child,
    ended: bool,
}
impl Running {
    // Looks without collecting the exit status. The process id therefore stays
    // reserved until drop, and the group signal cannot hit a stranger.
    #[cfg(unix)]
    fn exited(&mut self) -> bool {
        unsafe {
            let mut info: libc::siginfo_t = std::mem::zeroed();
            let options = libc::WEXITED | libc::WNOHANG | libc::WNOWAIT;
            libc::waitid(libc::P_PID, self.child.id() as _, &mut info, options) != 0
                || info.si_pid() != 0
        }
    }
    #[cfg(not(unix))]
    fn exited(&mut self) -> bool {
        !matches!(self.child.try_wait(), Ok(None))
    }
    #[cfg(unix)]
    fn signal(&self, signal: i32) -> bool {
        unsafe { libc::kill(-(self.child.id() as libc::pid_t), signal) == 0 }
    }
    // Returns the exit code, or None when a signal ended the program.
    fn end(&mut self) -> Option<i32> {
        self.ended = true;
        #[cfg(unix)]
        {
            if !self.exited() {
                self.signal(libc::SIGTERM);
                let start = Instant::now();
                while start.elapsed() < TERM_GRACE && !self.exited() {
                    std::thread::sleep(Duration::from_millis(5));
                }
            }
            self.signal(libc::SIGKILL);
        }
        #[cfg(not(unix))]
        let _ = self.child.kill();
        let code = self.child.wait().ok().and_then(|status| status.code());
        // Helpers must be gone before their working folder is removed.
        #[cfg(unix)]
        {
            let start = Instant::now();
            while start.elapsed() < TERM_GRACE && self.signal(0) {
                std::thread::sleep(Duration::from_millis(2));
            }
        }
        code
    }
}
impl Drop for Running {
    fn drop(&mut self) {
        // After end() the process id may already belong to someone else.
        if !self.ended {
            self.end();
        }
    }
}

struct Ended {
    code: Option<i32>,
    log: String,
}

// Runs a CLI and hands over each line of its output. `line` returns true once the
// answer is complete. The working folder must outlive this call.
fn drive(
    mut cmd: Command,
    dir: &Path,
    input: &[u8],
    clock: &mut Clock,
    line: &mut dyn FnMut(&[u8]) -> Result<bool, Fail>,
) -> Result<Ended, Fail> {
    clock.check()?;
    clock.touch();
    let file = dir.join("input");
    std::fs::write(&file, input).map_err(|_| DISK)?;
    cmd.current_dir(dir)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    #[cfg(unix)]
    std::os::unix::process::CommandExt::process_group(&mut cmd, 0);
    let mut tries = 0;
    let child = loop {
        cmd.stdin(std::fs::File::open(&file).map_err(|_| DISK)?);
        match cmd.spawn() {
            Ok(child) => break child,
            // The CLI may be replacing itself with an update right now.
            Err(e) if e.kind() == std::io::ErrorKind::ExecutableFileBusy && tries < 20 => {
                tries += 1;
                std::thread::sleep(TICK);
            }
            Err(_) => {
                return Err(fail(
                    "failed",
                    "The tutor program could not be started. Install it again.",
                ))
            }
        }
    };
    let mut child = Running {
        child,
        ended: false,
    };
    let mut stdout = child.child.stdout.take().unwrap();
    let mut stderr = child.child.stderr.take().unwrap();
    let (tx, rx) = mpsc::sync_channel::<Vec<u8>>(64);
    std::thread::spawn(move || {
        let mut buf = [0; 16384];
        while let Ok(n @ 1..) = stdout.read(&mut buf) {
            if tx.send(buf[..n].to_vec()).is_err() {
                break;
            }
        }
    });
    // Always drained, so that a chatty CLI cannot block. Only the end is kept.
    let (log_tx, log_rx) = mpsc::channel();
    std::thread::spawn(move || {
        let mut buf = [0; 16384];
        let mut log = Vec::new();
        while let Ok(n @ 1..) = stderr.read(&mut buf) {
            log.extend_from_slice(&buf[..n]);
            if log.len() > LOG_LIMIT {
                log.drain(..log.len() - LOG_LIMIT);
            }
        }
        let _ = log_tx.send(log);
    });

    let mut buf: Vec<u8> = Vec::new();
    let mut total = 0;
    let mut open = true;
    let mut done: Option<Instant> = None;
    let mut exit: Option<Instant> = None;
    loop {
        clock.check()?;
        let chunk = if open {
            rx.recv_timeout(TICK)
        } else {
            std::thread::sleep(Duration::from_millis(5));
            Err(RecvTimeoutError::Timeout)
        };
        match chunk {
            Ok(chunk) => {
                clock.touch();
                total += chunk.len();
                if total > REPLY_LIMIT {
                    return Err(FAILED);
                }
                let mut rest = &chunk[..];
                while let Some(at) = rest.iter().position(|b| *b == b'\n') {
                    buf.extend_from_slice(&rest[..at]);
                    rest = &rest[at + 1..];
                    if line(&buf)? {
                        done.get_or_insert_with(Instant::now);
                    }
                    buf.clear();
                }
                buf.extend_from_slice(rest);
                continue;
            }
            Err(RecvTimeoutError::Disconnected) => open = false,
            Err(RecvTimeoutError::Timeout) => {}
        }
        if child.exited() {
            // A helper that left the group can keep the pipe open. Do not wait for it.
            let since = exit.get_or_insert_with(Instant::now).elapsed();
            if !open || since > Duration::from_millis(300) {
                break;
            }
        }
        if done.is_some_and(|at| at.elapsed() > EXIT_GRACE) {
            break;
        }
    }
    if !buf.is_empty() {
        line(&buf)?;
    }
    let code = child.end();
    let log = log_rx
        .recv_timeout(Duration::from_millis(300))
        .unwrap_or_default();
    Ok(Ended {
        code,
        log: String::from_utf8_lossy(&log).into_owned(),
    })
}

fn workspace() -> Result<tempfile::TempDir, Fail> {
    let mut builder = tempfile::Builder::new();
    builder.prefix("lemmahop-tutor-");
    #[cfg(unix)]
    builder
        .permissions(<std::fs::Permissions as std::os::unix::fs::PermissionsExt>::from_mode(0o700));
    builder.tempdir().map_err(|_| DISK)
}

// ---- Error codes ----

// Sorts diagnostics into a code. Only for text from a CLI or a server, never for
// an answer. More specific causes come first.
fn classify(log: &str) -> Option<Fail> {
    let log = log.to_lowercase();
    let has = |list: &[&str]| list.iter().any(|marker| log.contains(marker));
    if has(&[
        "usage limit",
        "rate limit",
        "rate_limit",
        "spend limit",
        "session limit",
        "hit your",
        "limit reached",
        "credit balance",
        "insufficient credits",
        "extra usage",
        "quota",
        "too many requests",
        "status 429",
    ]) {
        return Some(LIMIT);
    }
    if has(&[
        "prompt is too long",
        "context length",
        "context_length",
        "context window",
        "maximum context",
    ]) {
        return Some(TOO_LONG);
    }
    if log.contains("model")
        && has(&[
            "not exist",
            "not found",
            "not_found",
            "not supported",
            "unknown model",
            "invalid model",
            "not a valid model",
            "unrecognized_model",
            "selected model",
        ])
    {
        return Some(MODEL);
    }
    if has(&[
        "not logged in",
        "/login",
        "codex login",
        "unauthorized",
        "invalid api key",
        "incorrect api key",
        "api key not valid",
        "api key expired",
        "api_key_invalid",
        "token expired",
        "token_expired",
        "token has expired",
        "session expired",
        "session has expired",
        "invalid x-api-key",
        "authentication",
        "oauth token",
        "status 401",
        "status 403",
    ]) {
        return Some(LOGIN);
    }
    if agent_network_error(&log) || has(&["econnrefused", "unable to connect"]) {
        return Some(OFFLINE);
    }
    if has(&["timed out", "timeout"]) {
        return Some(TIMEOUT);
    }
    if has(&["overloaded", "high demand"]) {
        return Some(BUSY);
    }
    None
}

// ---- Claude ----

#[derive(Clone, Copy, PartialEq)]
enum Mode {
    Lean,   // own system prompt, no settings
    User,   // same, with the learner's settings, for people with a key helper
    Legacy, // the arguments studio.rs uses, for older versions
}

struct Ask<'a> {
    model: &'a str,
    system: &'a str,
    prompt: &'a str,
    image: &'a str, // checked base64, may be empty
    schema: Option<&'a Value>,
    stream: bool,
    research: bool, // may search the web
}
impl Ask<'_> {
    // For providers without a separate system prompt.
    fn joined(&self) -> String {
        if self.system.is_empty() {
            return self.prompt.into();
        }
        format!("{}\n\n{}", self.system, self.prompt)
    }
    fn media(&self) -> &'static str {
        // The first three bytes of every JPEG, in base64.
        if self.image.starts_with("/9j/") {
            JPEG
        } else {
            "image/png"
        }
    }
}
const JPEG: &str = "image/jpeg";

// What the web search of a tutor returned. The page makes links only from these, so
// an invented address never becomes one.
#[derive(Default)]
struct Pages(Vec<Value>);
impl Pages {
    fn note(&mut self, page: &Value) {
        let url = field(page, "url");
        let web = url.starts_with("https://") || url.starts_with("http://");
        let new = self.0.iter().all(|p| p["url"] != url);
        if web && new && url.len() <= 2000 && self.0.len() < 200 {
            let title: String = field(page, "title").chars().take(200).collect();
            self.0.push(json!({"url":url,"title":title}));
        }
    }
    fn all(&mut self, list: &Value) {
        for page in list.as_array().into_iter().flatten() {
            self.note(page);
        }
    }
    fn add(self, mut reply: Value) -> Value {
        if !self.0.is_empty() {
            reply["pages"] = Value::Array(self.0);
        }
        reply
    }
}

#[derive(Default)]
struct Claude {
    pages: Pages,
    text: String,
    structured: bool,
    resumed: bool,
    failure: Option<Fail>,
    result: Option<Value>,
}
impl Claude {
    fn line(&mut self, line: &[u8], ask: &Ask, emit: Emit) -> Result<bool, Fail> {
        let Ok(v) = serde_json::from_slice::<Value>(line) else {
            return Ok(false);
        };
        match v["type"].as_str().unwrap_or("") {
            "stream_event" => {
                let event = &v["event"];
                match event["type"].as_str().unwrap_or("") {
                    "message_start" => {
                        if !std::mem::take(&mut self.resumed) {
                            self.text.clear();
                        }
                    }
                    "content_block_start" => {
                        let block = &event["content_block"];
                        self.structured =
                            block["type"] == "tool_use" && block["name"] == "StructuredOutput";
                    }
                    "content_block_delta" => {
                        let delta = &event["delta"];
                        if delta["type"] == "text_delta" {
                            let text = delta["text"].as_str().unwrap_or("");
                            self.text.push_str(text);
                            // With a schema, plain text is only chatter around the object.
                            if ask.schema.is_none() && !text.is_empty() {
                                emit(json!({"text":text}));
                            }
                        } else if delta["type"] == "input_json_delta" && self.structured {
                            let part = delta["partial_json"].as_str().unwrap_or("");
                            if !part.is_empty() {
                                emit(json!({"json":part}));
                            }
                        }
                    }
                    _ => {}
                }
            }
            // The CLI asks for the rest after a lost connection or a length limit.
            // Its final result then holds only the last part.
            "user" => {
                self.resumed |= v["isSynthetic"] == true;
                let results = &v["tool_use_result"]["results"];
                for part in results.as_array().into_iter().flatten() {
                    self.pages.all(&part["content"]);
                }
            }
            "assistant" if v["error"].is_string() => {
                self.failure = match (v["error"].as_str().unwrap(), v["api_error"].as_str()) {
                    ("authentication_failed" | "oauth_org_not_allowed", _) => Some(LOGIN),
                    ("rate_limit" | "billing_error", _) => Some(LIMIT),
                    ("model_not_found", _) => Some(MODEL),
                    (_, Some("connection_failed")) => Some(OFFLINE),
                    _ => None,
                };
            }
            "assistant" => {
                for part in v["message"]["content"].as_array().into_iter().flatten() {
                    if part["name"] == "WebSearch" {
                        emit(json!({"looking":field(&part["input"], "query")}));
                    }
                }
            }
            // Waiting for a distant limit reset helps nobody.
            "system" if v["subtype"] == "api_retry" => {
                if v["error"] == "rate_limit"
                    && v["retry_delay_ms"].as_f64().unwrap_or(0.) > 20_000.
                {
                    return Err(LIMIT);
                }
            }
            "result" => {
                self.result = Some(v);
                return Ok(true);
            }
            _ => {}
        }
        Ok(false)
    }

    fn reply(self, ended: &Ended) -> Result<Value, Fail> {
        let Some(result) = self.result else {
            if ended.code == Some(127) {
                return Err(NODE);
            }
            return Err(self
                .failure
                .or_else(|| classify(&ended.log))
                .unwrap_or(STOPPED));
        };
        let text = field(&result, "result");
        if result["is_error"] == true {
            return Err(self.failure.unwrap_or_else(|| {
                match result["api_error_status"].as_u64() {
                    Some(status) => http_fail(status as u16, text),
                    None => classify(text).unwrap_or(FAILED),
                }
            }));
        }
        let data = &result["structured_output"];
        let streamed = self.text.trim();
        let answer = if data.is_null() && streamed.ends_with(text) {
            streamed.to_string()
        } else if text.is_empty() && !data.is_null() {
            data.to_string()
        } else {
            text.to_string()
        };
        let mut usage = result["usage"].clone();
        if let Some(models) = result["modelUsage"].as_object() {
            if models.len() == 1 && usage.is_object() {
                usage["context_window"] = models.values().next().unwrap()["contextWindow"].clone();
            }
        }
        let cost = result["total_cost_usd"].as_f64();
        Ok(self.pages.add(reply(&answer, data, &usage, cost)?))
    }
}

const NODE: Fail = fail(
    "missing",
    "The tutor program needs Node.js. Install Node.js and try again.",
);
const STOPPED: Fail = fail("failed", "The tutor stopped before finishing. Try again.");

fn reply(answer: &str, data: &Value, usage: &Value, cost: Option<f64>) -> Result<Value, Fail> {
    if answer.trim().is_empty() {
        return Err(EMPTY);
    }
    let mut reply: Value =
        serde_json::from_str(&metered(answer.trim(), usage, cost)).map_err(|_| FAILED)?;
    reply["data"] = data.clone();
    Ok(reply)
}

fn claude(setup: &Setup, ask: &Ask, clock: &mut Clock, emit: Emit) -> Result<Value, Fail> {
    let program = setup.find("claude").ok_or(fail(
        "missing",
        "Install Claude Code and sign in, or choose another tutor in Settings.",
    ))?;
    let mut mode = Mode::Lean;
    loop {
        clock.streaming = ask.stream && mode != Mode::Legacy;
        let dir = workspace()?;
        let mut cmd = setup.command(&program);
        let input = claude_input(&mut cmd, dir.path(), mode, ask)?;
        let mut state = Claude::default();
        let ended = drive(cmd, dir.path(), &input, clock, &mut |line| {
            state.line(line, ask, emit)
        })?;
        if state.result.is_none() && mode != Mode::Legacy {
            let log = ended.log.to_lowercase();
            if [
                "unknown option",
                "unknown argument",
                "unexpected argument",
                "invalid setting source",
            ]
            .iter()
            .any(|marker| log.contains(marker))
            {
                mode = Mode::Legacy;
                continue;
            }
            if log.contains("--json-schema is not") || log.contains("--json-schema must") {
                return Err(SCHEMA);
            }
        }
        let result = state.reply(&ended);
        if mode == Mode::Lean && matches!(result, Err(Fail { code: "login", .. })) {
            mode = Mode::User;
            continue;
        }
        // An old CLI answers in one piece. Pass it on as one event.
        if let (Mode::Legacy, None, Ok(reply)) = (mode, ask.schema, &result) {
            emit(json!({"text":reply["answer"]}));
        }
        return result;
    }
}

fn claude_input(cmd: &mut Command, dir: &Path, mode: Mode, ask: &Ask) -> Result<Vec<u8>, Fail> {
    let tools = if ask.research && mode != Mode::Legacy {
        cmd.args(["--allowedTools", "WebSearch"]);
        "WebSearch"
    } else {
        ""
    };
    cmd.args(["-p", "--tools", tools, "--no-session-persistence"]);
    if mode == Mode::Legacy {
        if !ask.image.is_empty() {
            return Err(fail(
                "failed",
                "Update Claude Code to send pictures, or ask without one.",
            ));
        }
        cmd.args(["--setting-sources", "user"]);
        cli_model(cmd, ask.model).map_err(|_| MODEL)?;
        cmd.args(["--output-format", "json"]);
        let mut prompt = ask.joined();
        if let Some(schema) = ask.schema {
            prompt.push_str("\n\nAnswer only with JSON that matches this JSON Schema:\n");
            prompt.push_str(&schema.to_string());
        }
        return Ok(prompt.into_bytes());
    }
    let sources = if mode == Mode::User { "user" } else { "" };
    cmd.args(["--setting-sources", sources]);
    cmd.args(["--disable-slash-commands", "--disallowedTools", "mcp__*"]);
    // Arguments are visible to every program on this computer. Use a private file.
    if ask.system.is_empty() {
        cmd.args(["--system-prompt", ""]);
    } else {
        std::fs::write(dir.join("system"), ask.system).map_err(|_| DISK)?;
        cmd.args(["--system-prompt-file", "system"]);
    }
    cli_model(cmd, ask.model).map_err(|_| MODEL)?;
    if let Some(schema) = ask.schema {
        // The CLI refuses schemas that name a dialect it has not loaded.
        let mut schema = schema.clone();
        if let Some(map) = schema.as_object_mut() {
            map.remove("$schema");
        }
        cmd.args(["--json-schema", &schema.to_string()]);
    }
    // Also for calls without streaming: only this format has reliable error
    // categories and the complete text of an answer that needed several parts.
    cmd.args([
        "--output-format",
        "stream-json",
        "--include-partial-messages",
        "--verbose",
    ]);
    // Ten retries with growing pauses would hide a clear error for minutes.
    if std::env::var_os("CLAUDE_CODE_MAX_RETRIES").is_none() {
        cmd.env("CLAUDE_CODE_MAX_RETRIES", "3");
    }
    if ask.image.is_empty() {
        return Ok(ask.prompt.into());
    }
    cmd.args(["--input-format", "stream-json"]);
    let mut content = vec![json!({"type":"image","source":
        {"type":"base64","media_type":ask.media(),"data":ask.image}})];
    if !ask.prompt.is_empty() {
        content.push(json!({"type":"text","text":ask.prompt}));
    }
    let message = json!({"type":"user","message":{"role":"user","content":content}});
    Ok(format!("{message}\n").into_bytes())
}

// ---- Codex ----

fn codex(
    setup: &Setup,
    ask: &Ask,
    picture: Option<&[u8]>,
    clock: &mut Clock,
    emit: Emit,
) -> Result<Value, Fail> {
    let program = setup.find("codex").ok_or(fail(
        "missing",
        "Install Codex and sign in, or choose another tutor in Settings.",
    ))?;
    clock.streaming = false; // Codex reports nothing until the answer is complete.
    let dir = workspace()?;
    let mut cmd = setup.command(&program);
    cmd.arg("exec");
    if let Some(picture) = picture {
        let name = if ask.media() == JPEG {
            "work.jpg"
        } else {
            "work.png"
        };
        // Must not stand right before "-", which would count as a second picture.
        std::fs::write(dir.path().join(name), picture).map_err(|_| DISK)?;
        cmd.args(["-i", name]);
    }
    cmd.args([
        "--ephemeral",
        "--ignore-user-config",
        "-c",
        "features.shell_tool=false",
        "-c",
        if ask.research {
            "web_search=\"live\""
        } else {
            "web_search=\"disabled\""
        },
        "--skip-git-repo-check",
        "--sandbox",
        "read-only",
    ]);
    cli_model(&mut cmd, ask.model).map_err(|_| MODEL)?;
    cmd.args(["--json", "--output-last-message", "final.txt", "-"]);
    let mut usage = Value::Null;
    let mut text = String::new();
    let mut problem = String::new();
    let mut pages = Pages::default();
    let ended = drive(
        cmd,
        dir.path(),
        ask.joined().as_bytes(),
        clock,
        &mut |line| {
            let Ok(mut v) = serde_json::from_slice::<Value>(line) else {
                return Ok(false);
            };
            match v["type"].as_str().unwrap_or("") {
                "item.completed" if v["item"]["type"] == "agent_message" => {
                    text = field(&v["item"], "text").into()
                }
                "item.completed" if v["item"]["type"] == "web_search" => {
                    pages.all(&v["item"]["results"]);
                    emit(json!({"looking":field(&v["item"], "query")}));
                }
                "turn.completed" => {
                    usage = v["usage"].take();
                    problem.clear();
                }
                "turn.failed" => problem = field(&v["error"], "message").into(),
                "error" => problem = field(&v, "message").into(),
                _ => {}
            }
            Ok(false)
        },
    );
    let ended = match ended {
        // Codex keeps reconnecting without a network. Name the real cause.
        Err(TIMEOUT) => return Err(classify(&problem).unwrap_or(TIMEOUT)),
        other => other?,
    };
    if ended.code != Some(0) {
        if ended.code == Some(127) {
            return Err(NODE);
        }
        // Its log mentions failed connections on every run, so prefer the event.
        let log = if problem.is_empty() {
            &ended.log
        } else {
            &problem
        };
        return Err(classify(log).unwrap_or(STOPPED));
    }
    if let Ok(file) = std::fs::File::open(dir.path().join("final.txt")) {
        let mut last = Vec::new();
        let _ = file.take(REPLY_LIMIT as u64).read_to_end(&mut last);
        let last = String::from_utf8_lossy(&last);
        if !last.trim().is_empty() {
            text = last.trim().into();
        }
    }
    let result = pages.add(reply(&text, &Value::Null, &usage, None)?);
    emit(json!({"text":result["answer"]}));
    Ok(result)
}

// ---- HTTP ----

enum Net {
    Open,
    Bytes(Vec<u8>),
    End,
    Status(u16, String),
    Broken(Fail),
}

pub(crate) fn http_fail(status: u16, body: &str) -> Fail {
    let known = classify(body);
    match status {
        401 | 403 => LOGIN,
        402 | 429 => LIMIT,
        408 | 504 => TIMEOUT,
        413 => TOO_LONG,
        404 if known != Some(MODEL) => fail(
            "failed",
            "The tutor address was not found. Check it in Settings.",
        ),
        400..=499 => known.unwrap_or(REFUSED),
        500..=599 => BUSY,
        _ => fail(
            "failed",
            "The tutor address did not answer as expected. Check it in Settings.",
        ),
    }
}

// The words of the service for the learner, who can then see what is wrong. Anything
// that could be a key or a token is left out.
pub(crate) fn said(status: u16, body: &str) -> Value {
    let v: Value = serde_json::from_str(body).unwrap_or_default();
    let v = if v.is_array() { &v[0] } else { &v };
    let error = [&v["error"], v].into_iter().find(|e| e.is_object());
    let get = |name: &str| error.map_or("", |e| field(e, name));
    let words = [get("message"), field(v, "detail"), field(v, "error")];
    let words = match words.into_iter().find(|text| !text.trim().is_empty()) {
        Some(text) => text,
        // Not a whole web page.
        None if v.is_null() && !body.trim_start().starts_with('<') => body,
        None => "",
    };
    let secret = |word: &str| {
        word.trim_start_matches(|c: char| !c.is_alphanumeric())
            .starts_with("sk-")
            || word.len() >= 40 && word.bytes().any(|b| b.is_ascii_digit()) && !word.contains("://")
    };
    let mut text = words
        .split_whitespace()
        .map(|word| if secret(word) { "…" } else { word })
        .collect::<Vec<_>>()
        .join(" ");
    if text.chars().count() > 300 {
        text = text.chars().take(299).chain(['…']).collect();
    }
    let status = if status == 0 {
        String::new()
    } else {
        status.to_string()
    };
    let code = [status.as_str(), get("code"), get("param")]
        .into_iter()
        .filter(|part| !part.is_empty() && part.len() <= 80 && !secret(part))
        .collect::<Vec<_>>()
        .join(", ");
    json!({"said": match (text.is_empty(), code.is_empty()) {
        (true, _) => code,
        (_, true) => text,
        _ => format!("{text} ({code})"),
    }})
}

fn transport(e: &ureq::Transport) -> Fail {
    use ureq::ErrorKind::*;
    match e.kind() {
        BadHeader => LOGIN, // the key is the only variable header
        Io if e.to_string().contains("timed out") => TIMEOUT,
        InvalidUrl | UnknownScheme => ADDRESS,
        Dns => fail(
            "offline",
            "No server was found under this address. Check it for typing mistakes, and your connection.",
        ),
        ConnectionFailed => {
            let text = e.to_string().to_lowercase();
            if ["certificate", "tls", "corrupt message"].iter().any(|s| text.contains(s)) {
                fail(
                    "offline",
                    "The server answered, but not over a secure connection that this computer trusts. Check https:// and the certificate.",
                )
            } else {
                fail("offline", "Nothing answers at this address. Is the server running?")
            }
        }
        _ => OFFLINE,
    }
}
const ADDRESS: Fail = fail(
    "input",
    "Check the tutor address in Settings. Use https://, or http:// on this computer.",
);

// The request runs on its own thread, because a blocked read cannot be interrupted.
// Once the receiver is gone, the next data or the read timeout closes the connection.
fn post(request: ureq::Request, body: Value) -> mpsc::Receiver<Net> {
    let (tx, rx) = mpsc::sync_channel(64);
    std::thread::spawn(move || {
        let response = match request.send_json(body) {
            Ok(response) if response.status() < 300 => response,
            Ok(response) | Err(ureq::Error::Status(_, response)) => {
                let status = response.status();
                let mut text = Vec::new();
                let _ = response.into_reader().take(64_000).read_to_end(&mut text);
                let text = String::from_utf8_lossy(&text).into_owned();
                let _ = tx.send(Net::Status(status, text));
                return;
            }
            Err(ureq::Error::Transport(e)) => {
                let _ = tx.send(Net::Broken(transport(&e)));
                return;
            }
        };
        if tx.send(Net::Open).is_err() {
            return;
        }
        let mut reader = response.into_reader();
        let mut buf = [0; 16384];
        loop {
            let message = match reader.read(&mut buf) {
                Ok(0) => Net::End,
                Ok(n) => Net::Bytes(buf[..n].to_vec()),
                Err(e) if e.kind() == std::io::ErrorKind::Interrupted => continue,
                Err(_) => Net::Broken(OFFLINE),
            };
            let more = matches!(message, Net::Bytes(_));
            if tx.send(message).is_err() || !more {
                return;
            }
        }
    });
    rx
}

// Some servers send a list of parts instead of one string.
fn content(v: &Value) -> String {
    match v {
        Value::String(text) => text.clone(),
        Value::Array(parts) => parts
            .iter()
            .filter(|part| part["type"] == "text")
            .filter_map(|part| part["text"].as_str())
            .collect(),
        _ => String::new(),
    }
}

// Errors can also arrive inside a successful response.
fn embedded(v: &Value) -> Option<Fail> {
    let error = v.get("error").filter(|error| !error.is_null())?;
    let code = error["code"].as_u64().filter(|n| (400..600).contains(n));
    Some(match code {
        Some(code) => http_fail(code as u16, &error.to_string()),
        None => classify(&error.to_string()).unwrap_or(FAILED),
    })
}

#[derive(Default)]
struct Events {
    line: Vec<u8>,
    data: String,
    text: String,
    usage: Value,
    seen: bool,      // at least one JSON event arrived
    finished: bool,  // the server named a reason for ending
    closed: bool,    // [DONE]
    aside: Vec<u64>, // messages of the Responses API that only say what comes next
    plan: bool,      // the events of the Responses API
    pages: Pages,
}
impl Events {
    // Works on bytes and decodes whole lines, so split characters stay intact.
    fn feed(&mut self, bytes: &[u8], emit: Emit) -> Result<(), Fail> {
        for byte in bytes {
            if *byte != b'\n' {
                self.line.push(*byte);
                continue;
            }
            let line = std::mem::take(&mut self.line);
            self.take(&line, emit)?;
            if self.closed {
                return Ok(());
            }
        }
        Ok(())
    }
    fn take(&mut self, line: &[u8], emit: Emit) -> Result<(), Fail> {
        let line = String::from_utf8_lossy(line.strip_suffix(b"\r").unwrap_or(line));
        if let Some(data) = line.strip_prefix("data:") {
            if !self.data.is_empty() {
                self.data.push('\n');
            }
            self.data.push_str(data.strip_prefix(' ').unwrap_or(data));
            return Ok(());
        }
        if !line.is_empty() {
            return Ok(()); // comments, event names and ids
        }
        self.dispatch(emit)
    }
    fn dispatch(&mut self, emit: Emit) -> Result<(), Fail> {
        let data = std::mem::take(&mut self.data);
        if data.trim() == "[DONE]" {
            self.closed = true;
            return Ok(());
        }
        let Ok(mut v) = serde_json::from_str::<Value>(&data) else {
            return Ok(());
        };
        self.seen = true;
        if self.plan {
            return self.response(v, emit);
        }
        if let Some(error) = embedded(&v) {
            emit(said(0, &data));
            return Err(error);
        }
        if v["usage"].is_object() {
            self.usage = v["usage"].take();
        }
        let choice = &v["choices"][0];
        let text = content(&choice["delta"]["content"]);
        if !text.is_empty() {
            self.text.push_str(&text);
            emit(json!({"text":text}));
        }
        self.finished |= choice["finish_reason"].is_string();
        Ok(())
    }
    fn response(&mut self, mut v: Value, emit: Emit) -> Result<(), Fail> {
        let place = v["output_index"].as_u64().unwrap_or(0);
        match field(&v, "type") {
            "response.output_item.added" if v["item"]["phase"] == "commentary" => {
                self.aside.push(place)
            }
            "response.output_text.delta" if !self.aside.contains(&place) => {
                let text = v["delta"].as_str().unwrap_or("");
                self.text.push_str(text);
                emit(json!({"text":text}));
            }
            "response.output_item.added" if v["item"]["type"] == "web_search_call" => {
                emit(json!({"looking":""}));
            }
            "response.output_item.done" if v["item"]["type"] == "web_search_call" => {
                let action = &v["item"]["action"];
                let query = action["query"].as_str().or(action["queries"][0].as_str());
                emit(json!({"looking":query.unwrap_or("")}));
            }
            "response.output_text.annotation.added" => self.pages.note(&v["annotation"]),
            "response.output_item.done" => {
                for part in v["item"]["content"].as_array().into_iter().flatten() {
                    self.pages.all(&part["annotations"]);
                }
            }
            "response.completed" => {
                self.usage = v["response"]["usage"].take();
                self.finished = true;
            }
            "response.failed" | "response.incomplete" | "error" => {
                let error = [
                    &v["response"]["error"],
                    &v["response"]["incomplete_details"],
                    &v["error"],
                    &v,
                ]
                .into_iter()
                .find(|e| !e.is_null())
                .map(Value::to_string)
                .unwrap_or_default();
                emit(said(0, &error));
                return Err(crate::chatgpt::reason(&error)
                    .or_else(|| classify(&error))
                    .unwrap_or(FAILED));
            }
            _ => {}
        }
        Ok(())
    }
    fn finish(&mut self, emit: Emit) -> Result<(), Fail> {
        let line = std::mem::take(&mut self.line);
        self.take(&line, emit)?;
        if !self.closed {
            self.dispatch(emit)?;
        }
        if self.closed || self.finished {
            return Ok(());
        }
        if !self.seen {
            return Err(http_fail(0, "")); // a web page or something else entirely
        }
        Err(OFFLINE) // cut off, so do not present half an answer as complete
    }
}

fn service(ask: &Ask, url: &str, key: &str, clock: &mut Clock, emit: Emit) -> Result<Value, Fail> {
    let limits = clock.limits;
    let agent = ureq::AgentBuilder::new()
        .redirects(0)
        .timeout_connect(Duration::from_secs(20).min(limits.whole))
        .timeout_write(limits.idle)
        .timeout_read(if ask.stream {
            limits.idle
        } else {
            limits.whole
        })
        .build();
    let mut messages = vec![];
    if !ask.system.is_empty() {
        messages.push(json!({"role":"system","content":ask.system}));
    }
    let question = if ask.image.is_empty() {
        json!(ask.prompt)
    } else {
        let url = format!("data:{};base64,{}", ask.media(), ask.image);
        json!([
            {"type":"text","text":ask.prompt},
            {"type":"image_url","image_url":{"url":url}}
        ])
    };
    messages.push(json!({"role":"user","content":question}));
    let mut body = json!({"model":ask.model,"messages":messages});
    if ask.stream {
        body["stream"] = json!(true);
        body["stream_options"] = json!({"include_usage":true});
    }
    let send = |body: &Value| {
        let mut request = agent.post(url);
        if !key.is_empty() {
            request = request.set("Authorization", &format!("Bearer {key}"));
        }
        post(request, body.clone())
    };
    clock.streaming = ask.stream;
    let mut rx = send(&body);
    let mut events = Events::default();
    let mut start = Vec::new(); // leading bytes, or a whole plain JSON reply
    let mut plain = None;
    let mut total = 0;
    loop {
        clock.check()?;
        let message = match rx.recv_timeout(TICK) {
            Ok(message) => message,
            Err(RecvTimeoutError::Timeout) => continue,
            Err(RecvTimeoutError::Disconnected) => return Err(FAILED),
        };
        clock.touch();
        match message {
            Net::Open => {}
            Net::Status(400 | 422, _) if body.get("stream_options").is_some() => {
                // Servers word this refusal in many ways, so simply try without it.
                body.as_object_mut().unwrap().remove("stream_options");
                rx = send(&body);
            }
            Net::Status(status, text) => {
                emit(said(status, &text));
                return Err(http_fail(status, &text));
            }
            Net::Broken(error) => return Err(error),
            Net::Bytes(bytes) => {
                total += bytes.len();
                if total > REPLY_LIMIT {
                    return Err(FAILED);
                }
                if plain != Some(false) {
                    start.extend_from_slice(&bytes);
                }
                if plain.is_none() {
                    plain = start
                        .iter()
                        .find(|byte| !byte.is_ascii_whitespace())
                        .map(|byte| *byte == b'{');
                    if plain == Some(false) {
                        events.feed(&std::mem::take(&mut start), emit)?;
                    }
                } else if plain == Some(false) {
                    events.feed(&bytes, emit)?;
                }
                if events.closed {
                    break;
                }
            }
            Net::End => {
                if plain == Some(false) {
                    events.finish(emit)?;
                }
                break;
            }
        }
    }
    if plain == Some(false) {
        return reply(&events.text, &Value::Null, &events.usage, None);
    }
    let v: Value = serde_json::from_slice(&start).map_err(|_| http_fail(0, ""))?;
    if let Some(error) = embedded(&v) {
        emit(said(0, &v.to_string()));
        return Err(error);
    }
    let text = content(&v["choices"][0]["message"]["content"]);
    let result = reply(&text, &Value::Null, &v["usage"], None)?;
    emit(json!({"text":result["answer"]}));
    Ok(result)
}

// ---- The learner's ChatGPT plan ----

const NO_SEARCH: &str =
    "You cannot search the web this time. If the answer needs it, say so instead of guessing.";

fn plan(plan: &Plan, ask: &Ask, clock: &mut Clock, emit: Emit) -> Result<Value, Fail> {
    let mut token = plan.access(None)?;
    let model = match ask.model {
        "" => plan.models()?.swap_remove(0),
        name => name.to_owned(),
    };
    clock.check()?;
    let agent = ureq::AgentBuilder::new()
        .redirects(0)
        .timeout_connect(Duration::from_secs(20).min(clock.limits.whole))
        .timeout_write(clock.limits.idle)
        .timeout_read(clock.limits.idle)
        .build();
    let mut content = vec![json!({"type":"input_text","text":ask.prompt})];
    if !ask.image.is_empty() {
        let url = format!("data:{};base64,{}", ask.media(), ask.image);
        content.push(json!({"type":"input_image","image_url":url}));
    }
    let mut body = json!({"model":model,"store":false,"stream":true,
        "input":[{"type":"message","role":"user","content":content}]});
    if !ask.system.is_empty() {
        body["instructions"] = json!(ask.system);
    }
    if let Some(schema) = ask.schema {
        body["text"] = json!({"format":
            {"type":"json_schema","name":"reply","strict":false,"schema":schema}});
    }
    if ask.research {
        body["tools"] = json!([{"type":"web_search"}]);
    }
    let send = |body: &Value, token: &str| {
        let request = agent
            .post(&format!("{}/responses", plan.api))
            .set("Authorization", &format!("Bearer {token}"));
        post(request, body.clone())
    };
    clock.streaming = true;
    let mut rx = send(&body, &token);
    let mut events = Events {
        plan: true,
        ..Default::default()
    };
    let (mut total, mut renewed) = (0, false);
    loop {
        clock.check()?;
        let message = match rx.recv_timeout(TICK) {
            Ok(message) => message,
            Err(RecvTimeoutError::Timeout) => continue,
            Err(RecvTimeoutError::Disconnected) => return Err(FAILED),
        };
        clock.touch();
        match message {
            Net::Open => {}
            Net::Status(status, text) => {
                let error = crate::chatgpt::refusal(status, &text);
                let turned_down = matches!(status, 400 | 403);
                let about = |word: &str| turned_down && text.contains(word);
                // Without a clear reason it can be anything the request does not need.
                let unclear = turned_down && error == REFUSED;
                let (tools, format) = (body["tools"].is_array(), body["text"].is_object());
                if tools && (about("web_search") || about("tools") || unclear && !about("schema")) {
                    // A model or a workspace without web search still answers.
                    body.as_object_mut().unwrap().remove("tools");
                    body["instructions"] = json!(format!("{}\n\n{NO_SEARCH}", ask.system).trim());
                } else if format && (about("schema") || unclear) {
                    // A schema it does not take can still be described in words.
                    body.as_object_mut().unwrap().remove("text");
                    let words = format!(
                        "{}\n\nAnswer only with JSON that matches this JSON Schema:\n{}",
                        ask.prompt,
                        ask.schema.unwrap_or(&Value::Null)
                    );
                    body["input"][0]["content"][0]["text"] = json!(words);
                } else if !renewed && (error == LOGIN || unclear) {
                    // Fails with LOGIN if the sign-in has ended.
                    renewed = true;
                    token = plan.access(Some(&token))?;
                } else {
                    emit(said(status, &text));
                    return Err(error);
                }
                rx = send(&body, &token);
            }
            Net::Broken(error) => return Err(error),
            Net::Bytes(bytes) => {
                total += bytes.len();
                if total > REPLY_LIMIT {
                    return Err(FAILED);
                }
                events.feed(&bytes, emit)?;
                if events.finished {
                    break;
                }
            }
            Net::End => {
                events.finish(emit)?;
                break;
            }
        }
    }
    let reply = reply(&events.text, &Value::Null, &events.usage, None)?;
    Ok(events.pages.add(reply))
}

// ---- Entry ----

/// Answers one request. Fails with `{"code","message"}`.
pub fn run(request: Value, mut on_event: impl FnMut(Value)) -> Result<Value, Value> {
    let mut words = Value::Null;
    call(&Setup::system(), &request, &mut |event| {
        if event["said"].is_string() {
            words = event["said"].clone();
        } else {
            on_event(event)
        }
    })
    .map_err(|e| json!({"code":e.code,"message":e.message,"said":words}))
}

/// One answer from the ChatGPT plan in one piece, for the older commands.
pub(crate) fn once(account: &str, model: &str, prompt: &str, image: &str) -> Result<Value, String> {
    static COUNT: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
    let id = format!("once-{}", COUNT.fetch_add(1, Ordering::Relaxed));
    let request = json!({"id":id,"provider":"chatgpt","account":account,"model":model,
        "prompt":prompt,"image":image});
    let mut words = String::new();
    call(&Setup::system(), &request, &mut |event| {
        words = field(&event, "said").into()
    })
    .map_err(|e| match e.code {
        // The page tries these again.
        "offline" => "Offline. The tutor could not be reached.".into(),
        "refused" if !words.is_empty() => format!("{} {words}", e.message),
        _ => e.message.into(),
    })
}

fn call(setup: &Setup, v: &Value, on_event: Emit) -> Result<Value, Fail> {
    const BAD: Fail = fail(
        "input",
        "Lemmahop could not build this request. Update Lemmahop.",
    );
    let id = v["id"].as_str().unwrap_or("");
    if id.is_empty() || id.chars().count() > 64 {
        return Err(BAD);
    }
    let ticket = Ticket::new(id);
    let mut clock = Clock {
        cancelled: ticket.0.clone(),
        limits: setup.limits,
        streaming: false,
        start: Instant::now(),
        last: Instant::now(),
    };
    clock.check()?;
    let system = field(v, "system");
    let prompt = field(v, "prompt");
    if system.len() > SYSTEM_LIMIT || prompt.len() > PROMPT_LIMIT {
        return Err(TOO_LONG);
    }
    let image = field(v, "image");
    if prompt.is_empty() && image.is_empty() {
        return Err(fail("input", "Enter a question first."));
    }
    let picture = if image.is_empty() {
        None
    } else {
        const PICTURE: Fail = fail("input", "Choose a smaller picture.");
        let bytes = STANDARD.decode(image).map_err(|_| PICTURE)?;
        // What the page draws is a PNG, and a JPEG where a PNG would be needlessly large.
        let known = bytes.starts_with(b"\x89PNG\r\n\x1a\n") || bytes.starts_with(b"\xff\xd8\xff");
        if bytes.len() > 6_291_456 || !known {
            return Err(PICTURE);
        }
        Some(bytes)
    };
    let schema = Some(&v["schema"]).filter(|schema| !schema.is_null());
    if schema.is_some_and(|s| !s.is_object() || s.to_string().len() > SCHEMA_LIMIT) {
        return Err(SCHEMA);
    }
    let model = field(v, "model");
    if model.len() > 160 || model.contains(['\n', '\r']) {
        return Err(MODEL);
    }
    let ask = Ask {
        model,
        system,
        prompt,
        image,
        schema,
        stream: v["stream"] == true,
        research: v["research"] == true,
    };
    let cancelled = ticket.0.clone();
    let mut emit = |event: Value| {
        let shown = ask.stream || event["said"].is_string();
        if shown && !cancelled.load(Ordering::SeqCst) {
            on_event(event);
        }
    };
    let result = match field(v, "provider") {
        "claude" => claude(setup, &ask, &mut clock, &mut emit),
        "codex" => codex(setup, &ask, picture.as_deref(), &mut clock, &mut emit),
        "chatgpt" => plan(PLANS.at(field(v, "account"))?, &ask, &mut clock, &mut emit),
        provider @ ("router" | "api") => {
            let url = service_url("chat", provider, field(v, "url")).map_err(|_| ADDRESS)?;
            let mut key = crate::vault::Secret::new(field(v, "key").into());
            if key.is_empty() && v["useSaved"] == true {
                const SAVED: Fail = fail(
                    "login",
                    "There is no saved key for this tutor. Enter one in Settings.",
                );
                key = crate::vault::read(&key_name("chat", &url))
                    .map_err(|_| {
                        fail(
                            "login",
                            "The saved key could not be read. Unlock your keyring or enter the key again.",
                        )
                    })?
                    .ok_or(SAVED)?;
            }
            validate_key(&key).map_err(|_| LOGIN)?;
            service(&ask, &url, &key, &mut clock, &mut emit)
        }
        _ => Err(BAD),
    };
    // A cancel during the last moments still wins.
    if ticket.0.load(Ordering::SeqCst) {
        return Err(CANCELLED);
    }
    result
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use std::{
        io::{BufRead, BufReader, Write},
        net::{TcpListener, TcpStream},
        os::unix::fs::PermissionsExt,
    };

    const PNG: &str = "iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAIAAAD8GO2jAAAAKklEQVR4nGO4IyJCU8QwasGoBaMWjFowasGoBaMWjFowasGoBaMWDBULAJ3LED3QqzauAAAAAElFTkSuQmCC";
    const JPG: &str = "/9j/4AAQSkZJRgABAQAAAQABAAD/2Q==";
    const SECRET: &str = "PRIVATE-QUESTION";
    const RESULT: &str = r#"{"type":"result","subtype":"success","is_error":false,"result":"Hello Bäume","usage":{"input_tokens":12,"output_tokens":9,"cache_read_input_tokens":3},"modelUsage":{"m":{"contextWindow":1000}},"total_cost_usd":0.5}"#;

    // Fake CLIs run in their own folder. $LAB points to it, so that they can leave
    // notes there: arguments, working folder, process ids.
    struct Lab {
        dir: tempfile::TempDir,
        setup: Setup,
    }
    impl Lab {
        fn new() -> Self {
            let dir = tempfile::tempdir().unwrap();
            let mut path = OsString::from(dir.path());
            path.push(":");
            path.push(std::env::var_os("PATH").unwrap());
            Lab {
                setup: Setup {
                    path,
                    places: vec![],
                    limits: Limits {
                        idle: Duration::from_secs(20),
                        total: Duration::from_secs(30),
                        whole: Duration::from_secs(20),
                    },
                },
                dir,
            }
        }
        fn cli(name: &str, script: &str) -> Self {
            let lab = Self::new();
            let head = format!(
                "#!/bin/sh\nLAB='{}'\npwd >> \"$LAB/folders\"\nprintf '%s\\n' \"$@\" '--end--' >> \"$LAB/args\"\n",
                lab.dir.path().display()
            );
            lab.file(name, &(head + script));
            lab
        }
        fn file(&self, name: &str, text: &str) {
            let path = self.dir.path().join(name);
            std::fs::write(&path, text).unwrap();
            std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).unwrap();
        }
        fn read(&self, name: &str) -> String {
            std::fs::read_to_string(self.dir.path().join(name)).unwrap_or_default()
        }
        fn ask(&self, v: Value) -> (Result<Value, Fail>, Vec<Value>) {
            let mut events = vec![];
            let result = call(&self.setup, &v, &mut |e| events.push(e));
            self.clean();
            (result, events)
        }
        // No working folder and no process may survive a call.
        fn clean(&self) {
            for folder in self.read("folders").lines() {
                assert!(!Path::new(folder).exists(), "left {folder}");
            }
            for pid in self.read("pids").lines() {
                let pid: i32 = pid.parse().unwrap();
                let end = Instant::now() + Duration::from_secs(2);
                while alive(pid) {
                    assert!(Instant::now() < end, "process {pid} survived");
                    std::thread::sleep(TICK);
                }
            }
        }
        fn wait_for(&self, name: &str) {
            let end = Instant::now() + Duration::from_secs(10);
            while self.read(name).is_empty() {
                assert!(Instant::now() < end, "{name} never appeared");
                std::thread::sleep(Duration::from_millis(5));
            }
        }
    }
    // Zombies do not count. They wait for their parent, not for us.
    fn alive(pid: i32) -> bool {
        if unsafe { libc::kill(pid, 0) } != 0 {
            return false;
        }
        !std::fs::read_to_string(format!("/proc/{pid}/stat")).is_ok_and(|s| s.contains(") Z "))
    }
    fn unique() -> String {
        use std::sync::atomic::AtomicUsize;
        static NEXT: AtomicUsize = AtomicUsize::new(0);
        format!("test-{}", NEXT.fetch_add(1, Ordering::SeqCst))
    }
    fn request(provider: &str, extra: Value) -> Value {
        let mut v = json!({"id":unique(),"provider":provider,"model":"haiku",
            "system":"You are Pip.","prompt":SECRET,"stream":true});
        for (key, value) in extra.as_object().unwrap() {
            v[key] = value.clone();
        }
        v
    }
    fn code(result: &Result<Value, Fail>) -> &'static str {
        result.as_ref().unwrap_err().code
    }
    fn joined(events: &[Value], key: &str) -> String {
        events.iter().filter_map(|e| e[key].as_str()).collect()
    }
    fn delta(kind: &str, key: &str, text: &str) -> String {
        json!({"type":"stream_event","event":{"type":"content_block_delta","delta":{"type":kind,key:text}}})
            .to_string()
    }

    #[test]
    fn claude_streams_text() {
        let lab = Lab::cli(
            "claude",
            &format!(
                "cat > \"$LAB/stdin\"\ncp system \"$LAB/system\"\nstat -c %a . > \"$LAB/mode\"\necho 'not json'\ncat <<'E'\n{}\n{}\n{}\n{}\nE\n",
                delta("thinking_delta", "thinking", "SECRET THOUGHT"),
                delta("text_delta", "text", "Hello "),
                delta("text_delta", "text", "Bäume"),
                RESULT
            ),
        );
        let (result, events) = lab.ask(request("claude", json!({})));
        let reply = result.unwrap();
        assert_eq!(events, [json!({"text":"Hello "}), json!({"text":"Bäume"})]);
        assert_eq!(reply["answer"], "Hello Bäume");
        assert!(reply["data"].is_null());
        assert_eq!(
            reply["usage"],
            json!({"input":12,"output":9,"total":null,"cached":null,"context":1000,
                "cacheRead":3,"cacheWrite":null,"cost":0.5})
        );
        assert_eq!(lab.read("stdin"), SECRET);
        assert_eq!(lab.read("system"), "You are Pip.");
        assert_eq!(lab.read("mode").trim(), "700");
        assert_eq!(
            lab.read("args").lines().collect::<Vec<_>>(),
            [
                "-p",
                "--tools",
                "",
                "--no-session-persistence",
                "--setting-sources",
                "",
                "--disable-slash-commands",
                "--disallowedTools",
                "mcp__*",
                "--system-prompt-file",
                "system",
                "--model",
                "haiku",
                "--output-format",
                "stream-json",
                "--include-partial-messages",
                "--verbose",
                "--end--"
            ]
        );
        let (result, events) = lab.ask(request("claude", json!({"stream":false,"system":""})));
        assert_eq!(result.unwrap()["answer"], "Hello Bäume");
        assert!(events.is_empty());
    }

    #[test]
    fn claude_names_the_pages_it_found() {
        let search = json!({"type":"assistant","message":{"content":[
            {"type":"tool_use","name":"WebSearch","input":{"query":"Rust"}}]}});
        let page = json!({"title":"A","url":"https://example.org/a"});
        let found =
            json!({"type":"user","tool_use_result":{"results":[{"content":[page,page]},"text"]}});
        let lab = Lab::cli(
            "claude",
            &format!(
                "cat > /dev/null\ncat <<'E'\n{}\n{search}\n{found}\n{}\n{}\n{RESULT}\nE\n",
                delta("text_delta", "text", "Let me look."),
                json!({"type":"stream_event","event":{"type":"message_start"}}),
                delta("text_delta", "text", "Hello Bäume"),
            ),
        );
        let (result, events) = lab.ask(request("claude", json!({"research":true})));
        let result = result.unwrap();
        assert_eq!(result["answer"], "Hello Bäume");
        assert_eq!(result["pages"], json!([page]));
        assert_eq!(events[1], json!({"looking":"Rust"}));
        assert!(lab.read("args").contains("--allowedTools\nWebSearch\n"));
    }

    #[test]
    fn claude_structured_output() {
        let start = |name: &str| json!({"type":"stream_event","event":{"type":"content_block_start","content_block":{"type":"tool_use","name":name}}});
        let lab = Lab::cli(
            "claude",
            &format!(
                "cat >/dev/null\ncat <<'E'\n{}\n{}\n{}\n{}\n{}\n{}\n{}\nE\n",
                delta("text_delta", "text", "Sure, here it is."),
                start("Other"),
                delta("input_json_delta", "partial_json", "no"),
                start("StructuredOutput"),
                delta("input_json_delta", "partial_json", "{\"n\""),
                delta("input_json_delta", "partial_json", ":3}"),
                r#"{"type":"result","is_error":false,"result":"{\"n\":3}","structured_output":{"n":3}}"#
            ),
        );
        let schema =
            json!({"$schema":"https://json-schema.org/draft/2020-12/schema","type":"object"});
        let (result, events) = lab.ask(request("claude", json!({"schema":schema})));
        let reply = result.unwrap();
        assert_eq!(reply["data"], json!({"n":3}));
        assert_eq!(reply["answer"], "{\"n\":3}");
        assert_eq!(events, [json!({"json":"{\"n\""}), json!({"json":":3}"})]);
        assert!(lab
            .read("args")
            .contains("--json-schema\n{\"type\":\"object\"}\n"));
        for schema in [json!([]), json!("x"), json!({"a":"x".repeat(100_000)})] {
            let (result, _) = lab.ask(request("claude", json!({"schema":schema})));
            assert_eq!(code(&result), "input");
        }
    }

    // After a length limit the CLI continues by itself, but its result is only the tail.
    #[test]
    fn claude_keeps_continued_answers() {
        let begin = r#"{"type":"stream_event","event":{"type":"message_start"}}"#;
        let lab = Lab::cli(
            "claude",
            &format!(
                "cat >/dev/null\ncat <<'E'\n{begin}\n{}\n{}\n{begin}\n{}\n{}\nE\n",
                delta("text_delta", "text", "First, "),
                r#"{"type":"user","isSynthetic":true}"#,
                delta("text_delta", "text", "second."),
                r#"{"type":"result","is_error":false,"result":"second."}"#
            ),
        );
        let (result, events) = lab.ask(request("claude", json!({})));
        assert_eq!(result.unwrap()["answer"], "First, second.");
        assert_eq!(joined(&events, "text"), "First, second.");
    }

    #[test]
    fn claude_receives_pictures() {
        let lab = Lab::cli(
            "claude",
            &format!("cat > \"$LAB/stdin\"\necho '{RESULT}'\n"),
        );
        lab.ask(request("claude", json!({"image":PNG}))).0.unwrap();
        assert!(lab.read("args").contains("--input-format\nstream-json\n"));
        let sent: Value = serde_json::from_str(&lab.read("stdin")).unwrap();
        let content = &sent["message"]["content"];
        assert_eq!(content[0]["source"]["data"], PNG);
        assert_eq!(content[0]["source"]["media_type"], "image/png");
        assert_eq!(content[1]["text"], SECRET);
        lab.ask(request("claude", json!({"image":JPG}))).0.unwrap();
        let sent: Value = serde_json::from_str(&lab.read("stdin")).unwrap();
        let source = &sent["message"]["content"][0]["source"];
        assert_eq!(source["data"], JPG);
        assert_eq!(source["media_type"], "image/jpeg");
        for image in ["%%%", "aGVsbG8="] {
            let (result, _) = lab.ask(request("claude", json!({"image":image})));
            assert_eq!(code(&result), "input");
        }
    }

    #[test]
    fn claude_fallbacks() {
        // An old version: knows neither the prompt file nor partial messages.
        let lab = Lab::cli(
            "claude",
            &format!(
                "case \"$*\" in *system-prompt*) echo \"error: unknown option '--system-prompt-file'\" >&2; exit 1;; esac\ncat > \"$LAB/stdin\"\necho '{RESULT}'\n"
            ),
        );
        let (result, events) = lab.ask(request("claude", json!({})));
        assert_eq!(result.unwrap()["answer"], "Hello Bäume");
        assert_eq!(events, [json!({"text":"Hello Bäume"})]);
        assert_eq!(lab.read("stdin"), format!("You are Pip.\n\n{SECRET}"));
        assert!(lab.read("args").ends_with(
            "-p\n--tools\n\n--no-session-persistence\n--setting-sources\nuser\n--model\nhaiku\n--output-format\njson\n--end--\n"
        ));
        let (result, _) = lab.ask(request("claude", json!({"image":PNG})));
        assert_eq!(code(&result), "failed");

        // The key helper is only configured in the user's settings.
        let error =
            r#"{"type":"result","is_error":true,"result":"Not logged in · Please run /login"}"#;
        let lab = Lab::cli(
            "claude",
            &format!(
                "cat >/dev/null\nif [ \"$6\" = user ]; then echo '{RESULT}'; else echo '{error}'; exit 1; fi\n"
            ),
        );
        assert!(lab.ask(request("claude", json!({}))).0.is_ok());
        assert_eq!(lab.read("folders").lines().count(), 2);

        // Really signed out: one retry, then a clear answer.
        let lab = Lab::cli(
            "claude",
            &format!("cat >/dev/null\necho '{error}'\nexit 1\n"),
        );
        assert_eq!(code(&lab.ask(request("claude", json!({}))).0), "login");
        assert_eq!(lab.read("folders").lines().count(), 2);
    }

    #[test]
    fn claude_error_codes() {
        // Events recorded from Claude Code 2.1.354 against a fake service.
        let assistant = |error: &str, detail: &str| {
            format!(
                "{}\n{}",
                json!({"type":"assistant","error":error,"api_error":detail}),
                json!({"type":"result","is_error":true,"result":SECRET})
            )
        };
        let status = |status: u16, text: &str| {
            json!({"type":"result","is_error":true,"api_error_status":status,"result":text})
                .to_string()
        };
        for (expected, output) in [
            ("login", assistant("authentication_failed", "no_credential")),
            ("limit", assistant("rate_limit", "")),
            ("limit", assistant("billing_error", "")),
            ("model", assistant("model_not_found", "")),
            ("offline", assistant("server_error", "connection_failed")),
            ("failed", assistant("server_error", "")),
            ("login", status(401, "Invalid API key")),
            ("limit", status(429, "API Error")),
            ("limit", status(400, "Credit balance is too low")),
            ("model", status(404, "There's an issue with the selected model (x).")),
            ("input", status(400, "Prompt is too long")),
            ("failed", status(529, "Overloaded")),
            (
                "limit",
                r#"{"type":"system","subtype":"api_retry","retry_delay_ms":47766,"error_status":429,"error":"rate_limit"}"#.into(),
            ),
        ] {
            let lab = Lab::cli(
                "claude",
                &format!("cat >/dev/null\necho '{SECRET}' >&2\ncat <<'E'\n{output}\nE\nexit 1\n"),
            );
            let (result, _) = lab.ask(request("claude", json!({})));
            assert_eq!(code(&result), expected, "{output}");
            assert!(!result.unwrap_err().message.contains(SECRET));
        }
        for (expected, script) in [
            (
                "input",
                "echo 'Error: --json-schema is not a valid JSON Schema: x' >&2; exit 1",
            ),
            (
                "missing",
                "echo \"env: 'node': No such file or directory\" >&2; exit 127",
            ),
            ("failed", "exit 0"),
            ("limit", "echo 'usage limit' >&2; exit 1"),
        ] {
            let (result, _) = Lab::cli("claude", script).ask(request("claude", json!({})));
            assert_eq!(code(&result), expected, "{script}");
        }
    }

    #[test]
    fn bad_requests() {
        let mut lab = Lab::new();
        lab.setup.path = lab.dir.path().into();
        for (expected, extra) in [
            ("missing", json!({})),
            ("missing", json!({"provider":"codex"})),
            ("input", json!({"provider":"other"})),
            ("input", json!({"id":""})),
            ("input", json!({"id":"x".repeat(65)})),
            ("input", json!({"prompt":""})),
            ("input", json!({"prompt":"x".repeat(600_001)})),
            ("input", json!({"system":"x".repeat(60_001)})),
            (
                "input",
                json!({"provider":"api","url":"http://example.org/v1"}),
            ),
            (
                "input",
                json!({"provider":"api","url":"https://a:b@example.org/v1"}),
            ),
            ("login", json!({"provider":"router","key":"a\nb"})),
            ("model", json!({"provider":"router","model":"a\nb"})),
        ] {
            let (result, _) = lab.ask(request("claude", extra.clone()));
            assert_eq!(code(&result), expected, "{extra}");
        }
        let lab = Lab::cli("claude", "exit 1");
        let (result, _) = lab.ask(request("claude", json!({"model":"--version"})));
        assert_eq!(code(&result), "model");
        assert!(lab.read("args").is_empty());
        let shown = run(json!({"id":"a"}), |_| {}).unwrap_err();
        assert_eq!(shown["code"], "input");
        assert!(shown["message"].is_string());
    }

    #[test]
    fn codex_calls() {
        let lab = Lab::cli(
            "codex",
            "cat > \"$LAB/stdin\"\ntest -f work.png && echo yes > \"$LAB/picture\"\necho 'failed to connect to WebSocket' >&2\necho 'Hello Bäume' > final.txt\necho '{\"type\":\"error\",\"message\":\"Reconnecting... 1/5\"}'\necho '{\"type\":\"turn.completed\",\"usage\":{\"input_tokens\":100,\"cached_input_tokens\":40,\"output_tokens\":7}}'\n",
        );
        let (result, events) = lab.ask(request("codex", json!({"image":PNG,"schema":{}})));
        let reply = result.unwrap();
        assert_eq!(reply["answer"], "Hello Bäume");
        assert_eq!(reply["usage"]["cached"], 40);
        assert_eq!(events, [json!({"text":"Hello Bäume"})]);
        assert_eq!(lab.read("stdin"), format!("You are Pip.\n\n{SECRET}"));
        assert_eq!(lab.read("picture"), "yes\n");
        assert_eq!(
            lab.read("args").lines().collect::<Vec<_>>(),
            [
                "exec",
                "-i",
                "work.png",
                "--ephemeral",
                "--ignore-user-config",
                "-c",
                "features.shell_tool=false",
                "-c",
                "web_search=\"disabled\"",
                "--skip-git-repo-check",
                "--sandbox",
                "read-only",
                "--model",
                "haiku",
                "--json",
                "--output-last-message",
                "final.txt",
                "-",
                "--end--"
            ]
        );
        // Messages recorded from Codex 0.177.4 against a fake service.
        for (expected, message) in [
            (
                "login",
                "unexpected status 401 Unauthorized: Incorrect API key provided: sk-dummy.",
            ),
            (
                "limit",
                "Quota exceeded. Check your plan and billing details.",
            ),
            ("limit", "You’ve hit your usage limit. Upgrade to Pro"),
            (
                "model",
                "The model `nonsense` does not exist or you do not have access to it.",
            ),
            (
                "model",
                "The 'nonsense' model is not supported when using Codex with a ChatGPT account.",
            ),
            (
                "failed",
                "We’re currently experiencing high demand, which may cause temporary errors.",
            ),
            ("offline", "stream disconnected before completion"),
            ("failed", SECRET),
        ] {
            let event = json!({"type":"turn.failed","error":{"message":message}});
            let lab = Lab::cli(
                "codex",
                &format!("cat >/dev/null\necho 'connection refused' >&2\ncat <<'E'\n{event}\nE\nexit 1\n"),
            );
            assert_eq!(
                code(&lab.ask(request("codex", json!({}))).0),
                expected,
                "{message}"
            );
        }
    }

    // Leaves a child in the group, notes both process ids, then hangs.
    const HANG: &str = "sleep 300 &\necho $! >> \"$LAB/pids\"\necho $$ >> \"$LAB/pids\"\n";

    #[test]
    fn codex_names_the_pages_it_found() {
        let page = json!({"title":"A","url":"https://example.org/a"});
        let item = json!({"type":"item.completed","item":{"type":"web_search","query":"Rust",
            "results":[{"type":"text_result","title":"A","url":"https://example.org/a"},{"title":"Internal Error"}]}});
        let lab = Lab::cli(
            "codex",
            &format!("cat > /dev/null\necho '{item}'\necho Yes > final.txt\n"),
        );
        let (result, events) = lab.ask(request("codex", json!({"research":true})));
        assert_eq!(result.unwrap()["pages"], json!([page]));
        assert_eq!(events[0], json!({"looking":"Rust"}));
        assert!(lab.read("args").contains("web_search=\"live\""));
    }

    #[test]
    fn cancel_during_a_call() {
        for trap in ["", "trap '' TERM\n"] {
            for provider in ["claude", "codex"] {
                let lab = Lab::cli(
                    provider,
                    &format!("{trap}{HANG}while :; do sleep 0.05; done\n"),
                );
                let v = request(provider, json!({}));
                let id = v["id"].as_str().unwrap().to_string();
                std::thread::scope(|scope| {
                    let run = scope.spawn(|| lab.ask(v).0);
                    lab.wait_for("pids");
                    std::thread::sleep(Duration::from_millis(50));
                    let start = Instant::now();
                    cancel(&id);
                    let result = run.join().unwrap();
                    let took = start.elapsed();
                    assert_eq!(code(&result), "cancelled");
                    // Stopped, and not just waited for until it ends by itself.
                    assert!(took < EXIT_GRACE, "took {took:?}");
                });
            }
        }
    }

    #[test]
    fn cancel_before_and_after_a_call() {
        let lab = Lab::cli("claude", &format!("cat >/dev/null\necho '{RESULT}'\n"));
        cancel("never seen");
        cancel(&"x".repeat(65));
        let v = request("claude", json!({}));
        cancel(v["id"].as_str().unwrap());
        assert_eq!(code(&lab.ask(v.clone()).0), "cancelled");
        assert!(lab.read("args").is_empty(), "must not start the CLI");
        // The early cancel is used up, so the same id works again.
        assert!(lab.ask(v.clone()).0.is_ok());
        cancel(v["id"].as_str().unwrap());
        assert!(lab.ask(request("claude", json!({}))).0.is_ok());
        assert!(!calls().active.iter().any(|(id, _)| v["id"] == **id));
    }

    #[test]
    fn cancel_from_an_event_stops_events() {
        let line = delta("text_delta", "text", "a");
        let lab = Lab::cli(
            "claude",
            &format!("cat <<'E'\n{line}\n{line}\n{line}\nE\n{HANG}wait\n"),
        );
        let v = request("claude", json!({}));
        let id = v["id"].as_str().unwrap().to_string();
        let mut count = 0;
        let result = call(&lab.setup, &v, &mut |_| {
            count += 1;
            cancel(&id);
        });
        assert_eq!((code(&result), count), ("cancelled", 1));
        lab.clean();
    }

    #[test]
    fn parallel_calls_are_independent() {
        let slow = Lab::cli("claude", &format!("{HANG}wait\n"));
        let fast = Lab::cli(
            "claude",
            &format!("cat >/dev/null\nsleep 0.5\necho '{RESULT}'\n"),
        );
        let (a, b) = (request("claude", json!({})), request("claude", json!({})));
        let id = a["id"].as_str().unwrap().to_string();
        std::thread::scope(|scope| {
            let first = scope.spawn(|| slow.ask(a).0);
            let second = scope.spawn(|| fast.ask(b).0);
            slow.wait_for("pids");
            fast.wait_for("folders");
            cancel(&id);
            assert_eq!(code(&first.join().unwrap()), "cancelled");
            assert_eq!(second.join().unwrap().unwrap()["answer"], "Hello Bäume");
        });
    }

    #[test]
    fn time_limits() {
        let line = delta("text_delta", "text", "a");
        let mut lab = Lab::cli("claude", &format!("echo '{line}'\n{HANG}wait\n"));
        // On a busy computer the program itself needs a moment to start.
        lab.setup.limits.idle = Duration::from_millis(1500);
        let start = Instant::now();
        let (result, events) = lab.ask(request("claude", json!({})));
        assert_eq!((code(&result), events.len()), ("timeout", 1));
        assert!(start.elapsed() < Duration::from_secs(5));
        // Steady output does not extend the total time.
        let mut lab = Lab::cli(
            "claude",
            &format!("while echo '{line}'; do sleep 0.02; done\n"),
        );
        lab.setup.limits.total = Duration::from_millis(500);
        assert_eq!(code(&lab.ask(request("claude", json!({}))).0), "timeout");
        // Without streaming only the time for the whole answer counts.
        let mut lab = Lab::cli("claude", &format!("sleep 0.5\necho '{RESULT}'\n"));
        lab.setup.limits.idle = Duration::from_millis(100);
        assert!(lab
            .ask(request("claude", json!({"stream":false})))
            .0
            .is_ok());
        lab.setup.limits.whole = Duration::from_millis(200);
        let (result, _) = lab.ask(request("claude", json!({"stream":false})));
        assert_eq!(code(&result), "timeout");
        // Codex without a network keeps trying. The cause is more useful than the time.
        let mut lab = Lab::cli(
            "codex",
            "echo '{\"type\":\"error\",\"message\":\"Reconnecting... 2/5 (stream disconnected before completion)\"}'\nsleep 300\n",
        );
        lab.setup.limits.whole = Duration::from_millis(400);
        assert_eq!(code(&lab.ask(request("codex", json!({}))).0), "offline");
    }

    #[test]
    fn unreliable_programs() {
        let line = delta("text_delta", "text", "Half an ans");
        // Dies halfway, also in the middle of a line.
        for end in ["kill -9 $$", "exit 3", "printf '{\"type\":\"resu'"] {
            let lab = Lab::cli("claude", &format!("echo '{line}'\n{end}\n"));
            let (result, events) = lab.ask(request("claude", json!({})));
            assert_eq!((code(&result), events.len()), ("failed", 1), "{end}");
        }
        // Floods stderr before it answers.
        let lab = Lab::cli(
            "claude",
            &format!("head -c 5000000 /dev/zero | tr '\\0' x >&2\necho '{RESULT}'\n"),
        );
        assert!(lab.ask(request("claude", json!({}))).0.is_ok());
        // Never exits after its answer, and leaves a helper behind.
        let lab = Lab::cli("claude", &format!("echo '{RESULT}'\n{HANG}wait\n"));
        let start = Instant::now();
        assert!(lab.ask(request("claude", json!({}))).0.is_ok());
        assert!(start.elapsed() < Duration::from_secs(5));
        // Exits, but the helper keeps the output open.
        let lab = Lab::cli("claude", &format!("{HANG}echo '{RESULT}'\n"));
        assert!(lab.ask(request("claude", json!({}))).0.is_ok());
        // Floods stdout without a line end.
        let lab = Lab::cli("claude", "exec tr '\\0' x < /dev/zero\n");
        assert_eq!(code(&lab.ask(request("claude", json!({}))).0), "failed");
    }

    #[test]
    fn split_characters_from_a_program() {
        // The two bytes of "ä" arrive in separate writes.
        let (before, after) = RESULT.split_once('ä').unwrap();
        let lab = Lab::cli(
            "claude",
            &format!("printf '%s\\303' '{before}'\nsleep 0.2\nprintf '\\244%s' '{after}'\n"),
        );
        let (result, _) = lab.ask(request("claude", json!({})));
        assert_eq!(result.unwrap()["answer"], "Hello Bäume");
    }

    #[test]
    fn large_prompts() {
        let prompt = "ä".repeat(250_000);
        let noise = delta("other", "text", &"y".repeat(1000));
        // Writes a lot before it reads anything.
        let lab = Lab::cli(
            "claude",
            &format!(
                "i=0; while [ $i -lt 500 ]; do echo '{noise}'; i=$((i+1)); done\ncat > \"$LAB/stdin\"\necho '{RESULT}'\n"
            ),
        );
        let (result, _) = lab.ask(request("claude", json!({"prompt":prompt})));
        assert!(result.is_ok());
        assert_eq!(lab.read("stdin"), prompt);
        assert!(!lab.read("args").contains('ä'));
    }

    #[test]
    fn finding_programs() {
        let home = tempfile::tempdir().unwrap();
        for version in ["v9.9.0", "v22.1.0", "v10.0.0"] {
            let bin = home
                .path()
                .join(".nvm/versions/node")
                .join(version)
                .join("bin");
            std::fs::create_dir_all(bin).unwrap();
        }
        let list = places(home.path(), Some(OsStr::new("ada")));
        let nodes: Vec<_> = list
            .iter()
            .filter(|dir| dir.starts_with(home.path().join(".nvm")))
            .map(|dir| dir.parent().unwrap().file_name().unwrap().to_owned())
            .collect();
        assert_eq!(nodes, ["v22.1.0", "v10.0.0", "v9.9.0"]);
        assert!(list.contains(&"/etc/profiles/per-user/ada/bin".into()));
        let mut lab = Lab::new();
        lab.setup.path = "relative:".into();
        // Leaves out the shared folders, where this computer may have a real CLI.
        lab.setup.places = list
            .into_iter()
            .filter(|dir| dir.starts_with(home.path()))
            .collect();
        assert_eq!(lab.setup.find("claude"), None);
        let bin = home.path().join(".nvm/versions/node/v22.1.0/bin");
        std::fs::write(bin.join("claude"), "").unwrap();
        assert_eq!(lab.setup.find("claude"), None, "not executable");
        // A Node script only runs when its own folder is on PATH.
        // A link, because a program that was just written may still count as busy when
        // another test starts a process at that moment, and "env" does not try again.
        std::os::unix::fs::symlink("/bin/sh", bin.join("node")).unwrap();
        let script = format!("#!/usr/bin/env node\necho '{RESULT}'\n");
        std::fs::write(bin.join("claude"), script).unwrap();
        std::fs::set_permissions(bin.join("claude"), std::fs::Permissions::from_mode(0o755))
            .unwrap();
        assert_eq!(lab.setup.find("claude"), Some(bin.join("claude")));
        lab.ask(request("claude", json!({}))).0.unwrap();
        let tools = crate::connect::tools();
        assert!(tools["claude"].is_boolean() && tools["codex"].is_boolean());
    }

    // ---- HTTP ----

    struct Server {
        url: String,
        listener: TcpListener,
    }
    impl Server {
        fn new() -> Self {
            let listener = TcpListener::bind("127.0.0.1:0").unwrap();
            let url = format!("http://{}/v1/chat", listener.local_addr().unwrap());
            Server { url, listener }
        }
        fn next(&self) -> (TcpStream, String, Value) {
            let (stream, _) = self.listener.accept().unwrap();
            let mut reader = BufReader::new(stream.try_clone().unwrap());
            let mut head = String::new();
            while !head.ends_with("\r\n\r\n") {
                reader.read_line(&mut head).unwrap();
            }
            let mut length = 0;
            let mut chunked = false;
            for line in head.to_lowercase().lines() {
                if let Some(n) = line.strip_prefix("content-length: ") {
                    length = n.trim().parse().unwrap();
                }
                chunked |= line.starts_with("transfer-encoding: chunked");
            }
            assert!(!chunked);
            let mut body = vec![0; length];
            reader.read_exact(&mut body).unwrap();
            (stream, head, serde_json::from_slice(&body).unwrap())
        }
        fn request(&self, extra: Value) -> Value {
            let mut v = request("api", extra);
            v["url"] = json!(self.url);
            v["key"] = json!("dummy-key");
            v
        }
    }
    fn answer(stream: &mut TcpStream, status: &str, kind: &str, body: &str) {
        let _ = write!(
            stream,
            "HTTP/1.1 {status}\r\nContent-Type: {kind}\r\nConnection: close\r\n\r\n{body}"
        );
    }
    // Serves the given answers in order and returns the requests.
    fn serve(
        extra: Value,
        answers: &[(&str, &str, &str)],
    ) -> (Result<Value, Fail>, Vec<Value>, Vec<Value>) {
        let server = Server::new();
        let v = server.request(extra);
        std::thread::scope(|scope| {
            let seen = scope.spawn(|| {
                answers
                    .iter()
                    .map(|(status, kind, body)| {
                        let (mut stream, head, sent) = server.next();
                        assert!(head
                            .to_lowercase()
                            .contains("authorization: bearer dummy-key\r\n"));
                        answer(&mut stream, status, kind, body);
                        sent
                    })
                    .collect::<Vec<_>>()
            });
            let (result, events) = Lab::new().ask(v);
            (result, events, seen.join().unwrap())
        })
    }
    const SSE: &str = "text/event-stream";
    const JSON: &str = "application/json";

    #[test]
    fn http_stream() {
        let server = Server::new();
        let v = server.request(json!({"image":PNG,"schema":{"type":"object"}}));
        let (release, hold) = mpsc::channel::<()>();
        std::thread::scope(|scope| {
            let server = &server;
            scope.spawn(move || {
                let (mut stream, _, sent) = server.next();
                assert_eq!(sent["stream"], true);
                assert_eq!(sent["stream_options"]["include_usage"], true);
                assert_eq!(
                    sent["messages"][0],
                    json!({"role":"system","content":"You are Pip."})
                );
                assert_eq!(sent["messages"][1]["content"][0]["text"], SECRET);
                assert_eq!(
                    sent["messages"][1]["content"][1]["image_url"]["url"],
                    format!("data:image/png;base64,{PNG}")
                );
                assert!(sent.get("response_format").is_none());
                let body = ": keep-alive\r\n\r\nevent: message\r\ndata: {\"choices\":[{\"delta\":{\"reasoning\":\"SECRET THOUGHT\"}}]}\r\n\r\ndata:{\"choices\":[{\"delta\":{\"content\":\"Bäume \"}}]}\r\n\r\ndata: {\"choices\":[{\"delta\":{\"content\":\"🌱\"},\"finish_reason\":\"stop\"}]}\n\ndata: {\"choices\":[],\ndata: \"usage\":{\"prompt_tokens\":5,\"completion_tokens\":2,\"cost\":0.1}}\n\ndata: [DONE]\n\n";
                write!(stream, "HTTP/1.1 200 OK\r\nContent-Type: {SSE}\r\nTransfer-Encoding: chunked\r\n\r\n").unwrap();
                stream.set_nodelay(true).unwrap();
                // One byte per chunk splits every character and line ending.
                for byte in body.as_bytes() {
                    stream.write_all(&[b'1', b'\r', b'\n', *byte, b'\r', b'\n']).unwrap();
                }
                // Stays open: [DONE] alone must end the call.
                let _ = hold.recv();
            });
            let (result, events) = Lab::new().ask(v);
            drop(release);
            let reply = result.unwrap();
            assert_eq!(events, [json!({"text":"Bäume "}), json!({"text":"🌱"})]);
            assert_eq!(reply["answer"], "Bäume 🌱");
            assert_eq!(reply["usage"]["input"], 5);
            assert_eq!(reply["usage"]["cost"], 0.1);
            assert!(reply["data"].is_null());
        });
    }

    #[test]
    fn http_plain_answers() {
        let body = r#"{"choices":[{"message":{"content":"Hello"}}],"usage":{"prompt_tokens":5}}"#;
        let (result, events, _) = serve(json!({}), &[("200 OK", JSON, body)]);
        assert_eq!(result.unwrap()["usage"]["input"], 5);
        assert_eq!(events, [json!({"text":"Hello"})]);
        let (result, events, sent) = serve(
            json!({"stream":false,"system":""}),
            &[("200 OK", JSON, body)],
        );
        assert_eq!(result.unwrap()["answer"], "Hello");
        assert!(events.is_empty() && sent[0].get("stream").is_none());
        assert_eq!(sent[0]["messages"].as_array().unwrap().len(), 1);
        // Refuses stream_options.
        let done =
            "data: {\"choices\":[{\"delta\":{\"content\":\"Hi\"},\"finish_reason\":\"stop\"}]}";
        let (result, _, sent) = serve(
            json!({}),
            &[
                ("400 Bad Request", JSON, r#"{"error":"extra field"}"#),
                ("200 OK", SSE, done),
            ],
        );
        assert_eq!(result.unwrap()["answer"], "Hi");
        assert!(sent[1].get("stream_options").is_none() && sent[1]["stream"] == true);
    }

    #[test]
    fn http_errors() {
        let once = json!({"stream":false});
        for (expected, status, body) in [
            ("login", "401 Unauthorized", ""),
            ("login", "403 Forbidden", ""),
            ("limit", "402 Payment Required", ""),
            ("limit", "429 Too Many Requests", ""),
            ("timeout", "504 Gateway Timeout", ""),
            ("failed", "404 Not Found", "<h1>Not Found</h1>"),
            (
                "model",
                "404 Not Found",
                r#"{"error":{"message":"The model `x` does not exist"}}"#,
            ),
            (
                "model",
                "400 Bad Request",
                r#"{"error":{"message":"x is not a valid model ID"}}"#,
            ),
            (
                "input",
                "400 Bad Request",
                r#"{"error":{"code":"context_length_exceeded"}}"#,
            ),
            ("refused", "400 Bad Request", SECRET),
            ("refused", "422 Unprocessable Entity", ""),
            // Gemini says it this way.
            (
                "login",
                "400 Bad Request",
                r#"[{"error":{"code":400,"message":"API key expired. Please renew the API key."}}]"#,
            ),
            ("failed", "500 Internal Server Error", SECRET),
            ("failed", "302 Found\r\nLocation: http://127.0.0.1:1/", ""),
            ("failed", "200 OK", "<html>"),
            (
                "failed",
                "200 OK",
                r#"{"choices":[{"message":{"content":""}}]}"#,
            ),
            ("limit", "200 OK", r#"{"error":{"code":429,"message":"x"}}"#),
        ] {
            let (result, _, _) = serve(once.clone(), &[(status, JSON, body)]);
            assert_eq!(code(&result), expected, "{status} {body}");
            assert!(!result.unwrap_err().message.contains(SECRET));
        }
        // Breaks off, or reports an error, in the middle of an answer.
        let part = "data: {\"choices\":[{\"delta\":{\"content\":\"Hal\"}}]}\n\n";
        let (result, events, _) = serve(json!({}), &[("200 OK", SSE, part)]);
        assert_eq!((code(&result), events.len()), ("offline", 1));
        let broken = format!("{part}data: {{\"error\":{{\"code\":401}}}}\n\n");
        let (result, _, _) = serve(json!({}), &[("200 OK", SSE, &broken)]);
        assert_eq!(code(&result), "login");
        let server = Server::new();
        let v = server.request(json!({}));
        drop(server);
        let nobody = Lab::new().ask(v).0;
        assert_eq!(code(&nobody), "offline");
        assert!(nobody
            .unwrap_err()
            .message
            .contains("Is the server running"));
    }

    #[test]
    fn a_wrong_address_is_named() {
        // A server without a certificate, asked over https.
        let server = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = server.local_addr().unwrap().port();
        std::thread::spawn(move || {
            while let Ok((mut stream, _)) = server.accept() {
                let _ = stream.read(&mut [0; 4096]);
                let _ = stream.write_all(b"HTTP/1.1 400 Bad Request\r\nContent-Length: 0\r\n\r\n");
            }
        });
        for (url, expected) in [
            (format!("https://127.0.0.1:{port}/v1"), "secure connection"),
            ("https://nobody.invalid/v1".into(), "No server was found"),
        ] {
            let v = json!({"id":unique(),"provider":"api","url":url,"model":"m","key":"k","prompt":"x"});
            let error = Lab::new().ask(v).0.unwrap_err();
            assert_eq!(error.code, "offline");
            assert!(error.message.contains(expected), "{url}: {}", error.message);
        }
    }

    #[test]
    fn a_service_explains_itself_without_secrets() {
        let key = format!("sk-{}", "a1".repeat(30));
        for (status, body, expected) in [
            (
                400,
                r#"{"error":{"message":"Bad  picture"}}"#.into(),
                "Bad picture (400)",
            ),
            (403, r#"{"detail":"Not here"}"#.into(), "Not here (403)"),
            (
                400,
                r#"{"error":"extra field"}"#.into(),
                "extra field (400)",
            ),
            (400, "Too many cooks".into(), "Too many cooks (400)"),
            (400, "<html>Sorry</html>".into(), "400"),
            (
                0,
                r#"{"code":"server_error","message":"Oh"}"#.into(),
                "Oh (server_error)",
            ),
            (
                400,
                format!("Key {key} and {} are wrong", &key[3..]),
                "Key … and … are wrong (400)",
            ),
        ] {
            assert_eq!(said(status, &body)["said"], expected);
        }
        let long = said(400, &"word ".repeat(200))["said"].to_string();
        assert!(long.chars().count() < 320 && long.contains('…'));
        // It reaches the page as part of the failure, also when nothing is streamed.
        let server = Server::new();
        let mut v = server.request(json!({"stream":false}));
        v["id"] = json!("explains-itself");
        let result = std::thread::scope(|scope| {
            scope.spawn(|| {
                let (mut stream, ..) = server.next();
                answer(
                    &mut stream,
                    "400 Bad Request",
                    JSON,
                    r#"{"error":{"message":"No."}}"#,
                );
            });
            run(v, |_| panic!("nothing to show"))
        });
        assert_eq!(result.unwrap_err()["said"], "No. (400)");
    }

    #[test]
    fn http_cancel_and_idle() {
        let server = Server::new();
        let v = server.request(json!({}));
        let id = v["id"].as_str().unwrap().to_string();
        let part = "data: {\"choices\":[{\"delta\":{\"content\":\"a\"}}]}\n\n";
        std::thread::scope(|scope| {
            let (tx, rx) = mpsc::channel();
            let server = &server;
            scope.spawn(move || {
                let (mut stream, ..) = server.next();
                answer(&mut stream, "200 OK", SSE, part);
                tx.send(()).unwrap();
                // Keeps talking until the other side hangs up.
                let end = Instant::now() + Duration::from_secs(5);
                while stream.write_all(part.as_bytes()).is_ok() {
                    assert!(Instant::now() < end, "connection stayed open");
                    std::thread::sleep(TICK);
                }
            });
            let run = scope.spawn(|| Lab::new().ask(v).0);
            rx.recv().unwrap();
            std::thread::sleep(Duration::from_millis(100));
            let start = Instant::now();
            cancel(&id);
            assert_eq!(code(&run.join().unwrap()), "cancelled");
            assert!(start.elapsed() < Duration::from_millis(1500));
        });
        // Accepts the request and never answers.
        let mut lab = Lab::new();
        lab.setup.limits.idle = Duration::from_millis(300);
        std::thread::scope(|scope| {
            let hold = scope.spawn(|| server.next());
            assert_eq!(code(&lab.ask(server.request(json!({}))).0), "timeout");
            drop(hold.join().unwrap());
        });
    }

    // Uses the signed-in CLI and a little quota, three small calls:
    // cargo test --manifest-path core/Cargo.toml real_claude -- --ignored --nocapture
    #[test]
    #[ignore]
    fn real_claude() {
        let mut events = vec![];
        let schema = json!({"type":"object","properties":{"colour":{"type":"string"}},"required":["colour"]});
        let reply = run(
            json!({"id":"real","provider":"claude","model":"haiku","stream":true,"image":PNG,
                "schema":schema,"system":"Answer in English.","prompt":"Which colour is this picture?"}),
            |e| events.push(e),
        );
        println!("{reply:?}\n{events:?}");
        let reply = reply.unwrap();
        assert!(reply["data"]["colour"]
            .as_str()
            .unwrap()
            .to_lowercase()
            .contains("red"));
        assert_eq!(
            serde_json::from_str::<Value>(&joined(&events, "json")).unwrap(),
            reply["data"]
        );

        let mut events = vec![];
        let mut ask = json!({"id":"real","provider":"claude","model":"haiku","stream":true,
            "system":"You are Pip, a rabbit.","prompt":"Say your name and an umlaut, nothing else."});
        let reply = run(ask.clone(), |e| events.push(e)).unwrap();
        println!("{reply:?}\n{events:?}");
        assert_eq!(joined(&events, "text").trim(), reply["answer"]);

        ask["prompt"] = json!("Count from 1 to 200 in words.");
        let mut stopped = None;
        let result = run(ask, |_| {
            stopped.get_or_insert_with(Instant::now);
            cancel("real");
        });
        println!("cancelled after {:?}", stopped.unwrap().elapsed());
        assert_eq!(result.unwrap_err()["code"], "cancelled");
    }

    // ---- The learner's ChatGPT plan ----

    type Seen = Arc<Mutex<Vec<Value>>>;
    // Gives the replies in order. Tokens are "a1", "a2", …
    fn with_plan(
        replies: Vec<(u16, &'static str, String)>,
        ask: Ask,
    ) -> (Result<Value, Fail>, Vec<Value>, Vec<Value>) {
        let seen = Seen::default();
        let (keep, mut replies, mut renewed) = (seen.clone(), replies.into_iter(), 0);
        let base = crate::chatgpt::tests::openai(move |asked| match asked.line.as_str() {
            "POST /api/accounts/oauth/token" => {
                renewed += 1;
                let v = json!({"access_token":format!("a{renewed}"),"expires_in":3600});
                (200, "application/json", v.to_string())
            }
            "GET /v1/models" => (
                200,
                "application/json",
                r#"{"models":[{"slug":"best","visibility":"list"}]}"#.into(),
            ),
            "POST /v1/responses" => {
                assert!(asked.head.contains(&format!("Bearer a{renewed}")));
                keep.lock()
                    .unwrap()
                    .push(serde_json::from_str(&asked.body).unwrap());
                replies.next().unwrap()
            }
            other => panic!("{other}"),
        });
        let (learner, _) = crate::chatgpt::tests::signed_in(&base);
        let mut clock = Clock {
            cancelled: Arc::default(),
            limits: Setup::system().limits,
            streaming: false,
            start: Instant::now(),
            last: Instant::now(),
        };
        let mut events = vec![];
        let result = plan(&learner, &ask, &mut clock, &mut |e| events.push(e));
        let sent = seen.lock().unwrap().clone();
        (result, events, sent)
    }
    fn stream(events: &[Value]) -> (u16, &'static str, String) {
        let text = events
            .iter()
            .map(|e| format!("event: {}\ndata: {e}\n\n", field(e, "type")))
            .collect();
        (200, "text/event-stream", text)
    }
    fn word(place: u64, text: &str) -> Value {
        json!({"type":"response.output_text.delta","output_index":place,"delta":text})
    }
    fn completed() -> Value {
        json!({"type":"response.completed","response":{"usage":
            {"input_tokens":5,"output_tokens":2,"input_tokens_details":{"cached_tokens":1}}}})
    }
    const QUESTION: Ask = Ask {
        model: "",
        system: "You are Pip.",
        prompt: SECRET,
        image: "",
        schema: None,
        stream: true,
        research: false,
    };

    #[test]
    fn plan_names_the_pages_it_found() {
        let search = json!({"type":"web_search_call","action":{"type":"search","query":"Rust"}});
        let link = json!({"type":"url_citation","url":"https://example.org/a","title":"A"});
        let bad = json!({"type":"url_citation","url":"javascript:alert(1)","title":"B"});
        let events = stream(&[
            json!({"type":"response.output_item.added","output_index":0,"item":search}),
            json!({"type":"response.output_item.done","output_index":0,"item":search}),
            word(1, "Yes ([a](https://example.org/a))"),
            json!({"type":"response.output_text.annotation.added","output_index":1,"annotation":link}),
            json!({"type":"response.output_item.done","output_index":1,
                "item":{"type":"message","content":[{"type":"output_text","annotations":[link,bad]}]}}),
            completed(),
        ]);
        let refused = r#"{"error":{"message":"web_search is not available"}}"#.into();
        let ask = Ask {
            research: true,
            ..QUESTION
        };
        let (result, seen, sent) = with_plan(vec![(400, "application/json", refused), events], ask);
        assert_eq!(
            result.unwrap()["pages"],
            json!([{"url":"https://example.org/a","title":"A"}])
        );
        assert_eq!(sent[0]["tools"], json!([{"type":"web_search"}]));
        assert!(sent[1]["tools"].is_null());
        assert_eq!(seen[1], json!({"looking":"Rust"}));
    }

    #[test]
    fn plan_streams_text() {
        let aside = json!({"type":"response.output_item.added","output_index":0,
            "item":{"type":"message","phase":"commentary"}});
        let (result, events, sent) = with_plan(
            vec![stream(&[
                aside,
                word(0, "Let me look."),
                word(1, "Hello "),
                word(1, "Bäume"),
                completed(),
            ])],
            QUESTION,
        );
        let result = result.unwrap();
        assert_eq!(result["answer"], "Hello Bäume");
        assert_eq!(result["usage"]["input"], 5);
        assert_eq!(result["usage"]["output"], 2);
        assert_eq!(joined(&events, "text"), "Hello Bäume");
        assert_eq!(sent[0]["model"], "best");
        assert_eq!(sent[0]["store"], false);
        assert_eq!(sent[0]["instructions"], "You are Pip.");
        assert_eq!(
            sent[0]["input"][0]["content"],
            json!([{"type":"input_text","text":SECRET}])
        );
    }

    #[test]
    fn plan_takes_pictures_and_a_schema() {
        let schema = json!({"type":"object"});
        let ask = Ask {
            model: "small",
            image: "AAAA",
            schema: Some(&schema),
            ..QUESTION
        };
        let (result, _, sent) = with_plan(
            vec![
                (
                    400,
                    "application/json",
                    r#"{"error":{"code":"invalid_json_schema"}}"#.into(),
                ),
                stream(&[word(0, "{}"), completed()]),
            ],
            ask,
        );
        assert_eq!(result.unwrap()["answer"], "{}");
        assert_eq!(sent[0]["model"], "small");
        assert_eq!(sent[0]["text"]["format"]["schema"], schema);
        assert_eq!(
            sent[0]["input"][0]["content"][1],
            json!({"type":"input_image","image_url":"data:image/png;base64,AAAA"})
        );
        // A schema it does not take is described in words.
        assert!(sent[1]["text"].is_null());
        assert!(field(&sent[1]["input"][0]["content"][0], "text").contains("JSON Schema"));
    }

    #[test]
    fn plan_failures() {
        // A token that ended early is renewed once.
        let refused = || (401, "application/json", String::from("{}"));
        let (result, _, sent) = with_plan(
            vec![refused(), stream(&[word(0, "Yes"), completed()])],
            QUESTION,
        );
        assert_eq!(result.unwrap()["answer"], "Yes");
        assert_eq!(sent.len(), 2);
        let (result, _, _) = with_plan(vec![refused(), refused()], QUESTION);
        assert_eq!(result.unwrap_err(), LOGIN);

        let failed = |code: &str| {
            stream(&[
                word(0, "Half"),
                json!({"type":"response.failed","response":{"error":{"code":code,"message":SECRET}}}),
            ])
        };
        // What a request does not need is left out before it fails. Then the sign-in is
        // checked, and the learner reads what OpenAI said.
        let schema = json!({"type":"object"});
        let ask = || Ask {
            research: true,
            schema: Some(&schema),
            ..QUESTION
        };
        let unclear = || {
            let body = r#"{"error":{"code":"unsupported","param":"x","message":"Not for you."}}"#;
            (400, "application/json", String::from(body))
        };
        let (result, _, sent) = with_plan(
            vec![unclear(), unclear(), stream(&[word(0, "{}"), completed()])],
            ask(),
        );
        assert_eq!(result.unwrap()["answer"], "{}");
        assert!(sent[1]["tools"].is_null() && sent[1]["text"].is_object());
        assert!(field(&sent[1], "instructions").contains("cannot search"));
        assert!(sent[2]["text"].is_null());
        let (result, events, sent) = with_plan((0..4).map(|_| unclear()).collect(), ask());
        assert_eq!((result.unwrap_err(), sent.len()), (REFUSED, 4));
        assert_eq!(
            events,
            [json!({"said":"Not for you. (400, unsupported, x)"})]
        );

        for (reply, expected) in [
            (failed("subscription_sharing_usage_limit_exceeded"), LIMIT),
            (
                failed("subscription_sharing_user_not_eligible"),
                crate::chatgpt::REFUSED,
            ),
            (failed("context_length_exceeded"), TOO_LONG),
            (failed("server_error"), FAILED),
            (stream(&[word(0, "Half")]), OFFLINE),
            (stream(&[completed()]), EMPTY),
        ] {
            let (result, _, _) = with_plan(vec![reply], QUESTION);
            assert_eq!(result.unwrap_err(), expected);
        }
    }
}
