// Explicit Linux capture option for WebKit builds lacking getUserMedia.
// PCM stays in memory. Stop or application exit terminates the child.
use base64::{engine::general_purpose::STANDARD, Engine};
use std::{
    io::Read,
    process::{Child, Command, Stdio},
    sync::Mutex,
    thread::JoinHandle,
};
struct Recording {
    child: Child,
    reader: JoinHandle<Vec<u8>>,
}
static RECORDING: Mutex<Option<Recording>> = Mutex::new(None);
pub fn start() -> Result<String, String> {
    let mut slot = RECORDING.lock().map_err(|_| "Microphone busy")?;
    if slot.is_some() {
        return Err("Already recording".into());
    }
    let mut child = Command::new("parec")
        .args([
            "--raw",
            "--format=s16le",
            "--rate=16000",
            "--channels=1",
            "--latency-msec=50",
        ])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|_| "Install parec or use browser capture")?;
    let stdout = child.stdout.take().unwrap();
    let reader = std::thread::spawn(move || {
        let mut pcm = Vec::new();
        let _ = stdout.take(240 * 32000).read_to_end(&mut pcm);
        pcm
    });
    *slot = Some(Recording { child, reader });
    Ok(String::new())
}
pub fn stop(discard: bool) -> Result<String, String> {
    let Some(mut recording) = RECORDING.lock().map_err(|_| "Microphone busy")?.take() else {
        return Err("No recording".into());
    };
    let _ = recording.child.kill();
    let _ = recording.child.wait();
    let pcm = recording.reader.join().map_err(|_| "Microphone error")?;
    if discard {
        return Ok(String::new());
    }
    if pcm.len() < 4800 {
        return Err("No audio. Check your PulseAudio or PipeWire input.".into());
    }
    Ok(STANDARD.encode(pcm))
}
