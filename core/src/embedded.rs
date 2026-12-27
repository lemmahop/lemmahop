// iOS starts no programs, so Any runs inside the app there: the official library of the
// same release. It allows one server per process. Opening another account ends the first.
use super::vault::Secret;
use std::ffi::{c_char, c_int, CStr, CString};
use std::net::{SocketAddr, TcpStream};
use std::path::Path;
use std::sync::Mutex;
use std::time::Duration;

// See anylib.h in any.xcframework. Both texts end with a zero.
#[repr(C)]
struct Started {
    code: i32,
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
    fn AnyLibStop();
}

#[derive(Default)]
struct Engine {
    // Counts the starts, so that the handle of an earlier one never stops a later one.
    start: u32,
    running: bool,
}
static ENGINE: Mutex<Engine> = Mutex::new(Engine {
    start: 0,
    running: false,
});

// Stands where a process is on a computer.
pub struct Child {
    start: u32,
    port: u16,
}
impl Child {
    pub fn id(&self) -> u32 {
        self.start
    }
    // iOS may close the port while the app is in the background.
    pub fn try_wait(&mut self) -> std::io::Result<Option<&'static str>> {
        let engine = ENGINE.lock().unwrap();
        if !engine.running || engine.start != self.start {
            return Ok(Some("another account was opened"));
        }
        let addr = SocketAddr::from(([127, 0, 0, 1], self.port));
        Ok(
            match TcpStream::connect_timeout(&addr, Duration::from_secs(2)) {
                Ok(_) => None,
                Err(_) => Some("its port is closed"),
            },
        )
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
    // SAFETY: the library always ends the text within its bounds.
    let port = unsafe { CStr::from_ptr(result.address.as_ptr()) }
        .to_str()
        .ok()
        .and_then(|a| a.strip_prefix("127.0.0.1:")?.parse().ok());
    let Some(port) = port else {
        halt(&mut engine);
        return Err(BAD);
    };
    let child = Child {
        start: engine.start,
        port,
    };
    Ok((child, port, token))
}
