use serde_json::Value;

pub fn write_notebook(dir: &std::path::Path, name: &str, data: &Value) -> Result<String, String> {
    let bytes = serde_json::to_vec_pretty(data).map_err(|e| e.to_string())?;
    if bytes.len() > 10_000_000 || data["nbformat"] != 4 || !data["cells"].is_array() {
        return Err("Invalid notebook or export too large".into());
    }
    save_new(dir, name, "Practice", "ipynb", &bytes)
}

/// Saves a certificate made by the page. Only real PDF and PNG files are written.
pub fn write_certificate(
    dir: &std::path::Path,
    name: &str,
    kind: &str,
    data: &str,
) -> Result<String, String> {
    use base64::{engine::general_purpose::STANDARD, Engine};
    if data.len() > 40_000_000 {
        return Err("The file is too large".into());
    }
    let bytes = STANDARD.decode(data).map_err(|e| e.to_string())?;
    let (extension, start): (&str, &[u8]) = match kind {
        "pdf" => ("pdf", b"%PDF-"),
        "png" => ("png", b"\x89PNG\r\n\x1a\n"),
        _ => return Err("Choose PDF or PNG".into()),
    };
    if !bytes.starts_with(start) {
        return Err("This is not a valid file".into());
    }
    save_new(dir, name, "Certificate", extension, &bytes)
}

pub(crate) fn write_picture(
    dir: &std::path::Path,
    name: &str,
    data: &str,
) -> Result<String, String> {
    write_certificate(dir, name, "png", data)
}

// Never replaces a file. The caller cannot choose a folder or an extension.
fn save_new(
    dir: &std::path::Path,
    name: &str,
    fallback: &str,
    extension: &str,
    bytes: &[u8],
) -> Result<String, String> {
    use std::io::Write;
    let stem: String = name
        .chars()
        .filter(|c| c.is_alphanumeric() || matches!(c, ' ' | '-' | '_'))
        .take(50)
        .collect();
    let stem = if stem.trim().is_empty() {
        fallback
    } else {
        stem.trim()
    };
    for n in 0..100 {
        let suffix = if n == 0 {
            String::new()
        } else {
            format!(" ({n})")
        };
        let path = dir.join(format!("{stem}{suffix}.{extension}"));
        match std::fs::File::create_new(&path) {
            Ok(mut file) => {
                file.write_all(bytes).map_err(|e| e.to_string())?;
                return Ok(path.to_string_lossy().into_owned());
            }
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(e.to_string()),
        }
    }
    Err("Too many exports with this name".into())
}

#[test]
fn notebook_export_stays_in_directory_and_preserves_copies() {
    let dir = std::env::temp_dir().join(format!("lemmahop-export-{}", std::process::id()));
    std::fs::create_dir(&dir).unwrap();
    let mut data = serde_json::json!({"nbformat":4,"cells":[]});
    let first = write_notebook(&dir, "../Practice", &data).unwrap();
    assert_eq!(std::path::Path::new(&first), dir.join("Practice.ipynb"));
    data["cells"] = serde_json::json!([{"cell_type":"code","source":"1"}]);
    let second = write_notebook(&dir, "../Practice", &data).unwrap();
    assert_ne!(first, second);
    let original: Value = serde_json::from_slice(&std::fs::read(&first).unwrap()).unwrap();
    assert_eq!(original["cells"], serde_json::json!([]));
    std::fs::remove_file(first).unwrap();
    std::fs::remove_file(second).unwrap();
    std::fs::remove_dir(dir).unwrap();
}

#[test]
fn certificates_are_only_saved_as_real_files() {
    use base64::{engine::general_purpose::STANDARD, Engine};
    let dir = std::env::temp_dir().join(format!("lemmahop-certificate-{}", std::process::id()));
    std::fs::create_dir(&dir).unwrap();
    let pdf = STANDARD.encode(b"%PDF-1.4\n");
    let path = write_certificate(&dir, "../../Certificate Bayes", "pdf", &pdf).unwrap();
    assert_eq!(
        std::path::Path::new(&path),
        dir.join("Certificate Bayes.pdf")
    );
    assert!(write_certificate(&dir, "a", "png", &pdf).is_err());
    assert!(write_certificate(&dir, "a", "sh", &pdf).is_err());
    std::fs::remove_file(path).unwrap();
    std::fs::remove_dir(dir).unwrap();
}
