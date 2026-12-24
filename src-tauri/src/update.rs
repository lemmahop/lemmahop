// New versions from GitHub. Only installers built there know where to look and which
// key signs an update, see docs/releases.md. A copy built from source has neither.
use serde_json::{json, Value};
use std::sync::Mutex;
use tauri::{ipc::Channel, utils::platform::bundle_type, Manager};
use tauri_plugin_updater::{Error, Update, UpdaterExt};

#[derive(Default)]
struct Found(Mutex<Option<Update>>);

pub fn add<R: tauri::Runtime>(app: tauri::Builder<R>) -> tauri::Builder<R> {
    app.plugin(tauri_plugin_updater::Builder::new().build())
        .manage(Found::default())
}

// Such as https://github.com/someone/lemmahop/releases
fn source() -> Option<&'static str> {
    option_env!("LEMMAHOP_RELEASES").filter(|url| !url.is_empty())
}

// Preview builds have a version like 0.2.1-preview.312. Its part after the hyphen is
// what makes it older than the release 0.2.1 and newer than 0.2.0.
fn manifest(source: &str, channel: &str) -> String {
    match channel {
        "preview" => format!("{source}/download/preview/latest.json"),
        _ => format!("{source}/latest/download/latest.json"),
    }
}

fn updates(app: &tauri::AppHandle) -> bool {
    let key = &app.config().plugins.0["updater"]["pubkey"];
    let installed = match bundle_type() {
        // An unpacked one would write the update over the wrong file.
        // Tauri knows this field only on Linux.
        #[cfg(target_os = "linux")]
        Some(tauri::utils::config::BundleType::AppImage) => app.env().appimage.is_some(),
        other => other.is_some(),
    };
    source().is_some() && installed && key.as_str().is_some_and(|k| !k.is_empty())
}

#[tauri::command]
pub fn app_version(app: tauri::AppHandle) -> Value {
    let version = &app.package_info().version;
    json!({
        "version": version.to_string(),
        "channel": if version.pre.is_empty() { "stable" } else { "preview" },
        "build": option_env!("LEMMAHOP_BUILD").and_then(|n| n.parse::<u32>().ok()),
        "updates": updates(&app),
        "releases": source(),
    })
}

fn explain(error: Error) -> String {
    match error {
        Error::ReleaseNotFound => "No version has been published here yet.",
        Error::TargetNotFound(_) | Error::TargetsNotFound(_) => {
            "The new version is not ready for this computer yet."
        }
        Error::Minisign(_)
        | Error::MissingSignedVersion
        | Error::SignedVersionMismatch { .. }
        | Error::Base64(_)
        | Error::SignatureUtf8(_) => {
            "The download is not signed by Lemmahop, so it was not installed."
        }
        Error::Reqwest(_) | Error::Network(_) => {
            "GitHub could not be reached. Check your connection."
        }
        Error::AuthenticationFailed | Error::PackageInstallFailed => {
            "The update needs your password to be installed."
        }
        other => return other.to_string(),
    }
    .into()
}

#[tauri::command]
pub async fn update_check(app: tauri::AppHandle, channel: String) -> Result<Value, String> {
    if !updates(&app) {
        return Err("This copy of Lemmahop does not update itself.".into());
    }
    let url = manifest(source().unwrap_or_default(), &channel);
    let stop = app.clone();
    let found = async {
        app.updater_builder()
            .endpoints(vec![url.parse()?])?
            .timeout(std::time::Duration::from_secs(20))
            // Windows ends the app itself to run the installer.
            .on_before_exit(move || {
                crate::stop_all();
                stop.cleanup_before_exit();
            })
            .build()?
            .check()
            .await
    }
    .await
    .map_err(explain)?;
    let reply = found.as_ref().map(|update| {
        json!({
            "version": update.version,
            "build": update.raw_json["build"],
            "changes": update.raw_json["changes"],
        })
    });
    *app.state::<Found>().0.lock().unwrap() = found;
    Ok(reply.into())
}

// Downloads, checks the signature, replaces the app and starts it again.
#[tauri::command]
pub async fn update_install(app: tauri::AppHandle, on_event: Channel<Value>) -> Result<(), String> {
    let update = app.state::<Found>().0.lock().unwrap().clone();
    let update = update.ok_or("Look for updates first.")?;
    let mut loaded = 0;
    let file = update
        .download(
            |chunk, total| {
                loaded += chunk;
                let _ = on_event.send(json!({"loaded": loaded, "total": total}));
            },
            || {},
        )
        .await
        .map_err(explain)?;
    // A package asks for the password, which may take a while.
    tauri::async_runtime::spawn_blocking(move || update.install(file))
        .await
        .map_err(|e| e.to_string())?
        .map_err(explain)?;
    app.request_restart();
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use tauri_plugin_updater::Error;

    #[test]
    fn each_channel_has_its_own_place() {
        let base = "https://github.com/a/b/releases";
        assert_eq!(
            manifest(base, "stable"),
            "https://github.com/a/b/releases/latest/download/latest.json"
        );
        assert_eq!(
            manifest(base, "preview"),
            "https://github.com/a/b/releases/download/preview/latest.json"
        );
        // Anything unknown is the careful choice.
        assert_eq!(manifest(base, "?"), manifest(base, "stable"));
    }
    #[test]
    fn a_stranger_cannot_sign() {
        assert!(explain(Error::MissingSignedVersion).contains("not signed"));
    }
}
