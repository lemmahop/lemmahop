// Until December 2026 the app was called dev.lemmahop.lab. The system names the
// folder with the courses after that, so it has to move before a window opens it.
use std::path::{Path, PathBuf};

const OLD: &str = "dev.lemmahop.lab";
const NEW: &str = "com.devsaur.lemmahop";

fn places() -> Vec<PathBuf> {
    [
        dirs::data_local_dir(),
        // macOS keeps what a page saves apart from the other data.
        #[cfg(target_os = "macos")]
        dirs::home_dir().map(|home| home.join("Library/WebKit")),
    ]
    .into_iter()
    .flatten()
    .collect()
}
// The old folder stays where it is when there is a new one already.
fn take(place: &Path) -> std::io::Result<()> {
    let (old, new) = (place.join(OLD), place.join(NEW));
    if old.is_dir() && !new.exists() {
        std::fs::rename(old, new)?;
    }
    Ok(())
}
// Starting without the courses would look as if they were lost.
pub fn data() {
    for place in places() {
        if let Err(e) = take(&place) {
            panic!(
                "Close every open Lemmahop and start it again. {} could not be renamed to {NEW}: {e}",
                place.join(OLD).display()
            );
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_name_is_the_one_of_the_app() {
        let conf: serde_json::Value =
            serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        assert_eq!(conf["identifier"], NEW);
    }
    #[test]
    fn courses_move_once_and_never_over_newer_ones() {
        let place = std::env::temp_dir().join(format!("lemmahop-moved-{}", std::process::id()));
        let file = |name: &str| place.join(name).join("courses");
        std::fs::create_dir_all(place.join(OLD)).unwrap();
        std::fs::write(file(OLD), "first").unwrap();
        take(&place).unwrap();
        assert!(!place.join(OLD).exists());
        assert_eq!(std::fs::read_to_string(file(NEW)).unwrap(), "first");
        std::fs::create_dir_all(place.join(OLD)).unwrap();
        std::fs::write(file(OLD), "second").unwrap();
        take(&place).unwrap();
        assert_eq!(std::fs::read_to_string(file(NEW)).unwrap(), "first");
        assert_eq!(std::fs::read_to_string(file(OLD)).unwrap(), "second");
        std::fs::remove_dir_all(&place).unwrap();
        take(&place).unwrap();
    }
}
