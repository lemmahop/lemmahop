use super::Reply;
use std::{
    io::Write,
    process::{Command, Stdio},
};
pub fn extract(kind: String, source: String) -> Reply {
    if !matches!(kind.as_str(), "media" | "website" | "youtube" | "pdf") || source.len() > 4096 {
        return Err("Unsupported source".into());
    }
    let mut child = Command::new("python3")
        .args(["-I", "-c", include_str!("extract.py"), &kind])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|_| "Install Python 3 or use nix develop")?;
    child
        .stdin
        .take()
        .unwrap()
        .write_all(source.as_bytes())
        .map_err(|_| "Could not read source")?;
    let result = child.wait_with_output().map_err(|_| "Extraction failed")?;
    if !result.status.success() {
        return Err(String::from_utf8_lossy(&result.stderr)
            .chars()
            .take(400)
            .collect());
    }
    serde_json::from_slice(&result.stdout).map_err(|_| "No readable material".into())
}
