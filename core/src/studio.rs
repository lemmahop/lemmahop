// Audio never enters the Any API. Cloud requests are explicit and never redirected.
use crate::whisper;
use base64::{engine::general_purpose::STANDARD, Engine};
use serde_json::{json, Value};
use sha2::Digest;
use std::{
    io::{Read, Write},
    path::Path,
    process::{Command, Stdio},
    time::Duration,
};

pub(crate) fn field<'a>(v: &'a Value, k: &str) -> &'a str {
    v[k].as_str().unwrap_or("").trim()
}
fn endpoint(s: &str) -> Result<String, String> {
    let u = url::Url::parse(s).map_err(|_| "Enter the full transcription URL")?;
    if !u.username().is_empty()
        || u.password().is_some()
        || u.query().is_some()
        || u.fragment().is_some()
        || !(u.scheme() == "https"
            || u.scheme() == "http"
                && matches!(u.host_str(), Some("localhost" | "127.0.0.1" | "[::1]")))
    {
        return Err("Use HTTPS (including Tailscale Serve), or HTTP on localhost".into());
    }
    Ok(u.to_string())
}
fn http(e: ureq::Error) -> String {
    match e {
        ureq::Error::Status(n, response) => {
            let mut body = Vec::new();
            let _ = response.into_reader().take(64_000).read_to_end(&mut body);
            let said = crate::tutor::said(n, &String::from_utf8_lossy(&body));
            let mut text = format!("Service returned HTTP {n}. Check URL, credentials and model.");
            let words = field(&said, "said");
            // Only the number again would explain nothing.
            if words != n.to_string() {
                text += &format!(" It says: “{words}”");
            }
            text
        }
        _ => "Connection failed. Check the server and TLS certificate.".into(),
    }
}
/// One second without a sound, 16 kHz mono as the page records it.
fn silent_wav() -> Vec<u8> {
    let data = 32_000u32;
    let mut wav = b"RIFF".to_vec();
    wav.extend((36 + data).to_le_bytes());
    wav.extend(b"WAVEfmt ");
    wav.extend(16u32.to_le_bytes());
    wav.extend([1, 0, 1, 0]); // PCM, one channel
    wav.extend(16_000u32.to_le_bytes());
    wav.extend(32_000u32.to_le_bytes());
    wav.extend([2, 0, 16, 0]); // two bytes for each value
    wav.extend(b"data");
    wav.extend(data.to_le_bytes());
    wav.resize(wav.len() + data as usize, 0);
    wav
}
/// Can a recording be transcribed? Asked before anybody starts to speak.
/// Returns "ready" or what is missing: "model", "path", "format", "cli", "key" or "server".
fn voice_ready(v: &Value, dir: &Path) -> Result<String, String> {
    let provider = field(v, "provider");
    if provider == "local" {
        return Ok(whisper::ready(v, dir).into());
    }
    let url = service_url("voice", provider, field(v, "url"))?;
    let parsed = url::Url::parse(&url).map_err(|e| e.to_string())?;
    // Only a server on this device is contacted. It may simply not be running.
    if matches!(parsed.host_str(), Some("localhost" | "127.0.0.1" | "[::1]")) {
        let up = parsed
            .socket_addrs(|| None)
            .map_err(|e| e.to_string())?
            .iter()
            .any(|a| std::net::TcpStream::connect_timeout(a, Duration::from_millis(800)).is_ok());
        return Ok(if up { "ready" } else { "server" }.into());
    }
    let keyless = provider == "server"
        || !field(v, "key").is_empty()
        || (v["useSaved"] == true && crate::vault::read(&key_name("voice", &url))?.is_some());
    Ok(if keyless { "ready" } else { "key" }.into())
}

pub(crate) fn cli_model(cmd: &mut Command, model: &str) -> Result<(), String> {
    if !model.is_empty() {
        if model.len() > 160
            || model.starts_with('-')
            || !model
                .bytes()
                .all(|c| c.is_ascii_alphanumeric() || b"._:/-[]".contains(&c))
        {
            return Err("Invalid CLI model name".into());
        }
        cmd.args(["--model", model]);
    }
    Ok(())
}

// Only release display fields to the webview. Never return raw CLI output or stderr.
fn cli_summary(provider: &str, account: &Value, models: &Value) -> Value {
    let out = account.is_null() || account["loggedIn"] == false;
    let email = if out { "" } else { field(account, "email") };
    let label = if out {
        "Signed out"
    } else if field(account, "type") == "apiKey" || field(account, "authMethod") == "api_key" {
        "Using an API key"
    } else {
        "Signed in · email unavailable"
    };
    let choices: Vec<&str> = if provider == "claude" {
        vec!["sonnet", "opus", "haiku"]
    } else {
        models
            .as_array()
            .into_iter()
            .flatten()
            .filter(|v| v["hidden"] != true)
            .filter_map(|v| v["model"].as_str())
            .collect()
    };
    json!({"label":label,"email":email,"models":choices})
}

fn cli_info(provider: &str, account: &str) -> Result<String, String> {
    use std::io::{BufRead, BufReader};
    if provider == "chatgpt" {
        return crate::chatgpt::info(account);
    }
    let codex = provider == "codex";
    if !codex && provider != "claude" {
        return Err("Unknown CLI".into());
    }
    // An app started from the desktop does not know the PATH of the terminal.
    let setup = crate::tutor::Setup::system();
    let program = setup
        .find(provider)
        .ok_or_else(|| format!("Cannot start {provider}"))?;
    let mut cmd = setup.command(&program);
    let dir = tempfile::tempdir().map_err(|e| e.to_string())?;
    if codex {
        cmd.arg("app-server");
    } else {
        cmd.args(["auth", "status", "--json"]);
    }
    let mut child = cmd
        .current_dir(dir.path())
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|_| format!("Cannot start {provider}"))?;
    let result = (|| {
        if codex {
            let input = child.stdin.as_mut().unwrap();
            for message in [
                json!({"id":1,"method":"initialize","params":{"clientInfo":{"name":"lemmahop","version":env!("CARGO_PKG_VERSION")}}}),
                json!({"method":"initialized"}),
                json!({"id":2,"method":"account/read","params":{"refreshToken":false}}),
                json!({"id":3,"method":"model/list","params":{"limit":100}}),
                json!({"id":4,"method":"account/rateLimits/read","params":{}}),
            ] {
                writeln!(input, "{message}").map_err(|_| "CLI unavailable")?;
            }
        } else {
            drop(child.stdin.take());
        }
        let stdout = child.stdout.take().unwrap();
        let (tx, rx) = std::sync::mpsc::channel();
        std::thread::spawn(move || {
            let reader = BufReader::new(stdout.take(4_000_000));
            if !codex {
                if let Ok(value) = serde_json::from_reader::<_, Value>(reader) {
                    let _ = tx.send((2, value));
                }
                return;
            }
            for line in reader.lines().map_while(Result::ok) {
                let Ok(v) = serde_json::from_str::<Value>(&line) else {
                    continue;
                };
                match v["id"].as_u64() {
                    Some(2) if v["result"].get("account").is_some() => {
                        let _ = tx.send((2, v["result"]["account"].clone()));
                    }
                    Some(3) => {
                        let _ = tx.send((3, v["result"]["data"].clone()));
                    }
                    Some(4) => {
                        let limits = &v["result"]["rateLimits"];
                        let windows: Vec<_> = ["primary", "secondary"]
                            .iter()
                            .filter_map(|key| {
                                let w = &limits[*key];
                                let used = w["usedPercent"].as_f64()?;
                                Some(json!({
                                    "used": used,
                                    "minutes": w["windowDurationMins"].as_u64(),
                                    "reset": w["resetsAt"].as_u64()
                                }))
                            })
                            .collect();
                        let _ = tx.send((4, json!(windows)));
                    }
                    _ => {}
                }
            }
        });
        let mut account = None;
        let mut models = Value::Null;
        let mut limits = Value::Null;
        let until = std::time::Instant::now() + Duration::from_secs(6);
        for _ in 0..if codex { 3 } else { 1 } {
            match rx.recv_timeout(until.saturating_duration_since(std::time::Instant::now())) {
                Ok((2, v)) => account = Some(v),
                Ok((3, v)) => models = v,
                Ok((4, v)) => limits = v,
                _ => break,
            }
        }
        account
            .map(|a| {
                let mut info = cli_summary(provider, &a, &models);
                info["limits"] = limits;
                info.to_string()
            })
            .ok_or_else(|| "Account unavailable. Check your CLI version.".to_string())
    })();
    let _ = child.kill();
    let _ = child.wait();
    result
}

// Keep the tutor's answer separate from provider telemetry. Never parse model text for usage.
pub(crate) fn metered(text: &str, usage: &Value, claude_cost: Option<f64>) -> String {
    json!({"answer":text,"usage":{
        "input": usage["input_tokens"].as_u64().or_else(||usage["prompt_tokens"].as_u64()),
        "output":usage["output_tokens"].as_u64().or_else(||usage["completion_tokens"].as_u64()),
        "total":usage["total_tokens"].as_u64(),
        "cached":usage["cached_input_tokens"].as_u64()
            .or_else(||usage["prompt_tokens_details"]["cached_tokens"].as_u64())
            .or_else(||usage["input_tokens_details"]["cached_tokens"].as_u64()),
        "context":usage["context_window"].as_u64(),
        "cacheRead":usage["cache_read_input_tokens"].as_u64(),
        "cacheWrite":usage["cache_creation_input_tokens"].as_u64(),
        "cost":claude_cost.or_else(||usage["cost"].as_f64())
    }})
    .to_string()
}

fn codex_usage(events: &str) -> Value {
    events
        .lines()
        .filter_map(|line| serde_json::from_str::<Value>(line).ok())
        .filter(|e| e["type"] == "turn.completed")
        .map(|e| e["usage"].clone())
        .last()
        .unwrap_or(Value::Null)
}

fn claude_reply(events: &str) -> Result<String, String> {
    let reply: Value = serde_json::from_str(events).map_err(|_| "Invalid Claude CLI response")?;
    let text = field(&reply, "result");
    if text.is_empty() || reply["is_error"] == true {
        return Err("Claude failed to answer".into());
    }
    let mut usage = reply["usage"].clone();
    if let Some(models) = reply["modelUsage"].as_object() {
        if models.len() == 1 && usage.is_object() {
            usage["context_window"] = models.values().next().unwrap()["contextWindow"].clone();
        }
    }
    Ok(metered(text, &usage, reply["total_cost_usd"].as_f64()))
}

// Classify transport failures without exposing CLI diagnostics or prompt data.
pub(crate) fn agent_network_error(log: &str) -> bool {
    let log = log.to_ascii_lowercase();
    ![
        "unauthorized",
        "invalid api key",
        "authentication failed",
        "usage limit",
        "permission denied",
    ]
    .iter()
    .any(|marker| log.contains(marker))
        && [
            "connection reset",
            "connection refused",
            "connection timed out",
            "network is unreachable",
            "dns error",
            "error sending request",
            "stream disconnected",
            "failed to fetch",
            "temporary failure in name resolution",
            "econnreset",
            "enotfound",
            "etimedout",
            "connection error",
            "socket hang up",
        ]
        .iter()
        .any(|marker| log.contains(marker))
}

#[test]
fn cli_connectivity() {
    assert!(agent_network_error("stream disconnected before completion"));
    assert!(!agent_network_error("Unauthorized: error sending request"));
    assert!(!agent_network_error("Unknown flag"));
}

fn agent(
    track: bool,
    name: &str,
    model: &str,
    prompt: &str,
    image: Option<&[u8]>,
) -> Result<String, String> {
    let dir = tempfile::tempdir().map_err(|e| e.to_string())?;
    let mut cmd = crate::command(name);
    if name == "codex" {
        cmd.args([
            "exec",
            "--ephemeral",
            "--ignore-user-config",
            "-c",
            "features.shell_tool=false",
            "--skip-git-repo-check",
        ]);
        // "-i" takes every value up to the next option, also a lone "-".
        if let Some(data) = image {
            std::fs::write(dir.path().join("work.png"), data).map_err(|e| e.to_string())?;
            cmd.args(["-i", "work.png"]);
        }
        cmd.args(["--sandbox", "read-only"]);
        cli_model(&mut cmd, model)?;
        if track {
            cmd.args(["--json", "--output-last-message", "final.txt"]);
        }
        cmd.arg("-");
    } else {
        if image.is_some() {
            return Err("Use Codex or a vision chat model for images".into());
        }
        cmd.args([
            "-p",
            "--tools",
            "",
            "--no-session-persistence",
            "--setting-sources",
            "user",
        ]);
        cli_model(&mut cmd, model)?;
        if track {
            cmd.args(["--output-format", "json"]);
        }
    }
    let diagnostics = dir.path().join("diagnostics");
    let output = std::fs::File::create(dir.path().join("answer")).map_err(|e| e.to_string())?;
    let input = dir.path().join("input");
    std::fs::write(&input, prompt).map_err(|e| e.to_string())?;
    let mut child = cmd
        .current_dir(dir.path())
        .stdin(std::fs::File::open(input).map_err(|e| e.to_string())?)
        .stdout(output)
        .stderr(std::fs::File::create(&diagnostics).map_err(|e| e.to_string())?)
        .spawn()
        .map_err(|_| format!("Install and sign in to {name} first"))?;
    let start = std::time::Instant::now();
    loop {
        if let Some(status) = child.try_wait().map_err(|e| e.to_string())? {
            if !status.success() {
                for file in [diagnostics, dir.path().join("answer")] {
                    let mut log = String::new();
                    if let Ok(f) = std::fs::File::open(file) {
                        let _ = f.take(128 * 1024).read_to_string(&mut log);
                        if agent_network_error(&log) {
                            return Err("Tutor connection lost".into());
                        }
                    }
                }
                return Err(format!(
                    "{name} failed. Check CLI version, login and usage limits."
                ));
            }
            break;
        }
        if start.elapsed() > Duration::from_secs(150) {
            let _ = child.kill();
            let _ = child.wait();
            return Err("Tutor timed out".into());
        }
        std::thread::sleep(Duration::from_millis(100));
    }
    let mut answer = String::new();
    std::fs::File::open(dir.path().join("answer"))
        .map_err(|e| e.to_string())?
        .take(if track { 4_000_000 } else { 100_000 })
        .read_to_string(&mut answer)
        .map_err(|e| e.to_string())?;
    if !track {
        return Ok(answer);
    }
    if name == "claude" {
        return claude_reply(&answer);
    }
    let text = std::fs::read_to_string(dir.path().join("final.txt"))
        .map_err(|_| "Codex returned no answer")?;
    Ok(metered(&text, &codex_usage(&answer), None))
}

pub(crate) fn service_url(op: &str, provider: &str, url: &str) -> Result<String, String> {
    if provider == "router" {
        return Ok(if op == "voice" {
            "https://openrouter.ai/api/v1/audio/transcriptions"
        } else {
            "https://openrouter.ai/api/v1/chat/completions"
        }
        .to_owned());
    }
    endpoint(url)
}

pub(crate) fn key_name(op: &str, url: &str) -> String {
    use sha2::Sha256;
    format!("api-{op}-{:x}", Sha256::digest(url.as_bytes()))
}

pub(crate) fn validate_key(key: &str) -> Result<(), String> {
    if key.len() > 8192 || key.contains(['\n', '\r']) {
        return Err("Invalid API key".into());
    }
    Ok(())
}

fn manage_key(v: &Value) -> Result<String, String> {
    let op = field(v, "purpose");
    if !matches!(op, "voice" | "chat") {
        return Err("Unknown key purpose".into());
    }
    let url = service_url(op, field(v, "provider"), field(v, "url"))?;
    let name = key_name(op, &url);
    if v["op"] == "forgetKey" {
        crate::vault::forget(&name)?;
        return Ok("Removed saved key for this endpoint.".into());
    }
    let key = field(v, "key");
    validate_key(key)?;
    if key.is_empty() {
        return Err("Enter an API key to save.".into());
    }
    crate::vault::save(&name, key)?;
    Ok("Saved in your system keyring.".into())
}

pub fn run(v: Value, dir: &Path) -> Result<String, String> {
    let op = field(&v, "op");
    if matches!(op, "saveKey" | "forgetKey") {
        return manage_key(&v);
    }
    #[cfg(target_os = "linux")]
    match op {
        "micStart" => return crate::mic::start(),
        "micStop" | "micDiscard" => return crate::mic::stop(op == "micDiscard"),
        _ => {}
    }
    let provider = field(&v, "provider");
    if op == "cliInfo" {
        return cli_info(provider, field(&v, "account"));
    }
    if matches!(op, "login" | "status") {
        let setup = crate::tutor::Setup::system();
        let program = setup
            .find("codex")
            .ok_or("Install Codex CLI to connect ChatGPT")?;
        let mut cmd = setup.command(&program);
        cmd.arg("login")
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null());
        if op == "status" {
            cmd.arg("status");
        }
        let mut child = cmd
            .spawn()
            .map_err(|_| "Install Codex CLI to connect ChatGPT")?;
        let start = std::time::Instant::now();
        loop {
            if let Some(status) = child.try_wait().map_err(|e| e.to_string())? {
                return if status.success() {
                    Ok("Codex is signed in".into())
                } else {
                    Err("No active Codex login. Try codex login in your terminal.".into())
                };
            }
            if start.elapsed() > Duration::from_secs(180) {
                let _ = child.kill();
                let _ = child.wait();
                return Err("Login timed out".into());
            }
            std::thread::sleep(Duration::from_millis(150))
        }
    }
    match op {
        "speechModels" => return Ok(whisper::about(&v, dir).to_string()),
        "speechDownload" => {
            return whisper::download(field(&v, "model"), dir).map(|()| String::new())
        }
        "speechStop" => {
            whisper::stop();
            return Ok(String::new());
        }
        "speechRemove" => return whisper::remove(field(&v, "model"), dir).map(|()| String::new()),
        _ => {}
    }
    if op == "voiceReady" {
        return voice_ready(&v, dir);
    }
    let prompt = field(&v, "prompt");
    if prompt.len() > 100_000 {
        return Err("Shorten the question".into());
    }
    let image = field(&v, "image");
    let png = if image.is_empty() {
        None
    } else {
        let bytes = STANDARD.decode(image).map_err(|_| "Invalid picture")?;
        if bytes.len() > 6_291_456 || !bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
            return Err("Choose a smaller PNG".into());
        }
        Some(bytes)
    };
    if op == "chat" && provider == "chatgpt" {
        let reply = crate::tutor::once(field(&v, "account"), field(&v, "model"), prompt, image)?;
        return Ok(if v["includeUsage"] == true {
            reply.to_string()
        } else {
            field(&reply, "answer").into()
        });
    }
    if op == "chat" && matches!(provider, "codex" | "claude") {
        return agent(
            v["includeUsage"] == true,
            provider,
            field(&v, "model"),
            prompt,
            png.as_deref(),
        );
    }
    // A second of silence shows whether a speech service can be used.
    let trying = op == "voice" && v["test"] == true;
    let silence = if trying {
        STANDARD.encode(silent_wav())
    } else {
        String::new()
    };
    let audio = if trying { &silence } else { field(&v, "audio") };
    let wav = if op == "voice" {
        let data = STANDARD.decode(audio).map_err(|_| "Invalid recording")?;
        if !(45..=10_000_000).contains(&data.len())
            || &data[..4] != b"RIFF"
            || &data[8..12] != b"WAVE"
        {
            return Err("Invalid or oversized recording".into());
        }
        if provider == "local" {
            return whisper::listen(&v, &data, dir);
        }
        data
    } else if op == "chat" {
        vec![]
    } else {
        return Err("Unknown studio command".into());
    };
    let model = field(&v, "model");
    if model.len() > 160 || model.contains(['\n', '\r']) {
        return Err("Invalid model name".into());
    }
    let url = service_url(op, provider, field(&v, "url"))?;
    let key = field(&v, "key");
    validate_key(key)?;
    let saved;
    let key = if key.is_empty() && v["useSaved"] == true {
        saved = crate::vault::read(&key_name(op, &url))?
            .ok_or("No saved key for this endpoint. Enter one in Settings.")?;
        validate_key(&saved)?;
        &saved[..]
    } else {
        key
    };
    let mut req = ureq::AgentBuilder::new()
        .redirects(0)
        .timeout(Duration::from_secs(150))
        .build()
        .post(&url);
    if !key.is_empty() {
        req = req.set("Authorization", &format!("Bearer {key}"))
    }
    let response = if op == "chat" {
        let content = if png.is_some() {
            let url = format!("data:image/png;base64,{image}");
            json!([
                {"type":"text","text":prompt},
                {"type":"image_url","image_url":{"url":url}}
            ])
        } else {
            json!(prompt)
        };
        req.send_json(json!({"model":model,"messages":[{"role":"user","content":content}]}))
    } else if provider == "router" {
        req.send_json(json!({"model":model,"input_audio":{"data":audio,"format":"wav"}}))
    } else {
        let boundary = "----LemmahopVoice6Ae095";
        let part = format!("--{boundary}\r\nContent-Disposition: form-data; name=");
        let mut body = format!(
            "{part}\"model\"\r\n\r\n{model}\r\n\
             {part}\"response_format\"\r\n\r\njson\r\n\
             {part}\"file\"; filename=\"voice.wav\"\r\nContent-Type: audio/wav\r\n\r\n"
        )
        .into_bytes();
        body.extend(wav);
        body.extend(format!("\r\n--{boundary}--\r\n").as_bytes());
        req.set(
            "Content-Type",
            &format!("multipart/form-data; boundary={boundary}"),
        )
        .send_bytes(&body)
    }
    .map_err(http)?;
    let reply: Value = serde_json::from_reader(response.into_reader().take(2_000_000))
        .map_err(|_| "Expected JSON from service")?;
    let text = if op == "voice" {
        &reply["text"]
    } else {
        &reply["choices"][0]["message"]["content"]
    };
    if trying && text.is_string() {
        return Ok(String::new()); // there was nothing to hear
    }
    text.as_str()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|answer| {
            if op == "chat" && v["includeUsage"] == true {
                metered(answer, &reply["usage"], None)
            } else {
                answer.to_string()
            }
        })
        .ok_or("Empty response. Check model and endpoint.".into())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn cli_settings() {
        let mut cmd = Command::new("codex");
        cli_model(&mut cmd, "").unwrap();
        assert_eq!(cmd.get_args().count(), 0);
        cli_model(&mut cmd, "test-model").unwrap();
        assert_eq!(
            cmd.get_args().collect::<Vec<_>>(),
            ["--model", "test-model"]
        );
        assert!(cli_model(&mut cmd, "--version").is_err());
        let info = cli_summary(
            "codex",
            &json!({"email":"a@example.org","secret":"private"}),
            &json!([{"model":"test-model"},{"hidden":true,"model":"other"}]),
        );
        assert_eq!(
            info,
            json!({"label":"Signed in · email unavailable","email":"a@example.org","models":["test-model"]})
        );
    }
    #[test]
    fn voice_is_checked_before_recording() {
        let dir = tempfile::tempdir().unwrap();
        let ask = |v: Value| run(v, dir.path()).unwrap();
        let missing = ask(json!({"op":"voiceReady","provider":"local","model":"small"}));
        assert!(missing == "model" || missing == "cli");
        let server = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/inference", server.local_addr().unwrap());
        let check = json!({"op":"voiceReady","provider":"server","url":url});
        assert_eq!(ask(check.clone()), "ready");
        drop(server);
        // Tests that start programs at the same time can hold the port a little longer.
        let closed = (0..40).any(|_| {
            std::thread::sleep(std::time::Duration::from_millis(50));
            ask(check.clone()) == "server"
        });
        assert!(closed);
        let api = "https://example.org/v1/audio/transcriptions";
        assert_eq!(
            ask(json!({"op":"voiceReady","provider":"api","url":api})),
            "key"
        );
        assert_eq!(
            ask(json!({"op":"voiceReady","provider":"api","url":api,"key":"k"})),
            "ready"
        );
    }
    #[test]
    fn usage_metadata() {
        let events = r#"{"type":"item.completed","usage":{"input_tokens":999}}
{"type":"turn.completed","usage":{"input_tokens":100,"cached_input_tokens":50,"output_tokens":30}}"#;
        let reply: Value =
            serde_json::from_str(&metered("answer", &codex_usage(events), None)).unwrap();
        assert_eq!(reply["usage"]["input"], 100);
        assert!(reply["usage"]["cacheRead"].is_null());
        assert_eq!(reply["usage"]["cached"], 50);
        let reply:Value=serde_json::from_str(&claude_reply(r#"{"result":"hello","usage":{"input_tokens":10,"cache_read_input_tokens":20,"output_tokens":5},"total_cost_usd":0.01}"#).unwrap()).unwrap();
        assert_eq!(reply["usage"]["cacheRead"], 20);
        assert_eq!(reply["usage"]["cost"], 0.01);
        assert_eq!(reply["answer"], "hello");
        assert!(claude_reply(r#"{"is_error":true,"result":"error"}"#).is_err());
    }
    #[test]
    fn destination_policy() {
        for s in [
            "http://example.org/stt",
            "ftp://localhost",
            "https://user:pass@example.org",
            "https://example.org/?token=a",
        ] {
            assert!(endpoint(s).is_err())
        }
        for s in [
            "https://laptop.example.ts.net/inference",
            "http://127.0.0.1:8080/inference",
            "http://localhost:9000/v1/audio/transcriptions",
        ] {
            assert!(endpoint(s).is_ok())
        }
    }
    // Answers one request and returns what it was sent.
    fn once(status: &str, body: &str) -> (String, std::thread::JoinHandle<Vec<u8>>) {
        let server = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/test", server.local_addr().unwrap());
        let answer = format!(
            "HTTP/1.1 {status}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
            body.len()
        );
        let handle = std::thread::spawn(move || {
            use std::io::BufRead;
            let (mut stream, _) = server.accept().unwrap();
            let mut reader = std::io::BufReader::new(&stream);
            let mut length = 0;
            loop {
                let mut line = String::new();
                reader.read_line(&mut line).unwrap();
                if line == "\r\n" {
                    break;
                }
                if let Some(size) = line.to_lowercase().strip_prefix("content-length: ") {
                    length = size.trim().parse().unwrap()
                }
            }
            let mut sent = vec![0; length];
            reader.read_exact(&mut sent).unwrap();
            stream.write_all(answer.as_bytes()).unwrap();
            sent
        });
        (url, handle)
    }
    #[test]
    fn a_speech_service_can_be_tried() {
        let ask = |url: &str| {
            run(
                json!({"op":"voice","test":true,"provider":"api","model":"whisper-1","url":url}),
                Path::new("."),
            )
        };
        let (url, sent) = once("200 OK", r#"{"text":""}"#);
        assert_eq!(ask(&url).unwrap(), "");
        let sent = sent.join().unwrap();
        assert!(sent.len() > 32_000 && sent.windows(4).any(|w| w == b"RIFF"));
        // The service says what is wrong.
        let (url, _) = once(
            "404 Not Found",
            r#"{"error":{"message":"No model whisper-1"}}"#,
        );
        let error = ask(&url).unwrap_err();
        assert!(error.starts_with("Service returned HTTP 404."), "{error}");
        assert!(
            error.ends_with("It says: “No model whisper-1 (404)”"),
            "{error}"
        );
        let (url, _) = once("401 Unauthorized", "");
        assert!(!ask(&url).unwrap_err().contains("It says"));
        let (url, _) = once("200 OK", r#"{"error":"x"}"#);
        assert!(ask(&url).is_err());
    }
    #[test]
    fn compatible_services() {
        for op in ["voice", "chat"] {
            let server = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
            let url = format!("http://{}/test", server.local_addr().unwrap());
            let handle = std::thread::spawn(move || {
                use std::io::BufRead;
                let (mut stream, _) = server.accept().unwrap();
                let mut reader = std::io::BufReader::new(&stream);
                let mut length = 0;
                let mut auth = false;
                loop {
                    let mut line = String::new();
                    reader.read_line(&mut line).unwrap();
                    if line == "\r\n" {
                        break;
                    }
                    if let Some(size) = line.to_lowercase().strip_prefix("content-length: ") {
                        length = size.trim().parse().unwrap()
                    }
                    if line.to_lowercase().contains("authorization: bearer dummy") {
                        auth = true
                    }
                }
                assert!(auth);
                let mut body = vec![0; length];
                reader.read_exact(&mut body).unwrap();
                let response = if op == "voice" {
                    let s = String::from_utf8_lossy(&body);
                    assert!(
                        s.contains("filename=\"voice.wav\"")
                            && s.contains("RIFF")
                            && s.contains("whisper-1")
                    );
                    json!({"text":"test speech"})
                } else {
                    assert_eq!(
                        serde_json::from_slice::<Value>(&body).unwrap()["messages"][0]["content"],
                        "tutor"
                    );
                    json!({"choices":[{"message":{"content":"test chat"}}]})
                };
                write!(stream,"HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nConnection: close\r\n\r\n{response}").unwrap()
            });
            let mut wav = [0; 64];
            wav[..12].copy_from_slice(b"RIFF1234WAVE");
            let reply=run(json!({"op":op,"provider":"api","model":"whisper-1","url":url,"audio":STANDARD.encode(wav),"key":"dummy","prompt":"tutor"}),Path::new(".")).unwrap();
            assert_eq!(
                reply,
                if op == "voice" {
                    "test speech"
                } else {
                    "test chat"
                }
            );
            handle.join().unwrap()
        }
    }
}
