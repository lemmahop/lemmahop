//! Voices for reading aloud on Linux. The web view there speaks English at best, so the
//! text goes to the speech service of the desktop, through its own program spd-say.
use serde::Serialize;
use std::{
    process::{Child, Command, Stdio},
    sync::Mutex,
};

#[derive(Serialize, PartialEq, Debug)]
pub struct Voice {
    name: String,
    lang: String,
    module: String,
}
static SPEAKING: Mutex<Option<Child>> = Mutex::new(None);

fn ask(args: &[&str]) -> Option<String> {
    let out = Command::new("spd-say")
        .args(args)
        .env("LC_ALL", "C")
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .output()
        .ok()?;
    out.status
        .success()
        .then(|| String::from_utf8_lossy(&out.stdout).into_owned())
}
// A table of name, language and variant. A name can have spaces, and the variants of a
// voice only change its pitch.
fn list(table: &str, module: &str) -> Vec<Voice> {
    table
        .lines()
        .skip(1)
        .filter_map(|line| {
            let words: Vec<&str> = line.split_whitespace().collect();
            let [name @ .., lang, "none"] = &words[..] else {
                return None;
            };
            (!name.is_empty()).then(|| Voice {
                name: name.join(" "),
                lang: lang.to_string(),
                module: module.into(),
            })
        })
        .collect()
}
#[tauri::command(async)]
pub fn voices() -> Vec<Voice> {
    let modules = ask(&["-O"]).unwrap_or_default();
    modules
        .lines()
        .skip(1)
        .map(str::trim)
        .filter(|m| !m.is_empty())
        .flat_map(|m| list(&ask(&["-o", m, "-L"]).unwrap_or_default(), m))
        .collect()
}
/// Returns when the text was read or somebody stopped it.
#[tauri::command(async)]
pub fn say(
    text: String,
    name: String,
    lang: String,
    module: String,
    speed: f64,
) -> Result<(), String> {
    hush();
    let rate = ((speed - 1.0) * 80.0).clamp(-100.0, 100.0).round();
    let child = Command::new("spd-say")
        .args(["-w", "-o", &module, "-l", &lang, "-y", &name])
        .args(["-r", &rate.to_string(), "--", &text])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| e.to_string())?;
    let id = child.id();
    *SPEAKING.lock().unwrap() = Some(child);
    loop {
        {
            let mut now = SPEAKING.lock().unwrap();
            // Another text or silence has taken its place.
            let Some(child) = now.as_mut().filter(|c| c.id() == id) else {
                return Ok(());
            };
            if let Some(end) = child.try_wait().map_err(|e| e.to_string())? {
                *now = None;
                return if end.success() {
                    Ok(())
                } else {
                    Err("The speech service of this computer did not answer.".into())
                };
            }
        }
        std::thread::sleep(std::time::Duration::from_millis(40));
    }
}
/// Only stops the service while it reads for the app. A screen reader uses it, too.
#[tauri::command(async)]
pub fn hush() {
    if let Some(mut child) = SPEAKING.lock().unwrap().take() {
        if let Ok(None) = child.try_wait() {
            ask(&["-S"]);
            let _ = child.kill();
            let _ = child.wait();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn reads_the_table_of_voices() {
        let table = "      NAME      LANGUAGE     VARIANT\n   German   de   none\n  German+Adam  de  Adam\n  English (Great Britain)   en-gb  none\n\n";
        let voice = |name: &str, lang: &str| Voice {
            name: name.into(),
            lang: lang.into(),
            module: "espeak-ng".into(),
        };
        assert_eq!(
            list(table, "espeak-ng"),
            [
                voice("German", "de"),
                voice("English (Great Britain)", "en-gb")
            ]
        );
        assert!(list("", "x").is_empty());
    }
}
