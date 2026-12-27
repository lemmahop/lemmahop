// Accessed only from Tauri blocking workers. Never return credentials to the webview,
// except the words of a new account until they are stored elsewhere (identity.rs).
use zeroize::Zeroizing;
pub type Secret = Zeroizing<String>;
#[cfg(target_os = "macos")]
pub const UNAVAILABLE: &str =
    "Unlock your login keychain and allow Lemmahop to access its saved sign-in. Then try again.";
#[cfg(target_os = "ios")]
pub const UNAVAILABLE: &str =
    "Unlock this device and try again. Lemmahop keeps your sign-in in its keychain.";
#[cfg(not(target_vendor = "apple"))]
pub const UNAVAILABLE: &str = "Unlock your system keyring and try again. On Linux, enable a Secret Service provider such as GNOME Keyring or KWallet.";
#[cfg(any(target_os = "linux", target_vendor = "apple", windows))]
mod backend {
    use super::*;
    const SERVICE: &str = "com.devsaur.lemmahop";
    // The name until December 2026. What is still there moves when it is read.
    const BEFORE: &str = "dev.lemmahop.lab";
    fn entry(service: &str, name: &str) -> Result<keyring::Entry, String> {
        keyring::Entry::new(service, name).map_err(|_| UNAVAILABLE.into())
    }
    fn look(service: &str, name: &str) -> Result<Option<Secret>, String> {
        match entry(service, name)?.get_password() {
            Ok(s) => Ok(Some(Secret::new(s))),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(_) => Err(UNAVAILABLE.into()),
        }
    }
    fn remove(service: &str, name: &str) -> Result<(), String> {
        match entry(service, name)?.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(_) => Err(UNAVAILABLE.into()),
        }
    }
    pub fn read(name: &str) -> Result<Option<Secret>, String> {
        if let Some(found) = look(SERVICE, name)? {
            return Ok(Some(found));
        }
        let old = look(BEFORE, name)?;
        if let Some(value) = &old {
            save(name, value)?;
        }
        Ok(old)
    }
    pub fn save(name: &str, value: &str) -> Result<(), String> {
        entry(SERVICE, name)?
            .set_password(value)
            .map_err(|_| UNAVAILABLE)?;
        if look(SERVICE, name)?.as_deref().map(String::as_str) != Some(value) {
            return Err("Could not verify the saved keyring entry.".into());
        }
        // Only now is the old one no longer needed. The new one counts either way.
        let _ = remove(BEFORE, name);
        Ok(())
    }
    pub fn forget(name: &str) -> Result<(), String> {
        remove(SERVICE, name)?;
        remove(BEFORE, name)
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

#[cfg(all(test, target_os = "linux"))]
mod tests {
    use super::*;
    const OLD: &str = "dev.lemmahop.lab";

    fn old(name: &str) -> keyring::Entry {
        keyring::Entry::new(OLD, name).unwrap()
    }
    // Needs an unlocked keyring, best an empty one in a session of its own.
    #[test]
    #[ignore]
    fn a_sign_in_from_before_moves_when_it_is_read() {
        let name = format!("moving-{}", std::process::id());
        assert!(read(&name).unwrap().is_none());
        old(&name).set_password("from before").unwrap();
        assert_eq!(read(&name).unwrap().unwrap().as_str(), "from before");
        assert!(old(&name).get_password().is_err());
        assert_eq!(read(&name).unwrap().unwrap().as_str(), "from before");
        // The newer one counts, and signing out leaves neither of them.
        old(&name).set_password("stale").unwrap();
        assert_eq!(read(&name).unwrap().unwrap().as_str(), "from before");
        forget(&name).unwrap();
        assert!(read(&name).unwrap().is_none());
    }
}
