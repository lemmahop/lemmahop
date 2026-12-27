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

fn download(url: &str, file: &Path) {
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
            "600",
            "--silent",
            "--show-error",
            "--output",
        ])
        .arg(file)
        .arg(url)
        .status()
        .expect("Cannot run curl");
    assert!(
        status.success(),
        "Could not download Any. For offline builds set LEMMAHOP_ANY_BIN to the official v0.8.0 executable, or for iOS LEMMAHOP_ANY_XCFRAMEWORK to the unpacked any.xcframework."
    );
}

// iOS starts no programs. The same release has a library for it, which Cargo puts into the app.
fn ios_any() {
    let simulator = env::var("CARGO_CFG_TARGET_ABI").is_ok_and(|abi| abi == "sim");
    assert_eq!(
        env::var("CARGO_CFG_TARGET_ARCH").unwrap(),
        "aarch64",
        "Any has a library only for ARM"
    );
    let (name, hash) = if simulator {
        (
            "ios-arm64-simulator",
            "eeb96a17953f5ca71955a841c133cec98edb1eb7a2a67fbd9a291c0246663e9c",
        )
    } else {
        (
            "ios-arm64",
            "f57bf99505f7f06c6596232e3b5284e199095ce93116d5153f186daebb408ef0",
        )
    };
    println!("cargo:rerun-if-env-changed=LEMMAHOP_ANY_XCFRAMEWORK");
    let dir = PathBuf::from(env::var_os("OUT_DIR").unwrap());
    let lib = dir.join("libanylib.a");
    if let Some(framework) = env::var_os("LEMMAHOP_ANY_XCFRAMEWORK") {
        let path = PathBuf::from(framework).join(name).join("anylib.a");
        std::fs::copy(&path, &lib).expect("Cannot read LEMMAHOP_ANY_XCFRAMEWORK");
    } else if !matches_sha256(&lib, hash) {
        let archive = dir.join("any.xcframework.zip");
        download(
            "https://github.com/anyproto/any/releases/download/v0.8.0/any.xcframework.zip",
            &archive,
        );
        assert!(
            matches_sha256(
                &archive,
                "b7d70af3dc3ede1f1d147b1b8c33875e4a16c5ea646cd66f1bf3dcebb8f79da5"
            ),
            "Any archive checksum mismatch"
        );
        let output = tool("unzip")
            .arg("-p")
            .arg(&archive)
            .arg(format!("any.xcframework/{name}/anylib.a"))
            .output()
            .expect("Cannot run unzip");
        assert!(output.status.success(), "Could not extract Any");
        std::fs::write(&lib, output.stdout).expect("Cannot cache Any");
        let _ = std::fs::remove_file(archive);
    }
    assert!(
        matches_sha256(&lib, hash),
        "Expected the library of Any v0.8.0 for {name}"
    );
    println!("cargo:rustc-link-search=native={}", dir.display());
    println!("cargo:rustc-link-lib=static=anylib");
    for framework in ["CoreFoundation", "Security"] {
        println!("cargo:rustc-link-lib=framework={framework}");
    }
}

// The official server for macOS and Windows. The checksums are those of the release.
fn official_any(os: &str) -> PathBuf {
    let arch = env::var("CARGO_CFG_TARGET_ARCH").unwrap();
    let (name, file, archive_hash, binary_hash) = match (os, arch.as_str()) {
        ("macos", "aarch64") => (
            "darwin-arm64",
            "any",
            "44d6b9c82e720c2cf114743ad6260880f380e9be1cf28273d4ef0c5a8b669023",
            "d7c722dfca0ad03484103ab0ca58932f51d281915a6ac8660c0e3eb2cdf66c69",
        ),
        ("macos", "x86_64") => (
            "darwin-x86_64",
            "any",
            "c14dcab7280edbf1bce04a6201a5b39eeb177c94b057636a4767a5fe5ff0c85b",
            "01740c4ba6b702465a7d0a8c4348d9fcd49951a5fcb6a87ff63187021ff1b126",
        ),
        ("windows", "x86_64") => (
            "windows-x86_64",
            "any.exe",
            "62bd1b6925d0fe596c5eac8d0a223b7eb0679524ebdb114621f680e6eb128e7b",
            "279f36448d174cbe6231e01d69706607354dfa03e02a82d0441bea351b2deaa6",
        ),
        _ => panic!("Any has no server for {os} on {arch}"),
    };
    if let Some(bin) = env::var_os("LEMMAHOP_ANY_BIN") {
        let path = PathBuf::from(bin);
        assert!(
            matches_sha256(&path, binary_hash),
            "Expected the official Any v0.8.0 executable for {name}. Unset LEMMAHOP_ANY_BIN to download it automatically."
        );
        return path;
    }
    let dir = PathBuf::from(env::var_os("OUT_DIR").unwrap());
    let bin = dir.join(format!("any-v0.8.0-{name}"));
    if matches_sha256(&bin, binary_hash) {
        return bin;
    }
    let archive = dir.join(format!("any-{name}.tar.gz"));
    let url = format!(
        "https://github.com/anyproto/any/releases/download/v0.8.0/any-v0.8.0-{name}.tar.gz"
    );
    println!("cargo:warning=Fetching Any v0.8.0 for {name}");
    download(&url, &archive);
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
    if os == "ios" {
        return ios_any();
    }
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
        .expect("Enter the Lemmahop Nix shell or set LEMMAHOP_ANY_BIN to Any v0.8.0");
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
                == Some("v0.8.0"),
        "Expected Any v0.8.0. Re-enter the Lemmahop Nix shell."
    );
    path
}
