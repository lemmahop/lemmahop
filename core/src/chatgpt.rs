// The learner's own ChatGPT plan answers, with nothing to install. OpenAI offers this
// sign-in to open source apps, for personal plans such as Plus and Pro:
// https://developers.openai.com/siwc/token-sharing-open-source
// Tokens stay in the keyring and in this process. The page only learns the address of
// the account.
use crate::connect::{close_page, door, open_page, random, tell};
use crate::studio::field;
use crate::tutor::{
    fail, http_fail, Fail, BUSY, CANCELLED, DISK, LIMIT, LOGIN, OFFLINE, TICK, TIMEOUT,
};
use crate::vault::Secret;
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    io::Write,
    net::{TcpListener, TcpStream},
    sync::{
        atomic::{AtomicBool, Ordering},
        LazyLock, Mutex, MutexGuard,
    },
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};

const RESOURCE: &str = "https://api.openai.com/v1";
const ISSUER: &str = "https://auth.openai.com";
const PLAN: &str = "chatgpt.tokens.use.direct";
const LOGIN_TIME: Duration = Duration::from_secs(600);
// Every account has a place of its own. The first one was there before the others.
const PLACES: [(&str, &str); 5] = [
    ("", "chatgpt"),
    ("2", "chatgpt-2"),
    ("3", "chatgpt-3"),
    ("4", "chatgpt-4"),
    ("5", "chatgpt-5"),
];
const NO_PLACE: Fail = fail("input", "Lemmahop does not know this account.");
const NOT_DONE: Fail = fail("login", "The sign-in was not finished. Try again.");
const DENIED: Fail = fail("cancelled", "ChatGPT was not connected.");
const NOT_ALLOWED: Fail = fail(
    "login",
    "ChatGPT may not use your plan here. Sign in again and allow it.",
);
// The page offers Codex when it sees this code.
pub(crate) const REFUSED: Fail = fail(
    "plan",
    "OpenAI does not let Lemmahop use this account. It needs a personal plan such as Plus or Pro.",
);

// ---- What is kept ----

pub(crate) trait Vault: Send + Sync {
    fn read(&self) -> Result<Option<Secret>, String>;
    fn save(&self, text: &str) -> Result<(), String>;
}
struct Keyring(&'static str);
impl Vault for Keyring {
    fn read(&self) -> Result<Option<Secret>, String> {
        crate::vault::read(self.0)
    }
    fn save(&self, text: &str) -> Result<(), String> {
        crate::vault::save(self.0, text)
    }
}

// Windows keeps at most 1280 characters, so the long access token is not among them.
#[derive(Clone, Default)]
struct Account {
    host: String,   // this computer, chosen once
    client: String, // the registration OpenAI issued for this account
    subject: String,
    email: String,
    refresh: Secret, // empty after signing out
}
impl Account {
    fn from(text: &str) -> Self {
        let v: Value = serde_json::from_str(text).unwrap_or_default();
        let get = |name| field(&v, name).to_owned();
        Account {
            host: get("host"),
            client: get("client"),
            subject: get("subject"),
            email: get("email"),
            refresh: Secret::new(get("refresh")),
        }
    }
    fn text(&self) -> Secret {
        Secret::new(
            json!({"host":self.host,"client":self.client,"subject":self.subject,
                "email":self.email,"refresh":self.refresh.as_str()})
            .to_string(),
        )
    }
}

#[derive(Default)]
struct Live {
    account: Option<Account>, // None until the keyring was read
    access: Secret,
    until: Option<Instant>,
    models: Vec<String>,
    listed: Option<Instant>,
}

pub(crate) struct Plan {
    auth: String,
    pub(crate) api: String,
    vault: Box<dyn Vault>,
    live: Mutex<Live>,
}

/// The accounts the learner connected.
pub(crate) struct Plans(Vec<(&'static str, Plan)>);
pub(crate) static PLANS: LazyLock<Plans> =
    LazyLock::new(|| Plans::new(|entry| Plan::new(ISSUER, RESOURCE, Box::new(Keyring(entry)))));
impl Plans {
    fn new(plan: impl Fn(&'static str) -> Plan) -> Self {
        Plans(PLACES.map(|(place, entry)| (place, plan(entry))).into())
    }
    pub(crate) fn at(&self, place: &str) -> Result<&Plan, Fail> {
        let found = self.0.iter().find(|(name, _)| *name == place);
        found.map(|(_, plan)| plan).ok_or(NO_PLACE)
    }
    /// Who is signed in at which place.
    pub(crate) fn who(&self) -> Value {
        let mut all = serde_json::Map::new();
        for (place, plan) in &self.0 {
            let who = plan.who();
            // A locked keyring asks for its password. Once is enough.
            let locked = who["signed"].is_null();
            all.insert((*place).into(), who);
            if locked {
                break;
            }
        }
        all.into()
    }
    /// Signs in at this place, or at the one that already has the same account.
    fn login(
        &self,
        place: &str,
        other: bool,
        cancelled: &AtomicBool,
        open: &mut dyn FnMut(&str),
        again: &mut dyn FnMut(),
    ) -> Result<Value, Fail> {
        let plan = self.at(place)?;
        let kept = |plan: &Plan| plan.account(&mut plan.live()).unwrap_or_default();
        // It is the same computer for every account.
        let mut own = kept(plan);
        if own.host.is_empty() {
            own.host = self
                .0
                .iter()
                .map(|(_, p)| kept(p).host)
                .find(|host| !host.is_empty())
                .unwrap_or_default();
            plan.live().account = Some(own);
        }
        let mut who = plan.login(other, cancelled, open, again)?;
        who["account"] = json!(place);
        let own = kept(plan);
        let twin = self
            .0
            .iter()
            .find(|(name, p)| *name != place && kept(p).subject == own.subject);
        if let Some((name, twin)) = twin {
            // The newer sign-in moves there, and this place is free again.
            who["account"] = json!(name);
            who["saved"] = json!(twin.keep(&own));
            let mut live = std::mem::take(&mut *plan.live());
            live.account = Some(own.clone());
            *twin.live() = live;
            plan.keep(&Account {
                host: own.host,
                ..Default::default()
            });
        }
        Ok(who)
    }
}

struct Tokens {
    access: Secret,
    refresh: Secret,
    id: String,
    scope: String,
    life: Duration,
}
enum Refusal {
    Grant, // the code or refresh token counts no longer
    Other(Fail),
}
impl From<Fail> for Refusal {
    fn from(e: Fail) -> Self {
        Refusal::Other(e)
    }
}

impl Plan {
    pub(crate) fn new(auth: &str, api: &str, vault: Box<dyn Vault>) -> Self {
        Plan {
            auth: auth.into(),
            api: api.into(),
            vault,
            live: Mutex::default(),
        }
    }
    fn live(&self) -> MutexGuard<'_, Live> {
        self.live.lock().unwrap_or_else(|e| e.into_inner())
    }
    fn agent() -> ureq::Agent {
        ureq::AgentBuilder::new()
            .timeout(Duration::from_secs(30))
            .redirects(0)
            .build()
    }
    fn account(&self, live: &mut Live) -> Result<Account, Fail> {
        if live.account.is_none() {
            const LOCKED: Fail = fail(
                "login",
                "The saved sign-in could not be read. Unlock your keyring or sign in again.",
            );
            let saved = self.vault.read().map_err(|_| LOCKED)?;
            live.account = Some(saved.map(|s| Account::from(&s)).unwrap_or_default());
        }
        Ok(live.account.clone().unwrap_or_default())
    }

    /// Who is signed in. "signed" is null while the keyring is locked.
    pub(crate) fn who(&self) -> Value {
        match self.account(&mut self.live()) {
            Ok(a) if a.refresh.is_empty() => json!({"signed": false}),
            Ok(a) => json!({"signed": true, "email": a.email}),
            // A locked keyring does not say.
            Err(_) => json!({"signed": null}),
        }
    }

    // ---- Signing in ----

    /// Opens the browser and waits for its answer. With "other", for another account
    /// than last time.
    pub(crate) fn login(
        &self,
        other: bool,
        cancelled: &AtomicBool,
        open: &mut dyn FnMut(&str),
        again: &mut dyn FnMut(),
    ) -> Result<Value, Fail> {
        const PORT: Fail = fail("failed", "The browser could not report back. Try again.");
        // A locked keyring is no reason to refuse a new sign-in.
        let mut account = self.account(&mut self.live()).unwrap_or_default();
        if other {
            account = Account {
                host: account.host,
                ..Default::default()
            };
        }
        if account.host.is_empty() {
            account.host = format!("urn:uuid:{}", uuid()?);
        }
        let listener = TcpListener::bind("127.0.0.1:1455")
            .or_else(|_| TcpListener::bind("127.0.0.1:0"))
            .map_err(|_| PORT)?;
        listener.set_nonblocking(true).map_err(|_| PORT)?;
        let port = listener.local_addr().map_err(|_| PORT)?.port();
        let back = format!("http://127.0.0.1:{port}/auth/callback");
        let mut waiting: Option<TcpStream> = None;
        let since = Instant::now();
        for second in [false, true] {
            let (verifier, state, nonce) = (random()?, random()?, random()?);
            let page = self.page(&account, &back, &verifier, &state, &nonce)?;
            match waiting.take() {
                None => open(&page),
                // The browser is still waiting for our answer and goes on by itself.
                Some(mut stream) => {
                    let _ = write!(stream, "HTTP/1.1 302 Found\r\nLocation: {page}\r\nCache-Control: no-store\r\nReferrer-Policy: no-referrer\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
                    again();
                }
            }
            let (stream, answer) = wait(&listener, &state, since, cancelled)?;
            let get = |name: &str| {
                answer
                    .query_pairs()
                    .find(|(k, _)| k == name)
                    .map(|(_, v)| v.into_owned())
                    .unwrap_or_default()
            };
            let end = |stream: &TcpStream, fail: Fail| {
                tell(
                    stream,
                    "Not connected. Close this page and go back to Lemmahop.",
                );
                Err(fail)
            };
            if !get("error").is_empty() {
                return end(&stream, if second { REFUSED } else { DENIED });
            }
            let issued = get("client_id");
            if !issued.is_empty() && !account.client.is_empty() && issued != account.client {
                return end(&stream, NOT_DONE);
            }
            if account.client.is_empty() {
                account.client = issued;
            }
            let code = get("code");
            if account.client.is_empty() || code.is_empty() {
                return end(&stream, NOT_DONE);
            }
            // Kept even if the next step fails. Otherwise every try would register
            // Lemmahop once more for this account.
            self.keep(&account);
            let tokens = self.tokens(&[
                ("grant_type", "authorization_code"),
                ("client_id", &account.client),
                ("code", &code),
                ("code_verifier", &verifier),
                ("redirect_uri", &back),
                ("resource", RESOURCE),
            ]);
            let tokens = match tokens {
                Ok(tokens) => tokens,
                // OpenAI gives no reason here. Its page does in a second round.
                Err(Refusal::Grant) if !second => {
                    waiting = Some(stream);
                    continue;
                }
                Err(Refusal::Grant) => return end(&stream, REFUSED),
                Err(Refusal::Other(e)) => return end(&stream, e),
            };
            let who = match self.identity(&tokens.id, &account.client, &nonce) {
                Ok(who) => who,
                Err(e) => return end(&stream, e),
            };
            let subject = field(&who, "sub");
            if !account.subject.is_empty() && account.subject != subject {
                return end(&stream, NOT_DONE);
            }
            if !tokens.scope.split(' ').any(|s| s == PLAN) {
                return end(&stream, NOT_ALLOWED);
            }
            account.subject = subject.into();
            account.email = field(&who, "email").into();
            account.refresh = tokens.refresh.clone();
            let saved = self.keep(&account);
            let mut live = self.live();
            live.until = Some(Instant::now() + tokens.life);
            live.access = tokens.access;
            live.listed = None;
            drop(live);
            tell(
                &stream,
                "Connected. Close this page and go back to Lemmahop.",
            );
            return Ok(json!({"signed": true, "email": account.email, "saved": saved}));
        }
        Err(REFUSED)
    }

    fn page(
        &self,
        account: &Account,
        back: &str,
        verifier: &str,
        state: &str,
        nonce: &str,
    ) -> Result<String, Fail> {
        let mut url = url::Url::parse(&format!("{}/api/accounts/authorize", self.auth))
            .map_err(|_| NOT_DONE)?;
        let mut query = url.query_pairs_mut();
        if account.client.is_empty() {
            query
                .append_pair("client_id", "dynamic_agent_client")
                .append_pair("agent_name_hint", "Lemmahop");
        } else {
            query.append_pair("client_id", &account.client);
            if !account.email.is_empty() {
                query.append_pair("login_hint", &account.email);
            }
        }
        query
            .append_pair("ext_agent_host_id", &account.host)
            .append_pair("response_type", "code")
            .append_pair("redirect_uri", back)
            .append_pair(
                "scope",
                &format!("openid profile email offline_access resource.invoke {PLAN}"),
            )
            .append_pair("resource", RESOURCE)
            .append_pair("state", state)
            .append_pair("nonce", nonce)
            .append_pair("code_challenge_method", "S256")
            .append_pair(
                "code_challenge",
                &URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes())),
            );
        drop(query);
        Ok(url.into())
    }

    // False when the computer has no keyring. The sign-in then ends with the app.
    fn keep(&self, account: &Account) -> bool {
        self.live().account = Some(account.clone());
        self.vault.save(&account.text()).is_ok()
    }

    fn tokens(&self, form: &[(&str, &str)]) -> Result<Tokens, Refusal> {
        let reply = Self::agent()
            .post(&format!("{}/api/accounts/oauth/token", self.auth))
            .send_form(form);
        let (status, reply) = match reply {
            Ok(r) => (r.status(), r),
            Err(ureq::Error::Status(status, r)) => (status, r),
            Err(_) => return Err(OFFLINE.into()),
        };
        let v: Value = reply.into_json().unwrap_or_default();
        if status >= 500 {
            return Err(BUSY.into());
        }
        let error = v["error"].as_str().or(v["error"]["code"].as_str());
        if matches!(
            error,
            Some(
                "invalid_grant"
                    | "invalid_refresh_token"
                    | "token_expired"
                    | "refresh_token_expired"
                    | "refresh_token_invalidated"
                    | "refresh_token_reused"
            )
        ) {
            return Err(Refusal::Grant);
        }
        let access = field(&v, "access_token");
        if status >= 300 || access.is_empty() || access.contains(['\n', '\r']) {
            return Err(NOT_DONE.into());
        }
        Ok(Tokens {
            access: Secret::new(access.into()),
            refresh: Secret::new(field(&v, "refresh_token").into()),
            id: field(&v, "id_token").into(),
            scope: field(&v, "scope").into(),
            // A little less, so that no request starts with a token about to end.
            life: Duration::from_secs(v["expires_in"].as_u64().unwrap_or(3600).max(120) - 60),
        })
    }

    // The ID token is signed by OpenAI and names this sign-in.
    fn identity(&self, token: &str, client: &str, nonce: &str) -> Result<Value, Fail> {
        let keys: Value = Self::agent()
            .get(&format!("{}/.well-known/jwks.json", self.auth))
            .call()
            .map_err(|_| OFFLINE)?
            .into_json()
            .map_err(|_| NOT_DONE)?;
        signed(token, &keys)
            .filter(|v| {
                let now = SystemTime::now()
                    .duration_since(UNIX_EPOCH)
                    .unwrap_or_default();
                let audience = match &v["aud"] {
                    Value::Array(list) => list.iter().any(|a| a == client),
                    one => one == client,
                };
                v["iss"] == ISSUER
                    && audience
                    && v["nonce"] == nonce
                    && v["exp"].as_u64().is_some_and(|t| t + 60 > now.as_secs())
                    && !field(v, "sub").is_empty()
            })
            .ok_or(NOT_DONE)
    }

    // ---- Using it ----

    /// A token for one request. "refused" is one that OpenAI just turned down.
    pub(crate) fn access(&self, refused: Option<&str>) -> Result<Secret, Fail> {
        // The lock is held on purpose. Two renewals at once would invalidate each other.
        let mut live = self.live();
        let mut account = self.account(&mut live)?;
        if account.refresh.is_empty() {
            return Err(LOGIN);
        }
        if live.until.is_some_and(|t| t > Instant::now())
            && refused.is_none_or(|old| old != live.access.as_str())
        {
            return Ok(live.access.clone());
        }
        let tokens = self.tokens(&[
            ("grant_type", "refresh_token"),
            ("client_id", &account.client),
            ("refresh_token", &account.refresh),
            ("resource", RESOURCE),
        ]);
        let tokens = match tokens {
            Ok(tokens) => tokens,
            Err(Refusal::Other(NOT_DONE)) => return Err(LOGIN),
            Err(Refusal::Other(e)) => return Err(e),
            Err(Refusal::Grant) => {
                account.refresh = Secret::default();
                let _ = self.vault.save(&account.text());
                live.account = Some(account);
                live.until = None;
                live.access = Secret::default();
                return Err(LOGIN);
            }
        };
        if !tokens.refresh.is_empty() {
            account.refresh = tokens.refresh;
            let _ = self.vault.save(&account.text());
        }
        live.account = Some(account);
        live.until = Some(Instant::now() + tokens.life);
        live.access = tokens.access.clone();
        Ok(tokens.access)
    }

    /// The models of this account. OpenAI puts the recommended one first.
    pub(crate) fn models(&self) -> Result<Vec<String>, Fail> {
        const LIFE: Duration = Duration::from_secs(3600);
        {
            let live = self.live();
            if live.listed.is_some_and(|t| t.elapsed() < LIFE) && !live.models.is_empty() {
                return Ok(live.models.clone());
            }
        }
        let token = self.access(None)?;
        let reply: Value = Self::agent()
            .get(&format!("{}/models", self.api))
            .set("Authorization", &format!("Bearer {}", token.as_str()))
            .call()
            .map_err(|e| match e {
                ureq::Error::Status(status, r) => {
                    refusal(status, &r.into_string().unwrap_or_default())
                }
                _ => OFFLINE,
            })?
            .into_json()
            .map_err(|_| BUSY)?;
        let list: Vec<_> = reply["models"]
            .as_array()
            .into_iter()
            .flatten()
            .filter(|m| m["visibility"] == "list")
            .map(|m| field(m, "slug").to_owned())
            .filter(|id| !id.is_empty() && id.len() <= 160)
            .collect();
        if list.is_empty() {
            return Err(REFUSED);
        }
        let mut live = self.live();
        live.models = list.clone();
        live.listed = Some(Instant::now());
        Ok(list)
    }

    /// Ends the session at OpenAI and forgets the tokens. False when OpenAI did not
    /// confirm it. The registration stays, so that a later sign-in finds it.
    pub(crate) fn logout(&self) -> bool {
        let mut live = self.live();
        let mut account = self.account(&mut live).unwrap_or_default();
        let confirmed = account.refresh.is_empty()
            || Self::agent()
                .post(&format!("{}/api/accounts/oauth/revoke", self.auth))
                .send_form(&[
                    ("token", account.refresh.as_str()),
                    ("token_type_hint", "refresh_token"),
                    ("client_id", &account.client),
                ])
                .is_ok();
        account.refresh = Secret::default();
        let _ = self.vault.save(&account.text());
        *live = Live {
            account: Some(account),
            ..Default::default()
        };
        confirmed
    }
}

/// The errors that only a shared plan has.
pub(crate) fn reason(body: &str) -> Option<Fail> {
    let has = |code: &str| body.contains(code);
    if has("user_not_eligible") {
        Some(REFUSED)
    } else if has("usage_limit_exceeded") {
        Some(LIMIT)
    } else if has("usage_unavailable") || has("user_unavailable") {
        Some(BUSY)
    } else {
        None
    }
}
/// What a refused request means.
pub(crate) fn refusal(status: u16, body: &str) -> Fail {
    reason(body).unwrap_or_else(|| match http_fail(status, body) {
        // A rule of OpenAI, such as one for the country. Signing in changes nothing.
        LOGIN if status == 403 && !body.contains("chatpass_v2") => crate::tutor::REFUSED,
        other => other,
    })
}

// Waits for the page that belongs to this sign-in.
fn wait(
    listener: &TcpListener,
    state: &str,
    since: Instant,
    cancelled: &AtomicBool,
) -> Result<(TcpStream, url::Url), Fail> {
    loop {
        if cancelled.load(Ordering::SeqCst) {
            return Err(CANCELLED);
        }
        if since.elapsed() > LOGIN_TIME {
            return Err(TIMEOUT);
        }
        let Ok((stream, _)) = listener.accept() else {
            std::thread::sleep(TICK);
            continue;
        };
        match door(&stream).filter(|u| u.path() == "/auth/callback") {
            Some(url) if url.query_pairs().any(|(k, v)| k == "state" && v == state) => {
                return Ok((stream, url));
            }
            Some(_) => tell(&stream, "This page belongs to another sign-in."),
            None => tell(&stream, "Nothing here."),
        }
    }
}

fn uuid() -> Result<String, Fail> {
    let mut b = [0u8; 16];
    getrandom::getrandom(&mut b).map_err(|_| DISK)?;
    b[6] = b[6] & 0x0f | 0x40;
    b[8] = b[8] & 0x3f | 0x80;
    let hex: String = b.iter().map(|x| format!("{x:02x}")).collect();
    Ok([
        &hex[..8],
        &hex[8..12],
        &hex[12..16],
        &hex[16..20],
        &hex[20..],
    ]
    .join("-"))
}

// The content of a token (RS256) if one of the keys signed it.
fn signed(token: &str, keys: &Value) -> Option<Value> {
    let (message, signature) = token.rsplit_once('.')?;
    let (head, body) = message.split_once('.')?;
    let part = |text: &str| URL_SAFE_NO_PAD.decode(text).ok();
    let head: Value = serde_json::from_slice(&part(head)?).ok()?;
    if head["alg"] != "RS256" {
        return None;
    }
    let key = keys["keys"]
        .as_array()?
        .iter()
        .find(|k| k["kid"] == head["kid"] && k["kty"] == "RSA")?;
    ring::signature::RsaPublicKeyComponents {
        n: part(field(key, "n"))?,
        e: part(field(key, "e"))?,
    }
    .verify(
        &ring::signature::RSA_PKCS1_2048_8192_SHA256,
        message.as_bytes(),
        &part(signature)?,
    )
    .ok()?;
    serde_json::from_slice(&part(body)?).ok()
}

/// For the settings: who is signed in and which models there are.
pub(crate) fn info(place: &str) -> Result<String, String> {
    let plan = PLANS.at(place).map_err(|e| e.message)?;
    let who = plan.who();
    let label = match who["signed"].as_bool() {
        Some(true) => "Signed in · email unavailable",
        _ => "Signed out",
    };
    // Without a connection the model can still be typed.
    let models = plan.models().unwrap_or_default();
    Ok(json!({"label": label, "email": who["email"], "models": models}).to_string())
}

/// The steps of the page "Connect an AI".
pub(crate) fn step(
    op: &str,
    place: &str,
    other: bool,
    cancelled: &AtomicBool,
    emit: &mut dyn FnMut(Value),
) -> Result<Value, Fail> {
    match op {
        "login" => {
            let emit = std::cell::RefCell::new(emit);
            let end = PLANS.login(
                place,
                other,
                cancelled,
                &mut |url| {
                    open_page(url);
                    (emit.borrow_mut())(json!({"url": url}));
                },
                &mut || (emit.borrow_mut())(json!({"again": true})),
            );
            close_page();
            end
        }
        "logout" => Ok(json!({"confirmed": PLANS.at(place)?.logout()})),
        _ => Ok(PLANS.at(place)?.who()),
    }
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use base64::engine::general_purpose::STANDARD;
    use std::{
        io::Read,
        sync::{atomic::AtomicUsize, Arc},
    };

    // Made for these tests. It opens nothing.
    const KEY: &str = "\
        MIIEvAIBADANBgkqhkiG9w0BAQEFAASCBKYwggSiAgEAAoIBAQC7oZAdRoN8xKqe8uQrD8g6Q/xPaOXKDVlr2lT4\
        pG+SdK1QCF/B0Vg1P80PWtgjv3SBbEwZWIqJUJQ5BGWKmvbriMXhiiK5epWhvig6o+JW3XSGhQdtcXERuHK+RLXt\
        sCHBEAkK3HPqDnBvey3b57dGFGo2I7py5c6rGV0S34rJe6CWApcSuuc17mi4nce7Pg4REEJIV+RPRjFzy5S9rCnd\
        QTvL3qJDjuwWA9SigjYFmaI918fA2hfzvYEODvnjcF0HzL3Vvfr876nJ2fDFYJ2r1Ue1RzBBN57W3G2D+3KeP5D5\
        j9YzwkYjKPkexRnPwOusZlwqKCfOukYbzLQkVntlAgMBAAECggEAB5U1CQ3ZZgXfsbVLayxuhougAIiS0tUycjVR\
        vku3oPGwsxLnkHfDVWxAP2OH59KcD4Ke2l5gQ5eQqfOSHqV6dFSOeg82WIx09s4D0QeLBUDawvimLxzeJDMcsLD/\
        sOevnDO88yYA1D/O+PO/i8suoQ6AUrL5HR10T6i31iRXzE0uQ7X6tuSi4/NTJ7TRe4gCToHY/AEmNOBauwWotc6q\
        NeW4NGc6mi2MCozTzbGEoaAGCQZtywAcB5Zf1kPpOUgOCyGSyHxPH3C7DGBZKZKtZS2s70arhlABnafpNzoFHv3m\
        t6zXXXZyhanld6Knf44g424gQBAk283GEzO1wAHyIQKBgQDmBNatC1S1ZW0QdxcAQBfaLP4Yn8bPwBw56RtpwFSk\
        /nzo8cCp+OUx3dZGJJlfFJGNsY9RY4d8S/kNzCXDjGPZnn0hLfOMBan4BpbHKgUi3Iotx2hHjvGx4AncLukTNdnY\
        9RUlqWYouVf/8SSpz4pTgphNOwSdBCs06r4rr/bIoQKBgQDQ0w0GHJCnwgjSQZwOsLzIi5/WFPgP+UL1SlOIkDrd\
        9NGzV7Hst9ZFv5CN0kAnDAgjI2Qlxt8uspPxzmRN1Ta0SPG8Teyr1bDKKnv30BDv8iesl6bqmVVCsJ2pSBCfmhu5\
        lrzILPHBTluhCJBOqqtDUX0XithJj9ofryoh/rFoRQKBgA8PdAriegpieLCiS4Q9rhIf7gcotvi1SGPWSnAzIpem\
        /gC2i3nVjRQlxTjUfqJGE32miY63qJBP3R+1JSfXklYWVXUNsCuT11wg+lBSBQISVI3Ix6Af0N1noN2kyKf0V64n\
        5dmQbNrvv75HSLJBn3n2TAiKe7PYKQgO8qKjo9HhAoGAa5gCgt6e7cC82NBzPuJzMoU2QpClS12r0USNi7R8kDX/\
        Af+yLfx+i4trSJdG9JdvbeNjS0+PWLksHw+vgKbVu8hFvTcNNXAx2chP/VwYDflf1b6Bgyij1Gu5oCoAXquBk3sG\
        I8F8gpQEBBGsgMvQ2CuZX1Lro+NZiK+w7rkS4V0CgYA7EbkoIiAKq4TZqOsyFyhH66weE8wzgYwRhUUhu17lRdK6\
        HqyzPY5DceOC5eEqzXV0sVxxCGQvKsOcECHtBBO/gfPAItrMlf1f4QBFpGf1W8TXE+XfYD3j/sMakRlEtW4crOz6\
        xxZhHy65/y1YB+lzV+VOHhmQ5Iwf5aLlLY5Dhw==";
    const MODULUS: &str = "u6GQHUaDfMSqnvLkKw_IOkP8T2jlyg1Za9pU-KRvknStUAhfwdFYNT_ND1rYI790gWxMGViKiVCUOQRlipr264jF4YoiuXqVob4oOqPiVt10hoUHbXFxEbhyvkS17bAhwRAJCtxz6g5wb3st2-e3RhRqNiO6cuXOqxldEt-KyXuglgKXErrnNe5ouJ3Huz4OERBCSFfkT0Yxc8uUvawp3UE7y96iQ47sFgPUooI2BZmiPdfHwNoX872BDg7543BdB8y91b36_O-pydnwxWCdq9VHtUcwQTee1txtg_tynj-Q-Y_WM8JGIyj5HsUZz8DrrGZcKignzrpGG8y0JFZ7ZQ";

    #[derive(Clone, Default)]
    pub(crate) struct Paper(pub(crate) Arc<Mutex<Option<String>>>);
    impl Vault for Paper {
        fn read(&self) -> Result<Option<Secret>, String> {
            Ok(self.0.lock().unwrap().clone().map(Secret::new))
        }
        fn save(&self, text: &str) -> Result<(), String> {
            *self.0.lock().unwrap() = Some(text.into());
            Ok(())
        }
    }
    impl Paper {
        fn see(&self) -> Value {
            serde_json::from_str(self.0.lock().unwrap().as_ref().unwrap()).unwrap()
        }
    }
    struct Locked;
    impl Vault for Locked {
        fn read(&self) -> Result<Option<Secret>, String> {
            Err("locked".into())
        }
        fn save(&self, _: &str) -> Result<(), String> {
            Err("locked".into())
        }
    }

    // One request: "POST /path", its head and its body.
    pub(crate) struct Asked {
        pub(crate) line: String,
        pub(crate) head: String,
        pub(crate) body: String,
    }
    impl Asked {
        fn form(&self, name: &str) -> String {
            url::form_urlencoded::parse(self.body.as_bytes())
                .find(|(k, _)| k == name)
                .map(|(_, v)| v.into_owned())
                .unwrap_or_default()
        }
    }
    type Answer = (u16, &'static str, String);
    /// A server that asks the function for each reply. It ends with the test program.
    pub(crate) fn openai(mut reply: impl FnMut(&Asked) -> Answer + Send + 'static) -> String {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        std::thread::spawn(move || {
            for stream in listener.incoming() {
                let mut stream = stream.unwrap();
                let (mut text, mut part) = (vec![], [0; 4096]);
                let (head, body) = loop {
                    let n = stream.read(&mut part).unwrap();
                    text.extend(&part[..n]);
                    let all = String::from_utf8_lossy(&text).into_owned();
                    let Some((head, body)) = all.split_once("\r\n\r\n") else {
                        continue;
                    };
                    let size = head
                        .lines()
                        .filter_map(|l| l.split_once(": "))
                        .find(|(k, _)| k.eq_ignore_ascii_case("content-length"))
                        .map_or(0, |(_, v)| v.parse().unwrap());
                    let chunked = head.to_lowercase().contains("transfer-encoding: chunked");
                    if n == 0 || (!chunked && body.len() >= size) || body.ends_with("0\r\n\r\n") {
                        break (head.to_owned(), body.to_owned());
                    }
                };
                let line = head.split(" HTTP").next().unwrap().to_owned();
                let (status, kind, body) = reply(&Asked { line, head, body });
                let _ = write!(
                    stream,
                    "HTTP/1.1 {status} X\r\nContent-Type: {kind}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                    body.len()
                );
            }
        });
        base
    }
    fn json_reply(v: Value) -> Answer {
        (200, "application/json", v.to_string())
    }
    fn keys() -> Value {
        json!({"keys":[{"kid":"one","kty":"RSA","alg":"RS256","n":MODULUS,"e":"AQAB"}]})
    }
    fn sign(claims: &Value) -> String {
        let part = |v: &Value| URL_SAFE_NO_PAD.encode(v.to_string());
        let text = format!(
            "{}.{}",
            part(&json!({"alg":"RS256","kid":"one"})),
            part(claims)
        );
        let key = ring::signature::RsaKeyPair::from_pkcs8(&STANDARD.decode(KEY).unwrap()).unwrap();
        let mut signature = vec![0; key.public().modulus_len()];
        key.sign(
            &ring::signature::RSA_PKCS1_SHA256,
            &ring::rand::SystemRandom::new(),
            text.as_bytes(),
            &mut signature,
        )
        .unwrap();
        format!("{text}.{}", URL_SAFE_NO_PAD.encode(signature))
    }
    fn claims(nonce: &str) -> Value {
        json!({"iss":ISSUER,"aud":["oaiapp_1"],"sub":"user-1","email":"a@example.org",
            "nonce":nonce,"exp":4_000_000_000u64})
    }
    fn query(url: &str, name: &str) -> String {
        url::Url::parse(url)
            .unwrap()
            .query_pairs()
            .find(|(k, _)| k == name)
            .map(|(_, v)| v.into_owned())
            .unwrap_or_default()
    }
    // What the browser gets for an address of the app.
    fn visit(url: &str) -> String {
        let url = url::Url::parse(url).unwrap();
        let mut s = TcpStream::connect(("127.0.0.1", url.port().unwrap())).unwrap();
        write!(
            s,
            "GET {}?{} HTTP/1.1\r\nHost: x\r\n\r\n",
            url.path(),
            url.query().unwrap_or("")
        )
        .unwrap();
        let mut text = String::new();
        let _ = s.read_to_string(&mut text);
        text
    }
    fn come_back(page: &str, more: &str) -> String {
        visit(&format!(
            "{}?state={}&{more}",
            query(page, "redirect_uri"),
            query(page, "state")
        ))
    }
    /// A plan that is signed in, without a browser.
    pub(crate) fn signed_in(base: &str) -> (Plan, Paper) {
        let paper = Paper::default();
        *paper.0.lock().unwrap() = Some(
            json!({"host":"urn:uuid:1","client":"oaiapp_1","subject":"user-1",
                "email":"a@example.org","refresh":"r1"})
            .to_string(),
        );
        (
            Plan::new(base, &format!("{base}/v1"), Box::new(paper.clone())),
            paper,
        )
    }
    type Told = Arc<Mutex<Vec<String>>>;
    // Plays OpenAI for one sign-in: "refusals" codes are turned down first.
    fn accounts(
        refusals: usize,
        change: fn(&mut Value),
        scope: &'static str,
    ) -> (String, Told, Told) {
        let (nonce, forms) = (Told::default(), Told::default());
        let (n, f) = (nonce.clone(), forms.clone());
        let mut left = refusals;
        let base = openai(move |asked| match asked.line.as_str() {
            "GET /.well-known/jwks.json" => json_reply(keys()),
            "POST /api/accounts/oauth/token" => {
                f.lock().unwrap().push(asked.body.clone());
                assert_eq!(asked.form("client_id"), "oaiapp_1");
                assert_eq!(asked.form("resource"), RESOURCE);
                if left > 0 {
                    left -= 1;
                    return (
                        400,
                        "application/json",
                        r#"{"error":"invalid_grant"}"#.into(),
                    );
                }
                let mut who = claims(n.lock().unwrap().last().unwrap());
                change(&mut who);
                json_reply(
                    json!({"access_token":"access-1","refresh_token":"r1","expires_in":3600,
                    "scope":scope,"id_token":sign(&who)}),
                )
            }
            other => panic!("{other}"),
        });
        (base, nonce, forms)
    }
    const SCOPES: &str = "openid email offline_access chatgpt.tokens.use.direct";

    #[test]
    fn signing_in_keeps_the_registration_and_the_token() {
        let (base, nonce, forms) = accounts(0, |_| {}, SCOPES);
        let paper = Paper::default();
        let plan = Plan::new(&base, &base, Box::new(paper.clone()));
        assert_eq!(plan.who(), json!({"signed":false}));
        assert_eq!(plan.access(None).unwrap_err(), LOGIN);
        let go = AtomicBool::new(false);
        let mut challenge = String::new();
        let done = std::thread::scope(|s| {
            plan.login(
                false,
                &go,
                &mut |page| {
                    assert!(page.starts_with(&format!("{base}/api/accounts/authorize?")));
                    assert_eq!(query(page, "client_id"), "dynamic_agent_client");
                    assert_eq!(query(page, "agent_name_hint"), "Lemmahop");
                    assert!(query(page, "ext_agent_host_id").starts_with("urn:uuid:"));
                    assert!(query(page, "scope").contains(PLAN));
                    assert!(query(page, "redirect_uri").starts_with("http://127.0.0.1:"));
                    challenge = query(page, "code_challenge");
                    nonce.lock().unwrap().push(query(page, "nonce"));
                    let page = page.to_owned();
                    s.spawn(move || {
                        // A page that guesses the port cannot slip in its own code.
                        let back = query(&page, "redirect_uri");
                        assert!(visit(&format!("{back}?state=no&code=evil")).contains("another"));
                        assert!(visit(&back.replace("callback", "x")).contains("Nothing"));
                        assert!(
                            come_back(&page, "code=good&client_id=oaiapp_1").contains("Connected")
                        );
                    });
                },
                &mut || panic!("one round is enough"),
            )
        });
        assert_eq!(
            done.unwrap(),
            json!({"signed":true,"email":"a@example.org","saved":true})
        );
        let form = Asked {
            line: String::new(),
            head: String::new(),
            body: forms.lock().unwrap()[0].clone(),
        };
        assert_eq!(form.form("code"), "good");
        assert_eq!(
            URL_SAFE_NO_PAD.encode(Sha256::digest(form.form("code_verifier"))),
            challenge
        );
        let kept = paper.see();
        assert_eq!(kept["client"], "oaiapp_1");
        assert_eq!(kept["refresh"], "r1");
        // Windows keeps no more.
        assert!(kept.to_string().len() < 1280 - 900);
        assert!(!kept.to_string().contains("access-1"));
        assert_eq!(plan.access(None).unwrap().as_str(), "access-1");
        assert_eq!(forms.lock().unwrap().len(), 1);
    }

    #[test]
    fn a_refused_code_gets_one_second_round() {
        for (refusals, result) in [(1, None), (2, Some(REFUSED))] {
            let (base, nonce, _) = accounts(refusals, |_| {}, SCOPES);
            let paper = Paper::default();
            let plan = Plan::new(&base, &base, Box::new(paper.clone()));
            let go = AtomicBool::new(false);
            let rounds = AtomicUsize::new(0);
            let done = std::thread::scope(|s| {
                plan.login(
                    false,
                    &go,
                    &mut |page| {
                        nonce.lock().unwrap().push(query(page, "nonce"));
                        let (page, nonce) = (page.to_owned(), nonce.clone());
                        s.spawn(move || {
                            // The same tab goes on, now with the registration of the first round.
                            let reply = come_back(&page, "code=1&client_id=oaiapp_1");
                            let next = reply
                                .lines()
                                .find_map(|l| l.strip_prefix("Location: "))
                                .unwrap();
                            assert_eq!(query(next, "client_id"), "oaiapp_1");
                            assert_eq!(query(next, "agent_name_hint"), "");
                            assert_ne!(query(next, "state"), query(&page, "state"));
                            nonce.lock().unwrap().push(query(next, "nonce"));
                            come_back(next, "code=2");
                        });
                    },
                    &mut || {
                        rounds.fetch_add(1, Ordering::SeqCst);
                    },
                )
            });
            assert_eq!(rounds.into_inner(), 1);
            assert_eq!(done.err(), result);
            assert_eq!(paper.see()["client"], "oaiapp_1");
            assert_eq!(plan.who()["signed"], result.is_none());
        }
    }

    #[test]
    fn a_sign_in_that_proves_nothing_does_not_count() {
        let bad: [(fn(&mut Value), &'static str, Fail); 6] = [
            (|v| v["nonce"] = json!("other"), SCOPES, NOT_DONE),
            (|v| v["aud"] = json!("other"), SCOPES, NOT_DONE),
            (
                |v| v["iss"] = json!("https://example.org"),
                SCOPES,
                NOT_DONE,
            ),
            (|v| v["exp"] = json!(1), SCOPES, NOT_DONE),
            (|v| v["sub"] = json!(""), SCOPES, NOT_DONE),
            (|_| {}, "openid", NOT_ALLOWED),
        ];
        for (change, scope, expected) in bad {
            let (base, nonce, _) = accounts(0, change, scope);
            let plan = Plan::new(&base, &base, Box::new(Paper::default()));
            let go = AtomicBool::new(false);
            let done = std::thread::scope(|s| {
                plan.login(
                    false,
                    &go,
                    &mut |page| {
                        nonce.lock().unwrap().push(query(page, "nonce"));
                        let page = page.to_owned();
                        s.spawn(move || {
                            assert!(come_back(&page, "code=1&client_id=oaiapp_1")
                                .contains("Not connected"))
                        });
                    },
                    &mut || {},
                )
            });
            assert_eq!(done.unwrap_err(), expected);
            assert_eq!(plan.who()["signed"], false);
        }
        // Another key, a changed text and another method.
        let good = sign(&claims("n"));
        assert_eq!(signed(&good, &keys()).unwrap()["sub"], "user-1");
        let parts: Vec<_> = good.split('.').collect();
        let other = URL_SAFE_NO_PAD.encode(claims("m").to_string());
        assert!(signed(&format!("{}.{other}.{}", parts[0], parts[2]), &keys()).is_none());
        let none = URL_SAFE_NO_PAD.encode(r#"{"alg":"none","kid":"one"}"#);
        assert!(signed(&format!("{none}.{}.", parts[1]), &keys()).is_none());
        let mut wrong = keys();
        wrong["keys"][0]["n"] = json!(MODULUS.replace(&MODULUS[9..12], "AAA"));
        assert!(signed(&good, &wrong).is_none());
        for junk in ["", "a", "a.b", "a.b.c", "...."] {
            assert!(signed(junk, &keys()).is_none());
        }
    }

    #[test]
    fn several_accounts_live_side_by_side() {
        // Whoever signs in next, by the code they come back with.
        let nonce = Told::default();
        let last = nonce.clone();
        let base = openai(move |asked| match asked.line.as_str() {
            "GET /.well-known/jwks.json" => json_reply(keys()),
            _ => {
                let name = asked.form("code");
                let mut who = claims(last.lock().unwrap().last().unwrap());
                who["sub"] = json!(name);
                who["email"] = json!(format!("{name}@example.org"));
                json_reply(json!({"access_token":format!("access-{name}"),
                    "refresh_token":format!("refresh-{name}"),"expires_in":3600,
                    "scope":SCOPES,"id_token":sign(&who)}))
            }
        });
        let papers = PLACES.map(|(_, entry)| (entry, Paper::default()));
        let paper = |entry: &str| {
            papers
                .iter()
                .find(|(name, _)| *name == entry)
                .unwrap()
                .1
                .clone()
        };
        let plans = Plans::new(|entry| Plan::new(&base, &base, Box::new(paper(entry))));
        let go = AtomicBool::new(false);
        let sign_in = |place: &str, name: &'static str| {
            std::thread::scope(|s| {
                let mut open = |page: &str| {
                    nonce.lock().unwrap().push(query(page, "nonce"));
                    let page = page.to_owned();
                    s.spawn(move || come_back(&page, &format!("code={name}&client_id=oaiapp_1")));
                };
                plans
                    .login(place, true, &go, &mut open, &mut || {})
                    .unwrap()
            })
        };
        assert_eq!(sign_in("", "ann")["account"], "");
        assert_eq!(sign_in("2", "bob")["account"], "2");
        assert_eq!(plans.who()[""]["email"], "ann@example.org");
        assert_eq!(plans.who()["2"]["email"], "bob@example.org");
        assert_eq!(plans.who()["3"]["signed"], false);
        assert_eq!(
            plans.at("2").unwrap().access(None).unwrap().as_str(),
            "access-bob"
        );
        // OpenAI sees one computer.
        assert_eq!(
            paper("chatgpt").see()["host"],
            paper("chatgpt-2").see()["host"]
        );
        // The same account once more stays one, with the newer sign-in.
        plans.at("").unwrap().live().access = Secret::new("old".into());
        assert_eq!(sign_in("3", "ann")["account"], "");
        assert_eq!(plans.who()["3"]["signed"], false);
        assert_eq!(
            plans.at("").unwrap().access(None).unwrap().as_str(),
            "access-ann"
        );
        assert_eq!(paper("chatgpt").see()["refresh"], "refresh-ann");
        assert_eq!(paper("chatgpt-3").see()["refresh"], "");
        // Leaving one leaves the other alone.
        plans.at("").unwrap().logout();
        assert_eq!(plans.who()[""]["signed"], false);
        assert_eq!(plans.who()["2"]["signed"], true);
        assert!(plans.at("6").is_err());
        // A locked keyring is not asked five times.
        let plans = Plans::new(|_| Plan::new("", "", Box::new(Locked)));
        assert_eq!(plans.who(), json!({"":{"signed":null}}));
    }

    #[test]
    fn no_and_stop_end_the_wait() {
        let plan = Plan::new("http://127.0.0.1:1", "", Box::new(Paper::default()));
        let go = AtomicBool::new(false);
        let done = std::thread::scope(|s| {
            plan.login(
                false,
                &go,
                &mut |page| {
                    let page = page.to_owned();
                    s.spawn(move || come_back(&page, "error=access_denied"));
                },
                &mut || {},
            )
        });
        assert_eq!(done.unwrap_err(), DENIED);
        go.store(true, Ordering::SeqCst);
        let done = plan.login(false, &go, &mut |_| {}, &mut || {});
        assert_eq!(done.unwrap_err(), CANCELLED);
    }

    #[test]
    fn a_known_account_signs_in_with_its_registration() {
        let (plan, _) = signed_in("http://127.0.0.1:1");
        let go = AtomicBool::new(true);
        let mut seen = vec![];
        for other in [false, true] {
            let _ = plan.login(
                other,
                &go,
                &mut |page| seen.push(page.to_owned()),
                &mut || {},
            );
        }
        assert_eq!(query(&seen[0], "client_id"), "oaiapp_1");
        assert_eq!(query(&seen[0], "login_hint"), "a@example.org");
        assert_eq!(query(&seen[1], "client_id"), "dynamic_agent_client");
        assert_eq!(query(&seen[1], "login_hint"), "");
        // The computer stays the same one.
        for page in &seen {
            assert_eq!(query(page, "ext_agent_host_id"), "urn:uuid:1");
        }
        // Nobody was signed out by stopping halfway.
        assert_eq!(plan.who()["email"], "a@example.org");
    }

    #[test]
    fn tokens_are_renewed_once_and_replaced() {
        let count = Arc::new(AtomicUsize::new(0));
        let seen = count.clone();
        let base = openai(move |asked| {
            let n = seen.fetch_add(1, Ordering::SeqCst) + 1;
            assert_eq!(asked.form("refresh_token"), format!("r{n}"));
            assert_eq!(asked.form("scope"), "");
            std::thread::sleep(Duration::from_millis(50));
            json_reply(
                json!({"access_token":format!("a{n}"),"refresh_token":format!("r{}", n+1),"expires_in":3600}),
            )
        });
        let (plan, paper) = signed_in(&base);
        std::thread::scope(|s| {
            for _ in 0..8 {
                s.spawn(|| assert_eq!(plan.access(None).unwrap().as_str(), "a1"));
            }
        });
        assert_eq!(count.load(Ordering::SeqCst), 1);
        assert_eq!(paper.see()["refresh"], "r2");
        // Two requests that were turned down with the same token need one new token.
        std::thread::scope(|s| {
            for _ in 0..2 {
                s.spawn(|| assert_eq!(plan.access(Some("a1")).unwrap().as_str(), "a2"));
            }
        });
        assert_eq!(count.load(Ordering::SeqCst), 2);
        assert_eq!(paper.see()["refresh"], "r3");
    }

    #[test]
    fn an_ended_session_asks_for_a_new_sign_in() {
        let base = openai(|_| {
            (
                400,
                "application/json",
                r#"{"error":{"code":"refresh_token_expired"}}"#.into(),
            )
        });
        let (plan, paper) = signed_in(&base);
        assert_eq!(plan.access(None).unwrap_err(), LOGIN);
        assert_eq!(plan.who(), json!({"signed":false}));
        assert_eq!(paper.see()["client"], "oaiapp_1");
        // No connection is no reason to sign out.
        let (plan, paper) = signed_in("http://127.0.0.1:1");
        assert_eq!(plan.access(None).unwrap_err(), OFFLINE);
        assert_eq!(paper.see()["refresh"], "r1");
        let base = openai(|_| (502, "text/html", "<h1>".into()));
        let (plan, _) = signed_in(&base);
        assert_eq!(plan.access(None).unwrap_err(), BUSY);
        assert_eq!(plan.who()["signed"], true);
        let plan = Plan::new("", "", Box::new(Locked));
        assert_eq!(plan.access(None).unwrap_err().code, "login");
        assert_eq!(plan.who(), json!({"signed":null}));
    }

    #[test]
    fn signing_out_ends_the_session() {
        let base = openai(|asked| {
            assert_eq!(asked.line, "POST /api/accounts/oauth/revoke");
            assert_eq!(asked.form("token"), "r1");
            (200, "text/plain", String::new())
        });
        let (plan, paper) = signed_in(&base);
        assert!(plan.logout());
        assert_eq!(plan.who(), json!({"signed":false}));
        assert_eq!(paper.see()["refresh"], "");
        assert_eq!(paper.see()["client"], "oaiapp_1");
        // Without a connection it is forgotten here all the same.
        let (plan, paper) = signed_in("http://127.0.0.1:1");
        assert!(!plan.logout());
        assert_eq!(paper.see()["refresh"], "");
        assert!(plan.logout());
    }

    #[test]
    fn models_are_the_ones_openai_shows() {
        let count = Arc::new(AtomicUsize::new(0));
        let seen = count.clone();
        let base = openai(move |asked| match asked.line.as_str() {
            "POST /api/accounts/oauth/token" => {
                json_reply(json!({"access_token":"a1","expires_in":3600}))
            }
            "GET /v1/models" => {
                seen.fetch_add(1, Ordering::SeqCst);
                assert!(asked.head.contains("Bearer a1"));
                json_reply(json!({"models":[
                    {"slug":"best","visibility":"list"},
                    {"slug":"secret","visibility":"hide"},
                    {"slug":"small","visibility":"list"}]}))
            }
            other => panic!("{other}"),
        });
        let (plan, paper) = signed_in(&base);
        for _ in 0..2 {
            assert_eq!(plan.models().unwrap(), ["best", "small"]);
        }
        assert_eq!(count.load(Ordering::SeqCst), 1);
        // A renewal without a new refresh token keeps the old one.
        assert_eq!(paper.see()["refresh"], "r1");
    }

    #[test]
    fn refusals_have_a_reason() {
        for (status, body, code) in [
            (403, "subscription_sharing_user_not_eligible", "plan"),
            (429, "subscription_sharing_usage_limit_exceeded", "limit"),
            (503, "subscription_sharing_usage_unavailable", "failed"),
            (401, "", "login"),
            (403, r#"{"detail":"Not in this country"}"#, "refused"),
            (403, "chatpass_v2_scope_not_authorized", "login"),
            (
                400,
                "subscription_sharing_unsupported_capability",
                "refused",
            ),
            (413, "", "input"),
        ] {
            assert_eq!(refusal(status, body).code, code, "{body}");
        }
    }
}
