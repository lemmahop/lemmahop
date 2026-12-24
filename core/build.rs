use sha2::{Digest, Sha256};
use std::{
    env,
    path::{Path, PathBuf},
    process::Command,
};

// Verify both the download and any cached or offline executable. Never run
// target code on the build host (including universal macOS builds).
fn matches_sha256(path: &Path, expected: &str) -> bool {
    std::fs::read(path).is_ok_and(|file| format!("{:x}", Sha256::digest(file)) == expected)
}

// Only the programs that come with the system, whatever is first on PATH.
fn tool(name: &str) -> Command {
    Command::new(if cfg!(windows) {
        PathBuf::from(env::var_os("SystemRoot").expect("Missing SystemRoot"))
            .join("System32")
            .join(format!("{name}.exe"))
    } else {
        Path::new("/usr/bin").join(name)
    })
}

// The official server for macOS and Windows. The checksums are those of the release.
fn official_any(os: &str) -> PathBuf {
    let arch = env::var("CARGO_CFG_TARGET_ARCH").unwrap();
    let (name, file, archive_hash, binary_hash) = match (os, arch.as_str()) {
        ("macos", "aarch64") => (
            "darwin-arm64",
            "any",
            "250d7c91cee8ff207184ef0b47ba6309a3b7d5118eb24c17a355c7de464855aa",
            "15cba7d2e86eb05675b70e81f08bfca5a218d229179eb59be78cf0ff7ac97d32",
        ),
        ("macos", "x86_64") => (
            "darwin-x86_64",
            "any",
            "38218755f2de525b68f2d8167a91f59217b1f396d5ebfcb48a8dab424b783d62",
            "f2aed813c013cfa6b911cff604c740e5fcd90e76ac8a89bcbb431f219fce3aa1",
        ),
        ("windows", "x86_64") => (
            "windows-x86_64",
            "any.exe",
            "08968032e2e7cbdc98196e5cb47aa200ac2d9384b171a1ea0013bfc4d37c66bc",
            "0912f13a86e9e81c3cfec1a0ba9179c6a5e7afc422f31708e7a30bc0e9c1e86d",
        ),
        _ => panic!("Any has no server for {os} on {arch}"),
    };
    if let Some(bin) = env::var_os("LEMMAHOP_ANY_BIN") {
        let path = PathBuf::from(bin);
        assert!(
            matches_sha256(&path, binary_hash),
            "Expected the official Any v0.7.3 executable for {name}. Unset LEMMAHOP_ANY_BIN to download it automatically."
        );
        return path;
    }
    let dir = PathBuf::from(env::var_os("OUT_DIR").unwrap());
    let bin = dir.join(format!("any-v0.7.3-{name}"));
    if matches_sha256(&bin, binary_hash) {
        return bin;
    }
    let archive = dir.join(format!("any-{name}.tar.gz"));
    let url = format!(
        "https://github.com/anyproto/any/releases/download/v0.7.3/any-v0.7.3-{name}.tar.gz"
    );
    println!("cargo:warning=Fetching Any v0.7.3 for {name}");
    let status = tool("curl")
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
    assert!(
        status.success(),
        "Could not download Any. Set LEMMAHOP_ANY_BIN to the official v0.7.3 executable for {name} for offline builds."
    );
    assert!(
        matches_sha256(&archive, archive_hash),
        "Any archive checksum mismatch"
    );
    let output = tool("tar")
        .arg("-xOzf")
        .arg(&archive)
        .arg(format!("./{file}"))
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
    let os = env::var("CARGO_CFG_TARGET_OS").unwrap();
    let path = match os.as_str() {
        "linux" => local_any(),
        os => official_any(os),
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
