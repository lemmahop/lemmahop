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
        "Could not download Any. For offline builds set LEMMAHOP_ANY_BIN to the official v0.9.0 executable, or for iOS LEMMAHOP_ANY_XCFRAMEWORK to the unpacked any.xcframework."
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
            "5b36c7a7cdfe921dd08433bf2dc91a222e45c3026e80e4485307df3312e9f1c3",
        )
    } else {
        (
            "ios-arm64",
            "5a67fe633b67c12c604c61d5949406973faa7531334fcb88770477617b829fe5",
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
            "https://github.com/anyproto/any/releases/download/v0.9.0/any.xcframework.zip",
            &archive,
        );
        assert!(
            matches_sha256(
                &archive,
                "a0f5332b6d62f3e2e294be9aa9817fc049af647f9ac8de14ef07feccf29c1651"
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
        "Expected the library of Any v0.9.0 for {name}"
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
            "cb8f8d9c3b3f52cfcefec83c02f34f194abda358ebaaaf5a1c0da264047689c0",
            "3729fa870500d19fd3ef0eeb5a4a3621f0df0f9e7e2db99189098d475f766285",
        ),
        ("macos", "x86_64") => (
            "darwin-x86_64",
            "any",
            "e1dd9335ad1766b3f41efedb46748bf3ef5594f9ae1543faa769ec946b20ab96",
            "d484cdf5fb6fdcfe1fe68dc961ff917c584ec1c8d1b47509c96d377e342ad5f7",
        ),
        ("windows", "x86_64") => (
            "windows-x86_64",
            "any.exe",
            "c82c4c93abf7cd095317930bf72af3177cedbe8dc07bd5caabfd5f908e76095f",
            "96c5f254121238bc32ce3d7e3e61a8b0fa1ac02738152b6aeb8e5a374bbb189f",
        ),
        _ => panic!("Any has no server for {os} on {arch}"),
    };
    if let Some(bin) = env::var_os("LEMMAHOP_ANY_BIN") {
        let path = PathBuf::from(bin);
        assert!(
            matches_sha256(&path, binary_hash),
            "Expected the official Any v0.9.0 executable for {name}. Unset LEMMAHOP_ANY_BIN to download it automatically."
        );
        return path;
    }
    let dir = PathBuf::from(env::var_os("OUT_DIR").unwrap());
    let bin = dir.join(format!("any-v0.9.0-{name}"));
    if matches_sha256(&bin, binary_hash) {
        return bin;
    }
    let archive = dir.join(format!("any-{name}.tar.gz"));
    let url = format!(
        "https://github.com/anyproto/any/releases/download/v0.9.0/any-v0.9.0-{name}.tar.gz"
    );
    println!("cargo:warning=Fetching Any v0.9.0 for {name}");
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
        .expect("Enter the Lemmahop Nix shell or set LEMMAHOP_ANY_BIN to Any v0.9.0");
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
                == Some("v0.9.0"),
        "Expected Any v0.9.0. Re-enter the Lemmahop Nix shell."
    );
    path
}
