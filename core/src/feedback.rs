// Fixed destination. Neither credentials nor GitHub CLI arguments come from the webview.
use std::io::Write;
use std::process::{Command, Stdio};

const PLACE: &str = "lukas-mertens/lemmahop";

// GitHub lets only those who may write to the repository attach a picture from a program.
// They send a report from the app. Everybody else gets a draft in the browser.
pub fn direct() -> bool {
    let mut command = crate::command("gh");
    command
        .args([
            "api",
            "--hostname",
            "github.com",
            "--jq",
            ".permissions.push",
        ])
        .arg(format!("repos/{PLACE}"));
    run(command, "").is_ok_and(|answer| answer.trim() == "true")
}

// Nothing leaves the computer here. GitHub opens with the text filled in, and a picture
// goes to the downloads, whose path comes back.
pub fn draft(
    dir: &std::path::Path,
    title: &str,
    body: &str,
    image: Option<&str>,
) -> Result<Option<String>, String> {
    let url = draft_url(title, body, if cfg!(windows) { 2000 } else { 7000 });
    let path = image
        .map(|image| crate::notebook::write_picture(dir, "Lemmahop report", image))
        .transpose()?;
    crate::connect::open_page(&url);
    Ok(path)
}

fn draft_url(title: &str, body: &str, longest: usize) -> String {
    let mut text: Vec<char> = body.chars().collect();
    loop {
        let shown: String = text.iter().collect();
        let mut url = url::Url::parse(&format!("https://github.com/{PLACE}/issues/new")).unwrap();
        url.query_pairs_mut()
            .append_pair("title", title.trim())
            .append_pair("body", &shown);
        // Browsers and GitHub refuse very long addresses.
        if url.as_str().len() <= longest || text.is_empty() {
            return url.into();
        }
        text.truncate(text.len() * 4 / 5);
    }
}

// Runs GitHub CLI with this text as its input and returns what it prints.
fn run(mut command: Command, input: &str) -> Result<String, String> {
    let mut child = command
        .env("GH_PROMPT_DISABLED", "1")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|_| "Install GitHub CLI and run gh auth login.")?;
    // It may stop before it has read everything. Then its own message says why.
    let _ = child.stdin.take().unwrap().write_all(input.as_bytes());
    let output = child.wait_with_output().map_err(|_| "GitHub CLI failed")?;
    if output.status.success() {
        return Ok(String::from_utf8_lossy(&output.stdout).into_owned());
    }
    Err(String::from_utf8_lossy(&output.stderr)
        .lines()
        .find(|line| !line.trim().is_empty())
        .unwrap_or("Check gh auth status and repository permissions.")
        .to_owned())
}

pub fn submit(title: &str, body: &str, image: Option<&str>) -> Result<u64, String> {
    report(title, body, image, run)
}

// The picture is uploaded into the issue itself, never into the repository.
fn report(
    title: &str,
    body: &str,
    image: Option<&str>,
    run: impl FnOnce(Command, &str) -> Result<String, String>,
) -> Result<u64, String> {
    if title.trim().is_empty() || title.len() > 512 || body.len() > 25000 {
        return Err("Check the title and the length of the text.".into());
    }
    let folder = tempfile::tempdir().map_err(|e| e.to_string())?;
    let mut command = crate::command("gh");
    command
        .current_dir(folder.path())
        .args(["issue", "create", "--body-file", "-", "--repo"])
        .arg(format!("github.com/{PLACE}"))
        .arg(format!("--title={}", title.trim()));
    if let Some(image) = image {
        crate::notebook::write_picture(folder.path(), "lemmahop", image)?;
        command.args(["--attach", "./lemmahop.png#Picture of the app"]);
    }
    let page = run(command, body).map_err(|e| {
        if e.contains("unknown flag: --attach") {
            "Pictures need GitHub CLI 2.99 or newer. Update it, or send the report without the picture.".into()
        } else {
            e
        }
    })?;
    page.trim()
        .rsplit('/')
        .next()
        .and_then(|number| number.parse().ok())
        .ok_or_else(|| "Check GitHub for the submitted issue.".into())
}

#[test]
fn a_draft_fits_into_an_address() {
    let short = draft_url(" It & that? ", "One\ntwo #3", 2000);
    assert_eq!(
        short,
        format!("https://github.com/{PLACE}/issues/new?title=It+%26+that%3F&body=One%0Atwo+%233")
    );
    let long = draft_url("Title", &"ü".repeat(5000), 2000);
    assert!(long.len() <= 2000 && long.len() > 1000 && long.contains("%C3%BC"));
}

#[test]
fn a_report_has_a_picture_only_if_somebody_added_one() {
    let sent = |image, answer: Result<&str, &str>| {
        let mut seen = (Vec::new(), String::new(), false);
        let number = report(" --Test ", "Steps", image, |command, body| {
            let words = command.get_args().map(|a| a.to_string_lossy().into_owned());
            let folder = command.get_current_dir().unwrap();
            seen = (
                words.collect(),
                body.into(),
                folder.join("lemmahop.png").exists(),
            );
            answer.map(Into::into).map_err(Into::into)
        });
        (seen, number)
    };
    let page = Ok("https://github.com/lukas-mertens/lemmahop/issues/42\n");
    let ((words, body, file), number) = sent(None, page);
    assert_eq!((body.as_str(), file, number), ("Steps", false, Ok(42)));
    assert!(words.contains(&"--title=--Test".into()) && !words.contains(&"--attach".into()));

    let ((words, _, file), number) = sent(Some("iVBORw0KGgo="), page);
    assert_eq!((file, number), (true, Ok(42)));
    assert!(
        words[words.len() - 2] == "--attach" && words.last().unwrap().starts_with("./lemmahop.png")
    );

    let (_, old) = sent(Some("iVBORw0KGgo="), Err("unknown flag: --attach"));
    assert!(old.unwrap_err().contains("without the picture"));
    let ((words, ..), broken) = sent(Some("no picture"), page);
    assert!(words.is_empty() && broken.is_err());
}
