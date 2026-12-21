// Accessed only from Tauri blocking workers. Never return credentials to the webview.
use zeroize::Zeroizing;
pub type Secret = Zeroizing<String>;
#[cfg(target_os = "macos")]
pub const UNAVAILABLE: &str =
    "Unlock your login keychain and allow Lemmahop to access its saved sign-in. Then try again.";
#[cfg(not(target_os = "macos"))]
pub const UNAVAILABLE: &str = "Unlock your system keyring and try again. On Linux, enable a Secret Service provider such as GNOME Keyring or KWallet.";
#[cfg(any(target_os = "linux", target_vendor = "apple", windows))]
mod backend {
    use super::*;
    fn entry(name: &str) -> Result<keyring::Entry, String> {
        keyring::Entry::new("dev.lemmahop.lab", name).map_err(|_| UNAVAILABLE.into())
    }
    pub fn read(name: &str) -> Result<Option<Secret>, String> {
        match entry(name)?.get_password() {
            Ok(s) => Ok(Some(Secret::new(s))),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(_) => Err(UNAVAILABLE.into()),
        }
    }
    pub fn save(name: &str, value: &str) -> Result<(), String> {
        entry(name)?.set_password(value).map_err(|_| UNAVAILABLE)?;
        if read(name)?.as_deref().map(String::as_str) != Some(value) {
            return Err("Could not verify the saved keyring entry.".into());
        }
        Ok(())
    }
    pub fn forget(name: &str) -> Result<(), String> {
        match entry(name)?.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(_) => Err(UNAVAILABLE.into()),
        }
    }
}
#[cfg(not(any(target_os = "linux", target_vendor = "apple", windows)))]
mod backend {
    use super::*;
    pub fn read(_: &str) -> Result<Option<Secret>, String> {
        Err(UNAVAILABLE.into())
    }
    pub fn save(_: &str, _: &str) -> Result<(), String> {
        Err(UNAVAILABLE.into())
    }
    pub fn forget(_: &str) -> Result<(), String> {
        Err(UNAVAILABLE.into())
    }
}
pub use backend::*;
