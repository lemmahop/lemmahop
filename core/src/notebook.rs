use serde_json::Value;

pub fn write_notebook(dir: &std::path::Path, name: &str, data: &Value) -> Result<String, String> {
    use std::io::Write;
    let bytes = serde_json::to_vec_pretty(data).map_err(|e| e.to_string())?;
    if bytes.len() > 10_000_000 || data["nbformat"] != 4 || !data["cells"].is_array() {
        return Err("Invalid notebook or export too large".into());
    }
    let stem: String = name
        .chars()
        .filter(|c| c.is_alphanumeric() || matches!(c, ' ' | '-' | '_'))
        .take(50)
        .collect();
    let stem = if stem.trim().is_empty() {
        "Practice"
    } else {
        stem.trim()
    };
    for n in 0..100 {
        let suffix = if n == 0 {
            String::new()
        } else {
            format!(" ({n})")
        };
        let path = dir.join(format!("{stem}{suffix}.ipynb"));
        match std::fs::File::create_new(&path) {
            Ok(mut file) => {
                file.write_all(&bytes).map_err(|e| e.to_string())?;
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
