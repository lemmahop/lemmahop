//! Speech recognition on this device: which models there are, how they get here, and how
//! a recording becomes text.
use crate::studio::field;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    io::{ErrorKind, Read, Write},
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        Mutex,
    },
    time::Duration,
};

struct Model {
    id: &'static str,
    file: &'static str,
    bytes: u64,
    sha256: &'static str,
}
// All of them know many languages. The last one is shortened, which costs almost nothing in
// quality and makes it smaller and faster than the medium one.
const MODELS: [Model; 4] = [
    Model {
        id: "tiny",
        file: "ggml-tiny.bin",
        bytes: 77_691_713,
        sha256: "be07e048e1e599ad46341c8d2a135645097a538221678b7acdd1b1919c6e1b21",
    },
    Model {
        id: "base",
        file: "ggml-base.bin",
        bytes: 147_951_465,
        sha256: "60ed5bc3dd14eea856493d334349b405782ddcaf0028d4b5df4088345fba2efe",
    },
    Model {
        id: "small",
        file: "ggml-small.bin",
        bytes: 487_601_967,
        sha256: "1be3a9b2063867b937e64e2ec7483364a79917e157fa98c5d94b5c1fffea987b",
    },
    Model {
        id: "turbo",
        file: "ggml-large-v3-turbo-q5_0.bin",
        bytes: 574_041_195,
        sha256: "394221709cd5ad1f40c46e6031ca61bce88931e6e088c188294c6d5a55ffa7e2",
    },
];
const PLACE: &str =
    "https://huggingface.co/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1/";

fn model(id: &str) -> Result<&'static Model, String> {
    MODELS
        .iter()
        .find(|m| m.id == id)
        .ok_or("Unknown speech model".into())
}
fn preset() -> Option<PathBuf> {
    std::env::var_os("WHISPER_MODEL")
        .filter(|p| !p.is_empty())
        .map(PathBuf::from)
}
/// The way people write a path: in quotes from the file manager, or with ~ for their folder.
fn written(path: &str) -> PathBuf {
    let path = path
        .strip_prefix(['"', '\''])
        .and_then(|p| p.strip_suffix(['"', '\'']))
        .unwrap_or(path);
    let path = path.strip_prefix("file://").unwrap_or(path);
    let home = std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" });
    match (path.strip_prefix("~/"), home) {
        (Some(rest), Some(home)) => Path::new(&home).join(rest),
        _ => path.into(),
    }
}
/// The model for a request: a file of its own, one of the list, or whatever is there.
fn chosen(v: &Value, dir: &Path) -> PathBuf {
    let path = field(v, "path");
    if !path.is_empty() {
        return written(path);
    }
    if let Ok(m) = model(field(v, "model")) {
        return dir.join(m.file);
    }
    preset().unwrap_or_else(|| {
        MODELS
            .iter()
            .rev()
            .map(|m| dir.join(m.file))
            .find(|p| p.is_file())
            .unwrap_or_else(|| dir.join(MODELS[0].file))
    })
}
/// Whether whisper.cpp can read a file: its own mark, then the number of words it knows.
/// Models for other programs, and small ones that only detect speech, fail here.
fn readable(path: &Path) -> bool {
    let mut head = [0; 8];
    let words = std::fs::File::open(path)
        .and_then(|mut f| f.read_exact(&mut head))
        .map(|_| u32::from_le_bytes([head[4], head[5], head[6], head[7]]));
    head.starts_with(b"lmgg") && matches!(words, Ok(50_000..=60_000))
}
#[cfg(not(feature = "whisper-rs"))]
fn installed() -> bool {
    use std::process::Stdio;
    crate::command("whisper-cli")
        .arg("--help")
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .is_ok()
}
#[cfg(feature = "whisper-rs")]
fn installed() -> bool {
    true
}
/// "ready", or what is missing. The program comes first, so that nobody loads a big file
/// and only then hears that it is of no use yet.
pub fn ready(v: &Value, dir: &Path) -> &'static str {
    let path = chosen(v, dir);
    if !installed() {
        "cli"
    } else if !path.is_file() {
        if field(v, "path").is_empty() {
            "model"
        } else {
            "path"
        }
    } else if !readable(&path) {
        "format"
    } else {
        "ready"
    }
}

struct Loading {
    id: &'static str,
    done: u64,
}
static LOADING: Mutex<Option<Loading>> = Mutex::new(None);
static STOP: AtomicBool = AtomicBool::new(false);
fn loading() -> std::sync::MutexGuard<'static, Option<Loading>> {
    LOADING.lock().unwrap_or_else(|e| e.into_inner())
}

/// Everything the settings show.
pub fn about(v: &Value, dir: &Path) -> Value {
    let models: Vec<_> = MODELS
        .iter()
        .map(|m| json!({"id": m.id, "bytes": m.bytes, "here": dir.join(m.file).is_file()}))
        .collect();
    let path = chosen(v, dir);
    json!({
        "models": models,
        "need": ready(v, dir),
        "using": MODELS.iter().find(|m| dir.join(m.file) == path).map(|m| m.id),
        "preset": preset(),
        "loading": loading().as_ref().map(|l| json!({"id": l.id, "done": l.done})),
    })
}
pub fn stop() {
    STOP.store(true, Ordering::Relaxed);
}
pub fn remove(id: &str, dir: &Path) -> Result<(), String> {
    match std::fs::remove_file(dir.join(model(id)?.file)) {
        Err(e) if e.kind() != ErrorKind::NotFound => Err(e.to_string()),
        _ => Ok(()),
    }
}
pub fn download(id: &str, dir: &Path) -> Result<(), String> {
    let m = model(id)?;
    {
        let mut now = loading();
        if now.is_some() {
            return Err("Another model is being downloaded. Wait for it or stop it.".into());
        }
        *now = Some(Loading { id: m.id, done: 0 });
        STOP.store(false, Ordering::Relaxed);
    }
    let result = fetch(m, &format!("{PLACE}{}", m.file), dir);
    *loading() = None;
    result
}
fn fetch(m: &Model, url: &str, dir: &Path) -> Result<(), String> {
    let disk = |e: std::io::Error| match e.kind() {
        ErrorKind::StorageFull => "There is not enough space on this device.".to_string(),
        _ => e.to_string(),
    };
    std::fs::create_dir_all(dir).map_err(disk)?;
    // Big files take their time on a slow line. Only silence ends the download.
    let mut source = ureq::AgentBuilder::new()
        .timeout_connect(Duration::from_secs(20))
        .timeout_read(Duration::from_secs(60))
        .build()
        .get(url)
        .call()
        .map_err(|_| "The download broke off. Try again.")?
        .into_reader()
        .take(m.bytes + 1);
    let mut file = tempfile::NamedTempFile::new_in(dir).map_err(disk)?;
    let mut hash = Sha256::new();
    let mut buf = vec![0; 1 << 18];
    loop {
        if STOP.load(Ordering::Relaxed) {
            return Err("The download was stopped.".into());
        }
        let n = source
            .read(&mut buf)
            .map_err(|_| "The download broke off. Try again.")?;
        if n == 0 {
            break;
        }
        hash.update(&buf[..n]);
        file.write_all(&buf[..n]).map_err(disk)?;
        if let Some(l) = loading().as_mut() {
            l.done += n as u64;
        }
    }
    if format!("{:x}", hash.finalize()) != m.sha256 {
        return Err("The download is damaged. Try again.".into());
    }
    file.persist(dir.join(m.file)).map_err(|e| disk(e.error))?;
    Ok(())
}

/// Whether anything can be heard in a recording of 16-bit samples. Out of silence, these
/// models make up words.
fn audible(wav: &[u8]) -> bool {
    let samples: Vec<_> = wav[44..]
        .as_chunks::<2>()
        .0
        .iter()
        .map(|p| f64::from(i16::from_le_bytes(*p)))
        .collect();
    // A tenth of a second, so that one click is not taken for a word.
    samples.chunks(1600).any(|part| {
        let mean = part.iter().sum::<f64>() / part.len() as f64;
        let power = part.iter().map(|s| (s - mean).powi(2)).sum::<f64>() / part.len() as f64;
        power.sqrt() > 60.
    })
}
fn plain(text: &str) -> String {
    text.split(|c: char| !c.is_alphanumeric())
        .filter(|w| !w.is_empty())
        .collect::<Vec<_>>()
        .join(" ")
        .to_lowercase()
}
/// Writes a recording down. `prompt` is what the learner was asked. It helps with names and
/// technical terms that a model would otherwise spell as it likes.
pub fn listen(v: &Value, wav: &[u8], dir: &Path) -> Result<String, String> {
    let path = chosen(v, dir);
    match ready(v, dir) {
        "ready" => {}
        "cli" => return Err("Install whisper-cli".into()),
        "format" => return Err("This file is not a speech model for whisper.cpp.".into()),
        _ => return Err("The speech model is not on this device.".into()),
    }
    if !audible(wav) {
        return Ok(String::new());
    }
    let hint: String = field(v, "prompt").chars().take(600).collect();
    let hint = hint.replace(['\n', '\r', '\0'], " ");
    let text = transcribe(&path, wav, &hint)?;
    // In a noisy recording without words, a model repeats the hint. A learner may also have
    // said just these words, so it listens once more without it.
    if !hint.is_empty() && format!(" {} ", plain(&hint)).contains(&format!(" {} ", plain(&text))) {
        return transcribe(&path, wav, "");
    }
    Ok(text)
}
#[cfg(feature = "whisper-rs")]
fn transcribe(path: &Path, wav: &[u8], hint: &str) -> Result<String, String> {
    use whisper_rs::{FullParams, SamplingStrategy, WhisperContext, WhisperContextParameters};
    static CACHE: Mutex<Option<(PathBuf, WhisperContext)>> = Mutex::new(None);
    let mut cache = CACHE.lock().map_err(|_| "Restart Lemmahop")?;
    if cache.as_ref().is_none_or(|(kept, _)| kept != path) {
        *cache = None;
        let context = WhisperContext::new_with_params(
            path.to_str().ok_or("Invalid path")?,
            WhisperContextParameters::default(),
        )
        .map_err(|_| "This file is not a speech model for whisper.cpp.")?;
        *cache = Some((path.into(), context));
    }
    let mut state = cache
        .as_ref()
        .unwrap()
        .1
        .create_state()
        .map_err(|e| e.to_string())?;
    let mut params = FullParams::new(SamplingStrategy::Greedy { best_of: 1 });
    params.set_language(None);
    params.set_initial_prompt(hint);
    params.set_print_progress(false);
    params.set_print_realtime(false);
    params.set_print_timestamps(false);
    let samples: Vec<_> = wav[44..]
        .as_chunks::<2>()
        .0
        .iter()
        .map(|p| f32::from(i16::from_le_bytes(*p)) / 32768.)
        .collect();
    state.full(params, &samples).map_err(|e| e.to_string())?;
    Ok(state
        .as_iter()
        .map(|s| s.to_string())
        .collect::<String>()
        .trim()
        .into())
}
#[cfg(not(feature = "whisper-rs"))]
fn transcribe(path: &Path, wav: &[u8], hint: &str) -> Result<String, String> {
    let dir = tempfile::tempdir().map_err(|e| e.to_string())?;
    std::fs::write(dir.path().join("voice.wav"), wav).map_err(|e| e.to_string())?;
    // Half of what the system counts are real cores. More than eight bring nothing.
    let cores = std::thread::available_parallelism().map_or(4, |n| n.get());
    let threads = (cores / 2).clamp(4.min(cores), 8);
    let mut cmd = crate::command("whisper-cli");
    cmd.current_dir(dir.path())
        .arg("-m")
        .arg(std::path::absolute(path).map_err(|e| e.to_string())?)
        .args(["-t", &threads.to_string()])
        .args(["-l", "auto", "-otxt", "-f", "voice.wav"]);
    if !hint.is_empty() {
        cmd.arg("--prompt").arg(hint);
    }
    let result = cmd.output().map_err(|_| "Install whisper-cli")?;
    if !result.status.success() {
        return Err("Whisper failed to transcribe".into());
    }
    let text = std::fs::read(dir.path().join("voice.wav.txt")).map_err(|e| e.to_string())?;
    // A letter can be cut in two at the end of a segment, and each one has its own line.
    let text = String::from_utf8_lossy(&text);
    Ok(text.split_whitespace().collect::<Vec<_>>().join(" "))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::net::TcpListener;

    fn wav(samples: impl Iterator<Item = i16>) -> Vec<u8> {
        let mut v = vec![0; 44];
        v.extend(samples.flat_map(i16::to_le_bytes));
        v
    }
    fn header(words: u32) -> Vec<u8> {
        [b"lmgg".as_slice(), &words.to_le_bytes(), &[0; 8]].concat()
    }

    #[test]
    fn silence_is_not_written_down() {
        assert!(!audible(&wav((0..16000).map(|_| 0))));
        // The hum of a quiet room, and a microphone that is off centre.
        assert!(!audible(&wav((0..16000).map(|i| 900 + (i % 7) as i16 * 5))));
        assert!(audible(&wav((0..16000).map(|i| {
            if i > 8000 && i % 40 < 20 {
                400
            } else {
                0
            }
        }))));
    }
    #[test]
    fn a_model_is_a_name_a_path_or_what_is_there() {
        let dir = tempfile::tempdir().unwrap();
        let at = |f: &str| dir.path().join(f);
        let of = |v: Value| chosen(&v, dir.path());
        assert_eq!(of(json!({"model":"small"})), at("ggml-small.bin"));
        assert_eq!(
            of(json!({"model":"small","path":"/m/x.bin"})),
            Path::new("/m/x.bin")
        );
        assert_eq!(
            of(json!({"path":"\"/m/my x.bin\""})),
            Path::new("/m/my x.bin")
        );
        if cfg!(unix) {
            assert!(of(json!({"path":"~/x.bin"})).is_absolute());
        }
        if preset().is_none() {
            assert_eq!(of(json!({})), at("ggml-tiny.bin"));
            std::fs::write(at("ggml-tiny.bin"), "").unwrap();
            std::fs::write(at("ggml-small.bin"), "").unwrap();
            // Whoever has a better one gets it.
            assert_eq!(of(json!({})), at("ggml-small.bin"));
        }
        remove("small", dir.path()).unwrap();
        remove("small", dir.path()).unwrap();
        assert!(!at("ggml-small.bin").exists() && at("ggml-tiny.bin").exists());
        assert!(remove("../x", dir.path()).is_err());
    }
    #[test]
    fn other_files_are_no_speech_model() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("m.bin");
        let check = |bytes: &[u8]| {
            std::fs::write(&file, bytes).unwrap();
            readable(&file)
        };
        assert!(check(&header(51_864)) && check(&header(51_865)) && check(&header(51_866)));
        assert!(!check(&header(10)) && !check(b"GGUF____") && !check(b"PK") && !check(b""));
        assert!(!readable(dir.path()));
    }
    /// Needs whisper-cli and, in SPEECH, a 16 kHz mono WAV file with a header of 44 bytes.
    #[test]
    #[ignore = "downloads a real model"]
    fn real_model() {
        let dir = tempfile::tempdir().unwrap();
        let sound = std::fs::read(std::env::var("SPEECH").unwrap()).unwrap();
        let v = json!({"model":"tiny","prompt":std::env::var("ASKED").unwrap_or_default()});
        assert_eq!(ready(&v, dir.path()), "model");
        let path = dir.path().to_path_buf();
        let load = std::thread::spawn(move || download("tiny", &path));
        while !load.is_finished() {
            std::thread::sleep(Duration::from_millis(200));
            println!("{}", about(&v, dir.path())["loading"]);
        }
        load.join().unwrap().unwrap();
        assert_eq!(ready(&v, dir.path()), "ready");
        println!("{}", listen(&v, &sound, dir.path()).unwrap());
    }
    #[test]
    fn a_download_arrives_whole_or_not_at_all() {
        let dir = tempfile::tempdir().unwrap();
        let server = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/m", server.local_addr().unwrap());
        std::thread::spawn(move || {
            for body in ["hello", "hullo", "hello and more"] {
                let (mut s, _) = server.accept().unwrap();
                let _ = s.read(&mut [0; 2000]);
                let _ = write!(
                    s,
                    "HTTP/1.1 200 OK\r\nContent-Length: {}\r\n\r\n{body}",
                    body.len()
                );
            }
        });
        let m = Model {
            id: "x",
            file: "x.bin",
            bytes: 5,
            sha256: "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824",
        };
        fetch(&m, &url, dir.path()).unwrap();
        assert_eq!(std::fs::read(dir.path().join("x.bin")).unwrap(), b"hello");
        assert!(fetch(&m, &url, dir.path()).unwrap_err().contains("damaged"));
        assert!(fetch(&m, &url, dir.path()).unwrap_err().contains("damaged"));
        // Nothing half finished stays behind.
        assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 1);
    }
}
