// Fixed destination. Neither credentials nor GitHub CLI arguments come from the webview.
use serde_json::{json, Value};
use std::io::Write;
use std::process::{Command, Stdio};

const REPO: &str = "repos/lukas-mertens/lemmahop";
const BRANCH: &str = "feedback-images";

fn github(method: &str, path: &str, data: Value) -> Result<Value, String> {
    let mut command = Command::new("gh");
    command.args([
        "api",
        "--hostname",
        "github.com",
        "--method",
        method,
        &format!("{REPO}/{path}"),
    ]);
    if !data.is_null() {
        command.args(["--input", "-"]);
    }
    let mut child = command
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|_| "Install GitHub CLI and run gh auth login.")?;
    if !data.is_null() {
        child
            .stdin
            .take()
            .unwrap()
            .write_all(data.to_string().as_bytes())
            .map_err(|_| "GitHub CLI input failed")?;
    }
    let output = child.wait_with_output().map_err(|_| "GitHub CLI failed")?;
    let result: Value = serde_json::from_slice(&output.stdout).unwrap_or_default();
    if !output.status.success() {
        return Err(result["message"]
            .as_str()
            .unwrap_or("Check gh auth status and repository permissions.")
            .to_owned());
    }
    Ok(result)
}

pub fn submit(title: String, body: String, image: String) -> Result<u64, String> {
    report(&title, &body, &image, github)
}

fn report(
    title: &str,
    body: &str,
    image: &str,
    api: impl Fn(&str, &str, Value) -> Result<Value, String>,
) -> Result<u64, String> {
    if title.trim().is_empty()
        || title.len() > 512
        || body.len() > 25000
        || !image.starts_with("iVBORw0KGgo")
        || image.len() > 8_000_000
    {
        return Err("Check title and screenshot size (6 MB maximum).".into());
    }
    let reference = format!("git/ref/heads/{BRANCH}");
    // Two devices may create the branch concurrently.
    if api("GET", &reference, Value::Null).is_err() {
        let main = api("GET", "git/ref/heads/main", Value::Null)?;
        let sha = main["object"]["sha"]
            .as_str()
            .ok_or("Missing main branch")?;
        if let Err(e) = api(
            "POST",
            "git/refs",
            json!({"ref":format!("refs/heads/{BRANCH}"),"sha":sha}),
        ) {
            api("GET", &reference, Value::Null).map_err(|_| e)?;
        }
    }
    let ts = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_err(|_| "Check device clock")?
        .as_nanos();
    let path = format!("feedback/{ts}.png");
    api(
        "PUT",
        &format!("contents/{path}"),
        json!({"branch":BRANCH,"message":"Attach Lemmahop feedback screenshot","content":image}),
    )?;
    let url = format!("https://github.com/lukas-mertens/lemmahop/blob/{BRANCH}/{path}?raw=true");
    let result=api("POST","issues",json!({"title":title.trim(),"body":format!("{body}\n\n![Annotated Lemmahop screenshot]({url})")}))
 .map_err(|e|format!("Screenshot saved at {url}. Check GitHub before retrying. {e}"))?;
    result["number"]
        .as_u64()
        .ok_or_else(|| "Check GitHub for the submitted issue.".into())
}

#[test]
fn report_creates_branch_then_attaches_image() {
    use std::cell::RefCell;
    let calls = RefCell::new(Vec::new());
    let result = report("Test", "Steps", "iVBORw0KGgo=", |method, path, data| {
        calls.borrow_mut().push(method.to_owned());
        match path {
            "git/ref/heads/feedback-images" => Err("Not Found".into()),
            "git/ref/heads/main" => Ok(json!({"object":{"sha":"abc"}})),
            "git/refs" => {
                assert_eq!(data["sha"], "abc");
                Ok(json!({}))
            }
            "issues" => {
                assert!(data["body"]
                    .as_str()
                    .unwrap()
                    .contains("/blob/feedback-images/feedback/"));
                Ok(json!({"number":42}))
            }
            _ => {
                assert_eq!(data["branch"], BRANCH);
                Ok(json!({}))
            }
        }
    })
    .unwrap();
    assert_eq!(result, 42);
    assert_eq!(*calls.borrow(), ["GET", "GET", "POST", "PUT", "POST"]);
}
