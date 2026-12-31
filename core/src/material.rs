use super::Reply;
use serde_json::json;
use std::{
    io::{self, Read, Write},
    net::{IpAddr, SocketAddr, ToSocketAddrs},
    process::Stdio,
    time::Duration,
};
pub fn extract(kind: String, source: String) -> Reply {
    if !matches!(kind.as_str(), "media" | "youtube" | "pdf") || source.len() > 4096 {
        return Err("Unsupported source".into());
    }
    let mut child = crate::command("python3")
        .args(["-I", "-c", include_str!("extract.py"), &kind])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|_| "Install Python 3 or use nix develop")?;
    child
        .stdin
        .take()
        .unwrap()
        .write_all(source.as_bytes())
        .map_err(|_| "Could not read source")?;
    let result = child.wait_with_output().map_err(|_| "Extraction failed")?;
    if !result.status.success() {
        return Err(String::from_utf8_lossy(&result.stderr)
            .chars()
            .take(400)
            .collect());
    }
    serde_json::from_slice(&result.stdout).map_err(|_| "No readable material".into())
}

// --- pages and documents behind a link -------------------------------------------
const PDF_MAX: usize = 60_000_000;
const PAGE_MAX: usize = 5_000_000;

/// Only what everybody on the internet can reach, nothing in the network at home.
fn is_public(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => {
            let [a, b, c, _] = v4.octets();
            !(v4.is_private()
                || v4.is_loopback()
                || v4.is_link_local()
                || v4.is_multicast()
                || v4.is_documentation()
                || a == 0
                || a >= 240
                || (a == 100 && (64..128).contains(&b))
                || (a == 192 && b == 0 && c == 0)
                || (a == 198 && (b == 18 || b == 19)))
        }
        // The global range, without the prefixes that lead to an IPv4 address inside.
        IpAddr::V6(v6) => match v6.to_ipv4_mapped() {
            Some(v4) => is_public(IpAddr::V4(v4)),
            None => {
                let s = v6.segments();
                s[0] & 0xe000 == 0x2000
                    && s[0] != 0x2002
                    && !(s[0] == 0x2001 && (s[1] < 0x200 || s[1] == 0xdb8))
            }
        },
    }
}
/// Asked for every connection, so also for every place a server sends us on to.
fn resolve(place: &str) -> io::Result<Vec<SocketAddr>> {
    let found: Vec<_> = place.to_socket_addrs()?.collect();
    if place.ends_with(":443") && !found.is_empty() && found.iter().all(|a| is_public(a.ip())) {
        Ok(found)
    } else {
        Err(io::Error::new(io::ErrorKind::PermissionDenied, "private"))
    }
}
/// A line of JSON with the kind and the name, and then the document as it came.
pub fn fetch(link: String) -> Result<Vec<u8>, String> {
    let url = url::Url::parse(link.trim()).map_err(|_| "This is not a web address.")?;
    if url.scheme() != "https"
        || url.host_str().is_none()
        || !url.username().is_empty()
        || url.password().is_some()
        || link.len() > 4096
    {
        return Err("Enter a public HTTPS address.".into());
    }
    let agent = ureq::AgentBuilder::new()
        .https_only(true)
        .redirects(6)
        .resolver(resolve)
        .timeout_connect(Duration::from_secs(15))
        .timeout_read(Duration::from_secs(30))
        .timeout(Duration::from_secs(240))
        .user_agent("Mozilla/5.0 (compatible; Lemmahop)")
        .build();
    let reply = agent
        .get(url.as_str())
        .set(
            "Accept",
            "text/html,application/pdf,text/plain;q=0.9,*/*;q=0.5",
        )
        .call()
        .map_err(|e| match e {
            ureq::Error::Status(401 | 402 | 403 | 429, _) => {
                "This page does not let apps read it. Save it as a file and add the file.".into()
            }
            ureq::Error::Status(404 | 410, _) => "There is nothing at this address.".to_string(),
            ureq::Error::Status(..) => "The server had a problem. Try again later.".into(),
            ureq::Error::Transport(_) => "This address cannot be reached.".into(),
        })?;
    let last = url::Url::parse(reply.get_url()).unwrap_or(url);
    let kind = reply.content_type().to_ascii_lowercase();
    let charset = reply
        .header("content-type")
        .and_then(|h| h.split_once("charset="))
        .map(|(_, c)| {
            c.split(';')
                .next()
                .unwrap_or("")
                .trim_matches([' ', '"', '\''])
        })
        .unwrap_or("")
        .to_string();
    let given = reply
        .header("content-disposition")
        .and_then(|h| h.split_once("filename="))
        .map(|(_, n)| n.split(';').next().unwrap_or("").trim_matches([' ', '"']))
        .map(str::to_string);
    let mut body = Vec::new();
    let mut stream = reply.into_reader().take(PDF_MAX as u64 + 1);
    let lost = |_| "The connection broke off. Try again.".to_string();
    // The first bytes decide. Servers often call a PDF something else.
    stream
        .by_ref()
        .take(1024)
        .read_to_end(&mut body)
        .map_err(lost)?;
    let pdf = body.windows(5).any(|w| w == b"%PDF-");
    let html = kind == "text/html" || kind == "application/xhtml+xml";
    if !pdf && !html && !matches!(kind.as_str(), "text/plain" | "text/markdown") {
        return Err("Only web pages, PDFs and plain texts can be read from a link.".into());
    }
    let most = if pdf { PDF_MAX } else { PAGE_MAX };
    stream
        .take((most + 1 - body.len()) as u64)
        .read_to_end(&mut body)
        .map_err(lost)?;
    if body.len() > most {
        return Err(if pdf {
            "The PDF is larger than 60 MB. Save it as a file and add the file."
        } else {
            "The page is larger than 5 MB."
        }
        .into());
    }
    let head = json!({
        "kind": if pdf { "pdf" } else if html { "html" } else { "text" },
        "file": given.or_else(|| last.path_segments()?.next_back().map(str::to_string)),
        "host": last.host_str(),
        "charset": charset,
    });
    let mut out = head.to_string().into_bytes();
    out.push(b'\n');
    out.append(&mut body);
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_public_addresses() {
        for ip in ["8.8.8.8", "2606:4700::1111", "198.35.26.96"] {
            assert!(is_public(ip.parse().unwrap()), "{ip}");
        }
        for ip in [
            "127.0.0.1",
            "10.1.2.3",
            "192.168.1.1",
            "172.16.0.1",
            "169.254.169.254",
            "100.64.0.1",
            "0.0.0.0",
            "255.255.255.255",
            "::1",
            "::ffff:192.168.1.1",
            "fe80::1",
            "fd00::1",
            "2002:c0a8:0101::1",
            "2001::1",
        ] {
            assert!(!is_public(ip.parse().unwrap()), "{ip}");
        }
        assert!(resolve("127.0.0.1:443").is_err());
        assert!(resolve("8.8.8.8:80").is_err());
        for link in [
            "http://example.org",
            "https://a:b@example.org",
            "file:///etc/passwd",
            "x",
        ] {
            assert!(fetch(link.into()).is_err());
        }
        assert_eq!(
            fetch("https://localhost/".into()).unwrap_err(),
            "This address cannot be reached."
        );
    }
    #[test]
    #[ignore = "asks the internet: LEMMAHOP_LINK"]
    fn fetches_a_link() {
        let got = fetch(std::env::var("LEMMAHOP_LINK").unwrap());
        match got {
            Ok(v) => {
                let cut = v.iter().position(|b| *b == b'\n').unwrap();
                println!("{} {}", String::from_utf8_lossy(&v[..cut]), v.len() - cut);
            }
            Err(e) => println!("ERR {e}"),
        }
    }
}
