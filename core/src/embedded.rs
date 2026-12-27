// iOS starts no programs, so Any runs inside the app there: the official library of the
// same release. It allows one server per process. Opening another account ends the first.
use super::vault::Secret;
use std::ffi::{c_char, c_int, CStr, CString};
use std::net::{SocketAddr, TcpStream};
use std::path::Path;
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Mutex,
};
use std::time::Duration;

// See anylib.h in any.xcframework. Both texts end with a zero. The library returns this by
// value, so every field has to be here, in this order. Compare it with each new version.
#[repr(C)]
struct Started {
    code: i32,
    // Counts how often the port was opened again.
    _listener: i64,
    address: [c_char; 64],
    message: [c_char; 512],
}
extern "C" {
    // Missing arguments may be null and count as empty.
    fn AnyLibStartWithMode(
        dir: *const c_char,
        addr: *const c_char,
        nodeconf: *const c_char,
        push_peer: *const c_char,
        push_addrs: *const c_char,
        mode: *const c_char,
        token: *const c_char,
    ) -> Started;
    // 0 is the background, 1 the foreground. Opens the port again if iOS has closed it.
    fn AnyLibSetDeviceState(state: i32) -> Started;
    fn AnyLibStop();
}

impl Started {
    fn port(&self) -> Option<u16> {
        if self.code != 0 {
            return None;
        }
        // SAFETY: the library always ends the text within its bounds.
        unsafe { CStr::from_ptr(self.address.as_ptr()) }
            .to_str()
            .ok()?
            .strip_prefix("127.0.0.1:")?
            .parse()
            .ok()
    }
}

struct Engine {
    // Counts the starts, so that the handle of an earlier one never stops a later one.
    start: u32,
    running: bool,
    port: u16,
}
static ENGINE: Mutex<Engine> = Mutex::new(Engine {
    start: 0,
    running: false,
    port: 0,
});
// Whether the app is on the screen.
static FRONT: AtomicBool = AtomicBool::new(true);

impl Engine {
    // The account stays open meanwhile. The port may be a different one afterwards.
    fn wake(&mut self) -> bool {
        // SAFETY: takes a number and returns a copy.
        let state = unsafe { AnyLibSetDeviceState(FRONT.load(Ordering::SeqCst).into()) };
        let port = state.port();
        self.port = port.unwrap_or(self.port);
        port.is_some()
    }
}

/// Tells Any that the app has come to the screen or left it. Then it replaces the
/// connections that have died meanwhile. That may take a second, so nobody waits for it.
pub fn front(front: bool) {
    // Here and not in the thread, so that the last call counts, whichever thread is first.
    FRONT.store(front, Ordering::SeqCst);
    std::thread::spawn(|| {
        let mut engine = ENGINE.lock().unwrap();
        if engine.running {
            engine.wake();
        }
    });
}

// Stands where a process is on a computer.
pub struct Child {
    start: u32,
}
impl Child {
    pub fn id(&self) -> u32 {
        self.start
    }
    pub fn port(&self) -> u16 {
        ENGINE.lock().unwrap().port
    }
    // iOS may close the port while the app is in the background. Any opens it again, and
    // only if that fails does the account have to be opened once more.
    pub fn try_wait(&mut self) -> std::io::Result<Option<&'static str>> {
        let mut engine = ENGINE.lock().unwrap();
        if !engine.running || engine.start != self.start {
            return Ok(Some("another account was opened"));
        }
        let addr = SocketAddr::from(([127, 0, 0, 1], engine.port));
        let open = TcpStream::connect_timeout(&addr, Duration::from_secs(2)).is_ok();
        Ok((!open && !engine.wake()).then_some("its port is closed"))
    }
}

fn halt(engine: &mut Engine) {
    if engine.running {
        // SAFETY: takes nothing and waits until the server has ended.
        unsafe { AnyLibStop() }
        engine.running = false;
    }
}
pub fn stop(child: &mut Child) {
    let mut engine = ENGINE.lock().unwrap();
    if engine.start == child.start {
        halt(&mut engine)
    }
}

// The code of the library, never its message, which may contain paths.
pub fn start(
    dir: &Path,
    network: Option<&str>,
    managed: bool,
) -> Result<(Child, u16, Option<Secret>), c_int> {
    const BAD: c_int = 5;
    let text = |s: &str| CString::new(s).map_err(|_| BAD);
    let token = if managed {
        let mut bytes = [0u8; 32];
        getrandom::getrandom(&mut bytes).map_err(|_| BAD)?;
        Some(Secret::new(
            bytes.iter().map(|b| format!("{b:02x}")).collect(),
        ))
    } else {
        None
    };
    let dir = text(dir.to_str().ok_or(BAD)?)?;
    let addr = text("127.0.0.1:0")?;
    let network = text(network.unwrap_or_default())?;
    let mode = text(if managed { "managed" } else { "standalone" })?;
    let secret = text(token.as_deref().map_or("", |t| t.as_str()))?;
    let mut engine = ENGINE.lock().unwrap();
    halt(&mut engine);
    // SAFETY: every text outlives the call, and the library copies what it keeps.
    let result = unsafe {
        AnyLibStartWithMode(
            dir.as_ptr(),
            addr.as_ptr(),
            network.as_ptr(),
            std::ptr::null(),
            std::ptr::null(),
            mode.as_ptr(),
            secret.as_ptr(),
        )
    };
    if result.code != 0 {
        return Err(result.code);
    }
    engine.start += 1;
    engine.running = true;
    let Some(port) = result.port() else {
        halt(&mut engine);
        return Err(BAD);
    };
    engine.port = port;
    let child = Child {
        start: engine.start,
    };
    Ok((child, port, token))
}

// Runs in a simulator, because only there is the library.
#[cfg(test)]
mod tests {
    use super::*;
    use std::os::fd::{AsRawFd, FromRawFd, OwnedFd};

    extern "C" {
        fn dup(fd: c_int) -> c_int;
        fn dup2(from: c_int, to: c_int) -> c_int;
    }
    // iOS takes the port away while the app sleeps. Here something else is put in its place.
    fn close(port: u16) {
        let nothing = std::fs::File::open("/dev/null").unwrap();
        let mut found = 0;
        for fd in 3..1024 {
            // SAFETY: only looks at a copy, which is closed again.
            let copy = unsafe { dup(fd) };
            if copy < 0 {
                continue;
            }
            // SAFETY: the copy belongs to nobody else.
            let socket = std::net::TcpListener::from(unsafe { OwnedFd::from_raw_fd(copy) });
            let here = socket.local_addr().is_ok_and(|a| a.port() == port);
            // The other end of a connection has the same port, but also a peer.
            let peer = std::net::TcpStream::from(OwnedFd::from(socket)).peer_addr();
            if here && peer.is_err() {
                // SAFETY: the library notices it with its next look at the port.
                assert!(unsafe { dup2(nothing.as_raw_fd(), fd) } >= 0);
                found += 1;
            }
        }
        assert!(found > 0, "Any listens nowhere");
    }

    #[test]
    fn any_goes_on_after_ios_has_closed_its_port() {
        let dir = tempfile::tempdir().unwrap();
        // A network that does not exist.
        let network: String = include_str!("../lab.yaml")
            .lines()
            .skip(2)
            .take_while(|l| l.starts_with("    "))
            .map(|l| format!("{}\n", &l[4..]))
            .collect();
        let (mut child, port, token) = start(dir.path(), Some(&network), true)
            .unwrap_or_else(|code| panic!("Any did not start (code {code})"));
        assert_eq!(port, child.port());
        ureq::post(&format!("http://127.0.0.1:{port}/v1/auth"))
            .set("X-Any-Control-Token", token.as_deref().unwrap())
            .send_json(serde_json::json!({}))
            .unwrap();
        assert_eq!(child.try_wait().unwrap(), None);
        let account = |port: u16| {
            let health = ureq::AgentBuilder::new()
                .timeout(Duration::from_secs(5))
                .build()
                .get(&format!("http://127.0.0.1:{port}/v1/health"))
                .call()
                .ok()?;
            let health: serde_json::Value = health.into_json().ok()?;
            Some(health["account"].as_str()?.to_owned())
        };
        let ours = account(port);
        assert!(ours.is_some());
        for _ in 0..3 {
            let port = child.port();
            close(port);
            assert_eq!(account(port), None, "the port is still open");
            assert_eq!(child.try_wait().unwrap(), None);
            // Nobody had to sign in again.
            assert_eq!(account(child.port()), ours);
        }
        front(false);
        front(true);
        assert_eq!(child.try_wait().unwrap(), None);
        stop(&mut child);
        assert!(child.try_wait().unwrap().is_some());
    }
}
