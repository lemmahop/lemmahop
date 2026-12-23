// A Python of our own with PyTorch, for lessons that need more than the small one in
// the page. Everything lives in one folder of the app, and removing that folder
// removes all of it. Code runs behind a fence: no network, no other files.
use crate::connect::{end, group, script, start as spawn};
use crate::studio::field;
use crate::tutor::{fail, Fail, Setup, Ticket, CANCELLED, DISK, TICK, TIMEOUT};
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    ffi::OsString,
    io::{BufRead, BufReader, Read, Write},
    net::TcpListener,
    path::{Path, PathBuf},
    process::{Child, ChildStdin, ChildStdout, Command, Stdio},
    sync::{
        atomic::{AtomicBool, Ordering},
        mpsc, Arc, LazyLock, Mutex, MutexGuard,
    },
    time::{Duration, Instant},
};

const KERNEL: &str = include_str!("kernel.py");
const PYTHON: &str = "3.13";
const PACKAGES: [&str; 5] = [
    "torch>=2.6",
    "numpy",
    "matplotlib",
    "pandas",
    "scikit-learn",
];
const STEP_TIME: Duration = Duration::from_secs(3600);
const HELLO_TIME: Duration = Duration::from_secs(60);
const INPUT: Fail = fail("input", "Lemmahop does not know this step.");
const SYSTEM: Fail = fail("system", "PyTorch does not support this computer.");
const TOOL: Fail = fail(
    "offline",
    "The installer could not be loaded. Check the connection and try again.",
);
const LOAD: Fail = fail(
    "offline",
    "PyTorch could not be loaded. Check the connection and the free space, then try again.",
);
const BROKEN: Fail = fail(
    "failed",
    "PyTorch is installed but does not start on this computer.",
);
const MISSING: Fail = fail("missing", "Python with PyTorch is not set up yet.");
const STOPPED: Fail = fail("stopped", "Python stopped.");

fn supported() -> bool {
    // There are no current versions for Macs with an Intel chip.
    match std::env::consts::OS {
        "macos" => cfg!(target_arch = "aarch64"),
        "linux" => cfg!(any(target_arch = "x86_64", target_arch = "aarch64")),
        "windows" => cfg!(target_arch = "x86_64"),
        _ => false,
    }
}

// ---- The folder ----

struct Home(PathBuf);
impl Home {
    fn at(&self, name: &str) -> PathBuf {
        self.0.join(name)
    }
    fn python(&self) -> PathBuf {
        self.at(if cfg!(windows) {
            "env/Scripts/python.exe"
        } else {
            "env/bin/python"
        })
    }
    // Written last, so it only exists when everything works.
    fn info(&self) -> Option<Value> {
        let text = std::fs::read_to_string(self.at("ready.json")).ok()?;
        let info: Value = serde_json::from_str(&text).ok()?;
        self.python().exists().then_some(info)
    }
}

fn megabytes(dir: &Path) -> u64 {
    fn bytes(dir: &Path) -> u64 {
        std::fs::read_dir(dir)
            .into_iter()
            .flatten()
            .flatten()
            .map(|entry| match entry.file_type() {
                Ok(kind) if kind.is_dir() => bytes(&entry.path()),
                Ok(kind) if kind.is_file() => entry.metadata().map_or(0, |m| m.len()),
                _ => 0,
            })
            .sum()
    }
    bytes(dir) / 1_000_000
}

fn clear(dir: &Path) -> Result<(), Fail> {
    match std::fs::remove_dir_all(dir) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(DISK),
        _ => Ok(()),
    }
}

// ---- Steps ----

pub fn run(request: Value, dir: &Path, mut emit: impl FnMut(Value)) -> Result<Value, Value> {
    let home = Home(dir.join("python"));
    let id = field(&request, "id");
    match field(&request, "op") {
        "look" => Ok(look(&home)),
        "install" => {
            let ticket = Ticket::new(id);
            install(&Setup::system(), &home, &ticket.0, &mut emit)
        }
        "remove" => {
            stop();
            clear(&home.0).map(|()| look(&home))
        }
        "start" => open(&home, id),
        "execute" => execute(id, field(&request, "code")),
        "stop" => {
            finish(id);
            Ok(Value::Null)
        }
        _ => Err(INPUT),
    }
    .map_err(|e| json!({"code": e.code, "message": e.message}))
}

fn look(home: &Home) -> Value {
    match home.info() {
        Some(mut info) => {
            info["supported"] = true.into();
            info["ready"] = true.into();
            info
        }
        // Whether the fence holds here is only known after the setup has tried it.
        None => json!({
            "supported": supported(),
            "ready": false,
            "fenced": !cfg!(windows),
        }),
    }
}

fn install(
    setup: &Setup,
    home: &Home,
    cancelled: &AtomicBool,
    emit: &mut dyn FnMut(Value),
) -> Result<Value, Fail> {
    if !supported() {
        return Err(SYSTEM);
    }
    stop();
    // An attempt that broke off leaves nothing behind that could disturb this one.
    let _ = std::fs::remove_file(home.at("ready.json"));
    for name in ["env", "work"] {
        clear(&home.at(name))?;
    }
    std::fs::create_dir_all(&home.0).map_err(|_| DISK)?;
    emit(json!({"step": "tool"}));
    let uv = tool(setup, home, cancelled)?;
    emit(json!({"step": "python"}));
    let mut cmd = uv_command(&uv, home);
    cmd.args(["venv", "--python", PYTHON]).arg(home.at("env"));
    wait(cmd, cancelled, &mut || {})?;
    emit(json!({"step": "packages", "mb": 0}));
    let mut cmd = uv_command(&uv, home);
    cmd.args(["pip", "install", "--only-binary", ":all:"]);
    // Behind the fence Python cannot keep what it compiles, so that happens now.
    cmd.args(["--compile-bytecode", "--python"])
        .arg(home.python());
    if !cfg!(target_os = "macos") {
        // The usual version brings gigabytes for graphics cards.
        cmd.args(["--torch-backend", "cpu"]);
    }
    cmd.args(PACKAGES);
    let mut last = Instant::now();
    wait(cmd, cancelled, &mut || {
        if last.elapsed() > Duration::from_secs(1) {
            emit(json!({"step": "packages", "mb": megabytes(&home.at("cache"))}));
            last = Instant::now();
        }
    })?;
    let _ = clear(&home.at("cache"));
    emit(json!({"step": "check"}));
    let info = check(home, cancelled)?;
    std::fs::write(home.at("ready.json"), info.to_string()).map_err(|_| DISK)?;
    Ok(look(home))
}

// uv installs Python and packages. One that is already here is used if it is new enough.
fn tool(setup: &Setup, home: &Home, cancelled: &AtomicBool) -> Result<PathBuf, Fail> {
    let own = home
        .at("bin")
        .join(if cfg!(windows) { "uv.exe" } else { "uv" });
    let known = |program: &Path| {
        let out = crate::command(program).arg("--version").output().ok()?;
        let text = String::from_utf8_lossy(&out.stdout).into_owned();
        let mut parts = text.split_whitespace().nth(1)?.split('.');
        let version: (u32, u32) = (parts.next()?.parse().ok()?, parts.next()?.parse().ok()?);
        (version >= (0, 8)).then(|| program.to_path_buf())
    };
    if let Some(program) = setup
        .find("uv")
        .into_iter()
        .chain([own.clone()])
        .find_map(|p| known(&p))
    {
        return Ok(program);
    }
    let url = if cfg!(windows) {
        "https://astral.sh/uv/install.ps1"
    } else {
        "https://astral.sh/uv/install.sh"
    };
    // This way the installer touches neither the PATH nor any file outside the folder.
    let place = [("UV_UNMANAGED_INSTALL", home.at("bin").into_os_string())];
    match script(url, "sh", &place, cancelled) {
        Ok(_) => known(&own).ok_or(TOOL),
        Err(e) if e.code == "cancelled" => Err(e),
        Err(_) => Err(TOOL),
    }
}

fn uv_command(uv: &Path, home: &Home) -> Command {
    let mut cmd = crate::command(uv);
    cmd.args(["--no-config", "--no-progress"])
        .args(["--python-preference", "only-managed"])
        .env("UV_CACHE_DIR", home.at("cache"))
        .env("UV_PYTHON_INSTALL_DIR", home.at("pythons"))
        .env_remove("VIRTUAL_ENV")
        .current_dir(&home.0);
    cmd
}

fn wait(mut cmd: Command, cancelled: &AtomicBool, tick: &mut dyn FnMut()) -> Result<(), Fail> {
    cmd.stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    let mut child = spawn(group(&mut cmd)).map_err(|_| TOOL)?;
    let since = Instant::now();
    loop {
        match child.try_wait() {
            Ok(Some(status)) if status.success() => return Ok(()),
            Ok(None) if cancelled.load(Ordering::SeqCst) => {
                end(&mut child);
                return Err(CANCELLED);
            }
            Ok(None) if since.elapsed() < STEP_TIME => {
                tick();
                std::thread::sleep(TICK);
            }
            Ok(None) => {
                end(&mut child);
                return Err(TIMEOUT);
            }
            _ => return Err(LOAD),
        }
    }
}

// A small training step says more than a version number.
fn check(home: &Home, cancelled: &AtomicBool) -> Result<Value, Fail> {
    let kernel = Kernel::start(home).map_err(|_| BROKEN)?;
    let kernel = Arc::new(kernel);
    let reply = {
        let (tx, rx) = mpsc::channel();
        let asked = kernel.clone();
        std::thread::spawn(move || {
            let _ = tx.send(asked.execute(CHECK));
        });
        let since = Instant::now();
        loop {
            match rx.recv_timeout(TICK) {
                Ok(reply) => break reply?,
                Err(mpsc::RecvTimeoutError::Disconnected) => return Err(BROKEN),
                _ if cancelled.load(Ordering::SeqCst) => return Err(CANCELLED),
                _ if since.elapsed() > Duration::from_secs(300) => return Err(BROKEN),
                _ => {}
            }
        }
    };
    let mut info: Value = reply["text"]
        .as_str()
        .and_then(|text| serde_json::from_str(text.lines().last()?).ok())
        .ok_or(BROKEN)?;
    info["fenced"] = kernel.fenced.into();
    info["mb"] = megabytes(&home.0).into();
    Ok(info)
}
const CHECK: &str = r#"
import json, platform, torch, matplotlib.pyplot, numpy, pandas, sklearn
x = torch.tensor([1.0, 2.0], requires_grad=True)
(x ** 2).sum().backward()
assert x.grad.tolist() == [2.0, 4.0]
device = "cuda" if torch.cuda.is_available() else "mps" if torch.backends.mps.is_available() else "cpu"
print(json.dumps({"torch": torch.__version__.split("+")[0], "python": platform.python_version(), "device": device}))
"#;

// ---- Running code ----

struct Kernel {
    child: Mutex<Child>,
    talk: Mutex<(ChildStdin, BufReader<ChildStdout>)>,
    fenced: bool,
    // Its folder goes when it ends.
    _work: tempfile::TempDir,
}
impl Drop for Kernel {
    fn drop(&mut self) {
        end(self.child.get_mut().unwrap_or_else(|e| e.into_inner()));
    }
}

impl Kernel {
    fn start(home: &Home) -> Result<Kernel, Fail> {
        // The fence of macOS is a program of its own. If it does not work here,
        // Python still starts, and "fenced" says what that means.
        if cfg!(target_os = "macos") {
            if let Ok(kernel) = Kernel::try_start(home, true) {
                if kernel.fenced {
                    return Ok(kernel);
                }
            }
            return Kernel::try_start(home, false);
        }
        Kernel::try_start(home, true)
    }
    fn try_start(home: &Home, fence: bool) -> Result<Kernel, Fail> {
        let root = home.0.canonicalize().map_err(|_| MISSING)?;
        let home = Home(root);
        std::fs::create_dir_all(home.at("work")).map_err(|_| DISK)?;
        // What the fence has to keep Python away from, to see whether it does.
        std::fs::write(home.at("fence-read"), "closed").map_err(|_| DISK)?;
        let door = TcpListener::bind("127.0.0.1:0").map_err(|_| STOPPED)?;
        let port = door.local_addr().map_err(|_| STOPPED)?.port();
        let work = tempfile::tempdir_in(home.at("work")).map_err(|_| DISK)?;
        let mut read: Vec<PathBuf> = [
            "/usr",
            "/lib",
            "/lib32",
            "/lib64",
            "/nix/store",
            "/run/current-system",
            "/etc/fonts",
            "/etc/ld.so.cache",
            "/etc/localtime",
            "/proc/cpuinfo",
            "/proc/meminfo",
            "/proc/self",
            "/proc/stat",
            "/sys/devices/system",
        ]
        .map(PathBuf::from)
        .into();
        read.extend([home.at("env"), home.at("pythons")]);
        let setup = json!({
            "landlock": fence && cfg!(target_os = "linux"),
            "read": read,
            "write": [work.path(), Path::new("/dev/null"), Path::new("/dev/urandom")],
            "work": work.path(),
            "outside": home.0,
            "port": port,
        });
        let python = home.python();
        let mut cmd = if fence && cfg!(target_os = "macos") {
            let mut cmd = Command::new("/usr/bin/sandbox-exec");
            let name = |key: &str, value: PathBuf| {
                let mut text = OsString::from(format!("{key}="));
                text.push(value);
                text
            };
            let user = std::env::var_os("HOME").map(PathBuf::from);
            cmd.args(["-p", FENCE])
                .arg("-D")
                .arg(name("USER", user.unwrap_or_else(|| "/Users".into())))
                .arg("-D")
                .arg(name("ENV", home.at("env")))
                .arg("-D")
                .arg(name("PYTHONS", home.at("pythons")))
                .arg("-D")
                .arg(name("WORK", work.path().into()))
                .arg(&python);
            cmd
        } else {
            crate::command(&python)
        };
        // Keys and passwords in the environment stay out as well.
        cmd.env_clear()
            .envs(std::env::vars_os().filter(|(name, _)| {
                let name = name.to_string_lossy().to_uppercase();
                name.starts_with("NIX_LD") || ["SYSTEMROOT", "WINDIR"].contains(&name.as_str())
            }))
            .envs(
                [
                    "HOME",
                    "USERPROFILE",
                    "TMPDIR",
                    "TEMP",
                    "TMP",
                    "MPLCONFIGDIR",
                ]
                .map(|name| (name, work.path())),
            )
            .envs([
                ("MPLBACKEND", "Agg"),
                ("LANG", "C.UTF-8"),
                ("PATH", ""),
                ("PYTORCH_ENABLE_MPS_FALLBACK", "1"),
            ])
            .args(["-I", "-c", KERNEL])
            .arg(setup.to_string())
            .current_dir(work.path())
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null());
        let mut child = spawn(group(&mut cmd)).map_err(|_| STOPPED)?;
        let (Some(input), Some(output)) = (child.stdin.take(), child.stdout.take()) else {
            end(&mut child);
            return Err(STOPPED);
        };
        // The first line has to come soon. A stuck start must not hang the app.
        let (tx, rx) = mpsc::channel();
        std::thread::spawn(move || {
            let mut output = BufReader::new(output);
            let hello = answer(&mut output);
            let _ = tx.send((hello, output));
        });
        let Ok((Ok(hello), output)) = rx.recv_timeout(HELLO_TIME) else {
            end(&mut child);
            return Err(STOPPED);
        };
        drop(door);
        Ok(Kernel {
            child: Mutex::new(child),
            talk: Mutex::new((input, output)),
            fenced: hello["fenced"] == true,
            _work: work,
        })
    }
    fn execute(&self, code: &str) -> Result<Value, Fail> {
        let mut talk = self.talk.lock().map_err(|_| STOPPED)?;
        let line = json!({ "code": code }).to_string() + "\n";
        talk.0.write_all(line.as_bytes()).map_err(|_| STOPPED)?;
        talk.0.flush().map_err(|_| STOPPED)?;
        answer(&mut talk.1)
    }
    fn stop(&self) {
        end(&mut self.child.lock().unwrap_or_else(|e| e.into_inner()));
    }
}

fn answer(output: &mut BufReader<ChildStdout>) -> Result<Value, Fail> {
    let mut line = vec![];
    output
        .by_ref()
        .take(20_000_000)
        .read_until(b'\n', &mut line)
        .map_err(|_| STOPPED)?;
    serde_json::from_slice(&line).map_err(|_| STOPPED)
}

// Rules of the macOS fence. The last rule that fits decides. Starting other programs
// is off, because one that the system opens would stand outside.
const FENCE: &str = r#"(version 1)
(allow default)
(deny network*)
(deny process-exec*)
(allow process-exec* (subpath (param "ENV")) (subpath (param "PYTHONS")))
(deny appleevent-send)
(deny signal (target others))
(deny file-write*)
(allow file-write* (subpath (param "WORK")) (literal "/dev/null"))
(deny file-read-data (subpath (param "USER")))
(allow file-read* (subpath (param "ENV")) (subpath (param "PYTHONS")) (subpath (param "WORK")))
"#;

type Kernels = HashMap<String, Arc<Kernel>>;
static KERNELS: LazyLock<Mutex<Kernels>> = LazyLock::new(Default::default);
fn kernels() -> MutexGuard<'static, Kernels> {
    KERNELS.lock().unwrap_or_else(|e| e.into_inner())
}
// Ends it even while it is busy. Then the waiting call gets its answer.
fn finish(id: &str) {
    let kernel = kernels().remove(id);
    if let Some(kernel) = kernel {
        kernel.stop();
    }
}

fn open(home: &Home, id: &str) -> Result<Value, Fail> {
    if id.is_empty() || id.len() > 64 {
        return Err(INPUT);
    }
    home.info().ok_or(MISSING)?;
    let kernel = Kernel::start(home)?;
    let fenced = kernel.fenced;
    // A lesson and a notebook at the same time are fine. More would fill the memory.
    let old: Vec<String> = kernels().keys().skip(2).cloned().collect();
    old.iter().for_each(|id| finish(id));
    kernels().insert(id.into(), Arc::new(kernel));
    Ok(json!({"fenced": fenced}))
}

fn execute(id: &str, code: &str) -> Result<Value, Fail> {
    let kernel = kernels().get(id).cloned().ok_or(STOPPED)?;
    let reply = kernel.execute(code);
    if reply.is_err() {
        finish(id);
    }
    reply
}

/// Ends every Python. For app exit.
pub fn stop() {
    for (_, kernel) in std::mem::take(&mut *kernels()) {
        kernel.stop();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ask(home: &Home, request: Value) -> Result<Value, Value> {
        run(request, home.0.parent().unwrap(), |_| {})
    }

    #[test]
    fn nothing_is_there_before_the_setup() {
        let dir = tempfile::tempdir().unwrap();
        let home = Home(dir.path().join("python"));
        let look = ask(&home, json!({"op": "look"})).unwrap();
        assert_eq!(look["ready"], false);
        let start = ask(&home, json!({"op": "start", "id": "a"})).unwrap_err();
        assert_eq!(start["code"], "missing");
        assert!(!home.0.exists(), "Looking must not create anything");
        let code = ask(&home, json!({"op": "execute", "id": "a", "code": "1"})).unwrap_err();
        assert_eq!(code["code"], "stopped");
        assert_eq!(ask(&home, json!({"op": "x"})).unwrap_err()["code"], "input");
    }

    #[test]
    fn a_half_finished_setup_is_not_ready() {
        let dir = tempfile::tempdir().unwrap();
        let home = Home(dir.path().join("python"));
        std::fs::create_dir_all(&home.0).unwrap();
        std::fs::write(home.at("ready.json"), "{\"torch\":\"2\"}").unwrap();
        assert_eq!(look(&home)["ready"], false);
    }

    // Downloads about 350 MB. LEMMAHOP_PYTHON keeps the folder for the next run.
    // cargo test --offline real_python -- --ignored --nocapture
    #[test]
    #[ignore]
    fn real_python() {
        let dir = tempfile::tempdir().unwrap();
        let place = std::env::var_os("LEMMAHOP_PYTHON").map(PathBuf::from);
        let home = Home(place.unwrap_or_else(|| dir.path().into()).join("python"));
        let request = |op: &str| json!({"op": op, "id": "real"});
        if look(&home)["ready"] == false {
            let since = Instant::now();
            let done = run(request("install"), home.0.parent().unwrap(), |e| {
                eprintln!("{:?} {e}", since.elapsed())
            });
            eprintln!("{:?} {done:?}", since.elapsed());
            assert_eq!(done.unwrap()["ready"], true);
        }
        let since = Instant::now();
        assert_eq!(ask(&home, request("start")).unwrap()["fenced"], true);
        let code = |code: &str| execute("real", code).unwrap();
        assert_eq!(
            code("import torch\ntorch.ones(2).sum().item()")["text"],
            "2.0\n"
        );
        eprintln!("first answer after {:?}", since.elapsed());
        assert_eq!(code("x = 1\nx + 1")["text"], "2\n");
        assert_eq!(code("x")["text"], "1\n", "Variables stay");
        assert!(
            code("import matplotlib.pyplot as p\np.plot([1])")["png"]
                .as_str()
                .unwrap()
                .len()
                > 100
        );
        for (bad, why) in [
            ("def f(:", "SyntaxError"),
            ("1/0", "line 1"),
            ("open('/etc/passwd').read()", "PermissionError"),
            (
                "import socket\nsocket.create_connection(('127.0.0.1', 1))",
                "Operation not permitted",
            ),
        ] {
            let error = code(bad)["error"].as_str().unwrap().to_owned();
            assert!(error.contains(why) && !error.contains("ast.py"), "{error}");
        }
        assert_eq!(
            code("import os\nsorted(os.environ)")["text"]
                .as_str()
                .unwrap()
                .contains("TOKEN"),
            false
        );
        // An endless loop ends from outside, and nothing stays behind.
        let busy = std::thread::spawn(|| execute("real", "while True: pass"));
        std::thread::sleep(Duration::from_millis(300));
        finish("real");
        assert_eq!(busy.join().unwrap().unwrap_err().code, "stopped");
        assert_eq!(std::fs::read_dir(home.at("work")).unwrap().count(), 0);
        eprintln!("{} MB", megabytes(&home.0));
    }
}
