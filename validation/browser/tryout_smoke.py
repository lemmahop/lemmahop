"""Testing an own key or server from the form, in the browser and in the desktop app. Every service is intercepted."""
import english
import json
import os
import shutil
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread
from playwright.sync_api import sync_playwright


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


server = ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory="ui"))
Thread(target=server.serve_forever, daemon=True).start()
URL, SHOTS = f"http://127.0.0.1:{server.server_port}/", os.environ.get("SHOTS")
CORS = {"access-control-allow-origin": "*", "access-control-allow-headers": "*"}
HOST = "https://ai.example.org"
DESKTOP = """window.asked=[];window.heard=[];window.cancelled=[];window.fail=null;window.deaf='';
window.__TAURI__={core:{Channel:class{},invoke:async(cmd,data)=>{
  if(cmd==='tutor_tools')return {claude:false,codex:false,accounts:{},plans:{}};
  if(cmd==='tutor_cancel'){cancelled.push(data.id);window.release?.({code:'cancelled',message:'Stopped.'});return null}
  if(cmd==='tutor_connect')return [];
  if(cmd==='tutor'){asked.push(data.request);
    if(fail==='wait')return new Promise((_,no)=>{window.release=no});
    if(fail)throw fail;
    return {answer:'Hello there!',usage:{input:1,output:1}}}
  if(cmd==='studio'&&data.request.op==='voice'){heard.push(data.request);if(deaf)throw deaf;return ''}
  if(cmd==='studio')return JSON.stringify({models:[],label:'x'});
  return null}}};"""

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
    errors = []

    def page(script="", **options):
        p = browser.new_context(reduced_motion="reduce", **options).new_page()
        p.set_default_timeout(30000)
        p.on("pageerror", lambda e: errors.append(str(e)))
        if script:
            p.add_init_script(script)
        return p

    def form(p, url, model="m", key="k"):
        p.evaluate("courseTutor.settings((worked) => window.worked = worked)")
        p.select_option("#tutor", "api")
        p.fill("#tutorUrl", url)
        p.fill("#tutorModel", model)
        p.fill("#tutorKey", key)

    def result(p, text, state="bad", what="tutor"):
        p.wait_for_function("([id, text]) => document.getElementById(id).textContent.includes(text)", arg=[what + "Result", text])
        assert state in p.get_attribute(f"#{what}Result", "class")

    def shot(p, name):
        if SHOTS:
            p.screenshot(path=f"{SHOTS}/tryout-{name}.png")

    # --- in the browser, against a service that knows one address, key and model ---
    def service(route):
        q = route.request
        if q.method == "OPTIONS":
            return route.fulfill(status=204, headers=CORS)
        if not q.url.endswith("/v1/chat/completions"):
            return route.fulfill(status=404, body="404 page not found", headers=CORS)
        if q.headers.get("authorization") != "Bearer good":
            return route.fulfill(status=401, json={"error": {"message": "Incorrect API key provided."}}, headers=CORS)
        if q.post_data_json["model"] != "small":
            return route.fulfill(status=404, json={"error": {"message": "The model does not exist"}}, headers=CORS)
        assert q.post_data_json["stream"]
        route.fulfill(headers=CORS, content_type="text/event-stream", body='data: {"choices":[{"delta":{"content":"Hello!"}}]}\n\ndata: [DONE]\n\n')

    p = page(viewport={"width": 1000, "height": 900})
    p.route(HOST + "/**", service)
    p.goto(URL)
    before = p.evaluate("localStorage['lemmahop-studio-1']")
    form(p, HOST + "/v1", "large", "bad")
    p.click("#tutorTry")
    result(p, "The tutor address was not found. Check it in Settings. (HTTP 404)")
    # The address of the chat is one tap away and keeps the key.
    p.click(f"#tutorAddress:text-is('Try {HOST}/v1/chat/completions')")
    result(p, "ai.example.org did not accept the API key. It says: “Incorrect API key provided. (401)”")
    assert p.input_value("#tutorUrl") == HOST + "/v1/chat/completions" and p.is_hidden("#tutorAddress")
    # Any change makes the old result disappear.
    p.fill("#tutorKey", "good")
    assert p.is_hidden("#tutorResult")
    p.click("#tutorTry")
    result(p, "ai.example.org does not have the model “large”. It says: “The model does not exist (404)”")
    p.fill("#tutorModel", "small")
    p.click("#tutorTry")
    result(p, "It works. The answer took", "good")
    assert "“Hello!”" in p.inner_text("#tutorResult")
    assert p.evaluate("localStorage['lemmahop-studio-1']") == before, "A test saves nothing"
    p.click("#applySettings")
    p.wait_for_function("window.worked === true")
    assert p.evaluate("[Tutor.ready(), Tutor.config().model]") == [True, "small"]
    # Other addresses people copy.
    for given, better in {
        "http://localhost:11434": "http://localhost:11434/v1/chat/completions",
        "http://localhost:11434/api/generate": "http://localhost:11434/v1/chat/completions",
        HOST + "/openai/v1/models": HOST + "/openai/v1/chat/completions",
        HOST + "/v1beta/openai/": HOST + "/v1beta/openai/chat/completions",
    }.items():
        p.route("http://localhost:11434/**", lambda r: r.fulfill(status=404, body="no", headers=CORS))
        form(p, given)
        p.click("#tutorTry")
        p.wait_for_selector("#tutorAddress:not([hidden])")
        assert p.inner_text("#tutorAddress") == "Try " + better, given
        p.fill("#tutorUrl", HOST + "/v1/chat/completions")
        p.click("#applySettings")

    # --- in the desktop app ---
    p = page(DESKTOP, viewport={"width": 1000, "height": 900})
    p.goto(URL)
    p.wait_for_function("Tutor.settled()")
    form(p, "http://localhost:9/v1/chat/completions", "llama", "")
    p.evaluate("fail = {code:'offline',message:'Nothing answers at this address. Is the server running?',said:null}")
    p.click("#tutorTry")
    result(p, "Nothing answers at this address. Is the server running?")
    assert p.is_hidden("#tutorAddress")
    p.evaluate("fail = {code:'login',message:'There is no saved key for this tutor. Enter one in Settings.',said:null}")
    p.click("#tutorTry")
    result(p, "There is no saved key for this tutor.")
    # A slow model can be stopped.
    p.evaluate("fail = 'wait'")
    p.click("#tutorTry")
    p.wait_for_function("!!window.release")
    p.click("#tutorTry:text-is('Stop')")
    p.wait_for_function("cancelled.length === 1")
    result(p, "Stopped.", "")
    p.wait_for_selector("#tutorTry:text-is('Test the connection')")
    # Speech: the core sends the silence, and the service says what it dislikes.
    p.select_option("#speech", "local")
    assert p.is_hidden("#speechTry")
    p.select_option("#speech", "api")
    p.evaluate("deaf = 'Service returned HTTP 401. Check URL, credentials and model. It says: “No key (401)”'")
    p.click("#speechTry")
    result(p, "The speech service answered with an error (HTTP 401). Check the address, the key and the model. It says: “No key (401)”", what="speech")
    p.evaluate("fail = {code:'login',message:'',said:'Wrong key (401)'}")
    p.click("#tutorTry")
    result(p, "localhost:9 did not accept the API key. It says: “Wrong key (401)”")
    shot(p, "form")
    p.evaluate("deaf = ''")
    p.click("#speechTry")
    result(p, "It works. The service takes your recordings.", "good", "speech")
    assert p.evaluate("[heard.at(-1).test, heard.at(-1).audio ?? null]") == [True, None]
    p.click("#applySettings")
    p.wait_for_function("window.worked === false")
    # Later the page for connections can try it as well, and a lesson that fails says why.
    p.evaluate("Tutor.ask({prompt:'x'}).catch(() => {})")
    p.click("#toasts:has-text('localhost:9 did not accept the API key. It says: “Wrong key (401)”') button:text-is('Connect again')")
    assert p.evaluate("document.querySelector('#connectAIs [data-way]').dataset.way") == "api", "The one in use comes first"
    assert p.locator("[data-way=api]").count() == 1
    p.click("[data-way=api] button:text-is('Try it')")
    p.wait_for_selector("[data-way=api] .state.failed:has-text('localhost:9 did not accept the API key')")
    shot(p, "connect")
    p.evaluate("fail = null")
    p.click("[data-way=api] button:text-is('Try it')")
    p.wait_for_selector("[data-way=api].done")

    # On a phone, in the longest language.
    p = page(DESKTOP + "localStorage['lemmahop-language']='de';", viewport={"width": 360, "height": 800})
    p.goto(URL)
    p.wait_for_function("Tutor.settled()")
    p.evaluate("fail = {code:'failed',message:'The tutor address was not found. Check it in Settings.',said:'404'}")
    form(p, HOST + "/a-rather-long-path/openai/v1")
    p.click("#tutorTry")
    p.wait_for_selector("#tutorAddress:not([hidden])")
    p.locator("#tutorAddress").scroll_into_view_if_needed()
    assert p.evaluate("(d => d.scrollWidth <= d.clientWidth)(document.querySelector('#studio'))")
    shot(p, "phone")
    assert not errors, errors
    browser.close()
print("Trying a connection passed")
