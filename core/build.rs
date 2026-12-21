use std::{
    env,
    path::{Path, PathBuf},
    process::Command,
};

// Verify both the download and any cached or offline executable. Never run
// target code on the build host (including universal macOS builds).
fn matches_sha256(path: &Path, expected: &str) -> bool {
    if !path.is_file() {
        return false;
    }
    let output = Command::new("/usr/bin/shasum")
        .args(["-a", "256"])
        .arg(path)
        .output()
        .expect("Cannot run shasum");
    output.status.success()
        && String::from_utf8_lossy(&output.stdout)
            .split_whitespace()
            .next()
            == Some(expected)
}

fn mac_any() -> PathBuf {
    let (arch, archive_hash, binary_hash) =
        match env::var("CARGO_CFG_TARGET_ARCH").unwrap().as_str() {
            "aarch64" => (
                "arm64",
                "250d7c91cee8ff207184ef0b47ba6309a3b7d5118eb24c17a355c7de464855aa",
                "15cba7d2e86eb05675b70e81f08bfca5a218d229179eb59be78cf0ff7ac97d32",
            ),
            "x86_64" => (
                "x86_64",
                "38218755f2de525b68f2d8167a91f59217b1f396d5ebfcb48a8dab424b783d62",
                "f2aed813c013cfa6b911cff604c740e5fcd90e76ac8a89bcbb431f219fce3aa1",
            ),
            other => panic!("Unsupported macOS Any architecture: {other}"),
        };
    if let Some(bin) = env::var_os("LEMMAHOP_ANY_BIN") {
        let path = PathBuf::from(bin)
            .canonicalize()
            .expect("Cannot locate LEMMAHOP_ANY_BIN");
        assert!(matches_sha256(&path,binary_hash),"Expected the official Any v0.7.3 macOS {arch} executable. Unset LEMMAHOP_ANY_BIN to download it automatically.");
        return path;
    }
    let dir = PathBuf::from(env::var_os("OUT_DIR").unwrap());
    let bin = dir.join(format!("any-v0.7.3-darwin-{arch}"));
    if matches_sha256(&bin, binary_hash) {
        return bin;
    }
    let archive = dir.join(format!("any-{arch}.tar.gz"));
    let url = format!(
        "https://github.com/anyproto/any/releases/download/v0.7.3/any-v0.7.3-darwin-{arch}.tar.gz"
    );
    println!("cargo:warning=Fetching Any v0.7.3 for macOS {arch}");
    let status = Command::new("/usr/bin/curl")
        .args([
            "-q",
            "--fail",
            "--location",
            "--proto",
            "=https",
            "--retry",
            "2",
            "--max-time",
            "180",
            "--silent",
            "--show-error",
            "--output",
        ])
        .arg(&archive)
        .arg(url)
        .status()
        .expect("Cannot run curl");
    assert!(status.success(),"Could not download Any. Set LEMMAHOP_ANY_BIN to the official v0.7.3 macOS {arch} executable for offline builds.");
    assert!(
        matches_sha256(&archive, archive_hash),
        "Any archive checksum mismatch"
    );
    let output = Command::new("/usr/bin/tar")
        .arg("-xOzf")
        .arg(&archive)
        .arg("./any")
        .output()
        .expect("Cannot run tar");
    assert!(output.status.success(), "Could not extract Any");
    std::fs::write(&bin, output.stdout).expect("Cannot cache Any");
    assert!(
        matches_sha256(&bin, binary_hash),
        "Any executable checksum mismatch"
    );
    let _ = std::fs::remove_file(archive);
    bin
}

fn main() {
    println!("cargo:rerun-if-changed=build.rs");
    if env::var_os("CARGO_FEATURE_BUNDLED_ANY").is_none() {
        return;
    }
    println!("cargo:rerun-if-env-changed=LEMMAHOP_ANY_BIN");
    let path = if env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("macos") {
        mac_any()
    } else {
        local_any()
    };
    println!("cargo:rerun-if-changed={}", path.display());
    println!("cargo:rustc-env=LEMMAHOP_ANY_BIN={}", path.display());
}

fn local_any() -> PathBuf {
    println!("cargo:rerun-if-env-changed=PATH");
    let path = env::var_os("LEMMAHOP_ANY_BIN")
        .map(PathBuf::from)
        .or_else(|| {
            env::split_paths(&env::var_os("PATH")?)
                .map(|dir| dir.join("any"))
                .find(|file| file.is_file() && file.is_absolute())
        })
        .expect("Enter the Lemmahop Nix shell or set LEMMAHOP_ANY_BIN to Any v0.7.3");
    let path = path.canonicalize().expect("Cannot locate Any executable");
    let version = Command::new(&path)
        .arg("version")
        .output()
        .expect("Cannot run Any");
    assert!(
        version.status.success()
            && String::from_utf8_lossy(&version.stdout)
                .split_whitespace()
                .nth(1)
                == Some("v0.7.3"),
        "Expected Any v0.7.3. Re-enter the Lemmahop Nix shell."
    );
    path
}
