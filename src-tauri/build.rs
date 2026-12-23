fn main() {
    for file in [
        "board.js",
        "code.js",
        "examples/sample",
        "licenses",
        "notices.cjs",
        "core/ANY-LICENSE",
        "package.json",
        "pnpm-lock.yaml",
        "pnpm-workspace.yaml",
    ] {
        println!("cargo:rerun-if-changed=../{file}");
    }
    if !std::path::Path::new("../node_modules/.bin/esbuild").exists() {
        panic!("Run pnpm install --frozen-lockfile from the Lemmahop checkout first");
    }
    // On Windows pnpm is a script, which only a shell can start.
    let mut pnpm = if cfg!(windows) {
        let mut shell = std::process::Command::new("cmd");
        shell.args(["/C", "pnpm"]);
        shell
    } else {
        std::process::Command::new("pnpm")
    };
    assert!(pnpm
        .args(["run", "build:ui"])
        .current_dir("..")
        .status()
        .expect("Install Node.js and pnpm")
        .success());
    tauri_build::build()
}
